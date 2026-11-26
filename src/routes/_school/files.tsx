import { createFileRoute } from "@tanstack/react-router";
import {
  Download,
  File as FileIcon,
  FileImage,
  FilePlus2,
  FileText,
  Printer,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  SampleNotice,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteFile,
  downloadFile,
  listFiles,
  uploadFile,
  type UploadedFileRow,
} from "@/lib/backend";
import { downloadCSV, downloadExcel, downloadPDF } from "@/lib/export";
import { formatDate, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { getSchoolLogoDataUrl } from "@/lib/school-logo";
import { update, useAppState, useSession } from "@/lib/store";
import { DOCUMENT_TYPES, type DocumentType } from "@/lib/types";

export const Route = createFileRoute("/_school/files")({
  head: () =>
    pageHead(
      "File Management",
      "A register of student documents and school files held by the school.",
    ),
  component: FilesPage,
});

function FilesPage() {
  const s = useAppState();
  const t = useT();
  const [q, setQ] = useState("");
  const [f, setF] = useState({
    name: "",
    type: DOCUMENT_TYPES[0] as DocumentType,
    studentId: "",
    date: todayISO(),
    notes: "",
  });

  function add(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) {
      toast.error("Enter a document name.");
      return;
    }
    if (!f.date) {
      toast.error("Enter the document date.");
      return;
    }
    update((x) => ({
      ...x,
      documents: [
        ...x.documents,
        {
          id: uid(),
          name: f.name.trim(),
          type: f.type,
          studentId: f.studentId || null,
          date: f.date,
          notes: f.notes.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setF({
      name: "",
      type: DOCUMENT_TYPES[0] as DocumentType,
      studentId: "",
      date: todayISO(),
      notes: "",
    });
    toast.success("Document record added");
  }

  const docs = [...s.documents]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((d) => {
      const term = q.trim().toLowerCase();
      if (!term) return true;
      const studentName = s.students.find((st) => st.id === d.studentId)?.fullName ?? "";
      return (
        d.name.toLowerCase().includes(term) ||
        d.type.toLowerCase().includes(term) ||
        studentName.toLowerCase().includes(term) ||
        (d.notes ?? "").toLowerCase().includes(term)
      );
    });

  return (
    <PageShell
      module="files"
      description="A register of the documents the school holds — who they belong to and where they are kept."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <Notice tone="warning">
        {t(
          "The register below describes paper files and where they are kept. Real files can be uploaded in the “Uploaded files” section below.",
        )}
      </Notice>
      <SampleNotice />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
        <Card>
          <CardTitle>Add document record</CardTitle>
          <form onSubmit={add} className="grid gap-3">
            <Field label="Document name" required>
              <Input
                className="h-10"
                placeholder="e.g. Birth certificate — Ahmed Hassan Ali"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </Field>
            <Field label="Type" required>
              <NativeSelect
                value={f.type}
                onChange={(e) =>
                  setF({ ...f, type: e.target.value as (typeof DOCUMENT_TYPES)[number] })
                }
              >
                {DOCUMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Linked student (optional)">
              <NativeSelect
                value={f.studentId}
                onChange={(e) => setF({ ...f, studentId: e.target.value })}
              >
                <option value="">School document (no student)</option>
                {s.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Date" required>
              <Input
                className="h-10"
                type="date"
                value={f.date}
                onChange={(e) => setF({ ...f, date: e.target.value })}
              />
            </Field>
            <Field label="Notes (where is it kept?)">
              <Textarea
                rows={2}
                placeholder="e.g. Office file cabinet, drawer 2"
                value={f.notes}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
              />
            </Field>
            <Button type="submit" className="h-10">
              <FilePlus2 /> Add document
            </Button>
          </form>
        </Card>
        <Card>
          <CardTitle>Documents ({docs.length})</CardTitle>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder="Search document, student or type"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {docs.length === 0 ? (
            <EmptyState>
              {s.documents.length === 0
                ? "No documents recorded yet."
                : "No documents match your search."}
            </EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Type</th>
                  <th className="hidden sm:table-cell">Student</th>
                  <th className="whitespace-nowrap">Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="font-semibold">{d.name}</div>
                      {d.notes && <div className="text-xs text-muted-foreground">{d.notes}</div>}
                    </td>
                    <td className="whitespace-nowrap">{d.type}</td>
                    <td className="hidden sm:table-cell">
                      {d.studentId
                        ? (s.students.find((st) => st.id === d.studentId)?.fullName ?? "—")
                        : "School"}
                    </td>
                    <td className="whitespace-nowrap">{formatDate(d.date)}</td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={`Delete ${d.name}`}
                        onClick={() => {
                          if (!window.confirm(`Delete document record "${d.name}"?`)) return;
                          update((x) => ({
                            ...x,
                            documents: x.documents.filter((v) => v.id !== d.id),
                          }));
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
      <UploadedFiles />
    </PageShell>
  );
}

/** Phase 7 (item 6): real file uploads — bytes go to the server disk. */
const UPLOAD_CATEGORIES = ["Documents", "Scans", "Photos", "Other"] as const;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileIcon(mime: string) {
  if (mime.startsWith("image/")) return FileImage;
  if (mime === "application/pdf" || mime.startsWith("text/")) return FileText;
  return FileIcon;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? (result.split(",")[1] ?? "") : result);
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

function base64ToBlob(data: string, mime: string): Blob {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}

function UploadedFiles() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const [rows, setRows] = useState<UploadedFileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [category, setCategory] = useState<(typeof UPLOAD_CATEGORIES)[number]>("Documents");
  const [studentId, setStudentId] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const canDelete = session?.role === "school_admin";

  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(s.school.logoFileId).then((url) => {
      if (live) setLogoDataUrl(url);
    });
    return () => {
      live = false;
    };
  }, [s.school.logoFileId]);

  async function load() {
    setLoading(true);
    try {
      setRows(await listFiles());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Could not load uploaded files."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload() {
    if (files.length === 0) {
      toast.error(t("Choose at least one file to upload."));
      return;
    }
    setUploading(true);
    let ok = 0;
    for (const file of files) {
      try {
        const data = await readAsBase64(file);
        await uploadFile({
          name: file.name,
          mime: file.type || "application/octet-stream",
          data,
          category,
          studentId: studentId || null,
        });
        ok += 1;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("Could not upload the file."));
      }
    }
    setUploading(false);
    if (ok > 0) {
      toast.success(t("{count} file(s) uploaded.", { count: ok }));
      setFiles([]);
      setInputKey((k) => k + 1);
      await load();
    }
  }

  async function download(row: UploadedFileRow) {
    try {
      const f = await downloadFile(row.id);
      const url = URL.createObjectURL(base64ToBlob(f.data, f.mime));
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Could not download the file."));
    }
  }

  async function remove(row: UploadedFileRow) {
    if (!window.confirm(t('Delete the uploaded file "{name}"?', { name: row.name }))) return;
    try {
      await deleteFile(row.id);
      toast.success(t("File deleted"));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Could not delete the file."));
    }
  }

  const exportColumns = ["File", "Category", "Student", "Size", "Uploaded by", "Date"];
  const exportRows = rows.map((r) => [
    r.name,
    r.category,
    r.studentId
      ? (s.students.find((st) => st.id === r.studentId)?.fullName ?? "—")
      : "—",
    formatSize(r.size),
    r.uploadedBy,
    formatDate(r.createdAt.slice(0, 10)),
  ]);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{t("Upload files")}</CardTitle>
        <div className="grid gap-3">
          <Field label={t("Files")} required>
            <Input
              key={inputKey}
              className="h-10"
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              aria-label={t("Choose files to upload")}
            />
            {files.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("{count} file(s) selected.", { count: files.length })}
              </p>
            )}
          </Field>
          <Field label={t("Category")} required>
            <NativeSelect
              value={category}
              onChange={(e) => setCategory(e.target.value as (typeof UPLOAD_CATEGORIES)[number])}
            >
              {UPLOAD_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Linked student (optional)")}>
            <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">{t("School file (no student)")}</option>
              {s.students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button className="h-10" onClick={() => void upload()} disabled={uploading}>
            <Upload /> {uploading ? t("Uploading…") : t("Upload")}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t(
              "Maximum 10 MB per file. Files are stored on this server's disk — this works on localhost; a hosted deploy will need cloud storage.",
            )}
          </p>
        </div>
      </Card>
      <Card>
        <CardTitle
          right={
            rows.length > 0 ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadExcel("uploaded-files.xlsx", exportColumns, exportRows, {
                      schoolName: s.school.name,
                    })
                  }
                >
                  {t("Excel")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadCSV("uploaded-files.csv", exportColumns, exportRows)}
                >
                  {t("CSV")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadPDF("uploaded-files.pdf", t("Uploaded files"), exportColumns, exportRows, {
                      schoolName: s.school.name,
                      logoDataUrl,
                    })
                  }
                >
                  {t("PDF")}
                </Button>
              </span>
            ) : undefined
          }
        >
          {t("Uploaded files")} ({rows.length})
        </CardTitle>
        {loading ? (
          <EmptyState>{t("Loading…")}</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState>{t("No files uploaded yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("File")}</th>
                <th>{t("Category")}</th>
                <th className="hidden sm:table-cell">{t("Student")}</th>
                <th className="whitespace-nowrap">{t("Size")}</th>
                <th className="hidden sm:table-cell">{t("Date")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const Icon = fileIcon(r.mime);
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{r.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {r.uploadedBy || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap">{r.category}</td>
                    <td className="hidden sm:table-cell">
                      {r.studentId
                        ? (s.students.find((st) => st.id === r.studentId)?.fullName ?? "—")
                        : t("School")}
                    </td>
                    <td className="whitespace-nowrap">{formatSize(r.size)}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">
                      {formatDate(r.createdAt.slice(0, 10))}
                    </td>
                    <td className="whitespace-nowrap">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("Download {name}", { name: r.name })}
                        onClick={() => void download(r)}
                      >
                        <Download />
                      </Button>
                      {canDelete && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive"
                          aria-label={t("Delete {name}", { name: r.name })}
                          onClick={() => void remove(r)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
