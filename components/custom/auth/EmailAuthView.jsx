"use client";
import React, { useState, useContext, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Lookup from "@/data/Lookup";
import { UserDetailContext } from "@/context/UserDetailContext";
import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import uuid4 from "uuid4";
import { Mail, Lock, User, Eye, EyeOff, ArrowLeft, Loader2 } from "lucide-react";
import { saveStoredUser } from "@/lib/userStorage";

async function hashPassword(password) {
  const data = new TextEncoder().encode(password + "__VIISEVEN_SALT__");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const EmailAuthView = ({ closeDialog, onBack }) => {
  const { setUserDetail } = useContext(UserDetailContext);
  const signUpWithEmail = useMutation(api.users.signUpWithEmail);
  const convex = useConvex();
  const [mode, setMode] = useState("signin");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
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

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const completeAuth = (userData, message) => {
    const activeUser = {
      name: userData.name,
      email: userData.email,
      picture: userData.picture || "",
      token: userData.token ?? 50000,
      _id: userData._id,
    };
    saveStoredUser(activeUser);
    setUserDetail(activeUser);
    closeDialog(false);
    toast.success(message);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.email || !form.password) {
      toast.error("Please fill in all fields.");
      return;
    }
    if (mode === "signup" && !form.name) {
      toast.error("Please enter your name.");
      return;
    }
    if (form.password.length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }

    const attempt = ++attemptRef.current;
    setLoading(true);
    try {
      const passwordHash = await hashPassword(form.password);
      if (!isCurrentAttempt(attempt)) return;

      if (mode === "signup") {
        try {
          await signUpWithEmail({
            name: form.name,
            email: form.email,
            passwordHash,
            uid: uuid4(),
          });
        } catch (err) {
          if (err.message?.includes("ALREADY_EXISTS")) {
            if (!isCurrentAttempt(attempt)) return;
            toast.error("An account with this email already exists. Please sign in.");
            setMode("signin");
            return;
          }
          throw err;
        }

        if (!isCurrentAttempt(attempt)) return;
        const dbUser = await convex.query(api.users.getUsers, { email: form.email });
        if (!isCurrentAttempt(attempt)) return;
        if (!dbUser?._id) {
          toast.error("Account creation failed. Please try again.");
          return;
        }
        completeAuth(dbUser, "Account created successfully!");
      } else {
        const result = await convex.query(api.users.signInWithEmail, {
          email: form.email,
          passwordHash,
        });
        if (!isCurrentAttempt(attempt)) return;

        if (result?.error) {
          const errorMessages = {
            NOT_FOUND: "No account found with this email. Please sign up.",
            GOOGLE_ACCOUNT: "This account uses Google OAuth. Please sign in with Google.",
            WRONG_PASSWORD: "Incorrect password. Please try again.",
          };
          toast.error(errorMessages[result.error] || "Sign in failed. Please try again.");
          if (result.error === "NOT_FOUND") setMode("signup");
          return;
        }

        completeAuth(result, "Signed in successfully!");
      }
    } catch (error) {
      if (!isCurrentAttempt(attempt)) return;
      console.error("Auth error:", error);
      toast.error("Something went wrong. Please try again.");
    } finally {
      if (isCurrentAttempt(attempt)) setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        onClick={handleBack}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer self-start"
      >
        <ArrowLeft size={14} /> Back
      </button>
      <h2 className="font-bold text-center text-xl text-foreground">
        {mode === "signin" ? "Sign in with Email" : "Create Account"}
      </h2>
      <p className="text-center text-sm text-muted-foreground">
        {mode === "signin" ? "Enter your email and password" : "Fill in your details to get started"}
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 mt-2">
        {mode === "signup" && (
          <div className="relative">
            <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Full Name"
              value={form.name}
              onChange={handleChange("name")}
              className="pl-10 bg-background text-foreground border-border"
            />
          </div>
        )}

        <div className="relative">
          <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="email"
            placeholder="Email address"
            value={form.email}
            onChange={handleChange("email")}
            className="pl-10 bg-background text-foreground border-border"
          />
        </div>

        <div className="relative">
          <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type={showPassword ? "text" : "password"}
            placeholder="Password (min 6 characters)"
            value={form.password}
            onChange={handleChange("password")}
            className="pl-10 pr-10 bg-background text-foreground border-border"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        <Button type="submit" disabled={loading} className="bg-blue-600 text-white hover:bg-blue-500 mt-1 cursor-pointer">
          {loading ? <Loader2 size={18} className="animate-spin" /> : mode === "signin" ? "Sign In" : "Create Account"}
        </Button>
      </form>

      <div className="text-center mt-1">
        <button
          onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          className="text-sm text-blue-500 hover:text-blue-400 transition-colors cursor-pointer"
        >
          {mode === "signin" ? "Don't have an account? Sign up" : "Already have an account? Sign in"}
        </button>
      </div>

      <p className="text-xs text-muted-foreground text-center">{Lookup?.SIGNIn_AGREEMENT_TEXT}</p>
    </div>
  );
};

export default EmailAuthView;
