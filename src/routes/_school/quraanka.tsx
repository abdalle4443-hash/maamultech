import { createFileRoute } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { queueQuranLessonMessages } from "@/lib/backend";
import { LiiskaCasSection } from "@/components/school/LiiskaCas";
import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { update, useAppState } from "@/lib/store";
import { formatCurrentSurah } from "@/lib/surahs";

export const Route = createFileRoute("/_school/quraanka")({
  head: () => pageHead("Qur'aanka", "Daily Qur'aan lesson marks."),
  component: QuraankaPage,
});

/** Phase 33 madrasa: teacher marks who knew today's Qur'aan lesson. */
function QuraankaPage() {
  const s = useAppState();
  const t = useT();
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const students = useMemo(
    () => s.students.filter((st) => st.classId === classId && st.isActive !== false),
    [s.students, classId],
  );
  const marks = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const m of s.quranLessonMarks ?? [])
      if (m.date === date && m.classId === classId) map.set(m.studentId, m.knew);
    return map;
  }, [s.quranLessonMarks, date, classId]);

  function mark(studentId: string, knew: boolean) {
    update((x) => {
      const rest = (x.quranLessonMarks ?? []).filter(
        (m) => !(m.studentId === studentId && m.date === date),
      );
      return {
        ...x,
        quranLessonMarks: [
          ...rest,
          {
            id: uid(),
            studentId,
            classId,
            date,
            knew,
            note: note.trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
    if (!knew) {
      // Parent notice: exact Somali text via textbee queue when enabled.
      // No approved WhatsApp template exists for this wording.
      void queueQuranLessonMessages({ date, studentIds: [studentId] })
        .then((r) => {
          if (r.queued > 0) toast.success(t("Parent message queued"));
          else if (r.note === "no-whatsapp-template")
            toast.info(
              t(
                "No WhatsApp template for this message yet — it sends only with Automatic SMS (textbee) turned on.",
              ),
            );
        })
        .catch(() => undefined);
    }
  }

  return (
    <PageShell module="quraanka" description={t("Who knew today's Qur'aan lesson?")}>
      <Card>
        <CardTitle>{t("Qur'aanka")}</CardTitle>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Field label={t("Class / level")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Date")}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t("Lesson / surah (optional)")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {students.length === 0 ? (
          <EmptyState>{t("No students in this class yet.")}</EmptyState>
        ) : (
          <ul className="divide-y">
            {students.map((st) => {
              const knew = marks.get(st.id);
              return (
                <li key={st.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="font-semibold">{st.fullName}</div>
                    <div className="text-xs text-muted-foreground">
                      {st.admissionNo}
                      {st.currentSurah
                        ? ` · ${t("Current surah")}: ${formatCurrentSurah(st.currentSurah)}`
                        : ""}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant={knew === true ? "default" : "outline"}
                      className={knew === true ? "bg-green-600 hover:bg-green-700" : ""}
                      onClick={() => mark(st.id, true)}
                    >
                      <Check /> {t("Knew it")}
                    </Button>
                    <Button
                      type="button"
                      variant={knew === false ? "destructive" : "outline"}
                      onClick={() => mark(st.id, false)}
                    >
                      <X /> {t("Did not know")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <LiiskaCasSection />
    </PageShell>
  );
}
