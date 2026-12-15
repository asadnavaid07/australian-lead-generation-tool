"use client";

import React, { useEffect } from "react";
import { Lead, User, LeadNote } from "../types";
import { FacebookScraperBadge } from "./FacebookScraperBadge";
import {
  X,
  UserCheck,
  Phone,
  Mail,
  Globe,
  MapPin,
  MessageSquare,
  Clock,
  Building,
} from "lucide-react";

interface BusinessDetailModalProps {
  lead: Lead | null;
  isUsed: boolean;
  currentUser?: User;
  notes?: LeadNote[];
  onOpenNotes?: (lead: Lead) => void;
  onClose: () => void;
  onMarkAsUsed: (lead: Lead) => void;
}

export const BusinessDetailModal: React.FC<BusinessDetailModalProps> = ({
  lead,
  isUsed,
  currentUser,
  notes = [],
  onOpenNotes,
  onClose,
  onMarkAsUsed,
}) => {
  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (!lead) return null;

  const leadNotes = notes.filter((n) => n.leadId === lead.id);
  const myNote = currentUser ? leadNotes.find((n) => n.userId === currentUser.id) : null;
  const isPrivileged = currentUser?.role === "admin" || currentUser?.role === "manager";

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative bg-white w-full max-w-lg rounded-xl shadow-xl border border-zinc-200 flex flex-col max-h-[88vh] my-auto overflow-hidden animate-in fade-in zoom-in-98 duration-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 bg-white border-b border-zinc-100 flex items-start justify-between shrink-0">
          <div className="pr-4 min-w-0">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200/80 px-2 py-0.5 rounded-md capitalize">
                {lead.trade}
              </span>
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200/80 px-2 py-0.5 rounded-md">
                {lead.tier} Lead
              </span>
              <FacebookScraperBadge lead={lead} />
            </div>
            <h3 className="text-lg font-semibold text-zinc-900 tracking-tight break-words">
              {lead.business_name}
            </h3>
            <div className="flex items-center gap-1.5 text-xs text-zinc-500 mt-0.5 truncate">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">{lead.address || `${lead.suburb}, NSW ${lead.postcode || ""}`}</span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 p-1.5 rounded-lg hover:bg-zinc-100 transition-colors shrink-0"
            title="Close"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-zinc-900">
          {/* Decision Maker Card */}
          <div className="bg-zinc-50/80 p-4 rounded-lg border border-zinc-200/80 space-y-1">
            <div className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span>Direct Decision Maker / Owner</span>
            </div>
            {lead.founder_name ? (
              <div>
                <div className="text-sm font-semibold text-zinc-900">{lead.founder_name}</div>
                <div className="text-xs text-zinc-600 mt-0.5">{lead.founder_role || "Owner & Licensed Operator"}</div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-medium text-zinc-700">General Front-Desk / Office</div>
                <p className="text-[11px] text-zinc-500 mt-0.5">Individual owner not indexed in public records. Direct calls will route to office dispatch.</p>
              </div>
            )}
          </div>

          {/* Assigned Manager Status */}
          <div className="bg-zinc-50/80 p-3 rounded-lg border border-zinc-200/80 flex items-center justify-between text-xs">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Assigned Manager
            </span>
            <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
              {lead.assigned_manager_name ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 bg-purple-50 border border-purple-200/80 px-2.5 py-0.5 rounded-full">
                  <UserCheck className="w-3 h-3 text-purple-600" />
                  <span>{lead.assigned_manager_name}</span>
                </span>
              ) : (
                <span className="text-zinc-400 font-normal italic">Unassigned (Admin only)</span>
              )}
            </span>
          </div>

          {/* Contact Details */}
          <div className="space-y-2.5">
            <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">Contact Channels</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="bg-white p-3 rounded-lg border border-zinc-200/80 flex items-center gap-3">
                <div className="w-7 h-7 rounded-md bg-zinc-100 text-zinc-600 flex items-center justify-center shrink-0">
                  <Phone className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] text-zinc-400 font-medium">Telephone</div>
                  <div className="font-semibold text-zinc-900 truncate">{lead.phone}</div>
                </div>
              </div>

              {lead.email_published ? (
                <div className="bg-white p-3 rounded-lg border border-zinc-200/80 flex items-center gap-3">
                  <div className="w-7 h-7 rounded-md bg-zinc-100 text-zinc-600 flex items-center justify-center shrink-0">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-zinc-400 font-medium">Published Email</div>
                    <div className="font-semibold text-zinc-900 truncate">{lead.email_published}</div>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-50/60 p-3 rounded-lg border border-dashed border-zinc-200 flex items-center gap-3">
                  <div className="w-7 h-7 rounded-md bg-zinc-100 text-zinc-400 flex items-center justify-center shrink-0">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400 font-medium">Email Status</div>
                    <div className="text-xs text-zinc-500 italic">Web contact form only</div>
                  </div>
                </div>
              )}
            </div>

            {lead.website && (
              <a
                href={lead.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-zinc-700 hover:text-zinc-950 font-medium underline underline-offset-4 pt-0.5"
              >
                <Globe className="w-3.5 h-3.5 text-zinc-500" />
                <span>Visit Company Website</span>
              </a>
            )}
          </div>

          {/* Business Entity Structure */}
          <div className="space-y-2 pt-2 border-t border-zinc-100">
            <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">Business Verification</h4>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <div className="text-[10px] text-zinc-500 font-medium">Official ABN</div>
                <div className="font-mono font-semibold text-zinc-900 mt-0.5">{lead.abn || "Pending"}</div>
              </div>
              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <div className="text-[10px] text-zinc-500 font-medium">Entity Type</div>
                <div className="font-semibold text-zinc-900 capitalize mt-0.5 truncate">{lead.entity_type}</div>
              </div>
            </div>
          </div>

          {/* Notes & Feedback Section: Members only see their own note */}
          <div className="space-y-2 pt-2 border-t border-zinc-100">
            <div className="flex items-center justify-between">
              <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                {isPrivileged ? `Team Assessments (${leadNotes.length})` : "Your Note"}
              </h4>
              {onOpenNotes && (
                <button
                  type="button"
                  onClick={() => onOpenNotes(lead)}
                  className="text-xs font-medium text-zinc-900 hover:text-black underline underline-offset-4 flex items-center gap-1"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-zinc-500" />
                  <span>{myNote ? "Edit Your Note" : "Add Note"}</span>
                </button>
              )}
            </div>

            {!isPrivileged ? (
              myNote ? (
                <div className="bg-white p-3 rounded-lg border border-zinc-200 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">Your Assessment</span>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200">
                      {myNote.qualityTag}
                    </span>
                  </div>
                  <p className="text-zinc-600 line-clamp-2 leading-relaxed">{myNote.content}</p>
                </div>
              ) : (
                <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/70 text-xs text-zinc-500 flex items-center justify-between">
                  <span>No note recorded by you yet.</span>
                  {onOpenNotes && (
                    <button
                      type="button"
                      onClick={() => onOpenNotes(lead)}
                      className="text-zinc-900 font-medium hover:underline"
                    >
                      Add note
                    </button>
                  )}
                </div>
              )
            ) : (
              leadNotes.length === 0 ? (
                <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/70 text-xs text-zinc-500 flex items-center justify-between">
                  <span>No team notes logged yet.</span>
                  {onOpenNotes && (
                    <button
                      type="button"
                      onClick={() => onOpenNotes(lead)}
                      className="text-zinc-900 font-medium hover:underline"
                    >
                      Add note
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {leadNotes.slice(0, 2).map((note) => (
                    <div
                      key={note.id}
                      className="bg-white p-3 rounded-lg border border-zinc-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-900">{note.userName}</span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200">
                          {note.qualityTag}
                        </span>
                      </div>
                      <p className="text-zinc-600 line-clamp-2 leading-relaxed">{note.content}</p>
                    </div>
                  ))}
                  {leadNotes.length > 2 && onOpenNotes && (
                    <button
                      type="button"
                      onClick={() => onOpenNotes(lead)}
                      className="text-xs text-zinc-500 hover:text-zinc-900 font-medium w-full text-center py-1"
                    >
                      View all {leadNotes.length} notes &rarr;
                    </button>
                  )}
                </div>
              )
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-zinc-50 border-t border-zinc-100 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">Status:</span>
            <span
              className={`text-xs font-medium px-2 py-0.5 rounded-md border ${
                isUsed
                  ? "bg-zinc-200 text-zinc-800 border-zinc-300"
                  : "bg-white text-zinc-600 border-zinc-200"
              }`}
            >
              {isUsed ? "Marked as Used" : "Available"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-700 rounded-lg text-xs font-medium border border-zinc-200 transition-colors"
            >
              Close
            </button>
            <button
              onClick={() => {
                onClose();
                onMarkAsUsed(lead);
              }}
              disabled={isUsed}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                isUsed
                  ? "bg-zinc-100 text-zinc-400 border border-zinc-200 cursor-not-allowed"
                  : "bg-zinc-900 hover:bg-zinc-800 text-white shadow-sm"
              }`}
            >
              {isUsed ? "Claimed" : "Mark as Used"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
