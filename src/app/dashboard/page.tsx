"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { AdminAiKeysPanel } from "@/components/dashboard/AdminAiKeysPanel";

type ProjectStatus =
  | "DRAFT"
  | "AWAITING_CLIENT_CLARIFICATION"
  | "ANSWERS_RECEIVED"
  | "BRIEF_READY";

interface DashboardProject {
  id: string;
  title: string | null;
  category: string | null;
  status: ProjectStatus;
  updatedAt: string;
  createdAt: string;
  requirementCount: number;
  questionCount: number;
  answerCount: number;
  unreadNotificationCount: number;
  holdReminder: boolean;
}

interface DashboardCounts {
  total: number;
  draft: number;
  awaitingClient: number;
  answersReceived: number;
  ready: number;
}

const statusLabels: Record<ProjectStatus, string> = {
  DRAFT: "Draft",
  AWAITING_CLIENT_CLARIFICATION: "Awaiting Client",
  ANSWERS_RECEIVED: "Answers Received",
  BRIEF_READY: "Brief Ready",
};

const statusColors: Record<ProjectStatus, string> = {
  DRAFT: "bg-stone-100 text-stone-700",
  AWAITING_CLIENT_CLARIFICATION: "bg-amber-100 text-amber-800",
  ANSWERS_RECEIVED: "bg-blue-100 text-blue-800",
  BRIEF_READY: "bg-emerald-100 text-emerald-800",
};

export default function DashboardPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<DashboardProject[]>([]);
  const [viewerRole, setViewerRole] = useState<string>("FREELANCER");
  const [counts, setCounts] = useState<DashboardCounts>({
    total: 0,
    draft: 0,
    awaitingClient: 0,
    answersReceived: 0,
    ready: 0,
  });
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "all">("all");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/projects");
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          throw new Error("Failed to load projects.");
        }
        const data = await res.json();
        if (!active) return;
        setProjects(data.projects ?? []);
        setViewerRole(data.role ?? "FREELANCER");
        setCounts(
          data.counts ?? {
            total: 0,
            draft: 0,
            awaitingClient: 0,
            answersReceived: 0,
            ready: 0,
          }
        );
        setUnreadNotifications(data.unreadNotifications ?? 0);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load dashboard.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [router]);

  const filteredProjects = projects.filter((project) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (project.title ?? "Untitled project").toLowerCase().includes(q) ||
      (project.category ?? "").toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === "all" || project.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const heldProjects = projects.filter((p) => p.holdReminder);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-stone-900">
            Dashboard
          </h1>
          <p className="mt-1 text-stone-600">
            Manage your project briefs and client clarifications
          </p>
        </div>
        <div className="flex items-center gap-3">
          {unreadNotifications > 0 && (
            <span className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-medium text-blue-800">
              {unreadNotifications} unread notification
              {unreadNotifications === 1 ? "" : "s"}
            </span>
          )}
          <Link href="/projects/new">
            <Button>Create New Brief</Button>
          </Link>
        </div>
      </div>

      {/* Hold Reminders */}
      {heldProjects.length > 0 && (
        <div
          className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
        >
          <p className="font-semibold">
            {heldProjects.length} project
            {heldProjects.length === 1 ? " has" : "s have"} a client link held for
            review beyond the reminder threshold:
          </p>
          <ul className="mt-2 list-disc list-inside space-y-1">
            {heldProjects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="underline font-medium">
                  {p.title || "Untitled project"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Real Counts Only */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-stone-600">Total</p>
            <p className="mt-1 text-3xl font-bold text-stone-900">
              {counts.total}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-stone-600">Draft</p>
            <p className="mt-1 text-3xl font-bold text-stone-900">
              {counts.draft}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-stone-600">Awaiting Client</p>
            <p className="mt-1 text-3xl font-bold text-stone-900">
              {counts.awaitingClient}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-stone-600">
              Answers Received
            </p>
            <p className="mt-1 text-3xl font-bold text-stone-900">
              {counts.answersReceived}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-stone-600">Brief Ready</p>
            <p className="mt-1 text-3xl font-bold text-stone-900">
              {counts.ready}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="mt-8">
        <CardHeader>
          <CardTitle>Projects</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="project-search" className="text-stone-700">
                Search
              </Label>
              <Input
                id="project-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title or category..."
                className="mt-1"
              />
            </div>
            <div className="sm:w-56">
              <Label htmlFor="status-filter" className="text-stone-700">
                Status
              </Label>
              <select
                id="status-filter"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as ProjectStatus | "all")
                }
                className="mt-1 flex h-10 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-950"
              >
                <option value="all">All statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="AWAITING_CLIENT_CLARIFICATION">
                  Awaiting Client
                </option>
                <option value="ANSWERS_RECEIVED">Answers Received</option>
                <option value="BRIEF_READY">Brief Ready</option>
              </select>
            </div>
          </div>

          {error && (
            <div
              className="mt-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700"
              role="alert"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-stone-500">
              Loading projects...
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-base font-medium text-stone-900">
                {projects.length === 0
                  ? "No projects yet"
                  : "No matching projects"}
              </p>
              <p className="mt-1 text-sm text-stone-600">
                {projects.length === 0
                  ? "Paste a client request to create your first structured brief."
                  : "Try clearing your search or status filter."}
              </p>
              {projects.length === 0 && (
                <div className="mt-4">
                  <Link href="/projects/new">
                    <Button>Create New Brief</Button>
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-6 divide-y divide-stone-200 border-t border-stone-200">
              {filteredProjects.map((project) => (
                <Link
                  key={project.id}
                  href={`/projects/${project.id}`}
                  className="flex flex-col gap-2 py-4 hover:bg-stone-50 px-2 rounded-md transition-colors sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-stone-900">
                        {project.title || "Untitled project"}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusColors[project.status]}`}
                      >
                        {statusLabels[project.status]}
                      </span>
                      {project.holdReminder && (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                          Hold reminder
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {project.category || "Uncategorized"} · Updated{" "}
                      {new Date(project.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="text-xs text-stone-600 flex gap-4">
                    <span>{project.requirementCount} requirements</span>
                    <span>{project.answerCount} answers</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {viewerRole === "ADMIN" && <AdminAiKeysPanel />}
    </div>
  );
}
