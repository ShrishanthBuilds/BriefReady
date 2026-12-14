"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FreelancerClarificationManager } from "@/components/projects/FreelancerClarificationManager";
import { ClientLinkManager } from "@/components/projects/ClientLinkManager";

interface EvidenceItem {
  id: string;
  quote: string;
  matchStart: number;
  matchEnd: number;
  withdrawal: { id: string } | null;
}

interface RequirementItem {
  id: string;
  stableKey: string;
  description: string;
  category: string;
  explanation: string;
  status: "CONFIRMED" | "UNCLEAR" | "MISSING" | "FREELANCER_DECISION";
  provenance: string;
  isBlocking: boolean;
  analysisId?: string | null;
  noLongerDetected?: boolean;
  evidences: EvidenceItem[];
}

interface VagueTermItem {
  id: string;
  term: string;
  quote: string;
  explanation: string;
  resolved: boolean;
}

interface AnalysisItem {
  id: string;
  version: number;
  status: string;
  isDemo: boolean;
  provider: string | null;
  model: string | null;
  failureCategory: string | null;
  summaryJson: { refinedSummary?: string } | null;
  vagueTerms: VagueTermItem[];
}

interface DeliverableItem {
  id: string;
  name: string;
  description: string;
  status: string;
  isCompleted: boolean;
}

interface QuestionItem {
  id: string;
  text: string;
  technicalLevel: "none" | "basic" | "technical";
  essential: boolean;
}

export interface ProjectWorkspaceProps {
  project: {
    id: string;
    title: string | null;
    category: string | null;
    status: string;
    clientMobileShared: boolean;
    clientMobileNumber: string | null;
    publicSummaryDraft: string | null;
    publicSummaryApprovedAt: string | null;
    client: { name: string | null; email: string } | null;
    originalRequest: { content: string } | null;
    analyses: AnalysisItem[];
    requirements: RequirementItem[];
    deliverables: DeliverableItem[];
    questions: QuestionItem[];
  };
}

const statusBadges: Record<RequirementItem["status"], string> = {
  CONFIRMED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  UNCLEAR: "bg-amber-50 text-amber-800 border-amber-200",
  MISSING: "bg-stone-100 text-stone-700 border-stone-300",
  FREELANCER_DECISION: "bg-blue-50 text-blue-800 border-blue-200",
};

const statusLabels: Record<RequirementItem["status"], string> = {
  CONFIRMED: "Confirmed",
  UNCLEAR: "Unclear",
  MISSING: "Missing",
  FREELANCER_DECISION: "Freelancer Decision",
};

export function ProjectWorkspace({ project }: ProjectWorkspaceProps) {
  const router = useRouter();
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editExplanation, setEditExplanation] = useState("");

  const latestAnalysis = project.analyses[0] ?? null;
  const pendingAnalysis = project.analyses.find(
    (a) => a.status === "PENDING_REVIEW"
  );
  const activeAnalysis = project.analyses.find((a) => a.status === "ACTIVE");
  const displayAnalysis = pendingAnalysis || activeAnalysis || latestAnalysis;

  const handleAnalyze = async () => {
    setError(null);
    setAnalyzing(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/analyze`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "AI analysis failed.");
        return;
      }
      router.refresh();
    } catch {
      setError("Failed to run analysis.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleReviewAnalysis = async (
    analysisId: string,
    action: "accept" | "reject"
  ) => {
    setError(null);
    const res = await fetch(`/api/projects/${project.id}/analyze`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysisId, action }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Failed to update analysis.");
      return;
    }
    router.refresh();
  };

  const handleSaveEdit = async (reqId: string) => {
    const res = await fetch(
      `/api/projects/${project.id}/requirements/${reqId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: editDesc,
          explanation: editExplanation,
        }),
      }
    );
    if (res.ok) {
      setEditingId(null);
      router.refresh();
    }
  };

  const handleSoftDelete = async (reqId: string) => {
    const res = await fetch(
      `/api/projects/${project.id}/requirements/${reqId}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      router.refresh();
    }
  };

  const handleResolveVague = async (termId: string, resolved: boolean) => {
    const res = await fetch(
      `/api/projects/${project.id}/vague-terms/${termId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved }),
      }
    );
    if (res.ok) {
      router.refresh();
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/dashboard"
            className="text-sm text-stone-600 hover:text-stone-900"
          >
            &larr; Back to Dashboard
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-stone-900">
              {project.title || "Untitled project"}
            </h1>
            <span className="rounded-full border border-stone-300 bg-stone-100 px-3 py-0.5 text-xs font-medium text-stone-700">
              {project.status}
            </span>
            {displayAnalysis?.isDemo && (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-0.5 text-xs font-semibold text-amber-800">
                DEMO MODE
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {project.category || "Uncategorized"}
            {project.client
              ? ` · Submitted by ${project.client.name || project.client.email}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href={`/projects/${project.id}/brief`}>
            <Button variant="outline">Brief Editor &amp; Confirm</Button>
          </Link>
          <Button onClick={handleAnalyze} disabled={analyzing}>
            {analyzing
              ? "Analyzing..."
              : displayAnalysis
                ? "Re-run AI Analysis"
                : "Run AI Analysis"}
          </Button>
        </div>
      </div>

      {/* Client Mobile Number (if consented) */}
      {project.clientMobileShared && project.clientMobileNumber && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <span className="font-semibold">Client Mobile (Call Consent Given):</span>{" "}
          {project.clientMobileNumber}
        </div>
      )}

      {/* Error Banner with Retry */}
      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          role="alert"
        >
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={handleAnalyze}>
            Retry
          </Button>
        </div>
      )}

      {/* Pending Review Banner + Side-by-Side Requirement Diff */}
      {pendingAnalysis && (() => {
        const pendingReqs = project.requirements.filter(
          (r) => r.analysisId === pendingAnalysis.id
        );
        const activeReqs = activeAnalysis
          ? project.requirements.filter((r) => r.analysisId === activeAnalysis.id)
          : [];
        const activeByKey = new Map(activeReqs.map((r) => [r.stableKey, r]));
        const pendingKeys = new Set(pendingReqs.map((r) => r.stableKey));

        const added = pendingReqs.filter((r) => !activeByKey.has(r.stableKey));
        const changed = pendingReqs
          .filter((r) => {
            const prev = activeByKey.get(r.stableKey);
            return prev && (prev.status !== r.status || prev.description !== r.description);
          })
          .map((r) => ({ prev: activeByKey.get(r.stableKey)!, next: r }));
        const removed = activeReqs.filter((r) => !pendingKeys.has(r.stableKey));
        const contradicted = pendingReqs.filter(
          (r) => r.category.toLowerCase() === "contradiction"
        );

        return (
          <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-amber-900">
                <p className="font-semibold">
                  Analysis v{pendingAnalysis.version} is pending your review
                </p>
                <p>
                  Questions from this analysis stay hidden from the client until you
                  accept it.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => handleReviewAnalysis(pendingAnalysis.id, "accept")}
                >
                  Accept Analysis
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleReviewAnalysis(pendingAnalysis.id, "reject")}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await fetch(`/api/projects/${project.id}/analyze`, {
                      method: "DELETE",
                    });
                    router.refresh();
                  }}
                >
                  Cancel Hold
                </Button>
              </div>
            </div>

            {activeAnalysis && (added.length > 0 || changed.length > 0 || removed.length > 0 || contradicted.length > 0) && (
              <div className="grid gap-3 rounded-md border border-amber-200 bg-white p-3 text-xs sm:grid-cols-2">
                <div>
                  <p className="font-semibold text-stone-900 mb-1">
                    Previous (v{activeAnalysis.version})
                  </p>
                  {changed.map(({ prev }) => (
                    <p key={`prev-${prev.id}`} className="text-stone-600 py-0.5">
                      <span className="font-medium">[{prev.status}]</span> {prev.description}
                    </p>
                  ))}
                  {removed.map((r) => (
                    <p key={`rem-${r.id}`} className="text-red-700 py-0.5">
                      <span className="font-medium">[No longer detected]</span> {r.description}
                    </p>
                  ))}
                  {changed.length === 0 && removed.length === 0 && (
                    <p className="text-stone-400">No removed or changed baseline items.</p>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-stone-900 mb-1">
                    Proposed (v{pendingAnalysis.version})
                  </p>
                  {changed.map(({ next }) => (
                    <p key={`next-${next.id}`} className="text-emerald-800 py-0.5">
                      <span className="font-medium">[{next.status}]</span> {next.description}
                    </p>
                  ))}
                  {added.map((r) => (
                    <p key={`add-${r.id}`} className="text-blue-800 py-0.5">
                      <span className="font-medium">[+ New · {r.status}]</span> {r.description}
                    </p>
                  ))}
                  {contradicted.map((r) => (
                    <p key={`con-${r.id}`} className="text-amber-800 py-0.5">
                      <span className="font-medium">[Contradiction]</span>{" "}
                      {r.explanation}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Next Recommended Step Banner */}
      {!pendingAnalysis && project.status !== "BRIEF_READY" && (
        <div className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-stone-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-stone-800">
            <span className="font-semibold text-stone-900">Next step: </span>
            {project.analyses.length === 0 ? (
              <span>Run initial AI analysis to extract requirements and questions.</span>
            ) : project.status === "ANSWERS_RECEIVED" ? (
              <span>
                Client answers received — run re-analysis to incorporate them into the brief.
              </span>
            ) : !project.publicSummaryApprovedAt ? (
              <span>
                Review the public summary below and click{" "}
                <strong>Approve &amp; Generate Link</strong> to collect client answers.
              </span>
            ) : (
              <span>
                Review unresolved items and confirm scope in the Brief Editor.
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {project.analyses.length === 0 ? (
              <Button size="sm" onClick={handleAnalyze} disabled={analyzing}>
                {analyzing ? "Analyzing..." : "Run AI Analysis"}
              </Button>
            ) : project.status === "ANSWERS_RECEIVED" ? (
              <Button size="sm" onClick={handleAnalyze} disabled={analyzing}>
                {analyzing ? "Analyzing..." : "Re-analyze with Answers"}
              </Button>
            ) : project.publicSummaryApprovedAt ? (
              <Link href={`/projects/${project.id}/brief`}>
                <Button size="sm">Open Brief &amp; Confirm</Button>
              </Link>
            ) : null}
          </div>
        </div>
      )}

      {/* Raw Client Request vs AI Refined Summary */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Original Client Request (Verbatim)</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap break-words font-sans text-sm text-stone-800 bg-stone-50 border border-stone-200 rounded-md p-4">
              {project.originalRequest?.content || "No request stored."}
            </pre>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              AI-Refined Summary{" "}
              {displayAnalysis?.isDemo && (
                <span className="ml-2 text-xs font-semibold text-amber-700">
                  (DEMO)
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-stone-700 leading-relaxed">
              {displayAnalysis?.summaryJson?.refinedSummary ||
                project.publicSummaryDraft ||
                "Run AI Analysis to extract requirements, vague wording, deliverables, and clarifying questions."}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Requirements */}
      <Card>
        <CardHeader>
          <CardTitle>
            Extracted Requirements ({project.requirements.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {project.requirements.length === 0 ? (
            <p className="text-sm text-stone-500">
              No requirements extracted yet. Click &quot;Run AI Analysis&quot; above.
            </p>
          ) : (
            <div className="space-y-3">
              {project.requirements.map((req) => (
                <div
                  key={req.id}
                  className="rounded-lg border border-stone-200 bg-white p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadges[req.status]}`}
                      >
                        {statusLabels[req.status]}
                      </span>
                      <span className="text-xs text-stone-500">
                        {req.category} · {req.provenance}
                      </span>
                      {req.isBlocking && (
                        <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-xs font-medium text-red-700">
                          Blocking
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingId(req.id);
                          setEditDesc(req.description);
                          setEditExplanation(req.explanation);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleSoftDelete(req.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>

                  {editingId === req.id ? (
                    <div className="space-y-3 pt-2">
                      <Input
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                      <Textarea
                        value={editExplanation}
                        onChange={(e) => setEditExplanation(e.target.value)}
                        rows={2}
                      />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => handleSaveEdit(req.id)}>
                          Save (marks Unclear if Confirmed)
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-stone-900">
                        {req.description}
                      </p>
                      <p className="text-xs text-stone-600">{req.explanation}</p>
                      {req.evidences.map((ev) => (
                        <blockquote
                          key={ev.id}
                          className="border-l-2 border-stone-300 pl-3 text-xs italic text-stone-600"
                        >
                          &ldquo;{ev.quote}&rdquo;
                          {ev.withdrawal && (
                            <span className="ml-2 font-semibold text-red-700">
                              (evidence withdrawn)
                            </span>
                          )}
                        </blockquote>
                      ))}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Vague Terms */}
      {displayAnalysis && displayAnalysis.vagueTerms.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              Vague Wording ({displayAnalysis.vagueTerms.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {displayAnalysis.vagueTerms.map((vt) => (
              <div
                key={vt.id}
                className="flex flex-col gap-2 rounded-lg border border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-stone-900">
                      &ldquo;{vt.term}&rdquo;
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        vt.resolved
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {vt.resolved ? "Resolved" : "Needs clarification"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-stone-600">{vt.explanation}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleResolveVague(vt.id, !vt.resolved)}
                >
                  {vt.resolved ? "Reopen" : "Mark resolved"}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Deliverables */}
      <Card>
        <CardHeader>
          <CardTitle>
            Deliverables ({project.deliverables.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {project.deliverables.length === 0 ? (
            <p className="text-sm text-stone-500">No deliverables yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {project.deliverables.map((d) => (
                <li
                  key={d.id}
                  className="rounded-md border border-stone-200 p-3"
                >
                  <p className="font-medium text-stone-900">{d.name}</p>
                  <p className="text-xs text-stone-600">{d.description}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Public Summary & Client Link */}
      <ClientLinkManager
        projectId={project.id}
        projectTitle={project.title}
        initialSummaryDraft={project.publicSummaryDraft}
        initialSummaryApprovedAt={project.publicSummaryApprovedAt}
      />

      {/* Clarification Questions & Manual Fallback */}
      <FreelancerClarificationManager projectId={project.id} />

      {/* Analysis History */}
      <Card>
        <CardHeader>
          <CardTitle>Analysis History ({project.analyses.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {project.analyses.length === 0 ? (
            <p className="text-sm text-stone-500">No analyses run yet.</p>
          ) : (
            <ul className="space-y-2 text-xs text-stone-700">
              {project.analyses.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">v{a.version}</span>
                    <span className="rounded bg-stone-100 px-2 py-0.5 font-medium">
                      {a.status}
                    </span>
                    {a.isDemo && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800 font-medium">
                        DEMO
                      </span>
                    )}
                    {a.failureCategory && (
                      <span className="text-red-700">
                        ({a.failureCategory})
                      </span>
                    )}
                  </div>
                  <span className="text-stone-500">
                    {a.provider || "unknown"} / {a.model || "default"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
