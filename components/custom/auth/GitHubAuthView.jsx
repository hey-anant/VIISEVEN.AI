"use client";
import React, { useState, useContext, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import Lookup from "@/data/Lookup";
import { UserDetailContext } from "@/context/UserDetailContext";
import axios from "axios";
import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import uuid4 from "uuid4";
import { ArrowLeft, Loader2, Github } from "lucide-react";
import { saveStoredUser } from "@/lib/userStorage";

const GitHubAuthView = ({ closeDialog, onBack }) => {
  const { setUserDetail } = useContext(UserDetailContext);
  const createUser = useMutation(api.users.createUser);
  const convex = useConvex();
  const [loading, setLoading] = useState(false);
  const mountedRef = useRef(false);
  const activeAttemptRef = useRef(null);

  const stopWaiting = (attempt) => {
    if (attempt.pollTimer) {
      clearInterval(attempt.pollTimer);
      attempt.pollTimer = null;
    }
    if (attempt.handleMessage) {
      window.removeEventListener("message", attempt.handleMessage);
      attempt.handleMessage = null;
    }
  };

  const isCurrentAttempt = (attempt) =>
    mountedRef.current &&
    activeAttemptRef.current === attempt &&
    !attempt.cancelled;

  const invalidateAttempt = (attempt, closePopup = false) => {
    if (!attempt) return;
    stopWaiting(attempt);
    attempt.cancelled = true;
    if (activeAttemptRef.current === attempt) {
      activeAttemptRef.current = null;
    }
    if (closePopup) attempt.popup.close();
  };

  const finishAttempt = (attempt) => {
    if (!isCurrentAttempt(attempt)) return;
    invalidateAttempt(attempt);
    setLoading(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      invalidateAttempt(activeAttemptRef.current, true);
    };
  }, []);

  const handleBack = () => {
    invalidateAttempt(activeAttemptRef.current, true);
    setLoading(false);
    onBack();
  };

  const handleGitHubLogin = () => {
    if (activeAttemptRef.current) return;

    const clientId = process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID;
    if (!clientId) {
      toast.error(
        "GitHub OAuth is pending configuration. Add NEXT_PUBLIC_GITHUB_CLIENT_ID to .env.local"
      );
      return;
    }

    const state = uuid4();
    const redirectUri = `${window.location.origin}/api/auth/github/callback`;
    const authUrl = `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(
      redirectUri
    )}&scope=${encodeURIComponent("user:email repo")}&state=${state}`;

    const width = 550;
    const height = 700;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    let popup;
    try {
      popup = window.open(
        authUrl,
        "github-oauth",
        `width=${width},height=${height},left=${left},top=${top},toolbar=no,menubar=no`
      );
    } catch (error) {
      console.error("Could not open GitHub sign-in popup:", error);
    }
    if (!popup) {
      toast.error("The GitHub sign-in popup was blocked. Allow popups and try again.");
      return;
    }

    const attempt = {
      state,
      popup,
      pollTimer: null,
      handleMessage: null,
      callbackHandled: false,
      cancelled: false,
    };
    activeAttemptRef.current = attempt;
    setLoading(true);

    attempt.handleMessage = async (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup) return;
      if (event.data?.type !== "github-oauth-callback") return;
      if (event.data?.state !== attempt.state) return;
      if (!isCurrentAttempt(attempt) || attempt.callbackHandled) return;

      attempt.callbackHandled = true;
      stopWaiting(attempt);

      const { code, error } = event.data;
      if (error || !code) {
        toast.error("GitHub sign-in was cancelled or encountered an error.");
        finishAttempt(attempt);
        return;
      }

      try {
        const response = await axios.post("/api/auth/github", { code });
        if (!isCurrentAttempt(attempt)) return;
        const githubUser = response.data.user;

        await createUser({
          name: githubUser.name,
          email: githubUser.email,
          picture: githubUser.picture,
          uid: uuid4(),
        });
        if (!isCurrentAttempt(attempt)) return;

        const dbUser = await convex.query(api.users.getUsers, { email: githubUser.email });
        if (!isCurrentAttempt(attempt)) return;
        const activeUser = {
          name: dbUser?.name || githubUser.name,
          email: dbUser?.email || githubUser.email,
          picture: dbUser?.picture || githubUser.picture,
          token: dbUser?.token ?? 50000,
          _id: dbUser?._id,
          githubUsername: githubUser.githubUsername,
          githubAccessToken: githubUser.githubAccessToken,
        };

        saveStoredUser(activeUser);
        setUserDetail(activeUser);
        closeDialog(false);
        toast.success(`Welcome, ${activeUser.name}! GitHub connected`);
      } catch (err) {
        if (!isCurrentAttempt(attempt)) return;
        console.error("GitHub auth error:", err);
        toast.error("GitHub sign-in failed. Please verify your credentials.");
      } finally {
        finishAttempt(attempt);
      }
    };

    window.addEventListener("message", attempt.handleMessage);

    attempt.pollTimer = setInterval(() => {
      if (popup.closed && isCurrentAttempt(attempt)) {
        invalidateAttempt(attempt);
        setLoading(false);
      }
    }, 1000);
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        onClick={handleBack}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer self-start"
      >
        <ArrowLeft size={14} /> Back
      </button>
      <h2 className="font-bold text-center text-xl text-foreground">Sign in with GitHub</h2>
      <p className="text-center text-sm text-muted-foreground">
        Connect your GitHub account to directly push projects to repositories
      </p>
      <Button
        className="bg-[#24292e] text-white hover:bg-[#2f363d] mt-2 cursor-pointer shadow-md"
        onClick={handleGitHubLogin}
        disabled={loading}
      >
        {loading ? <Loader2 size={18} className="animate-spin" /> : <Github size={18} />}
        Continue with GitHub
      </Button>
      <p className="text-xs text-muted-foreground text-center mt-1">
        {Lookup?.SIGNIn_AGREEMENT_TEXT}
      </p>
    </div>
  );
};

export default GitHubAuthView;
