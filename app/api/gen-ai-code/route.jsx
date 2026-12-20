import { GenAiCode } from "@/configs/AiModel";
import { normalizeFiles, parseGenerativeAiJson } from "@/lib/aiCodeParser";
import { NextResponse } from "next/server";

export async function POST(req) {
  try {
    const { prompt } = await req.json();
    const result = await GenAiCode.sendMessage(prompt);
    const resp = result.response.text();
    const parsed = parseGenerativeAiJson(resp);

    if (parsed.files || parsed.generatedFiles) {
      parsed.files = normalizeFiles(parsed.files, parsed.generatedFiles);
    }

    return NextResponse.json(parsed);
  } catch (e) {
    console.error("[gen-ai-code] ERROR:", e.message);
    return NextResponse.json({ error: e.message || "Failed to generate AI code" });
  }
}
