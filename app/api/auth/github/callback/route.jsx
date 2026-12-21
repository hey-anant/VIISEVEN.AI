import { buildGitHubCallbackHtml } from "@/lib/github";
import { NextResponse } from "next/server";

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const state = searchParams.get("state");

  return new NextResponse(buildGitHubCallbackHtml(code, error, state), {
    headers: { "Content-Type": "text/html" },
  });
}
