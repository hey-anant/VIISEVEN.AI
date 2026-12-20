/**
 * Resilient JSON parser and Sandpack file normalizer for AI code generation responses.
 */

function stripThinkTagsAndFences(rawText) {
  let text = String(rawText || "").trim();
  // Remove reasoning blocks from thinking/reasoning models (e.g. <think>...</think>)
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  const fencedMatch = text.match(/```(?:json|JSON)?\s*\n?([\s\S]*?)\n?```/);
  if (fencedMatch && fencedMatch[1] && fencedMatch[1].trim().startsWith("{")) {
    return fencedMatch[1].trim();
  }
  if (text.startsWith("```json") || text.startsWith("```JSON")) {
    text = text.replace(/^```(?:json|JSON)?\s*/, "").replace(/\s*```$/, "");
  } else if (text.startsWith("```")) {
    text = text.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  return text.trim();
}

function repairJsonStringsAndCommas(input) {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        const next = input[i + 1];
        const isValidEscape =
          next === '"' ||
          next === "\\" ||
          next === "/" ||
          next === "b" ||
          next === "f" ||
          next === "n" ||
          next === "r" ||
          next === "t" ||
          (next === "u" && /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6)));
        if (isValidEscape) {
          out += ch;
          escaped = true;
        } else {
          out += "\\\\";
        }
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === "\n") {
        out += "\\n";
        continue;
      }
      if (ch === "\r") {
        out += "\\r";
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        continue;
      }
      if (ch.charCodeAt(0) < 0x20) {
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    // Drop trailing commas before } or ] outside strings
    if (ch === ",") {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) j++;
      if (input[j] === "}" || input[j] === "]") {
        continue;
      }
    }

    out += ch;
  }

  return out;
}

function recoverTruncatedJson(input) {
  let str = input;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    }
  }

  if (inString) {
    if (escaped) {
      str = str.slice(0, -1);
    }
    str += '"';
  }

  // Clean trailing dangling comma or incomplete key/colon before closing containers
  str = str.replace(/,\s*"(?:[^"\\]|\\.)*"\s*:\s*$/, "");
  str = str.replace(/,\s*"(?:[^"\\]|\\.)*"\s*$/, "");
  str = str.replace(/,\s*$/, "");

  inString = false;
  escaped = false;
  const finalStack = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") finalStack.push("{");
    else if (ch === "[") finalStack.push("[");
    else if (ch === "}" && finalStack[finalStack.length - 1] === "{") finalStack.pop();
    else if (ch === "]" && finalStack[finalStack.length - 1] === "[") finalStack.pop();
  }

  while (finalStack.length > 0) {
    const open = finalStack.pop();
    str += open === "{" ? "}" : "]";
  }

  return str;
}

export function parseGenerativeAiJson(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("AI returned an empty response.");
  }

  const cleaned = stripThinkTagsAndFences(rawText);
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");

  const candidates = [cleaned];
  if (firstBrace !== -1) {
    if (lastBrace > firstBrace) {
      candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
    }
    candidates.push(cleaned.slice(firstBrace));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (_) {}

    try {
      const repaired = repairJsonStringsAndCommas(candidate);
      return JSON.parse(repaired);
    } catch (_) {}

    try {
      const repaired = repairJsonStringsAndCommas(candidate);
      const recovered = recoverTruncatedJson(repaired);
      return JSON.parse(recovered);
    } catch (_) {}
  }

  console.error(
    "[aiCodeParser] Parse failed. Length:",
    rawText.length,
    "| Start:",
    rawText.slice(0, 200),
    "| End:",
    rawText.slice(-200)
  );
  throw new Error("Failed to parse AI response as valid JSON.");
}

export function normalizeFiles(files, generatedFiles) {
  const normalized = {};

  const assignEntry = (rawPath, value) => {
    if (!rawPath || typeof rawPath !== "string") return;
    let path = rawPath.trim();
    if (!path || path === "null" || path === "undefined") return;

    if (!path.startsWith("/")) path = "/" + path;
    if (path.startsWith("/src/")) path = "/" + path.slice(5);

    let code = "";
    if (typeof value === "string") {
      code = value;
    } else if (value && typeof value === "object") {
      if (typeof value.code === "string") code = value.code;
      else if (typeof value.content === "string") code = value.content;
    }

    if (code || (value && typeof value === "object" && "code" in value)) {
      normalized[path] = { code };
    }
  };

  if (Array.isArray(files)) {
    for (const item of files) {
      if (item && typeof item === "object") {
        assignEntry(item.path || item.name || item.file, item);
      }
    }
  } else if (files && typeof files === "object") {
    for (const [rawPath, value] of Object.entries(files)) {
      assignEntry(rawPath, value);
    }
  }

  // Fallback if model placed { path, content/code } entries inside generatedFiles
  if (Object.keys(normalized).length === 0 && Array.isArray(generatedFiles)) {
    for (const item of generatedFiles) {
      if (item && typeof item === "object") {
        assignEntry(item.path || item.name || item.file, item);
      }
    }
  }

  if (!normalized["/App.js"]) {
    if (normalized["/App.jsx"]) {
      normalized["/App.js"] = { code: normalized["/App.jsx"].code };
    } else if (normalized["/App.tsx"]) {
      normalized["/App.js"] = { code: normalized["/App.tsx"].code };
    } else if (normalized["/src/App.js"]) {
      normalized["/App.js"] = { code: normalized["/src/App.js"].code };
    }
  }

  if (!normalized["/styles.css"]) {
    if (normalized["/index.css"]) {
      normalized["/styles.css"] = { code: normalized["/index.css"].code };
    } else if (normalized["/App.css"]) {
      normalized["/styles.css"] = { code: normalized["/App.css"].code };
    } else {
      normalized["/styles.css"] = {
        code: `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n* {\n  box-sizing: border-box;\n}\n\nbody {\n  margin: 0;\n  padding: 0;\n}`,
      };
    }
  }

  if (!normalized["/index.js"]) {
    normalized["/index.js"] = {
      code: `import React, { StrictMode } from "react";\nimport { createRoot } from "react-dom/client";\nimport "./styles.css";\nimport App from "./App";\n\nconst root = createRoot(document.getElementById("root"));\nroot.render(\n  <StrictMode>\n    <App />\n  </StrictMode>\n);`,
    };
  }

  if (!normalized["/public/index.html"]) {
    normalized["/public/index.html"] = {
      code: `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>VIISEVEN Preview</title>\n    <script src="https://cdn.tailwindcss.com"></script>\n  </head>\n  <body class="bg-gray-950 text-white antialiased min-h-screen">\n    <div id="root"></div>\n  </body>\n</html>`,
    };
  }

  return normalized;
}
