"use client";

import React, { useState } from "react";
import { User } from "../types";
import { CheckCircle2, Ban, RotateCcw, Search } from "lucide-react";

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
    <div className="space-y-6 text-zinc-900">
      {/* Top Banner */}
      <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
                User, Manager & Quota Hierarchy
              </h2>
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                Admin
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              Configure team managers and sales representative accounts. Managers supervise allocated teams within defined discovery allowances.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search user or email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">Role & Team</th>
              <th className="py-3 px-4">Low Leads</th>
              <th className="py-3 px-4">Standard Leads</th>
              <th className="py-3 px-4">Premium Leads</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filteredUsers.map((u) => {
              const isAdmin = u.role === "admin";
              const isManager = u.role === "manager";

              return (
                <tr key={u.id} className="hover:bg-zinc-50/70 transition-colors">
                  {/* User info */}
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={u.avatar}
                        alt={u.name}
                        className="w-8 h-8 rounded-full object-cover border border-zinc-200"
                      />
                      <div>
                        <div className="font-semibold text-zinc-900 text-xs">{u.name}</div>
                        <div className="text-[11px] text-zinc-500">{u.email}</div>
                      </div>
                    </div>
                  </td>

                  {/* Role */}
                  <td className="py-3 px-4">
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200 inline-block capitalize">
                      {isAdmin ? "Admin" : isManager ? "Manager" : "Sales Representative"}
                    </span>
                    {u.teamName && (
                      <div className="text-[11px] text-zinc-400 mt-0.5">{u.teamName}</div>
                    )}
                  </td>

                  {/* Low Quota */}
                  <td className="py-3 px-4">
                    {isAdmin ? (
                      <span className="text-xs text-zinc-400 font-mono">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          {u.quota.low.used} / {u.quota.low.total}
                        </div>
                        <div className="w-20 bg-zinc-100 rounded-full h-1 mt-1 overflow-hidden">
                          <div
                            className="bg-zinc-700 h-1 rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                (u.quota.low.used / u.quota.low.total) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Standard Quota */}
                  <td className="py-3 px-4">
                    {isAdmin ? (
                      <span className="text-xs text-zinc-400 font-mono">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          {u.quota.standard.used} / {u.quota.standard.total}
                        </div>
                        <div className="w-20 bg-zinc-100 rounded-full h-1 mt-1 overflow-hidden">
                          <div
                            className="bg-zinc-700 h-1 rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                (u.quota.standard.used / u.quota.standard.total) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Premium Quota */}
                  <td className="py-3 px-4">
                    {isAdmin ? (
                      <span className="text-xs text-zinc-400 font-mono">∞ Unlimited</span>
                    ) : (
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          {u.quota.premium.used} / {u.quota.premium.total}
                        </div>
                        <div className="w-20 bg-zinc-100 rounded-full h-1 mt-1 overflow-hidden">
                          <div
                            className="bg-zinc-700 h-1 rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                (u.quota.premium.used / u.quota.premium.total) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Status */}
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                        u.status === "active"
                          ? "bg-zinc-100 text-zinc-800 border-zinc-200"
                          : "bg-zinc-200 text-zinc-600 border-zinc-300"
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3 text-zinc-500" />
                      <span className="capitalize">{u.status}</span>
                    </span>
                  </td>

                  {/* Actions */}
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {!isAdmin && (
                        <>
                          <button
                            onClick={() => onResetQuota(u.id)}
                            className="p-1.5 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-md transition-colors"
                            title="Reset Quota"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onToggleStatus(u.id)}
                            className="p-1.5 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-md transition-colors"
                            title={u.status === "active" ? "Deactivate" : "Activate"}
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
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
