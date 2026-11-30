import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { restockProduct } from "../../api";
import type { Product } from "../../types";
import { Modal } from "../ui/Modal";

type Props = { product: Product; onRestocked: (stock: number) => void; onClose: () => void };

export function RestockDialog({ product, onRestocked, onClose }: Props) {
    const [quantity, setQuantity] = useState("");
    const [busy, setBusy] = useState(false);
    const submitting = useRef(false);
    const [error, setError] = useState("");
    const units = Number(quantity);
    const valid = quantity.trim() !== "" && Number.isSafeInteger(units) && units > 0 &&
        units <= 99999999 && product.stock + units <= 99999999;

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current) return;
        if (!valid) { setError("Enter a positive whole number that keeps total stock below 100,000,000."); return; }
        submitting.current = true;
        setBusy(true);
        setError("");
        try {
            const stock = await restockProduct(product.id, units);
            onRestocked(stock);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Unable to restock this product.");
        } finally {
            submitting.current = false;
            setBusy(false);
        }
    }

    return (
        <Modal title="Restock product" onClose={onClose} closeDisabled={busy}>
            <form onSubmit={submit} aria-busy={busy}>
                <p><strong>{product.name}</strong></p>
                <p className="small-note">Current stock: {product.stock} units. Restocking is available below 8 units.</p>
                <label>
                    Units to add
                    <input name="quantity" type="number" min="1" max={99999999 - product.stock}
                        step="1" required autoFocus disabled={busy} value={quantity}
                        onChange={(event) => setQuantity(event.target.value)} />
                </label>
                {valid && <p className="small-note">Expected stock after restock: {product.stock + units} units</p>}
                {error && <p className="inline-notice" role="alert">{error}</p>}
                {busy && <p role="status">Saving stock…</p>}
                <div className="form-actions">
                    <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button>
                    <button type="submit" className="button primary" disabled={busy || !valid}>
                        {busy ? "Restocking…" : "Confirm restock"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
