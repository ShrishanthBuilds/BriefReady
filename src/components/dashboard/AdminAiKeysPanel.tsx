"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AI_PROVIDER_PRESETS,
  type ProviderPresetId,
} from "@/lib/ai/providers-config";

interface StoredKeyRow {
  id: string;
  provider: string;
  baseUrl: string;
  model: string;
  keyHint: string;
  isActive: boolean;
  lastTestOk: boolean | null;
  lastTestStatus: string | null;
  lastTestedAt: string | null;
}

export function AdminAiKeysPanel() {
  const [keys, setKeys] = useState<StoredKeyRow[]>([]);
  const [provider, setProvider] = useState<ProviderPresetId>("groq");
  const [baseUrl, setBaseUrl] = useState(AI_PROVIDER_PRESETS.groq.baseUrl);
  const [model, setModel] = useState(AI_PROVIDER_PRESETS.groq.defaultModel);
  const [rawKeys, setRawKeys] = useState("");
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    const res = await fetch("/api/admin/ai-keys");
    if (res.ok) {
      const data = await res.json();
      setKeys(data.keys ?? []);
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const handleProviderChange = (next: ProviderPresetId) => {
    setProvider(next);
    const preset = AI_PROVIDER_PRESETS[next];
    setBaseUrl(preset.baseUrl);
    setModel(preset.defaultModel);
  };

  const handleAddAndTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!rawKeys.trim()) {
      setError("Paste one or more API keys separated by commas.");
      return;
    }

    setTesting(true);
    try {
      const res = await fetch("/api/admin/ai-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          rawKeys,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to test keys.");
        return;
      }
      const results = (data.results ?? []) as StoredKeyRow[];
      const okCount = results.filter((r) => r.lastTestOk).length;
      setMessage(
        `Tested ${results.length} key(s): ${okCount} working, ${results.length - okCount} failed.`
      );
      setRawKeys("");
      await loadKeys();
    } catch {
      setError("Network error while testing keys.");
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/admin/ai-keys?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadKeys();
  };

  return (
    <Card className="mt-8 border-stone-300">
      <CardHeader>
        <CardTitle>Admin AI Providers &amp; API Key Failover Pool</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleAddAndTest} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="admin-provider" className="text-stone-700">
                Provider
              </Label>
              <select
                id="admin-provider"
                value={provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as ProviderPresetId)
                }
                className="mt-1 flex h-10 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
              >
                {Object.values(AI_PROVIDER_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="admin-model" className="text-stone-700">
                Model
              </Label>
              <Input
                id="admin-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="admin-baseurl" className="text-stone-700">
                Base URL
              </Label>
              <Input
                id="admin-baseurl"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="admin-raw-keys" className="text-stone-700">
              API Keys (paste one or multiple separated by commas: key1, key2, key3)
            </Label>
            <Textarea
              id="admin-raw-keys"
              value={rawKeys}
              onChange={(e) => setRawKeys(e.target.value)}
              placeholder="gsk_..., gsk_..., gsk_..."
              rows={2}
              className="mt-1 font-mono text-xs"
            />
          </div>

          {message && (
            <div
              className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
              role="status"
            >
              {message}
            </div>
          )}
          {error && (
            <div
              className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              role="alert"
            >
              {error}
            </div>
          )}

          <Button type="submit" disabled={testing}>
            {testing ? "Testing All Keys..." : "Add & Test All Keys"}
          </Button>
        </form>

        <div className="border-t border-stone-200 pt-4">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">
            Configured Keys ({keys.length})
          </h3>
          {keys.length === 0 ? (
            <p className="text-xs text-stone-500">
              No database API keys configured yet. App uses .env keys or DEMO MODE.
            </p>
          ) : (
            <div className="space-y-2">
              {keys.map((k) => (
                <div
                  key={k.id}
                  className="flex flex-col gap-2 rounded-md border border-stone-200 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold uppercase text-stone-900">
                        {k.provider}
                      </span>
                      <code className="rounded bg-stone-100 px-1.5 py-0.5 text-stone-700">
                        {k.keyHint}
                      </code>
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${
                          k.lastTestOk
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-red-50 text-red-700 border border-red-200"
                        }`}
                      >
                        {k.lastTestOk ? "Working" : "Failed"}
                      </span>
                    </div>
                    <p className="text-stone-500">
                      {k.model} · {k.lastTestStatus || "Not tested"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDelete(k.id)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
