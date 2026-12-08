"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { config } from "@/lib/config";

const MAX_REQUEST_LENGTH = config.maxRequestLength;

export default function NewProjectPage() {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [request, setRequest] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!request.trim()) {
      setError("Please enter a project request.");
      return;
    }

    if (request.length > MAX_REQUEST_LENGTH) {
      setError(`Request exceeds maximum length of ${MAX_REQUEST_LENGTH.toLocaleString()} characters.`);
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || null,
          category: category.trim() || null,
          request: request.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Failed to create project.");
        return;
      }

      setSuccess("Project created successfully! Redirecting...");
      setTimeout(() => {
        window.location.href = `/projects/${data.project.id}`;
      }, 1500);
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-stone-900">Create New Project</h1>
        <p className="mt-2 text-stone-600">
          Paste your client&apos;s request and we&apos;ll analyze it to generate clarifying questions and a
          structured brief.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Basic Info */}
        <Card>
          <CardHeader>
            <CardTitle>Basic Information</CardTitle>
            <CardDescription className="text-stone-600">
              Optional fields to help you organize your projects.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div>
              <Label htmlFor="title" className="block text-sm font-medium text-stone-700">
                Project Title
              </Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Coffee Shop Website Redesign"
                maxLength={200}
                className="mt-1"
              />
              <p className="mt-1 text-sm text-stone-500">Optional — helps you identify this project later</p>
            </div>

            <div>
              <Label htmlFor="category" className="block text-sm font-medium text-stone-700">
                Category
              </Label>
              <Input
                id="category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g., Web Development, Mobile App, Design"
                maxLength={100}
                className="mt-1"
              />
              <p className="mt-1 text-sm text-stone-500">Optional — for filtering and organization</p>
            </div>
          </CardContent>
        </Card>

        {/* Request */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Client Request</CardTitle>
              <span className={`text-sm font-mono ${request.length > MAX_REQUEST_LENGTH * 0.9 ? "text-amber-600" : "text-stone-500"}`}>
                {request.length.toLocaleString()} / {MAX_REQUEST_LENGTH.toLocaleString()}
              </span>
            </div>
            <CardDescription className="text-stone-600">
              Paste the raw client request — email, Slack message, meeting notes, or any unstructured
              description. No formatting needed.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Textarea
              id="request"
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder={`Hi! We need a website for our new coffee shop. Should look modern and clean, maybe with some animations. We'll need online ordering eventually but not right now. Budget is flexible—we want quality. Can you make it pop? Also need it mobile friendly.`}
              rows={10}
              maxLength={MAX_REQUEST_LENGTH}
              className="mt-1"
              aria-describedby="request-hint"
            />
            <p id="request-hint" className="mt-2 text-sm text-stone-500">
              Maximum {MAX_REQUEST_LENGTH.toLocaleString()} characters. The more detail you provide, the better the analysis.
            </p>
          </CardContent>
        </Card>

        {/* Error/Success Messages */}
        {error && (
          <div className="rounded-md bg-red-50 border border-red-200 p-4 text-red-700" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-md bg-emerald-50 border border-emerald-200 p-4 text-emerald-700" role="status">
            {success}
          </div>
        )}

        {/* Submit */}
        <div className="flex flex-col gap-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => window.history.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || !request.trim()} className="w-full sm:w-auto">
            {isSubmitting ? "Creating..." : "Analyze Request"}
          </Button>
        </div>
      </form>
    </div>
  );
}