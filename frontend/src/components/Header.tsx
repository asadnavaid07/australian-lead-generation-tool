"use client";

import React, { useState } from "react";
import { User } from "../types";
import {
  ShieldCheck,
  UserCheck,
  Building2,
  LayoutDashboard,
  Users,
  History,
  Bot,
  Ban,
  ChevronDown,
  Check,
} from "lucide-react";

interface HeaderProps {
  currentUser: User;
  onSwitchUser: (user: User) => void;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  allUsers: User[];
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onSwitchUser,
  activeTab,
  onSelectTab,
  allUsers,
}) => {
  const isAdmin = currentUser.role === "admin";
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);

  return (
    <header className="bg-white/90 backdrop-blur-md sticky top-0 z-40 border-b border-slate-100 transition-all">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          {/* Logo & Brand (AR Shakir inspired: bold, clean, modern) */}
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-2.5 cursor-pointer" onClick={() => onSelectTab("leads")}>
              <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-black text-lg shadow-md shadow-indigo-500/20">
                A
              </div>
              <div>
                <span className="font-extrabold text-slate-900 text-lg tracking-tight">
                  AusLeads<span className="text-indigo-600">.</span>
                </span>
                <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-bold -mt-1">
                  Tradie Intelligence
                </span>
              </div>
            </div>

            {/* Navigation Tabs (Financy / AR Shakir clean links) */}
            <nav className="hidden md:flex items-center gap-1 bg-slate-50/80 p-1 rounded-2xl border border-slate-100">
              <button
                onClick={() => onSelectTab("leads")}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeTab === "leads"
                    ? "bg-white text-indigo-600 shadow-xs"
                    : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                }`}
              >
                Lead Directory
              </button>

              {!isAdmin && (
                <button
                  onClick={() => onSelectTab("my-leads")}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    activeTab === "my-leads"
                      ? "bg-white text-indigo-600 shadow-xs"
                      : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                  }`}
                >
                  My Used Leads
                </button>
              )}

              {isAdmin && (
                <>
                  <button
                    onClick={() => onSelectTab("admin-users")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      activeTab === "admin-users"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                    }`}
                  >
                    Team & Quotas
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-audit")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      activeTab === "admin-audit"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                    }`}
                  >
                    Usage Audit
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-scraper")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      activeTab === "admin-scraper"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                    }`}
                  >
                    Scraper Console
                  </button>

                  <button
                    onClick={() => onSelectTab("admin-suppression")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      activeTab === "admin-suppression"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/50"
                    }`}
                  >
                    Suppression
                  </button>
                </>
              )}
            </nav>
          </div>

          {/* Right Action: Clean Persona Switcher & Profile (No ugly black bar!) */}
          <div className="relative">
            <button
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className="flex items-center gap-3 p-1.5 pr-3.5 rounded-full bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition-all text-left"
            >
              <div className="w-8 h-8 rounded-full overflow-hidden border border-white shadow-xs shrink-0">
                <img src={currentUser.avatar} alt={currentUser.name} className="w-full h-full object-cover" />
              </div>
              <div className="hidden sm:block">
                <div className="text-xs font-bold text-slate-800 leading-tight">
                  {currentUser.name.split(" ")[0]}
                </div>
                <div className="text-[10px] text-slate-400 capitalize font-medium">
                  {currentUser.role}
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {/* Persona Dropdown Menu */}
            {showPersonaMenu && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-100 p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-2 border-b border-slate-50 mb-1">
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Switch Testing Persona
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
                        className={`w-full flex items-center justify-between p-2 rounded-xl text-xs font-medium transition-all ${
                          isSelected
                            ? "bg-indigo-50 text-indigo-700 font-bold"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <img src={u.avatar} alt={u.name} className="w-7 h-7 rounded-full object-cover" />
                          <div className="text-left">
                            <div className="leading-tight">{u.name}</div>
                            <div className="text-[10px] text-slate-400 capitalize">{u.role}</div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-indigo-600" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
