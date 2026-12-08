"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface ClientQuestion {
  id: string;
  text: string;
  essential: boolean;
  questionType: "standard" | "budget" | "contradiction";
}

interface PreviousAnswer {
  answerId: string;
  questionId: string;
  questionText: string;
  answerType: "text" | "not_sure" | "you_decide";
  text: string | null;
  budgetCurrency: string | null;
  version: number;
}

interface DraftItem {
  action: "text" | "not_sure" | "you_decide" | "skip";
  text: string;
  budgetCurrency: string;
}

function getClientCsrf(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("briefready_client_csrf="));
  return match ? decodeURIComponent(match.split("=")[1] || "") : "";
}

export default function ClientSessionPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectTitle, setProjectTitle] = useState<string>("Project Brief");
  const [publicSummary, setPublicSummary] = useState<string>("");
  const [linkState, setLinkState] = useState<string>("OPEN");
  const [ratingGatePassed, setRatingGatePassed] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [preferNotToSay, setPreferNotToSay] = useState(false);
  const [questions, setQuestions] = useState<ClientQuestion[]>([]);
  const [previousAnswers, setPreviousAnswers] = useState<PreviousAnswer[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftItem>>({});
  const [submissionId, setSubmissionId] = useState<string>(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : `sub_${Date.now()}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/client/session");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "This link is no longer valid.");
        return;
      }
      setProjectTitle(data.project?.title || "Project Brief");
      setPublicSummary(data.project?.publicSummaryApproved || "");
      setLinkState(data.linkState || "OPEN");
      setRatingGatePassed(Boolean(data.ratingGatePassed));
      setQuestions(data.questions ?? []);
      setPreviousAnswers(data.previousAnswers ?? []);
    } catch {
      setError("Could not load clarification session.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const isLockedOrHeld =
    linkState === "LOCKED_ANALYSIS" || linkState === "HELD_FOR_REVIEW";

  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!preferNotToSay && selectedLevel === null) {
      setError("Please select 0–10 or Prefer not to say.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/client/rating", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-csrf": getClientCsrf(),
        },
        body: JSON.stringify(
          preferNotToSay
            ? { ratingChoice: "prefer_not_to_say" }
            : { ratingChoice: "numeric", clientTechLevel: selectedLevel }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save rating.");
        return;
      }
      await loadSession();
    } catch {
      setError("Could not save rating.");
    } finally {
      setSubmitting(false);
    }
  };

  const setDraft = (qId: string, patch: Partial<DraftItem>) => {
    setDrafts((prev) => ({
      ...prev,
      [qId]: {
        action: prev[qId]?.action ?? "text",
        text: prev[qId]?.text ?? "",
        budgetCurrency: prev[qId]?.budgetCurrency ?? "USD",
        ...patch,
      },
    }));
  };

  const handleSubmitAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    const items = questions
      .map((q) => {
        const d = drafts[q.id];
        if (!d) return null;
        if (d.action === "text" && !d.text.trim()) return null;
        return {
          questionId: q.id,
          action: d.action,
          text: d.action === "text" ? d.text.trim() : null,
          budgetCurrency: q.questionType === "budget" ? d.budgetCurrency : null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (items.length === 0) {
      setError("Please answer or skip at least one question before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/client/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-csrf": getClientCsrf(),
        },
        body: JSON.stringify({ submissionId, items }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not submit answers.");
        return;
      }
      setDrafts({});
      setSubmissionId(crypto.randomUUID());
      setStatusMessage(
        `${data.message} (${data.remainingCount} question${data.remainingCount === 1 ? "" : "s"} remaining in this round.)`
      );
      await loadSession();
    } catch {
      setError("Network error while submitting. You can safely retry.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-stone-500">
        Loading your project clarification form...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-stone-900">
          {projectTitle}
        </h1>
        {publicSummary && (
          <p className="mt-2 text-sm text-stone-700 leading-relaxed bg-white border border-stone-200 rounded-lg p-4">
            {publicSummary}
          </p>
        )}
      </div>

      {isLockedOrHeld && (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
        >
          Your answers are being reviewed, you can&apos;t edit right now.
        </div>
      )}

      {statusMessage && (
        <div
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          role="status"
        >
          {statusMessage}
        </div>
      )}

      {error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          role="alert"
        >
          {error}
        </div>
      )}

      {!isLockedOrHeld && linkState === "OPEN" && !ratingGatePassed && (
        <Card>
          <CardHeader>
            <CardTitle>Quick Question Before We Start</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRatingSubmit} className="space-y-5">
              <p className="text-sm font-medium text-stone-800">
                How comfortable are you with technical things (websites, apps,
                software)? Rate 0 to 10 (0 = not at all, 10 = expert).
              </p>
              <p className="text-xs text-stone-600">
                There is no wrong answer — this helps us ask questions in plain
                language.
              </p>

              <div className="grid grid-cols-6 sm:grid-cols-11 gap-2">
                {Array.from({ length: 11 }, (_, n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setPreferNotToSay(false);
                      setSelectedLevel(n);
                    }}
                    className={`rounded-md border py-2 text-sm font-medium ${
                      !preferNotToSay && selectedLevel === n
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-300 bg-white text-stone-800"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setPreferNotToSay(true);
                  setSelectedLevel(null);
                }}
                className={`rounded-md border px-4 py-2 text-sm font-medium ${
                  preferNotToSay
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-300 bg-white text-stone-700"
                }`}
              >
                Prefer not to say
              </button>

              <div>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Saving..." : "Continue"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {!isLockedOrHeld && linkState === "OPEN" && ratingGatePassed && (
        <Card>
          <CardHeader>
            <CardTitle>Questions for You</CardTitle>
          </CardHeader>
          <CardContent>
            {questions.length === 0 ? (
              <p className="text-sm text-stone-600">
                All current questions have been answered. Your freelancer will
                review your responses.
              </p>
            ) : (
              <form onSubmit={handleSubmitAnswers} className="space-y-5">
                {questions.map((q, i) => {
                  const d = drafts[q.id] ?? {
                    action: "text",
                    text: "",
                    budgetCurrency: "USD",
                  };
                  return (
                    <div
                      key={q.id}
                      className="rounded-lg border border-stone-200 p-4 space-y-3"
                    >
                      <p className="text-sm font-medium text-stone-900">
                        {i + 1}. {q.text}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            { id: "text", label: "Answer" },
                            { id: "not_sure", label: "Not sure" },
                            { id: "you_decide", label: "You decide" },
                            { id: "skip", label: "Skip" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDraft(q.id, { action: opt.id })}
                            className={`rounded-md border px-3 py-1 text-xs font-medium ${
                              d.action === opt.id
                                ? "border-stone-900 bg-stone-900 text-white"
                                : "border-stone-300 bg-white text-stone-700"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {d.action === "text" &&
                        (q.questionType === "budget" ? (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <select
                              aria-label="Currency"
                              value={d.budgetCurrency}
                              onChange={(e) =>
                                setDraft(q.id, { budgetCurrency: e.target.value })
                              }
                              className="h-10 rounded-md border border-stone-300 bg-white px-3 text-sm sm:w-28"
                            >
                              <option value="USD">USD</option>
                              <option value="EUR">EUR</option>
                              <option value="GBP">GBP</option>
                              <option value="INR">INR</option>
                            </select>
                            <Input
                              value={d.text}
                              onChange={(e) =>
                                setDraft(q.id, { text: e.target.value })
                              }
                              placeholder="e.g. 2500 or 2000 - 4000"
                            />
                          </div>
                        ) : (
                          <Textarea
                            value={d.text}
                            onChange={(e) =>
                              setDraft(q.id, { text: e.target.value })
                            }
                            rows={2}
                            placeholder="Type your answer..."
                          />
                        ))}
                    </div>
                  );
                })}
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Submitting..." : "Submit Answers"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {previousAnswers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Your Previous Answers</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {previousAnswers.map((a) => (
              <div
                key={a.answerId}
                className="flex flex-col gap-2 rounded-md border border-stone-200 bg-stone-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-stone-800">{a.questionText}</p>
                  <p className="mt-1 text-stone-700">
                    {a.answerType === "text"
                      ? `${a.text}${a.budgetCurrency ? ` (${a.budgetCurrency})` : ""}`
                      : a.answerType === "not_sure"
                        ? "Not sure"
                        : "You decide"}
                  </p>
                </div>
                {linkState === "OPEN" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await fetch("/api/client/withdraw", {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                          "x-client-csrf": getClientCsrf(),
                        },
                        body: JSON.stringify({ answerId: a.answerId }),
                      });
                      await loadSession();
                    }}
                  >
                    Withdraw my answer
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
