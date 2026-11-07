/**
 * Global Application Configuration & Feature Flags
 * 
 * ============================================================================
 * FEATURE_FLAGS.ENABLE_QUOTA_LIMITS:
 * ============================================================================
 * - When `false` (CURRENT):
 *     1. All quota limits are bypassed. Every user (Member, Manager, Admin) has
 *        100% full, unrestricted visibility and claim access to every lead.
 *     2. The "MONTHLY DISCOVERY ALLOWANCE" limit ribbon at the top is hidden.
 *     3. No quota alert popups or deduction blocks.
 * 
 * - When `true` (TO RESTORE LATER):
 *     1. Monthly quota limits (50 Low / 10 Standard / 5 Premium) are enforced.
 *     2. The discovery allowance ribbon and per-tier badge counters are displayed.
 * 
 * To revert back to the limited quota model anytime, simply change `false` to `true` below!
 */
export const FEATURE_FLAGS = {
  ENABLE_QUOTA_LIMITS: false,
} as const;
