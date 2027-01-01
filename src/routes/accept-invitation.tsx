import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { acceptInvitation, getInvitationPreview, type InvitationPreview } from "@/lib/backend";
import { hasUnsavedChanges, signOut, syncNow, useSession } from "@/lib/store";
import { pageHead } from "@/lib/head";

const ROLE_LABELS: Record<string, string> = {
  school_admin: "School Admin",
  teacher: "Teacher",
  cashier: "Cashier",
  parent: "Parent",
  student: "Student",
};

export const Route = createFileRoute("/accept-invitation")({
  head: () => pageHead("Accept invitation", "Join a school on MaamulTech School Hub."),
  component: AcceptInvitationPage,
});

function AcceptInvitationPage() {
  const session = useSession();
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (!t) {
      setPreviewError("Invitation token is missing. Open the invitation link again.");
      setLoadingPreview(false);
      return;
    }
    let cancelled = false;
    void getInvitationPreview(t)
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
  }, []);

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
      await acceptInvitation(token, fullName, password, username);
      // The server signs the acceptor in (new account or password login), and a
      // matching session already belongs to the invited school now. Either way,
      // a full reload lands on the invited school dashboard.
      window.location.assign("/");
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
              Ask the school administrator to send a new invitation.
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link to="/">Go to sign in</Link>
            </Button>
          </>
        ) : (
          <>
            <div className="space-y-1 text-sm">
              <p>
                You have been invited to join <strong>{preview.schoolName}</strong> as{" "}
                <strong>{ROLE_LABELS[preview.role] ?? preview.role}</strong>.
              </p>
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
                  link and you are signed in straight away. Already have an account? Sign in first,
                  then reopen this link.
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
