"use client";

import React, { useState } from "react";
import { User, Lead, UserLeadAction, SuppressionItem, OutreachStatus, LeadNote, LeadQualityTag } from "../types";
import { MOCK_USERS, MOCK_LEADS, MOCK_USER_ACTIONS, MOCK_SUPPRESSIONS, MOCK_LEAD_NOTES } from "../data/mockData";
import { Header } from "../components/Header";
import { UserQuotaCard } from "../components/UserQuotaCard";
import { LeadTable } from "../components/LeadTable";
import { MyLeadsView } from "../components/MyLeadsView";
import { AdminUsersView } from "../components/AdminUsersView";
import { ManagerPortalView } from "../components/ManagerPortalView";
import { AdminAuditView } from "../components/AdminAuditView";
import { AdminScraperView } from "../components/AdminScraperView";
import { AdminSuppressionView } from "../components/AdminSuppressionView";
import { LeadDetailDrawer } from "../components/LeadDetailDrawer";
import { BusinessResearchTab } from "../components/BusinessResearchTab";
import { LeadTier } from "../types";
import { FEATURE_FLAGS } from "../config/features";
import { Loader2 } from "lucide-react";
import { AuthView } from "../components/AuthView";

export default function Home() {
  // State: Initialized empty so mock data NEVER flashes before cloud DB responds
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [userActions, setUserActions] = useState<UserLeadAction[]>([]);
  const [suppressions, setSuppressions] = useState<SuppressionItem[]>([]);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [activeTab, setActiveTab] = useState<string>("leads");
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Initial Load & Sync from Next.js App Router Backend API
  React.useEffect(() => {
    Promise.allSettled([
      fetch("/api/leads").then((r) => r.json()),
      fetch("/api/users").then((r) => r.json()),
      fetch("/api/actions").then((r) => r.json()),
      fetch("/api/notes").then((r) => r.json()),
      fetch("/api/suppression").then((r) => r.json()),
    ])
      .then(([leadsRes, usersRes, actionsRes, notesRes, suppRes]) => {
        // 1. Leads
        if (leadsRes.status === "fulfilled" && leadsRes.value?.leads) {
          setLeads(leadsRes.value.leads);
        } else {
          setLeads(MOCK_LEADS);
        }

        // 2. Users & Authentication Session Check
        if (usersRes.status === "fulfilled" && usersRes.value?.users?.length > 0) {
          const fetchedUsers: User[] = usersRes.value.users;
          setUsers(fetchedUsers);

          // Restore session from localStorage if present
          let sessionUser: User | null = null;
          try {
            const saved = typeof window !== "undefined" ? localStorage.getItem("ausleads_user") : null;
            if (saved) {
              const parsed = JSON.parse(saved);
              const matched = fetchedUsers.find((u) => u.id === parsed.id || u.email.toLowerCase() === parsed.email.toLowerCase());
              if (matched) sessionUser = matched;
            }
          } catch (e) {
            console.error("Session parse error:", e);
          }

          if (sessionUser) {
            setCurrentUser(sessionUser);
            if (sessionUser.role === "manager") setActiveTab("manager-team");
            else setActiveTab("leads");
          } else {
            // No saved session: prompt login
            setCurrentUser(null);
          }
        } else {
          setUsers(MOCK_USERS);
          setCurrentUser(null);
        }

        // 3. User Actions
        if (actionsRes.status === "fulfilled" && actionsRes.value?.actions) {
          setUserActions(actionsRes.value.actions);
        } else {
          setUserActions(MOCK_USER_ACTIONS);
        }

        // 4. Notes
        if (notesRes.status === "fulfilled" && notesRes.value?.notes) {
          setNotes(notesRes.value.notes);
        } else {
          setNotes(MOCK_LEAD_NOTES);
        }

        // 5. Suppressions
        if (suppRes.status === "fulfilled" && suppRes.value?.suppressions) {
          setSuppressions(suppRes.value.suppressions);
        } else {
          setSuppressions(MOCK_SUPPRESSIONS);
        }
      })
      .catch((err) => {
        console.error("Initialization error:", err);
        setLeads(MOCK_LEADS);
        setUsers(MOCK_USERS);
        setCurrentUser(null);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  // Drawers and Modals
  const [evidenceLead, setEvidenceLead] = useState<Lead | null>(null);

  // Switch Active User / Persona
  const handleSwitchUser = (selectedUser: User) => {
    setCurrentUser(selectedUser);
    if (typeof window !== "undefined") {
      localStorage.setItem("ausleads_user", JSON.stringify(selectedUser));
    }
    // Role-based navigation guard
    if (selectedUser.role === "manager") {
      setActiveTab("manager-team");
    } else if (selectedUser.role === "member") {
      if (activeTab.startsWith("admin-") || activeTab === "manager-team") {
        setActiveTab("leads");
      }
    } else if (selectedUser.role === "admin") {
      if (activeTab === "manager-team") {
        setActiveTab("leads");
      }
    }
  };

  // Sign out user and clear stored session
  const handleSignOut = () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("ausleads_user");
    }
    setCurrentUser(null);
  };

  // Instant 1-Click Mark Lead as Used (No heavy modal or complex follow-up inputs)
  const handleMarkLeadAsUsed = (targetLead: Lead) => {
    if (!currentUser) return;
    // Check if already used by this user
    const alreadyUsed = userActions.some((a) => a.userId === currentUser.id && a.leadId === targetLead.id);
    if (alreadyUsed) return;

    // Check quota for members (only if FEATURE_FLAGS.ENABLE_QUOTA_LIMITS is enabled)
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role !== "admin") {
      const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
      if (currentUser.quota[tierKey].used >= currentUser.quota[tierKey].total) {
        alert(`You have reached your monthly discovery limit of ${currentUser.quota[tierKey].total} ${targetLead.tier} leads.`);
        return;
      }
    }

    // 1. Create audit action
    const newAction: UserLeadAction = {
      id: `act_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.name,
      leadId: targetLead.id,
      businessName: targetLead.business_name,
      tier: targetLead.tier,
      action: "used",
      outreachStatus: "Contacted",
      notes: "Marked as used",
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
    };

    setUserActions((prev) => [newAction, ...prev]);

    // Sync to Next.js Backend API
    fetch("/api/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentUser.id,
        userName: currentUser.name,
        leadId: targetLead.id,
        businessName: targetLead.business_name,
        tier: targetLead.tier,
      }),
    }).catch(console.error);

    // 2. Deduct 1 from user's quota for that tier (if not admin and quota limits enabled)
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role !== "admin") {
      const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
      const updatedUser = {
        ...currentUser,
        quota: {
          ...currentUser.quota,
          [tierKey]: {
            ...currentUser.quota[tierKey],
            used: Math.min(currentUser.quota[tierKey].total, currentUser.quota[tierKey].used + 1),
          },
        },
      };

      setCurrentUser(updatedUser);
      setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
    }
  };

  // Add or Update Note: Strictly 1 note per user per lead
  const handleSaveNote = (leadId: number, content: string, qualityTag: LeadQualityTag) => {
    if (!currentUser) return;
    setNotes((prevNotes) => {
      const existingIndex = prevNotes.findIndex(
        (n) => n.leadId === leadId && n.userId === currentUser.id
      );
      const now = new Date().toISOString().replace("T", " ").substring(0, 19);

      if (existingIndex >= 0) {
        // Update existing note
        const updated = [...prevNotes];
        updated[existingIndex] = {
          ...updated[existingIndex],
          content,
          qualityTag,
          updatedAt: now,
        };
        return updated;
      } else {
        // Create new note
        const newNote: LeadNote = {
          id: `note_${Date.now()}_${currentUser.id}`,
          leadId,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          userAvatar: currentUser.avatar,
          content,
          qualityTag,
          createdAt: now,
          updatedAt: now,
        };
        return [newNote, ...prevNotes];
      }
    });

    // Sync note to Next.js Backend API
    fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leadId,
        userId: currentUser.id,
        content,
        qualityTag,
      }),
    }).catch(console.error);
  };

  const handleDeleteNote = (leadId: number) => {
    if (!currentUser) return;
    setNotes((prevNotes) =>
      prevNotes.filter((n) => !(n.leadId === leadId && n.userId === currentUser.id))
    );
    fetch(`/api/notes?leadId=${leadId}&userId=${currentUser.id}`, {
      method: "DELETE",
    }).catch(console.error);
  };

  // Manager / Admin: Assign lead to team representative
  const handleAssignLeadToRep = (targetLead: Lead, targetUserId: string) => {
    if (!currentUser) return;
    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return;

    const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && targetUser.role !== "admin") {
      if (targetUser.quota[tierKey].used >= targetUser.quota[tierKey].total) {
        alert(`${targetUser.name} has no remaining ${targetLead.tier} tokens.`);
        return;
      }
    }

    // Deduct 1 token from target user
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === targetUserId) {
          return {
            ...u,
            quota: {
              ...u.quota,
              [tierKey]: {
                ...u.quota[tierKey],
                used: u.quota[tierKey].used + 1,
              },
            },
          };
        }
        return u;
      })
    );

    // Create claimed action for this rep
    const newAction: UserLeadAction = {
      id: `act_${Date.now()}`,
      userId: targetUser.id,
      userName: targetUser.name,
      leadId: targetLead.id,
      businessName: targetLead.business_name,
      tier: targetLead.tier,
      action: "used",
      outreachStatus: "New",
      notes: `Assigned by Manager ${currentUser.name.split(" ")[0]}`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
    };

    setUserActions((prev) => [newAction, ...prev]);
    alert(`Assigned ${targetLead.business_name} to ${targetUser.name}!`);
  };

  // Manager: Reassign lead from one team member to another
  const handleReassignLead = (actionId: string, toUserId: string) => {
    if (!currentUser) return;
    const toUser = users.find((u) => u.id === toUserId);
    if (!toUser) return;

    setUserActions((prev) =>
      prev.map((act) => {
        if (act.id === actionId) {
          return {
            ...act,
            userId: toUser.id,
            userName: toUser.name,
            notes: `Reassigned to ${toUser.name.split(" ")[0]} by Manager ${currentUser.name.split(" ")[0]}`,
            timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
          };
        }
        return act;
      })
    );
  };

  // Update outreach status on a claimed lead
  const handleUpdateStatus = (actionId: string, newStatus: OutreachStatus) => {
    setUserActions((prev) =>
      prev.map((act) => (act.id === actionId ? { ...act, outreachStatus: newStatus } : act))
    );
    fetch("/api/actions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId, outreachStatus: newStatus }),
    }).catch(console.error);
  };

  // Research & Token Deduction Handlers
  const handleDeductResearchQuota = (tier: LeadTier, count: number) => {
    if (!currentUser) return;
    const quotaKey = tier.toLowerCase() as "low" | "standard" | "premium";
    setUsers((prevUsers) =>
      prevUsers.map((u) => {
        if (u.id === currentUser.id) {
          return {
            ...u,
            quota: {
              ...u.quota,
              [quotaKey]: {
                ...u.quota[quotaKey],
                used: Math.min(u.quota[quotaKey].total, u.quota[quotaKey].used + count),
              },
            },
          };
        }
        return u;
      })
    );

    setCurrentUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        quota: {
          ...prev.quota,
          [quotaKey]: {
            ...prev.quota[quotaKey],
            used: Math.min(prev.quota[quotaKey].total, prev.quota[quotaKey].used + count),
          },
        },
      };
    });
  };

  const handleAddResearchLeads = (newLeads: Lead[]) => {
    setLeads((prev) => [...newLeads, ...prev]);
  };

  // Admin: Toggle user status
  const handleToggleUserStatus = (userId: string) => {
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, status: u.status === "active" ? "suspended" : "active" } : u))
    );
  };

  // Admin: Reset user quota
  const handleResetQuota = (userId: string) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          return {
            ...u,
            quota: {
              low: { ...u.quota.low, used: 0 },
              standard: { ...u.quota.standard, used: 0 },
              premium: { ...u.quota.premium, used: 0 },
            },
          };
        }
        return u;
      })
    );
    fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    }).catch(console.error);
  };

  // Admin: Add simulated scraped leads
  const handleAddScrapedLeads = (newLeads: Lead[]) => {
    setLeads((prev) => [...newLeads, ...prev]);
  };

  // Admin: Add suppression item
  const handleAddSuppression = (item: Omit<SuppressionItem, "id" | "addedAt">) => {
    const newItem: SuppressionItem = {
      ...item,
      id: `sup_${Date.now()}`,
      addedAt: new Date().toISOString().substring(0, 10),
    };
    setSuppressions((prev) => [newItem, ...prev]);
  };

  // Admin: Remove suppression item
  const handleRemoveSuppression = (id: string) => {
    setSuppressions((prev) => prev.filter((s) => s.id !== id));
  };

  // Minimal, elegant loader displayed while Neon cloud database records are retrieved
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f8f9fc] flex flex-col items-center justify-center p-6 text-zinc-900 font-sans">
        <div className="flex flex-col items-center text-center space-y-4 max-w-sm animate-in fade-in duration-200">
          {/* Logo Brand Badge */}
          <div className="w-11 h-11 rounded-xl bg-zinc-900 text-white flex items-center justify-center font-bold text-base shadow-sm">
            AL
          </div>

          <div className="space-y-1">
            <h1 className="text-sm font-semibold text-zinc-900 tracking-tight">
              AusLeads Commercial Registry
            </h1>
            <p className="text-xs text-zinc-400">
              Connecting to live cloud database...
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium text-zinc-600 bg-white px-3.5 py-1.5 rounded-lg border border-zinc-200/80 shadow-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-800" />
            <span>Loading registry data</span>
          </div>
        </div>
      </div>
    );
  }

  // If no user is logged in, show Auth Page (Login / Create Account)
  if (!currentUser) {
    return (
      <AuthView
        availableUsers={users}
        onSuccess={(authenticatedUser) => {
          setUsers((prev) => {
            const exists = prev.some((u) => u.id === authenticatedUser.id);
            return exists ? prev : [authenticatedUser, ...prev];
          });
          setCurrentUser(authenticatedUser);
          if (authenticatedUser.role === "manager") {
            setActiveTab("manager-team");
          } else {
            setActiveTab("leads");
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f9fc] text-slate-900 flex flex-col font-sans">
      {/* Top Header & Demo Role Switcher */}
      <Header
        currentUser={currentUser}
        onSwitchUser={handleSwitchUser}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        allUsers={users}
        onSignOut={handleSignOut}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex-1 w-full">
        {/* Tier Quota Allowance Ribbon (Only shown if FEATURE_FLAGS.ENABLE_QUOTA_LIMITS is true) */}
        {FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role !== "manager" && (
          <UserQuotaCard
            user={currentUser}
            onResetQuota={() => handleResetQuota(currentUser.id)}
          />
        )}

        {/* Manager Portal: Assigned Team Members & Detail */}
        {activeTab === "manager-team" && currentUser.role === "manager" && (
          <ManagerPortalView
            currentManager={currentUser}
            allUsers={users}
            leads={leads}
            userActions={userActions}
            notes={notes}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
          />
        )}

        {/* Lead Directory (Members & Admins) */}
        {activeTab === "leads" && currentUser.role !== "manager" && (
          <LeadTable
            leads={leads}
            currentUser={currentUser}
            allUsers={users}
            userActions={userActions}
            notes={notes}
            onMarkAsUsed={handleMarkLeadAsUsed}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
            onAssignLead={handleAssignLeadToRep}
          />
        )}

        {activeTab === "my-leads" && (
          <MyLeadsView
            currentUser={currentUser}
            leads={leads}
            userActions={userActions}
            notes={notes}
            onUpdateStatus={handleUpdateStatus}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === "admin-users" && currentUser.role === "admin" && (
          <AdminUsersView
            users={users}
            onToggleStatus={handleToggleUserStatus}
            onResetQuota={handleResetQuota}
          />
        )}

        {activeTab === "admin-audit" && currentUser.role === "admin" && (
          <AdminAuditView
            userActions={userActions}
            leads={leads}
            currentUser={currentUser}
            notes={notes}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === "admin-scraper" && currentUser.role === "admin" && (
          <AdminScraperView onAddScrapedLeads={handleAddScrapedLeads} />
        )}

        {activeTab === "admin-suppression" && currentUser.role === "admin" && (
          <AdminSuppressionView
            suppressions={suppressions}
            onAddSuppression={handleAddSuppression}
            onRemoveSuppression={handleRemoveSuppression}
          />
        )}
      </main>

      {/* Interactive Evidence Drawer - Restricted to Admin Only */}
      {currentUser.role === "admin" && (
        <LeadDetailDrawer lead={evidenceLead} onClose={() => setEvidenceLead(null)} />
      )}

      {/* Footer (AR Shakir / Financy Clean Footer) */}
      <footer className="border-t border-slate-100 bg-white py-8 mt-16 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-slate-800 text-sm tracking-tight">AusLeads<span className="text-indigo-600">.</span></span>
            <span>• Australian Business Register Verified Discovery</span>
          </div>
          <span className="text-slate-400">Spam Act 2003 Compliant • Commercial Electronic Messaging Verified</span>
        </div>
      </footer>
    </div>
  );
}
