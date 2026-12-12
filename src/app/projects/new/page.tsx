"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { config } from "@/lib/config";

const MAX_REQUEST_LENGTH = config.maxRequestLength;

interface FreelancerOption {
  id: string;
  name: string | null;
  email: string;
}

export default function NewProjectPage() {
  const router = useRouter();
  const [role, setRole] = useState<"FREELANCER" | "CLIENT" | null>(null);
  const [freelancers, setFreelancers] = useState<FreelancerOption[]>([]);
  const [freelancerId, setFreelancerId] = useState("");
  const [shareMobileConsent, setShareMobileConsent] = useState<boolean>(false);
  const [clientMobileNumber, setClientMobileNumber] = useState("");

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [request, setRequest] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const meRes = await fetch("/api/auth/me");
      if (meRes.status === 401) {
        router.replace("/login");
        return;
      }
      const meData = await meRes.json();
      if (!active) return;
      const userRole = meData?.user?.role === "CLIENT" ? "CLIENT" : "FREELANCER";
      setRole(userRole);

      if (userRole === "CLIENT") {
        const fRes = await fetch("/api/freelancers");
        if (fRes.ok) {
          const fData = await fRes.json();
          if (active) {
            setFreelancers(fData.freelancers ?? []);
            if (fData.freelancers?.length === 1) {
              setFreelancerId(fData.freelancers[0].id);
            }
          }
        }
      }
    }
    init().catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!request.trim()) {
      setError("Please enter a project request.");
      return;
    }
    if (request.length > MAX_REQUEST_LENGTH) {
      setError(
        `Request exceeds maximum length of ${MAX_REQUEST_LENGTH.toLocaleString()} characters.`
      );
      return;
    }
    if (role === "CLIENT" && !freelancerId) {
      setError("Please select a freelancer for your project.");
      return;
    }
    if (role === "CLIENT" && shareMobileConsent && !clientMobileNumber.trim()) {
      setError("Please enter your mobile number or choose No.");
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
          ...(role === "CLIENT"
            ? {
                freelancerId,
                shareMobileConsent,
                clientMobileNumber: shareMobileConsent
                  ? clientMobileNumber.trim()
                  : null,
              }
            : { autoAnalyze: true }),
        }),
      });

      if (response.status === 401) {
        router.push("/login");
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Failed to create project.");
        return;
      }

      router.push(`/projects/${data.project.id}`);
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-stone-900">
          {role === "CLIENT"
            ? "Send a Project Request"
            : "Create New Project"}
        </h1>
        <p className="mt-2 text-stone-600">
          {role === "CLIENT"
            ? "Select your freelancer, share your project idea, and answer a few tailored questions so they receive a clear brief."
            : "Paste your client's request to analyze requirements, vague wording, and clarifying questions."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div
            className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            role="alert"
          >
            {error}
          </div>
        )}

        {role === "CLIENT" && (
          <Card>
            <CardHeader>
              <CardTitle>Select Freelancer &amp; Contact Preference</CardTitle>
              <CardDescription className="text-stone-600">
                Choose who will receive your request and whether they may call
                you if clarification is needed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <Label htmlFor="freelancerId" className="text-stone-700">
                  Freelancer
                </Label>
                <select
                  id="freelancerId"
                  value={freelancerId}
                  onChange={(e) => setFreelancerId(e.target.value)}
                  required
                  className="mt-1 flex h-10 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-950"
                >
                  <option value="">Select a freelancer...</option>
                  {freelancers.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name ? `${f.name} (${f.email})` : f.email}
                    </option>
                  ))}
                </select>
                {freelancers.length === 0 && (
                  <p className="mt-1 text-xs text-amber-700">
                    No freelancers registered yet. A freelancer must register
                    first.
                  </p>
                )}
              </div>

              <div className="rounded-md border border-stone-200 bg-stone-50 p-4 space-y-3">
                <p className="text-sm font-medium text-stone-900">
                  Would you like to share your mobile number with this
                  freelancer in case a quick call is needed?
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setShareMobileConsent(true)}
                    className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                      shareMobileConsent
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-300 bg-white text-stone-700"
                    }`}
                  >
                    Yes, share my number
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShareMobileConsent(false);
                      setClientMobileNumber("");
                    }}
                    className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                      !shareMobileConsent
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-300 bg-white text-stone-700"
                    }`}
                  >
                    No, keep it private
                  </button>
                </div>

                {shareMobileConsent && (
                  <div>
                    <Label htmlFor="clientMobileNumber" className="text-stone-700">
                      Mobile Number
                    </Label>
                    <Input
                      id="clientMobileNumber"
                      type="tel"
                      value={clientMobileNumber}
                      onChange={(e) => setClientMobileNumber(e.target.value)}
                      placeholder="+1 555 010 9988"
                      maxLength={30}
                      className="mt-1"
                    />
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Project Details</CardTitle>
            <CardDescription className="text-stone-600">
              Title and category are optional. Describe what you need in plain
              language.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="title" className="text-stone-700">
                  Project Title (optional)
                </Label>
                <Input
                  id="title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Coffee Shop Website"
                  maxLength={200}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="category" className="text-stone-700">
                  Category (optional)
                </Label>
                <Input
                  id="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g., Web App, E-commerce"
                  maxLength={100}
                  className="mt-1"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <Label htmlFor="request" className="text-stone-700">
                  Project Request
                </Label>
                <span className="text-xs text-stone-500">
                  {request.length.toLocaleString()} /{" "}
                  {MAX_REQUEST_LENGTH.toLocaleString()}
                </span>
              </div>
              <Textarea
                id="request"
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                placeholder="Describe what you want built, any deadlines, budget, or goals..."
                rows={7}
                maxLength={MAX_REQUEST_LENGTH}
                required
                className="mt-1"
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/dashboard")}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting
              ? role === "CLIENT"
                ? "Submitting & Analyzing..."
                : "Creating..."
              : role === "CLIENT"
                ? "Submit & Analyze Request"
                : "Create Project"}
          </Button>
        </div>
      </form>
    </div>
  );
}
