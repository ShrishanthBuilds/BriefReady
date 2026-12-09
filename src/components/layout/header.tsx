"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  role: "FREELANCER" | "CLIENT" | "ADMIN";
}

export function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active) {
          setUser(data?.user ?? null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setChecked(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleLogout = async () => {
    const cookieMatch = document.cookie
      .split("; ")
      .find((row) => row.startsWith("briefready_csrf_cookie="));
    const cookieCsrf = cookieMatch ? decodeURIComponent(cookieMatch.split("=")[1] || "") : "";
    const csrfToken = window.localStorage.getItem("briefready_csrf") || cookieCsrf;
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: {
        "x-csrf-token": csrfToken,
      },
    }).catch(() => {});
    window.localStorage.removeItem("briefready_csrf");
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-stone-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60">
      <nav
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4 lg:px-8"
        aria-label="Main navigation"
      >
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="flex items-center gap-2"
            aria-label="BriefReady home"
          >
            <svg
              className="h-8 w-8 text-stone-900"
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
            <span className="text-xl font-semibold tracking-tight">
              BriefReady
            </span>
          </Link>

          <div className="hidden md:flex md:gap-6">
            <Link
              href="/#features"
              className="text-sm font-medium text-stone-600 hover:text-stone-900 transition-colors"
            >
              Features
            </Link>
            <Link
              href="/#how-it-works"
              className="text-sm font-medium text-stone-600 hover:text-stone-900 transition-colors"
            >
              How it works
            </Link>
            <Link
              href="/#faq"
              className="text-sm font-medium text-stone-600 hover:text-stone-900 transition-colors"
            >
              FAQ
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {checked && user ? (
            <>
              <Link href="/dashboard">
                <Button variant="ghost" size="sm">
                  Dashboard
                </Button>
              </Link>
              {user.role === "ADMIN" && (
                <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-xs font-semibold text-white">
                  ADMIN
                </span>
              )}
              <Link href="/notifications">
                <Button variant="ghost" size="sm">
                  Notifications
                </Button>
              </Link>
              <Link href="/projects/new">
                <Button size="sm">New Brief</Button>
              </Link>
              <Button variant="outline" size="sm" onClick={handleLogout}>
                Log out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Log in
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm">Get Started</Button>
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
