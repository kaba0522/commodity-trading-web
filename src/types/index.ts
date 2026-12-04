/** Shared domain types for the KKPK admin console. */

export type ScreenKey =
  | 'dash'
  | 'users'
  | 'listings'
  | 'bulk-listings'
  | 'negotiations'
  | 'trades'
  | 'settings'
  | 'commodities'
  | 'audit'
  | 'freight'
  | 'brokers'
  | 'commissions'
  | 'notifications';

export interface NavItem {
  key: ScreenKey;
  label: string;
  badge: string;
}

export interface UserRecord {
  id: number;
  /** Backend user id when loaded live (derived from listing owners). */
  backendId?: string;
  firm: string;
  owner: string;
  phone: string;
  modes: string[];
  status: 'Active' | 'Pending' | 'Suspended';
  backendStatus?: string;
  invitedBy: string;
  lastActive: string;
  paymentTerms: string;
}

export interface Invite {
  id: number;
  /** Firm name captured when the invite was created (blank for live invites). */
  firm: string;
  /** Invitee mobile number, formatted for display. */
  phone?: string;
  meta: string;
  /** Backend UUID when loaded live (invites API). Local rows omit it. */
  backendId?: string;
}

export type ListingSide = 'SELL' | 'BUY';

export interface ListingRow {
  id: number;
  side: ListingSide;
  firm: string;
  subEntity: string;
  item: string;
  quality: string;
  category: string;
  brand: string;
  weight: string;
  quantityBags?: number | null;
  price: number | null;
  status: 'Active' | 'Traded' | 'Price expired' | 'Unlisted' | 'N/A';
  validUntil: string;
  /** Backend UUID when loaded live (listings API). Local rows omit it. */
  backendId?: string;
}

export interface NegoMessage {
  who: string;
  side: 'buyer' | 'seller' | 'admin';
  price: string;
  time: string;
}

export interface Negotiation {
  id: number;
  backendId?: string;
  createdAt?: string;
  item: string;
  seller: string;
  buyer: string;
  bags: number;
  standing: number;
  state: 'Active' | 'Stalled' | 'Near expiry' | 'Completed';
  expiry: string;
  urgent: boolean;
  thread: NegoMessage[];
}

export interface Trade {
  code: string;
  item: string;
  seller: string;
  buyer: string;
  bags: number;
  price: number;
  broker: string;
}

/** A broker record from GET /api/v1/brokers. */
export interface BrokerUser {
  id: string;
  name: string | null;
  phone: string;
}

export type CommissionType = 'per_bag' | 'percent';
export type BrokerLoginStatus = 'logged_in' | 'invite_pending' | 'inactive' | 'no_invite';

/** Commission lives on the category or the broker's own rate list — not here. */
export interface Broker {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  /** Set on the broker's first OTP login. */
  userId: string | null;
  loginStatus: BrokerLoginStatus;
  createdById: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: BrokerUser | null;
  updatedBy: BrokerUser | null;
  /** Included only on GET /:id */
  tradeCount?: number;
}

export interface FreightRoute {
  id: number;
  /** Backend UUID when loaded live (freight API). */
  backendId?: string;
  origin: string;
  dest: string;
  low: number | null;
  high: number | null;
  capacity: string;
  status: 'Published' | 'Pending review' | 'Price expired';
}

export interface AuditEntry {
  when: string;
  admin: string;
  action: string;
  entity: string;
  before: string;
  after: string;
}

export interface QueueItem {
  count: string;
  title: string;
  meta: string;
  action: string;
  target: ScreenKey;
  tone: 'info' | 'warn' | 'bad';
}

export interface ActivityItem {
  time: string;
  text: string;
}
