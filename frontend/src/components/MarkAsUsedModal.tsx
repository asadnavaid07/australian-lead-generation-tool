"use client";

import React, { useState } from "react";
import { Lead, OutreachStatus, User } from "../types";
import { X, CheckCircle2, AlertCircle, Phone, Mail, Building2 } from "lucide-react";

interface MarkAsUsedModalProps {
  lead: Lead | null;
  currentUser: User;
  onClose: () => void;
  onConfirm: (leadId: number, status: OutreachStatus, notes: string) => void;
}

export const MarkAsUsedModal: React.FC<MarkAsUsedModalProps> = ({
  lead,
  currentUser,
  onClose,
  onConfirm,
}) => {
  const [status, setStatus] = useState<OutreachStatus>("Contacted");
  const [notes, setNotes] = useState("");

  if (!lead) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(lead.id, status, notes);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center font-bold">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Mark Lead as Used / Claimed</h3>
              <p className="text-xs text-slate-500">Record outreach activity into your personal pipeline</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Target Business Summary */}
          <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">{lead.business_name}</h4>
                <div className="text-xs text-slate-500 mt-0.5">
                  {lead.suburb}, NSW • {lead.trade}
                </div>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                {lead.tier} Tier Lead
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-slate-200 text-xs">
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="font-semibold text-slate-500">Target:</span>
                <span className="truncate">{lead.founder_name || "General Office"}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="font-semibold text-slate-500">Phone:</span>
                <span>{lead.phone}</span>
              </div>
            </div>
          </div>

          {/* Quota Deduction Notice */}
          <div className="flex items-center gap-2 p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl text-xs text-blue-800">
            <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              Marking as used will deduct <strong>1 {lead.tier} lead</strong> from your monthly allowance and permanently exclude this business from your future database searches.
            </span>
          </div>

          {/* Outreach Status Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Outreach Interaction Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["Contacted", "Follow-up", "Converted", "Not Interested", "New"] as OutreachStatus[]).map((st) => (
                <button
                  type="button"
                  key={st}
                  onClick={() => setStatus(st)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-all text-center ${
                    status === st
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Outreach Notes */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Outreach Call / Email Notes
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Spoke to Jack on mobile, booked a follow-up demo for next Wednesday..."
              className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-all"
            >
              Confirm & Move to My Pipeline
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
