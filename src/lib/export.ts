import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";

import { fitLogoBox, pdfHeaderLayout } from "./print-logo";
import type { PdfHeaderLayout } from "./print-logo";

// Phase 10: fitLogoBox lives in ./print-logo now (one shared logo rule);
// re-exported here so existing imports keep working.
export { fitLogoBox } from "./print-logo";

/**
 * Export helpers (§13): CSV, real Excel (.xlsx) and PDF downloads of the
 * columns shown on screen, plus Print (the browser's print dialog, where the
 * user can also choose "Save as PDF").
 */

export type ExportRow = (string | number | null | undefined)[];

export function toCSV(columns: string[], rows: ExportRow[]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows].map((r) => r.map(esc).join(",")).join("\n") + "\n";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCSV(filename: string, columns: string[], rows: ExportRow[]) {
  downloadBlob(new Blob([toCSV(columns, rows)], { type: "text/csv;charset=utf-8" }), filename);
}

export function downloadExcel(
  filename: string,
  columns: string[],
  rows: ExportRow[],
  header?: { schoolName?: string },
) {
  const body: ExportRow[][] = [];
  if (header?.schoolName) {
    // Phase 7 (item 10): the school name heads every export. The free xlsx
    // writer cannot embed an image, so Excel gets the name, not the logo.
    body.push([[header.schoolName, ...Array(columns.length - 1).fill("")], []]);
  }
  const sheet = XLSX.utils.aoa_to_sheet([
    ...body,
    columns,
    ...rows.map((r) => r.map((v) => v ?? "")),
  ]);
  if (header?.schoolName && columns.length > 1) {
    sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: columns.length - 1 } }];
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Sheet1");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" });
  downloadBlob(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    filename,
  );
}

export function downloadPDF(
  filename: string,
  title: string,
  columns: string[],
  rows: ExportRow[],
  header?: { schoolName?: string; logoDataUrl?: string | null },
) {
  const doc = new jsPDF({ orientation: columns.length > 4 ? "landscape" : "portrait" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;
  const lineHeight = 7;
  let y = 16;
  // Phase 7 (item 10): school logo at the top of every PDF, school name next
  // to it (or above the title when there is no logo). Phase 10: the logo
  // follows the one shared rule in ./print-logo — fitted with its aspect
  // ratio preserved, vertically centered in the header block, name on the
  // same middle line, content below the block.
  if (header?.logoDataUrl) {
    let layout: PdfHeaderLayout | null = null;
    let logoWidth = 0;
    try {
      const format = header.logoDataUrl.includes("image/jpeg") ? "JPEG" : "PNG";
      const props = doc.getImageProperties(header.logoDataUrl);
      if (!props.width || !props.height) throw new Error("Logo has no dimensions");
      const size = fitLogoBox(props.width, props.height);
      layout = pdfHeaderLayout(size);
      doc.addImage(header.logoDataUrl, format, margin, layout.logoY, size.width, size.height);
      logoWidth = size.width;
    } catch {
      /* not a usable image — fall through to the text header */
    }
    doc.setFontSize(13);
    if (layout) {
      doc.text(header.schoolName || title, margin + logoWidth + 4, layout.nameY, {
        baseline: "middle",
      });
      y = layout.contentY;
    } else {
      // No usable logo image: name where the logo box would end (56mm + 4mm gap).
      doc.text(header.schoolName || title, margin + 60, 14);
      y = 24;
    }
  } else if (header?.schoolName) {
    doc.setFontSize(13);
    doc.text(header.schoolName, margin, y);
    y += 8;
  }
  doc.setFontSize(13);
  doc.text(title, margin, y);
  y += 8;
  // Simple table: header row + rows, with page breaks. Column widths are
  // shared evenly; long values are clipped to fit their column.
  const colWidth = (pageWidth - margin * 2) / columns.length;
  const cell = (text: string, x: number, maxWidth: number) => {
    let t = text;
    while (doc.getTextWidth(t) > maxWidth - 2 && t.length > 1) t = t.slice(0, -1);
    doc.text(t, x, y);
  };
  const drawRow = (values: string[], bold: boolean) => {
    if (y > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(9);
    if (bold) doc.setFont("helvetica", "bold");
    else doc.setFont("helvetica", "normal");
    values.forEach((v, i) => cell(v, margin + i * colWidth, colWidth));
    y += lineHeight;
  };
  drawRow(columns, true);
  doc.setDrawColor(180);
  doc.line(margin, y - 2, pageWidth - margin, y - 2);
  for (const row of rows) {
    drawRow(
      row.map((v) => (v === null || v === undefined ? "" : String(v))),
      false,
    );
  }
  doc.save(filename);
}
