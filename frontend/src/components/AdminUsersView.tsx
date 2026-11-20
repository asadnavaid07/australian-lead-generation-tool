"use client";

import React, { useState } from "react";
import { User, UserRole } from "../types";
import {
  CheckCircle2,
  Ban,
  Search,
  Trash2,
  Shield,
  Briefcase,
  User as UserIcon,
  Clock,
  Check,
  AlertTriangle,
  Loader2,
  Users as UsersIcon,
} from "lucide-react";

interface AdminUsersViewProps {
  users: User[];
  onRefreshUsers: () => void;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  users,
  onRefreshUsers,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Filter users
  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = roleFilter === "all" || u.role === roleFilter;
    const matchesStatus = statusFilter === "all" || u.status === statusFilter;
    return matchesSearch && matchesRole && matchesStatus;
  });

  // Metric counts
  const totalUsers = users.length;
  const pendingCount = users.filter((u) => u.status === "pending").length;
  const activeCount = users.filter((u) => u.status === "active").length;
  const managersCount = users.filter((u) => u.role === "manager").length;

  // Handle Approve user
  const handleApprove = async (userId: string) => {
    setActionLoadingId(userId);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, status: "active" }),
      });
      if (res.ok) {
        onRefreshUsers();
      }
    } catch (e) {
      console.error("Approve user error:", e);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Toggle Status (Active <-> Suspended)
  const handleToggleStatus = async (userId: string, currentStatus: string) => {
    setActionLoadingId(userId);
    const newStatus = currentStatus === "active" ? "suspended" : "active";
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, status: newStatus }),
      });
      if (res.ok) {
        onRefreshUsers();
      }
    } catch (e) {
      console.error("Toggle user status error:", e);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Role change
  const handleChangeRole = async (userId: string, newRole: UserRole) => {
    setActionLoadingId(userId);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role: newRole }),
      });
      if (res.ok) {
        onRefreshUsers();
      }
    } catch (e) {
      console.error("Change user role error:", e);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Delete user
  const handleDelete = async (userId: string) => {
    setActionLoadingId(userId);
    try {
      const res = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (res.ok) {
        setDeleteConfirmId(null);
        onRefreshUsers();
      }
    } catch (e) {
      console.error("Delete user error:", e);
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-6 text-zinc-900 font-sans">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-zinc-900 tracking-tight">
                User Management & Permissions
              </h1>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-zinc-900 text-white">
                Admin Control
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              Review new registrations, approve member accounts, assign manager permissions, and maintain workspace security.
            </p>
          </div>

          {/* Quick Metrics */}
          <div className="flex items-center gap-3">
            <div className="px-3.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200/70 text-center">
              <div className="text-base font-bold text-zinc-900 leading-tight">{totalUsers}</div>
              <div className="text-[10px] text-zinc-400 font-medium">Total Users</div>
            </div>
            {pendingCount > 0 && (
              <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-center">
                <div className="text-base font-bold text-amber-700 leading-tight">{pendingCount}</div>
                <div className="text-[10px] text-amber-600 font-medium">Pending Review</div>
              </div>
            )}
            <div className="px-3.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200/70 text-center">
              <div className="text-base font-bold text-zinc-900 leading-tight">{managersCount}</div>
              <div className="text-[10px] text-zinc-400 font-medium">Managers</div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl p-4 border border-zinc-200/80 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="py-1.5 px-3 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-700 focus:outline-none focus:border-zinc-900 font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Approval</option>
            <option value="active">Active / Approved</option>
            <option value="suspended">Suspended</option>
          </select>

          {/* Role Filter */}
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="py-1.5 px-3 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-700 focus:outline-none focus:border-zinc-900 font-medium"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admins</option>
            <option value="manager">Managers</option>
            <option value="member">Members</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-xs overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              <th className="py-3.5 px-5">User</th>
              <th className="py-3.5 px-4">Role Assignment</th>
              <th className="py-3.5 px-4">Approval Status</th>
              <th className="py-3.5 px-4">Registered Date</th>
              <th className="py-3.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-zinc-400 text-xs">
                  No users found matching your criteria.
                </td>
              </tr>
            ) : (
              filteredUsers.map((u) => {
                const isAdmin = u.role === "admin";
                const isPending = u.status === "pending";
                const isActive = u.status === "active";
                const isSuspended = u.status === "suspended";
                const isSelf = u.id === "usr_daniyal" || u.email.includes("daniyal");
                const isLoading = actionLoadingId === u.id;

                return (
                  <tr key={u.id} className="hover:bg-zinc-50/70 transition-colors">
                    {/* User info */}
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <img
                          src={u.avatar}
                          alt={u.name}
                          className="w-9 h-9 rounded-full object-cover border border-zinc-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-900 text-xs flex items-center gap-1.5">
                            <span>{u.name}</span>
                            {isSelf && (
                              <span className="text-[10px] text-zinc-400 font-normal">(You)</span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">{u.email}</div>
                        </div>
                      </div>
                    </td>

                    {/* Role selector dropdown */}
                    <td className="py-3.5 px-4">
                      {isSelf ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-zinc-900 text-white shadow-2xs">
                          <Shield className="w-3.5 h-3.5" />
                          <span>Admin</span>
                        </span>
                      ) : (
                        <select
                          disabled={isLoading}
                          value={u.role}
                          onChange={(e) => handleChangeRole(u.id, e.target.value as UserRole)}
                          className="py-1 px-2.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-semibold text-zinc-800 focus:outline-none focus:border-zinc-900 capitalize cursor-pointer disabled:opacity-50"
                        >
                          <option value="member">Member</option>
                          <option value="manager">Manager</option>
                          <option value="admin">Admin</option>
                        </select>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-4">
                      {isPending && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                          <Clock className="w-3.5 h-3.5 animate-pulse text-amber-600" />
                          <span>Pending Review</span>
                        </span>
                      )}
                      {isActive && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Active / Approved</span>
                        </span>
                      )}
                      {isSuspended && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-zinc-100 text-zinc-600 border border-zinc-200">
                          <Ban className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Suspended</span>
                        </span>
                      )}
                    </td>

                    {/* Registered Date */}
                    <td className="py-3.5 px-4 text-zinc-500 font-mono text-[11px]">
                      {u.joinedAt || "Recent"}
                    </td>

                    {/* Action Buttons */}
                    <td className="py-3.5 px-5 text-right">
                      {isLoading ? (
                        <div className="flex justify-end pr-2">
                          <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-2">
                          {/* Approve Button (For Pending Accounts) */}
                          {isPending && (
                            <button
                              onClick={() => handleApprove(u.id)}
                              className="px-2.5 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
                              title="Approve User"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                          )}

                          {/* Suspend / Reactivate (Non-admins only) */}
                          {!isSelf && (
                            <button
                              onClick={() => handleToggleStatus(u.id, u.status)}
                              className={`p-1.5 rounded-lg border text-xs transition-colors ${
                                isActive
                                  ? "border-zinc-200 text-zinc-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200"
                                  : "border-emerald-200 text-emerald-600 hover:bg-emerald-50"
                              }`}
                              title={isActive ? "Suspend User" : "Reactivate User"}
                            >
                              {isActive ? (
                                <Ban className="w-3.5 h-3.5" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {/* Delete Button */}
                          {!isSelf && (
                            <>
                              {deleteConfirmId === u.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => handleDelete(u.id)}
                                    className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 rounded-md transition-colors"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => setDeleteConfirmId(u.id)}
                                  className="p-1.5 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-lg border border-transparent hover:border-red-100 transition-colors"
                                  title="Delete User"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
