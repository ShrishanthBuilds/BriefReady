/**
 * Optional real-model evaluation script (NON-DETERMINISTIC).
 * Runs against the configured OpenAI-compatible AI_API_KEY / AI_BASE_URL / AI_MODEL.
 * Usage: node scripts/eval-real-model.mjs
 */

const apiKey = process.env.AI_API_KEY;
const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const model = process.env.AI_MODEL || "gpt-4o-mini";

if (!apiKey) {
  console.log("AI_API_KEY is not set. Skipping non-deterministic real-model evaluation.");
  process.exit(0);
}

const samplePrompt = "Build a modern e-commerce website quickly.";

async function main() {
  console.log(`[NON-DETERMINISTIC EVAL] Model=${model} BaseURL=${baseUrl}`);
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Extract confirmedRequirements, missingRequirements, and vagueTerms as JSON. Never invent payment methods or deadlines. Flag "modern" and "quickly" as vague.',
        },
        {
          role: "user",
          content: `<untrusted_client_data>${samplePrompt}</untrusted_client_data>`,
        },
      ],
    }),
  });

  if (!res.ok) {
    console.error(`Provider error: HTTP ${res.status}`);
    process.exit(1);
  }
  const data = await res.json();
  console.log(data.choices?.[0]?.message?.content || "");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
