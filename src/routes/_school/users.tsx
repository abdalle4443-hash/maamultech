import { createFileRoute } from "@tanstack/react-router";
import { Copy, Eye, KeyRound, Lock, LockOpen, Printer, Search, Trash2 } from "lucide-react";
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { formatDate } from "@/lib/format";
import { pageHead } from "@/lib/head";
import {
  adminResetPassword,
  createInvite,
  downloadFile,
  listInvites,
  listSchoolUsers,
  removeSchoolUser,
  revokeInvite,
  setSchoolUserLock,
  type InviteRow,
  type SchoolUserRow,
} from "@/lib/backend";
import { useT, useErrorText } from "@/lib/i18n";
import { useAppState, useSession } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_school/users")({
  head: () =>
    pageHead("Users", "All users of the school: username, role, status, and admin password reset."),
  component: UsersPage,
});

/** Phase 8 (feature 5): role shown in the table, translated like the rest. */
function roleLabel(role: string, t: (s: string) => string): string {
  switch (role) {
    case "school_admin":
      return t("School admin");
    case "teacher":
      return t("Teacher");
    case "cashier":
      return t("Cashier");
    case "parent":
      return t("Parent");
    case "student":
      return t("Student");
    default:
      return t("Unknown");
  }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** Phase 7: cached employee photo data URLs, keyed by uploaded-file id
 *  (same pattern as the student photo in registration.tsx). */
const photoCache = new Map<string, string>();

/** Lazily loads an employee photo (if any) as a data URL; cached per file id. */
function useEmployeePhoto(photoFileId: string | null | undefined): string | null {
  const [src, setSrc] = useState<string | null>(() =>
    photoFileId ? (photoCache.get(photoFileId) ?? null) : null,
  );
  useEffect(() => {
    if (!photoFileId) {
      setSrc(null);
      return;
    }
    const cached = photoCache.get(photoFileId);
    if (cached) {
      setSrc(cached);
      return;
    }
    let live = true;
    void downloadFile(photoFileId)
      .then((f) => {
        const url = `data:${f.mime};base64,${f.data}`;
        photoCache.set(photoFileId, url);
        if (live) setSrc(url);
      })
      .catch(() => {
        // Photo stays hidden when it cannot be loaded.
      });
    return () => {
      live = false;
    };
  }, [photoFileId]);
  return src;
}

function UserAvatar({
  user,
  photoFileId,
  size,
}: {
  user: SchoolUserRow;
  photoFileId?: string | null | undefined;
  size?: string;
}) {
  const t = useT();
  const errorText = useErrorText();
  const src = useEmployeePhoto(photoFileId);
  if (src) {
    return (
      <img
        src={src}
        alt={t("Photo of {{name}}").replace("{{name}}", user.fullName)}
        className={cn("shrink-0 rounded-full object-cover", size ?? "size-10")}
      />
    );
  }
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-primary/15 font-bold text-primary",
        size ?? "size-10",
      )}
      aria-hidden
    >
      {initials(user.fullName)}
    </span>
  );
}

function UsersPage() {
  const session = useSession();
  const t = useT();
  const errorText = useErrorText();
  if (session?.role !== "school_admin") {
    return (
      <PageShell module="users">
        <Notice tone="warning">{t("Only the school administrator can view users.")}</Notice>
      </PageShell>
    );
  }
  return (
    <PageShell
      module="users"
      description={t(
        "All users of the school, their role and status. Passwords are never shown — an admin can only set a new temporary password.",
      )}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <InviteStaffCard />
      <UsersTable />
    </PageShell>
  );
}

/** Phase 18: invite a teacher or cashier. The link is shown once — only
 *  its hash is stored — so copy it and share it with the new staff member. */
function InviteStaffCard() {
  const t = useT();
  const errorText = useErrorText();
  const [role, setRole] = useState<"teacher" | "cashier">("teacher");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<InviteRow[]>([]);
  const [busy, setBusy] = useState(false);

  const loadPending = useCallback(async () => {
    try {
      setPending(await listInvites());
    } catch {
      // The invite list is a bonus; the users table still works without it.
    }
  }, []);
  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    setLink("");
    try {
      const result = await createInvite(role);
      setMessage(
        t(
          "Invitation link created. Copy the link and share it — it works once and expires in 7 days.",
        ),
      );
      setLink(result.invitationUrl);
      await loadPending();
    } catch (err) {
      setMessage(errorText(err, "Could not create the invitation."));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(invite: InviteRow) {
    if (!window.confirm(t("Cancel this invitation?"))) return;
    setBusy(true);
    try {
      await revokeInvite(invite.id);
      toast.success(t("Invitation cancelled"));
      await loadPending();
    } catch (err) {
      toast.error(errorText(err, "Could not cancel the invitation."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>{t("Invite staff")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Invite a teacher or cashier. No email is needed — create the link, copy it and share it. They choose their own username and password from the link; it works once and expires in 7 days.",
        )}
      </p>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <NativeSelect
          className="h-10 w-auto"
          value={role}
          onChange={(e) => setRole(e.target.value as "teacher" | "cashier")}
          aria-label={t("Role / Level")}
        >
          <option value="teacher">{t("Teacher")}</option>
          <option value="cashier">{t("Cashier")}</option>
        </NativeSelect>
        <Button type="submit" disabled={busy}>
          {busy ? t("Please wait…") : t("Create invitation link")}
        </Button>
      </form>
      {message && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {message}
        </p>
      )}
      {link && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
          <span className="min-w-0 flex-1 truncate text-xs">{link}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void navigator.clipboard.writeText(link)}
          >
            {t("Copy invite link")}
          </Button>
        </div>
      )}
      {pending.length > 0 && (
        <div className="mt-3">
          <div className="text-sm font-semibold">{t("Pending invitations")}</div>
          <ul className="divide-y text-sm">
            {pending.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold">{roleLabel(invite.role, t)}</div>
                  <div className="text-xs text-muted-foreground">
                    {t("Expires")} {formatDate(invite.expires_at)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={busy}
                  onClick={() => void cancel(invite)}
                >
                  {t("Cancel")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function UsersTable() {
  const t = useT();
  const errorText = useErrorText();
  const session = useSession();
  const state = useAppState();
  const [rows, setRows] = useState<SchoolUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [viewing, setViewing] = useState<SchoolUserRow | null>(null);
  const [resetting, setResetting] = useState<SchoolUserRow | null>(null);
  const [removing, setRemoving] = useState<SchoolUserRow | null>(null);
  const [locking, setLocking] = useState<SchoolUserRow | null>(null);

  const isSuperAdmin = session?.platformRole === "super_admin";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await listSchoolUsers());
    } catch (e) {
      setError(errorText(e, "Could not load users."));
    } finally {
      setLoading(false);
    }
  }, [errorText]);
  useEffect(() => {
    if (session?.role === "school_admin") void load();
  }, [session?.role, load]);

  // A user's phone and photo are only known when they are also an employee
  // (matched by email — app_users has no phone column).
  const employeeByEmail = useMemo(() => {
    const map = new Map<string, { phone: string; photoFileId: string | null | undefined }>();
    for (const employee of state.employees ?? []) {
      if (employee.email) {
        map.set(employee.email.trim().toLowerCase(), {
          phone: employee.phone,
          photoFileId: employee.photoFileId,
        });
      }
    }
    return map;
  }, [state.employees]);

  const roles = useMemo(() => Array.from(new Set(rows.map((row) => row.role))).sort(), [rows]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((row) => {
      if (roleFilter !== "all" && row.role !== roleFilter) return false;
      if (statusFilter !== "all") {
        const active = row.status === "active" && !row.locked;
        if (statusFilter === "active" && !active) return false;
        if (statusFilter === "inactive" && (active || row.locked)) return false;
        if (statusFilter === "locked" && !row.locked) return false;
      }
      if (!needle) return true;
      return (
        row.fullName.toLowerCase().includes(needle) ||
        row.username.toLowerCase().includes(needle) ||
        row.email.toLowerCase().includes(needle)
      );
    });
  }, [rows, q, roleFilter, statusFilter]);

  return (
    <Card>
      <CardTitle>
        {t("Users")} ({filtered.length})
      </CardTitle>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 ps-9"
            placeholder={t("Search name, username or email")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <NativeSelect
          className="h-10 w-auto"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label={t("Filter by role")}
        >
          <option value="all">{t("All roles")}</option>
          {roles.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role, t)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          className="h-10 w-auto"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label={t("Filter by status")}
        >
          <option value="all">{t("All statuses")}</option>
          <option value="active">{t("Active")}</option>
          <option value="inactive">{t("Inactive")}</option>
          <option value="locked">{t("Locked")}</option>
        </NativeSelect>
      </div>
      {loading ? (
        <EmptyState>{t("Loading users…")}</EmptyState>
      ) : error ? (
        <Notice tone="warning">{error}</Notice>
      ) : filtered.length === 0 ? (
        <EmptyState>
          {rows.length === 0 ? t("No users yet.") : t("No users match your search.")}
        </EmptyState>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>#</th>
              <th>{t("Username")}</th>
              <th>{t("Full name")}</th>
              <th>{t("Email")}</th>
              <th>{t("Phone")}</th>
              <th>{t("Role / Level")}</th>
              <th>{t("Status")}</th>
              {isSuperAdmin && <th>{t("School")}</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((row, index) => {
              const employee = employeeByEmail.get(row.email.trim().toLowerCase());
              const active = row.status === "active";
              return (
                <tr key={row.id}>
                  <td className="text-muted-foreground">{index + 1}</td>
                  <td className="font-semibold">{row.username || "—"}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <UserAvatar user={row} photoFileId={employee?.photoFileId} size="size-8" />
                      <span className="font-semibold">{row.fullName}</span>
                    </div>
                  </td>
                  <td>{row.email || "—"}</td>
                  <td>{employee?.phone || "—"}</td>
                  <td>{roleLabel(row.role, t)}</td>
                  <td>
                    <span className="inline-flex flex-wrap gap-1">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-bold",
                          active && !row.locked
                            ? "bg-success/15 text-success"
                            : "bg-destructive/12 text-destructive",
                        )}
                      >
                        {active ? t("Active") : t("Inactive")}
                      </span>
                      {row.locked && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-bold text-destructive">
                          <Lock className="size-3" /> {t("Locked")}
                        </span>
                      )}
                    </span>
                  </td>
                  {isSuperAdmin && <td>{row.schoolName || "—"}</td>}
                  <td>
                    <div className="flex gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewing(row)}
                        title={t("View user")}
                      >
                        <Eye className="size-4" /> {t("View")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setResetting(row)}
                        title={t("Reset password")}
                      >
                        <KeyRound className="size-4" /> {t("Reset password")}
                      </Button>
                      {session?.userId !== row.id && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setLocking(row)}
                          title={row.locked ? t("Unlock user") : t("Lock user")}
                          className={row.locked ? "" : "text-destructive"}
                        >
                          {row.locked ? (
                            <LockOpen className="size-4" />
                          ) : (
                            <Lock className="size-4" />
                          )}{" "}
                          {row.locked ? t("Unlock") : t("Lock")}
                        </Button>
                      )}
                      {session?.userId !== row.id && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setRemoving(row)}
                          title={t("Remove user")}
                          className="text-destructive"
                        >
                          <Trash2 className="size-4" /> {t("Remove")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      {viewing && (
        <UserDetailsDialog
          user={viewing}
          photoFileId={employeeByEmail.get(viewing.email.trim().toLowerCase())?.photoFileId}
          phone={employeeByEmail.get(viewing.email.trim().toLowerCase())?.phone}
          onClose={() => setViewing(null)}
        />
      )}
      {resetting && <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />}
      {locking && (
        <LockUserDialog
          user={locking}
          onClose={() => setLocking(null)}
          onDone={() => {
            setLocking(null);
            void load();
          }}
        />
      )}
      {removing && (
        <RemoveUserDialog
          user={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            void load();
          }}
        />
      )}
    </Card>
  );
}

function UserDetailsDialog({
  user,
  photoFileId,
  phone,
  onClose,
}: {
  user: SchoolUserRow;
  photoFileId?: string | null | undefined;
  phone?: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const errorText = useErrorText();
  const session = useSession();
  const active = user.status === "active";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{user.fullName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <UserAvatar user={user} photoFileId={photoFileId} size="size-16" />
            <div>
              <div className="font-bold">{user.fullName}</div>
              <div className="text-sm text-muted-foreground">@{user.username || "—"}</div>
            </div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Username")}</dt>
              <dd>{user.username || "—"}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Full name")}</dt>
              <dd>{user.fullName}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Email")}</dt>
              <dd className="break-all">{user.email || "—"}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Phone")}</dt>
              <dd>{phone || "—"}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Role / Level")}</dt>
              <dd>{roleLabel(user.role, t)}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Status")}</dt>
              <dd>
                {active ? t("Active") : t("Inactive")}
                {user.locked ? ` · ${t("Locked")}` : ""}
              </dd>
            </div>
            {session?.platformRole === "super_admin" && (
              <div>
                <dt className="font-semibold text-muted-foreground">{t("School")}</dt>
                <dd>{user.schoolName || "—"}</dd>
              </div>
            )}
            <div>
              <dt className="font-semibold text-muted-foreground">{t("Joined")}</dt>
              <dd>{formatDate(user.createdAt)}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            {t("Passwords are never shown. Use Reset password to set a new temporary password.")}
          </p>
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose}>
              {t("Close")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: SchoolUserRow; onClose: () => void }) {
  const t = useT();
  const errorText = useErrorText();
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  /** The typed password, shown ONCE after a successful reset. Cleared when
   *  the dialog closes — it is never stored anywhere else. */
  const [shownOnce, setShownOnce] = useState<string | null>(null);

  function close() {
    setNewPassword("");
    setConfirm("");
    setShownOnce(null);
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    if (newPassword.length < 4) {
      setMessage(t("New password must contain at least 4 characters."));
      return;
    }
    if (newPassword !== confirm) {
      setMessage(t("The two passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      await adminResetPassword(user.id, newPassword);
      setShownOnce(newPassword);
      setNewPassword("");
      setConfirm("");
      toast.success(t("Password reset"));
    } catch (err) {
      setMessage(errorText(err, "Could not reset the password."));
    } finally {
      setBusy(false);
    }
  }

  async function copyPassword() {
    if (!shownOnce) return;
    try {
      await navigator.clipboard.writeText(shownOnce);
      toast.success(t("Copied"));
    } catch {
      toast.error(t("Could not copy. Select the password and copy it manually."));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t("Reset password for {{name}}").replace("{{name}}", user.fullName)}
          </DialogTitle>
        </DialogHeader>
        {shownOnce === null ? (
          <form onSubmit={submit} className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t(
                "The user will be signed out everywhere. Give them the new temporary password and tell them to change it after signing in.",
              )}
            </p>
            <Field label={t("New password")} required hint={t("At least 4 characters.")}>
              <PasswordInput
                className="h-10"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label={t("Repeat new password")} required>
              <PasswordInput
                className="h-10"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            {message && <Notice tone="warning">{message}</Notice>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={close}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                <KeyRound /> {busy ? t("Please wait…") : t("Reset password")}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <Notice tone="records">
              {t("Give this temporary password to {{name}}:").replace("{{name}}", user.fullName)}
            </Notice>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all rounded-md border bg-muted px-3 py-2 font-mono text-sm">
                {shownOnce}
              </code>
              <Button variant="outline" onClick={() => void copyPassword()}>
                <Copy className="size-4" /> {t("Copy")}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                "Tell the user to change this password after signing in. This password is shown only once.",
              )}
            </p>
            <div className="flex justify-end">
              <Button onClick={close}>{t("Done")}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Phase 29: remove a user from the school. Membership only — the account
 *  is kept and can be re-invited; the server enforces who may do this. */
function RemoveUserDialog({
  user,
  onClose,
  onRemoved,
}: {
  user: SchoolUserRow;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const t = useT();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function confirm() {
    setBusy(true);
    setMessage("");
    try {
      await removeSchoolUser(user.id, user.schoolId || undefined);
      toast.success(t("{{name}} was removed from the school.").replace("{{name}}", user.fullName));
      onRemoved();
    } catch (err) {
      setMessage(errorText(err, "Could not remove the user."));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t("Remove {{name}} from the school?").replace("{{name}}", user.fullName)}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t(
              "They will be signed out and will no longer be able to open this school. Their account is kept, so you can invite them again later.",
            )}
          </p>
          {message && <Notice tone="warning">{message}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
              <Trash2 /> {busy ? t("Please wait…") : t("Remove user")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Phase 38: lock/unlock a user in this school only. Locked: cannot sign
 *  in to this school and any existing session loses it at once (server
 *  re-checks every request). Data and other schools are untouched;
 *  unlocking restores access. The server enforces who may do this. */
function LockUserDialog({
  user,
  onClose,
  onDone,
}: {
  user: SchoolUserRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const locking = !user.locked;

  async function confirm() {
    setBusy(true);
    setMessage("");
    try {
      await setSchoolUserLock(user.id, locking, user.schoolId || undefined);
      toast.success(
        locking
          ? t("{{name}} was locked.").replace("{{name}}", user.fullName)
          : t("{{name}} was unlocked.").replace("{{name}}", user.fullName),
      );
      onDone();
    } catch (err) {
      setMessage(
        errorText(err, locking ? "Could not lock the user." : "Could not unlock the user."),
      );
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {locking
              ? t("Lock {{name}}?").replace("{{name}}", user.fullName)
              : t("Unlock {{name}}?").replace("{{name}}", user.fullName)}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {locking
              ? t(
                  "They will lose access to this school at once and cannot sign in to it until you unlock them. Their data is kept, and other schools are not affected.",
                )
              : t("They will be able to sign in to this school again.")}
          </p>
          {message && <Notice tone="warning">{message}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </Button>
            <Button
              variant={locking ? "destructive" : "default"}
              onClick={() => void confirm()}
              disabled={busy}
            >
              {locking ? <Lock /> : <LockOpen />}{" "}
              {busy ? t("Please wait…") : locking ? t("Lock") : t("Unlock")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
