export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold text-stone-900">Privacy Policy</h1>
      <p className="mt-4 text-sm text-stone-600">
        BriefReady stores project requests, clarifying answers, and generated
        briefs solely for the authenticated workspace owner. Client link tokens
        are stored as SHA-256 hashes.
      </p>
    </div>
  );
}
