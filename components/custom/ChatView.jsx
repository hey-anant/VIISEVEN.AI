"use client";
import { useConvex, useMutation } from "convex/react";
import { useParams } from "next/navigation";
import React, { useEffect, useContext, useState, useRef } from "react";
import { api } from "@/convex/_generated/api";
import { MessageContext } from "@/context/MessageContext";
import { UserDetailContext } from "@/context/UserDetailContext";
import Image from "next/image";
import Lookup from "@/data/Lookup";
import { ArrowRight, Loader2Icon, Menu, PanelLeftClose } from "lucide-react";
import axios from "axios";
import ReactMarkdown from "react-markdown";
import Prompt from "@/data/Prompt";
import { useSidebar } from "../ui/sidebar";
import { toast } from "sonner";

const ChatView = ({ onHideChat }) => {
  const { id } = useParams();
  const convex = useConvex();
  const {
    messages,
    setMessages,
    messagesWorkspaceId,
    setMessagesWorkspaceId,
  } = useContext(MessageContext);
  const [loading, setLoading] = useState(false);
  const { userDetail, setUserDetail } = useContext(UserDetailContext);
  const [userInput, setUserInput] = useState("");
  const UpdateMessages = useMutation(api.workspace.UpdateMessages);
  const { toggleSidebar, open, openMobile, isMobile } = useSidebar();
  const isSidebarOpen = isMobile ? openMobile : open;
  const lastRequestedKeyRef = useRef("");
  const messagesRef = useRef(messages);
  const messagesWorkspaceRef = useRef(messagesWorkspaceId);
  const workspaceGenerationRef = useRef(0);
  const workspaceIdRef = useRef(id);
  const componentMountedRef = useRef(false);
  workspaceIdRef.current = id;
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [workspaceLoadError, setWorkspaceLoadError] = useState(false);

  const isCurrentWorkspace = (workspaceId, generation) =>
    componentMountedRef.current &&
    workspaceIdRef.current === workspaceId &&
    workspaceGenerationRef.current === generation;

  useEffect(() => {
    componentMountedRef.current = true;
    return () => {
      componentMountedRef.current = false;
      workspaceGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const workspaceId = id;
    const generation = ++workspaceGenerationRef.current;
    const retainLocalMessages =
      workspaceId !== undefined &&
      messagesWorkspaceId === workspaceId &&
      Array.isArray(messages) &&
      messages.length > 0;
    lastRequestedKeyRef.current = "";
    setWorkspaceLoadError(false);
    if (retainLocalMessages) {
      messagesWorkspaceRef.current = workspaceId;
      messagesRef.current = messages;
      setWorkspaceLoaded(true);
    } else {
      messagesWorkspaceRef.current = null;
      messagesRef.current = [];
      setWorkspaceLoaded(false);
      setMessagesWorkspaceId(null);
      setMessages([]);
    }
    setLoading(false);

    if (workspaceId) {
      GetWorkspaceData(workspaceId, generation, retainLocalMessages);
    }

    return () => {
      if (workspaceGenerationRef.current === generation) {
        workspaceGenerationRef.current += 1;
      }
    };
  }, [id]);

  const GetWorkspaceData = async (workspaceId, generation, retainLocalMessages) => {
    try {
      const result = await convex.query(api.workspace.GetWorkspace, {
        workspaceId,
      });
      if (!isCurrentWorkspace(workspaceId, generation)) return;

      const dbMessages = Array.isArray(result?.messages) ? result.messages : [];
      const localMessages = messagesRef.current;
      const nextMessages =
        retainLocalMessages &&
        messagesWorkspaceRef.current === workspaceId &&
        localMessages.length >= dbMessages.length
          ? localMessages
          : dbMessages;
      messagesWorkspaceRef.current = workspaceId;
      messagesRef.current = nextMessages;
      setMessagesWorkspaceId(workspaceId);
      setMessages(nextMessages);
      setWorkspaceLoadError(false);
      setWorkspaceLoaded(true);
    } catch (error) {
      if (!isCurrentWorkspace(workspaceId, generation)) return;
      console.error("Error fetching workspace data:", error);
      if (retainLocalMessages && messagesWorkspaceRef.current === workspaceId) {
        setWorkspaceLoaded(true);
      } else {
        setWorkspaceLoadError(true);
      }
    }
  };

  const retryWorkspaceLoad = () => {
    const workspaceId = id;
    if (!workspaceId) return;

    const generation = ++workspaceGenerationRef.current;
    setWorkspaceLoadError(false);
    setWorkspaceLoaded(false);
    GetWorkspaceData(workspaceId, generation, false);
  };

  const GenAiResponse = async (requestMessages, workspaceId, generation) => {
    setLoading(true);
    try {
      const PROMPT = JSON.stringify(requestMessages) + Prompt.CHAT_PROMPT;
      const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "";
      const result = await axios.post(`${SERVER_URL}/api/ai-chat`, { prompt: PROMPT });

      if (!isCurrentWorkspace(workspaceId, generation)) return;

      if (result.data.error) {
        console.error("AI API Error:", result.data.error);
        if (result.data.error.includes("429") || result.data.error.includes("quota")) {
          toast.error("Rate limit exceeded. Please wait a moment and try again.");
        } else {
          toast.error("AI Error: " + result.data.error);
        }
        return;
      }

      const aiResp = {
        role: "ai",
        content: result.data.result,
      };

      if (messagesWorkspaceRef.current !== workspaceId) return;
      const baseMessages = messagesRef.current;
      const updatedMessages = [...baseMessages, aiResp];
      messagesRef.current = updatedMessages;
      setMessages(updatedMessages);

      if (!isCurrentWorkspace(workspaceId, generation)) return;
      await UpdateMessages({
        messages: updatedMessages,
        workspaceId,
      });
    } catch (error) {
      if (!isCurrentWorkspace(workspaceId, generation)) return;
      console.error("Error in GenAiResponse:", error);
      toast.error("Failed to generate AI response. Please check your API key.");
    } finally {
      if (isCurrentWorkspace(workspaceId, generation)) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (workspaceLoaded && messagesWorkspaceRef.current === id && messages?.length > 0) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg?.role === "user") {
        const key = `${id}:${messages.length}:${lastMsg.content}`;
        if (lastRequestedKeyRef.current === key) return;
        lastRequestedKeyRef.current = key;
        GenAiResponse(messages, id, workspaceGenerationRef.current);
      }
    }
  }, [messages, id, workspaceLoaded]);

  const onGenerate = (input) => {
    if (userDetail?.token < 10) {
      toast("You don't have enough tokens!");
      return;
    }
    if (!workspaceLoaded || messagesWorkspaceRef.current !== id) return;

    const updatedMessages = [
      ...messagesRef.current,
      {
        role: "user",
        content: input,
      },
    ];
    messagesRef.current = updatedMessages;
    setMessagesWorkspaceId(id);
    setMessages(updatedMessages);
    setUserInput("");
  };

  const workspaceReady = workspaceLoaded && messagesWorkspaceRef.current === id;

  return (
    <div className="flex flex-col relative h-[85vh] border border-border rounded-xl overflow-hidden bg-background shadow-xl">
      {/* Chat Header with Sidebar & Hide Chat Toggles */}
      <div className="bg-card px-3.5 py-2.5 border-b border-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSidebar}
            className="p-1.5 rounded-lg border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title={isSidebarOpen ? "Close History Sidebar (Ctrl+B)" : "Open History Sidebar (Ctrl+B)"}
            aria-label="Toggle History Sidebar"
          >
            <Menu size={16} />
          </button>
          <span className="text-sm font-semibold text-foreground">Chat</span>
        </div>
        <div className="flex items-center gap-2">
          {Array.isArray(messages) && (
            <span className="text-[11px] text-muted-foreground">
              {messages.length} {messages.length === 1 ? "message" : "messages"}
            </span>
          )}
          {onHideChat && (
            <button
              type="button"
              onClick={onHideChat}
              className="p-1.5 rounded-lg border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Hide Chat Section"
              aria-label="Hide Chat Section"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Messages Area */}
      {workspaceLoadError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <p>Could not load this workspace chat history.</p>
          <button
            type="button"
            onClick={retryWorkspaceLoad}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-foreground hover:bg-accent"
          >
            Retry
          </button>
        </div>
      ) : !workspaceLoaded ? (
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
          Loading...
        </div>
      ) : (
        <div className="flex-1 overflow-y-scroll scrollbar-hide w-full p-3.5 space-y-3">
          {Array.isArray(messages) &&
            messages?.map((msg, index) => (
              <div
                key={index}
                className="p-3.5 flex gap-3 items-start leading-relaxed rounded-xl border border-border bg-card text-card-foreground shadow-sm"
              >
                {msg?.role == "user" && userDetail?.picture && (
                  <Image
                    src={userDetail.picture}
                    alt="userImage"
                    width={32}
                    height={32}
                    className="rounded-full shrink-0 ring-1 ring-border"
                  />
                )}
                <div className="flex flex-col text-sm prose dark:prose-invert max-w-none text-foreground">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              </div>
            ))}
          {loading && (
            <div className="p-3.5 flex gap-2 items-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm">
              <Loader2Icon className="animate-spin h-4 w-4" />
              <h2 className="text-sm">Generating Response...</h2>
            </div>
          )}
        </div>
      )}

      {/* Input section */}
      <div className="flex gap-2 items-end w-full p-3 pt-2 border-t border-border/60 bg-background shrink-0">
        {userDetail?.picture && (
          <Image
            src={userDetail.picture}
            alt="user"
            height={32}
            width={32}
            className="rounded-full cursor-pointer ring-1 ring-border shrink-0 mb-2"
            onClick={toggleSidebar}
            title="Toggle Sidebar"
          />
        )}
        <div className="p-3 border border-border bg-card rounded-xl w-full flex flex-col justify-between focus-within:border-primary/50 transition-colors shadow-sm">
          <textarea
            placeholder={Lookup.INPUT_PLACEHOLDER}
            value={userInput}
            onChange={(event) => setUserInput(event.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (userInput.trim() && workspaceReady && messages && !loading) {
                  onGenerate(userInput);
                }
              }
            }}
            className="text-foreground outline-none bg-transparent w-full h-20 max-h-36 resize-none text-sm placeholder-muted-foreground leading-relaxed"
          />
          <div className="flex items-center justify-between pt-2 border-t border-border">
            <span className="text-[11px] text-muted-foreground select-none">
              Press Enter to send
            </span>
            <button
              onClick={() => userInput.trim() && workspaceReady && onGenerate(userInput)}
              disabled={!userInput.trim() || loading || !workspaceReady}
              className={`p-2 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                userInput.trim()
                  ? "bg-blue-600 hover:bg-blue-500 text-white shadow-sm"
                  : "bg-muted text-muted-foreground cursor-not-allowed"
              }`}
            >
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatView;
