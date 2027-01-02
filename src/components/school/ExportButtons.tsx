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
  // Phase 37: exported headers/title follow the UI language (Arabic in
  // a madrasa). Callers pass English keys; t() of an already-translated
  // title is a no-op.
  const localColumns = columns.map((c) => t(c));
  const localTitle = t(title);
  const base = filename.replace(/\.(xlsx|csv|pdf)$/i, "");
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="outline"
        onClick={() => downloadExcel(`${base}.xlsx`, localColumns, rows)}
      >
        {t("Excel")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => downloadCSV(`${base}.csv`, localColumns, rows)}
      >
        {t("CSV")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => downloadPDF(`${base}.pdf`, localTitle, localColumns, rows)}
      >
        {t("PDF")}
      </Button>
      <Button size="sm" variant="outline" onClick={() => window.print()}>
        {t("Print")}
      </Button>
    </div>
  );
}
