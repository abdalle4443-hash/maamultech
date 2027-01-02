import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CardTitle, Field, NativeSelect } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { uid } from "@/lib/format";
import {
  applyPromotion,
  nextAcademicYear,
  parseStudentsCSV,
  studentsCSVTemplate,
  type ParsedStudentRow,
} from "@/lib/bulk-import";
import { useT } from "@/lib/i18n";
import { issueNumber } from "@/lib/school";
import { normalizeOrgType } from "@/lib/madrasa";
import { update, useAppState, useSession } from "@/lib/store";

/** Bulk student registration from a CSV file (§10). */
export function BulkImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [parsed, setParsed] = useState<ParsedStudentRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function close() {
    setParsed(null);
    setFileName("");
    onClose();
  }

  function downloadTemplate() {
    const blob = new Blob([studentsCSVTemplate(s)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "students-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setParsed(parseStudentsCSV(text, s));
  }

  const valid = (parsed ?? []).filter((r) => r.data);
  const invalid = (parsed ?? []).filter((r) => !r.data);

  function importValid() {
    if (valid.length === 0) return;
    let imported = 0;
    update((x) => {
      let counters = x.counters;
      const existing = x.students.map((y) => y.admissionNo);
      const added = valid.map((r) => {
        const issued = issueNumber(counters, "S", existing, 3);
        counters = issued.counters;
        existing.push(issued.number);
        return {
          id: uid(),
          admissionNo: issued.number,
          createdAt: new Date().toISOString(),
          ...r.data!,
        };
      });
      imported = added.length;
      return { ...x, counters, students: [...x.students, ...added] };
    });
    toast.success(
      t("{count} students imported.", { count: imported }) +
        (invalid.length > 0
          ? ` ${t("{count} rows skipped because of errors.", { count: invalid.length })}`
          : ""),
    );
    close();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Bulk import students")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t(
              "Upload a CSV file with one student per row. Every row is checked first — rows with errors are shown below and skipped, valid rows are imported at once.",
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("Columns:")}{" "}
            {isMadrasa
              ? "fullName, gender, class, scholarship, sponsor, guardianName, phone, juz."
              : "fullName, gender, class, scholarship, sponsor, guardianName, phone, address, boarding, employeeSponsored."}{" "}
            {t("The template includes 2 example students — replace them with your own.")}
            {isMadrasa
              ? ` ${t("Optional madrasa column: juz (or xifdiJuz), the memorised juz count 0–30.")}`
              : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={downloadTemplate}>
              {t("Download CSV template")}
            </Button>
            <Button variant="outline" onClick={() => inputRef.current?.click()}>
              {t("Choose a CSV file")}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </div>
          {fileName && (
            <p className="text-sm font-semibold">
              {fileName} —{" "}
              {t("{valid} valid · {invalid} with errors", {
                valid: valid.length,
                invalid: invalid.length,
              })}
            </p>
          )}
          {parsed && (
            <>
              <div className="max-h-72 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-start text-xs text-muted-foreground">
                      <th className="px-3 py-2">{t("Row")}</th>
                      <th className="px-3 py-2">{t("Student")}</th>
                      <th className="px-3 py-2">{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.map((r) => (
                      <tr key={r.line} className="border-b last:border-0">
                        <td className="px-3 py-2">{r.line}</td>
                        <td className="px-3 py-2 font-semibold">{r.fullName}</td>
                        <td className="px-3 py-2">
                          {r.data ? (
                            <span className="font-semibold text-success">{t("Valid")}</span>
                          ) : (
                            <span className="text-destructive">{r.errors.join(" ")}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button disabled={valid.length === 0} onClick={importValid} className="h-10">
                {t("Import {count} students", { count: valid.length })}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Year-end promotion: move a whole class to the next class (§10). */
export function PromotionDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const s = useAppState();
  const [fromId, setFromId] = useState(s.classes[0]?.id ?? "");
  const [toId, setToId] = useState(s.classes[1]?.id ?? "");
  const [year, setYear] = useState(nextAcademicYear(s.academicYear));
  const [repeatIds, setRepeatIds] = useState<Set<string>>(new Set());

  const students = useMemo(
    () =>
      s.students
        .filter((st) => st.classId === fromId)
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [s.students, fromId],
  );

  function pickFrom(id: string) {
    setFromId(id);
    setRepeatIds(new Set());
    const idx = s.classes.findIndex((c) => c.id === id);
    const next = s.classes[idx + 1] ?? s.classes.find((c) => c.id !== id);
    setToId(next?.id ?? "");
  }

  function toggleRepeat(id: string) {
    setRepeatIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirm() {
    if (!fromId || !toId) {
      toast.error(t("Choose the class to promote and the target class."));
      return;
    }
    if (fromId === toId) {
      toast.error(t("The target class must be different from the current class."));
      return;
    }
    if (!year.trim()) {
      toast.error(t("Enter the new academic year."));
      return;
    }
    const res = applyPromotion(s, {
      classId: fromId,
      targetClassId: toId,
      repeatIds,
      newAcademicYear: year.trim(),
    });
    update((x) => ({ ...x, students: res.students, academicYear: res.academicYear }));
    toast.success(
      t("{moved} students promoted, {repeated} repeat.", {
        moved: res.moved,
        repeated: res.repeated,
      }),
    );
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Promote class")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t(
              "Move a whole class to the next class and academic year. Students marked repeat stay in the same class. Every promoted student gets a history entry.",
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("From class")} required>
              <NativeSelect value={fromId} onChange={(e) => pickFrom(e.target.value)}>
                {s.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("To class")} required>
              <NativeSelect value={toId} onChange={(e) => setToId(e.target.value)}>
                {s.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("New academic year")} required>
              <Input
                className="h-10"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2027–2028"
              />
            </Field>
          </div>
          {students.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("No students in this class.")}</p>
          ) : (
            <>
              <CardTitle>
                {t("Students")} ({students.length})
              </CardTitle>
              <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
                {students.map((st) => (
                  <li
                    key={st.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span className="font-semibold">{st.fullName}</span>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={repeatIds.has(st.id)}
                        onChange={() => toggleRepeat(st.id)}
                      />
                      {t("Repeat")}
                    </label>
                  </li>
                ))}
              </ul>
              <Button onClick={confirm} className="h-10">
                {t("Confirm promotion")} ({students.length - repeatIds.size} {t("promoted")},{" "}
                {repeatIds.size} {t("repeat")})
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
