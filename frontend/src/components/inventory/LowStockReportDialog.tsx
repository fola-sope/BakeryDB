import { useEffect, useState } from "react";
import { loadLowStockReport } from "../../api";
import type { Category, LowStockReport } from "../../types";
import { Modal } from "../ui/Modal";

export function LowStockReportDialog({ category, onClose }: { category: Category; onClose: () => void }) {
    const [report, setReport] = useState<LowStockReport | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            setLoading(true);
            setReport(null);
            setError("");
            try {
                const result = await loadLowStockReport(category.category_id, controller.signal);
                if (!controller.signal.aborted) setReport(result);
            } catch (reason) {
                if (!controller.signal.aborted) setError(
                    reason instanceof Error && reason.name !== "TimeoutError" && reason.name !== "TypeError"
                        ? reason.message : "Unable to reach the report service. Please try again.");
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [category.category_id, attempt]);
    return (
        <Modal title={`Low-stock report - ${report?.categoryName ?? category.category_name}`} onClose={onClose}>
            <div className="low-stock-report" aria-busy={loading}>
                {loading && <p role="status">Generating the low-stock report...</p>}
                {!loading && error && <div role="alert">
                    <p>{error}</p>
                    <button className="button secondary" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
                </div>}
                {!loading && report && <pre className="report-output" aria-label="Low-stock report results">{report.lines.join("\n")}</pre>}
                <div className="form-actions"><button className="button secondary" onClick={onClose}>Close</button></div>
            </div>
        </Modal>
    );
}
