export type UserRole = "admin" | "manager" | "member";

export type LeadTier = "Premium" | "Standard" | "Low";

export type OutreachStatus = "New" | "Contacted" | "Follow-up" | "Converted" | "Not Interested";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar: string;
  status: "active" | "pending" | "suspended";
  teamName?: string;
  managerId?: string; // If member, who manages them
  managerName?: string;
  managedUserIds?: string[]; // If manager, which reps they manage
  quota: {
    low: { used: number; total: number };
    standard: { used: number; total: number };
    premium: { used: number; total: number };
  };
  joinedAt: string;
  lastActive: string;
}

export interface EvidenceRecord {
  field: string;
  value: string;
  source_name: string;
  source_url: string;
  confidence: number;
  retrieved_at: string;
  verbatim_quote?: string;
}

export interface Lead {
  id: number;
  business_name: string;
  trading_name?: string;
  trade: string;
  state: string;
  suburb: string;
  postcode?: string;
  address?: string;
  phone: string;
  phone_valid: boolean;
  has_mobile?: boolean;
  phone_type?: string;
  website: string;
  website_live: boolean;
  email_published: string;
  email_status: "valid" | "risky" | "none";
  abn: string;
  abn_status: "Active" | "Cancelled";
  entity_type: string;
  founder_name?: string;
  founder_role?: string;
  founder_source_url?: string;
  licence_number?: string;
  licence_status?: string;
  notes?: string;
  score: number;
  tier: LeadTier;
  evidence: EvidenceRecord[];
  facebook_scraped?: boolean; // a contact detail came from our Facebook page scraper
  assigned_manager_id?: string | null;
  assigned_manager_name?: string | null;
  assigned_at?: string | null;
  assigned_by?: string | null;
  assigned_member_id?: string | null;
  assigned_member_name?: string | null;
  assigned_member_at?: string | null;
  is_claimed?: boolean;
  claimed_at?: string | null;
}

export interface UserLeadAction {
  id: string;
  userId: string;
  userName: string;
  leadId: number;
  businessName: string;
  tier: LeadTier;
  action: "used" | "claimed";
  outreachStatus: OutreachStatus;
  notes: string;
  timestamp: string;
}

export interface SuppressionItem {
  id: string;
  type: "email" | "domain" | "phone";
  value: string;
  reason: string;
  addedAt: string;
}

export type LeadQualityTag =
  | "High Quality"
  | "Interested"
  | "Follow-up"
  | "Invalid Info"
  | "Not Interested"
  | "General";

export interface LeadNote {
  id: string;
  leadId: number;
  userId: string;
  userName: string;
  userRole: UserRole;
  userAvatar?: string;
  content: string;
  qualityTag: LeadQualityTag;
  createdAt: string;
  updatedAt: string;
}
