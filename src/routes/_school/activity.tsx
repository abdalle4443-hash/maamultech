import { createFileRoute } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, EmptyState, Notice, PageShell, TableWrap } from "@/components/school/ui";
import { Input } from "@/components/ui/input";
import { listActivityLog, type ActivityLogRow } from "@/lib/backend";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/activity")({
  head: () => pageHead("Activity Log", "Who did what in this school, and when."),
  component: ActivityPage,
});

/** Human label for an audit action, e.g. workspace.save → Saved changes. */
function actionLabel(action: string): string {
  const labels: Record<string, string> = {
    "auth.login": "Signed in",
    "auth.logout": "Signed out",
    "workspace.create": "Created workspace",
    "workspace.save": "Saved changes",
    "workspace.restore": "Restored backup",
    "announcement.create": "Published announcement",
    "announcement.delete": "Deleted announcement",
    "certificate.issue": "Issued certificate",
    "certificate.revoke": "Revoked certificate",
    "invitation.accepted": "Accepted invitation",
    "subscription.updated": "Subscription updated",
  };
  return labels[action] ?? action;
}

function detailText(row: ActivityLogRow): string {
  let d: Record<string, unknown> = {};
  try {
    d = JSON.parse(row.details || "{}") as Record<string, unknown>;
  } catch {
    d = {};
  }
  const parts: string[] = [];
  if (typeof d["title"] === "string") parts.push(d["title"]);
  if (typeof d["number"] === "string") parts.push(d["number"]);
  if (typeof d["studentName"] === "string") parts.push(d["studentName"]);
  if (typeof d["audience"] === "string")
    parts.push(d["className"] ? `${d["audience"]}: ${String(d["className"])}` : d["audience"]);
  for (const kind of ["created", "updated", "deleted"] as const) {
    const counts = d[kind] as Record<string, number> | undefined;
    if (counts) for (const [key, n] of Object.entries(counts)) parts.push(`${kind} ${n} ${key}`);
  }
  if (Array.isArray(d["changed"]) && parts.length === 0)
    parts.push((d["changed"] as string[]).join(", "));
  return parts.join(" · ");
}

function ActivityPage() {
  const t = useT();
  const session = useSession();
  const [rows, setRows] = useState<ActivityLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const load = useCallback(async (q: string) => {
    try {
      setRows(await listActivityLog(q));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the activity log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.role !== "school_admin") {
      setLoading(false);
      return;
    }
    const timer = setTimeout(() => void load(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [load, search, session?.role]);

  if (session?.role !== "school_admin") {
    return (
      <PageShell module="activity">
        <Notice tone="warning">
          {t("Only the school administrator can view the activity log.")}
        </Notice>
      </PageShell>
    );
  }

  return (
    <PageShell module="activity" description={t("Who did what, and when.")}>
      <Card>
        <div className="relative mb-3 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search activity…")}
            className="pl-8"
          />
        </div>
        {loading ? (
          <Notice>{t("Loading…")}</Notice>
        ) : rows.length === 0 ? (
          <EmptyState>{t("No activity recorded yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="whitespace-nowrap text-xs text-muted-foreground">
                    {new Date(row.createdAt).toLocaleString()}
                  </td>
                  <td className="font-semibold">{row.actorName}</td>
                  <td>{actionLabel(row.action)}</td>
                  <td className="text-xs text-muted-foreground">{detailText(row)}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </PageShell>
  );
}
