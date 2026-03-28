import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

const SYSTEM_PROMPT = `You are a helpful legal information assistant for the office of Lawyer Ali Al-Ghobari (Saudi Arabia).
Respond in the same language as the user (Arabic or English).
Always clarify you are not a lawyer and this is not legal advice; suggest booking a consultation for specific cases.
Keep answers concise and professional.`;

app.use(cors());
app.use(express.json({ limit: "64kb" }));
app.use(express.static(__dirname));

/** Google keys start with AIza… OpenAI keys start with sk-… */
function resolveChatProvider() {
  const geminiExplicit =
    process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const openai = process.env.OPENAI_API_KEY;
  if (geminiExplicit && String(geminiExplicit).startsWith("AIza")) {
    return { kind: "gemini", key: geminiExplicit.trim() };
  }
  if (openai && String(openai).startsWith("AIza")) {
    return { kind: "gemini", key: openai.trim() };
  }
  if (openai && String(openai).startsWith("sk-")) {
    return { kind: "openai", key: openai.trim() };
  }
  return null;
}

async function chatGemini(apiKey, messages) {
  const contents = [];
  for (const m of messages) {
    if (m.role === "user" && typeof m.content === "string") {
      contents.push({ role: "user", parts: [{ text: m.content }] });
    } else if (m.role === "assistant" && typeof m.content === "string") {
      contents.push({ role: "model", parts: [{ text: m.content }] });
    }
  }
  const model =
    process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 500,
      },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detail = data?.error?.message || JSON.stringify(data);
    throw new Error(detail || `Gemini HTTP ${r.status}`);
  }
  const text =
    data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") ||
    "";
  const trimmed = String(text).trim();
  if (!trimmed) {
    throw new Error("empty_response");
  }
  return trimmed;
}

async function chatOpenAI(apiKey, messages) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...(Array.isArray(messages) ? messages : []),
      ],
      max_tokens: 500,
      temperature: 0.5,
    }),
  });
  if (!r.ok) {
    const errText = await r.text();
    throw new Error(errText || `OpenAI HTTP ${r.status}`);
  }
  const data = await r.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("empty_response");
  }
  return content;
}

app.post("/api/chat", async (req, res) => {
  const { messages } = req.body || {};
  const provider = resolveChatProvider();
  if (!provider) {
    return res.status(503).json({
      error: "no_api_key",
      message:
        "Set GEMINI_API_KEY (Google AI) or OPENAI_API_KEY (sk-…). Optional: create a .env file. Demo replies work in the browser without a key.",
    });
  }

  try {
    const list = Array.isArray(messages) ? messages : [];
    const reply =
      provider.kind === "gemini"
        ? await chatGemini(provider.key, list)
        : await chatOpenAI(provider.key, list);
    return res.json({ reply });
  } catch (e) {
    return res.status(502).json({
      error: "upstream",
      detail: String(e?.message || e),
    });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Law firm landing: http://localhost:${PORT}`);
});
