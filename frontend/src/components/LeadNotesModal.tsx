"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Lead, User, LeadNote, LeadQualityTag } from "../types";
import {
  X,
  MessageSquarePlus,
  Edit3,
  Clock,
  MapPin,
  Check,
  Trash2,
  Users,
} from "lucide-react";

interface LeadNotesModalProps {
  lead: Lead | null;
  currentUser: User;
  notes: LeadNote[];
  isOpen: boolean;
  onClose: () => void;
  onSaveNote: (leadId: number, content: string, qualityTag: LeadQualityTag) => void;
  onDeleteNote?: (leadId: number) => void;
}

const QUALITY_TAG_OPTIONS: LeadQualityTag[] = [
  "High Quality",
  "Interested",
  "Follow-up",
  "General",
  "Not Interested",
  "Invalid Info",
];

export const LeadNotesModal: React.FC<LeadNotesModalProps> = ({
  lead,
  currentUser,
  notes,
  isOpen,
  onClose,
  onSaveNote,
  onDeleteNote,
}) => {
  // Find current user's existing note on this lead (if any)
  const myExistingNote = useMemo(() => {
    if (!lead) return null;
    return notes.find((n) => n.leadId === lead.id && n.userId === currentUser.id) || null;
  }, [lead, notes, currentUser.id]);

  // All notes on this lead by any user (sorted newest first)
  const allLeadNotes = useMemo(() => {
    if (!lead) return [];
    return notes
      .filter((n) => n.leadId === lead.id)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [lead, notes]);

  // Form state
  const [content, setContent] = useState<string>("");
  const [selectedTag, setSelectedTag] = useState<LeadQualityTag>("General");
  const [isSavedRecently, setIsSavedRecently] = useState(false);

  // Sync state whenever modal opens or myExistingNote changes
  useEffect(() => {
    if (myExistingNote) {
      setContent(myExistingNote.content);
      setSelectedTag(myExistingNote.qualityTag);
    } else {
      setContent("");
      setSelectedTag("Interested");
    }
    setIsSavedRecently(false);
  }, [myExistingNote, lead, isOpen]);

  // Keyboard shortcut (Escape to close)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !lead) return null;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;

    onSaveNote(lead.id, content.trim(), selectedTag);
    setIsSavedRecently(true);
    setTimeout(() => {
      setIsSavedRecently(false);
    }, 2000);
  };

  const handleDelete = () => {
    if (onDeleteNote && myExistingNote) {
      if (window.confirm("Remove your note for this business?")) {
        onDeleteNote(lead.id);
        setContent("");
        setSelectedTag("General");
      }
    }
  };

  const isPrivileged = currentUser.role === "admin" || currentUser.role === "manager";

  const hasChanges = myExistingNote
    ? content.trim() !== myExistingNote.content || selectedTag !== myExistingNote.qualityTag
    : content.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative bg-white w-full max-w-xl rounded-xl shadow-xl border border-zinc-200 flex flex-col max-h-[90vh] my-auto overflow-hidden animate-in fade-in zoom-in-98 duration-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-zinc-100 flex items-start justify-between shrink-0">
          <div className="pr-4 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-md capitalize">
                {lead.trade}
              </span>
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-md">
                {lead.tier} Lead
              </span>
              {lead.founder_name && (
                <span className="text-[11px] text-zinc-500">
                  • Owner: <strong className="text-zinc-800">{lead.founder_name}</strong>
                </span>
              )}
            </div>

            <h3 className="text-base font-semibold text-zinc-900 tracking-tight truncate">
              {lead.business_name}
            </h3>

            <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span>{lead.suburb}, NSW</span>
              {lead.phone && <span className="text-zinc-500 font-mono">• {lead.phone}</span>}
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

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 text-zinc-800">
          {/* User's Note Form */}
          <div className="bg-zinc-50/80 rounded-lg p-4 border border-zinc-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-zinc-200 text-zinc-700 flex items-center justify-center shrink-0">
                  {myExistingNote ? <Edit3 className="w-3.5 h-3.5" /> : <MessageSquarePlus className="w-3.5 h-3.5" />}
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-zinc-900">
                    {myExistingNote ? "Update Your Note" : "Add Your Note"}
                  </h4>
                  <p className="text-[11px] text-zinc-500">
                    {myExistingNote ? `Last updated: ${myExistingNote.updatedAt}` : `Logged as ${currentUser.name}`}
                  </p>
                </div>
              </div>

              {myExistingNote && onDeleteNote && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="text-xs text-zinc-400 hover:text-zinc-700 transition-colors flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-3">
              {/* Quality Assessment Tag Selector */}
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1.5">
                  Lead Status / Outcome Tag:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {QUALITY_TAG_OPTIONS.map((tag) => {
                    const isSelected = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTag(tag)}
                        className={`text-xs px-2.5 py-1 rounded-md border font-medium transition-colors ${
                          isSelected
                            ? "bg-zinc-900 text-white border-zinc-900"
                            : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Textarea */}
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Note Details:
                </label>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={3}
                  placeholder="Record call outcome, owner responsiveness, service capacity, gatekeeper notes..."
                  className="w-full text-xs p-3 rounded-lg border border-zinc-200 focus:outline-none focus:border-zinc-900 bg-white placeholder:text-zinc-400 font-sans leading-relaxed resize-none"
                />
                <div className="flex items-center justify-between mt-1 text-[11px] text-zinc-400">
                  <span>1 note per user. Saving replaces your previous note.</span>
                  <span>{content.length} chars</span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-0.5">
                {isSavedRecently && (
                  <span className="text-xs text-zinc-700 font-medium flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Saved
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!content.trim() || (!hasChanges && Boolean(myExistingNote))}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    !content.trim() || (!hasChanges && Boolean(myExistingNote))
                      ? "bg-zinc-100 text-zinc-400 cursor-not-allowed border border-zinc-200"
                      : "bg-zinc-900 hover:bg-zinc-800 text-white shadow-sm"
                  }`}
                >
                  {myExistingNote ? "Update Note" : "Save Note"}
                </button>
              </div>
            </form>
          </div>

          {/* Team Assessments (Hidden from regular members; only visible to Admin/Manager) */}
          {isPrivileged && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 border-b border-zinc-100 pb-2">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              <h4 className="text-xs font-semibold text-zinc-900 uppercase tracking-wider">
                Team Assessments ({allLeadNotes.length})
              </h4>
            </div>

            {allLeadNotes.length === 0 ? (
              <div className="text-center py-6 px-4 bg-zinc-50 rounded-lg border border-dashed border-zinc-200 text-zinc-400 text-xs">
                No team notes recorded yet.
              </div>
            ) : (
              <div className="space-y-2">
                {allLeadNotes.map((note) => {
                  const isMine = note.userId === currentUser.id;

                  return (
                    <div
                      key={note.id}
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        isMine ? "bg-zinc-50 border-zinc-300" : "bg-white border-zinc-200"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={note.userAvatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120"}
                            alt={note.userName}
                            className="w-5 h-5 rounded-full object-cover shrink-0 border border-zinc-200"
                          />
                          <span className="font-semibold text-zinc-900 truncate">
                            {note.userName}
                          </span>
                          {isMine && (
                            <span className="text-[10px] text-zinc-500 bg-zinc-200/80 px-1.5 py-0.2 rounded font-medium">
                              You
                            </span>
                          )}
                        </div>

                        <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                          {note.qualityTag}
                        </span>
                      </div>

                      <p className="text-zinc-700 leading-relaxed whitespace-pre-wrap pl-7">
                        {note.content}
                      </p>

                      <div className="text-[10px] text-zinc-400 flex items-center gap-1 pl-7">
                        <Clock className="w-3 h-3 text-zinc-400" />
                        <span>{note.updatedAt}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-zinc-50 border-t border-zinc-100 flex items-center justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-700 border border-zinc-200 font-medium rounded-lg text-xs transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
