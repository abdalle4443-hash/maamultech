import { createFileRoute } from "@tanstack/react-router";
import { Award, Ban, Printer } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  issueCertificate,
  listCertificates,
  revokeCertificate,
  type CertificateRow,
} from "@/lib/backend";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { certificateVerifyUrl } from "@/lib/phase19";
import { useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/certificates")({
  head: () => pageHead("Certificates", "Issue certificates with a QR code anyone can verify."),
  component: CertificatesPage,
});

type Issued = CertificateRow & { verifyCode: string };

function CertificatesPage() {
  const t = useT();
  const session = useSession();
  const state = useAppState();
  const [rows, setRows] = useState<CertificateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [studentId, setStudentId] = useState("");
  const [title, setTitle] = useState("");
  const [achievement, setAchievement] = useState("");
  const [saving, setSaving] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [qrUrl, setQrUrl] = useState("");

  const students = useMemo(
    () => [...state.students].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [state.students],
  );

  const load = useCallback(async () => {
    try {
      setRows(await listCertificates());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load certificates.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.role === "school_admin") void load();
    else setLoading(false);
  }, [load, session?.role]);

  useEffect(() => {
    if (!issued) return;
    const url = certificateVerifyUrl(window.location.origin, issued.number, issued.verifyCode);
    void QRCode.toDataURL(url, { width: 220, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [issued]);

  if (session?.role !== "school_admin") {
    return (
      <PageShell module="certificates">
        <Notice tone="warning">{t("Only the school administrator can issue certificates.")}</Notice>
      </PageShell>
    );
  }

  async function issue(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const cert = await issueCertificate({ studentId, title, achievement });
      setIssued(cert);
      setTitle("");
      setAchievement("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not issue the certificate.");
    } finally {
      setSaving(false);
    }
  }

  async function revoke(id: string) {
    if (!window.confirm(t("Revoke this certificate? Its QR code will show Revoked."))) return;
    try {
      await revokeCertificate(id);
      if (issued?.id === id) setIssued(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke.");
    }
  }

  return (
    <PageShell module="certificates">
      <Card className="no-print">
        <CardTitle>{t("Issue certificate")}</CardTitle>
        <form onSubmit={issue} className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Student")}>
            <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)} required>
              <option value="">—</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Certificate title")}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
              placeholder="e.g. Certificate of Completion"
            />
          </Field>
          <Field label={t("Achievement (optional)")}>
            <Input
              value={achievement}
              onChange={(e) => setAchievement(e.target.value)}
              maxLength={500}
            />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={saving}>
              <Award /> {t("Issue certificate")}
            </Button>
          </div>
        </form>
      </Card>

      {issued && (
        <Card className="text-center">
          <div className="mx-auto max-w-2xl rounded-xl border-4 border-double border-primary/50 px-6 py-8">
            <p className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
              {state.school.name || "MaamulTech"}
            </p>
            <h2 className="mt-2 text-2xl font-extrabold">{issued.title}</h2>
            <p className="mt-4 text-xl font-bold">{issued.studentName}</p>
            {issued.className && (
              <p className="text-sm text-muted-foreground">{issued.className}</p>
            )}
            {issued.achievement && <p className="mt-2">{issued.achievement}</p>}
            <p className="mt-4 text-sm text-muted-foreground">
              {issued.number} · {issued.issuedOn}
            </p>
            {qrUrl && <img src={qrUrl} alt="QR" className="mx-auto mt-4 size-36" />}
            <p className="mt-2 text-xs text-muted-foreground">
              {t("Scan the QR code to verify this certificate.")}
            </p>
          </div>
          <Button className="no-print mt-4" variant="outline" onClick={() => window.print()}>
            <Printer /> {t("Print certificate")}
          </Button>
        </Card>
      )}

      <Card className="no-print">
        <CardTitle>{t("Certificates")}</CardTitle>
        {loading ? (
          <Notice>{t("Loading…")}</Notice>
        ) : rows.length === 0 ? (
          <EmptyState>{t("No certificates issued yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Number</th>
                <th>{t("Student")}</th>
                <th>{t("Certificate title")}</th>
                <th>{t("Class")}</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono text-xs">{row.number}</td>
                  <td className="font-semibold">{row.studentName}</td>
                  <td>{row.title}</td>
                  <td>{row.className}</td>
                  <td>
                    <span
                      className={
                        row.status === "valid"
                          ? "rounded-full bg-success/15 px-2 py-0.5 text-xs font-bold text-success"
                          : "rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-bold text-destructive"
                      }
                    >
                      {row.status === "valid" ? t("Valid") : t("Revoked")}
                    </span>
                  </td>
                  <td>
                    {row.status === "valid" && (
                      <button
                        type="button"
                        onClick={() => void revoke(row.id)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-destructive hover:opacity-70"
                      >
                        <Ban className="size-3.5" /> {t("Revoke")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </PageShell>
  );
}
