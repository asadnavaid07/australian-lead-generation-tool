"use client";

import React, { useState } from "react";
import { Lead, OutreachStatus, User } from "../types";
import { X, CheckCircle2, Phone, Mail, Building, MapPin } from "lucide-react";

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

  const statusOptions: OutreachStatus[] = [
    "New",
    "Contacted",
    "Follow-up",
    "Converted",
    "Not Interested",
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-xl border border-zinc-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-98 duration-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-white border-b border-zinc-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-zinc-900 tracking-tight">
              Mark Lead as Used / Claimed
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Record outreach activity and add to your active pipeline.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 p-1.5 rounded-lg hover:bg-zinc-100 transition-colors"
            title="Close"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-zinc-900">
          {/* Business Summary */}
          <div className="bg-zinc-50/80 rounded-lg p-3.5 border border-zinc-200/80 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-semibold text-zinc-900 text-sm truncate">
                  {lead.business_name}
                </h4>
                <div className="text-xs text-zinc-500 mt-0.5 flex items-center gap-1.5">
                  <MapPin className="w-3 h-3 text-zinc-400 shrink-0" />
                  <span>{lead.suburb}, NSW</span>
                  <span>•</span>
                  <span className="capitalize">{lead.trade}</span>
                </div>
              </div>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-200/70 text-zinc-800 border border-zinc-300/60 shrink-0">
                {lead.tier} Tier
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-200/60 text-xs">
              <div className="truncate">
                <span className="text-zinc-400 font-medium">Decision Maker: </span>
                <span className="text-zinc-700 font-medium">
                  {lead.founder_name || "Direct Office"}
                </span>
              </div>
              <div className="truncate">
                <span className="text-zinc-400 font-medium">Phone: </span>
                <span className="text-zinc-700 font-medium">{lead.phone}</span>
              </div>
            </div>
          </div>

          {/* Quota Deduction Notice */}
          <div className="p-3 bg-zinc-50 rounded-lg border border-zinc-200 text-xs text-zinc-600 leading-relaxed">
            Deducts <strong className="text-zinc-900">1 {lead.tier} lead</strong> from your monthly allowance and excludes this business from duplicate future outreach searches.
          </div>

          {/* Outreach Status Selector */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
              Outreach Stage
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {statusOptions.map((st) => {
                const isSelected = status === st;
                return (
                  <button
                    type="button"
                    key={st}
                    onClick={() => setStatus(st)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium border text-center transition-colors truncate ${
                      isSelected
                        ? "bg-zinc-900 text-white border-zinc-900 shadow-sm"
                        : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50 hover:border-zinc-300"
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Outreach Notes */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
              Outreach Call / Contact Notes
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Spoke directly with managing director, scheduled demo for next Tuesday..."
              className="w-full p-3 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 placeholder:text-zinc-400"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-700 rounded-lg text-xs font-medium border border-zinc-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white shadow-sm transition-colors"
            >
              Confirm & Add to Pipeline
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
