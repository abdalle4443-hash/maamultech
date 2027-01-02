import { createFileRoute } from "@tanstack/react-router";
import { Printer, Search } from "lucide-react";
import { useMemo, useState } from "react";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  Notice,
  PageShell,
  StatusBadge,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, money } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { round2, sortStudentsByAdmissionNo, summarizeInvoice } from "@/lib/school";
import { useAppState, useSession } from "@/lib/store";
import { cn } from "@/lib/utils";
import { gradeLabelForOrg, normalizeOrgType, parentChildMadrasaView } from "@/lib/madrasa";
import { useLanguage, useT } from "@/lib/i18n";

export const Route = createFileRoute("/_school/application")({
  head: () =>
    pageHead("Parent Application", "Parent view of a student's attendance, exam results and fees."),
  component: ApplicationPage,
});

function ApplicationPage() {
  const s = useAppState();
  const t = useT();
  const { lang } = useLanguage();
  const session = useSession();
  const isParent = session?.role === "parent";
  const [studentId, setStudentId] = useState("");
  const [query, setQuery] = useState("");
  const st = s.students.find((x) => x.id === studentId);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = sortStudentsByAdmissionNo(s.students);
    if (!term) return list;
    return list.filter(
      (x) =>
        x.fullName.toLowerCase().includes(term) ||
        x.guardianName.toLowerCase().includes(term) ||
        x.admissionNo.toLowerCase().includes(term) ||
        (x.phone || "").toLowerCase().includes(term),
    );
  }, [s.students, query]);

  const data = useMemo(() => {
    if (!st) return null;
    const attendance = s.attendance
      .filter((r) => r.entries[st.id])
      .map((r) => ({ date: r.date, status: r.entries[st.id] }))
      .sort((a, b) => b.date.localeCompare(a.date));
    const results = s.exams
      .filter((e) => e.marks[st.id] !== undefined)
      .map((e) => {
        const pct = round2(((e.marks[st.id] ?? 0) / e.maxMarks) * 100);
        return {
          e,
          mark: e.marks[st.id],
          pct,
          subject: s.subjects.find((x) => x.id === e.subjectId)?.name ?? "—",
        };
      })
      .sort((a, b) => b.e.date.localeCompare(a.e.date));
    const invoices = s.invoices
      .filter((i) => i.studentId === st.id)
      .map((inv) => ({ inv, sum: summarizeInvoice(inv, s.payments) }));
    const balance = round2(invoices.reduce((a, x) => a + x.sum.balance, 0));
    return { attendance, results, invoices, balance };
  }, [s, st]);

  return (
    <PageShell
      module="application"
      description="What a parent would see for their child."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      {isParent ? (
        <Notice>
          {t(
            "Parent portal: this account can only view the child records linked by the school administrator.",
          )}
        </Notice>
      ) : (
        <Notice>
          {t(
            "Parent portal preview. A school administrator can invite a parent and link the account to one or more students.",
          )}
        </Notice>
      )}
      <Card>
        <Field label="Student">
          <div className="relative">
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 ps-9"
              placeholder={t("Search student by name, guardian, admission no. or phone")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </Field>
        {st ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span>
              {t("Selected:")} <strong>{st.fullName}</strong> ({st.admissionNo})
            </span>
            <button
              type="button"
              className="font-semibold text-destructive underline"
              onClick={() => {
                setStudentId("");
                setQuery("");
              }}
            >
              {t("Clear")}
            </button>
          </div>
        ) : (
          <ul className="mt-2 max-h-72 divide-y overflow-y-auto text-sm">
            {matches.length === 0 ? (
              <li className="py-2 text-muted-foreground">{t("No students match your search.")}</li>
            ) : (
              matches.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 py-2 text-start hover:underline"
                    onClick={() => setStudentId(x.id)}
                  >
                    <span>{x.fullName}</span>
                    <span className="text-muted-foreground">
                      {x.admissionNo} · {s.classes.find((c) => c.id === x.classId)?.name ?? ""}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </Card>
      {!st || !data ? (
        <EmptyState>{t("Choose a student to see their records.")}</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="lg:col-span-2">
            <div className="text-lg font-extrabold">{st.fullName}</div>
            <div className="text-sm text-muted-foreground">
              {s.classes.find((c) => c.id === st.classId)?.name} · {t("Guardian")}:{" "}
              {st.guardianName} · {t("Balance due")}{" "}
              <strong className={data.balance > 0 ? "text-destructive" : "text-success"}>
                {money(data.balance)}
              </strong>
            </div>
          </Card>
          <Card>
            <CardTitle>{t("Attendance records")}</CardTitle>
            {data.attendance.length === 0 ? (
              <EmptyState>{t("No attendance recorded.")}</EmptyState>
            ) : (
              <ul className="divide-y text-sm">
                {data.attendance.map((a) => (
                  <li key={a.date} className="flex justify-between py-2">
                    <span>{formatDate(a.date)}</span>
                    <span
                      className={cn(
                        "font-bold",
                        a.status === "Present" && "text-success",
                        a.status === "Absent" && "text-destructive",
                        a.status === "Late" && "text-warning-foreground",
                      )}
                    >
                      {a.status ? t(a.status) : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle>{t("Exam results")}</CardTitle>
            {data.results.length === 0 ? (
              <EmptyState>{t("No exam results yet.")}</EmptyState>
            ) : (
              <ul className="divide-y text-sm">
                {data.results.map((r) => (
                  <li key={r.e.id} className="flex justify-between py-2">
                    <span>
                      {r.e.name} · {r.subject}{" "}
                      <span className="text-muted-foreground">({formatDate(r.e.date)})</span>
                    </span>
                    <span className="font-bold">
                      {r.mark}/{r.e.maxMarks} ·{" "}
                      {gradeLabelForOrg(r.pct, normalizeOrgType(session?.orgType), lang)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {normalizeOrgType(session?.orgType) === "madrasa" &&
            (() => {
              const view = parentChildMadrasaView(s, st.id);
              return (
                <Card className="lg:col-span-2">
                  <CardTitle>{t("Qur'aanka & Subcis")}</CardTitle>
                  <ul className="divide-y text-sm">
                    <li className="py-2">
                      <div className="flex justify-between">
                        <span>{t("Xifdiga Qur'aanka")}</span>
                        <span className="font-bold">
                          {t("{juz} of 30 juz", { juz: view.xifdi.juz })} ·{" "}
                          {lang === "ar" ? view.xifdi.bracketArabic : view.xifdi.bracketSomali}
                          {view.xifdi.currentSurah
                            ? ` · ${t("Current surah")}: ${view.xifdi.currentSurah}`
                            : ""}
                        </span>
                      </div>
                      <div
                        className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-valuenow={view.xifdi.juz}
                        aria-valuemin={0}
                        aria-valuemax={30}
                        aria-label={t("{juz} of 30 juz", { juz: view.xifdi.juz })}
                      >
                        <div
                          className="h-full rounded-full bg-green-600"
                          style={{ width: `${view.xifdi.pct}%` }}
                        />
                      </div>
                      {view.xifdi.updatedAt && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          {t("Last updated")}: {formatDate(view.xifdi.updatedAt)}
                        </div>
                      )}
                    </li>
                    <li className="flex justify-between py-2">
                      <span>{t("Qur'aan lesson")}</span>
                      <span className="font-bold">
                        {view.latestQuran
                          ? `${formatDate(view.latestQuran.date)} · ${view.latestQuran.knew ? t("Knew it") : t("Did not know")}`
                          : "—"}
                      </span>
                    </li>
                    <li className="flex justify-between py-2">
                      <span>{t("Subcis")}</span>
                      <span className="font-bold">
                        {view.latestSubcis
                          ? `${view.latestSubcis.portion} · ${view.latestSubcis.knew ? t("Knew it") : t("Did not know")}`
                          : "—"}
                      </span>
                    </li>
                    <li className="flex justify-between py-2">
                      <span>{t("Advance balance")}</span>
                      <span className="font-bold">{money(view.advanceBalance)}</span>
                    </li>
                  </ul>
                </Card>
              );
            })()}
          <Card className="lg:col-span-2">
            <CardTitle>{t("Fees")}</CardTitle>
            {data.invoices.length === 0 ? (
              <EmptyState>{t("No invoices.")}</EmptyState>
            ) : (
              <ul className="divide-y text-sm">
                {data.invoices.map(({ inv, sum }) => (
                  <li key={inv.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      {inv.number} · {formatDate(inv.date)}
                    </span>
                    <span className="flex items-center gap-2">
                      {money(sum.total)} <StatusBadge status={sum.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </PageShell>
  );
}
