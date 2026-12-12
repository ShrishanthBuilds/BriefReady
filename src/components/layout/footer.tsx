import Link from "next/link";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-stone-200 bg-stone-50">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-4">
            <Link href="/" className="flex items-center gap-2" aria-label="BriefReady home">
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
              <span className="text-xl font-semibold tracking-tight">BriefReady</span>
            </Link>
            <p className="text-sm text-stone-600">
              Turn unclear client requests into clear project briefs.
            </p>
          </div>

          <nav aria-label="Product links">
            <h3 className="text-sm font-semibold text-stone-900">Product</h3>
            <ul className="mt-4 space-y-3">
              <li>
                <Link href="/#features" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Features
                </Link>
              </li>
              <li>
                <Link href="/#how-it-works" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  How it works
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Dashboard
                </Link>
              </li>
              <li>
                <Link href="/projects/new" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Create a Brief
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Support links">
            <h3 className="text-sm font-semibold text-stone-900">Support</h3>
            <ul className="mt-4 space-y-3">
              <li>
                <Link href="/#faq" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  FAQ
                </Link>
              </li>
              <li>
                <Link href="/login" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Log in
                </Link>
              </li>
              <li>
                <Link href="/register" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Sign up
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Legal links">
            <h3 className="text-sm font-semibold text-stone-900">Legal</h3>
            <ul className="mt-4 space-y-3">
              <li>
                <Link href="/privacy" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="text-sm text-stone-600 hover:text-stone-900 transition-colors">
                  Terms of Service
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <div className="mt-12 border-t border-stone-200 pt-8">
          <p className="text-center text-sm text-stone-500">
            &copy; {currentYear} BriefReady. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}