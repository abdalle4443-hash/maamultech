import { Button } from "@/components/ui/button";
import { downloadCSV, downloadExcel, downloadPDF, type ExportRow } from "@/lib/export";
import { useT } from "@/lib/i18n";

/**
 * Export buttons (§13): Excel (.xlsx), CSV, PDF and Print — of exactly the
 * columns shown on screen. The caller passes the visible columns and rows.
 */
export function ExportButtons({
  filename,
  title,
  columns,
  rows,
}: {
  filename: string;
  title: string;
  columns: string[];
  rows: ExportRow[];
}) {
  const t = useT();
  const base = filename.replace(/\.(xlsx|csv|pdf)$/i, "");
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="outline"
        onClick={() => downloadExcel(`${base}.xlsx`, columns, rows)}
      >
        {t("Excel")}
      </Button>
      <Button size="sm" variant="outline" onClick={() => downloadCSV(`${base}.csv`, columns, rows)}>
        {t("CSV")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => downloadPDF(`${base}.pdf`, title, columns, rows)}
      >
        {t("PDF")}
      </Button>
      <Button size="sm" variant="outline" onClick={() => window.print()}>
        {t("Print")}
      </Button>
    </div>
  );
}
