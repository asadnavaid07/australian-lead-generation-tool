"use client";

import React, { useState } from "react";
import { User } from "../types";
import {
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Users,
} from "lucide-react";

interface AuthViewProps {
  onSuccess: (user: User) => void;
  availableUsers?: User[];
}

export const AuthView: React.FC<AuthViewProps> = ({ onSuccess, availableUsers = [] }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload = mode === "login" ? { email, password } : { name, email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || "Authentication failed.");
      }

      if (data.user) {
        // Save session locally
        if (typeof window !== "undefined") {
          localStorage.setItem("ausleads_user", JSON.stringify(data.user));
        }
        onSuccess(data.user);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Something went wrong. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Quick 1-click login for testing accounts
  const handleQuickLogin = async (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword("demo123");
    setMode("login");
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: demoEmail, password: "demo123" }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Authentication failed.");
      }

      if (data.user) {
        if (typeof window !== "undefined") {
          localStorage.setItem("ausleads_user", JSON.stringify(data.user));
        }
        onSuccess(data.user);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Authentication failed.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fc] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 font-sans">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-zinc-900 text-white flex items-center justify-center font-bold text-lg shadow-sm border border-zinc-800">
            AL
          </div>
          <h2 className="text-xl font-bold text-zinc-900 tracking-tight">
            AusLeads Pro
          </h2>
          <p className="text-xs text-zinc-500 max-w-xs">
            Commercial decision-maker discovery engine for Australian small businesses
          </p>
        </div>

        {/* Auth Card */}
        <div className="mt-6 bg-white py-8 px-6 shadow-sm border border-zinc-200/80 rounded-2xl sm:px-10">
          {/* Mode Tabs */}
          <div className="flex rounded-lg bg-zinc-100 p-1 mb-6 border border-zinc-200/60">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${
                mode === "login"
                  ? "bg-white text-zinc-900 shadow-xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${
                mode === "register"
                  ? "bg-white text-zinc-900 shadow-xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Error Notice */}
          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Form */}
          <form className="space-y-4" onSubmit={handleSubmit}>
            {/* Full Name (Create Account Only) */}
            {mode === "register" && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Liam Taylor"
                    className="w-full pl-9 pr-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Email Address */}
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com.au"
                  className="w-full pl-9 pr-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-9 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                >
                  {showPassword ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Member Role Disclaimer for Registration */}
            {mode === "register" && (
              <div className="p-2.5 bg-zinc-50 rounded-lg border border-zinc-200/70 text-[11px] text-zinc-500 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Standard Member Access:</strong> New accounts are given Member access by default. Workspace administrators can assign Manager permissions and team members later.
                </span>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center justify-center gap-2 transition-all disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{mode === "login" ? "Signing In..." : "Creating Account..."}</span>
                </>
              ) : (
                <>
                  <span>{mode === "login" ? "Sign In to Registry" : "Create Member Account"}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Logins Strip */}
          <div className="mt-6 pt-5 border-t border-zinc-100">
            <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              <span>1-Click Demo Testing Accounts</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleQuickLogin("marcus.v@ausleads.com.au")}
                className="p-2 rounded-lg border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 text-left transition-colors"
              >
                <div className="font-semibold text-zinc-900 text-xs">Marcus</div>
                <div className="text-[10px] text-zinc-500 capitalize">Manager</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickLogin("alex@ausleads.com.au")}
                className="p-2 rounded-lg border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 text-left transition-colors"
              >
                <div className="font-semibold text-zinc-900 text-xs">Alex</div>
                <div className="text-[10px] text-zinc-500 capitalize">Admin</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickLogin("sarah.c@tradiescaling.com.au")}
                className="p-2 rounded-lg border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 text-left transition-colors"
              >
                <div className="font-semibold text-zinc-900 text-xs">Sarah</div>
                <div className="text-[10px] text-zinc-500 capitalize">Member</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
