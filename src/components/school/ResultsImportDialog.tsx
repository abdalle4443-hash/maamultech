import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { Notice, NativeSelect, TableWrap } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { extractResults } from "@/lib/backend";
import { useT, useErrorText } from "@/lib/i18n";
import { uid } from "@/lib/format";
import {
  buildRows,
  IMPORT_ACCEPT,
  IMPORT_MAX_BYTES,
  marksCSVTemplate,
  marksToSave,
  parseMarksCSV,
  rematch,
  summarize,
  validateRows,
  type ImportRow,
} from "@/lib/results-import";
import { update } from "@/lib/store";
import type { Exam, Student } from "@/lib/types";
import { cn } from "@/lib/utils";

type Step = "upload" | "reading" | "review";

interface Prepared {
  mime: string;
  data: string;
  previewUrl: string;
  isPdf: boolean;
  fileName: string;
}

const IMAGE_MAX_SIDE = 2000;

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(blob);
  });
}

/** Shrinks big phone photos so they upload quickly; falls back to the original if that fails. */
async function prepareImage(file: File): Promise<{ mime: string; data: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) throw new Error("no blob");
    return { mime: "image/jpeg", data: await readBase64(blob) };
  } catch {
    if (file.size > IMPORT_MAX_BYTES)
      throw new Error("The image is too large. Use one under 6 MB.");
    return { mime: file.type, data: await readBase64(file) };
  }
}

async function prepareFile(file: File): Promise<Prepared> {
  if (!(IMPORT_ACCEPT as readonly string[]).includes(file.type))
    throw new Error("Upload a JPG, PNG or PDF file.");
  const isPdf = file.type === "application/pdf";
  if (isPdf && file.size > IMPORT_MAX_BYTES)
    throw new Error("The PDF is too large. Use one under 6 MB.");
  const previewUrl = URL.createObjectURL(file);
  try {
    const body = isPdf
      ? { mime: file.type, data: await readBase64(file) }
      : await prepareImage(file);
    return { ...body, previewUrl, isPdf, fileName: file.name };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  }
}

export function ResultsImportDialog({
  open,
  onOpenChange,
  exam,
  students,
  subjectName,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exam: Exam;
  /** Students of the exam's class. */
  students: Student[];
  subjectName: string;
  className: string;
}) {
  const t = useT();
  const errorText = useErrorText();
  const [step, setStep] = useState<Step>("upload");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [mode, setMode] = useState<"csv" | "photo">("csv");
  const [csvName, setCsvName] = useState<string | null>(null);
  const [csvNotes, setCsvNotes] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const preparedRef = useRef<Prepared | null>(null);
  preparedRef.current = prepared;

  // Start fresh every time the dialog opens; release the preview file when it closes.
  useEffect(() => {
    if (open) return;
    if (preparedRef.current) URL.revokeObjectURL(preparedRef.current.previewUrl);
    setStep("upload");
    setPrepared(null);
    setRows([]);
    setError("");
    setOnlyProblems(false);
    setMode("csv");
    setCsvName(null);
    setCsvNotes([]);
  }, [open]);

  const issues = useMemo(
    () =>
      validateRows(rows, {
        students,
        maxMarks: exam.maxMarks,
        subjectName,
        existing: exam.marks,
      }),
    [rows, students, exam.maxMarks, exam.marks, subjectName],
  );
  const summary = useMemo(() => summarize(rows, issues), [rows, issues]);
  const coveredIds = new Set(rows.map((r) => r.matchedId).filter(Boolean));
  const notOnSheet = students.filter((s) => !coveredIds.has(s.id)).length;

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setError("");
      let next: Prepared;
      try {
        next = await prepareFile(file);
      } catch (e) {
        setError(errorText(e, "The file could not be read."));
        return;
      }
      if (preparedRef.current) URL.revokeObjectURL(preparedRef.current.previewUrl);
      setPrepared(next);
      setStep("reading");
      try {
        const extracted = await extractResults({
          mime: next.mime,
          data: next.data,
          subject: subjectName,
          className,
          maxMarks: exam.maxMarks,
        });
        if (extracted.length === 0) {
          setError(t("No marks were found in this document. Try a clearer, straighter photo."));
          setStep("upload");
          return;
        }
        setRows(buildRows(extracted, students, uid));
        setShowPreview(false);
        setStep("review");
      } catch (e) {
        setError(errorText(e, "Could not read the document."));
        setStep("upload");
      }
    },
    [className, exam.maxMarks, students, subjectName, errorText, t],
  );

  function downloadTemplate() {
    const blob = new Blob([marksCSVTemplate(students)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exam.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-marks.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** CSV path: no OCR, no API key — the marks come straight from the teacher's file. */
  const handleCSVFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setError("");
      setCsvNotes([]);
      if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
        setError(t("Upload a CSV file (ends with .csv)."));
        return;
      }
      if (file.size > IMPORT_MAX_BYTES) {
        setError(t("The CSV is too large. Use one under 6 MB."));
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        setError(t("The file could not be read."));
        return;
      }
      const parsed = parseMarksCSV(text, subjectName);
      if (parsed.rows.length === 0) {
        setError(
          parsed.errors[0] ??
            t("No marks were found in this file. Fill in the marks column and try again."),
        );
        return;
      }
      const notes = [...parsed.errors];
      if (parsed.skippedEmpty > 0)
        notes.push(
          t("{count} row(s) had no marks and were skipped.", { count: parsed.skippedEmpty }),
        );
      setCsvNotes(notes);
      setCsvName(file.name);
      setRows(buildRows(parsed.rows, students, uid));
      setStep("review");
    },
    [students, subjectName, t],
  );

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void handleFile(e.dataTransfer.files[0]);
  }

  function patch(key: string, change: Partial<ImportRow>, rematchAfter = false) {
    setRows((list) =>
      list.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...change };
        return rematchAfter ? rematch(next, students) : next;
      }),
    );
  }

  function save() {
    let toSave: Record<string, number>;
    try {
      toSave = marksToSave(rows, issues);
    } catch (e) {
      toast.error(errorText(e, "Fix the rows marked in red first."));
      return;
    }
    const count = Object.keys(toSave).length;
    if (count === 0) {
      toast.error(t("There are no marks to save."));
      return;
    }
    update((x) => ({
      ...x,
      exams: x.exams.map((e) =>
        e.id === exam.id ? { ...e, marks: { ...e.marks, ...toSave } } : e,
      ),
    }));
    toast.success(t("{count} mark(s) saved from the imported sheet", { count }));
    onOpenChange(false);
  }

  const visible = rows.filter((r) => !onlyProblems || (issues.get(r.key)?.length ?? 0) > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" /> {t("Import results")}
          </DialogTitle>
          <DialogDescription>
            {exam.name} · {subjectName} · {className} · {t("out of {max}", { max: exam.maxMarks })}
          </DialogDescription>
        </DialogHeader>

        {step === "upload" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("Import method")}>
              <Button
                type="button"
                variant={mode === "csv" ? "default" : "outline"}
                onClick={() => setMode("csv")}
              >
                <FileSpreadsheet /> {t("CSV file")}
              </Button>
              <Button
                type="button"
                variant={mode === "photo" ? "default" : "outline"}
                onClick={() => setMode("photo")}
              >
                <Sparkles /> {t("Photo (OCR)")}
              </Button>
            </div>
            {mode === "csv" ? (
              <div className="flex flex-col items-start gap-3 rounded-xl border px-4 py-6">
                <FileSpreadsheet className="size-8 text-muted-foreground" />
                <div>
                  <p className="font-semibold">{t("Upload a CSV file with the marks")}</p>
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "Download the template — every student in {className} is already listed. Fill in the marks column, save the file, and upload it here. No API key needed, and the marks are exact.",
                      { className },
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={downloadTemplate}>
                    <Download /> {t("Download CSV template")}
                  </Button>
                  <Button type="button" onClick={() => csvInput.current?.click()}>
                    <FileText /> {t("Choose CSV file")}
                  </Button>
                  <input
                    ref={csvInput}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      void handleCSVFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Columns: admissionNo, name, marks. Rows with an empty marks cell are skipped.",
                  )}
                </p>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cn(
                  "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors",
                  dragging ? "border-primary bg-primary/5" : "border-border bg-muted/30",
                )}
              >
                <Upload className="size-8 text-muted-foreground" />
                <div>
                  <p className="font-semibold">{t("Drag and drop the result sheet here")}</p>
                  <p className="text-sm text-muted-foreground">
                    {t("JPG, PNG or PDF · up to 6 MB. A straight, well-lit photo works best.")}
                  </p>
                </div>
                <Button type="button" onClick={() => fileInput.current?.click()}>
                  <FileText /> {t("Choose file")}
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    void handleFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm font-semibold text-destructive">
                {error}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {mode === "csv"
                ? t(
                    "Marks come straight from your file — no automatic reading. Nothing is saved until you review and confirm the marks.",
                  )
                : t(
                    "The sheet is read automatically (OCR) and nothing is saved until you review and confirm the marks.",
                  )}
            </p>
          </div>
        )}

        {step === "reading" && (
          <div className="flex flex-col items-center gap-3 py-14 text-center">
            <Loader2 className="size-8 animate-spin text-primary" />
            <p className="font-semibold">{t("Reading the result sheet…")}</p>
            <p className="text-sm text-muted-foreground">{t("This can take up to a minute.")}</p>
          </div>
        )}

        {step === "review" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">
                {t("{count} rows read", { count: summary.total })}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-emerald-700">
                {t("{count} ready", { count: summary.ready })}
              </span>
              {summary.errors > 0 && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="font-semibold text-destructive">
                    {t("{count} need fixing", { count: summary.errors })}
                  </span>
                </>
              )}
              {summary.unmatched > 0 && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="font-semibold text-destructive">
                    {t("{count} unmatched", { count: summary.unmatched })}
                  </span>
                </>
              )}
            </div>
            {mode === "csv" ? (
              <Notice tone="info">
                {t("Check every mark before saving. Nothing is saved until you confirm below.")}
                {csvNotes.length > 0 && (
                  <ul className="mt-1 list-disc ps-4">
                    {csvNotes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                )}
              </Notice>
            ) : (
              <Notice tone="warning">
                {t(
                  "Automatic reading can misread handwriting. Check every mark against the document before saving.",
                )}
              </Notice>
            )}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)]">
              {prepared ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mb-2 lg:hidden"
                    onClick={() => setShowPreview((v) => !v)}
                  >
                    <FileText /> {showPreview ? t("Hide document") : t("Show document")}
                  </Button>
                  <div
                    className={cn(
                      "overflow-hidden rounded-lg border bg-muted/30 lg:sticky lg:top-0 lg:block",
                      showPreview ? "block" : "hidden",
                    )}
                  >
                    <p className="truncate border-b px-3 py-1.5 text-xs font-semibold">
                      {prepared.fileName}
                    </p>
                    {prepared.isPdf ? (
                      <iframe
                        title={t("Uploaded result sheet")}
                        src={prepared.previewUrl}
                        className="h-[60vh] w-full"
                      />
                    ) : (
                      <div className="max-h-[60vh] overflow-auto">
                        <img
                          src={prepared.previewUrl}
                          alt={t("Uploaded result sheet")}
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border bg-muted/30 p-3 text-sm lg:sticky lg:top-0">
                  <p className="font-semibold">
                    <FileSpreadsheet className="me-1 inline size-4" />
                    {csvName ?? t("CSV file")}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {t("Marks typed by the teacher — no automatic reading.")}
                  </p>
                </div>
              )}

              <div className="min-w-0 space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={onlyProblems}
                    onChange={(e) => setOnlyProblems(e.target.checked)}
                  />
                  {t("Show only rows that need attention")}
                </label>
                <TableWrap>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t("On the sheet")}</th>
                      <th>{t("Student in system")}</th>
                      <th>{t("Marks")}</th>
                      <th>{t("Check")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) => {
                      const list = issues.get(r.key) ?? [];
                      const hasError = list.some((i) => i.level === "error");
                      const index = rows.indexOf(r) + 1;
                      return (
                        <tr
                          key={r.key}
                          className={cn(
                            "align-top",
                            hasError ? "bg-destructive/5" : list.length > 0 ? "bg-warning/10" : "",
                          )}
                        >
                          <td className="text-muted-foreground">{index}</td>
                          <td>
                            <div className="grid gap-1">
                              <Input
                                className="h-8 min-w-36"
                                aria-label={t("Name on row {index}", { index })}
                                placeholder={t("Name")}
                                value={r.name}
                                onChange={(e) => patch(r.key, { name: e.target.value }, true)}
                              />
                              <Input
                                className="h-8 w-28"
                                aria-label={t("Student ID on row {index}", { index })}
                                placeholder={t("ID")}
                                value={r.studentId}
                                onChange={(e) => patch(r.key, { studentId: e.target.value }, true)}
                              />
                            </div>
                          </td>
                          <td>
                            <NativeSelect
                              className={cn("h-9 min-w-40", !r.matchedId && "border-destructive")}
                              aria-label={t("Student for row {index}", { index })}
                              value={r.matchedId ?? ""}
                              onChange={(e) =>
                                patch(r.key, {
                                  matchedId: e.target.value || null,
                                  how: e.target.value ? "manual" : null,
                                  manual: true,
                                })
                              }
                            >
                              <option value="">{t("— Choose student —")}</option>
                              {students.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.fullName} ({s.admissionNo})
                                </option>
                              ))}
                            </NativeSelect>
                          </td>
                          <td>
                            <Input
                              className="h-9 w-20"
                              inputMode="decimal"
                              aria-label={t("Marks for row {index}", { index })}
                              value={r.marks}
                              onChange={(e) => patch(r.key, { marks: e.target.value })}
                            />
                          </td>
                          <td className="min-w-40 text-xs">
                            {list.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="size-4" /> {t("Ready")}
                              </span>
                            ) : (
                              <ul className="space-y-0.5">
                                {list.map((i, n) => (
                                  <li
                                    key={n}
                                    className={cn(
                                      "flex gap-1",
                                      i.level === "error"
                                        ? "font-semibold text-destructive"
                                        : "text-amber-700",
                                    )}
                                  >
                                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                                    {i.message}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="text-destructive"
                              aria-label={t("Remove row {index}", { index })}
                              onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}
                            >
                              <Trash2 />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
                {visible.length === 0 && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    {rows.length === 0 ? t("All rows were removed.") : t("No rows need attention.")}
                  </p>
                )}
                {notOnSheet > 0 && rows.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "{count} student(s) in this class are not on the sheet; their marks stay as they are.",
                      { count: notOnSheet },
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRows([]);
                  setError("");
                  setCsvName(null);
                  setCsvNotes([]);
                  setStep("upload");
                }}
              >
                <ArrowLeft className="rtl:-scale-x-100" /> {t("Choose another file")}
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  onClick={save}
                  disabled={rows.length === 0 || summary.errors > 0}
                >
                  {t("Save Results ({count})", { count: summary.ready })}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
