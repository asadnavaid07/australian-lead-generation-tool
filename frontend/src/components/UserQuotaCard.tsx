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
  const isManager = user.role === "manager";

  if (isAdmin) {
    return (
      <div className="mb-6">
        <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Admin Platform Overview
            </span>
            <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
              Unlimited Discovery Console
            </h2>
            <p className="text-xs text-zinc-500 max-w-xl">
              Zero discovery restrictions. Full visibility across all 208+ NSW business records and real-time scraper controls.
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto">
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">208</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Total Leads</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">202</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Active ABNs</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">38</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Real Owners</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isManager) {
    const lowRem = Math.max(0, user.quota.low.total - user.quota.low.used);
    const stdRem = Math.max(0, user.quota.standard.total - user.quota.standard.used);
    const premRem = Math.max(0, user.quota.premium.total - user.quota.premium.used);
    const totalRem = premRem + stdRem + lowRem;

    return (
      <div className="mb-6">
        <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-md">
                Team Allocation Pool
              </span>
              <span className="text-xs text-zinc-400">
                • {user.teamName || "Commercial Sales Team"}
              </span>
            </div>
            <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
              {totalRem} Leads in Team Reserve
            </h2>
            <p className="text-xs text-zinc-500 max-w-xl">
              Central team token balance available for distribution to assigned representatives.
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto">
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">{lowRem}</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Low Leads</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">{stdRem}</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Standard</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2 text-center border border-zinc-200/80 min-w-[90px]">
              <div className="text-lg font-semibold text-zinc-900">{premRem}</div>
              <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Premium</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Member View
  const lowRem = Math.max(0, user.quota.low.total - user.quota.low.used);
  const stdRem = Math.max(0, user.quota.standard.total - user.quota.standard.used);
  const premRem = Math.max(0, user.quota.premium.total - user.quota.premium.used);

  const totalQuota = user.quota.premium.total + user.quota.standard.total + user.quota.low.total;
  const totalRem = premRem + stdRem + lowRem;
  const usedTotal = totalQuota - totalRem;
  const percentUsed = totalQuota > 0 ? Math.min(100, Math.round((usedTotal / totalQuota) * 100)) : 0;

  return (
    <div className="mb-6">
      <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {/* Left Side: Summary & Progress Bar */}
        <div className="space-y-2 lg:max-w-md">
          <div className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
            Monthly Discovery Allowance
          </div>

          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-zinc-900 tracking-tight">
              {totalRem}
            </span>
            <span className="text-xs text-zinc-500">
              / {totalQuota} leads available this cycle ({percentUsed}% used)
            </span>
          </div>

          {/* Neutral Progress Bar */}
          <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden">
            <div
              style={{ width: `${percentUsed}%` }}
              className="bg-zinc-800 h-full rounded-full transition-all duration-300"
            />
          </div>

          <p className="text-[11px] text-zinc-400">
            Resets on 1st of every month • Unused tokens do not roll over
          </p>
        </div>

        {/* Right Side: Clean Neutral Breakdown */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Low Tier */}
          <div className="bg-zinc-50 p-2.5 px-3.5 rounded-lg border border-zinc-200/80 text-center min-w-[85px]">
            <div className="text-sm font-semibold text-zinc-900">{lowRem}</div>
            <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Low Tier</div>
          </div>

          {/* Standard Tier */}
          <div className="bg-zinc-50 p-2.5 px-3.5 rounded-lg border border-zinc-200/80 text-center min-w-[85px]">
            <div className="text-sm font-semibold text-zinc-900">{stdRem}</div>
            <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Standard</div>
          </div>

          {/* Premium Tier */}
          <div className="bg-zinc-50 p-2.5 px-3.5 rounded-lg border border-zinc-200/80 text-center min-w-[85px]">
            <div className="text-sm font-semibold text-zinc-900">{premRem}</div>
            <div className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">Premium</div>
          </div>

          {/* Reset Demo Button */}
          {onResetQuota && (
            <button
              onClick={onResetQuota}
              className="p-2.5 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg border border-zinc-200 transition-colors shrink-0"
              title="Reset Demo Quota Balance"
              aria-label="Reset Demo Quota Balance"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
