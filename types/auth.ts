export type Role = 'owner' | 'manager' | 'encargado' | 'super_admin' | 'staff'

export interface UserProfile {
  id: string
  email: string
  full_name: string | null
}

export interface Organization {
  id: string
  name: string
  slug: string
  plan: 'starter' | 'pro' | 'enterprise'
}

export interface Membership {
  id: string
  user_id: string
  org_id: string
  location_id?: string
  role: Role
  is_active: boolean
  organization: Organization
  /** The location itself. Show this name, not the organization's: one owner can have several. */
  location?: { id: string; name: string } | null
}

export interface AuthUser {
  profile: UserProfile
  /** Active memberships, always in the same order: by location name */
  memberships: Membership[]
  /** The membership the user has selected for this session */
  activeMembership: Membership | null
  /**
   * Membership of the location this user picked last on this browser. Survives sign-out;
   * null if they never picked one or it is no longer an active location of theirs.
   * It is a suggestion for the picker and never decides activeMembership.
   */
  lastMembership: Membership | null
}
