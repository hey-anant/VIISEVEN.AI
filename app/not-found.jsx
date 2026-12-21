"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export const dynamic = "force-dynamic";

export default function NotFound() {
  const router = useRouter();

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] p-4 text-foreground">
      <h1 className="text-6xl font-bold mb-4">404</h1>
      <h2 className="text-2xl font-semibold mb-4">Page Not Found</h2>
      <p className="text-muted-foreground mb-8 text-center max-w-md">
        Sorry, we couldn&apos;t find the page you&apos;re looking for.
      </p>
      <div className="flex gap-4">
        <button
          onClick={() => router.back()}
          className="px-6 py-2 bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-lg transition cursor-pointer"
        >
          Go Back
        </button>
        <Link
          href="/"
          className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition"
        >
          Go Home
        </Link>
      </div>
    </div>
  );
}
