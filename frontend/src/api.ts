import type {
    AuditLog,
    Customer,
    CustomerResponse,
    Category,
    InventoryData,
    AuditLogResponse,
    OrderResponse,
    ProductResponse,
    ProductDetails,
    LowStockReport,
    Order,
    Product,
} from "./types";

// Public reads go directly to the data service in production.
// Local development continues to use the existing backend proxy.
const apiBaseUrl = import.meta.env.PROD
    ? "https://oracleapex.com/ords/bakerydatabase/api"
    : "/api";

async function getItems<T>(
    resource: "products" | "categories" | "audit-logs" | "orders" | "employees" | "customers",
    signal?: AbortSignal,
): Promise<T[]> {
    const items: T[] = [];
    let offset = 0;
    for (let page = 0; page < 100; page++) {
        const url = apiBaseUrl + "/" + resource + "/?offset=" + offset + "&limit=100";
        const response = await fetch(url, {
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
            headers: { Accept: "application/json" },
            credentials: "omit",
        });
        if (!response.ok) {
            throw new Error("Unable to load " + resource + " (HTTP " + response.status + "). Please try again.");
        }
        const data = await response.json();
        if (!Array.isArray(data.items)) throw new Error("Unexpected " + resource + " response.");
        items.push(...data.items);
        if (!data.hasMore) return items;
        if (data.items.length === 0) throw new Error("Unable to load the next page of " + resource + ".");
        offset += data.items.length;
    }
    throw new Error("Too many " + resource + " records to load.");
}

export async function loadAuditLogs(signal?: AbortSignal): Promise<AuditLog[]> {
    const rows = await getItems<AuditLogResponse>("audit-logs", signal);
    const actions = { INSERT: "Created", UPDATE: "Updated", DELETE: "Deleted" } as const;

    return rows.map((row) => {
        if (typeof row.changed_at !== "string" || !Number.isFinite(Date.parse(row.changed_at))) {
            throw new Error("Audit log " + row.log_id + " has a missing or invalid changed_at date.");
        }
        const action = actions[row.action_type];
        if (!action) throw new Error("Unexpected audit action: " + row.action_type);
        const oldValue = row.old_value ?? null;
        const newValue = row.new_value ?? null;
        const display = (value: string | null) => value?.replace(/^order_status=/, "") ?? "—";

        return {
            id: String(row.log_id),
            tableName: row.table_name,
            recordId: String(row.record_id),
            recordLabel: (row.table_name === "ORDERS" ? "Order" : row.table_name) + " #" + row.record_id,
            employee: row.employee_name?.trim() || null,
            timestamp: row.changed_at,
            action,
            change:
                oldValue === null
                    ? "Created: " + display(newValue)
                    : newValue === null
                      ? "Deleted: " + display(oldValue)
                      : display(oldValue) + " → " + display(newValue),
            oldValues: oldValue === null ? null : { value: oldValue },
            newValues: newValue === null ? null : { value: newValue },
        };
    });
}

export async function loadInventory(signal?: AbortSignal): Promise<InventoryData> {
    const [rows, categories] = await Promise.all([
        getItems<ProductResponse>("products", signal),
        getItems<Category>("categories", signal),
    ]);

    const categoryNames = new Map(categories.map((category) => [Number(category.category_id), category.category_name]));

    const products: Product[] = rows.map((row) => ({
        id: Number(row.product_id),
        name: row.product_name,
        category: categoryNames.get(Number(row.category_id)) || `Category ${row.category_id}`,
        price: Number(row.price),
        stock: Number(row.stock_quantity),
    }));

    return { products, categories };
}

export async function loadOrders(signal?: AbortSignal): Promise<Order[]> {
    const rows = await getItems<OrderResponse>("orders", signal);
    return rows
        .map((row) => {
            const id = Number(row.order_id);
            if (!Number.isSafeInteger(id) || id <= 0) throw new Error("An order has an invalid ID.");
            // Preserve the recorded calendar date instead of shifting it through the browser timezone.
            const date = row.order_date == null ? "" : row.order_date.slice(0, 10);
            if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))) {
                throw new Error("Order #" + id + " has an invalid order date.");
            }
            const total =
                row.total_amount == null || String(row.total_amount).trim() === "" ? null : Number(row.total_amount);
            if (total !== null && !Number.isFinite(total)) {
                throw new Error("Order #" + id + " has an invalid total amount.");
            }
            return {
                id,
                customer:
                    row.customer_name?.trim() ||
                    (row.customer_id == null ? "Not recorded" : "Customer #" + row.customer_id),
                employee:
                    row.employee_name?.trim() ||
                    (row.employee_id == null ? "Not assigned" : "Employee #" + row.employee_id),
                date,
                status: row.order_status?.trim() || "Not recorded",
                total,
            };
        })
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}

export async function loadEmployees(signal?: AbortSignal): Promise<string[]> {
    const rows = await getItems<{ employee_name: string }>("employees", signal);
    return rows.map((row) => row.employee_name.trim()).filter((name) => name !== "");
}

export async function loadCustomers(signal?: AbortSignal): Promise<Customer[]> {
    const rows = await getItems<CustomerResponse>("customers", signal);
    return rows.map((row) => {
        const id = Number(row.customer_id);
        const orderCount = Number(row.order_count);
        const completedOrderValue = row.completed_order_value == null ? null : Number(row.completed_order_value);
        if (!Number.isSafeInteger(id) || id <= 0 || row.order_count == null ||
            !Number.isSafeInteger(orderCount) || orderCount < 0 ||
            (completedOrderValue !== null && !Number.isFinite(completedOrderValue))) {
            throw new Error("Customer summary data is invalid.");
        }
        return { id, name: row.customer_name?.trim() || "Customer #" + id, orderCount, completedOrderValue };
    }).sort((a, b) => a.id - b.id);
}


/** Contract for the products/restock/ POST handler. No stock is changed locally on failure. */
export async function restockProduct(productId: number, quantity: number): Promise<number> {
    if (!Number.isSafeInteger(productId) || productId <= 0 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99999999) {
        throw new Error("Enter a whole number of units from 1 to 99,999,999.");
    }
    let response: Response;
    try {
        response = await fetch("https://oracleapex.com/ords/bakerydatabase/api/products/restock/", {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            credentials: "omit",
            body: JSON.stringify({ product_id: productId, quantity }),
            signal: AbortSignal.timeout(15000),
        });
    } catch {
        throw new Error("The restock result could not be confirmed. Reload inventory to check the stock before trying again.");
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error : "Restock is unavailable (HTTP " + response.status + "). Please try again later.";
        throw new Error(message);
    }
    if (!data || typeof data !== "object" || !("product_id" in data) || !("stock_quantity" in data) ||
        data.product_id !== productId || typeof data.stock_quantity !== "number" ||
        !Number.isSafeInteger(data.stock_quantity) || data.stock_quantity < 0 || data.stock_quantity > 99999999) {
        throw new Error("The restock response could not be confirmed. Reload inventory to check the stock before trying again.");
    }
    return data.stock_quantity;
}


/** Read both packaged function results from the product-details GET handler. */
export async function loadProductDetails(productId: number, signal?: AbortSignal): Promise<ProductDetails> {
    if (!Number.isSafeInteger(productId) || productId <= 0) throw new Error("Invalid product ID.");
    const response = await fetch(
        "https://oracleapex.com/ords/bakerydatabase/api/products/" + productId + "/details/",
        {
            headers: { Accept: "application/json" },
            credentials: "omit",
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        },
    );
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error : "Unable to load product details (HTTP " + response.status + ").";
        throw new Error(message);
    }
    if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) {
        throw new Error("Unexpected product details response.");
    }
    if (data.items.length === 0) throw new Error("This product was not found. Reload inventory to update the list.");
    if (data.items.length !== 1) throw new Error("Unexpected product details response.");
    const row: unknown = data.items[0];
    if (!row || typeof row !== "object" ||
        !("product_id" in row) || row.product_id !== productId ||
        !("product_name" in row) || typeof row.product_name !== "string" || !row.product_name.trim() ||
        !("price" in row) || typeof row.price !== "number" || !Number.isFinite(row.price) ||
        !("stock_quantity" in row) || typeof row.stock_quantity !== "number" || !Number.isSafeInteger(row.stock_quantity) ||
        !("inventory_value" in row) || typeof row.inventory_value !== "number" || !Number.isFinite(row.inventory_value) ||
        !("stock_status" in row) ||
        (row.stock_status !== "In Stock" && row.stock_status !== "Low Stock" && row.stock_status !== "Out of Stock")) {
        throw new Error("The product status or inventory value could not be loaded. Please try again.");
    }
    return { id: productId, name: row.product_name, price: row.price, stock: row.stock_quantity,
        stockStatus: row.stock_status, inventoryValue: row.inventory_value };
}


export async function loadLowStockReport(categoryId: number, signal?: AbortSignal): Promise<LowStockReport> {
    if (!Number.isSafeInteger(categoryId) || categoryId <= 0) throw new Error("Choose a category first.");
    const response = await fetch("https://oracleapex.com/ords/bakerydatabase/api/inventory/low-stock-report/", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({ category_id: categoryId }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error : "Unable to generate the report (HTTP " + response.status + ").";
        throw new Error(message);
    }
    if (!data || typeof data !== "object" ||
        !("category_id" in data) || data.category_id !== categoryId ||
        !("category_name" in data) || typeof data.category_name !== "string" || !data.category_name.trim() ||
        !("lines" in data) || !Array.isArray(data.lines) || data.lines.length === 0 ||
        !data.lines.every((line: unknown) => typeof line === "string")) {
        throw new Error("Unexpected report response. Please try again.");
    }
    return { categoryId, categoryName: data.category_name, lines: data.lines };
}
