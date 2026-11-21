"use client";

import React, { useState } from "react";
import { User } from "../types";
import {
  Users,
  ChevronDown,
  LogOut,
  Shield,
  User as UserIcon,
  Briefcase,
  Network,
  CheckCircle2,
} from "lucide-react";

interface HeaderProps {
  currentUser: User;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onSignOut?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  activeTab,
  onSelectTab,
  onSignOut,
}) => {
  const isAdmin = currentUser.role === "admin";
  const isManager = currentUser.role === "manager";
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);

  return (
    <header className="bg-white/95 backdrop-blur-sm sticky top-0 z-40 border-b border-zinc-200/80 transition-all">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <div className="flex items-center gap-6">
            <div
              className="flex items-center gap-2.5 cursor-pointer"
              onClick={() => onSelectTab("leads")}
            >
              <div className="w-8 h-8 rounded-lg bg-zinc-900 text-white flex items-center justify-center font-bold text-sm">
                AL
              </div>
              <div>
                <span className="font-semibold text-zinc-900 text-sm tracking-tight">
                  AusLeads
                </span>
                <span className="block text-[10px] tracking-wider text-zinc-400 font-medium -mt-0.5">
                  Commercial Registry
                </span>
              </div>
            </div>

            {/* Navigation Tabs - Role-Specific */}
            <nav className="hidden md:flex items-center gap-1 bg-zinc-100 p-1 rounded-lg border border-zinc-200/60">
              {/* Admin: Lead Directory & Track Managers */}
              {isAdmin && (
                <>
                  <button
                    onClick={() => onSelectTab("leads")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === "leads"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Lead Directory
                  </button>

                  <button
                    onClick={() => onSelectTab("track-managers")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "track-managers"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Network className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Track Managers</span>
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-audit")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "admin-audit"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Claimed Leads</span>
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-users")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "admin-users"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-zinc-500" />
                    <span>User Management</span>
                  </button>
                </>
              )}

              {/* Manager: My Assigned Leads & Team */}
              {isManager && (
                <>
                  <button
                    onClick={() => onSelectTab("leads")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "leads"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5 text-zinc-500" />
                    <span>My Assigned Leads</span>
                  </button>

                  <button
                    onClick={() => onSelectTab("manager-team")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "manager-team"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Assigned Team Members</span>
                  </button>
                </>
              )}

              {/* Member: My Assigned Leads & My Claimed Leads */}
              {!isAdmin && !isManager && (
                <>
                  <button
                    onClick={() => onSelectTab("leads")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "leads"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5 text-zinc-500" />
                    <span>My Assigned Leads</span>
                  </button>

                  <button
                    onClick={() => onSelectTab("my-leads")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      activeTab === "my-leads"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500" />
                    <span>My Claimed Leads</span>
                  </button>
                </>
              )}
            </nav>
          </div>

          {/* Right Action: Clean Persona Switcher */}
          <div className="relative">
            <button
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className="flex items-center gap-2.5 p-1 pr-3 rounded-lg bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 transition-colors text-left"
            >
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-7 h-7 rounded-md object-cover border border-zinc-200 shrink-0"
              />
              <div className="hidden sm:block">
                <div className="text-xs font-semibold text-zinc-900 leading-tight">
                  {currentUser.name.split(" ")[0]}
                </div>
                <div className="text-[10px] text-zinc-500 capitalize">
                  {currentUser.role}
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            {/* Authenticated User Profile Menu */}
            {showPersonaMenu && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-zinc-200 p-3 z-50 animate-in fade-in zoom-in-98 duration-100">
                {/* User Details */}
                <div className="flex items-center gap-3 pb-3 border-b border-zinc-100">
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    className="w-10 h-10 rounded-full object-cover border border-zinc-200 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-zinc-900 text-xs truncate">
                      {currentUser.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {currentUser.email}
                    </div>
                  </div>
                </div>

                {/* Role & Permissions Badge */}
                <div className="py-2.5 space-y-2 border-b border-zinc-100">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500 text-[11px]">Account Role:</span>
                    <span className="font-semibold text-zinc-800 capitalize px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/60 text-[11px]">
                      {currentUser.role}
                    </span>
                  </div>

                  {currentUser.teamName && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-500 text-[11px]">Assigned Team:</span>
                      <span className="text-zinc-700 text-[11px] font-medium truncate max-w-[130px]">
                        {currentUser.teamName}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500 text-[11px]">Session Status:</span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Active Secure Session
                    </span>
                  </div>
                </div>

                {/* Sign Out Action */}
                {onSignOut && (
                  <div className="pt-2">
                    <button
                      onClick={() => {
                        setShowPersonaMenu(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5 text-red-500" />
                      <span>Sign Out of AusLeads</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
