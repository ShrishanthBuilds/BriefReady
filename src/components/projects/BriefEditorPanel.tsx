"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BRIEF_SECTION_LABELS, type BriefSections } from "@/lib/brief-types";

interface UnresolvedRequirement {
  id: string;
  stableKey: string;
  description: string;
  status: "UNCLEAR" | "MISSING";
  isBlocking: boolean;
}

interface DecisionRecord {
  id: string;
  requirementStableKey: string;
  decision: "accept" | "defer" | "exclude";
  reason: string | null;
  acknowledgedBlocking: boolean;
  resolutionStatus: "open" | "resolved" | null;
  resolutionNote: string | null;
  status: "active" | "superseded";
}

interface DeliverableRow {
  id: string;
  name: string;
  description: string;
  status: string;
  isCompleted: boolean;
}

interface BriefVersionRow {
  id: string;
  versionNumber: number;
  contentHash: string;
  createdAt: string;
}

interface ConfirmationRow {
  id: string;
  briefVersionId: string;
  confirmedAt: string;
  status: "active" | "superseded";
}

export function BriefEditorPanel({
  projectId,
  projectTitle,
  initialStatus,
  unresolvedRequirements,
}: {
  projectId: string;
  projectTitle: string | null;
  initialStatus: string;
  unresolvedRequirements: UnresolvedRequirement[];
}) {
  const router = useRouter();
  const [projectStatus, setProjectStatus] = useState(initialStatus);
  const [sections, setSections] = useState<BriefSections | null>(null);
  const [versionNumber, setVersionNumber] = useState(1);
  const [versions, setVersions] = useState<BriefVersionRow[]>([]);
  const [confirmations, setConfirmations] = useState<ConfirmationRow[]>([]);
  const [deliverables, setDeliverables] = useState<DeliverableRow[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);

  const [saveState, setSaveState] = useState<
    "saved" | "dirty" | "saving" | "error"
  >("saved");
  const [conflict, setConflict] = useState<{
    latestVersionNumber: number;
    latestSections: BriefSections;
  } | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  const [newDelivName, setNewDelivName] = useState("");
  const [newDelivDesc, setNewDelivDesc] = useState("");

  const [decisionDrafts, setDecisionDrafts] = useState<
    Record<
      string,
      {
        decision: "accept" | "defer" | "exclude";
        reason: string;
        acknowledgedBlocking: boolean;
      }
    >
  >({});

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadAll = useCallback(async () => {
    const [briefRes, delivRes, decRes] = await Promise.all([
      fetch(`/api/projects/${projectId}/brief`),
      fetch(`/api/projects/${projectId}/deliverables`),
      fetch(`/api/projects/${projectId}/decisions`),
    ]);
    if (briefRes.ok) {
      const bData = await briefRes.json();
      setProjectStatus(bData.projectStatus);
      setSections(bData.brief.draftSectionsJson);
      setVersionNumber(bData.brief.draftVersionNumber);
      setVersions(bData.brief.versions ?? []);
      setConfirmations(bData.confirmations ?? []);
      setSaveState(bData.brief.isDirty ? "dirty" : "saved");
    }
    if (delivRes.ok) {
      const dData = await delivRes.json();
      setDeliverables(dData.deliverables ?? []);
    }
    if (decRes.ok) {
      const decData = await decRes.json();
      setDecisions(decData.decisions ?? []);
    }
  }, [projectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const persistDraft = useCallback(
    async (nextSections: BriefSections, baseVersion: number, force = false) => {
      setSaveState("saving");
      setError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/brief`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sections: nextSections,
            baseVersionNumber: baseVersion,
            force,
          }),
        });
        const data = await res.json();
        if (res.status === 409) {
          setSaveState("error");
          setConflict({
            latestVersionNumber: data.latestVersionNumber,
            latestSections: data.latestSections,
          });
          return;
        }
        if (!res.ok) {
          setSaveState("error");
          setError(data.error || "Failed to autosave brief.");
          return;
        }
        setVersionNumber(data.brief.draftVersionNumber);
        setConflict(null);
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    },
    [projectId]
  );

  const handleSectionChange = (key: keyof BriefSections, value: string) => {
    if (!sections) return;
    const next = { ...sections, [key]: value };
    setSections(next);
    setSaveState("dirty");
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      void persistDraft(next, versionNumber);
    }, 800);
  };

  const handleSaveVersion = async () => {
    setError(null);
    setInfo(null);
    if (sections && saveState === "dirty") {
      await persistDraft(sections, versionNumber);
    }
    const res = await fetch(`/api/projects/${projectId}/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_version" }),
    });
    const data = await res.json();
    if (res.ok) {
      setInfo(
        data.created
          ? `Saved formal Brief v${data.version.versionNumber}.`
          : `No changes since Brief v${data.version.versionNumber}.`
      );
      await loadAll();
    }
  };

  const handleSaveDecision = async (req: UnresolvedRequirement) => {
    setError(null);
    const d = decisionDrafts[req.stableKey] ?? {
      decision: "accept",
      reason: "",
      acknowledgedBlocking: false,
    };
    const res = await fetch(`/api/projects/${projectId}/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requirementStableKey: req.stableKey,
        decision: d.decision,
        reason: d.reason || null,
        acknowledgedBlocking: d.acknowledgedBlocking,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not save decision.");
      return;
    }
    await loadAll();
    router.refresh();
  };

  const handleAcceptAllNonBlocking = async () => {
    if (pendingNonBlocking.length === 0) return;
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decisions: pendingNonBlocking.map((req) => ({
          requirementStableKey: req.stableKey,
          decision: "accept",
          reason: null,
          acknowledgedBlocking: false,
        })),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Some decisions could not be saved.");
    } else {
      setInfo(
        `Accepted ${pendingNonBlocking.length} non-blocking item${pendingNonBlocking.length === 1 ? "" : "s"}.`
      );
    }
    await loadAll();
    router.refresh();
  };

  const handleAddDeliverable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDelivName.trim() || !newDelivDesc.trim()) return;
    const res = await fetch(`/api/projects/${projectId}/deliverables`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newDelivName.trim(),
        description: newDelivDesc.trim(),
      }),
    });
    if (res.ok) {
      setNewDelivName("");
      setNewDelivDesc("");
      await loadAll();
      router.refresh();
    }
  };

  const handleToggleDeliverable = async (d: DeliverableRow) => {
    await fetch(`/api/projects/${projectId}/deliverables`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deliverableId: d.id,
        isCompleted: !d.isCompleted,
        status: !d.isCompleted ? "completed" : "pending",
      }),
    });
    await loadAll();
  };

  const handleDeleteDeliverable = async (d: DeliverableRow) => {
    await fetch(`/api/projects/${projectId}/deliverables`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deliverableId: d.id,
        isDeleted: true,
      }),
    });
    await loadAll();
    router.refresh();
  };

  const handleConfirm = async () => {
    setError(null);
    setInfo(null);
    if (sections && saveState === "dirty") {
      await persistDraft(sections, versionNumber);
    }
    const res = await fetch(`/api/projects/${projectId}/confirm`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not confirm brief.");
      return;
    }
    setInfo("Scope confirmed! Project is now Brief Ready.");
    await loadAll();
    router.refresh();
  };

  const activeDecisionByKey = new Map(
    decisions
      .filter((d) => d.status === "active")
      .map((d) => [d.requirementStableKey, d])
  );

  const pendingNonBlocking = unresolvedRequirements.filter(
    (req) => !req.isBlocking && !activeDecisionByKey.has(req.stableKey)
  );

  const activeConfirmation = confirmations.find((c) => c.status === "active");

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href={`/projects/${projectId}`}
            className="text-sm text-stone-600 hover:text-stone-900"
          >
            &larr; Back to Project Workspace
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-stone-900">
              Brief Editor — {projectTitle || "Untitled project"}
            </h1>
            <span
              className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                projectStatus === "BRIEF_READY"
                  ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                  : "bg-stone-100 text-stone-700 border border-stone-300"
              }`}
            >
              {projectStatus === "BRIEF_READY" ? "Brief Ready" : projectStatus}
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Draft v{versionNumber} ·{" "}
            {saveState === "saving"
              ? "Saving..."
              : saveState === "dirty"
                ? "Unsaved changes"
                : saveState === "error"
                  ? "Save error"
                  : "All changes saved"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          <a
            href={`/api/projects/${projectId}/brief/pdf`}
            download
          >
            <Button variant="outline" size="sm" type="button">
              Download PDF
            </Button>
          </a>
          <a
            href={`/api/projects/${projectId}/brief/export?format=markdown`}
            download
          >
            <Button variant="outline" size="sm" type="button">
              Markdown
            </Button>
          </a>
          <a
            href={`/api/projects/${projectId}/brief/export?format=json`}
            download
          >
            <Button variant="outline" size="sm" type="button">
              JSON
            </Button>
          </a>
          <a
            href={`/api/projects/${projectId}/brief/export?format=checklist`}
            download
          >
            <Button variant="outline" size="sm" type="button">
              Task Checklist
            </Button>
          </a>
          {confirmations.some((c) => c.status === "active") && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={async () => {
                setError(null);
                const res = await fetch(`/api/projects/${projectId}/brief/share`, {
                  method: "POST",
                });
                const data = await res.json();
                if (!res.ok) {
                  setError(data.error || "Could not create share link.");
                  return;
                }
                try {
                  await navigator.clipboard.writeText(data.shareUrl);
                  setInfo(`Sign-off link copied: ${data.shareUrl}`);
                } catch {
                  setInfo(`Sign-off link: ${data.shareUrl}`);
                }
              }}
            >
              Share Sign-Off Link
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={async () => {
              if (!sections) return;
              const text = BRIEF_SECTION_LABELS.map(
                ({ key, label }) => `## ${label}\n${sections[key] || ""}`
              ).join("\n\n");
              try {
                await navigator.clipboard.writeText(text);
                setInfo("Brief copied to clipboard.");
              } catch {
                // ignore clipboard failure in restricted contexts
              }
            }}
          >
            Copy Brief
          </Button>
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => window.print()}
          >
            Print
          </Button>
          <Button variant="outline" size="sm" onClick={handleSaveVersion}>
            Save Formal Version
          </Button>
          <Button size="sm" onClick={handleConfirm}>
            Confirm Scope (&quot;Brief Ready&quot;)
          </Button>
        </div>
      </div>

      {info && (
        <div
          className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          role="status"
        >
          {info}
        </div>
      )}
      {error && (
        <div
          className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* Optimistic Concurrency Conflict Banner */}
      {conflict && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3 text-sm text-amber-900">
          <p className="font-semibold">
            Version conflict: a newer draft (v{conflict.latestVersionNumber})
            was saved elsewhere.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSections(conflict.latestSections);
                setVersionNumber(conflict.latestVersionNumber);
                setConflict(null);
                setSaveState("saved");
              }}
            >
              Reload latest
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowCompare((v) => !v)}
            >
              {showCompare ? "Hide compare" : "Compare"}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (sections) {
                  void persistDraft(sections, conflict.latestVersionNumber, true);
                }
              }}
            >
              Save mine as a copy
            </Button>
          </div>
          {showCompare && (
            <pre className="max-h-48 overflow-auto rounded bg-white p-3 text-xs border border-amber-200">
              {JSON.stringify(conflict.latestSections, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* Unresolved Item Decisions */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>
            Unresolved Items Requiring Decisions ({unresolvedRequirements.length})
          </CardTitle>
          {pendingNonBlocking.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleAcceptAllNonBlocking}
            >
              Accept All Non-Blocking ({pendingNonBlocking.length})
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {unresolvedRequirements.length === 0 ? (
            <p className="text-sm text-stone-600">
              No unresolved requirements. Ready to confirm scope!
            </p>
          ) : (
            unresolvedRequirements.map((req) => {
              const existing = activeDecisionByKey.get(req.stableKey);
              const draft = decisionDrafts[req.stableKey] ?? {
                decision: existing?.decision ?? "accept",
                reason: existing?.reason ?? "",
                acknowledgedBlocking: existing?.acknowledgedBlocking ?? false,
              };
              return (
                <div
                  key={req.id}
                  className="rounded-lg border border-stone-200 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-stone-900">
                        {req.description}
                      </span>
                      {req.isBlocking && (
                        <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                          BLOCKING
                        </span>
                      )}
                      {existing && (
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          Decided: {existing.decision}
                        </span>
                      )}
                    </div>
                  </div>

                  {req.isBlocking && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                      Warning: This blocking item materially affects scope, cost,
                      timeline, or deliverables.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {(["accept", "defer", "exclude"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          setDecisionDrafts((prev) => ({
                            ...prev,
                            [req.stableKey]: { ...draft, decision: opt },
                          }))
                        }
                        className={`rounded-md border px-3 py-1 text-xs font-medium capitalize ${
                          draft.decision === opt
                            ? "border-stone-900 bg-stone-900 text-white"
                            : "border-stone-300 bg-white text-stone-700"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>

                  <Input
                    value={draft.reason}
                    onChange={(e) =>
                      setDecisionDrafts((prev) => ({
                        ...prev,
                        [req.stableKey]: { ...draft, reason: e.target.value },
                      }))
                    }
                    placeholder={
                      draft.decision === "accept"
                        ? "Optional resolution note..."
                        : "Written reason (required for defer/exclude)..."
                    }
                  />

                  {req.isBlocking &&
                    (draft.decision === "accept" ||
                      draft.decision === "defer") && (
                      <label className="flex items-center gap-2 text-xs text-stone-800">
                        <input
                          type="checkbox"
                          checked={draft.acknowledgedBlocking}
                          onChange={(e) =>
                            setDecisionDrafts((prev) => ({
                              ...prev,
                              [req.stableKey]: {
                                ...draft,
                                acknowledgedBlocking: e.target.checked,
                              },
                            }))
                          }
                        />
                        I acknowledge the risk of {draft.decision}ing this
                        blocking item.
                      </label>
                    )}

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleSaveDecision(req)}
                  >
                    Save Decision
                  </Button>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Deliverables Checklist */}
      <Card>
        <CardHeader>
          <CardTitle>Deliverables Checklist ({deliverables.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {deliverables.map((d) => (
            <div
              key={d.id}
              className="flex flex-col gap-2 rounded-md border border-stone-200 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={d.isCompleted}
                  onChange={() => handleToggleDeliverable(d)}
                  className="mt-1"
                />
                <div>
                  <p
                    className={`text-sm font-medium ${
                      d.isCompleted
                        ? "line-through text-stone-500"
                        : "text-stone-900"
                    }`}
                  >
                    {d.name}
                  </p>
                  <p className="text-xs text-stone-600">{d.description}</p>
                </div>
              </label>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleDeleteDeliverable(d)}
              >
                Remove
              </Button>
            </div>
          ))}

          <form
            onSubmit={handleAddDeliverable}
            className="flex flex-col gap-2 sm:flex-row pt-2"
          >
            <Input
              value={newDelivName}
              onChange={(e) => setNewDelivName(e.target.value)}
              placeholder="New deliverable name..."
            />
            <Input
              value={newDelivDesc}
              onChange={(e) => setNewDelivDesc(e.target.value)}
              placeholder="Description..."
            />
            <Button type="submit" size="sm">
              Add
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 19-Section Editable Brief */}
      <Card>
        <CardHeader>
          <CardTitle>Structured Brief Sections</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {sections &&
            BRIEF_SECTION_LABELS.map(({ key, label }) => (
              <div key={key} className="space-y-1">
                <label
                  htmlFor={`brief-${key}`}
                  className="text-sm font-medium text-stone-800"
                >
                  {label}
                </label>
                <Textarea
                  id={`brief-${key}`}
                  value={sections[key]}
                  onChange={(e) => handleSectionChange(key, e.target.value)}
                  rows={3}
                />
              </div>
            ))}
        </CardContent>
      </Card>

      {/* Versions & Confirmation History */}
      <Card>
        <CardHeader>
          <CardTitle>Versions &amp; Confirmations</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-stone-700">
          {activeConfirmation && (
            <p className="text-emerald-800 font-medium">
              Active Confirmation:{" "}
              {new Date(activeConfirmation.confirmedAt).toLocaleString()}
            </p>
          )}
          {versions.length === 0 ? (
            <p className="text-stone-500">No formal versions saved yet.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center gap-3">
                  <span>
                    Version {v.versionNumber} ·{" "}
                    {new Date(v.createdAt).toLocaleString()}
                  </span>
                  <a
                    href={`/api/projects/${projectId}/brief/pdf?versionId=${v.id}`}
                    className="underline text-stone-800 hover:text-stone-950 print:hidden"
                  >
                    PDF
                  </a>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
