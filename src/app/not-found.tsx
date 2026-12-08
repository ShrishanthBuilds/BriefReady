import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-3xl font-bold text-stone-900">Page not found</h1>
      <p className="mt-3 text-sm text-stone-600">
        The page or project you requested does not exist or you do not have
        access to it.
      </p>
      <div className="mt-6">
        <Link href="/dashboard">
          <Button>Back to Dashboard</Button>
        </Link>
      </div>
    </div>
  );
}
