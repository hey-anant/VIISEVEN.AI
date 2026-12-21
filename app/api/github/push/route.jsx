import { pushFilesToGitHub } from "@/lib/github";
import { NextResponse } from "next/server";

export async function POST(req) {
  try {
    const { repoName, files, accessToken, isPrivate, description } = await req.json();
    if (!accessToken || !repoName || !files) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const result = await pushFilesToGitHub({
      repoName,
      files,
      accessToken,
      isPrivate,
      description,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("GitHub push error:", error);
    return NextResponse.json(
      { error: error.message || "Push failed" },
      { status: error.status || 500 }
    );
  }
}
