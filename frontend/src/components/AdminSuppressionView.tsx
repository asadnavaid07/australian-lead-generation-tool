"use client";

import React, { useState } from "react";
import { SuppressionItem } from "../types";
import { Ban, Plus, Trash2, ShieldAlert, CheckCircle2 } from "lucide-react";

interface AdminSuppressionViewProps {
  suppressions: SuppressionItem[];
  onAddSuppression: (item: Omit<SuppressionItem, "id" | "addedAt">) => void;
  onRemoveSuppression: (id: string) => void;
}

export const AdminSuppressionView: React.FC<AdminSuppressionViewProps> = ({
  suppressions,
  onAddSuppression,
  onRemoveSuppression,
}) => {
  const [newVal, setNewVal] = useState("");
  const [newType, setNewType] = useState<"email" | "domain" | "phone">("domain");
  const [newReason, setNewReason] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVal.trim()) return;
    onAddSuppression({
      type: newType,
      value: newVal.trim(),
      reason: newReason.trim() || "Manual opt-out / DNCR compliance",
    });
    setNewVal("");
    setNewReason("");
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">Spam Act 2003 Suppression Registry</h2>
              <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded">
                Automatic Pipeline Enforcement
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Global do-not-contact list. Any business, domain, or email added here is automatically filtered out before reaching user directories.
            </p>
          </div>
        </div>
      </div>

      {/* Add New Suppression Card */}
      <form onSubmit={handleAdd} className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 space-y-3">
        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-blue-600" />
          <span>Add Domain, Email, or Phone to Global Suppression</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as any)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="domain">Domain (e.g. acme.com.au)</option>
              <option value="email">Email (e.g. optout@trade.com)</option>
              <option value="phone">Phone (e.g. +61299990000)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <input
              type="text"
              placeholder="Value to suppress (e.g. do-not-contact.com.au)..."
              value={newVal}
              onChange={(e) => setNewVal(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              required
            />
          </div>

          <div>
            <button
              type="submit"
              className="w-full py-2 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all shadow-xs"
            >
              Add to Suppression
            </button>
          </div>
        </div>
      </form>

      {/* Suppression List Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th className="py-3.5 px-4">Identifier Type</th>
              <th className="py-3.5 px-4">Suppressed Target</th>
              <th className="py-3.5 px-4">Compliance Reason</th>
              <th className="py-3.5 px-4">Added Date</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {suppressions.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="py-3.5 px-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                    {s.type}
                  </span>
                </td>
                <td className="py-3.5 px-4 font-mono text-xs font-bold text-slate-900">{s.value}</td>
                <td className="py-3.5 px-4 text-xs text-slate-600">{s.reason}</td>
                <td className="py-3.5 px-4 text-xs text-slate-400 font-mono">{s.addedAt}</td>
                <td className="py-3.5 px-4 text-right">
                  <button
                    onClick={() => onRemoveSuppression(s.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                    title="Remove from suppression"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
