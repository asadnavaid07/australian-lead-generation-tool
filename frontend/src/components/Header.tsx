"use client";

import React, { useState } from "react";
import { User } from "../types";
import {
  Users,
  ChevronDown,
  Check,
  LogOut,
} from "lucide-react";

interface HeaderProps {
  currentUser: User;
  onSwitchUser: (user: User) => void;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  allUsers: User[];
  onSignOut?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onSwitchUser,
  activeTab,
  onSelectTab,
  allUsers,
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
              onClick={() => onSelectTab(isManager ? "manager-team" : "leads")}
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
              {/* Member & Admin: Lead Directory */}
              {!isManager && (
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
              )}

              {/* Member Only: My Claimed Leads */}
              {!isAdmin && !isManager && (
                <button
                  onClick={() => onSelectTab("my-leads")}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "my-leads"
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  My Claimed Leads
                </button>
              )}

              {/* Manager Only: Assigned Team Members Tab */}
              {isManager && (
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
              )}

              {/* Admin Tabs */}
              {isAdmin && (
                <>
                  <button
                    onClick={() => onSelectTab("admin-users")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === "admin-users"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Team & Quotas
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-audit")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === "admin-audit"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Usage Audit
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-scraper")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === "admin-scraper"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Scraper Console
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-suppression")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === "admin-suppression"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Suppression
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

            {/* Persona Dropdown Menu */}
            {showPersonaMenu && (
              <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-xl border border-zinc-200 p-2 z-50">
                <div className="px-3 py-2 border-b border-zinc-100 mb-1">
                  <div className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                    Switch Testing Persona
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Switch between Admin, Manager, and Rep perspectives
                  </div>
                </div>

                <div className="space-y-1">
                  {allUsers.map((u) => {
                    const isSelected = u.id === currentUser.id;
                    return (
                      <button
                        key={u.id}
                        onClick={() => {
                          onSwitchUser(u);
                          setShowPersonaMenu(false);
                        }}
                        className={`w-full flex items-center justify-between p-2 rounded-lg text-xs transition-colors ${
                          isSelected
                            ? "bg-zinc-100 text-zinc-900 font-semibold"
                            : "text-zinc-700 hover:bg-zinc-50 font-normal"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={u.avatar}
                            alt={u.name}
                            className="w-7 h-7 rounded-md object-cover shrink-0 border border-zinc-200"
                          />
                          <div className="text-left">
                            <div className="leading-tight text-zinc-900 font-medium">{u.name}</div>
                            <div className="text-[10px] text-zinc-500 capitalize">
                              {u.role === "manager" ? "Manager" : u.role}
                              {u.teamName && ` • ${u.teamName.split(" ")[0]}`}
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-zinc-900 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {/* Sign Out Action */}
                {onSignOut && (
                  <div className="pt-2 mt-2 border-t border-zinc-100">
                    <button
                      onClick={() => {
                        setShowPersonaMenu(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5 text-red-500" />
                      <span>Sign Out</span>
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
