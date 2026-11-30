import { useEffect, useState } from "react";
import { loadProductDetails } from "../../api";
import { money } from "../../format";
import type { Product, ProductDetails } from "../../types";
import { Badge } from "../ui/Badge";
import { Modal } from "../ui/Modal";

export function ProductDetailsDialog({ product, onClose }: { product: Product; onClose: () => void }) {
    const [details, setDetails] = useState<ProductDetails | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            setLoading(true);
            setError("");
            setDetails(null);
            try {
                const result = await loadProductDetails(product.id, controller.signal);
                if (!controller.signal.aborted) setDetails(result);
            } catch (reason) {
                if (!controller.signal.aborted) {
                    setError(reason instanceof Error && reason.name !== "TimeoutError"
                        ? reason.message : "Product details took too long to load. Please try again.");
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [product.id, attempt]);

    return (
        <Modal title="Product details" onClose={onClose}>
            <div className="product-details" aria-busy={loading}>
                <p><strong>{details?.name ?? product.name}</strong></p>
                {loading && <p role="status">Loading stock status and inventory value…</p>}
                {!loading && error && <div role="alert">
                    <p>{error}</p>
                    <button className="button secondary" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
                </div>}
                {!loading && details && <>
                    <dl>
                        <dt>Product ID</dt><dd>PRD-{String(details.id).padStart(3, "0")}</dd>
                        <dt>Price</dt><dd className="numeric">{money(details.price)}</dd>
                        <dt>Stock quantity</dt><dd className="numeric">{details.stock} units</dd>
                        <dt>Stock status</dt><dd><Badge>{details.stockStatus}</Badge></dd>
                        <dt>Inventory value</dt><dd className="numeric">{money(details.inventoryValue)}</dd>
                    </dl>
                    <p className="small-note">Inventory value is the current stock valued at the listed retail price.</p>
                </>}
                <div className="form-actions">
                    <button className="button secondary" onClick={onClose}>Close</button>
                </div>
            </div>
        </Modal>
    );
}
