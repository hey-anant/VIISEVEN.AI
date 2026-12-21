"use client";
import React, { useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import Lookup from "@/data/Lookup";
import { UserDetailContext } from "@/context/UserDetailContext";
import axios from "axios";
import { useGoogleLogin } from "@react-oauth/google";
import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import uuid4 from "uuid4";
import { ArrowLeft, Chrome, Loader2 } from "lucide-react";
import { saveStoredUser } from "@/lib/userStorage";

const GoogleAuthView = ({ closeDialog, onBack }) => {
  const { setUserDetail } = useContext(UserDetailContext);
  const createUser = useMutation(api.users.createUser);
  const convex = useConvex();
  const [loading, setLoading] = useState(false);
  const mountedRef = useRef(false);
  const attemptRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      attemptRef.current += 1;
    };
  }, []);

  const isCurrentAttempt = (attempt) =>
    mountedRef.current && attemptRef.current === attempt;

  const handleBack = () => {
    attemptRef.current += 1;
    onBack();
  };

  const googleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      const attempt = attemptRef.current;
      if (!isCurrentAttempt(attempt)) return;
      try {
        const userInfo = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: "Bearer " + tokenResponse?.access_token },
        });
        if (!isCurrentAttempt(attempt)) return;
        const user = userInfo.data;

        await createUser({
          name: user?.name,
          email: user?.email,
          picture: user?.picture,
          uid: uuid4(),
        });
        if (!isCurrentAttempt(attempt)) return;

        const dbUser = await convex.query(api.users.getUsers, { email: user?.email });
        if (!isCurrentAttempt(attempt)) return;
        const activeUser = {
          name: dbUser?.name || user?.name,
          email: dbUser?.email || user?.email,
          picture: dbUser?.picture || user?.picture,
          token: dbUser?.token ?? 50000,
          _id: dbUser?._id,
        };

        saveStoredUser(activeUser);
        setUserDetail(activeUser);
        closeDialog(false);
        toast.success("Signed in successfully!");
      } catch (error) {
        if (!isCurrentAttempt(attempt)) return;
        console.error("Error syncing user to Convex:", error);
        toast.error("Failed to sync user account. Please try again.");
      } finally {
        if (isCurrentAttempt(attempt)) setLoading(false);
      }
    },
    onError: (errorResponse) => {
      if (!isCurrentAttempt(attemptRef.current)) return;
      console.error("Google login error:", errorResponse);
      toast.error(
        "Google Sign-In failed. Make sure localhost is registered in Google Cloud Console."
      );
      setLoading(false);
    },
  });

  const handleGoogleLogin = () => {
    if (loading) return;
    attemptRef.current += 1;
    setLoading(true);
    googleLogin();
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        onClick={handleBack}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer self-start"
      >
        <ArrowLeft size={14} /> Back
      </button>
      <h2 className="font-bold text-center text-xl text-foreground">Sign in with Google</h2>
      <p className="text-center text-sm text-muted-foreground">
        Use your Google account to sign in instantly
      </p>
      <Button
        className="bg-blue-600 text-white hover:bg-blue-500 mt-2 cursor-pointer"
        onClick={handleGoogleLogin}
        disabled={loading}
      >
        {loading ? <Loader2 size={18} className="animate-spin" /> : <Chrome size={18} />}
        Continue with Google
      </Button>
      <p className="text-xs text-muted-foreground text-center mt-1">
        {Lookup?.SIGNIn_AGREEMENT_TEXT}
      </p>
    </div>
  );
};

export default GoogleAuthView;
