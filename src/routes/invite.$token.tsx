import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { acceptInvite, getInvitePreview, type InvitePreview } from "@/lib/backend";
import { hasUnsavedChanges, signOut, syncNow, useSession } from "@/lib/store";
import { pageHead } from "@/lib/head";

const ROLE_LABELS: Record<string, string> = {
  school_admin: "School Admin",
  teacher: "Teacher",
  cashier: "Cashier",
};

export const Route = createFileRoute("/invite/$token")({
  head: () =>
    pageHead("School invitation", "Join a school on MaamulTech with your invitation link."),
  component: InvitePage,
});

/**
 * Phase 18: invitation-only onboarding. The link is single-use and expires
 * after 7 days. A new-school invite creates the school on accept; a staff
 * invite joins the inviter's school. No email is ever sent — the
 * administrator shares the link manually.
 */
function InvitePage() {
  const { token } = Route.useParams();
  const session = useSession();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setPreviewError("Invitation token is missing. Open the invitation link again.");
      setLoadingPreview(false);
      return;
    }
    void getInvitePreview(token)
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch((e) => {
        if (!cancelled)
          setPreviewError(e instanceof Error ? e.message : "Could not load this invitation.");
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Phase 28 link-only invitations have no invited email: any signed-in
  // account may accept. Legacy email invitations still require a match.
  const wrongAccount =
    !!session &&
    !!preview &&
    !!preview.email &&
    session.email.toLowerCase() !== preview.email.toLowerCase();
  const matchingSession = !!session && !!preview && !wrongAccount;

  async function accept(e?: FormEvent) {
    e?.preventDefault();
    if (!token) return;
    setBusy(true);
    setMessage("");
    try {
      if (session) {
        await syncNow();
        if (hasUnsavedChanges())
          throw new Error(
            "Your current school changes are still syncing. Wait for the sync to finish, then accept the invitation again.",
          );
      }
      const result = await acceptInvite(token, fullName, password, username);
      // The account is created; sign in on the login page with the new
      // username (pre-filled from the link).
      window.location.assign(`/?invite=accepted&username=${encodeURIComponent(result.username)}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not accept invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function switchAccount() {
    setBusy(true);
    try {
      await signOut({ force: true });
    } finally {
      window.location.reload();
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <section className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center shadow-card">
        <h1 className="text-xl font-bold">School invitation</h1>
        {loadingPreview ? (
          <p className="text-sm text-muted-foreground">Loading invitation…</p>
        ) : previewError || !preview ? (
          <>
            <p className="text-sm text-destructive">
              {previewError || "This invitation could not be loaded."}
            </p>
            <p className="text-sm text-muted-foreground">
              This invitation link is no longer valid. Ask the administrator to send a new
              invitation.
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link to="/">Go to sign in</Link>
            </Button>
          </>
        ) : (
          <>
            <div className="space-y-1 text-sm">
              {preview.isNewSchool ? (
                <p>
                  You have been invited to create <strong>{preview.schoolName}</strong> as its{" "}
                  <strong>School Admin</strong>.
                </p>
              ) : (
                <p>
                  You have been invited to join <strong>{preview.schoolName}</strong> as{" "}
                  <strong>{ROLE_LABELS[preview.role] ?? preview.role}</strong>.
                </p>
              )}
              <p className="text-muted-foreground">
                {preview.email && (
                  <>
                    Invited email: <strong>{preview.email}</strong>
                    <br />
                  </>
                )}
                Expires: {new Date(preview.expiresAt).toLocaleDateString()}
              </p>
            </div>
            {message && <p className="text-sm text-destructive">{message}</p>}
            {wrongAccount ? (
              <>
                <p className="rounded-lg bg-warning/15 p-3 text-sm text-warning-foreground">
                  You are signed in as <strong>{session?.username}</strong>, but this invitation is
                  for <strong>{preview.email}</strong>.
                </p>
                <Button className="w-full" onClick={() => void switchAccount()} disabled={busy}>
                  {busy ? "Signing out…" : `Sign out and continue as ${preview.email}`}
                </Button>
                <Button type="button" variant="outline" className="w-full" asChild>
                  <Link to="/">Cancel</Link>
                </Button>
              </>
            ) : matchingSession ? (
              <>
                <p className="text-sm text-muted-foreground">
                  You are signed in as <strong>{session?.username}</strong>.
                </p>
                <Button className="w-full" onClick={() => void accept()} disabled={busy}>
                  {busy ? "Accepting…" : "Accept invitation"}
                </Button>
              </>
            ) : (
              <form onSubmit={accept} className="space-y-3 text-left">
                {!preview.email && (
                  <label className="block space-y-1 text-sm font-semibold">
                    Choose your username
                    <input
                      className="h-10 w-full rounded-md border bg-background px-3"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      placeholder="e.g. cali.ciise"
                      required
                    />
                    <span className="block text-xs font-normal text-muted-foreground">
                      3–30 characters: lowercase letters, numbers, dot, underscore or hyphen. You
                      will sign in with this username.
                    </span>
                  </label>
                )}
                <label className="block space-y-1 text-sm font-semibold">
                  Your full name{" "}
                  <span className="font-normal text-muted-foreground">(new accounts only)</span>
                  <input
                    className="h-10 w-full rounded-md border bg-background px-3"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    autoComplete="name"
                  />
                </label>
                <label className="block space-y-1 text-sm font-semibold">
                  {preview.email ? "Current password or new password" : "Choose a password"}
                  <PasswordInput
                    className="h-10"
                    minLength={4}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
                <p className="text-xs text-muted-foreground">
                  Choose a password with at least 4 characters — your account is created from this
                  link, and you sign in on the next page with your username. Already have an
                  account? Sign in first, then reopen this link.
                </p>
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Creating account…" : "Create account & accept"}
                </Button>
                <Button type="button" variant="outline" className="w-full" asChild>
                  <Link to="/">Already have an account? Sign in</Link>
                </Button>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
