/**
 * Resilient JSON parser and Sandpack file normalizer for AI code generation responses.
 */

function extractJsonCandidates(rawText) {
  const text = rawText.trim();
  const candidates = [];
  let inString = false;
  let escaped = false;
  let inThinkBlock = false;
  let objectDepth = 0;

  for (let i = 0; i < text.length; i++) {
    if (objectDepth === 0) {
      if (text.slice(i, i + 7).toLowerCase() === "<think>") {
        inThinkBlock = true;
        i += 6;
        continue;
      }
      if (inThinkBlock) {
        if (text.slice(i, i + 8).toLowerCase() === "</think>") {
          inThinkBlock = false;
          i += 7;
        }
        continue;
      }
      if (text[i] !== "{") continue;
    }

    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") objectDepth++;
    else if (ch === "}") objectDepth = Math.max(0, objectDepth - 1);
    if (ch !== "{") continue;

    const stack = [];
    let candidateInString = false;
    let candidateEscaped = false;
    let end = text.length;
    for (let j = i; j < text.length; j++) {
      const candidateChar = text[j];
      if (candidateInString) {
        if (candidateEscaped) candidateEscaped = false;
        else if (candidateChar === "\\") candidateEscaped = true;
        else if (candidateChar === '"') candidateInString = false;
        continue;
      }
      if (candidateChar === '"') candidateInString = true;
      else if (candidateChar === "{") stack.push("}");
      else if (candidateChar === "[") stack.push("]");
      else if (candidateChar === "}" || candidateChar === "]") {
        if (stack[stack.length - 1] === candidateChar) {
          stack.pop();
          if (stack.length === 0) {
            end = j + 1;
            break;
          }
        }
      }
    }
    candidates.push(text.slice(i, end));
  }

  return [...new Set(candidates)];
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
    throw new Error("AI response ended inside a JSON string.");
  }

  const trailingString = /"(?:\\.|[^"\\])*"\s*$/.exec(str);
  if (trailingString) {
    const stringStart = trailingString.index;
    const prefix = str.slice(0, stringStart);
    const stack = [];
    let prefixInString = false;
    let prefixEscaped = false;
    for (const ch of prefix) {
      if (prefixInString) {
        if (prefixEscaped) prefixEscaped = false;
        else if (ch === "\\") prefixEscaped = true;
        else if (ch === '"') prefixInString = false;
      } else if (ch === '"') {
        prefixInString = true;
      } else if (ch === "{") {
        stack.push("{");
      } else if (ch === "[") {
        stack.push("[");
      } else if (ch === "}" && stack[stack.length - 1] === "{") {
        stack.pop();
      } else if (ch === "]" && stack[stack.length - 1] === "[") {
        stack.pop();
      }
    }

    const previous = prefix.trimEnd().at(-1);
    if (stack[stack.length - 1] === "{" && (previous === "{" || previous === ",")) {
      str = prefix.replace(/,\s*$/, "");
    }
  }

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

  const parseProjectEnvelope = (candidate) => {
    let parsed;
    try {
      parsed = JSON.parse(candidate);
    } catch (_) {
      return null;
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      typeof parsed.projectTitle !== "string" ||
      typeof parsed.explanation !== "string"
    ) {
      return null;
    }

    const isFileCollection = (value) =>
      Array.isArray(value) || (value !== null && typeof value === "object");
    const hasUsableApp = (files) => {
      const entries = Array.isArray(files)
        ? files.map((entry) => [
            entry?.path || entry?.name || entry?.file,
            entry,
          ])
        : Object.entries(files);

      return entries.some(([rawPath, entry]) => {
        if (typeof rawPath !== "string") return false;
        const path = rawPath.trim().replace(/^\/?src\//, "/");
        if (!/^\/?App\.(?:js|jsx|ts|tsx)$/.test(path)) return false;
        const code =
          typeof entry === "string"
            ? entry
            : typeof entry?.code === "string"
              ? entry.code
              : entry?.content;
        return typeof code === "string" && code.trim().length > 0;
      });
    };
    const files = isFileCollection(parsed.files) && hasUsableApp(parsed.files)
      ? parsed.files
      : parsed.generatedFiles;
    if (!isFileCollection(files) || !hasUsableApp(files)) return null;

    return parsed.files === files ? parsed : { ...parsed, files };
  };

  const trimmed = rawText.trim();
  const directResult = parseProjectEnvelope(trimmed);
  if (directResult) return directResult;

  const candidates = extractJsonCandidates(trimmed);
  if (candidates.length === 0) {
    candidates.push(trimmed);
  }

  for (const candidate of candidates) {
    const parsedCandidate = parseProjectEnvelope(candidate);
    if (parsedCandidate) return parsedCandidate;

    const repaired = repairJsonStringsAndCommas(candidate);
    const repairedCandidate = parseProjectEnvelope(repaired);
    if (repairedCandidate) return repairedCandidate;

    try {
      const recovered = recoverTruncatedJson(repaired);
      const recoveredCandidate = parseProjectEnvelope(recovered);
      if (recoveredCandidate) return recoveredCandidate;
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

    let code = "";
    let hasCode = false;
    if (typeof value === "string") {
      code = value;
      hasCode = true;
    } else if (value && typeof value === "object") {
      if (typeof value.code === "string") {
        code = value.code;
        hasCode = true;
      } else if (typeof value.content === "string") {
        code = value.content;
        hasCode = true;
      }
    }

    if (hasCode) {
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

  for (const [path, entry] of Object.entries(normalized)) {
    if (path.startsWith("/src/")) {
      const rootAlias = path.slice(4);
      if (!normalized[rootAlias]) normalized[rootAlias] = entry;
    }
  }

  if (!normalized["/App.js"]) {
    if (normalized["/App.jsx"]) {
      normalized["/App.js"] = { code: normalized["/App.jsx"].code };
    } else if (!normalized["/App.tsx"] && normalized["/src/App.js"]) {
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
