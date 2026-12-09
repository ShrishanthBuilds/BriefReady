"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email || !password) {
      setError("Please fill in all required fields.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Login failed.");
        return;
      }

      if (data.csrfToken) {
        window.localStorage.setItem("briefready_csrf", data.csrfToken);
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickLogin = async (role: "FREELANCER" | "CLIENT") => {
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/demo-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Quick login failed.");
        return;
      }
      if (data.csrfToken) {
        window.localStorage.setItem("briefready_csrf", data.csrfToken);
      }
      router.push(role === "CLIENT" ? "/projects/new" : "/dashboard");
      router.refresh();
    } catch {
      setError("Quick login failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 lg:px-8">
      <Link href="/" className="flex items-center gap-2 mb-8" aria-label="BriefReady home">
        <svg
          className="h-10 w-10 text-stone-900"
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect width="32" height="32" rx="8" fill="currentColor" />
          <path
            d="M8 12h16M8 16h12M8 20h8"
            stroke="white"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </Link>

      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Welcome back</CardTitle>
          <CardDescription className="text-stone-600">
            Log in to access your projects and briefs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="rounded-md bg-red-50 border border-red-200 p-4 text-red-700 text-sm" role="alert">
                {error}
              </div>
            )}

            <div>
              <Label htmlFor="email" className="block text-sm font-medium text-stone-700">
                Email or Username
              </Label>
              <Input
                id="email"
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com or username"
                autoComplete="username"
                required
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="password" className="block text-sm font-medium text-stone-700">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
                className="mt-1"
              />
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Logging in..." : "Log in"}
            </Button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-stone-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-stone-500">Or</span>
            </div>
          </div>

          <a href="/api/auth/google" className="block">
            <Button type="button" variant="outline" className="w-full">
              Continue with Google
            </Button>
          </a>

          <div className="rounded-md border border-stone-200 bg-stone-50 p-3 space-y-2">
            <p className="text-xs font-medium text-stone-600 text-center">
              Quick Demo Login
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => handleQuickLogin("FREELANCER")}
              >
                Demo Freelancer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => handleQuickLogin("CLIENT")}
              >
                Demo Client
              </Button>
            </div>
            <p className="text-[11px] text-stone-500 text-center">
              demo.freelancer@briefready.local / demo.client@briefready.local (DemoPass123!)
            </p>
          </div>

          <div className="space-y-3 text-center text-sm">
            <Link href="/reset-password" className="text-stone-600 hover:text-stone-900 underline">
              Forgot password?
            </Link>
            <p className="text-stone-600">
              Don&apos;t have an account?{" "}
              <Link href="/register" className="font-medium text-stone-900 hover:underline">
                Create one
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}