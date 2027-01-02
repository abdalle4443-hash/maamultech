import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Lock, Mail, User } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { pageHead } from "@/lib/head";
import { LanguageSwitcher, useT } from "@/lib/i18n";
import {
  backendConfigured,
  backendSetupMessage,
  getSignupStatus,
  requestPasswordReset,
  uploadFile,
} from "@/lib/backend";
import { clearSchoolLogoCache } from "@/lib/school-logo";
import { signIn, signUp, update, useSession } from "@/lib/store";

export const Route = createFileRoute("/")({
  head: () => pageHead("Sign in", "Sign in to the MaamulTech School Management."),
  component: LoginPage,
});

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? (result.split(",")[1] ?? "") : result);
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

/**
 * Phase 7 (item 10b): a logo picked at signup is kept in localStorage until
 * the first sign-in (there is no session at signup, so it cannot be uploaded
 * yet). Upload it then and point the school at it. Any failure is ignored
 * silently — the user can upload the logo in Settings.
 */
async function uploadPendingLogo() {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem("maamultech-pending-logo");
  } catch {
    return;
  }
  if (!raw) return;
  try {
    const logo = JSON.parse(raw) as { name: string; mime: string; data: string };
    if (!logo?.data) return;
    const row = await uploadFile({
      name: logo.name,
      mime: logo.mime,
      data: logo.data,
      category: "Logo",
    });
    update((x) => ({
      ...x,
      school: { ...x.school, logoFileId: row.id, logoRemoved: false },
    }));
    clearSchoolLogoCache();
  } catch {
    // Ignore silently — see above.
  } finally {
    try {
      window.localStorage.removeItem("maamultech-pending-logo");
    } catch {
      // Ignore silently.
    }
  }
}

function LoginPage() {
  const navigate = useNavigate();
  const session = useSession();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [fullName, setFullName] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pendingLogo, setPendingLogo] = useState<{
    name: string;
    mime: string;
    data: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // Phase 18: public signup is closed by default. Ask the server whether
  // it is open; until it answers, signup stays hidden (closed).
  const [signupEnabled, setSignupEnabled] = useState(false);
  const t = useT();

  useEffect(() => {
    let live = true;
    void getSignupStatus()
      .then((s) => {
        if (live) setSignupEnabled(s.enabled);
      })
      .catch(() => {
        // Keep signup closed if the status cannot be read.
      });
    return () => {
      live = false;
    };
  }, []);

  // Phase 18: after accepting an invitation the user lands here with
  // ?invite=accepted&username=... — pre-fill the username and say so.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("invite") !== "accepted") return;
    const invitedUsername = params.get("username") ?? "";
    if (invitedUsername) setUsername(invitedUsername);
    setNotice(t("Your account was created. Sign in with your username."));
  }, [t]);

  useEffect(() => {
    if (!session) return;
    if (session.platformRole === "super_admin" && !session.schoolId) navigate({ to: "/admin" });
    else navigate({ to: "/dashboard" });
  }, [session, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!backendConfigured) {
      setError(backendSetupMessage);
      return;
    }
    // Phase 18: the signup form cannot be reached while closed (the link
    // is hidden), but never trust the UI alone — the server rejects it too.
    if (mode === "signup" && !signupEnabled) {
      setError(t("New school accounts are created by the MaamulTech administrator."));
      return;
    }
    if (mode === "forgot") {
      if (!email.trim()) {
        setError(t("Enter your email address."));
        return;
      }
      setBusy(true);
      try {
        const result = await requestPasswordReset(email.trim());
        setNotice(result.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("Could not request a password reset."));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (mode === "signup") {
      if (!fullName.trim()) {
        setError(t("Enter your full name."));
        return;
      }
      if (!schoolName.trim()) {
        setError(t("Enter your school name."));
        return;
      }
      if (!username.trim()) {
        setError(t("Enter your username."));
        return;
      }
      if (password.length < 4) {
        setError(t("Password must contain at least 4 characters."));
        return;
      }
      if (password !== confirmPassword) {
        setError(t("Passwords do not match."));
        return;
      }
    }
    if (mode === "login") {
      if (!username.trim() || !password) {
        setError(t("Enter your username and password."));
        return;
      }
    } else if (mode === "signup") {
      if (!username.trim() || !password) {
        setError(t("Enter your username and password."));
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const result = await signUp(username.trim(), password, fullName.trim(), schoolName.trim());
        if (pendingLogo) {
          try {
            window.localStorage.setItem("maamultech-pending-logo", JSON.stringify(pendingLogo));
          } catch {
            // The logo is optional; a full localStorage must not block signup.
          }
        }
        setMode("login");
        setPassword("");
        setConfirmPassword("");
        setNotice(
          `${result.needsApproval ? t("School application submitted. Your school must be approved by MaamulTech before you can enter the dashboard. ") : t("Account created. ")}${result.username ? t("Your username is {username} — sign in with it. ", { username: result.username }) : ""}${t("You can now sign in.")}`,
        );
      } else {
        await signIn(username.trim(), password);
        await uploadPendingLogo();
      }
    } catch (err) {
      // t() translates known server messages (e.g. Phase 38 locked account).
      setError(
        err instanceof Error ? t(err.message) : t("Something went wrong. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-login-gradient px-4 py-10">
      <div className="mb-8 text-center text-header-foreground">
        <div className="mb-4 flex justify-center">
          <LanguageSwitcher />
        </div>
        <div className="text-4xl font-extrabold tracking-[0.18em]">MaamulTech</div>
        <div className="mt-1 text-xs font-bold tracking-[0.4em] text-header-muted">
          SCHOOL MANAGEMENT
        </div>
      </div>

      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-2xl bg-card p-6 shadow-tile"
      >
        <div>
          <h1 className="text-xl font-extrabold">
            {mode === "login"
              ? t("Sign in")
              : mode === "signup"
                ? t("Create your school account")
                : t("Reset your password")}
          </h1>
          <p className="text-sm text-muted-foreground">MaamulTech School Management</p>
        </div>

        {!backendConfigured && (
          <div className="flex gap-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong>{t("Database setup required.")}</strong> {backendSetupMessage}
            </span>
          </div>
        )}
        {notice && (
          <div className="flex gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {mode === "signup" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("School name")}</span>
            <Input
              className="h-11"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              autoComplete="organization"
              placeholder={t("Your school name")}
            />
          </label>
        )}
        {mode === "signup" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("Full name")}</span>
            <div className="relative">
              <User className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 pl-9"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                placeholder={t("Your full name")}
              />
            </div>
          </label>
        )}
        {mode !== "forgot" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">
              {mode === "signup" ? t("Choose your username") : t("Username")}
            </span>
            <div className="relative">
              <User className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 pl-9"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder={t("Your username")}
              />
            </div>
            {mode === "signup" && (
              <span className="text-xs text-muted-foreground">
                {t(
                  "Choose a username (3–30 characters: letters, numbers, dot, underscore or hyphen).",
                )}
              </span>
            )}
          </label>
        )}
        {mode === "forgot" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("Email address")}</span>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 pl-9"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="name@example.com"
              />
            </div>
          </label>
        )}
        {mode === "forgot" && (
          <p className="text-xs text-muted-foreground">
            {t(
              "If your account has no email, ask your school administrator to reset your password.",
            )}
          </p>
        )}
        {mode !== "forgot" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("Password")}</span>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <PasswordInput
                className="h-11 pl-9"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder={mode === "signup" ? t("At least 4 characters") : t("Your password")}
              />
            </div>
          </label>
        )}
        {mode === "signup" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("Confirm password")}</span>
            <PasswordInput
              className="h-11"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              placeholder={t("Re-enter your password")}
            />
          </label>
        )}
        {mode === "signup" && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">{t("School logo (optional)")}</span>
            <Input
              type="file"
              accept="image/*"
              className="h-11"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) {
                  setPendingLogo(null);
                  return;
                }
                void readAsBase64(f)
                  .then((data) =>
                    setPendingLogo({ name: f.name, mime: f.type || "image/png", data }),
                  )
                  .catch(() => setPendingLogo(null));
              }}
            />
            <span className="text-xs text-muted-foreground">
              {pendingLogo
                ? t("Logo selected: {name}", { name: pendingLogo.name })
                : t("Optional — you can also add a logo later in Settings.")}
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {error}
          </p>
        )}
        {mode === "login" && (
          <button
            type="button"
            className="w-full text-center text-xs font-semibold text-primary underline-offset-4 hover:underline"
            onClick={() => {
              setMode("forgot");
              setError("");
              setNotice("");
            }}
          >
            {t("Forgot your password?")}
          </button>
        )}
        <Button
          type="submit"
          size="lg"
          className="h-11 w-full text-base"
          disabled={busy || !backendConfigured}
        >
          {busy
            ? t("Please wait…")
            : mode === "login"
              ? t("Sign in")
              : mode === "signup"
                ? t("Create account")
                : t("Send reset link")}
        </Button>
        {/* Phase 18: while public signup is closed there is no "Create
            account" link at all — only the administrator creates schools.
            The "Back to sign in" link in forgot-password mode stays. */}
        {signupEnabled || mode !== "login" ? (
          <p className="text-center text-sm text-muted-foreground">
            {mode === "login"
              ? t("First time using MaamulTech? ")
              : mode === "signup"
                ? t("Already have an account? ")
                : t("Remembered your password? ")}
            <button
              type="button"
              className="font-bold text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                setError("");
                setNotice("");
              }}
            >
              {mode === "login" ? t("Create account") : t("Back to sign in")}
            </button>
          </p>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            {t("New school accounts are created by the MaamulTech administrator.")}
          </p>
        )}
      </form>
      {/* Phase 18: the "Sign up once…" footer only applies while public
          signup is open. */}
      {signupEnabled && (
        <p className="mt-6 max-w-sm text-center text-xs text-header-muted">
          {t(
            "Your account and school records are stored securely in the connected database. Sign up once, then use Sign in whenever you return. No real payments are processed.",
          )}
        </p>
      )}
    </div>
  );
}
