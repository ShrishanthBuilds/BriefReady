"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface QuestionWithAnswer {
  id: string;
  text: string;
  technicalLevel: "none" | "basic" | "technical";
  essential: boolean;
  isCustomFreelancer: boolean;
  isSkipped: boolean;
  questionType: "standard" | "budget" | "contradiction";
  isAnswered: boolean;
  currentAnswer: {
    id: string;
    version: number;
    answerType: "text" | "not_sure" | "you_decide";
    answerSource: "client_link" | "entered_by_freelancer";
    text: string | null;
    budgetCurrency: string | null;
  } | null;
}

interface RatingInfo {
  ratingChoice: "numeric" | "prefer_not_to_say" | null;
  clientTechLevel: number | null;
  ratingSource: "client_link" | "entered_by_freelancer_for_client" | null;
}

export function FreelancerClarificationManager({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const [rating, setRating] = useState<RatingInfo | null>(null);
  const [allQuestions, setAllQuestions] = useState<QuestionWithAnswer[]>([]);
  const [roundQuestionIds, setRoundQuestionIds] = useState<Set<string>>(new Set());
  const [overflowCount, setOverflowCount] = useState(0);

  const [manualRatingChoice, setManualRatingChoice] = useState<
    "numeric" | "prefer_not_to_say"
  >("numeric");
  const [manualTechLevel, setManualTechLevel] = useState("5");

  const [newQText, setNewQText] = useState("");
  const [newQLevel, setNewQLevel] = useState<"none" | "basic" | "technical">("none");
  const [newQEssential, setNewQEssential] = useState(false);

  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/questions`);
    if (!res.ok) return;
    const data = await res.json();
    setRating(data.rating ?? null);
    setAllQuestions(data.allQuestions ?? []);
    setRoundQuestionIds(
      new Set((data.roundQuestions ?? []).map((q: { id: string }) => q.id))
    );
    setOverflowCount(data.overflowCount ?? 0);
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSetManualRating = async () => {
    setError(null);
    const payload =
      manualRatingChoice === "prefer_not_to_say"
        ? { ratingChoice: "prefer_not_to_say" }
        : {
            ratingChoice: "numeric",
            clientTechLevel: Number(manualTechLevel),
          };
    const res = await fetch(`/api/projects/${projectId}/rating`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Invalid rating.");
      return;
    }
    await load();
    router.refresh();
  };

  const handleAddCustomQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newQText.trim()) return;
    const res = await fetch(`/api/projects/${projectId}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: newQText.trim(),
        technicalLevel: newQLevel,
        essential: newQEssential,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Failed to add question.");
      return;
    }
    setNewQText("");
    setNewQEssential(false);
    await load();
    router.refresh();
  };

  const handleManualAnswer = async (
    questionId: string,
    action: "text" | "not_sure" | "you_decide"
  ) => {
    setError(null);
    const text = answerDrafts[questionId] ?? "";
    const res = await fetch(`/api/projects/${projectId}/answers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [
          {
            questionId,
            action,
            text: action === "text" ? text : null,
          },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not save answer.");
      return;
    }
    setAnswerDrafts((prev) => ({ ...prev, [questionId]: "" }));
    await load();
    router.refresh();
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`Copied ${label}`);
      setTimeout(() => setCopiedMsg(null), 1800);
    } catch {
      // Clipboard may be unavailable in some headless contexts
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>
            Clarification Questions &amp; Manual Fallback ({allQuestions.length})
          </CardTitle>
          <p className="mt-1 text-xs text-stone-600">
            Rating:{" "}
            {rating?.ratingChoice === "numeric"
              ? `${rating.clientTechLevel}/10`
              : rating?.ratingChoice === "prefer_not_to_say"
                ? "Prefer not to say"
                : "Not set yet"}
            {rating?.ratingSource && (
              <span className="ml-2 rounded bg-stone-100 px-2 py-0.5 text-stone-700">
                Source:{" "}
                {rating.ratingSource === "client_link"
                  ? "Client"
                  : "Entered by freelancer for client"}
              </span>
            )}
            {overflowCount > 0 && (
              <span className="ml-2 text-amber-700">
                ({overflowCount} queued beyond round cap)
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {copiedMsg && (
            <span className="text-xs text-emerald-700">{copiedMsg}</span>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              copyText(
                allQuestions.map((q, i) => `${i + 1}. ${q.text}`).join("\n"),
                "all questions"
              )
            }
            disabled={allQuestions.length === 0}
          >
            Copy All
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {error && (
          <div
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            role="alert"
          >
            {error}
          </div>
        )}

        {/* Manual Fallback Rating Setter */}
        <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
            Manual Fallback: Set Client Technical Comfort
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Manual rating choice"
              value={manualRatingChoice}
              onChange={(e) =>
                setManualRatingChoice(
                  e.target.value as "numeric" | "prefer_not_to_say"
                )
              }
              className="h-9 rounded-md border border-stone-300 bg-white px-3 text-sm"
            >
              <option value="numeric">Numeric (0-10)</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </select>
            {manualRatingChoice === "numeric" && (
              <Input
                type="number"
                min={0}
                max={10}
                step={1}
                value={manualTechLevel}
                onChange={(e) => setManualTechLevel(e.target.value)}
                className="w-24 h-9"
              />
            )}
            <Button size="sm" onClick={handleSetManualRating}>
              Save Rating
            </Button>
          </div>
        </div>

        {/* Add Custom Question */}
        <form
          onSubmit={handleAddCustomQuestion}
          className="rounded-lg border border-stone-200 p-4 space-y-3"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
            Add Custom Question
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={newQText}
              onChange={(e) => setNewQText(e.target.value)}
              placeholder="Ask the client a specific follow-up question..."
              className="flex-1"
            />
            <select
              aria-label="Question technical level"
              value={newQLevel}
              onChange={(e) =>
                setNewQLevel(e.target.value as "none" | "basic" | "technical")
              }
              className="h-10 rounded-md border border-stone-300 bg-white px-3 text-sm"
            >
              <option value="none">Plain (none)</option>
              <option value="basic">Basic (4-10)</option>
              <option value="technical">Technical (8-10)</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-stone-700">
              <input
                type="checkbox"
                checked={newQEssential}
                onChange={(e) => setNewQEssential(e.target.checked)}
              />
              Essential question
            </label>
            <Button type="submit" size="sm">
              Add Question
            </Button>
          </div>
        </form>

        {/* Question List */}
        {allQuestions.length === 0 ? (
          <p className="text-sm text-stone-500">
            No questions generated yet. Run AI Analysis or add a custom question.
          </p>
        ) : (
          <div className="space-y-3">
            {allQuestions.map((q) => {
              const inCurrentRound = roundQuestionIds.has(q.id);
              return (
                <div
                  key={q.id}
                  className="rounded-lg border border-stone-200 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                        {q.technicalLevel}
                      </span>
                      {q.essential && (
                        <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs text-amber-800">
                          Essential
                        </span>
                      )}
                      {q.isCustomFreelancer && (
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-800">
                          Custom
                        </span>
                      )}
                      {q.isSkipped && !q.isAnswered && (
                        <span className="rounded bg-red-50 border border-red-200 px-2 py-0.5 text-xs font-medium text-red-700">
                          {q.essential
                            ? "Skipped (Essential — needs follow-up)"
                            : "Skipped"}
                        </span>
                      )}
                      {inCurrentRound && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                          In active round
                        </span>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyText(q.text, "question")}
                    >
                      Copy
                    </Button>
                  </div>

                  <p className="text-sm font-medium text-stone-900">{q.text}</p>

                  {q.currentAnswer && (
                    <div className="rounded-md bg-stone-50 border border-stone-200 p-3 text-xs space-y-1">
                      <div className="flex flex-wrap gap-2 text-stone-500">
                        <span className="font-semibold text-stone-800">
                          Current Answer (v{q.currentAnswer.version})
                        </span>
                        <span>· Type: {q.currentAnswer.answerType}</span>
                        <span>
                          · Source:{" "}
                          {q.currentAnswer.answerSource === "entered_by_freelancer"
                            ? "Entered by freelancer"
                            : "Client"}
                        </span>
                      </div>
                      {q.currentAnswer.text && (
                        <p className="text-stone-800 text-sm">
                          {q.currentAnswer.text}
                        </p>
                      )}
                    </div>
                  )}

                  {rating?.ratingChoice && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        value={answerDrafts[q.id] ?? ""}
                        onChange={(e) =>
                          setAnswerDrafts((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        placeholder="Enter answer on client's behalf..."
                        className="flex-1 h-9"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleManualAnswer(q.id, "text")}
                        >
                          Save Answer
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleManualAnswer(q.id, "not_sure")}
                        >
                          Not sure
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleManualAnswer(q.id, "you_decide")}
                        >
                          You decide
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
