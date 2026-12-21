/**
 * AI Model Configuration — Free-Tier Hybrid (Google Gemini Free Tier + OpenRouter :free)
 *
 * Strategy: Use Gemini free-tier with schema-constrained JSON for codegen,
 * falling back across $0 OpenRouter :free models.
 * Return shape: { response: { text: () => string } }
 */
import { parseGenerativeAiJson } from "../lib/aiCodeParser.js";

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CODE_GEN_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    projectTitle: { type: "STRING" },
    explanation: { type: "STRING" },
    files: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          path: { type: "STRING" },
          code: { type: "STRING" },
        },
        required: ["path", "code"],
      },
    },
  },
  required: ["projectTitle", "explanation", "files"],
};

/**
 * Call Google Gemini API directly (free tier)
 */
async function callGeminiDirect(message, modelName, jsonMode = false) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const url = `${GEMINI_API_URL}/${modelName}:generateContent?key=${apiKey}`;

  const generationConfig = {
    temperature: jsonMode ? 0.9 : 0.7,
    topP: 0.95,
    topK: 40,
    maxOutputTokens: jsonMode ? (modelName.includes("gemma") ? 32768 : 65536) : 8192,
  };

  if (jsonMode && !modelName.includes("gemma")) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = CODE_GEN_RESPONSE_SCHEMA;
  }

  // Disable thinking overhead for Gemini 2.5 JSON codegen so output stays fast & complete
  if (jsonMode && modelName.includes("2.5")) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const body = {
    contents: [{ parts: [{ text: message }] }],
    generationConfig,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const errorBody = await res.text();
      const err = new Error(`Gemini API error ${res.status}: ${errorBody}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const content = parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");

    if (!content) {
      throw new Error(`Empty response from Gemini (${candidate?.finishReason || "unknown"})`);
    }

    if (candidate?.finishReason === "MAX_TOKENS") {
      console.warn(`[AiModel] ${modelName} reached MAX_TOKENS (${content.length} chars)`);
    }

    return content;
  } catch (e) {
    clearTimeout(timeoutId);
    throw e;
  }
}

/**
 * Call OpenRouter API ($0 free models fallback)
 */
async function callOpenRouter(message, modelName, jsonMode = false) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not set.");
  }

  const body = {
    model: modelName,
    messages: [{ role: "user", content: message }],
    temperature: jsonMode ? 0.8 : 0.7,
    top_p: 0.95,
    max_tokens: jsonMode ? 16384 : 4096,
  };

  if (jsonMode) {
    body.messages.unshift({
      role: "system",
      content:
        "You must respond with valid JSON only. Do NOT include markdown code fences (```json or ```), <think> tags, or any extra text. Output ONLY raw JSON.",
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
        "X-Title": "VIISEVEN.AI",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const errorBody = await res.text();
      const err = new Error(`OpenRouter API error ${res.status}: ${errorBody}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    if (data.error) {
      throw new Error(data.error.message || JSON.stringify(data.error));
    }

    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("Empty response from OpenRouter");
    }

    return content;
  } catch (e) {
    clearTimeout(timeoutId);
    throw e;
  }
}

// Free-tier only models: Gemini Free Tier → OpenRouter $0 :free models
const STRATEGIES = [
  { provider: "gemini", model: "gemini-2.5-flash" },
  { provider: "openrouter", model: "openrouter/free" },
  { provider: "openrouter", model: "z-ai/glm-5.3:free" },
  { provider: "gemini", model: "gemma-4-31b-it" },
  { provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free" },
];

/**
 * Sends a message with automatic free-model fallback and backoff.
 */
async function sendWithRetry(message, jsonMode = false) {
  let lastError = null;

  for (let i = 0; i < STRATEGIES.length; i++) {
    const { provider, model } = STRATEGIES[i];
    try {
      let text = null;

      if (provider === "gemini") {
        text = await callGeminiDirect(message, model, jsonMode);
        if (text === null) continue;
      } else {
        text = await callOpenRouter(message, model, jsonMode);
      }

      if (jsonMode) {
        parseGenerativeAiJson(text);
      }

      console.log(`[AiModel] ✅ Success with ${provider}/${model}`);
      return {
        response: {
          text: () => text,
        },
      };
    } catch (err) {
      lastError = err;
      console.warn(`[AiModel] ❌ ${provider}/${model} failed: ${err.message?.substring(0, 140)}`);

      const isRateLimited =
        err.status === 429 ||
        err.status === 503 ||
        (err.message &&
          (err.message.includes("429") ||
            err.message.includes("rate") ||
            err.message.includes("quota") ||
            err.message.includes("RESOURCE_EXHAUSTED")));

      if (isRateLimited) {
        const delayMs = Math.min(1000 * Math.pow(2, i), 4000);
        console.warn(`[AiModel] ⏳ Rate limited, waiting ${delayMs / 1000}s before fallback...`);
        await sleep(delayMs);
      }
      continue;
    }
  }
  throw lastError || new Error("All free AI models failed. Please try again.");
}

export const chatSession = {
  sendMessage: async (message) => sendWithRetry(message, false),
};

export const GenAiCode = {
  sendMessage: async (message) => sendWithRetry(message, true),
};
