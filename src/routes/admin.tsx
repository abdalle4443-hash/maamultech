import { createFileRoute, Link, useHydrated, useNavigate } from "@tanstack/react-router";
import { LogOut, Printer } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, CardTitle, EmptyState, Notice } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import {
  createInvite,
  createSchoolAdminInvitation,
  deletePlatformSchool,
  enterSchool,
  listApplications,
  listInvites,
  listPlatformSchools,
  revokeInvite,
  reviewApplication,
  setPlatformSchoolStatus,
  setPlatformSchoolType,
  setSchoolLock,
  updatePlatformSubscription,
  type ApplicationRow,
  type InviteRow,
  type PlatformSchoolRow,
  type SubscriptionUpdate,
} from "@/lib/backend";
import { formatDate } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { clearLocalSchoolData, refreshSession, signOut, useSession } from "@/lib/store";

export const Route = createFileRoute("/admin")({
  head: () => pageHead("Platform admin", "Review and approve school applications."),
  component: AdminPage,
});

function AdminPage() {
  const hydrated = useHydrated();
  const session = useSession();
  const navigate = useNavigate();
  const t = useT();
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [schools, setSchools] = useState<PlatformSchoolRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [subscriptionDraft, setSubscriptionDraft] = useState<SubscriptionUpdate | null>(null);
  const [inviteSchoolId, setInviteSchoolId] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteMessage, setInviteMessage] = useState("");
  // Phase 18: invite a NEW school (the school is created when the invite
  // is accepted). The link is shown once — only its hash is stored.
  const [pendingInvites, setPendingInvites] = useState<InviteRow[]>([]);
  const [newSchoolName, setNewSchoolName] = useState("");
  const [newSchoolType, setNewSchoolType] = useState("school");
  const [newSchoolLink, setNewSchoolLink] = useState("");
  const [newSchoolMessage, setNewSchoolMessage] = useState("");
  // Phase 27: school awaiting delete confirmation + the typed name.
  const [deleteTarget, setDeleteTarget] = useState<PlatformSchoolRow | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const isAdmin = session?.platformRole === "super_admin";

  // Phase 29: confirm the session with the server before trusting the
  // local platform role (stale localStorage must not open /admin).
  const [sessionVerified, setSessionVerified] = useState(false);
  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    void refreshSession()
      .catch(() => undefined)
      .finally(() => {
        if (live) setSessionVerified(true);
      });
    return () => {
      live = false;
    };
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated || !sessionVerified) return;
    if (!session) navigate({ to: "/" });
    else if (!isAdmin) navigate({ to: "/dashboard" });
  }, [hydrated, sessionVerified, session, isAdmin, navigate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [applications, allSchools, invites] = await Promise.all([
        listApplications(),
        listPlatformSchools(),
        listInvites(),
      ]);
      setRows(applications);
      setSchools(allSchools);
      setPendingInvites(invites);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load applications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hydrated && sessionVerified && isAdmin) void load();
  }, [hydrated, sessionVerified, isAdmin, load]);

  async function review(row: ApplicationRow, decision: "approve" | "reject") {
    const note =
      decision === "reject" ? (window.prompt("Reason for rejecting (optional):", "") ?? null) : "";
    if (note === null) return;
    if (decision === "approve" && !window.confirm(`Approve "${row.school_name}"?`)) return;
    setBusy(row.school_id);
    try {
      await reviewApplication(row.school_id, decision, note);
      toast.success(decision === "approve" ? "School approved" : "School rejected");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the decision.");
    } finally {
      setBusy(null);
    }
  }

  async function changeSchoolStatus(school: PlatformSchoolRow) {
    const next = school.status === "active" ? "suspended" : "active";
    if (!window.confirm(`${next === "suspended" ? "Suspend" : "Reactivate"} ${school.name}?`))
      return;
    setBusy(school.id);
    try {
      await setPlatformSchoolStatus(school.id, next);
      toast.success(next === "suspended" ? "School suspended" : "School reactivated");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update school status.");
    } finally {
      setBusy(null);
    }
  }

  /** Phase 7 (item 14b): lock or unlock a school (super admin only). */
  async function toggleSchoolLock(school: PlatformSchoolRow) {
    const next = !school.is_locked;
    if (
      !window.confirm(
        next
          ? t("Lock {name}? Locked schools cannot sign in.", { name: school.name })
          : t("Unlock {name}?", { name: school.name }),
      )
    )
      return;
    setBusy(school.id);
    try {
      await setSchoolLock(school.id, next);
      toast.success(next ? t("School locked") : t("School unlocked"));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not update the school lock."));
    } finally {
      setBusy(null);
    }
  }

  /** Phase 27: permanently delete a school. Typing the exact name in the
   *  confirmation dialog is the confirmation; the server checks it again
   *  before deleting anything. (In-page dialog, not window.prompt, so it
   *  works the same on phones and in automated browsers.) */
  function deleteSchool(school: PlatformSchoolRow) {
    setDeleteTarget(school);
    setDeleteConfirmText("");
  }

  async function confirmDeleteSchool() {
    const school = deleteTarget;
    if (!school || deleteConfirmText.trim() !== school.name) return;
    setBusy(school.id);
    try {
      const result = await deletePlatformSchool(school.id, deleteConfirmText.trim());
      toast.success(`"${result.deletedName}" deleted`);
      setDeleteTarget(null);
      setDeleteConfirmText("");
      if (inviteSchoolId === school.id) setInviteSchoolId(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the school.");
    } finally {
      setBusy(null);
    }
  }

  /** Phase 7 (item 9): enter a school as super admin and open its dashboard. */
  async function enterSchoolAsAdmin(school: PlatformSchoolRow) {
    if (!window.confirm(t("Enter {name} as super admin?", { name: school.name }))) return;
    setBusy(school.id);
    try {
      await enterSchool(school.id);
      window.localStorage.setItem(
        "saafi-admin-viewing-school",
        JSON.stringify({ schoolId: school.id, schoolName: school.name }),
      );
      clearLocalSchoolData();
      window.location.href = "/dashboard";
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not enter the school."));
      setBusy(null);
    }
  }

  async function inviteAdmin(school: PlatformSchoolRow) {
    setBusy(school.id);
    setInviteMessage("");
    setInviteLink("");
    try {
      const result = await createSchoolAdminInvitation(school.id);
      setInviteMessage(
        "Invitation link created. Copy the link and share it — it works once and expires in 7 days. The admin chooses their own username and password.",
      );
      setInviteLink(result.invitationUrl);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not invite school admin.");
    } finally {
      setBusy(null);
    }
  }

  /** Phase 18: invite a NEW school. The link is shown once — copy it and
   *  share it with the school (e.g. WhatsApp). The school is created when
   *  the invited admin accepts the link; it expires in 7 days. */
  async function inviteNewSchool() {
    if (!newSchoolName.trim()) {
      setNewSchoolMessage("Enter the new school's name.");
      return;
    }
    setBusy("new-school");
    setNewSchoolMessage("");
    setNewSchoolLink("");
    try {
      const result = await createInvite("school_admin", newSchoolName.trim(), newSchoolType);
      setNewSchoolMessage(
        "Invitation created. Copy the link now — it is shown only once. It works once and expires in 7 days.",
      );
      setNewSchoolLink(result.invitationUrl);
      setNewSchoolName("");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not invite school.");
    } finally {
      setBusy(null);
    }
  }

  /** Phase 18: cancel a pending new-school invitation so a fresh link can
   *  be created (the old link cannot be shown again — only its hash is stored). */
  async function cancelInvite(invite: InviteRow) {
    if (!window.confirm(`Cancel the invitation for ${invite.schoolName ?? "this school"}?`)) return;
    setBusy(invite.id);
    try {
      await revokeInvite(invite.id);
      toast.success("Invitation cancelled");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel the invitation.");
    } finally {
      setBusy(null);
    }
  }

  if (!hydrated || !isAdmin) {
    return <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>;
  }

  function editSubscription(school: PlatformSchoolRow) {
    setSubscriptionDraft({
      schoolId: school.id,
      plan: school.plan,
      billingCycle: school.billing_cycle,
      status: school.subscription_status,
      endsAt: school.subscription_ends_at?.slice(0, 10) ?? null,
      amount: school.amount,
      currency: school.currency,
      studentLimit: school.student_limit,
      staffLimit: school.staff_limit,
      notes: school.subscription_notes,
    });
  }

  async function saveSubscription() {
    if (!subscriptionDraft) return;
    setBusy(subscriptionDraft.schoolId);
    try {
      await updatePlatformSubscription(subscriptionDraft);
      toast.success("School subscription updated");
      setSubscriptionDraft(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update subscription.");
    } finally {
      setBusy(null);
    }
  }

  const pending = rows.filter((r) => r.status === "pending");
  const reviewed = rows.filter((r) => r.status !== "pending");

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-header text-header-foreground shadow-tile">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-3 sm:px-6">
          <div className="leading-none">
            <div className="text-lg font-extrabold tracking-[0.16em]">MaamulTech</div>
            <div className="text-[9px] font-bold tracking-[0.32em] text-header-muted">
              PLATFORM ADMIN
            </div>
          </div>
          <div className="flex items-center gap-2">
            {session?.schoolId && (
              <Link to="/dashboard" className="text-sm font-semibold hover:underline">
                My school
              </Link>
            )}
            <button
              type="button"
              aria-label="Sign out"
              className="grid size-10 place-items-center rounded-full hover:bg-header-foreground/10"
              onClick={() => void signOut({ force: true }).finally(() => navigate({ to: "/" }))}
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 px-3 py-6 sm:px-6">
        {error && <Notice tone="warning">{error}</Notice>}
        <div className="no-print flex justify-end">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> {t("Print")}
          </Button>
        </div>
        <Card>
          <CardTitle>Pending applications ({pending.length})</CardTitle>
          {loading ? (
            <EmptyState>Loading…</EmptyState>
          ) : pending.length === 0 ? (
            <EmptyState>No schools are waiting for approval.</EmptyState>
          ) : (
            <ul className="divide-y">
              {pending.map((r) => (
                <li
                  key={r.application_id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold">{r.school_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.applicant_name}
                      {r.applicant_email ? ` · ${r.applicant_email}` : ""} · applied{" "}
                      {formatDate(r.created_at.slice(0, 10))}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      disabled={busy === r.school_id}
                      onClick={() => void review(r, "approve")}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="outline"
                      className="text-destructive"
                      disabled={busy === r.school_id}
                      onClick={() => void review(r, "reject")}
                    >
                      Reject
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <div className="text-xs font-semibold text-muted-foreground">Total schools</div>
            <div className="mt-1 text-2xl font-extrabold">{schools.length}</div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-muted-foreground">Active schools</div>
            <div className="mt-1 text-2xl font-extrabold">
              {schools.filter((s) => s.status === "active").length}
            </div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-muted-foreground">Students registered</div>
            <div className="mt-1 text-2xl font-extrabold">
              {schools.reduce((n, s) => n + s.student_count, 0).toLocaleString()}
            </div>
          </Card>
        </div>
        <Card>
          <CardTitle>Invite a new school</CardTitle>
          <p className="mb-3 text-sm text-muted-foreground">
            Public signup is closed — a new school joins only through an invitation link you share
            (for example on WhatsApp). The school is created when the invited admin accepts the
            link. The link works once and expires in 7 days.
          </p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void inviteNewSchool();
            }}
          >
            <select
              className="h-10 rounded-md border bg-background px-3"
              value={newSchoolType}
              onChange={(e) => setNewSchoolType(e.target.value)}
              aria-label="Organisation type"
            >
              <option value="school">School</option>
              <option value="madrasa">Madrasa</option>
            </select>
            <input
              className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3"
              placeholder="School / madrasa name"
              value={newSchoolName}
              onChange={(e) => setNewSchoolName(e.target.value)}
            />
            <Button type="submit" disabled={busy === "new-school"}>
              {busy === "new-school" ? "Creating…" : "Create invitation link"}
            </Button>
          </form>
          {newSchoolMessage && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              {newSchoolMessage}
            </p>
          )}
          {newSchoolLink && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
              <span className="min-w-0 flex-1 truncate text-xs">{newSchoolLink}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(newSchoolLink)}
              >
                Copy invite link
              </Button>
            </div>
          )}
          {pendingInvites.length > 0 && (
            <ul className="mt-3 divide-y text-sm">
              {pendingInvites.map((invite) => (
                <li
                  key={invite.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold">{invite.schoolName}</div>
                    <div className="text-xs text-muted-foreground">
                      Invitation link · expires {new Date(invite.expires_at).toLocaleDateString()}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    disabled={busy === invite.id}
                    onClick={() => void cancelInvite(invite)}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardTitle>School directory ({schools.length})</CardTitle>
          {loading ? (
            <EmptyState>Loading schools…</EmptyState>
          ) : schools.length === 0 ? (
            <EmptyState>No schools registered yet.</EmptyState>
          ) : (
            <ul className="divide-y">
              {schools.map((school) => (
                <li
                  key={school.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold">
                      {school.name}{" "}
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold capitalize text-primary">
                        {school.type === "madrasa" ? "Madrasa" : "School"}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {school.email ? `${school.email} · ` : ""}
                      {t("{count} users", { count: school.user_count })} · {school.member_count}{" "}
                      active members · {school.student_count} students
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Plan: <strong className="capitalize">{school.plan}</strong> ·{" "}
                      {school.subscription_status} · {school.amount.toLocaleString()}{" "}
                      {school.currency} / {school.billing_cycle} · Limit: {school.student_count}/
                      {school.student_limit} students
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${school.status === "active" ? "bg-success/15 text-success" : school.status === "suspended" ? "bg-destructive/12 text-destructive" : "bg-warning/15 text-warning"}`}
                    >
                      {school.status}
                    </span>
                    {school.is_locked && (
                      <span className="rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-bold text-destructive">
                        {t("Locked")}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === school.id}
                      onClick={() => {
                        const next = school.type === "madrasa" ? "school" : "madrasa";
                        if (
                          !window.confirm(
                            `Change ${school.name} to ${next}? Menus change for everyone; data is kept.`,
                          )
                        )
                          return;
                        setBusy(school.id);
                        void setPlatformSchoolType(school.id, next)
                          .then(() => load())
                          .catch((e) =>
                            toast.error(e instanceof Error ? e.message : "Could not change type."),
                          )
                          .finally(() => setBusy(null));
                      }}
                    >
                      {school.type === "madrasa" ? "Make school" : "Make madrasa"}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => editSubscription(school)}>
                      Subscription
                    </Button>
                    {school.status !== "pending" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === school.id}
                        onClick={() => void changeSchoolStatus(school)}
                      >
                        {school.status === "active" ? "Suspend" : "Reactivate"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === school.id}
                      onClick={() => void toggleSchoolLock(school)}
                    >
                      {school.is_locked ? t("Unlock") : t("Lock")}
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy === school.id}
                      onClick={() => void enterSchoolAsAdmin(school)}
                    >
                      {t("Enter")}
                    </Button>
                    {school.status === "active" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setInviteSchoolId(school.id);
                          setInviteLink("");
                          setInviteMessage("");
                        }}
                      >
                        Invite admin
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive"
                      disabled={busy === school.id}
                      onClick={() => void deleteSchool(school)}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {inviteSchoolId && (
          <Card>
            <CardTitle>
              Invite school admin · {schools.find((s) => s.id === inviteSchoolId)?.name ?? "School"}
            </CardTitle>
            <p className="mb-3 text-sm text-muted-foreground">
              The invited admin manages only this school&apos;s data — students, invoices, payments,
              attendance, exams, staff and timetable. They cannot see other schools. The invitation
              link expires in 7 days.
            </p>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const school = schools.find((s) => s.id === inviteSchoolId);
                if (school) void inviteAdmin(school);
              }}
            >
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                No email needed — create the link, copy it and share it. The admin chooses their own
                username and password.
              </p>
              <Button type="submit" disabled={busy === inviteSchoolId}>
                {busy === inviteSchoolId ? "Creating…" : "Create invitation link"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInviteSchoolId(null);
                  setInviteLink("");
                  setInviteMessage("");
                }}
              >
                Cancel
              </Button>
            </form>
            {inviteMessage && (
              <p role="status" className="mt-3 text-sm text-muted-foreground">
                {inviteMessage}
              </p>
            )}
            {inviteLink && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
                <span className="min-w-0 flex-1 truncate text-xs">{inviteLink}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void navigator.clipboard.writeText(inviteLink)}
                >
                  Copy invite link
                </Button>
              </div>
            )}
          </Card>
        )}
        {subscriptionDraft && (
          <Card>
            <CardTitle>
              Manage subscription ·{" "}
              {schools.find((s) => s.id === subscriptionDraft.schoolId)?.name ?? "School"}
            </CardTitle>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1 text-sm">
                Plan
                <select
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.plan}
                  onChange={(e) =>
                    setSubscriptionDraft((d) =>
                      d ? { ...d, plan: e.target.value as SubscriptionUpdate["plan"] } : d,
                    )
                  }
                >
                  <option value="trial">Trial</option>
                  <option value="basic">Basic</option>
                  <option value="standard">Standard</option>
                  <option value="premium">Premium</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              <label className="space-y-1 text-sm">
                Subscription status
                <select
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.status}
                  onChange={(e) =>
                    setSubscriptionDraft((d) =>
                      d ? { ...d, status: e.target.value as SubscriptionUpdate["status"] } : d,
                    )
                  }
                >
                  <option value="trial">Trial</option>
                  <option value="active">Active</option>
                  <option value="past_due">Past due</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <label className="space-y-1 text-sm">
                Billing cycle
                <select
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.billingCycle}
                  onChange={(e) =>
                    setSubscriptionDraft((d) =>
                      d
                        ? {
                            ...d,
                            billingCycle: e.target.value as SubscriptionUpdate["billingCycle"],
                          }
                        : d,
                    )
                  }
                >
                  <option value="free">Free</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>
              <label className="space-y-1 text-sm">
                Amount
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.amount}
                  onChange={(e) =>
                    setSubscriptionDraft((d) => (d ? { ...d, amount: Number(e.target.value) } : d))
                  }
                />
              </label>
              <label className="space-y-1 text-sm">
                Currency
                <input
                  maxLength={3}
                  className="h-10 w-full rounded-md border bg-background px-3 uppercase"
                  value={subscriptionDraft.currency}
                  onChange={(e) =>
                    setSubscriptionDraft((d) => (d ? { ...d, currency: e.target.value } : d))
                  }
                />
              </label>
              <label className="space-y-1 text-sm">
                End date
                <input
                  type="date"
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.endsAt ?? ""}
                  onChange={(e) =>
                    setSubscriptionDraft((d) => (d ? { ...d, endsAt: e.target.value || null } : d))
                  }
                />
              </label>
              <label className="space-y-1 text-sm">
                Student limit
                <input
                  type="number"
                  min="1"
                  step="1"
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.studentLimit}
                  onChange={(e) =>
                    setSubscriptionDraft((d) =>
                      d ? { ...d, studentLimit: Number(e.target.value) } : d,
                    )
                  }
                />
              </label>
              <label className="space-y-1 text-sm">
                Staff limit
                <input
                  type="number"
                  min="1"
                  step="1"
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={subscriptionDraft.staffLimit}
                  onChange={(e) =>
                    setSubscriptionDraft((d) =>
                      d ? { ...d, staffLimit: Number(e.target.value) } : d,
                    )
                  }
                />
              </label>
              <label className="space-y-1 text-sm sm:col-span-2 lg:col-span-3">
                Admin notes
                <textarea
                  rows={2}
                  maxLength={1000}
                  className="w-full rounded-md border bg-background p-3"
                  value={subscriptionDraft.notes ?? ""}
                  onChange={(e) =>
                    setSubscriptionDraft((d) => (d ? { ...d, notes: e.target.value } : d))
                  }
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Changing a plan or limit records a subscription history event. Student and staff
              limits are enforced when new student records are saved or teacher/cashier invitations
              are created. Subscription status and end dates also gate new account provisioning.
            </p>
            <div className="mt-3 flex gap-2">
              <Button
                disabled={busy === subscriptionDraft.schoolId}
                onClick={() => void saveSubscription()}
              >
                {busy === subscriptionDraft.schoolId ? "Saving…" : "Save subscription"}
              </Button>
              <Button variant="outline" onClick={() => setSubscriptionDraft(null)}>
                Cancel
              </Button>
            </div>
          </Card>
        )}
        <Card>
          <CardTitle>Reviewed ({reviewed.length})</CardTitle>
          {reviewed.length === 0 ? (
            <EmptyState>Nothing reviewed yet.</EmptyState>
          ) : (
            <ul className="divide-y text-sm">
              {reviewed.map((r) => (
                <li key={r.application_id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <div className="font-semibold">{r.school_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.applicant_email}
                      {r.review_note ? ` · ${r.review_note}` : ""}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                      r.status === "approved"
                        ? "bg-success/15 text-success"
                        : "bg-destructive/12 text-destructive"
                    }`}
                  >
                    {r.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </main>
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Delete ${deleteTarget.name}`}
        >
          <div className="w-full max-w-md rounded-xl bg-background p-5 shadow-xl">
            <div className="text-base font-extrabold">
              Delete “{deleteTarget.name}” permanently?
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              This deletes the school and ALL its data ({deleteTarget.student_count} students,
              invoices, payments, attendance, exams, staff). It cannot be undone.
            </p>
            <label className="mt-4 block space-y-1 text-sm">
              Type the school name exactly to confirm:
              <input
                className="h-10 w-full rounded-md border bg-background px-3"
                placeholder={deleteTarget.name}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                autoFocus
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={busy === deleteTarget.id}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmText("");
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={
                  busy === deleteTarget.id || deleteConfirmText.trim() !== deleteTarget.name
                }
                onClick={() => void confirmDeleteSchool()}
              >
                {busy === deleteTarget.id ? "Deleting…" : "Delete permanently"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
