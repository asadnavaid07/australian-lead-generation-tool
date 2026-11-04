"use client";

import React, { useState } from "react";
import { User } from "../types";
import { Users, UserPlus, Shield, CheckCircle2, Ban, RotateCcw, Award, Zap, Building } from "lucide-react";

interface AdminUsersViewProps {
  users: User[];
  onToggleStatus: (userId: string) => void;
  onResetQuota: (userId: string) => void;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  users,
  onToggleStatus,
  onResetQuota,
}) => {
  const [searchTerm, setSearchTerm] = useState("");

  const filteredUsers = users.filter(
    (u) =>
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">User & Quota Management</h2>
              <span className="text-xs bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded">
                Admin Exclusive
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Monitor team member allocations. Non-admin users are strictly throttled to <strong>50 Low, 10 Standard, and 5 Premium</strong> leads per month.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Search team member..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th className="py-3.5 px-4">User</th>
              <th className="py-3.5 px-4">Role</th>
              <th className="py-3.5 px-4">Low Leads (Max 50)</th>
              <th className="py-3.5 px-4">Standard Leads (Max 10)</th>
              <th className="py-3.5 px-4">Premium Leads (Max 5)</th>
              <th className="py-3.5 px-4">Account Status</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredUsers.map((u) => {
              const isAdmin = u.role === "admin";
              return (
                <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                  {/* User info */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <img src={u.avatar} alt={u.name} className="w-9 h-9 rounded-full object-cover border border-slate-200" />
                      <div>
                        <div className="font-bold text-slate-900 text-xs">{u.name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </div>
                    </div>
                  </td>

                  {/* Role */}
                  <td className="py-3.5 px-4">
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                        isAdmin
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }`}
                    >
                      {isAdmin ? "Admin (Unlimited)" : "Sales Member"}
                    </span>
                  </td>

                  {/* Low Quota */}
                  <td className="py-3.5 px-4">
                    {isAdmin ? (
                      <span className="text-xs font-bold text-slate-400">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          {u.quota.low.used} / {u.quota.low.total}
                        </div>
                        <div className="w-24 bg-slate-100 rounded-full h-1.5 mt-1 overflow-hidden">
                          <div
                            className="bg-slate-700 h-1.5 rounded-full"
                            style={{ width: `${Math.min(100, (u.quota.low.used / u.quota.low.total) * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Standard Quota */}
                  <td className="py-3.5 px-4">
                    {isAdmin ? (
                      <span className="text-xs font-bold text-slate-400">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          {u.quota.standard.used} / {u.quota.standard.total}
                        </div>
                        <div className="w-24 bg-slate-100 rounded-full h-1.5 mt-1 overflow-hidden">
                          <div
                            className="bg-blue-600 h-1.5 rounded-full"
                            style={{ width: `${Math.min(100, (u.quota.standard.used / u.quota.standard.total) * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Premium Quota */}
                  <td className="py-3.5 px-4">
                    {isAdmin ? (
                      <span className="text-xs font-bold text-slate-400">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          {u.quota.premium.used} / {u.quota.premium.total}
                        </div>
                        <div className="w-24 bg-slate-100 rounded-full h-1.5 mt-1 overflow-hidden">
                          <div
                            className="bg-amber-500 h-1.5 rounded-full"
                            style={{ width: `${Math.min(100, (u.quota.premium.used / u.quota.premium.total) * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Status */}
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full ${
                        u.status === "active"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-rose-50 text-rose-700 border border-rose-200"
                      }`}
                    >
                      {u.status === "active" ? <CheckCircle2 className="w-3 h-3" /> : <Ban className="w-3 h-3" />}
                      <span className="capitalize">{u.status}</span>
                    </span>
                  </td>

                  {/* Actions */}
                  <td className="py-3.5 px-4 text-right">
                    {!isAdmin && (
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => onResetQuota(u.id)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition-colors flex items-center gap-1"
                          title="Reset monthly usage to 0"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>

                        <button
                          onClick={() => onToggleStatus(u.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            u.status === "active"
                              ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                              : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {u.status === "active" ? "Suspend" : "Activate"}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
