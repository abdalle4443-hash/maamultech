import { useMemo, useState } from "react";

import { Card, CardTitle, EmptyState } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { formatDate, todayISO } from "@/lib/format";
import { useLanguage, useT } from "@/lib/i18n";
import { liiskaCas, shiftWeek, type LiiskaCasEntry, type WeekDay } from "@/lib/madrasa";
import { useAppState } from "@/lib/store";

/**
 * Phase 35 madrasa Liiska Cas (red list): students who did not know the
 * Qur'aan lesson on 2+ days, or were absent 2+ days, in the
 * Sabti–Khamiis week. Shown on the Qur'aanka page and the dashboard.
 */
export function LiiskaCasSection() {
  const s = useAppState();
  const t = useT();
  const { lang } = useLanguage();
  const [weekDate, setWeekDate] = useState(todayISO());
  const red = useMemo(() => liiskaCas(s, weekDate), [s, weekDate]);
  const dayName = (d: WeekDay) => (lang === "ar" ? d.arabic : d.somali);
  const first = red.week[0]!;
  const last = red.week[red.week.length - 1]!;

  return (
    <Card className="border-destructive/40">
      <CardTitle>
        <span className="text-destructive">{t("Liiska Cas")}</span> ({red.lesson.length} +{" "}
        {red.absent.length})
      </CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Students who did not know the lesson, or were absent, 2 or more days this week (Sabti–Khamiis).",
        )}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setWeekDate(shiftWeek(weekDate, -1))}
        >
          ◀ {t("Previous week")}
        </Button>
        <span className="text-sm font-semibold">
          {dayName(first)} {formatDate(first.date)} – {dayName(last)} {formatDate(last.date)}
        </span>
        <Button type="button" variant="outline" onClick={() => setWeekDate(shiftWeek(weekDate, 1))}>
          {t("Next week")} ▶
        </Button>
      </div>

      {red.lesson.length === 0 && red.absent.length === 0 ? (
        <EmptyState>{t("Liiska cas cidna kuma jirto todobaadkan.")}</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <LiiskaCasGroup
            title={t("Casharka garan waayay (2+ maalmood)")}
            entries={red.lesson}
            week={red.week}
          />
          <LiiskaCasGroup title={t("Maqnaa (2+ maalmood)")} entries={red.absent} week={red.week} />
        </div>
      )}
    </Card>
  );
}

function LiiskaCasGroup({
  title,
  entries,
  week,
}: {
  title: string;
  entries: LiiskaCasEntry[];
  week: WeekDay[];
}) {
  const s = useAppState();
  const t = useT();
  const { lang } = useLanguage();
  const dayLabel = (date: string) => {
    const day = week.find((d) => d.date === date);
    const name = day ? (lang === "ar" ? day.arabic : day.somali) : "";
    return `${name} ${formatDate(date)}`.trim();
  };

  return (
    <div>
      <h3 className="mb-2 font-bold text-destructive">
        {title} ({entries.length})
      </h3>
      {entries.length === 0 ? (
        <EmptyState>{t("Liiska cas cidna kuma jirto todobaadkan.")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border border-destructive/30">
          {entries.map(({ student, dates, count }) => (
            <li key={student.id} className="px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{student.fullName}</span>
                <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-destructive-foreground">
                  {t("{count} maalmood", { count })}
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {student.admissionNo} · {t("Class")}:{" "}
                {s.classes.find((c) => c.id === student.classId)?.name ?? "—"} · {t("Guardian")}:{" "}
                {student.guardianName} · {t("Phone")}: {student.phone}
              </div>
              <div className="text-xs font-semibold text-destructive">
                {dates.map(dayLabel).join(" · ")}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
