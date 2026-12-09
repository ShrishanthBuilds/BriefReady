export type ProviderPresetId =
  | "groq"
  | "openai"
  | "openrouter"
  | "gemini"
  | "cerebras"
  | "together"
  | "custom";

export interface ProviderPreset {
  id: ProviderPresetId;
  label: string;
  baseUrl: string;
  defaultModel: string;
}

export const AI_PROVIDER_PRESETS: Record<ProviderPresetId, ProviderPreset> = {
  groq: {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini (OpenAI-compatible)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
  },
  cerebras: {
    id: "cerebras",
    label: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "llama-3.3-70b",
  },
  together: {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  },
  custom: {
    id: "custom",
    label: "Custom OpenAI-Compatible",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
  },
};

export function parseCommaSeparatedKeys(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;\r\n]+/)) {
    const clean = part.trim();
    if (clean.length >= 6 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export async function testProviderApiKey(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}): Promise<{ ok: boolean; status: number; message: string }> {
  const base = params.baseUrl.replace(/\/$/, "");
  const timeoutMs = params.timeoutMs ?? 8000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const modelsRes = await fetch(`${base}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
      },
      signal: controller.signal,
    });

    if (modelsRes.ok) {
      return {
        ok: true,
        status: modelsRes.status,
        message: "Connected (verified via /models)",
      };
    }

    // Some OpenAI-compatible gateways don't expose GET /models -> try minimal chat completion
    if (modelsRes.status === 404 || modelsRes.status === 405) {
      const chatRes = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify({
          model: params.model,
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }],
        }),
        signal: controller.signal,
      });
      if (chatRes.ok) {
        return {
          ok: true,
          status: chatRes.status,
          message: "Connected (verified via /chat/completions)",
        };
      }
      return {
        ok: false,
        status: chatRes.status,
        message: `HTTP ${chatRes.status} from /chat/completions`,
      };
    }

    return {
      ok: false,
      status: modelsRes.status,
      message: `HTTP ${modelsRes.status} (invalid or rate-limited key)`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Network/timeout error",
    };
  } finally {
    clearTimeout(timer);
  }
}
