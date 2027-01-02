import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Clock, Info, ShieldCheck } from "lucide-react";
import { forwardRef, type ComponentProps, type ReactNode } from "react";

import { getModule, type ModuleKey } from "@/lib/modules";
import { moduleTitle, useLanguage, useT } from "@/lib/i18n";
import { normalizeOrgType } from "@/lib/madrasa";
import { useSession } from "@/lib/store";
import type { InvoiceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export function PageShell({
  module,
  title,
  arabic,
  description,
  actions,
  children,
  backTo = "dashboard",
}: {
  module?: ModuleKey;
  title?: string;
  arabic?: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  backTo?: "dashboard" | "invoices";
}) {
  const m = module ? getModule(module) : null;
  const Icon = m?.icon;
  const t = useT();
  const { lang } = useLanguage();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  // Main title in the active language; the small subtitle shows the English
  // name when the language is Somali/Arabic, and the Arabic name in English
  // mode. Phase 37: a madrasa is Arabic only, so it gets NO subtitle —
  // the old Somali subtitle next to the Arabic title is gone.
  const displayTitle = title ? t(title) : m ? moduleTitle(m, lang) : undefined;
  const subtitle = isMadrasa
    ? undefined
    : lang === "en"
      ? (arabic ?? m?.arabic)
      : (title ?? m?.title);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {backTo === "dashboard" ? (
            <Link
              to="/dashboard"
              className="no-print mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
            >
              <ArrowLeft className="size-4 rtl:-scale-x-100" /> {t("Dashboard")}
            </Link>
          ) : (
            <Link
              to="/invoices"
              className="no-print mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
            >
              <ArrowLeft className="size-4 rtl:-scale-x-100" /> {t("All invoices")}
            </Link>
          )}
          <div className="flex items-center gap-3">
            {Icon && m && (
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", m.tone)}>
                <Icon className="size-5" />
              </span>
            )}
            <h1 className="flex flex-wrap items-baseline gap-x-3 text-xl font-extrabold tracking-tight sm:text-2xl">
              {displayTitle}
              {subtitle && subtitle !== displayTitle && (
                <span
                  className="font-arabic text-base font-bold text-primary"
                  dir={lang === "en" ? "rtl" : "ltr"}
                  lang={lang === "en" ? "ar" : "en"}
                >
                  {subtitle}
                </span>
              )}
            </h1>
          </div>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">
              {typeof description === "string" ? t(description) : description}
            </p>
          )}
        </div>
        {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("rounded-xl border bg-card p-4 shadow-card sm:p-5", className)} {...props} />
  );
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-bold">{children}</h2>
      {right}
    </div>
  );
}

type Tone = "info" | "warning" | "records";

export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  const styles: Record<Tone, string> = {
    info: "border-primary/25 bg-primary/5 text-foreground",
    warning: "border-warning/50 bg-warning/10 text-foreground",
    records: "border-success/40 bg-success/10 text-foreground",
  };
  const Icon = tone === "records" ? ShieldCheck : tone === "warning" ? AlertTriangle : Info;
  return (
    <div className={cn("flex gap-2 rounded-lg border px-3 py-2 text-sm", styles[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function RecordsOnlyNotice() {
  const t = useT();
  return (
    <Notice tone="records" className="no-print">
      <strong>{t("Records only.")}</strong>{" "}
      {t(
        "Recording a payment here does not move any money. No E-Dahab, Zaad, bank or other payment gateway is connected in this build.",
      )}
    </Notice>
  );
}

export function ComingSoon({ title, children }: { title: string; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="rounded-xl border border-dashed bg-card/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold">{t(title)}</h3>
        <ComingSoonBadge />
      </div>
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

export function ComingSoonBadge() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
      <Clock className="size-3" /> {t("Coming soon — not yet built")}
    </span>
  );
}

export function Field({
  label,
  required,
  children,
  className,
  hint,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
  hint?: ReactNode;
}) {
  const t = useT();
  return (
    <label className={cn("block space-y-1", className)}>
      <span className="text-sm font-semibold">
        {t(label)}
        {required && <span className="text-destructive"> *</span>}
      </span>
      {children}
      {hint && (
        <span className="block text-xs text-muted-foreground">
          {typeof hint === "string" ? t(hint) : hint}
        </span>
      )}
    </label>
  );
}

export const NativeSelect = forwardRef<HTMLSelectElement, ComponentProps<"select">>(
  function NativeSelect({ className, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 md:text-sm",
          className,
        )}
        {...props}
      />
    );
  },
);

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const t = useT();
  const cls: Record<InvoiceStatus, string> = {
    Paid: "bg-success/15 text-success",
    Partial: "bg-warning/20 text-warning-foreground",
    Unpaid: "bg-destructive/12 text-destructive",
  };
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-bold", cls[status])}>
      {t(status)}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-full text-sm [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2 [&_th]:text-start [&_th]:text-xs [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted-foreground [&_tbody_tr]:border-t">
        {children}
      </table>
    </div>
  );
}

export function SegmentTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
}) {
  const t = useT();
  return (
    <div className="no-print -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
            value === o.value
              ? "border-primary bg-primary text-primary-foreground"
              : "bg-card text-foreground hover:bg-accent",
          )}
        >
          {typeof o.label === "string" ? t(o.label) : o.label}
        </button>
      ))}
    </div>
  );
}
