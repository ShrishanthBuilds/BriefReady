"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface ClientQuestion {
  id: string;
  text: string;
  technicalLevel: "none" | "basic" | "technical";
  essential: boolean;
  isSkipped: boolean;
  questionType: "standard" | "budget" | "contradiction";
}

interface DraftResponse {
  action: "text" | "not_sure" | "you_decide" | "skip";
  text: string;
  budgetCurrency: string;
}

export function ClientClarificationPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [ratingGatePassed, setRatingGatePassed] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [preferNotToSay, setPreferNotToSay] = useState(false);
  const [questions, setQuestions] = useState<ClientQuestion[]>([]);
  const [overflowCount, setOverflowCount] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, DraftResponse>>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/questions`);
      if (!res.ok) throw new Error("Failed to load questions.");
      const data = await res.json();
      setRatingGatePassed(Boolean(data.ratingGatePassed));
      setQuestions(data.questions ?? []);
      setOverflowCount(data.overflowCount ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!preferNotToSay && selectedLevel === null) {
      setError("Please select a number from 0 to 10 or choose Prefer not to say.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/rating`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      await loadQuestions();
    } catch {
      setError("Could not save rating.");
    } finally {
      setSubmitting(false);
    }
  };

  const setDraft = (qId: string, patch: Partial<DraftResponse>) => {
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

  const handleAnswersSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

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
      setError("Please answer, mark Not sure / You decide, or Skip at least one question.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/answers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not submit answers.");
        return;
      }
      setDrafts({});
      setMessage(
        "Thank you! Your answers have been sent to your freelancer for review."
      );
      await loadQuestions();
      router.refresh();
    } catch {
      setError("Failed to submit answers.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-stone-500">
          Loading clarifying questions...
        </CardContent>
      </Card>
    );
  }

  if (!ratingGatePassed) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Quick Question Before We Start</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRatingSubmit} className="space-y-5">
            <p className="text-sm text-stone-800 font-medium">
              How comfortable are you with technical things (websites, apps,
              software)? Rate 0 to 10 (0 = not at all, 10 = expert).
            </p>
            <p className="text-xs text-stone-600">
              There is no wrong answer — this only helps us word questions in
              the clearest way for you.
            </p>

            {error && (
              <div
                className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                role="alert"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-6 sm:grid-cols-11 gap-2">
              {Array.from({ length: 11 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setPreferNotToSay(false);
                    setSelectedLevel(n);
                  }}
                  className={`rounded-md border py-2 text-sm font-medium transition-colors ${
                    !preferNotToSay && selectedLevel === n
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-300 bg-white text-stone-800 hover:bg-stone-50"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            <div>
              <button
                type="button"
                onClick={() => {
                  setPreferNotToSay(true);
                  setSelectedLevel(null);
                }}
                className={`rounded-md border px-4 py-2 text-sm font-medium ${
                  preferNotToSay
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                Prefer not to say
              </button>
            </div>

            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Continue to Questions"}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Clarifying Questions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {message && (
          <div
            className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
            role="status"
          >
            {message}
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

        {questions.length === 0 ? (
          <p className="text-sm text-stone-600">
            All available questions for this round have been answered. Your
            freelancer will review your responses and follow up if anything else
            is needed.
          </p>
        ) : (
          <form onSubmit={handleAnswersSubmit} className="space-y-6">
            <p className="text-xs text-stone-500">
              Showing {questions.length} question{questions.length === 1 ? "" : "s"}
              {overflowCount > 0 ? ` (${overflowCount} more queued for next round)` : ""}
              . Partial answers are welcome.
            </p>

            {questions.map((q, idx) => {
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-stone-900">
                      {idx + 1}. {q.text}
                    </span>
                    {q.essential && (
                      <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs text-amber-800">
                        Essential
                      </span>
                    )}
                  </div>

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
                            : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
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
                          <option value="CAD">CAD</option>
                          <option value="AUD">AUD</option>
                        </select>
                        <Input
                          value={d.text}
                          onChange={(e) =>
                            setDraft(q.id, { text: e.target.value })
                          }
                          placeholder="e.g. 2000 or 1500 - 3000"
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
  );
}
