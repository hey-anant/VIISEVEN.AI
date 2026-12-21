"use client";
import React, { useContext, useEffect, useState, useMemo, useRef } from "react";
import {
  SandpackProvider,
  SandpackLayout,
  SandpackCodeEditor,
  SandpackFileExplorer,
} from "@codesandbox/sandpack-react";
import Lookup from "@/data/Lookup";
import { MessageContext } from "@/context/MessageContext";
import axios from "axios";
import Prompt from "@/data/Prompt";
import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useParams } from "next/navigation";
import { Loader2Icon, Play, Code as CodeIcon, Eye, PanelLeftOpen } from "lucide-react";
import { countToken } from "@/lib/utils";
import { hasSavedAppCode, mergeSandpackFiles, sanitizeSandpackFiles } from "@/lib/sandpackFiles";
import { UserDetailContext } from "@/context/UserDetailContext";
import SandPackPreviewClient from "./SandPackPreviewClient";
import { ActionContext } from "@/context/ActionContext";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { normalizeFiles } from "@/lib/aiCodeParser";

const CodeView = ({ showChat = true, onToggleChat }) => {
  const { userDetail, setUserDetail } = useContext(UserDetailContext);
  const [activeTab, setActiveTab] = useState("preview");
  const { id } = useParams();
  const [files, setFiles] = useState(Lookup?.DEFAULT_FILE);
  const { messages, messagesWorkspaceId } = useContext(MessageContext);
  const UpdateFiles = useMutation(api.workspace.UpdateFiles);
  const convex = useConvex();
  const [loading, setLoading] = useState(false);
  const [workspaceFilesLoaded, setWorkspaceFilesLoaded] = useState(false);
  const [hasWorkspaceAppCode, setHasWorkspaceAppCode] = useState(false);
  const UpdateTokens = useMutation(api.users.UpdateToken);
  const { action } = useContext(ActionContext);
  const [reloadKey, setReloadKey] = useState(0);
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const lastGeneratedKeyRef = useRef("");
  const inFlightCodeGenKeysRef = useRef(new Set());
  const isGeneratingRef = useRef(false);
  const pendingCodeGenRef = useRef(null);
  const messagesRef = useRef(messages);
  const [failedCodeGenKey, setFailedCodeGenKey] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const latestUserRequest = useMemo(() => {
    if (!Array.isArray(messages)) return null;

    for (let index = messages.length - 1; index >= 0; index--) {
      if (messages[index]?.role === "user") {
        return { index, content: messages[index].content };
      }
    }

    return null;
  }, [messages]);
  const latestUserRequestKey = latestUserRequest
    ? `${id}:${latestUserRequest.index}:${latestUserRequest.content}`
    : "";
  const latestUserRequestKeyRef = useRef(latestUserRequestKey);
  latestUserRequestKeyRef.current = latestUserRequestKey;

  const sanitizedFiles = useMemo(() => {
    return sanitizeSandpackFiles(files);
  }, [files]);

  useEffect(() => {
    if (id) {
      lastGeneratedKeyRef.current = "";
      clearTimeout(pendingCodeGenRef.current);
      pendingCodeGenRef.current = null;
      setWorkspaceFilesLoaded(false);
      setHasWorkspaceAppCode(false);
      GetFiles();
    }
  }, [id]);

  useEffect(() => {
    if (action) {
      setActiveTab("preview");
    }
  }, [action]);

  const GetFiles = async () => {
    setLoading(true);
    try {
      const result = await convex.query(api.workspace.GetWorkspace, {
        workspaceId: id,
      });
      if (result?.fileData && Object.keys(result.fileData).length > 0) {
        const normalizedFiles = normalizeFiles(result.fileData);
        setHasWorkspaceAppCode(hasSavedAppCode(result.fileData));
        setFiles(mergeSandpackFiles(normalizedFiles));
      } else {
        setHasWorkspaceAppCode(false);
        setFiles(Lookup.DEFAULT_FILE);
      }
      setWorkspaceFilesLoaded(true);
    } catch (err) {
      console.error("Error fetching workspace files:", err);
    } finally {
      if (!isGeneratingRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!Array.isArray(messages) || messages.length === 0) {
      clearTimeout(pendingCodeGenRef.current);
      pendingCodeGenRef.current = null;
      return;
    }
    if (messagesWorkspaceId !== id) {
      clearTimeout(pendingCodeGenRef.current);
      pendingCodeGenRef.current = null;
      return;
    }

    const lastMessage = messages[messages.length - 1];
    const isUnfinishedRequest =
      lastMessage?.role === "ai" &&
      workspaceFilesLoaded &&
      !hasWorkspaceAppCode;
    if (
      !id ||
      (lastMessage?.role !== "user" && !isUnfinishedRequest) ||
      !latestUserRequest ||
      !latestUserRequestKey
    ) {
      return;
    }
    if (
      lastGeneratedKeyRef.current === latestUserRequestKey ||
      inFlightCodeGenKeysRef.current.has(latestUserRequestKey)
    ) {
      return;
    }

    clearTimeout(pendingCodeGenRef.current);
    pendingCodeGenRef.current = setTimeout(() => {
      pendingCodeGenRef.current = null;
      if (
        lastGeneratedKeyRef.current === latestUserRequestKey ||
        inFlightCodeGenKeysRef.current.has(latestUserRequestKey)
      ) {
        return;
      }
      GenerateAiCode(messagesRef.current || [], latestUserRequestKey);
    }, 1000);
  }, [
    messages,
    id,
    messagesWorkspaceId,
    latestUserRequestKey,
    workspaceFilesLoaded,
    hasWorkspaceAppCode,
  ]);

  useEffect(() => {
    return () => clearTimeout(pendingCodeGenRef.current);
  }, []);

  const GenerateAiCode = async (
    requestMessages = messagesRef.current || [],
    requestKey = ""
  ) => {
    if (requestKey && inFlightCodeGenKeysRef.current.has(requestKey)) return;
    if (requestKey) inFlightCodeGenKeysRef.current.add(requestKey);

    isGeneratingRef.current = true;
    setLoading(true);
    let persisted = false;
    try {
      const PROMPT = JSON.stringify(requestMessages) + " " + Prompt.CODE_GEN_PROMPT;
      const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "";
      const result = await axios.post(
        `${SERVER_URL}/api/gen-ai-code`,
        { prompt: PROMPT },
        { timeout: 120000 }
      );

      const aiResp = result.data;
      if (aiResp?.error) {
        if (aiResp.error.includes("429") || aiResp.error.includes("quota")) {
          toast.error("Gemini API rate limit exceeded. Please wait a moment and try again.");
        } else {
          toast.error("AI Error: " + aiResp.error);
        }
        setLoading(false);
        return;
      }

      if (aiResp?.files && Object.keys(aiResp.files).length > 0) {
        const cleanGenerated = sanitizeSandpackFiles(aiResp.files);
        setFiles(mergeSandpackFiles(cleanGenerated));
        setHasWorkspaceAppCode(hasSavedAppCode(cleanGenerated));

        await UpdateFiles({
          workspaceId: id,
          files: cleanGenerated,
        });
        persisted = true;

        setActiveTab("preview");
        setReloadKey((prev) => prev + 1);
        toast.success("App code generated and running successfully!");
      } else {
        toast.error("Code generation returned no files. Please retry.");
      }

      const token =
        Number(userDetail?.token || 50000) -
        Number(countToken(JSON.stringify(aiResp || {})));

      if (userDetail?._id) {
        await UpdateTokens({
          userId: userDetail._id,
          token: token,
        });
      }
      setUserDetail((prev) =>
        prev
          ? {
              ...prev,
              token: token,
            }
          : prev
      );
    } catch (error) {
      console.error("Error in GenerateAiCode:", error);
      const errMsg = error.response?.data?.error || error.message;
      toast.error("Code generation failed: " + (errMsg || "Unknown error"));
    } finally {
      if (requestKey) {
        inFlightCodeGenKeysRef.current.delete(requestKey);
        if (persisted) {
          lastGeneratedKeyRef.current = requestKey;
          setFailedCodeGenKey((current) => current === requestKey ? "" : current);
        } else if (latestUserRequestKeyRef.current === requestKey) {
          setFailedCodeGenKey(requestKey);
        }
      }
      isGeneratingRef.current = false;
      setLoading(false);
    }
  };

  const retryCodeGeneration = () => {
    if (
      !latestUserRequestKey ||
      failedCodeGenKey !== latestUserRequestKey ||
      inFlightCodeGenKeysRef.current.has(latestUserRequestKey)
    ) {
      return;
    }

    setFailedCodeGenKey("");
    GenerateAiCode(messagesRef.current || [], latestUserRequestKey);
  };

  const handleRunRefresh = () => {
    setReloadKey((prev) => prev + 1);
    setActiveTab("preview");
    toast.success("Reloading preview...");
  };

  // Prevent SSR hydration mismatch from dynamic client theme resolution
  const sandpackTheme = mounted && resolvedTheme === "light" ? "light" : "dark";
  const hasTypeScriptApp = Boolean(
    sanitizedFiles["/App.tsx"] && !sanitizedFiles["/App.js"]
  );

  return (
    <div className="relative border border-border rounded-xl overflow-hidden bg-background shadow-xl">
      {/* Top Header Bar */}
      <div className="bg-card px-4 py-2.5 border-b border-border flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          {!showChat && onToggleChat && (
            <button
              type="button"
              onClick={onToggleChat}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-accent text-foreground text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              title="Show Chat Section"
              aria-label="Show Chat Section"
            >
              <PanelLeftOpen size={15} />
              <span>Show Chat</span>
            </button>
          )}
          {/* Tab Switcher */}
          <div className="flex items-center bg-muted p-1 rounded-xl border border-border">
          <button
            onClick={() => setActiveTab("code")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer ${
              activeTab === "code"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CodeIcon size={14} />
            Code
          </button>
          <button
            onClick={() => setActiveTab("preview")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer ${
              activeTab === "preview"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Eye size={14} />
            Preview
          </button>
        </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          {failedCodeGenKey === latestUserRequestKey && (
            <button
              type="button"
              onClick={retryCodeGeneration}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs sm:text-sm font-medium text-foreground hover:bg-accent"
            >
              Retry generation
            </button>
          )}
          <button
            onClick={handleRunRefresh}
            className="flex items-center gap-1.5 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer active:scale-95"
            title="Re-run & refresh preview"
          >
            <Play size={13} className="fill-current" />
            Run App
          </button>
        </div>
      </div>

      {/* Sandpack Provider & Layout */}
      <div className="relative">
        {!mounted ? (
          <div className="h-[78vh] flex items-center justify-center text-muted-foreground text-sm">
            Loading editor...
          </div>
        ) : (
          <SandpackProvider
            key={`${reloadKey}_${sandpackTheme}`}
            files={sanitizedFiles}
            template={hasTypeScriptApp ? "react-ts" : "react"}
            theme={sandpackTheme}
            customSetup={{
              dependencies: {
                ...Lookup.DEPENDANCY,
              },
            }}
            options={{
              activeFile: hasTypeScriptApp ? "/App.tsx" : "/App.js",
              visibleFiles: [
                hasTypeScriptApp ? "/App.tsx" : "/App.js",
                "/styles.css",
              ],
              externalResources: ["https://cdn.tailwindcss.com"],
            }}
          >
            <SandpackLayout className="!border-none !rounded-none">
              {activeTab === "code" && (
                <>
                  <SandpackFileExplorer style={{ height: "78vh" }} />
                  <SandpackCodeEditor
                    style={{ height: "78vh" }}
                    showLineNumbers={true}
                    showInlineErrors={true}
                    wrapContent={true}
                  />
                </>
              )}
              <div className={activeTab === "preview" ? "w-full flex-1" : "hidden"}>
                <SandPackPreviewClient />
              </div>
            </SandpackLayout>
          </SandpackProvider>
        )}

        {/* Loading Overlay */}
        {loading && (
          <div className="absolute inset-0 bg-background/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center gap-3">
            <Loader2Icon className="animate-spin h-10 w-10 text-blue-500" />
            <h2 className="text-foreground font-medium text-base">
              Generating and compiling your application...
            </h2>
            <p className="text-muted-foreground text-xs">
              Writing React components, styling with Tailwind CSS, and mounting Sandpack runtime.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default CodeView;
