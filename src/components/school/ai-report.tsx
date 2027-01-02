/**
 * Phase 11 — the visual "AI Report" as a reusable section.
 *
 * The Reports tab and the dashboard render this exact component, so the
 * charts, KPIs and insights can never drift apart. Everything is computed
 * from the school's real data (src/lib/visual-reports) — no external
 * service, nothing invented.
 *
 * Role gating: finance (the two money KPIs, the finance chart and the
 * collection insight) renders only when `showFinance` is true. The
 * dashboard passes true for school_admin / cashier and false for teachers,
 * who never see finance anywhere. The "View full report" link only renders
 * for finance roles too, so a teacher cannot one-click into the Reports
 * page, which shows finance to whoever opens it.
 */
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";

import { BarChart, CHART_COLORS, DonutChart, LineChart } from "@/components/school/charts";
import { Card, CardTitle, EmptyState } from "@/components/school/ui";
import { money, todayISO } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { round2 } from "@/lib/school";
import { useAppState } from "@/lib/store";
import {
  attendanceTrend,
  buildInsights,
  enrollmentByGender,
  examClassAveragesForNewestSet,
  monthlyFinance,
  perClassAttendance,
} from "@/lib/visual-reports";

export function Kpi({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="rounded-lg bg-muted p-3">
      <div className="text-xs text-muted-foreground">{t(label)}</div>
      <div className="text-lg font-extrabold">{value}</div>
    </div>
  );
}

export function AiReportSection({
  showFinance,
  showFullReportLink = false,
}: {
  /** Money KPIs, the finance chart and the collection insight. */
  showFinance: boolean;
  /** "View full report" link to /reports — finance roles only. */
  showFullReportLink?: boolean;
}) {
  const s = useAppState();
  const t = useT();
  const finance = useMemo(() => monthlyFinance(s), [s]);
  const trend = useMemo(() => attendanceTrend(s), [s]);
  const perClass = useMemo(() => perClassAttendance(s), [s]);
  const gender = useMemo(() => enrollmentByGender(s), [s]);
  const exam = useMemo(() => examClassAveragesForNewestSet(s), [s]);
  const insights = useMemo(
    () => buildInsights(s, { includeFinance: showFinance }),
    [s, showFinance],
  );
  const attendanceRate = useMemo(() => {
    let score = 0;
    let counted = 0;
    for (const record of s.attendance) {
      for (const status of Object.values(record.entries)) {
        if (status === "Excused") continue;
        counted += 1;
        if (status === "Present") score += 1;
        else if (status === "Late") score += 0.5;
      }
    }
    return counted === 0 ? null : round2((score / counted) * 100);
  }, [s.attendance]);

  const currentMonth = todayISO().slice(0, 7);
  const latestFinance = finance[finance.length - 1];
  const thisMonthFinance = finance.find((f) => f.month === currentMonth) ?? latestFinance;
  const hasFinance = finance.some((f) => f.collected > 0 || f.invoiced > 0);
  const hasTrend = trend.some((r) => r.ratePct !== null);
  const hasClassAttendance = perClass.some((c) => c.ratePct !== null);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
          {t("AI Report")}
        </h2>
        {showFullReportLink ? (
          <Link to="/reports" className="text-sm font-semibold text-primary">
            {t("View full report")}
          </Link>
        ) : null}
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {showFinance && (
            <>
              <Kpi
                label={t("Collected this month")}
                value={money(thisMonthFinance?.collected ?? 0)}
              />
              <Kpi
                label={t("Outstanding balance")}
                value={money(latestFinance?.outstanding ?? 0)}
              />
            </>
          )}
          <Kpi
            label={t("Attendance rate")}
            value={attendanceRate === null ? "—" : `${attendanceRate}%`}
          />
          <Kpi label={t("Students")} value={String(s.students.length)} />
        </div>
      </Card>

      {showFinance && (
        <Card>
          <CardTitle>{t("Collected vs outstanding by month")}</CardTitle>
          {hasFinance ? (
            <LineChart
              title={t("Collected vs outstanding by month")}
              labels={finance.map((f) => f.month)}
              formatValue={money}
              series={[
                {
                  name: t("Collected"),
                  color: CHART_COLORS.blue,
                  values: finance.map((f) => f.collected),
                },
                {
                  name: t("Outstanding"),
                  color: CHART_COLORS.amber,
                  values: finance.map((f) => f.outstanding),
                },
              ]}
            />
          ) : (
            <EmptyState>{t("No finance data yet.")}</EmptyState>
          )}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("Enrollment by gender")}</CardTitle>
          {gender.total === 0 ? (
            <EmptyState>{t("No students yet.")}</EmptyState>
          ) : (
            <DonutChart
              title={t("Enrollment by gender")}
              centerLabel={t("Students")}
              centerValue={String(gender.total)}
              segments={[
                { label: t("Male"), color: CHART_COLORS.blue, value: gender.male },
                { label: t("Female"), color: CHART_COLORS.pink, value: gender.female },
              ]}
            />
          )}
        </Card>
        <Card>
          <CardTitle>{t("Attendance trend")}</CardTitle>
          {hasTrend ? (
            <LineChart
              title={t("Attendance trend")}
              labels={trend.map((r) => r.month)}
              formatValue={(n) => `${Math.round(n)}%`}
              series={[
                {
                  name: t("Attendance rate"),
                  color: CHART_COLORS.green,
                  values: trend.map((r) => r.ratePct),
                },
              ]}
            />
          ) : (
            <EmptyState>{t("No attendance records yet.")}</EmptyState>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>{t("Attendance by class")}</CardTitle>
        {perClass.length === 0 ? (
          <EmptyState>{t("No classes yet. Add them in Settings.")}</EmptyState>
        ) : !hasClassAttendance ? (
          <EmptyState>{t("No attendance records yet.")}</EmptyState>
        ) : (
          <BarChart
            title={t("Attendance by class")}
            color={CHART_COLORS.green}
            data={perClass.map((c) => ({ label: c.className, value: c.ratePct }))}
          />
        )}
      </Card>

      <Card>
        <CardTitle>
          {t("Exam class averages")}
          {exam.examName ? ` — ${exam.examName}` : ""}
        </CardTitle>
        {!exam.examName ? (
          <EmptyState>{t("No exams yet.")}</EmptyState>
        ) : (
          <BarChart
            title={t("Exam class averages")}
            color={CHART_COLORS.blue}
            data={exam.averages.map((a) => ({ label: a.className, value: a.avgPct }))}
          />
        )}
      </Card>

      <Card>
        <CardTitle>{t("Automatic insights")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t("Computed automatically from this school's real data — no external service.")}
        </p>
        {insights.length === 0 ? (
          <EmptyState>{t("Not enough data for insights yet.")}</EmptyState>
        ) : (
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {insights.map((insight, i) => (
              <li key={i}>{t(insight)}</li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
