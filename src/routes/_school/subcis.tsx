import { createFileRoute } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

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
import { update, useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/subcis")({
  head: () => pageHead("Subcis", "Class subcis portions and marks."),
  component: SubcisPage,
});

/** Phase 33 madrasa: teacher sets each class subcis; mark who knew it. */
function SubcisPage() {
  const s = useAppState();
  const session = useSession();
  const t = useT();
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [date, setDate] = useState(todayISO());
  const [portion, setPortion] = useState("");

  const subcis = useMemo(
    () =>
      [...(s.subcis ?? [])]
        .filter((x) => x.classId === classId)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [s.subcis, classId],
  );
  const current = subcis.find((x) => x.date === date) ?? subcis[0] ?? null;
  const students = useMemo(
    () => s.students.filter((st) => st.classId === classId && st.isActive !== false),
    [s.students, classId],
  );
  const marks = useMemo(() => {
    const map = new Map<string, boolean>();
    if (current)
      for (const m of s.subcisMarks ?? [])
        if (m.subcisId === current.id) map.set(m.studentId, m.knew);
    return map;
  }, [s.subcisMarks, current]);

  function addSubcis(e: FormEvent) {
    e.preventDefault();
    if (!classId || !portion.trim()) {
      toast.error(t("Choose a class and write the subcis portion."));
      return;
    }
    update((x) => ({
      ...x,
      subcis: [
        ...(x.subcis ?? []).filter((y) => !(y.classId === classId && y.date === date)),
        {
          id: uid(),
          classId,
          date,
          portion: portion.trim(),
          createdBy: session?.username ?? "",
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setPortion("");
    toast.success(t("Subcis saved"));
  }

  function mark(studentId: string, knew: boolean) {
    if (!current) return;
    update((x) => ({
      ...x,
      subcisMarks: [
        ...(x.subcisMarks ?? []).filter(
          (m) => !(m.subcisId === current.id && m.studentId === studentId),
        ),
        { id: uid(), subcisId: current.id, studentId, knew },
      ],
    }));
  }

  return (
    <PageShell module="subcis" description={t("Class subcis: who knew it, who did not.")}>
      <Card>
        <CardTitle>{t("Subcis")}</CardTitle>
        <form onSubmit={addSubcis} className="mb-4 grid gap-3 sm:grid-cols-4">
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
          <Field label={t("Subcis portion")} className="sm:col-span-2">
            <div className="flex gap-2">
              <Input
                value={portion}
                onChange={(e) => setPortion(e.target.value)}
                placeholder={t("e.g. Al-Mulk 1–10")}
              />
              <Button type="submit">{t("Save subcis")}</Button>
            </div>
          </Field>
        </form>

        {current ? (
          <>
            <p className="mb-3 text-sm">
              <span className="font-bold">{current.date}</span> · {current.portion}
            </p>
            {students.length === 0 ? (
              <EmptyState>{t("No students in this class yet.")}</EmptyState>
            ) : (
              <ul className="divide-y">
                {students.map((st) => {
                  const knew = marks.get(st.id);
                  return (
                    <li
                      key={st.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="font-semibold">{st.fullName}</div>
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
          </>
        ) : (
          <EmptyState>{t("No subcis for this class yet — add one above.")}</EmptyState>
        )}

        {subcis.length > 1 && (
          <div className="mt-4 border-t pt-3 text-sm text-muted-foreground">
            {subcis.slice(0, 10).map((x) => (
              <div key={x.id}>
                {x.date} · {x.portion}
              </div>
            ))}
          </div>
        )}
      </Card>
    </PageShell>
  );
}
