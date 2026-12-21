import Lookup from "@/data/Lookup";
import { normalizeFiles } from "@/lib/aiCodeParser";

/**
 * Ensures every file path and code value conforms to Sandpack's expected shape
 * and guarantees required entrypoints (/App.js or /App.tsx, /index.js) exist.
 */
export function sanitizeSandpackFiles(rawFiles) {
  if (!rawFiles || typeof rawFiles !== "object") {
    return Lookup?.DEFAULT_FILE || {};
  }

  const clean = {};
  for (const [key, val] of Object.entries(rawFiles)) {
    if (!key || typeof key !== "string") continue;
    const trimmed = key.trim();
    if (!trimmed) continue;
    const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;

    if (val === null || val === undefined) {
      clean[path] = { code: "" };
    } else if (typeof val === "string") {
      clean[path] = { code: val };
    } else if (typeof val === "object") {
      clean[path] = {
        code: typeof val.code === "string" ? val.code : String(val.code || ""),
        ...(val.active ? { active: true } : {}),
        ...(val.hidden ? { hidden: true } : {}),
      };
    }
  }

  for (const [path, entry] of Object.entries(clean)) {
    if (path.startsWith("/src/")) {
      const rootAlias = path.slice(4);
      if (!clean[rootAlias]) clean[rootAlias] = entry;
    }
  }

  if (!clean["/App.js"] && !clean["/App.tsx"]) {
    clean["/App.js"] = Lookup?.DEFAULT_FILE?.["/App.js"] || {
      code: "export default function App() { return <div>App Loaded</div>; }",
    };
  }
  if (!clean["/index.js"] && Lookup?.DEFAULT_FILE?.["/index.js"]) {
    clean["/index.js"] = Lookup.DEFAULT_FILE["/index.js"];
  }

  return clean;
}

export function mergeSandpackFiles(files) {
  const merged = { ...Lookup.DEFAULT_FILE, ...files };
  if (files?.["/App.tsx"] && !files?.["/App.js"]) {
    delete merged["/App.js"];
  }
  return sanitizeSandpackFiles(merged);
}

export function hasSavedAppCode(files) {
  const normalized = normalizeFiles(files);
  return ["/App.tsx", "/App.jsx", "/App.js"].some((path) => {
    const appCode = normalized[path]?.code;
    return Boolean(appCode && appCode !== Lookup.DEFAULT_FILE["/App.js"]?.code);
  });
}
