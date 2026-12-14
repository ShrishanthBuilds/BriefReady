"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BRIEF_SECTION_LABELS, type BriefSections } from "@/lib/brief-types";

interface SharedBriefData {
  project: {
    id: string;
    title: string | null;
    category: string | null;
    deliverables: Array<{
      id: string;
      name: string;
      description: string;
      status: string;
      isCompleted: boolean;
    }>;
  };
  briefVersion: {
    versionNumber: number;
    snapshotJson: BriefSections;
    createdAt: string;
  };
  confirmedAt: string;
  clientSignedOffAt: string | null;
  clientSignOffName: string | null;
  clientSignOffNote: string | null;
}

export default function SharedConfirmedBriefPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [data, setData] = useState<SharedBriefData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadBrief = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/brief-share/${encodeURIComponent(token)}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Unable to load confirmed brief.");
        return;
      }
      setData(json);
    } catch {
      setError("Unable to load confirmed brief.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadBrief();
  }, [loadBrief]);

  const handleSignOff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/brief-share/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), note: note.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not record sign-off.");
        return;
      }
      await loadBrief();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-sm text-stone-600">
        Loading confirmed brief...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Confirmed Brief Unavailable</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-stone-600">{error}</CardContent>
        </Card>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 space-y-6 sm:px-6 lg:px-8">
      <div className="space-y-1">
        <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-3 py-0.5 text-xs font-medium text-emerald-700">
          Confirmed Brief · v{data.briefVersion.versionNumber}
        </span>
        <h1 className="text-2xl font-bold text-stone-900">
          {data.project.title || "Confirmed Project Brief"}
        </h1>
        <p className="text-xs text-stone-500">
          Confirmed on {new Date(data.confirmedAt).toLocaleString()}
          {data.project.category ? ` · ${data.project.category}` : ""}
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Client Sign-Off Card */}
      <Card>
        <CardHeader>
          <CardTitle>Client Sign-Off</CardTitle>
        </CardHeader>
        <CardContent>
          {data.clientSignedOffAt ? (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 space-y-1">
              <p className="font-semibold">
                Signed off by {data.clientSignOffName} on{" "}
                {new Date(data.clientSignedOffAt).toLocaleString()}
              </p>
              {data.clientSignOffNote && (
                <p className="text-emerald-800">Note: {data.clientSignOffNote}</p>
              )}
            </div>
          ) : (
            <form onSubmit={handleSignOff} className="space-y-3">
              <p className="text-sm text-stone-600">
                Review the confirmed scope and deliverables below, then enter your
                name to record your final sign-off.
              </p>
              <div className="space-y-1">
                <Label htmlFor="signoff-name">Your Full Name</Label>
                <Input
                  id="signoff-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="signoff-note">Optional Note</Label>
                <Textarea
                  id="signoff-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Looks great — ready to begin."
                />
              </div>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? "Recording Sign-Off..." : "Sign Off Confirmed Brief"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Brief Sections */}
      <Card>
        <CardHeader>
          <CardTitle>Confirmed Scope &amp; Requirements</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {BRIEF_SECTION_LABELS.map(({ key, label }) => {
            const val = data.briefVersion.snapshotJson[key];
            if (!val) return null;
            return (
              <div key={key} className="space-y-1 border-b border-stone-100 pb-4 last:border-b-0">
                <h2 className="text-sm font-semibold text-stone-900">{label}</h2>
                <p className="whitespace-pre-wrap text-sm text-stone-700">{val}</p>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Deliverables */}
      {data.project.deliverables.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Deliverables ({data.project.deliverables.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.project.deliverables.map((d) => (
              <div key={d.id} className="rounded-md border border-stone-200 p-3 text-sm">
                <p className="font-medium text-stone-900">{d.name}</p>
                <p className="text-stone-600">{d.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
