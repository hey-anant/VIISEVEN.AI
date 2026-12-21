import express from "express";
import cors from "cors";
import { chatSession, GenAiCode } from "./configs/AiModel.js";
import { normalizeFiles, parseGenerativeAiJson } from "./lib/aiCodeParser.js";
import {
  buildGitHubCallbackHtml,
  exchangeGitHubCodeForUser,
  pushFilesToGitHub,
} from "./lib/github.js";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "OK", server: "VIISEVEN Node.js Backend API" });
});

app.post("/api/ai-chat", async (req, res) => {
  const { prompt } = req.body;
  if (!prompt) {
    return res.status(400).json({ error: "Prompt is required" });
  }

  try {
    const result = await chatSession.sendMessage(prompt);
    return res.json({ result: result.response.text() });
  } catch (e) {
    console.error("[ai-chat] ERROR:", e.message);
    return res.json({ error: e.message || "Failed to get AI response" });
  }
});

app.post("/api/gen-ai-code", async (req, res) => {
  const { prompt } = req.body;
  if (!prompt) {
    return res.status(400).json({ error: "Prompt is required" });
  }

  try {
    const result = await GenAiCode.sendMessage(prompt);
    const parsed = parseGenerativeAiJson(result.response.text());

    if (parsed.files || parsed.generatedFiles) {
      parsed.files = normalizeFiles(parsed.files, parsed.generatedFiles);
    }

    return res.json(parsed);
  } catch (e) {
    console.error("[gen-ai-code] ERROR:", e.message);
    return res.json({ error: e.message || "Failed to generate AI code" });
  }
});

app.post("/api/auth/github", async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ error: "Authorization code is required" });
    }

    const user = await exchangeGitHubCodeForUser(code);
    return res.json({ user });
  } catch (error) {
    console.error("GitHub auth error:", error);
    return res.status(error.status || 500).json({ error: error.message || "Authentication failed" });
  }
});

app.get("/api/auth/github/callback", (req, res) => {
  const { code, error, state } = req.query;
  res.setHeader("Content-Type", "text/html");
  res.send(buildGitHubCallbackHtml(code, error, state));
});

app.post("/api/github/push", async (req, res) => {
  try {
    const { repoName, files, accessToken, isPrivate, description } = req.body;
    if (!accessToken || !repoName || !files) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await pushFilesToGitHub({
      repoName,
      files,
      accessToken,
      isPrivate,
      description,
    });
    return res.json(result);
  } catch (error) {
    console.error("GitHub push error:", error);
    return res.status(error.status || 500).json({ error: error.message || "Push failed" });
  }
});

app.listen(PORT, () => {
  console.log(`VIISEVEN Backend Server running at http://localhost:${PORT}`);
});
