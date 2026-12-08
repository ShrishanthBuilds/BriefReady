import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function HomePage() {
  return (
    <>
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-stone-50 to-white py-20 sm:py-32 lg:py-40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-stone-900 sm:text-5xl lg:text-6xl">
              Turn unclear client requests into clear project briefs.
            </h1>
            <p className="mt-6 text-lg text-stone-600 sm:text-xl">
              BriefReady uses AI to analyze vague project requests, ask the right clarifying
              questions, and produce structured briefs you can confidently build from.
            </p>
            <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
              <Link href="/projects/new">
                <Button size="xl" className="w-full sm:w-auto">
                  Create Your Brief
                </Button>
              </Link>
              <Link href="#how-it-works">
                <Button variant="outline" size="xl" className="w-full sm:w-auto">
                  See How It Works
                </Button>
              </Link>
            </div>
          </div>
        </div>

        {/* Decorative visual element */}
        <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full bg-stone-200/30 blur-3xl" />
          <div className="absolute bottom-1/4 right-1/4 w-96 h-96 rounded-full bg-stone-200/30 blur-3xl" />
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
              How it works
            </h2>
            <p className="mt-4 text-lg text-stone-600">
              From vague request to actionable brief in three steps.
            </p>
          </div>

          <div className="mt-16 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {/* Step 1 */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-stone-100 text-stone-900 text-2xl font-bold">
                  1
                </div>
                <h3 className="mt-6 text-lg font-semibold text-stone-900">Paste the request</h3>
                <p className="mt-2 text-stone-600">
                  Drop in the client&apos;s email, Slack message, or meeting notes. No formatting
                  needed—just the raw request.
                </p>
              </CardContent>
            </Card>

            {/* Step 2 */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-stone-100 text-stone-900 text-2xl font-bold">
                  2
                </div>
                <h3 className="mt-6 text-lg font-semibold text-stone-900">Answer clarifying questions</h3>
                <p className="mt-2 text-stone-600">
                  BriefReady generates targeted questions. Send a secure link to your client or
                  answer them yourself.
                </p>
              </CardContent>
            </Card>

            {/* Step 3 */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-stone-100 text-stone-900 text-2xl font-bold">
                  3
                </div>
                <h3 className="mt-6 text-lg font-semibold text-stone-900">Get a structured brief</h3>
                <p className="mt-2 text-stone-600">
                  Receive a complete brief with requirements, deliverables, budget, timeline, and
                  technical comfort rating—ready to build.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="bg-white py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
              Built for freelancers and agencies
            </h2>
            <p className="mt-4 text-lg text-stone-600">
              Every feature is designed to reduce back-and-forth and prevent scope creep.
            </p>
          </div>

          <div className="mt-16 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">AI-powered analysis</h3>
                <p className="mt-2 text-stone-600">
                  Extracts requirements, identifies vague terms, detects contradictions, and
                  suggests clarifying questions automatically.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">Secure client links</h3>
                <p className="mt-2 text-stone-600">
                  Share a one-time link—no account needed. Tokens are hashed, sessions expire in
                  24 hours, and submissions are deduplicated.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">Technical comfort rating</h3>
                <p className="mt-2 text-stone-600">
                  0–10 scale with &quot;prefer not to say&quot; option. Questions adapt: non-technical
                  clients get simpler language.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">Versioned briefs</h3>
                <p className="mt-2 text-stone-600">
                  Every edit creates a new version. Compare changes, roll back, and maintain a
                  complete audit trail.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">Deliverables checklist</h3>
                <p className="mt-2 text-stone-600">
                  Track completion without affecting &quot;Brief Ready&quot; status. Scope edits trigger
                  review; check-offs don&apos;t.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <h3 className="text-lg font-semibold text-stone-900">PDF export</h3>
                <p className="mt-2 text-stone-600">
                  Unicode-ready multi-page PDFs with embedded fonts. No headless browser
                  required—works in any environment.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Before/After Example */}
      <section className="py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
              Before & After
            </h2>
            <p className="mt-4 text-lg text-stone-600">
              See how BriefReady transforms a vague request into a structured brief.
            </p>
          </div>

          <div className="mt-16 grid gap-8 lg:grid-cols-2">
            {/* Before */}
            <Card className="border-stone-200 bg-stone-50">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-stone-900">Before: Client Email</h3>
                  <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-700">
                    Vague
                  </span>
                </div>
                <div className="mt-4 rounded-md bg-white p-4 font-mono text-sm text-stone-700 whitespace-pre-wrap border border-stone-200">
{`Hey! We need a website for our new coffee shop. Should look modern and clean, maybe with
some animations. We'll need online ordering eventually but not right now. Budget is
flexible—we want quality. Can you make it pop? Also need it mobile friendly.`}
                </div>
              </CardContent>
            </Card>

            {/* After */}
            <Card className="border-emerald-200 bg-emerald-50">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-stone-900">After: Structured Brief</h3>
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-700">
                    Clear
                  </span>
                </div>
                <div className="mt-4 space-y-3 text-sm">
                  <div className="rounded-md bg-white p-3 border border-stone-200">
                    <p className="font-medium text-stone-900">Project Title</p>
                    <p className="text-stone-700">Coffee Shop Website — Modern & Clean</p>
                  </div>
                  <div className="rounded-md bg-white p-3 border border-stone-200">
                    <p className="font-medium text-stone-900">Core Requirements</p>
                    <ul className="mt-1 list-disc list-inside text-stone-700 space-y-1">
                      <li>Responsive marketing website</li>
                      <li>Modern, clean aesthetic with subtle animations</li>
                      <li>Mobile-first design</li>
                    </ul>
                  </div>
                  <div className="rounded-md bg-white p-3 border border-stone-200">
                    <p className="font-medium text-stone-900">Future Phase (Deferred)</p>
                    <ul className="mt-1 list-disc list-inside text-stone-700 space-y-1">
                      <li>Online ordering system</li>
                    </ul>
                  </div>
                  <div className="rounded-md bg-white p-3 border border-stone-200">
                    <p className="font-medium text-stone-900">Budget</p>
                    <p className="text-stone-700">Not specified — quality-focused</p>
                  </div>
                  <div className="rounded-md bg-white p-3 border border-stone-200">
                    <p className="font-medium text-stone-900">Technical Comfort</p>
                    <p className="text-stone-700">To be determined via client link</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="bg-white py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
              Why freelancers choose BriefReady
            </h2>
          </div>

          <div className="mt-16 grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {[
              {
                title: "Less back-and-forth",
                description:
                  "AI generates the right questions upfront. Clients answer once; you get structured data.",
              },
              {
                title: "Prevent scope creep",
                description:
                  "Explicit deliverables, defer/exclude decisions, and versioned briefs keep everyone aligned.",
              },
              {
                title: "Professional deliverables",
                description:
                  "Export polished PDF briefs with your branding. Impress clients before writing a line of code.",
              },
              {
                title: "Secure by default",
                description:
                  "Token hashing, httpOnly cookies, CSRF protection, rate limiting, and audit logging built in.",
              },
              {
                title: "Works offline too",
                description:
                  "Answer questions yourself when clients are unavailable. Manual entry mode with full provenance tracking.",
              },
              {
                title: "No vendor lock-in",
                description:
                  "OpenAI-compatible API—bring your own key or run in demo mode. Self-host on any Node.js platform.",
              },
            ].map((benefit, index) => (
              <Card key={index}>
                <CardContent className="pt-6">
                  <h3 className="text-lg font-semibold text-stone-900">{benefit.title}</h3>
                  <p className="mt-2 text-stone-600">{benefit.description}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl">
              Frequently asked questions
            </h2>
          </div>

          <div className="mt-16 max-w-3xl">
            {[
              {
                q: "Do I need an OpenAI API key to use BriefReady?",
                a:
                  "No. BriefReady runs in DEMO MODE by default with simulated AI responses. Add your own OpenAI-compatible API key (OpenAI, Azure, Ollama, etc.) via environment variables to enable real AI analysis.",
              },
              {
                q: "Is my client data secure?",
                a:
                  "Yes. All tokens are SHA-256 hashed before storage. Client links expire after 24 hours (configurable), support max 5 concurrent sessions, and use httpOnly cookies with CSRF protection. Raw tokens never touch logs or databases.",
              },
              {
                q: "Can clients answer questions without creating an account?",
                a:
                  "Absolutely. You generate a secure link, send it to your client, and they answer directly in the browser—no signup required. Submissions are deduplicated automatically.",
              },
              {
                q: "What happens if the client gives contradictory answers?",
                a:
                  "BriefReady detects contradictions across answers and generates neutral follow-up questions to resolve them. You can also manually flag and resolve contradictions.",
              },
              {
                q: "Can I edit the brief after it's generated?",
                a:
                  "Yes. The brief is fully editable with autosave and optimistic concurrency control. Every edit creates a new version. 'Brief Ready' confirmation locks the version but can be superseded by further edits.",
              },
              {
                q: "How does the technical comfort rating work?",
                a:
                  "Clients rate their technical comfort 0–10 or choose 'prefer not to say'. Questions adapt: non-technical clients see simpler language; technical clients get detailed questions. You can also set it manually.",
              },
            ].map((faq, index) => (
              <details
                key={index}
                className="group border border-stone-200 rounded-lg py-4 pl-4 pr-6 transition-colors hover:border-stone-300"
              >
                <summary className="flex cursor-pointer items-center justify-between list-none text-lg font-medium text-stone-900">
                  {faq.q}
                  <svg
                    className="ml-4 h-5 w-5 shrink-0 text-stone-400 transition-transform group-open:rotate-180"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </summary>
                <p className="mt-4 text-stone-600">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="bg-stone-900 text-stone-50 py-20 sm:py-28 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Ready to turn vague requests into clear briefs?
          </h2>
          <p className="mt-4 text-lg text-stone-300">
            Start your first project in minutes. No credit card required.
          </p>
          <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
            <Link href="/register">
              <Button size="xl" variant="secondary" className="w-full sm:w-auto">
                Create Your Brief
              </Button>
            </Link>
            <Link href="#how-it-works">
              <Button size="xl" variant="outline" className="w-full sm:w-auto border-stone-300 hover:bg-stone-800">
                Learn More
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}