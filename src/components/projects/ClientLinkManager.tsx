"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

interface ClientLinkSummary {
  id: string;
  state: "OPEN" | "LOCKED_ANALYSIS" | "HELD_FOR_REVIEW" | "CLOSED";
  expiresAt: string;
  revokedAt: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
}

export function ClientLinkManager({
  projectId,
  projectTitle,
  initialSummaryDraft,
  initialSummaryApprovedAt,
}: {
  projectId: string;
  projectTitle: string | null;
  initialSummaryDraft: string | null;
  initialSummaryApprovedAt: string | null;
}) {
  const router = useRouter();
  const [summaryText, setSummaryText] = useState(initialSummaryDraft ?? "");
  const [approvedAt, setApprovedAt] = useState(initialSummaryApprovedAt);
  const [links, setLinks] = useState<ClientLinkSummary[]>([]);
  const [freshUrl, setFreshUrl] = useState<string | null>(null);
  const [reminderText, setReminderText] = useState(
    `Hi! When you have a moment, could you please review and answer the quick clarifying questions for "${projectTitle || "your project"}"? Here is your link:`
  );
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [clientEmail, setClientEmail] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/links`);
    if (res.ok) {
      const data = await res.json();
      setLinks(data.links ?? []);
    }
  }, [projectId]);

  useEffect(() => {
    loadLinks();
  }, [loadLinks]);

  const handleSaveSummary = async (approve: boolean) => {
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summary: summaryText, approve }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not save summary.");
      return;
    }
    setApprovedAt(data.summary.publicSummaryApprovedAt);
    router.refresh();
  };

  const handleGenerateLink = async () => {
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not generate link.");
      return;
    }
    setFreshUrl(data.clientUrl);
    await copyText(data.clientUrl, "client link");
    await loadLinks();
    router.refresh();
  };

  const handleApproveAndGenerateLink = async () => {
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: summaryText,
        approve: true,
        generateLink: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not approve summary.");
      return;
    }
    setApprovedAt(data.summary.publicSummaryApprovedAt);
    if (!data.clientUrl) {
      setError("Summary approved, but the client link was not returned.");
      router.refresh();
      return;
    }
    setFreshUrl(data.clientUrl);
    await copyText(data.clientUrl, "client link");
    await loadLinks();
    router.refresh();
  };

  const handleRevoke = async () => {
    await fetch(`/api/projects/${projectId}/links`, { method: "DELETE" });
    setFreshUrl(null);
    await loadLinks();
    router.refresh();
  };

  const activeLink = links.find((l) => !l.revokedAt && l.state !== "CLOSED");

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`Copied ${label}`);
      setTimeout(() => setCopiedMsg(null), 1800);
    } catch {
      // ignore if clipboard blocked
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Public Summary &amp; Client Clarification Link</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {error && (
          <div
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            role="alert"
          >
            {error}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="public-summary"
              className="text-sm font-medium text-stone-800"
            >
              Neutral Public Summary (shown to client)
            </label>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                approvedAt
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-800"
              }`}
            >
              {approvedAt ? "Approved" : "Needs approval"}
            </span>
          </div>
          <Textarea
            id="public-summary"
            value={summaryText}
            onChange={(e) => {
              setSummaryText(e.target.value);
              setApprovedAt(null);
            }}
            rows={3}
            placeholder="Write a neutral summary of the project before generating a client link..."
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleSaveSummary(false)}
            >
              Save Draft
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleSaveSummary(true)}
            >
              Approve Summary
            </Button>
            {!approvedAt && !activeLink && (
              <Button size="sm" onClick={handleApproveAndGenerateLink}>
                Approve &amp; Generate Link
              </Button>
            )}
          </div>
        </div>

        <div className="border-t border-stone-200 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-medium text-stone-900">Link Status: </span>
              <span className="text-stone-700">
                {activeLink ? activeLink.state : "No active link"}
              </span>
              {activeLink?.lastOpenedAt && (
                <span className="ml-2 text-xs text-stone-500">
                  · Last opened:{" "}
                  {new Date(activeLink.lastOpenedAt).toLocaleString()}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={handleGenerateLink}>
                {activeLink ? "Regenerate Link" : "Generate Client Link"}
              </Button>
              {activeLink && (
                <Button size="sm" variant="outline" onClick={handleRevoke}>
                  Revoke
                </Button>
              )}
            </div>
          </div>

          {freshUrl && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-2">
              <p className="font-semibold text-emerald-900">
                One-time link (copied/shown once — save it before leaving):
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 break-all rounded bg-white px-2 py-1 border border-emerald-200 text-stone-800">
                  {freshUrl}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => copyText(freshUrl, "client link")}
                >
                  Copy Link
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="client@example.com (optional)"
                  className="h-8 flex-1 rounded border border-emerald-200 bg-white px-2 text-xs text-stone-900"
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={sendingEmail || !clientEmail.trim()}
                  onClick={async () => {
                    setError(null);
                    setSendingEmail(true);
                    try {
                      const res = await fetch(`/api/projects/${projectId}/links/email`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          toEmail: clientEmail.trim(),
                          message: `Hi! Please review and answer a few quick questions for your project here:\n${freshUrl}`,
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok) {
                        setError(data.error || "Could not send email.");
                        return;
                      }
                      setCopiedMsg(`Emailed link to ${clientEmail.trim()}`);
                      setClientEmail("");
                    } finally {
                      setSendingEmail(false);
                    }
                  }}
                >
                  {sendingEmail ? "Sending..." : "Send by Email"}
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-2">
            <label
              htmlFor="polite-reminder"
              className="text-xs font-medium text-stone-600"
            >
              Polite Reminder Message (editable plain text)
            </label>
            <Textarea
              id="polite-reminder"
              value={reminderText}
              onChange={(e) => setReminderText(e.target.value)}
              rows={2}
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  copyText(
                    freshUrl ? `${reminderText} ${freshUrl}` : reminderText,
                    "polite reminder"
                  )
                }
              >
                Copy polite reminder
              </Button>
              {copiedMsg && (
                <span className="text-xs text-emerald-700">{copiedMsg}</span>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
