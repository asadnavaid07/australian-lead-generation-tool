"use client";

import React, { useState, useEffect } from "react";
import {
  Users,
  Briefcase,
  ChevronDown,
  ChevronRight,
  UserCheck,
  Building,
  Phone,
  RefreshCw,
  Search,
  ExternalLink,
  Shield,
  Layers,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  UserPlus,
  Clock,
  X,
  Eye,
} from "lucide-react";
import { Lead } from "../types";
import { BusinessDetailModal } from "./BusinessDetailModal";

interface MemberLead {
  id: number;
  business_name: string;
  trade: string;
  suburb: string;
  state: string;
  tier: string;
  phone_e164: string;
  assigned_manager_id: string;
  assigned_member_id: string;
  assigned_member_at: string;
  is_claimed?: boolean;
  claimed_at?: string | null;
  outreach_status?: string | null;
  claim_notes?: string | null;
}

interface MemberItem {
  id: string;
  name: string;
  email: string;
  avatar: string;
  status: string;
  managerId?: string;
  joinedAt: string;
  leadCount: number;
  claimedCount?: number;
  leads?: MemberLead[];
}

interface ManagerItem {
  id: string;
  name: string;
  email: string;
  avatar: string;
  status: string;
  joinedAt: string;
  totalAllocatedLeads: number;
  delegatedToMembersCount: number;
  unassignedToMembersCount: number;
  claimedByMembersCount?: number;
  members: MemberItem[];
}

interface TrackingSummary {
  totalManagers: number;
  totalAssignedMembers: number;
  totalUnassignedMembers: number;
  totalLeadsAllocated: number;
  totalLeadsDelegated: number;
  totalLeadsClaimed?: number;
  delegationRate: number;
  claimRate?: number;
}

export const AdminManagerTrackingView: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<TrackingSummary | null>(null);
  const [managers, setManagers] = useState<ManagerItem[]>([]);
  const [unassignedMembers, setUnassignedMembers] = useState<MemberItem[]>([]);
  const [expandedManagers, setExpandedManagers] = useState<Set<string>>(new Set());
  const [searchFilter, setSearchFilter] = useState<string>("");

  // Inspect leads modal
  const [inspectingMember, setInspectingMember] = useState<MemberItem | null>(null);
  const [leadModalTab, setLeadModalTab] = useState<"all" | "claimed" | "pending">("all");
  const [detailLead, setDetailLead] = useState<Lead | null>(null);
  const [loadingLeadId, setLoadingLeadId] = useState<number | null>(null);

  const handleOpenLeadDetail = async (leadId: number) => {
    setLoadingLeadId(leadId);
    try {
      const res = await fetch(`/api/leads?id=${leadId}`);
      const data = await res.json();
      if (data && data.lead) {
        setDetailLead(data.lead);
      } else if (data && Array.isArray(data.leads) && data.leads.length > 0) {
        setDetailLead(data.leads[0]);
      }
    } catch (err) {
      console.error("Failed to load lead details:", err);
    } finally {
      setLoadingLeadId(null);
    }
  };

  // Assign member modal / state
  const [assigningMember, setAssigningMember] = useState<MemberItem | null>(null);
  const [targetManagerId, setTargetManagerId] = useState<string>("");
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  const fetchTrackingData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/manager-tracking");
      const data = await res.json();
      if (res.ok && data.summary) {
        setSummary(data.summary);
        setManagers(data.managers || []);
        setUnassignedMembers(data.unassignedMembers || []);

        // Default open all managers who have members
        const initialExpanded = new Set<string>();
        (data.managers || []).forEach((m: ManagerItem) => {
          initialExpanded.add(m.id);
        });
        setExpandedManagers(initialExpanded);
      }
    } catch (e) {
      console.error("Error fetching manager tracking data:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrackingData();
  }, []);

  const toggleExpandManager = (mgrId: string) => {
    setExpandedManagers((prev) => {
      const next = new Set(prev);
      if (next.has(mgrId)) {
        next.delete(mgrId);
      } else {
        next.add(mgrId);
      }
      return next;
    });
  };

  const handleAssignMemberToManager = async (memberId: string, managerIdToSet: string | null) => {
    setIsUpdating(true);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: memberId,
          managerId: managerIdToSet,
        }),
      });

      if (!res.ok) {
        alert("Failed to update member assignment");
        return;
      }

      setAssigningMember(null);
      await fetchTrackingData();
    } catch (e) {
      console.error("Error updating member assignment:", e);
      alert("Failed to update assignment. Please try again.");
    } finally {
      setIsUpdating(false);
    }
  };

  // Filtered managers & members by search term
  const filteredManagers = managers.filter((mgr) => {
    if (!searchFilter.trim()) return true;
    const term = searchFilter.toLowerCase();
    const matchesManager = mgr.name.toLowerCase().includes(term) || mgr.email.toLowerCase().includes(term);
    const matchesMember = mgr.members.some(
      (m) => m.name.toLowerCase().includes(term) || m.email.toLowerCase().includes(term)
    );
    return matchesManager || matchesMember;
  });

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-zinc-900 tracking-tight">Track Managers & Hierarchy</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 text-purple-800 border border-purple-200">
              Admin Exclusive
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            Audit manager lead allocations, member team assignments, and drill down into leads claimed by each team member.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchTrackingData}
            disabled={loading}
            className="px-3 py-2 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-700 shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-purple-600" : "text-zinc-500"}`} />
            <span>Refresh Hierarchy</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-white p-4 rounded-xl border border-zinc-200/80 shadow-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px] font-medium uppercase tracking-wider">Active Managers</span>
              <Shield className="w-4 h-4 text-purple-500" />
            </div>
            <div className="text-2xl font-bold text-zinc-900 mt-2">{summary.totalManagers}</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Leading sales pods</div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-zinc-200/80 shadow-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px] font-medium uppercase tracking-wider">Assigned Members</span>
              <Users className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-2xl font-bold text-zinc-900 mt-2">{summary.totalAssignedMembers}</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {summary.totalUnassignedMembers > 0 ? (
                <span className="text-amber-600 font-semibold">{summary.totalUnassignedMembers} unassigned</span>
              ) : (
                <span className="text-emerald-600 font-medium">All members assigned</span>
              )}
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-zinc-200/80 shadow-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px] font-medium uppercase tracking-wider">Manager Leads Pool</span>
              <Briefcase className="w-4 h-4 text-indigo-500" />
            </div>
            <div className="text-2xl font-bold text-zinc-900 mt-2">
              {summary.totalLeadsAllocated.toLocaleString()}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Allocated to managers</div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-zinc-200/80 shadow-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px] font-medium uppercase tracking-wider">Delegation Rate</span>
              <Layers className="w-4 h-4 text-purple-500" />
            </div>
            <div className="text-2xl font-bold text-purple-600 mt-2">{summary.delegationRate}%</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {summary.totalLeadsDelegated.toLocaleString()} given to members
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-zinc-200/80 shadow-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px] font-medium uppercase tracking-wider">Total Claimed Leads</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold text-emerald-600 mt-2">
              {(summary.totalLeadsClaimed || 0).toLocaleString()}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {summary.claimRate || 0}% of delegated leads
            </div>
          </div>
        </div>
      )}

      {/* Unassigned Members Alert Banner (if any) */}
      {unassignedMembers.length > 0 && (
        <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-4 shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center shrink-0 mt-0.5">
                <AlertCircle className="w-4 h-4 text-amber-700" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-amber-900">
                  {unassignedMembers.length} Team Member{unassignedMembers.length > 1 ? "s" : ""} Without a Manager
                </h4>
                <p className="text-xs text-amber-700 mt-0.5">
                  These members cannot receive leads until assigned to an overseeing manager.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto">
              {unassignedMembers.map((member) => (
                <div
                  key={member.id}
                  className="bg-white px-3 py-1.5 rounded-lg border border-amber-200 shadow-2xs flex items-center gap-2 shrink-0"
                >
                  <img src={member.avatar} alt={member.name} className="w-5 h-5 rounded-full object-cover" />
                  <span className="text-xs font-semibold text-zinc-900">{member.name}</span>
                  <button
                    onClick={() => {
                      setAssigningMember(member);
                      if (managers.length > 0) setTargetManagerId(managers[0].id);
                    }}
                    className="ml-1 text-[11px] font-medium text-purple-700 hover:text-purple-900 hover:underline flex items-center gap-0.5"
                  >
                    <span>Assign Manager</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Search Toolbar */}
      <div className="bg-white rounded-xl p-3 border border-zinc-200/80 shadow-xs flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by manager name, email, or member name..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
          />
        </div>
        {searchFilter && (
          <button
            onClick={() => setSearchFilter("")}
            className="text-xs text-zinc-500 hover:text-zinc-900 px-2 py-1"
          >
            Clear
          </button>
        )}
      </div>

      {/* Managers Hierarchy List */}
      <div className="space-y-4">
        {filteredManagers.length === 0 ? (
          <div className="bg-white rounded-xl border border-zinc-200 p-8 text-center text-zinc-500 text-xs">
            No managers found matching your search criteria.
          </div>
        ) : (
          filteredManagers.map((mgr) => {
            const isExpanded = expandedManagers.has(mgr.id);
            const delegationPct =
              mgr.totalAllocatedLeads > 0
                ? Math.round((mgr.delegatedToMembersCount / mgr.totalAllocatedLeads) * 100)
                : 0;

            return (
              <div
                key={mgr.id}
                className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden transition-all"
              >
                {/* Manager Card Header */}
                <div className="p-4 bg-zinc-50/70 border-b border-zinc-200/70 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => toggleExpandManager(mgr.id)}
                      className="p-1 rounded-md hover:bg-zinc-200 text-zinc-500 transition-colors"
                      title={isExpanded ? "Collapse" : "Expand"}
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-zinc-700" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-zinc-700" />
                      )}
                    </button>

                    <img
                      src={mgr.avatar}
                      alt={mgr.name}
                      className="w-10 h-10 rounded-lg object-cover border border-zinc-200 shadow-2xs"
                    />

                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-zinc-900 text-sm">{mgr.name}</h3>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-100 text-purple-800 border border-purple-200/70">
                          Manager
                        </span>
                      </div>
                      <div className="text-xs text-zinc-500">{mgr.email}</div>
                    </div>
                  </div>

                  {/* Manager Stats Strip */}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="bg-white px-3 py-1.5 rounded-lg border border-zinc-200 shadow-2xs">
                      <span className="text-zinc-400 font-medium mr-1.5">Allocated:</span>
                      <strong className="text-zinc-900 font-bold">{mgr.totalAllocatedLeads.toLocaleString()}</strong>
                    </div>

                    <div className="bg-white px-3 py-1.5 rounded-lg border border-zinc-200 shadow-2xs">
                      <span className="text-zinc-400 font-medium mr-1.5">Given to Members:</span>
                      <strong className="text-purple-700 font-bold">{mgr.delegatedToMembersCount.toLocaleString()}</strong>
                      <span className="text-zinc-400 ml-1">({delegationPct}%)</span>
                    </div>

                    <div className="bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200/70 shadow-2xs text-emerald-900">
                      <span className="font-medium mr-1.5">Claimed by Reps:</span>
                      <strong className="font-bold">{mgr.claimedByMembersCount || 0}</strong>
                    </div>

                    <div className="bg-white px-3 py-1.5 rounded-lg border border-zinc-200 shadow-2xs">
                      <span className="text-zinc-400 font-medium mr-1.5">Pool Balance:</span>
                      <strong className="text-zinc-700 font-semibold">{mgr.unassignedToMembersCount.toLocaleString()}</strong>
                    </div>

                    <div className="bg-purple-50 px-3 py-1.5 rounded-lg border border-purple-200/60 shadow-2xs text-purple-900">
                      <span className="font-medium mr-1.5">Team:</span>
                      <strong className="font-bold">{mgr.members.length} Rep{mgr.members.length !== 1 ? "s" : ""}</strong>
                    </div>
                  </div>
                </div>

                {/* Progress bar of lead delegation */}
                <div className="w-full bg-zinc-100 h-1">
                  <div
                    className="bg-purple-600 h-1 transition-all duration-300"
                    style={{ width: `${Math.min(100, delegationPct)}%` }}
                  />
                </div>

                {/* Assigned Members Section (Accordion body) */}
                {isExpanded && (
                  <div className="p-4 bg-white">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Team Members Supervised by {mgr.name.split(" ")[0]} ({mgr.members.length})</span>
                      </span>

                      {/* Quick assign existing member to this manager */}
                      {unassignedMembers.length > 0 && (
                        <button
                          onClick={() => {
                            setAssigningMember(unassignedMembers[0]);
                            setTargetManagerId(mgr.id);
                          }}
                          className="text-xs font-semibold text-purple-600 hover:text-purple-700 flex items-center gap-1"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Assign Unassigned Member Here</span>
                        </button>
                      )}
                    </div>

                    {mgr.members.length === 0 ? (
                      <div className="p-6 rounded-lg bg-zinc-50 border border-dashed border-zinc-200 text-center space-y-2">
                        <Users className="w-6 h-6 text-zinc-400 mx-auto" />
                        <div className="text-xs text-zinc-600 font-medium">
                          No team members are currently assigned to {mgr.name}.
                        </div>
                        <p className="text-[11px] text-zinc-400 max-w-sm mx-auto">
                          Assign members to this manager so they can delegate leads from their allocated pool.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {mgr.members.map((member) => (
                          <div
                            key={member.id}
                            className="bg-zinc-50/60 rounded-xl p-3.5 border border-zinc-200/80 shadow-2xs hover:border-zinc-300 transition-colors flex flex-col justify-between"
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2.5">
                                  <img
                                    src={member.avatar}
                                    alt={member.name}
                                    className="w-8 h-8 rounded-full object-cover border border-zinc-200"
                                  />
                                  <div>
                                    <div className="font-semibold text-zinc-900 text-xs">{member.name}</div>
                                    <div className="text-[11px] text-zinc-500 truncate max-w-[150px]">
                                      {member.email}
                                    </div>
                                  </div>
                                </div>

                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    member.status === "active"
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60"
                                      : "bg-amber-50 text-amber-700 border border-amber-200/60"
                                  }`}
                                >
                                  {member.status}
                                </span>
                              </div>

                              <div className="bg-white p-2.5 rounded-lg border border-zinc-200/70 flex items-center justify-between text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-zinc-500 font-medium">Given:</span>
                                  <span className="font-bold text-zinc-900 bg-purple-50 text-purple-700 px-2 py-0.5 rounded border border-purple-200/60">
                                    {member.leadCount}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-zinc-500 font-medium">Claimed:</span>
                                  <span
                                    className={`font-bold px-2 py-0.5 rounded border text-[11px] ${
                                      (member.claimedCount || 0) > 0
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        : "bg-zinc-50 text-zinc-500 border-zinc-200"
                                    }`}
                                  >
                                    {member.claimedCount || 0}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Member Actions */}
                            <div className="pt-3 mt-3 border-t border-zinc-200/60 flex items-center justify-between gap-2">
                              <button
                                onClick={() => {
                                  setInspectingMember(member);
                                  setLeadModalTab("all");
                                }}
                                className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-semibold shadow-2xs flex items-center gap-1.5 transition-colors"
                              >
                                <span>Inspect Leads</span>
                                <span className="bg-zinc-700 text-zinc-200 text-[10px] px-1.5 py-0.2 rounded font-mono">
                                  {member.leadCount}
                                </span>
                              </button>

                              <button
                                onClick={() => {
                                  setAssigningMember(member);
                                  setTargetManagerId(mgr.id);
                                }}
                                className="px-2.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-700 border border-zinc-200 rounded-lg text-xs font-medium transition-colors"
                              >
                                Reassign
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* MODAL 1: Inspect Member Assigned & Claimed Leads */}
      {inspectingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] shadow-2xl border border-zinc-200 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50/80">
              <div className="flex items-center gap-3">
                <img
                  src={inspectingMember.avatar}
                  alt={inspectingMember.name}
                  className="w-10 h-10 rounded-full object-cover border border-zinc-200"
                />
                <div>
                  <h3 className="font-bold text-zinc-900 text-base flex items-center gap-2">
                    <span>{inspectingMember.name}&apos;s Leads & Claims</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-100 text-purple-800 border border-purple-200">
                      {inspectingMember.leadCount} Given
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      {inspectingMember.claimedCount || 0} Claimed
                    </span>
                  </h3>
                  <div className="text-xs text-zinc-500">
                    Audit leads delegated to this representative and their current outreach claims.
                  </div>
                </div>
              </div>

              <button
                onClick={() => setInspectingMember(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter Tabs inside Modal */}
            <div className="px-6 py-2.5 bg-white border-b border-zinc-200/80 flex items-center gap-2">
              <button
                onClick={() => setLeadModalTab("all")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  leadModalTab === "all"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                All Assigned ({inspectingMember.leadCount})
              </button>
              <button
                onClick={() => setLeadModalTab("claimed")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  leadModalTab === "claimed"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Claimed Leads ({inspectingMember.claimedCount || 0})</span>
              </button>
              <button
                onClick={() => setLeadModalTab("pending")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  leadModalTab === "pending"
                    ? "bg-amber-600 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Pending Outreach ({Math.max(0, inspectingMember.leadCount - (inspectingMember.claimedCount || 0))})</span>
              </button>
            </div>

            {/* Modal Content / Leads Table */}
            <div className="p-6 overflow-y-auto flex-1">
              {(() => {
                const filteredLeads = (inspectingMember.leads || []).filter((l) => {
                  if (leadModalTab === "claimed") return l.is_claimed;
                  if (leadModalTab === "pending") return !l.is_claimed;
                  return true;
                });

                if (filteredLeads.length === 0) {
                  return (
                    <div className="p-10 text-center text-zinc-400 text-xs">
                      No leads match this view for {inspectingMember.name}.
                    </div>
                  );
                }

                return (
                  <div className="border border-zinc-200 rounded-xl overflow-hidden shadow-2xs">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-semibold uppercase tracking-wider text-[10px]">
                        <tr>
                          <th className="py-2.5 px-3">Business</th>
                          <th className="py-2.5 px-3">Trade</th>
                          <th className="py-2.5 px-3">Location</th>
                          <th className="py-2.5 px-3">Contact</th>
                          <th className="py-2.5 px-3">Tier</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Delegated</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200/70">
                        {filteredLeads.map((lead) => {
                          const isMobile =
                            lead.phone_e164 &&
                            (lead.phone_e164.startsWith("+614") || lead.phone_e164.startsWith("04"));
                          return (
                            <tr key={lead.id} className="hover:bg-zinc-50/80 transition-colors">
                              <td className="py-2.5 px-3 font-semibold text-zinc-900 max-w-[180px] truncate">
                                <button
                                  onClick={() => handleOpenLeadDetail(lead.id)}
                                  className="hover:text-purple-600 hover:underline text-left inline-flex items-center gap-1 transition-colors group"
                                  title="Click to view full lead details"
                                >
                                  <span>{lead.business_name}</span>
                                  <ExternalLink className="w-3 h-3 text-zinc-400 opacity-60 group-hover:opacity-100 group-hover:text-purple-600" />
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-zinc-600 capitalize">{lead.trade}</td>
                              <td className="py-2.5 px-3 text-zinc-500 truncate">
                                {lead.suburb}, {lead.state || "NSW"}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5 text-zinc-800">
                                  <Phone className="w-3 h-3 text-zinc-400 shrink-0" />
                                  <span className="font-mono text-[11px]">{lead.phone_e164 || "—"}</span>
                                  {isMobile && (
                                    <span className="px-1 py-0.2 rounded text-[9px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      Mobile
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    lead.tier === "Premium"
                                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                                      : "bg-zinc-100 text-zinc-700 border border-zinc-200"
                                  }`}
                                >
                                  {lead.tier}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                {lead.is_claimed ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>Claimed</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                                    <Clock className="w-3 h-3 text-amber-600" />
                                    <span>Pending</span>
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-zinc-400 font-mono text-[11px]">
                                {lead.assigned_member_at
                                  ? new Date(lead.assigned_member_at).toISOString().substring(0, 10)
                                  : "Active"}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  onClick={() => handleOpenLeadDetail(lead.id)}
                                  disabled={loadingLeadId === lead.id}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-zinc-900 hover:bg-zinc-800 text-white shadow-2xs transition-colors disabled:opacity-50"
                                >
                                  {loadingLeadId === lead.id ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Eye className="w-3 h-3" />
                                  )}
                                  <span>View</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end">
              <button
                onClick={() => setInspectingMember(null)}
                className="px-4 py-2 bg-zinc-900 text-white rounded-lg text-xs font-semibold hover:bg-zinc-800 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Assign / Reassign Member to Manager */}
      {assigningMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-zinc-200 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-purple-600" />
                <h3 className="font-bold text-zinc-900 text-base">Assign Team Member</h3>
              </div>
              <button
                onClick={() => setAssigningMember(null)}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50 border border-zinc-200/80">
              <img
                src={assigningMember.avatar}
                alt={assigningMember.name}
                className="w-10 h-10 rounded-full object-cover border border-zinc-200"
              />
              <div>
                <div className="font-bold text-zinc-900 text-xs">{assigningMember.name}</div>
                <div className="text-[11px] text-zinc-500">{assigningMember.email}</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-700 block">Select Overseeing Manager:</label>
              <select
                value={targetManagerId}
                onChange={(e) => setTargetManagerId(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900"
              >
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    Manager: {m.name} ({m.email})
                  </option>
                ))}
                <option value="unassigned">-- Unassign (Remove from Manager) --</option>
              </select>
              <p className="text-[11px] text-zinc-400">
                This member will only see leads assigned to them by this chosen manager.
              </p>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                onClick={() => setAssigningMember(null)}
                disabled={isUpdating}
                className="flex-1 py-2 px-3 border border-zinc-200 text-zinc-700 rounded-lg text-xs font-semibold hover:bg-zinc-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const val = targetManagerId === "unassigned" ? null : targetManagerId;
                  handleAssignMemberToManager(assigningMember.id, val);
                }}
                disabled={isUpdating}
                className="flex-1 py-2 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isUpdating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                <span>Save Assignment</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Lead Details Modal */}
      <BusinessDetailModal
        lead={detailLead}
        isUsed={detailLead ? Boolean(detailLead.is_claimed) : false}
        onClose={() => setDetailLead(null)}
        onMarkAsUsed={() => {}}
      />
    </div>
  );
};
