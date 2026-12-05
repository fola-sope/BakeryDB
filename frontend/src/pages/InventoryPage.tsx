import { LowStockReportDialog } from "../components/inventory/LowStockReportDialog";
import { useState } from "react";
import { RestockDialog } from "../components/inventory/RestockDialog";
import { ProductDialog } from "../components/inventory/ProductDialog";
import { ProductDetailsDialog } from "../components/inventory/ProductDetailsDialog";
import { DataTable } from "../components/ui/DataTable";
import { Metrics } from "../components/ui/Metrics";
import { money } from "../format";
import type { Category, Product } from "../types";

export function Inventory({ products, categories, onSave, onRestocked, hasLocalChanges }: { products: Product[]; categories: Category[]; onSave: (product: Product) => void; onRestocked: (product: Product) => void; hasLocalChanges: boolean }) {
    const [reportCategory, setReportCategory] = useState<Category | null>(null);
    const [restocking, setRestocking] = useState<Product | null>(null);
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("");
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [editing] = useState<Product | null>(null);
    const [notice, setNotice] = useState("");
    const [dialogOpen, setDialogOpen] = useState(false);
    const selectedCategory = categories.find((item) => String(item.category_id) === category);
    const filtered = products.filter(
        (product) =>
            product.name.toLowerCase().includes(search.toLowerCase()) &&
            (!category || product.category === selectedCategory?.category_name),
    );
    // Product preview controls are hidden for the submission.
    /*
    function open(product: Product | null) {
        setEditing(product);
        setDialogOpen(true);
    }
    */

    function save(values: Omit<Product, "id">) {
        onSave({
            ...values,
            id: editing?.id ?? Math.max(0, ...products.map((product) => product.id)) + 1,
        });
        setNotice("Product preview updated for this session only. Nothing was saved to the database.");
        setDialogOpen(false);
    }

    return (
        <div className='page-stack'>
            <div className='section-title'>
                <p className='small-note'>Stock threshold: fewer than 8 units</p>
                {/*
                <button className='button secondary' onClick={() => open(null)}>
                    + Add product (preview)
                </button>
                */}
            </div>
            <Metrics
                items={[
                    [
                        "Inventory value",
                        money(products.reduce((sum, product) => sum + product.price * product.stock, 0)),
                        "At listed retail prices",
                    ],
                    [
                        "Total units",
                        String(products.reduce((sum, product) => sum + product.stock, 0)),
                        "Across the loaded catalog",
                    ],
                    [
                        "Low stock",
                        String(products.filter((product) => product.stock > 0 && product.stock < 8).length),
                        "Replenishment needed",
                    ],
                    [
                        "Out of stock",
                        String(products.filter((product) => product.stock === 0).length),
                        "No units available",
                    ],
                ]}
            />
            <div className='filter-bar inventory-filters'>
                <label>
                    Search products
                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder='Search by product name'
                        type='search'
                    />
                </label>
                <label>
                    Category
                    <select value={category} onChange={(event) => setCategory(event.target.value)}>
                        <option value=''>All categories</option>
                        {categories.map((item) => (
                            <option key={item.category_id} value={String(item.category_id)}>{item.category_name}</option>
                        ))}
                    </select>
                </label>
                <button
                    className='button secondary'
                    onClick={() => {
                        setSearch("");
                        setCategory("");
                    }}
                >
                    Reset filters
                </button>
                <button className="button primary" disabled={!selectedCategory || hasLocalChanges}
                    title={hasLocalChanges ? "Reload inventory to clear preview changes first." : !selectedCategory ? "Choose a category first." : "Generate the selected category report"}
                    onClick={() => { if (selectedCategory) setReportCategory(selectedCategory); }}>
                    Generate low-stock report
                </button>
            </div>
            <p className="small-note">Choose a category to generate its report. Product search does not affect the report.</p>
            {notice && (
                <p className='inline-notice' role='status'>
                    {notice}
                </p>
            )}
            <p className="small-note">{hasLocalChanges
                ? "Reload inventory to clear preview changes before viewing saved product details."
                : "Select a product name or row to view its stock status and inventory value."}</p>
            <DataTable
                key={`${search}-${category}`}
                headers={["Product ID", "Product name", "Category", "Price (CAD)", "Stock qty", "Actions"]}
                onRowClick={hasLocalChanges ? undefined : (index) => setSelectedProduct(filtered[index])}
                rows={filtered.map((product) => [
                    `PRD-${String(product.id).padStart(3, "0")}`,
                    <button className="text-button product-name-button"
                        disabled={hasLocalChanges} aria-label={`View details for ${product.name}`}
                        onClick={() => setSelectedProduct(product)}>{product.name}</button>,
                    product.category,
                    <span className='numeric'>{money(product.price)}</span>,
                    <span className='numeric'>{product.stock} units</span>,
                    <div className="row-actions">
                    {/*
                    <button
                        className='text-button'
                        onClick={() => open(product)}
                        aria-label={`Preview changes to ${product.name}`}
                    >
                        Edit
                    </button>
                    */}
                    <button className="text-button" disabled={hasLocalChanges || product.stock < 0 || product.stock >= 8}
                        title={hasLocalChanges ? "Reload inventory to clear preview changes before restocking." : product.stock >= 8 ? "Available when stock is below 8 units." : "Add units to stock"}
                        aria-label={`Restock ${product.name}`} onClick={() => { setNotice(""); setRestocking(product); }}>
                        Restock
                    </button>
                    </div>,
                ])}
            />
            {reportCategory && <LowStockReportDialog key={reportCategory.category_id}
                category={reportCategory} onClose={() => setReportCategory(null)} />}
            {selectedProduct && <ProductDetailsDialog key={selectedProduct.id}
                product={selectedProduct} onClose={() => setSelectedProduct(null)} />}
            {restocking && (
                <RestockDialog product={restocking} onClose={() => setRestocking(null)}
                    onRestocked={(stock) => {
                        onRestocked({ ...restocking, stock });
                        setNotice(`${restocking.name} restocked. Confirmed stock: ${stock} units.`);
                        setRestocking(null);
                    }} />
            )}
            {dialogOpen && (
                <ProductDialog
                    product={editing}
                    categories={categories.map((item) => item.category_name)}
                    onSave={save}
                    onClose={() => setDialogOpen(false)}
                />
            )}
        </div>
    );
}
