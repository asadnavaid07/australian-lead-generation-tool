"use client";

import React from "react";
import { User } from "../types";
import { RotateCcw } from "lucide-react";

interface UserQuotaCardProps {
  user: User;
  onResetQuota?: () => void;
}

export const UserQuotaCard: React.FC<UserQuotaCardProps> = ({ user, onResetQuota }) => {
  const isAdmin = user.role === "admin";

  if (isAdmin) {
    return (
      <div className="mb-8">
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <span className="text-[11px] font-extrabold uppercase tracking-widest text-indigo-600">
              Admin Platform Overview
            </span>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Unlimited Discovery Console
            </h2>
            <p className="text-sm text-slate-500 max-w-xl">
              Zero discovery restrictions. You have full visibility across all 208+ NSW business records and real-time scraper controls.
            </p>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="bg-slate-50 rounded-2xl p-4 text-center border border-slate-100 min-w-[100px]">
              <div className="text-2xl font-black text-slate-900">208</div>
              <div className="text-[11px] text-slate-400 font-medium mt-0.5">Total Leads</div>
            </div>
            <div className="bg-slate-50 rounded-2xl p-4 text-center border border-slate-100 min-w-[100px]">
              <div className="text-2xl font-black text-emerald-600">202</div>
              <div className="text-[11px] text-slate-400 font-medium mt-0.5">Active ABNs</div>
            </div>
            <div className="bg-slate-50 rounded-2xl p-4 text-center border border-slate-100 min-w-[100px]">
              <div className="text-2xl font-black text-indigo-600">38</div>
              <div className="text-[11px] text-slate-400 font-medium mt-0.5">Real Owners</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Member View: Unified Horizontal Discovery Balance Strip (Stripe / Linear Inspired - No Clunky Boxes)
  const lowRem = Math.max(0, user.quota.low.total - user.quota.low.used);
  const stdRem = Math.max(0, user.quota.standard.total - user.quota.standard.used);
  const premRem = Math.max(0, user.quota.premium.total - user.quota.premium.used);

  const totalQuota = user.quota.premium.total + user.quota.standard.total + user.quota.low.total;
  const totalRem = premRem + stdRem + lowRem;

  const premPercent = totalQuota > 0 ? (premRem / totalQuota) * 100 : 0;
  const stdPercent = totalQuota > 0 ? (stdRem / totalQuota) * 100 : 0;
  const lowPercent = totalQuota > 0 ? (lowRem / totalQuota) * 100 : 0;

  return (
    <div className="mb-8">
      <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-100 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        {/* Left Side: Summary & Segmented Progress Bar */}
        <div className="space-y-2.5 lg:max-w-sm">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
            <span className="text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
              Monthly Discovery Allowance
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-slate-900 tracking-tight">
              {totalRem}
            </span>
            <span className="text-xs font-bold text-slate-400">
              / {totalQuota} leads available this cycle
            </span>
          </div>

          {/* Integrated Multi-tier Meter Strip */}
          <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex gap-0.5 p-0.5">
            <div
              style={{ width: `${premPercent}%` }}
              className="bg-amber-500 h-full rounded-l-full transition-all duration-300"
              title={`Premium: ${premRem} available`}
            />
            <div
              style={{ width: `${stdPercent}%` }}
              className="bg-indigo-600 h-full transition-all duration-300"
              title={`Standard: ${stdRem} available`}
            />
            <div
              style={{ width: `${lowPercent}%` }}
              className="bg-slate-400 h-full rounded-r-full transition-all duration-300"
              title={`Low: ${lowRem} available`}
            />
          </div>
        </div>

        {/* Right Side: 3 Sleek Metric Columns (Separated by Vertical Dividers, No Bulky Boxes) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-6 sm:gap-8 justify-between lg:justify-end">
          {/* Metric 1: Premium Owners */}
          <div className="flex items-center gap-3">
            <div className="w-1.5 h-11 rounded-full bg-amber-500 shrink-0" />
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black text-slate-900">{premRem}</span>
                <span className="text-[11px] font-bold text-slate-400">/ {user.quota.premium.total}</span>
              </div>
              <div className="text-xs font-bold text-slate-800">Premium Owners</div>
              <div className="text-[11px] text-amber-700 font-medium">{user.quota.premium.used} used</div>
            </div>
          </div>

          <div className="hidden sm:block w-px h-10 bg-slate-100 shrink-0" />

          {/* Metric 2: Standard Leads */}
          <div className="flex items-center gap-3">
            <div className="w-1.5 h-11 rounded-full bg-indigo-600 shrink-0" />
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black text-slate-900">{stdRem}</span>
                <span className="text-[11px] font-bold text-slate-400">/ {user.quota.standard.total}</span>
              </div>
              <div className="text-xs font-bold text-slate-800">Standard Leads</div>
              <div className="text-[11px] text-indigo-700 font-medium">{user.quota.standard.used} used</div>
            </div>
          </div>

          <div className="hidden sm:block w-px h-10 bg-slate-100 shrink-0" />

          {/* Metric 3: Low / Directory */}
          <div className="flex items-center gap-3">
            <div className="w-1.5 h-11 rounded-full bg-slate-400 shrink-0" />
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black text-slate-900">{lowRem}</span>
                <span className="text-[11px] font-bold text-slate-400">/ {user.quota.low.total}</span>
              </div>
              <div className="text-xs font-bold text-slate-800">Directory Leads</div>
              <div className="text-[11px] text-slate-400 font-medium">{user.quota.low.used} used</div>
            </div>
          </div>

          {/* Reset Action */}
          {onResetQuota && (
            <button
              onClick={onResetQuota}
              className="p-2.5 hover:bg-slate-50 text-slate-400 hover:text-slate-700 rounded-xl transition-all border border-transparent hover:border-slate-200 shrink-0 cursor-pointer"
              title="Reset allowance back to full quota"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
