import { createFileRoute } from "@tanstack/react-router";
import { Megaphone, Pin, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  type AnnouncementRow,
} from "@/lib/backend";
import { formatDateTime } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT, useErrorText } from "@/lib/i18n";
import { useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/announcements")({
  head: () =>
    pageHead("Announcements", "School announcements for everyone, teachers, or one class."),
  component: AnnouncementsPage,
});

function AnnouncementsPage() {
  const t = useT();
  const errorText = useErrorText();
  const session = useSession();
  const state = useAppState();
  const isAdmin = session?.role === "school_admin";
  const [rows, setRows] = useState<AnnouncementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"all" | "teachers" | "class">("all");
  const [classId, setClassId] = useState("");
  const [priority, setPriority] = useState<"normal" | "high">("normal");
  const [pinned, setPinned] = useState(false);
  const [expiresOn, setExpiresOn] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await listAnnouncements());
    } catch (error) {
      toast.error(errorText(error, "Could not load announcements."));
    } finally {
      setLoading(false);
    }
  }, [errorText]);

  useEffect(() => {
    void load();
  }, [load]);

  async function publish(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await createAnnouncement({
        title,
        body,
        audience,
        classId: audience === "class" ? classId : null,
        priority,
        pinned,
        expiresAt: expiresOn ? new Date(`${expiresOn}T23:59:59`).toISOString() : null,
      });
      toast.success(t("Announcement published"));
      setTitle("");
      setBody("");
      setPinned(false);
      setExpiresOn("");
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not publish."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t("Delete this announcement?"))) return;
    try {
      await deleteAnnouncement(id);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not delete."));
    }
  }

  return (
    <PageShell module="announcements">
      {isAdmin && (
        <Card>
          <CardTitle>{t("New announcement")}</CardTitle>
          <form onSubmit={publish} className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Title")}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={200}
              />
            </Field>
            <Field label={t("Who receives it")}>
              <NativeSelect
                value={audience}
                onChange={(e) => setAudience(e.target.value as typeof audience)}
              >
                <option value="all">{t("Everyone")}</option>
                <option value="teachers">{t("Teachers only")}</option>
                <option value="class">{t("One class only")}</option>
              </NativeSelect>
            </Field>
            {audience === "class" && (
              <Field label={t("Class")}>
                <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)} required>
                  <option value="">—</option>
                  {state.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label={t("Priority")}>
              <NativeSelect
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
              >
                <option value="normal">{t("Normal")}</option>
                <option value="high">{t("High")}</option>
              </NativeSelect>
            </Field>
            <Field label={t("Expires on (optional)")}>
              <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="size-4"
              />
              {t("Pin to top")}
            </label>
            <div className="sm:col-span-2">
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                maxLength={5000}
                rows={3}
              />
            </div>
            <div>
              <Button type="submit" disabled={saving}>
                <Megaphone /> {t("Publish")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Notice>{t("Loading…")}</Notice>
      ) : rows.length === 0 ? (
        <EmptyState>{t("No announcements yet.")}</EmptyState>
      ) : (
        rows.map((row) => (
          <Card key={row.id} className={row.priority === "high" ? "border-warning/60" : undefined}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="flex items-center gap-2 font-bold">
                {row.pinned && <Pin className="size-4 text-primary" />}
                {row.title}
                {row.priority === "high" && (
                  <span className="rounded-full bg-warning/20 px-2 py-0.5 text-xs font-bold">
                    {t("High")}
                  </span>
                )}
              </h2>
              {isAdmin && (
                <button
                  type="button"
                  aria-label={t("Delete")}
                  onClick={() => void remove(row.id)}
                  className="text-destructive hover:opacity-70"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm">{row.body}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              {row.createdByName} · {formatDateTime(row.createdAt)}
              {row.audience === "class" && row.className ? ` · ${row.className}` : ""}
              {row.audience === "teachers" ? ` · ${t("Teachers only")}` : ""}
            </p>
          </Card>
        ))
      )}
    </PageShell>
  );
}
