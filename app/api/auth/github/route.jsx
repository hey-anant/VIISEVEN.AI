import { exchangeGitHubCodeForUser } from "@/lib/github";
import { NextResponse } from "next/server";

export async function POST(req) {
  try {
    const { code } = await req.json();
    if (!code) {
      return NextResponse.json({ error: "Authorization code is required" }, { status: 400 });
    }

    const user = await exchangeGitHubCodeForUser(code);
    return NextResponse.json({ user });
  } catch (error) {
    console.error("GitHub auth error:", error);
    return NextResponse.json(
      { error: error.message || "Authentication failed" },
      { status: error.status || 500 }
    );
  }
}
