/**
 * Typed client for every backend route (D:\Tradding_backend\routes),
 * verified against the route/controller/service sources.
 *
 * Admin-only story: the backend enforces admin access server-side via
 * `requireRole(['admin'])` (middleware/auth.js). This module marks each
 * function with the roles the backend requires so the UI can:
 *  - call admin routes only for admin sessions (see RequireAdmin in App.tsx),
 *  - surface 403s honestly instead of inventing endpoints.
 *
 * Routes with NO backend endpoint remain unavailable rather than being
 * simulated (negotiations and trades).
 */
import { api, buildQuery } from './api';

/* ---------- shared ---------- */

/** Backend stores phones as +91XXXXXXXXXX (lib/validators.js). */
export function toE164Indian(digits10: string): string {
  return `+91${digits10}`;
}

/* ---------- auth (routes/auth.js — public) ---------- */

export interface BackendUser {
  id: string;
  phone: string;
  name: string | null;
  firmName: string | null;
  roles: string[];
  status: string;
  deletedAt?: string | null;
  city: string | null;
  firmNotes?: string | null;
  defaultPaymentTerms?: number | null;
  defaultWeightKg?: number | null;
  invitedBy?: string | null;
  tosAcceptedVersion: number | null;
  tosAcceptedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface VerifyOtpResult {
  accessToken: string;
  refreshToken: string;
  user: BackendUser;
}

export const authApi = {
  /** POST /auth/login { phone } — sends the OTP (dev backend: code is 1111). */
  login: (phoneE164: string) =>
    api.post<{ message: string }>('/auth/login', { phone: phoneE164 }),
  /** POST /auth/verify-otp { phone, otp } — note the field is `otp`. */
  verifyOtp: (phoneE164: string, otp: string) =>
    api.post<VerifyOtpResult>('/auth/verify-otp', { phone: phoneE164, otp }),
  /** POST /auth/refresh { refreshToken } — returns a fresh access token only. */
  refresh: (refreshToken: string) =>
    api.post<{ accessToken: string }>('/auth/refresh', { refreshToken }),
  /** POST /auth/logout { refreshToken } — revokes the token server-side. */
  logout: (refreshToken: string) =>
    api.post<{ message: string }>('/auth/logout', { refreshToken }),
};

/* ---------- users / profile (routes/users.js) ---------- */

export interface BackendUserPickerFilters {
  search?: string;
  role?: 'buyer' | 'seller' | 'broker' | 'admin';
  status?: 'active' | 'suspended' | 'deactivated';
  page?: number;
  limit?: number;
}

export interface BackendUserProfilePatch {
  name?: string;
  firmName?: string;
  city?: string;
  firmNotes?: string;
  defaultPaymentTerms?: number | null;
  defaultWeightKg?: number;
}

export type BackendUserStatus = 'active' | 'suspended';

export interface BackendUserStatusResult {
  id: string;
  name: string | null;
  firmName: string | null;
  phone: string;
  roles: string[];
  status: BackendUserStatus;
  deletedAt: string | null;
  statusReason: string | null;
  statusChangedAt: string;
  statusChangedById: string;
  closedNegotiations: number;
}

export const usersApi = {
  /** GET /users — admin picker; only users who have logged in at least once. */
  list: (f: BackendUserPickerFilters = {}) =>
    api.getPage<BackendUser[]>(`/users${buildQuery({
      search: f.search, role: f.role, status: f.status, page: f.page, limit: f.limit,
    })}`),
  /** PATCH /users/:id/status — admin suspend/reactivate with an audit reason. */
  setStatus: (id: string, status: BackendUserStatus, reason: string) =>
      api.patch<BackendUserStatusResult>(`/users/${encodeURIComponent(id)}/status`, { status, reason }),
  /** GET /users/me — the logged-in account's own profile. */
  me: () => api.get<BackendUser>('/users/me'),
  /** PATCH /users/me — self-service profile edit. */
  updateMe: (patch: BackendUserProfilePatch) => api.patch<BackendUser>('/users/me', patch),
};

/* ---------- invites (routes/invites.js — admin OR broker) ---------- */

export type RoleHint = 'buyer' | 'seller' | 'broker';

export interface BackendInvite {
  id: string;
  phone: string;
  roleHint: string;
  status: 'pending' | 'accepted' | 'revoked';
  invitedById: string | null;
  createdAt: string;
}

export interface InviteFilters {
  status?: string;
  phone?: string;
  roleHint?: string;
  page?: number;
  limit?: number;
}

export const invitesApi = {
  /** GET /invites?status=&phone=&roleHint=&page=&limit= */
  list: (f: InviteFilters = {}) =>
    api.getPage<BackendInvite[]>(`/invites${buildQuery({
      status: f.status, phone: f.phone, roleHint: f.roleHint,
      page: f.page, limit: f.limit,
    })}`),
  /** POST /invites { phone, roleHint: 'buyer'|'seller' } */
  send: (phoneE164: string, roleHint: RoleHint) =>
    api.post<BackendInvite>('/invites', { phone: phoneE164, roleHint }),
  /** PATCH /invites/:id/cancel */
  cancel: (id: string) =>
    api.patch<BackendInvite>(`/invites/${id}/cancel`, {}),
};

/* ---------- listings (routes/listings.js — authenticated + ToS gate) ---------- */

export type BackendListingSide = 'SELL' | 'BUY';
export type BackendListingStatus = 'active' | 'price_expired' | 'na' | 'withdrawn' | 'traded';

export interface BackendListingUser {
  id?: string;
  name: string | null;
  firmName: string | null;
  phone?: string;
  city?: string | null;
  roles?: string[];
}

export interface BackendListing {
  id: string;
  side: BackendListingSide;
  userId: string;
  categoryId: string;
  commodityId: string;
  qualityId: string | null;
  itemName: string;
  quality: string | null;
  /** Seller's own brand (SELL only). BUY rows always carry null. */
  sellerQuality: string | null;
  quantityBags: number | null;
  /** Remaining bags after trades — a new quantity save resets this value. */
  availabilityBags: number | null;
  weightKg: number | null;
  price: number | null;
  currency: string;
  photoUrls: string[];
  videoUrls: string[];
  moisture: string | null;
  color: string | null;
  size: string | null;
  paymentTerms: number | null;
  notes: string | null;
  status: BackendListingStatus;
  priceValidUntil: string | null;
  createdAt: string;
  user?: BackendListingUser;
}

export interface BackendListingOwner {
  id: string;
  name: string | null;
  firmName: string | null;
  phone: string;
  roles: string[];
  city: string | null;
  status: 'active' | 'suspended' | 'deactivated';
  defaultPaymentTerms: number | null;
}

export interface ListingOwnerFilters {
  search?: string;
  role?: 'buyer' | 'seller' | 'broker' | 'admin';
  status?: BackendListingOwner['status'];
  page?: number;
  limit?: number;
}

export const listingOwnersApi = {
  /** GET /users — admin picker for creating listings on behalf of an owner. */
  list: (f: ListingOwnerFilters = {}) =>
    api.getPage<BackendListingOwner[]>(`/users${buildQuery({
      search: f.search, role: f.role, status: f.status,
      page: f.page, limit: f.limit,
    })}`),
};

export interface ListingFilters {
  side: BackendListingSide;
  status?: string;
  categoryId?: string;
  commodityId?: string;
  userId?: string;
  itemName?: string;
  createdFrom?: string;
  createdTo?: string;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
}

interface ListingCreateBase {
  ownerUserId?: string;
  categoryId: string;
  commodityId: string;
  /** Optional — omit or null when the listing has no admin-defined quality. */
  qualityId?: string | null;
  quantityBags: number;
}

export type ListingCreateBody =
  | (ListingCreateBase & {
  side: 'BUY';
  weightKg?: number | null;
  paymentTerms?: number | null;
})
  | (ListingCreateBase & {
  side: 'SELL';
  /** Seller's own free-text brand — NOT the admin quality dropdown. */
  sellerQuality?: string | null;
  weightKg?: number | null;
  /** Omit (or null) for "not available today" / status na. */
  price?: number | null;
  photoUrls?: string[];
  videoUrls?: string[];
  moisture?: string | null;
  color?: string | null;
  size?: string | null;
  /** Omit / null / "" to copy the owner's profile default. */
  paymentTerms?: number | null;
  notes?: string | null;
});

export interface BulkConfirmListingRow {
  rowIndex: number;
  categoryId: string;
  commodityId: string;
  /** Optional — omit, null or "" for no quality. */
  qualityId?: string | null;
  quantityBags: number;
  /** SELL-only fields; a BUY row must not carry them. */
  weightKg?: number | null;
  price?: number | null;
  paymentTerms?: number | null;
  notes?: string | null;
  moisture?: string | null;
  color?: string | null;
  size?: string | null;
  sellerQuality?: string | null;
}

export interface BulkConfirmListingsResult {
  created: Array<{ rowIndex: number; listingId: string }>;
  updated: Array<{ rowIndex: number; listingId: string }>;
  failed: Array<{ rowIndex: number; reason: string }>;
}

/** How a sheet cell was matched to the live taxonomy. */
export type BulkNameMatch = 'exact' | 'fuzzy' | 'unresolved' | 'none';

export interface BulkNameSuggestion {
  id: string;
  name: string;
  similarity: number;
}

export interface BulkUploadResolved {
  categoryId: string | null;
  categoryMatch: BulkNameMatch;
  categorySuggestion: BulkNameSuggestion | null;
  commodityId: string | null;
  commodityMatch: BulkNameMatch;
  commoditySuggestion: BulkNameSuggestion | null;
  itemName: string | null;
  qualityId: string | null;
  qualityMatch: BulkNameMatch;
  qualitySuggestion: BulkNameSuggestion | null;
  quality: string | null;
  quantityBags: number | null;
  // SELL-only fields; absent on a BUY preview row.
  weightKg?: number | null;
  price?: number | null;
  paymentTerms?: number | null;
  paymentTermsSource?: 'row' | 'existing_listing' | 'profile_default' | null;
  notes?: string | null;
  moisture?: string | null;
  color?: string | null;
  size?: string | null;
  sellerQuality?: string | null;
}

export interface BulkUploadRow {
  rowIndex: number;
  raw: Record<string, unknown>;
  resolved: BulkUploadResolved;
  /** Id of the live listing/requirement this row would update, if any. */
  willUpdateExisting: string | null;
  errors: string[];
  ready: boolean;
}

export interface BulkUploadResult {
  side: BackendListingSide;
  ownerUserId: string;
  summary: { totalRows: number; readyRows: number; needsReviewRows: number };
  rows: BulkUploadRow[];
}

export interface ListingUpdateBody {
  categoryId?: string;
  commodityId?: string;
  /** null clears the quality; omitting keeps the current one. */
  qualityId?: string | null;
  quantityBags?: number;
  weightKg?: number;
  /** SELL only — must be a positive number; omitting keeps the price. */
  price?: number;
  /** null / "" re-applies the owner's current profile default. */
  paymentTerms?: number | null;
  photoUrls?: string[];
  videoUrls?: string[];
  moisture?: string | null;
  color?: string | null;
  size?: string | null;
  notes?: string | null;
  /** SELL only — string sets it, null / "" clears it. */
  sellerQuality?: string | null;
}

export const listingsApi = {
  /**
   * GET /listings?side=&status=&... — admin sessions see every user's rows
   * across both sides and all statuses (services/listing.service.js).
   */
  list: (f: ListingFilters) =>
    api.getPage<BackendListing[]>(`/listings${buildQuery({
      side: f.side, status: f.status, categoryId: f.categoryId,
      commodityId: f.commodityId, userId: f.userId, itemName: f.itemName,
      createdFrom: f.createdFrom, createdTo: f.createdTo,
      minPrice: f.minPrice, maxPrice: f.maxPrice,
      page: f.page, limit: f.limit,
    })}`),
  /** POST /listings — qualityId is optional; submit a UUID when set, never its label. */
  create: (body: ListingCreateBody) =>
    api.post<BackendListing>('/listings', body),
  /**
   * GET /listings/template?side= — binary .xlsx workbook with live-taxonomy
   * dropdowns. SELL (default) has 12 columns (incl. Seller Quality); BUY has 4.
   */
  downloadTemplate: (side: BackendListingSide) =>
    api.getBlob(`/listings/template${buildQuery({ side })}`),
  /**
   * POST /listings/bulk-upload — multipart parse/preview only. Nothing is
   * written; the response's `side` + `ownerUserId` must be sent to bulk-confirm.
   */
  bulkUpload: (file: File, side: BackendListingSide, ownerUserId?: string) => {
    const body = new FormData();
    body.append('file', file);
    body.append('side', side);
    if (ownerUserId) body.append('ownerUserId', ownerUserId);
    return api.postForm<BulkUploadResult>('/listings/bulk-upload', body);
  },
  /**
   * POST /listings/bulk-confirm — commits previewed rows. side defaults to SELL;
   * ownerUserId is required for an admin and omitted for a seller's own sheet.
   */
  bulkConfirm: (
    rows: BulkConfirmListingRow[],
    side: BackendListingSide = 'SELL',
    ownerUserId?: string,
  ) =>
    api.post<BulkConfirmListingsResult>('/listings/bulk-confirm', {
      rows,
      side,
      ...(ownerUserId ? { ownerUserId } : {}),
    }),
  /**
   * PATCH /listings/bulk-price — delta applies to all of your own SELL rows
   * when listingIds is omitted; set-many updates a distinct price/qty per row.
   */
  bulkPrice: (body: {
    mode: 'delta';
    listingIds?: string[];
    value: number;
  } | {
    mode: 'set-many';
    updates: Array<{ listingId: string; price?: number; quantityBags?: number }>;
  }) => api.patch<{
    updated: BackendListing[];
    skipped: Array<{ id: string; reason: string }>;
  }>('/listings/bulk-price', body),
  /** GET /listings/:id */
  getById: (id: string) => api.get<BackendListing>(`/listings/${id}`),
  /** PATCH /listings/:id — admins may edit on behalf of the owner; edits are audited. */
  update: (id: string, patch: ListingUpdateBody) =>
    api.patch<BackendListing>(`/listings/${id}`, patch),
  /** PATCH /listings/:id/withdraw - owner-only. */
  withdraw: (id: string) =>
    api.patch<BackendListing>(`/listings/${id}/withdraw`, {}),
  /**
   * PATCH /listings/:id/restore - undo a withdrawal (admin/owner).
   * SELL: send { price } to restore as active, or omit it to restore as N/A.
   * BUY: omit the body (sending a price is rejected).
   */
  restore: (id: string, body?: { price: number | null }) =>
    api.patch<BackendListing>(`/listings/${id}/restore`, body),
  /** PATCH /listings/:id/force-expire — admin only. */
  forceExpire: (id: string) =>
    api.patch<BackendListing>(`/listings/${id}/force-expire`, {}),
};

/* ---------- media upload signatures (photos, videos, voice notes) ---------- */

export type MediaResourceType = 'image' | 'video' | 'audio';

export interface MediaSignResult {
  uploadUrl: string;
  apiKey: string;
  signature: string;
  timestamp: number;
  folder: string;
  allowed_formats: string;
}

export const mediaApi = {
  /**
   * POST /media/sign — image/video for listings, audio for chat voice notes.
   * Audio is signed against Cloudinary's video endpoint (folder voice/<userId>).
   */
  sign: (resourceType: MediaResourceType) =>
    api.post<MediaSignResult>('/media/sign', { resourceType }),
};

/* ---------- listing activity directory (derived from listing owners) ---------- */

export interface BackendDirectoryUser {
  id: string;
  name: string | null;
  firmName: string | null;
  phone: string;
  roles: string[];
  /** Newest listing/requirement this user created (ISO string), if any. */
  lastListingAt: string | null;
  /** Payment terms (days) copied onto their most recent listing. */
  paymentTerms: number | null;
}

const DIRECTORY_PAGE_SIZE = 100;
// Admin sessions see every row regardless of status (services/listing.service.js).
const DIRECTORY_STATUSES = 'active,price_expired,na,withdrawn,traded';

/**
 * Preserves listing activity data for the users screen. Listing creation
 * uses listingOwnersApi instead, which includes active users with no listings.
 */
export const userDirectoryApi = {
  list: async (): Promise<BackendDirectoryUser[]> => {
    const byId = new Map<string, BackendDirectoryUser>();

    for (const side of ['SELL', 'BUY'] as const) {
      let page = 1;
      let totalPages = 1;
      do {
        const { data, meta } = await listingsApi.list({
          side,
          status: DIRECTORY_STATUSES,
          page,
          limit: DIRECTORY_PAGE_SIZE,
        });

        for (const listing of data) {
          const owner = listing.user;
          const id = listing.userId;
          if (!owner || !id) continue;

          const latestAt = listing.createdAt || null;
          const terms = typeof listing.paymentTerms === 'number' ? listing.paymentTerms : null;
          const existing = byId.get(id);

          if (!existing) {
            byId.set(id, {
              id,
              name: owner.name,
              firmName: owner.firmName,
              phone: owner.phone ?? '',
              roles: owner.roles ?? [],
              lastListingAt: latestAt,
              paymentTerms: terms,
            });
            continue;
          }

          if (latestAt && (!existing.lastListingAt || latestAt > existing.lastListingAt)) {
            existing.lastListingAt = latestAt;
            if (terms != null) existing.paymentTerms = terms;
          } else if (existing.paymentTerms == null && terms != null) {
            existing.paymentTerms = terms;
          }
          if (!existing.name && owner.name) existing.name = owner.name;
          if (!existing.firmName && owner.firmName) existing.firmName = owner.firmName;
          if (!existing.phone && owner.phone) existing.phone = owner.phone;
          if (!existing.roles.length && owner.roles?.length) existing.roles = owner.roles;
        }

        totalPages = meta?.totalPages ?? 1;
        page += 1;
      } while (page <= totalPages);
    }

    return [...byId.values()].sort((a, b) => {
      const an = (a.firmName || a.name || a.phone).toLowerCase();
      const bn = (b.firmName || b.name || b.phone).toLowerCase();
      return an.localeCompare(bn) || a.id.localeCompare(b.id);
    });
  },
};

/* ---------- freight (routes/freight.js — authenticated; writes: admin) ---------- */

export interface BackendFreightRoute {
  id: string;
  originName: string;
  destinationName: string;
  priceLow: number | null;
  priceHigh: number | null;
  unit: string;
  truckCapacity: string | null;
  priceValidUntil: string | null;
  status: 'active' | 'price_expired';
  updatedAt: string;
}

export interface FreightFilters {
  origin?: string;
  destination?: string;
  page?: number;
  limit?: number;
}

export interface FreightUploadRow {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  action: 'create' | 'update' | null;
  data: {
    originName: string;
    destinationName: string;
    priceLow: number | null;
    priceHigh: number | null;
    unit: string;
    truckCapacity: string | null;
  } | null;
  previous: { priceLow: number | null; priceHigh: number | null } | null;
}

export interface FreightUploadPreview {
  summary: {
    totalRows: number;
    toCreate: number;
    toUpdate: number;
    invalidRows: number;
    canCommit: boolean;
  };
  rows: FreightUploadRow[];
}

export interface FreightRouteBody {
  originName?: string;
  destinationName?: string;
  priceLow?: number | null;
  priceHigh?: number | null;
  unit?: string;
  truckCapacity?: string | null;
}

export const freightApi = {
  /** GET /freight?origin=&destination=&page=&limit= */
  list: (f: FreightFilters = {}) =>
    api.getPage<BackendFreightRoute[]>(`/freight${buildQuery({
      origin: f.origin,
      destination: f.destination,
      page: f.page,
      limit: f.limit,
    })}`),
  /** POST /freight — admin only; send priceLow and/or priceHigh. */
  create: (body: FreightRouteBody) => api.post<BackendFreightRoute>('/freight', body),
  /** PATCH /freight/:id — admin only; any subset of route fields. */
  update: (id: string, body: FreightRouteBody) =>
    api.patch<BackendFreightRoute>(`/freight/${id}`, body),
  /** DELETE /freight/:id — admin only, 204. */
  remove: (id: string) => api.del(`/freight/${id}`),
  /** POST /freight/upload/preview — admin only; multipart field `file`. */
  previewUpload: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return api.postForm<FreightUploadPreview>('/freight/upload/preview', body);
  },
  /** POST /freight/upload/commit — admin only; multipart field `file`. */
  commitUpload: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return api.postForm<{ created: number; updated: number; totalRows: number }>('/freight/upload/commit', body);
  },
  /** GET /freight/template — admin only binary .xlsx download. */
  downloadTemplate: () => api.getBlob('/freight/template'),
};

/* ---------- settings (routes/settings.js — read: authed, PATCH: admin) ---------- */

export interface BackendSetting {
  key: string;
  value: unknown;
  updatedBy: string | null;
  updatedAt: string;
}

export type KnownSettingKey =
  | 'price_expiry_time' | 'freight_expiry_time'
  | 'offer_expiry_time' | 'market_open_time'
  | 'offer_cutoff_hours' | 'max_counters_per_side'
  | 'min_offer_pct' | 'notification_max_attempts';

export interface SettingFilters {
  key?: string;
  page?: number;
  limit?: number;
}

export const settingsApi = {
  /** GET /settings?key=&page=&limit= — any authenticated user. */
  list: (f: SettingFilters = {}) =>
    api.getPage<BackendSetting[]>(`/settings${buildQuery({
      key: f.key, page: f.page, limit: f.limit,
    })}`),
  /** GET /settings/:key */
  getByKey: (key: string) => api.get<BackendSetting>(`/settings/${encodeURIComponent(key)}`),
  /** PATCH /settings/:key { value } — upsert, requireRole(['admin']). */
  update: (key: string, value: unknown) =>
    api.patch<BackendSetting>(`/settings/${encodeURIComponent(key)}`, { value }),
};

/* ---------- commodity categories (authenticated + ToS; writes: admin) ---------- */

export interface BackendCategory {
  id: string;
  name: string;
  commodityCount?: number;
  commoditiesWithoutQualities?: number;
  listingCount?: number;
  createdAt?: string;
}

export type CategoryFilter =
  | 'all' | 'ready' | 'withListings' | 'noCommodity' | 'noQuality' | 'noListings';

export interface CategoryFilters {
  filter?: CategoryFilter;
  name?: string;
  page?: number;
  limit?: number;
}

export const categoriesApi = {
  /** GET /commodity-categories?filter=&name=&page=&limit= */
  list: (f: CategoryFilters = {}) =>
    api.getPage<BackendCategory[]>(`/commodity-categories${buildQuery({
      filter: f.filter, name: f.name, page: f.page, limit: f.limit ?? 100,
    })}`),
  /** POST /commodity-categories { name } — admin only. */
  create: (name: string) =>
    api.post<BackendCategory>('/commodity-categories', { name }),
  /** PATCH /commodity-categories/:id { name } — admin only. */
  rename: (id: string, name: string) =>
    api.patch<BackendCategory>(`/commodity-categories/${id}`, { name }),
  /** DELETE /commodity-categories/:id — admin only, 204. 409 if referenced. */
  remove: (id: string) => api.del(`/commodity-categories/${id}`),
};

/* ---------- commodities (authenticated + ToS; writes: admin) ---------- */

export interface BackendCommodity {
  id: string;
  categoryId: string;
  name: string;
  qualityCount?: number;
  createdAt?: string;
  category?: { name: string };
}

export interface CommodityFilters {
  categoryId?: string;
  name?: string;
  page?: number;
  limit?: number;
}

export const commoditiesApi = {
  /** GET /commodities?categoryId=&name=&page=&limit= */
  list: (f: CommodityFilters = {}) =>
    api.getPage<BackendCommodity[]>(`/commodities${buildQuery({
      categoryId: f.categoryId, name: f.name, page: f.page, limit: f.limit ?? 100,
    })}`),
  /** POST /commodities { categoryId, name } — admin only. */
  create: (categoryId: string, name: string) =>
    api.post<BackendCommodity>('/commodities', { categoryId, name }),
  /** PATCH /commodities/:id { name?, categoryId? } — admin only. */
  update: (id: string, patch: { name?: string; categoryId?: string }) =>
    api.patch<BackendCommodity>(`/commodities/${id}`, patch),
  /** DELETE /commodities/:id — admin only, 204. */
  remove: (id: string) => api.del(`/commodities/${id}`),
};

/* ---------- qualities (routes/qualities.js — authenticated; writes: admin) ---------- */

export interface BackendQuality {
  id: string;
  commodityId: string;
  name: string;
  createdAt: string;
  commodity?: {
    name: string;
    categoryId: string;
    category?: { name: string };
  };
}

export interface QualityBulkCreateResult {
  created: BackendQuality[];
  skipped: string[];
}

export interface QualityFilters {
  commodityId?: string;
  name?: string;
  page?: number;
  limit?: number;
}

export const qualitiesApi = {
  /** GET /qualities?commodityId=&name=&page=&limit= */
  list: (f: QualityFilters = {}) =>
    api.getPage<BackendQuality[]>(`/qualities${buildQuery({
      commodityId: f.commodityId, name: f.name, page: f.page, limit: f.limit ?? 20,
    })}`),
  /** POST /qualities { commodityId, name } — admin only. */
  create: (commodityId: string, name: string) =>
    api.post<BackendQuality>('/qualities', { commodityId, name }),
  /** POST /qualities { commodityId, names } — admin only, idempotent bulk create. */
  createMany: (commodityId: string, names: string[]) =>
    api.post<QualityBulkCreateResult>('/qualities', { commodityId, names }),
  /** PATCH /qualities/:id { name } — admin only. */
  rename: (id: string, name: string) =>
    api.patch<BackendQuality>(`/qualities/${id}`, { name }),
  /** DELETE /qualities/:id — admin only, 204. */
  remove: (id: string) => api.del(`/qualities/${id}`),
};

/* ---------- ToS (routes/tos.js — authenticated; gate for listings writes) ---------- */

export interface TosStatus {
  needsAcceptance: boolean;
  currentVersion: {
    version: number;
    termsUrl: string | null;
    privacyUrl: string | null;
    effectiveDate: string;
  };
  acceptedVersion: number | null;
  acceptedAt: string | null;
}

export const tosApi = {
  /** GET /tos/status */
  status: () => api.get<TosStatus>('/tos/status'),
  /** POST /tos/accept { version } */
  accept: (version: number) => api.post<TosStatus>('/tos/accept', { version }),
};

/* ---------- brokers, commissions and trades (API §22–§22C) ---------- */

export interface BackendBrokerUser {
  id: string;
  name: string | null;
  phone: string;
}

/** Commission rates are per_bag (₹ per bag) or percent; "flat" was retired. */
export type BackendCommissionType = 'per_bag' | 'percent';
export type BackendLoginStatus = 'logged_in' | 'invite_pending' | 'inactive' | 'no_invite';
export type BackendCommissionLevel = 'category' | 'commodity';
/** `broker_pending` is returned while the buyer has not chosen a broker yet. */
export type BackendCommissionStatus = 'set' | 'not_set' | 'broker_pending' | 'none';
export type BackendCommissionSource =
  | 'broker_commodity' | 'broker_category' | 'category_default' | 'manual';

export interface BackendBroker {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  /** Broker's app account; null until their first OTP login. */
  userId: string | null;
  /** Computed on every read by the backend. */
  loginStatus: BackendLoginStatus;
  createdById: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: BackendBrokerUser | null;
  updatedBy: BackendBrokerUser | null;
  /** Only included on GET /:id */
  tradeCount?: number;
}

export interface BrokerListFilters {
  search?: string;
  active?: boolean;
  page?: number;
  limit?: number;
}

/** Commission is never set on a broker: only name + phone are accepted. */
export interface BrokerCreateBody {
  name: string;
  phone: string;
}

export interface BrokerPatchBody {
  name?: string;
  phone?: string;
}

export interface BackendBrokerOption {
  id: string;
  name: string;
}

export interface BackendTradeParty {
  id: string;
  name: string | null;
  firmName: string | null;
  phone?: string | null;
  city?: string | null;
}

export interface BackendTradeBroker {
  id: string;
  name: string | null;
  phone?: string | null;
}

/** The trade embeds the listing summary; there is no top-level `commodity`. */
export interface BackendTradeListing {
  id: string;
  itemName: string;
  side?: string;
  status?: string;
  weightKg?: number | null;
  category?: { id: string; name: string } | null;
  commodity?: { id: string; name: string } | null;
  quality?: { id: string; name: string } | null;
}

export interface BackendTrade {
  id: string;
  negotiationId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  commodityId: string;
  quality: string | null;
  finalPrice: number;
  quantityBags: number;
  paymentTerms: number | null;
  status: 'confirmed' | 'cancelled';
  confirmedAt: string | null;
  brokerId: string | null;
  broker: BackendTradeBroker | null;
  isSelf: boolean;
  brokerSelectedAt?: string | null;
  brokerSelectedById?: string | null;
  brokerPending?: boolean;
  buyerCanChooseBroker?: boolean;
  cancelledAt: string | null;
  cancelReason?: string | null;
  cancelledByAdmin?: boolean | null;
  commissionStatus: BackendCommissionStatus;
  commissionType: BackendCommissionType | null;
  commissionRate: number | null;
  commissionAmount: number | null;
  commissionCategoryId: string | null;
  commissionSource: BackendCommissionSource | null;
  commissionSetById?: string | null;
  commissionSetAt?: string | null;
  uiStatus?: string;
  myRole?: string | null;
  buyer: BackendTradeParty;
  seller: BackendTradeParty;
  listing: BackendTradeListing;
  /** Older backend versions returned a top-level commodity instead. */
  commodity?: { id: string; name: string } | null;
  /** Older backend versions used these fields. */
  brokerNameFreetext?: string | null;
  dealMsgSentAt?: string | null;
  cancelledByAdminId?: string | null;
}

export interface CommissionRateBody {
  commissionType: BackendCommissionType;
  commissionRate: number;
}

/** GET /commissions — one row per category, isSet=false when no rate exists. */
export interface BackendCategoryCommission {
  categoryId: string;
  categoryName: string;
  isSet: boolean;
  commissionType: BackendCommissionType | null;
  commissionRate: number | null;
  createdBy: BackendBrokerUser | null;
  updatedBy: BackendBrokerUser | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BackendCategoryCommissionRate {
  id: string;
  categoryId: string;
  categoryName?: string;
  commissionType: BackendCommissionType;
  commissionRate: number;
  createdById: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BackendBrokerCommissionRate {
  id: string;
  brokerId: string;
  level: BackendCommissionLevel;
  categoryId: string;
  categoryName: string;
  commodityId: string | null;
  commodityName: string | null;
  commissionType: BackendCommissionType;
  commissionRate: number;
  createdBy: BackendBrokerUser | null;
  updatedBy: BackendBrokerUser | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrokerCommissionRateBody extends CommissionRateBody {
  categoryId: string;
  /** Omit / null / "" for a whole-category rate. */
  commodityId?: string | null;
}

export interface RemoveBrokerRatesResult {
  level: BackendCommissionLevel;
  deleted: number;
}

/** Subset returned by PATCH /trades/:id/commission. */
export type BackendTradeCommissionResult = Pick<
  BackendTrade,
  | 'id' | 'commissionStatus' | 'commissionType' | 'commissionRate' | 'commissionAmount'
  | 'commissionCategoryId' | 'commissionSource' | 'commissionSetById' | 'commissionSetAt'
>;

export interface BrokerTradeFilters {
  status?: 'confirmed' | 'cancelled';
  page?: number;
  limit?: number;
}

export const brokersApi = {
  /** GET /brokers?search=&active=&page=&limit= — admin only. */
  list: (f: BrokerListFilters = {}) =>
    api.getPage<BackendBroker[]>(`/brokers${buildQuery({
      search: f.search,
      active: f.active !== undefined ? String(f.active) : undefined,
      page: f.page,
      limit: f.limit,
    })}`),
  /** GET /brokers/:id — admin only; includes tradeCount. */
  getById: (id: string) => api.get<BackendBroker>(`/brokers/${id}`),
  /** POST /brokers — admin only; creates the broker's pending invite too. */
  create: (body: BrokerCreateBody) => api.post<BackendBroker>('/brokers', body),
  /** PATCH /brokers/:id — name and (before first login) phone only. */
  update: (id: string, body: BrokerPatchBody) => api.patch<BackendBroker>(`/brokers/${id}`, body),
  /** DELETE /brokers/:id — soft delete (sets active = false). Returns updated broker (200). */
  deactivate: (id: string) => api.delTyped<BackendBroker>(`/brokers/${id}`),
  /** PATCH /brokers/:id/reactivate — sets active = true. */
  reactivate: (id: string) => api.patch<BackendBroker>(`/brokers/${id}/reactivate`, {}),
  /** GET /brokers/options — id/name only, active brokers (buyer/seller/admin). */
  options: () => api.get<BackendBrokerOption[]>('/brokers/options'),
  /** GET /brokers/me/trades — the logged-in broker's trades. */
  myTrades: (f: BrokerTradeFilters = {}) =>
    api.getPage<BackendTrade[]>(`/brokers/me/trades${buildQuery({
      status: f.status, page: f.page, limit: f.limit,
    })}`),
  /** GET /brokers/me/trades/:id */
  myTrade: (id: string) => api.get<BackendTrade>(`/brokers/me/trades/${id}`),
};

/** §22A — one default rate per commodity category (admin only). */
export const commissionsApi = {
  list: () => api.get<BackendCategoryCommission[]>('/commissions'),
  set: (categoryId: string, body: CommissionRateBody) =>
    api.put<BackendCategoryCommissionRate>(`/commissions/${categoryId}`, body),
  /** DELETE returns 204. */
  remove: (categoryId: string) => api.del(`/commissions/${categoryId}`),
};

/** §22B — a broker's own rates; commodity beats category beats default. */
export const brokerCommissionsApi = {
  list: (brokerId: string) =>
    api.get<BackendBrokerCommissionRate[]>(`/brokers/${brokerId}/commissions`),
  set: (brokerId: string, body: BrokerCommissionRateBody) =>
    api.put<BackendBrokerCommissionRate>(`/brokers/${brokerId}/commissions`, body),
  removeOne: (brokerId: string, rateId: string) =>
    api.del(`/brokers/${brokerId}/commissions/${rateId}`),
  removeLevel: (brokerId: string, level: BackendCommissionLevel) =>
    api.delTyped<RemoveBrokerRatesResult>(
      `/brokers/${brokerId}/commissions${buildQuery({ level })}`,
    ),
};

export interface TradeFilters {
  status?: 'confirmed' | 'cancelled';
  commissionStatus?: BackendCommissionStatus;
  brokerId?: string;
  buyerId?: string;
  sellerId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

/**
 * PATCH /trades/:id/broker — once-only choice by the buyer.
 * Pass `isSelf: true` (or a null brokerId) to trade without a broker; admins may
 * use this to reassign a broker later.
 */
export type TradeBrokerBody = {
  brokerId?: string | null;
  isSelf?: boolean;
  brokerNameFreetext?: string | null;
};

/** §22C — admin trade list, broker choice, cancellation and commission fill-in. */
export const tradesApi = {
  /** GET /trades/me — the logged-in user's (buyer/seller/broker) trades. */
  mine: (f: TradeFilters = {}) =>
    api.getPage<BackendTrade[]>(`/trades/me${buildQuery({
      status: f.status, commissionStatus: f.commissionStatus,
      brokerId: f.brokerId, buyerId: f.buyerId, sellerId: f.sellerId,
      from: f.from, to: f.to, page: f.page, limit: f.limit,
    })}`),
  /** GET /trades — admin-only list of every trade. */
  list: (f: TradeFilters = {}) =>
    api.getPage<BackendTrade[]>(`/trades${buildQuery({
      status: f.status, commissionStatus: f.commissionStatus,
      brokerId: f.brokerId, buyerId: f.buyerId, sellerId: f.sellerId,
      from: f.from, to: f.to, page: f.page, limit: f.limit,
    })}`),
  /** GET /trades/:id */
  getById: (id: string) => api.get<BackendTrade>(`/trades/${id}`),
  /** PATCH /trades/:id/broker — select a broker or Self. */
  setBroker: (id: string, body: TradeBrokerBody) =>
    api.patch<BackendTrade>(`/trades/${id}/broker`, body),
  /** POST /trades/:id/cancel — admin only. */
  cancel: (id: string) => api.post<BackendTrade>(`/trades/${id}/cancel`, {}),
  /** PATCH /trades/:id/commission — admin fills in not_set commission. */
  setCommission: (tradeId: string, body: CommissionRateBody) =>
    api.patch<BackendTradeCommissionResult>(`/trades/${tradeId}/commission`, body),
};

/* ---------- negotiations (admin oversight + on-behalf actions) ---------- */

export type BackendNegotiationStatus =
  | 'open' | 'closed' | 'declined' | 'expired'
  /** Older backend versions used these names. */
  | 'active' | 'stalled' | 'near_expiry' | 'completed' | 'cancelled';
export type BackendNegotiationRole = 'buyer' | 'seller' | 'admin';

export interface BackendNegotiationParty {
  id: string;
  name: string | null;
  firmName: string | null;
  phone?: string;
}

export interface BackendNegotiationListing {
  id: string;
  itemName: string;
  side?: string;
  status?: string;
  category?: { id: string; name: string } | null;
  commodity?: { id: string; name: string } | null;
  quality?: { id: string; name: string } | null;
  weightKg?: number | null;
  price: number | null;
  priceValidUntil?: string | null;
  quantityBags: number | null;
  availabilityBags?: number | null;
}

export interface BackendNegotiationOffer {
  id: string;
  byUserId: string | null;
  price: number;
  bagsRequested?: number | null;
  type: 'offer' | 'counter' | string;
  status: string;
  counterNumber?: number;
  isSystem?: boolean;
  onBehalf?: boolean;
  onBehalfByAdmin?: string | null;
  messageText?: string | null;
  voiceNoteUrl?: string | null;
  expiresAt?: string | null;
  respondedAt?: string | null;
  createdAt: string;
  /** Older backend versions used these fields. */
  byRole?: BackendNegotiationRole;
  quantityBags?: number | null;
}

export interface BackendNegotiationMessage {
  id: string;
  senderId: string | null;
  type: 'text' | 'offer_card' | 'counter_card' | 'system_event' | string;
  content: string | null;
  offerId: string | null;
  onBehalf?: boolean;
  onBehalfByAdmin?: string | null;
  createdAt: string;
  /** Older backend versions used these fields. */
  senderUserId?: string | null;
  senderRole?: BackendNegotiationRole;
  body?: string;
}

export interface BackendNegotiationCounter {
  max: number;
  buyer: { used: number; left: number };
  seller: { used: number; left: number };
}

export interface BackendNegotiation {
  id: string;
  status: BackendNegotiationStatus;
  closeReason?: string | null;
  closedById?: string | null;
  initiatedById?: string | null;
  turnUserId?: string | null;
  myRole?: string | null;
  isMyTurn?: boolean;
  counters?: BackendNegotiationCounter | null;
  expiresAt: string | null;
  closedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  buyer: BackendNegotiationParty;
  seller: BackendNegotiationParty;
  listing?: BackendNegotiationListing | null;
  /** Only the detail endpoint returns the full arrays; the list returns latestOffer. */
  messages?: BackendNegotiationMessage[];
  offers?: BackendNegotiationOffer[];
  latestOffer?: BackendNegotiationOffer | null;
  trade?: BackendTrade | null;
  /** Older backend versions used these fields. */
  listingId?: string;
  buyerId?: string;
  sellerId?: string;
  currentPrice?: number | null;
  quantityBags?: number | null;
  lastOffer?: BackendNegotiationOffer | null;
}

export interface NegotiationFilters {
  /** The admin ledger needs `scope=all`; the default only returns the caller's threads. */
  scope?: 'all' | 'mine';
  status?: BackendNegotiationStatus;
  buyerId?: string;
  sellerId?: string;
  listingId?: string;
  q?: string;
  page?: number;
  limit?: number;
}

/** On-behalf actions act as the given user and are attributed in the audit log. */
export const negotiationsApi = {
  /** GET /negotiations — admin-only oversight list. */
  list: (f: NegotiationFilters = {}) =>
    api.getPage<BackendNegotiation[]>(`/negotiations${buildQuery({
      scope: f.scope, status: f.status, buyerId: f.buyerId, sellerId: f.sellerId,
      listingId: f.listingId, q: f.q, page: f.page, limit: f.limit,
    })}`),
  /** GET /negotiations/:id — full thread, offers and parties. */
  getById: (id: string) => api.get<BackendNegotiation>(`/negotiations/${id}`),
  /** POST /negotiations/:id/messages — nudge as admin or on behalf of a party. */
  sendMessage: (id: string, body: { message: string; onBehalfOfUserId?: string }) =>
    api.post<BackendNegotiationMessage>(`/negotiations/${id}/messages`, body),
  /** POST /negotiations/:id/offers — relay a counter on behalf of buyer or seller. */
  relayOffer: (id: string, body: {
    price: number;
    side: 'buyer' | 'seller';
    onBehalfOfUserId: string;
  }) => api.post<BackendNegotiationOffer>(`/negotiations/${id}/offers`, body),
  /** POST /negotiations/:id/accept — accept an offer on behalf of a party. */
  acceptOffer: (id: string, body: { offerId?: string; onBehalfOfUserId: string }) =>
    api.post<BackendNegotiation>(`/negotiations/${id}/accept`, body),
  /** POST /negotiations/:id/buy-now — no on-behalf variant exists. */
  buyNow: (id: string) => api.post<BackendTrade>(`/negotiations/${id}/buy-now`, {}),
  /** POST /negotiations/:id/cancel — admin only. */
  cancel: (id: string) => api.post<BackendNegotiation>(`/negotiations/${id}/cancel`, {}),
};

/* ---------- notifications (delivery queue) ---------- */

export type BackendNotificationStatus = 'queued' | 'pending' | 'sent' | 'failed';

/**
 * The live delivery queue returns a template code and rendered SMS text. It
 * does not return title/type/body/channel fields, so the UI must not rely on
 * those names.
 */
export interface BackendNotification {
  id: string;
  user: {
    id: string;
    name: string | null;
    firmName: string | null;
    phone: string;
  } | null;
  template: string;
  /** Fully rendered message, e.g. "New offer ₹950 for 20 bags". */
  text: string;
  payload?: Record<string, unknown>;
  status: BackendNotificationStatus;
  simulated: boolean;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface NotificationFilters {
  status?: BackendNotificationStatus;
  template?: string;
  userId?: string;
  page?: number;
  limit?: number;
}

export const notificationsApi = {
  /** GET /notifications — delivery attempts, newest first. */
  list: (f: NotificationFilters = {}) =>
    api.getPage<BackendNotification[]>(`/notifications${buildQuery({
      status: f.status, template: f.template, userId: f.userId,
      page: f.page, limit: f.limit,
    })}`),
  /** GET /notifications/failed — attempts that exhausted their retries. */
  failed: (f: Omit<NotificationFilters, 'status'> = {}) =>
    api.getPage<BackendNotification[]>(`/notifications/failed${buildQuery({
      template: f.template, userId: f.userId, page: f.page, limit: f.limit,
    })}`),
};

/* ---------- audit logs (routes/audit-logs.js — admin, read-only) ---------- */

export interface BackendAuditActor {
  id: string;
  name: string | null;
  phone: string;
  firmName: string | null;
}

export interface BackendAuditEntry {
  id: string;
  actorUserId: string;
  action: string;
  entity: string;
  entityId: string;
  createdAt: string;
  actor: BackendAuditActor;
  changedFields: string[];
  before?: unknown;
  after?: unknown;
}

export interface BackendAuditFilters {
  actorUserId?: string;
  action?: string;
  /** Broad group, e.g. `commission`; combined with the more granular entity. */
  category?: string;
  entity?: string;
  entityId?: string;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface BackendAuditFilterOptions {
  actions: string[];
  categories?: string[];
  entities: string[];
  actors: BackendAuditActor[];
}

export const auditLogsApi = {
  /** GET /audit-logs — newest first; list rows omit before/after snapshots. */
  list: (filters: BackendAuditFilters = {}) =>
    api.getPage<BackendAuditEntry[]>(`/audit-logs${buildQuery({
      actorUserId: filters.actorUserId,
      action: filters.action,
      category: filters.category,
      entity: filters.entity,
      entityId: filters.entityId,
      q: filters.q,
      from: filters.from,
      to: filters.to,
      page: filters.page,
      limit: filters.limit,
    })}`),
  /** GET /audit-logs/filters — values present in the audit log. */
  filters: () => api.get<BackendAuditFilterOptions>('/audit-logs/filters'),
  /** GET /audit-logs/:id — includes full before/after snapshots. */
  getById: (id: string) => api.get<BackendAuditEntry>(`/audit-logs/${encodeURIComponent(id)}`),
};

export interface TosVersion {
  id: string;
  version: number;
  effectiveDate: string;
  termsUrl: string | null;
  privacyUrl: string | null;
}

export const tosVersionsApi = {
  /** GET /tos-versions — admin only. */
  list: (page = 1, limit = 20) =>
    api.getPage<TosVersion[]>(`/tos-versions${buildQuery({ page, limit })}`),
  /** GET /tos-versions/current — any authenticated user. */
  current: () => api.get<TosVersion>('/tos-versions/current'),
  /** POST /tos-versions { effectiveDate, termsUrl, privacyUrl } — admin only. */
  publish: (body: { effectiveDate: string; termsUrl: string; privacyUrl: string }) =>
    api.post<TosVersion>('/tos-versions', body),
};
