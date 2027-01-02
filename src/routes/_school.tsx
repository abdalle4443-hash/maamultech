import {
  createFileRoute,
  Link,
  Outlet,
  useHydrated,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Home,
  Loader2,
  LogOut,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { exitSchool } from "@/lib/backend";
import { languageForOrg, normalizeOrgType, routeAllowedForOrg } from "@/lib/madrasa";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate, money, todayISO } from "@/lib/format";
import { LanguageSwitcher, moduleTitle, translate, useLanguage, useT } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import { summarizeInvoice } from "@/lib/school";
import { getSchoolLogoDataUrl } from "@/lib/school-logo";
import { SchoolLogoBadge } from "@/components/school/SchoolLogoBadge";
import { PrintLogo } from "@/components/school/PrintLogo";
import {
  clearLocalSchoolData,
  discardUnsavedChanges,
  refreshSession,
  signOut,
  startSyncLoop,
  syncNow,
  useAppState,
  useSession,
  useSyncInfo,
} from "@/lib/store";
import { format } from "date-fns";
import { ar } from "date-fns/locale";

export const Route = createFileRoute("/_school")({
  component: SchoolLayout,
});

function SchoolLayout() {
  const hydrated = useHydrated();
  const session = useSession();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const t = useT();
  const { lang, setLang } = useLanguage();
  const state = useAppState();

  const signedIn = !!session;
  const orgType = normalizeOrgType(session?.orgType);
  // Phase 37: a madrasa is Arabic only. Entering one forces Arabic
  // (RTL via the language provider) whatever language was active
  // before, and the header shows no language picker there. A school
  // keeps so/en/ar and its picker, unchanged.
  useEffect(() => {
    if (!session || orgType !== "madrasa") return;
    const forced = languageForOrg(lang, orgType);
    if (forced !== lang) setLang(forced);
  }, [session, orgType, lang, setLang]);
  // Phase 37: the browser tab title is a word in the madrasa too. Route
  // head() titles are English (shared with schools), so in a madrasa the
  // tab shows the Arabic module name + the madrasa's own name instead.
  const schoolName = state.school.name;
  useEffect(() => {
    if (!session || orgType !== "madrasa") return;
    const mod = MODULES.find(
      (m) => pathname === m.to || (m.to === "/invoices" && pathname.startsWith("/invoices/")),
    );
    const page =
      pathname === "/dashboard"
        ? translate("ar", "Dashboard")
        : pathname === "/invoices/dashboard"
          ? translate("ar", "Invoicing dashboard")
          : pathname === "/invoices/new"
            ? translate("ar", "New Invoice")
            : mod
              ? moduleTitle(mod, "ar")
              : translate("ar", "Dashboard");
    document.title = schoolName ? `${page} | ${schoolName}` : page;
  }, [session, orgType, pathname, schoolName]);
  // Phase 29: do not render modules, run the route guard, or start sync
  // until the server has confirmed who the cookie session belongs to and
  // with which role. The localStorage copy can be a previous admin's.
  const [sessionVerified, setSessionVerified] = useState(false);
  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    void refreshSession()
      .catch(() => {
        // Network hiccup: keep the local session; the server still
        // enforces every role check on its side.
      })
      .finally(() => {
        if (live) setSessionVerified(true);
      });
    return () => {
      live = false;
    };
  }, [hydrated]);
  // Phase 7 (item 7a): a super admin viewing a school has the school's id +
  // name in localStorage ("saafi-admin-viewing-school"). While that key is
  // set they stay inside the school layout instead of being sent to /admin.
  const [viewingSchool, setViewingSchool] = useState<{
    schoolId: string;
    schoolName: string;
  } | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    try {
      const raw = window.localStorage.getItem("saafi-admin-viewing-school");
      setViewingSchool(raw ? (JSON.parse(raw) as { schoolId: string; schoolName: string }) : null);
    } catch {
      setViewingSchool(null);
    }
  }, [hydrated]);
  const isPlatformOnly =
    session?.platformRole === "super_admin" && !session.schoolId && !viewingSchool;

  useEffect(() => {
    if (!hydrated || !sessionVerified) return;
    if (!signedIn) navigate({ to: "/" });
    if (isPlatformOnly) navigate({ to: "/admin" });
  }, [hydrated, sessionVerified, signedIn, isPlatformOnly, navigate]);

  useEffect(() => {
    if (!hydrated || !sessionVerified || !session || isPlatformOnly) return;
    const role = session.role;
    const allowed: Record<string, string[]> = {
      student: ["/dashboard", "/announcements"],
      parent: ["/dashboard", "/application", "/announcements"],
      teacher: [
        "/dashboard",
        "/quraanka",
        "/attendance",
        "/subcis",
        "/xifdi",
        "/exams",
        "/messages",
        "/timetable",
        "/teachers",
        "/announcements",
      ],
      cashier: [
        "/dashboard",
        "/invoices",
        "/invoices/dashboard",
        "/payments",
        "/mobile-money",
        "/services",
        "/messages",
        "/banking",
        "/accounting",
        "/reports",
        "/announcements",
      ],
    };
    const paths = allowed[role ?? ""];
    if (paths && !paths.includes(pathname)) navigate({ to: "/dashboard" });
    // Phase 33: organisation-type route guard (madrasa-only vs school-only).
    if (!routeAllowedForOrg(pathname, normalizeOrgType(session.orgType)))
      navigate({ to: "/dashboard" });
  }, [hydrated, sessionVerified, session, isPlatformOnly, pathname, navigate]);

  // Keep the school's data in step with the database while the app is open.
  useEffect(() => {
    if (!hydrated || !sessionVerified || !signedIn || isPlatformOnly) return;
    return startSyncLoop();
  }, [hydrated, sessionVerified, signedIn, isPlatformOnly]);

  async function handleSignOut() {
    const result = await signOut();
    if (!result.ok && result.unsaved) {
      const leave = window.confirm(
        t(
          "Some changes could not be saved to the database yet. If you sign out now they will be lost. Sign out anyway?",
        ),
      );
      if (!leave) return;
      await signOut({ force: true });
    }
    navigate({ to: "/" });
  }

  const ready = hydrated && sessionVerified && !!session;

  async function handleExitViewing() {
    try {
      await exitSchool();
    } catch {
      // A failed server call must not trap the admin inside the school:
      // still leave locally below.
    }
    window.localStorage.removeItem("saafi-admin-viewing-school");
    clearLocalSchoolData();
    window.location.href = "/admin";
  }

  // Phase 37: never flash Somali/English inside a madrasa while the
  // forced-Arabic effect above is still applying.
  if (session && orgType === "madrasa" && lang !== "ar") {
    return (
      <div dir="rtl" lang="ar" className="grid min-h-screen place-items-center bg-background">
        <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PrintHeader />
      <header className="no-print sticky top-0 z-30 bg-header text-header-foreground shadow-tile">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:px-6">
          {/* Phase 16: school logo badge + school name (top-left, every
              school page), like AR-Rayaan's sidebar badge. Falls back to
              the school's first letter when no logo is set. */}
          <Link to="/dashboard" className="min-w-0 leading-none">
            <SchoolLogoBadge logoFileId={state.school.logoFileId} schoolName={state.school.name} />
          </Link>
          <div className="flex items-center gap-1">
            {orgType !== "madrasa" && (
              <LanguageSwitcher className="h-9 rounded-md border border-header-foreground/25 bg-transparent px-2 text-sm font-semibold text-header-foreground" />
            )}
            <Link
              to="/dashboard"
              aria-label={t("Home")}
              className="grid size-10 place-items-center rounded-full hover:bg-header-foreground/10"
            >
              <Home className="size-5" />
            </Link>
            {ready && <SyncBadge />}
            {ready && session?.platformRole === "super_admin" && (
              <Link
                to="/admin"
                aria-label={t("Platform administration")}
                className="grid size-10 place-items-center rounded-full hover:bg-header-foreground/10"
              >
                <ShieldCheck className="size-5" />
              </Link>
            )}
            {ready ? <NotificationBell /> : <span className="size-10" />}
            {ready && (
              <button
                type="button"
                aria-label={t("Sign out")}
                onClick={() => void handleSignOut()}
                className="grid size-10 place-items-center rounded-full hover:bg-header-foreground/10"
              >
                <LogOut className="size-5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {viewingSchool && (
        <div className="no-print bg-warning/15 px-3 py-2 text-center text-sm font-semibold text-warning-foreground sm:px-6">
          {t("Viewing {schoolName} as super admin", { schoolName: viewingSchool.schoolName })}
          <button
            type="button"
            onClick={() => void handleExitViewing()}
            className="ms-3 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold hover:bg-accent"
          >
            <X className="size-3" /> {t("Exit")}
          </button>
        </div>
      )}

      <div className="no-print bg-banner-gradient text-banner-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-3 sm:px-6">
          <p className="text-lg font-bold">
            {t("Welcome, {name}", { name: ready ? (session?.username ?? "…") : "…" })}
          </p>
          <p className="text-sm opacity-90">
            {hydrated
              ? format(new Date(), "EEEE, d MMMM yyyy", lang === "ar" ? { locale: ar } : {})
              : "\u00a0"}
          </p>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
        {ready ? (
          <Outlet />
        ) : (
          <div className="py-20 text-center text-sm text-muted-foreground">{t("Loading…")}</div>
        )}
      </main>

      <footer className="no-print border-t bg-card px-3 py-3 text-center text-xs text-muted-foreground">
        {t("MaamulTech School Management · Secure school workspace")}
      </footer>
    </div>
  );
}

/** Phase 7 (item 7b): print-only header — hidden on screen, shown at the top
 *  of every printed view: the school logo (when one is set) + name + address.
 *  Phase 10: the logo goes through <PrintLogo> — one shared rule, fixed
 *  height, vertically centered (see src/lib/print-logo.ts). */
function PrintHeader() {
  const state = useAppState();
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(state.school.logoFileId).then((url) => {
      if (live) setLogo(url);
    });
    return () => {
      live = false;
    };
  }, [state.school.logoFileId]);
  return (
    <div className="hidden items-center gap-3 border-b px-3 pb-2 pt-3 print:flex sm:px-6">
      <PrintLogo src={logo} />
      <div>
        <div className="text-lg font-extrabold">{state.school.name || "MaamulTech"}</div>
        {state.school.address && (
          <div className="text-sm text-muted-foreground">{state.school.address}</div>
        )}
      </div>
    </div>
  );
}

function SyncBadge() {
  const t = useT();
  const { lang } = useLanguage();
  const info = useSyncInfo();
  // Phase 37: sync error details are English from the server; in
  // Arabic show the translated known message or an Arabic fallback.
  const infoMessage =
    lang === "ar" && info.message
      ? t(info.message.replace(/^Not saved: /, "")) === info.message.replace(/^Not saved: /, "")
        ? t("Something went wrong.")
        : t(info.message.replace(/^Not saved: /, ""))
      : info.message;
  const label =
    info.status === "saving"
      ? t("Saving…")
      : info.status === "unsaved"
        ? t("Unsaved")
        : info.status === "error"
          ? t("Not saved")
          : t("Saved");
  const Icon =
    info.status === "saving" ? Loader2 : info.status === "error" ? AlertTriangle : CheckCircle2;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("Database status: {label}", { label })}
          className={`flex h-8 items-center gap-1 rounded-full px-2 text-xs font-bold hover:bg-header-foreground/10 ${
            info.status === "error" ? "text-warning" : ""
          }`}
        >
          <Icon className={`size-4 ${info.status === "saving" ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-2 p-3 text-sm">
        <div className="font-bold">{label}</div>
        {info.status === "saved" && (
          <p className="text-muted-foreground">
            {t("All changes are saved to the database")}
            {info.lastSyncedAt
              ? ` (${t("last checked {time}", { time: format(new Date(info.lastSyncedAt), "HH:mm:ss") })})`
              : ""}
            .
          </p>
        )}
        {info.status === "unsaved" && (
          <p className="text-muted-foreground">
            {t("Your latest changes will be saved in a moment.")}
          </p>
        )}
        {info.status === "saving" && (
          <p className="text-muted-foreground">{t("Saving to the database…")}</p>
        )}
        {info.status === "error" && (
          <>
            <p className="text-destructive">{infoMessage}</p>
            <p className="text-muted-foreground">
              {t(
                "Your changes are kept on this device. Do not clear the browser data until this says Saved.",
              )}
            </p>
          </>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded-md border px-2 py-1 text-xs font-semibold hover:bg-accent"
            onClick={() => void syncNow()}
          >
            {t("Sync now")}
          </button>
          {info.forbidden && (
            <button
              type="button"
              className="rounded-md border px-2 py-1 text-xs font-semibold text-destructive hover:bg-accent"
              onClick={() => {
                if (window.confirm(t("Discard the changes that could not be saved?")))
                  discardUnsavedChanges();
              }}
            >
              {t("Discard my changes")}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function NotificationBell() {
  const t = useT();
  const state = useAppState();
  const items = useMemo(() => {
    const today = todayISO();
    return state.invoices
      .map((inv) => ({ inv, sum: summarizeInvoice(inv, state.payments) }))
      .filter(({ inv, sum }) => sum.balance > 0 && inv.requiredDate && inv.requiredDate < today)
      .map(({ inv, sum }) => ({
        inv,
        sum,
        student:
          state.students.find((s) => s.id === inv.studentId)?.fullName ?? t("Unknown student"),
      }));
  }, [state, t]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("Notifications ({count})", { count: items.length })}
          className="relative grid size-10 place-items-center rounded-full hover:bg-header-foreground/10"
        >
          <Bell className="size-5" />
          {items.length > 0 && (
            <span className="absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
              {items.length}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-4 py-2 text-sm font-bold">{t("Overdue invoices")}</div>
        {items.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            {t("No overdue invoices.")}
          </p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {items.map(({ inv, sum, student }) => (
              <li key={inv.id} className="border-b last:border-0">
                <Link
                  to="/invoices/$invoiceId"
                  params={{ invoiceId: inv.id }}
                  className="block px-4 py-2 text-sm hover:bg-accent"
                >
                  <div className="font-semibold">
                    {inv.number} · {student}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {money(sum.balance)}{" "}
                    {t("due since {date}", { date: formatDate(inv.requiredDate) })}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
