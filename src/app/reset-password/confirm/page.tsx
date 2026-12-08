import { Suspense } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ResetPasswordConfirmForm } from "./ResetPasswordConfirmForm";

export default function ResetPasswordConfirmPage() {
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
          <CardTitle className="text-2xl">Set new password</CardTitle>
          <CardDescription className="text-stone-600">
            Your new password must be different from previous passwords.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <Suspense fallback={<div className="text-center py-8 text-stone-500">Loading...</div>}>
            <ResetPasswordConfirmForm />
          </Suspense>

          <p className="text-center text-sm text-stone-600">
            <Link href="/login" className="font-medium text-stone-900 hover:underline">
              Back to login
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}