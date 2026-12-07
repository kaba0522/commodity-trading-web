import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Field, FilterTag } from '../../components/common/controls';
import { ApiError } from '../../services/api';
import {
  categoriesApi,
  commoditiesApi,
  listingOwnersApi,
  listingsApi,
  qualitiesApi,
  type BackendCategory,
  type BackendCommodity,
  type BackendListingOwner,
  type BackendListingSide,
  type BackendQuality,
  type BulkConfirmListingRow,
  type BulkConfirmListingsResult,
  type BulkNameSuggestion,
  type BulkUploadResult,
  type BulkUploadRow,
  type ListingCreateBody,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Messages the preview emits for a taxonomy cell; cleared once the user picks a value. */
const TAXONOMY_ERROR_HINTS = ['not found', 'quality is required', 'can be matched only after'];

type Tab = 'add' | 'bulk';
type RowFilter = 'all' | 'ready' | 'review' | 'update';

interface RowTaxonomy {
  categoryId: string;
  commodityId: string;
  qualityId: string;
}

async function loadAllPages<T>(
  loadPage: (page: number) => Promise<{ data: T[]; meta?: { totalPages?: number } }>,
): Promise<T[]> {
  const firstPage = await loadPage(1);
  const totalPages = firstPage.meta?.totalPages ?? 1;
  const remaining = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
      loadPage(index + 2).then((result) => result.data),
    ),
  );
  return [...firstPage.data, ...remaining.flat()];
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isTaxonomyError(message: string) {
  const lower = message.toLowerCase();
  return TAXONOMY_ERROR_HINTS.some((hint) => lower.includes(hint));
}

function effectiveTaxonomy(row: BulkUploadRow, overrides: Record<number, RowTaxonomy>): RowTaxonomy {
  const override = overrides[row.rowIndex];
  if (override) return override;
  return {
    categoryId: row.resolved.categoryId ?? '',
    commodityId: row.resolved.commodityId ?? '',
    qualityId: row.resolved.qualityId ?? '',
  };
}

/**
 * A row can be confirmed once category and commodity are selected and the only
 * remaining preview errors are taxonomy ones the user just resolved. Quality is
 * optional on the backend; leave it blank for stock without an admin-defined quality.
 */
function isConfirmable(row: BulkUploadRow, overrides: Record<number, RowTaxonomy>) {
  const ids = effectiveTaxonomy(row, overrides);
  if (!ids.categoryId || !ids.commodityId) return false;
  return row.errors.every(isTaxonomyError);
}

/** Human-readable confirmation shown after a bulk import finishes. */
function bulkImportMessage(result: BulkConfirmListingsResult, side: BackendListingSide) {
  const added = result.created.length;
  const updated = result.updated.length;
  const failed = result.failed.length;
  const noun = side === 'BUY' ? 'requirement' : 'listing';
  const plural = (count: number) => `${count} ${noun}${count === 1 ? '' : 's'}`;

  if (added + updated === 0) {
    return failed > 0
      ? `Bulk upload could not import any rows — ${plural(failed)} failed.`
      : 'Bulk upload finished — no rows were imported.';
  }

  const parts: string[] = [];
  if (added) parts.push(`${plural(added)} added`);
  if (updated) parts.push(`${plural(updated)} updated`);
  if (failed) parts.push(`${plural(failed)} failed`);

  return failed > 0
    ? `Bulk upload finished — ${parts.join(' · ')}.`
    : `Bulk upload successful — ${parts.join(' · ')}.`;
}

function rawValue(row: BulkUploadRow, key: string) {
  const value = row.raw[key];
  if (value === undefined || value === null || value === '') return '—';
  return String(value);
}

function ownerLabel(owner: BackendListingOwner | null) {
  if (!owner) return 'No owner selected';
  return owner.firmName || owner.name || owner.phone;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="form-section-title">{children}</div>;
}

function FormSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="listing-form-section">
      <div className="listing-section-head">
        <div style={{ minWidth: 0 }}>
          <div className="listing-section-title">{title}</div>
          {subtitle ? <p className="listing-section-sub">{subtitle}</p> : null}
        </div>
      </div>
      <div className="listing-section-body">{children}</div>
    </section>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function OwnerPicker({
  side,
  value,
  onChange,
  onSelect,
  invalid = false,
}: {
  side: BackendListingSide;
  value: string;
  onChange: (ownerUserId: string, owner: BackendListingOwner | null) => void;
  onSelect?: (owner: BackendListingOwner | null) => void;
  invalid?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [options, setOptions] = useState<BackendListingOwner[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      void listingOwnersApi
        .list({
          role: side === 'SELL' ? 'seller' : 'buyer',
          status: 'active',
          search: search.trim() || undefined,
          page,
          limit: 20,
        })
        .then(({ data, meta }) => {
          if (!active) return;
          setOptions(data);
          setTotalPages(meta?.totalPages ?? 1);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setOptions([]);
          setError(errorMessage(err, 'Could not load users.'));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [side, search, page]);

  const clearSelection = () => {
    onChange('', null);
    onSelect?.(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input
        className={`input${invalid ? ' input-error' : ''}`}
        value={search}
        placeholder={`Search active ${side === 'SELL' ? 'sellers' : 'buyers'} by name, firm, or phone`}
        aria-invalid={invalid ? true : undefined}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
          clearSelection();
        }}
      />
      <select
        className={`input${invalid ? ' input-error' : ''}`}
        value={value}
        aria-invalid={invalid ? true : undefined}
        onChange={(event) => {
          const id = event.target.value;
          const owner = options.find((candidate) => candidate.id === id) ?? null;
          onChange(id, owner);
          onSelect?.(owner);
        }}
        disabled={loading}
      >
        <option value="">{loading ? 'Loading users…' : 'Choose an owner'}</option>
        {options.map((owner) => (
          <option key={owner.id} value={owner.id}>
            {owner.firmName || owner.name || owner.phone} · {owner.phone}
          </option>
        ))}
      </select>
      {error ? <div className="field-error" role="alert">{error}</div> : null}
      {totalPages > 1 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || page <= 1}
            onClick={() => {
              setPage((current) => current - 1);
              clearSelection();
            }}
          >
            Previous
          </button>
          <span className="text-muted">Page {page} of {totalPages}</span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || page >= totalPages}
            onClick={() => {
              setPage((current) => current + 1);
              clearSelection();
            }}
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function BulkListingsPage() {
  const admin = useAdmin();
  const { liveMode } = admin;

  const [tab, setTab] = useState<Tab>('add');

  /* ----- shared taxonomy (category -> commodity -> quality) ----- */
  const [categories, setCategories] = useState<BackendCategory[]>([]);
  const [commodities, setCommodities] = useState<BackendCommodity[]>([]);
  const [qualities, setQualities] = useState<BackendQuality[]>([]);
  const [taxonomyLoading, setTaxonomyLoading] = useState(false);
  const [taxonomyError, setTaxonomyError] = useState<string | null>(null);

  useEffect(() => {
    if (!liveMode) return;
    let active = true;
    setTaxonomyLoading(true);
    setTaxonomyError(null);
    void Promise.all([
      loadAllPages((page) => categoriesApi.list({ page, limit: 100 })),
      loadAllPages((page) => commoditiesApi.list({ page, limit: 100 })),
      loadAllPages((page) => qualitiesApi.list({ page, limit: 100 })),
    ])
      .then(([categoryRows, commodityRows, qualityRows]) => {
        if (!active) return;
        setCategories(categoryRows);
        setCommodities(commodityRows);
        setQualities(qualityRows);
      })
      .catch((error: unknown) => {
        if (active) setTaxonomyError(errorMessage(error, 'Could not load the commodity taxonomy.'));
      })
      .finally(() => {
        if (active) setTaxonomyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [liveMode]);

  /* ----- add one listing ----- */
  const [addSide, setAddSide] = useState<BackendListingSide>('SELL');
  const [addOwnerId, setAddOwnerId] = useState('');
  const [addOwner, setAddOwner] = useState<BackendListingOwner | null>(null);
  const [addCategoryId, setAddCategoryId] = useState('');
  const [addCommodityId, setAddCommodityId] = useState('');
  const [addQualityId, setAddQualityId] = useState('');
  const [addSellerQuality, setAddSellerQuality] = useState('');
  const [addQuantity, setAddQuantity] = useState('');
  const [addWeight, setAddWeight] = useState('');
  const [addMoisture, setAddMoisture] = useState('');
  const [addColor, setAddColor] = useState('');
  const [addSize, setAddSize] = useState('');
  const [addPrice, setAddPrice] = useState('');
  const [addPaymentTerms, setAddPaymentTerms] = useState('');
  const [addNotes, setAddNotes] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addQualityMissing, setAddQualityMissing] = useState(false);
  const [addOwnerMissing, setAddOwnerMissing] = useState(false);
  const [addValidationAttempted, setAddValidationAttempted] = useState(false);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);
  const [addSaving, setAddSaving] = useState(false);

  const addCommodities = useMemo(
    () => commodities.filter((commodity) => commodity.categoryId === addCategoryId),
    [commodities, addCategoryId],
  );
  const addQualities = useMemo(
    () => qualities.filter((quality) => quality.commodityId === addCommodityId),
    [qualities, addCommodityId],
  );
  const addRequiredMissing = !addOwnerId
    || !addCategoryId
    || !addCommodityId
    || !addQuantity.trim()
    || (addSide === 'SELL' && !addQualityId && !addSellerQuality.trim());

  const resetAddForm = () => {
    setAddOwnerId('');
    setAddOwner(null);
    setAddCategoryId('');
    setAddCommodityId('');
    setAddQualityId('');
    setAddSellerQuality('');
    setAddQuantity('');
    setAddWeight('');
    setAddMoisture('');
    setAddColor('');
    setAddSize('');
    setAddPrice('');
    setAddPaymentTerms('');
    setAddNotes('');
    setAddError(null);
    setAddQualityMissing(false);
    setAddOwnerMissing(false);
    setAddValidationAttempted(false);
    setAddSuccess(null);
  };

  const changeAddSide = (next: BackendListingSide) => {
    setAddSide(next);
    setAddOwnerId('');
    setAddOwner(null);
    setAddCommodityId('');
    setAddQualityId('');
    setAddSellerQuality('');
    setAddError(null);
    setAddQualityMissing(false);
    setAddOwnerMissing(false);
    setAddValidationAttempted(false);
    setAddSuccess(null);
  };

  const submitAdd = async () => {
    setAddValidationAttempted(true);
    setAddError(null);
    setAddQualityMissing(false);
    setAddOwnerMissing(false);
    setAddSuccess(null);
    if (!addOwnerId) {
      setAddOwnerMissing(true);
      setAddError('Choose an active seller or buyer to own this listing.');
      return;
    }
    if (!addCategoryId || !addCommodityId) {
      setAddError('Choose a category and commodity.');
      return;
    }
    if (addSide === 'SELL' && !addQualityId && !addSellerQuality.trim()) {
      setAddQualityMissing(true);
      setAddError('Select a quality or enter a seller quality — at least one is required.');
      return;
    }
    const quantity = Number(addQuantity.trim());
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setAddError('Quantity must be a positive whole number of bags.');
      return;
    }
    const base = {
      ownerUserId: addOwnerId,
      categoryId: addCategoryId,
      commodityId: addCommodityId,
      ...(addQualityId ? { qualityId: addQualityId } : {}),
      quantityBags: quantity,
    };

    let body: ListingCreateBody;
    if (addSide === 'BUY') {
      const buyBody: Extract<ListingCreateBody, { side: 'BUY' }> = { ...base, side: 'BUY' };
      if (addWeight.trim()) {
        const weight = Number(addWeight.trim());
        if (!Number.isInteger(weight) || weight <= 0) {
          setAddError('Weight per bag must be a positive whole number of kilograms.');
          return;
        }
        buyBody.weightKg = weight;
      }
      if (addPaymentTerms.trim()) {
        const terms = Number(addPaymentTerms.trim());
        if (!Number.isInteger(terms) || terms < 0) {
          setAddError('Payment terms must be a whole number of days (0 means immediate payment).');
          return;
        }
        buyBody.paymentTerms = terms;
      }
      body = buyBody;
    } else {
      const sellBody: Extract<ListingCreateBody, { side: 'SELL' }> = { ...base, side: 'SELL' };
      if (addWeight.trim()) {
        const weight = Number(addWeight.trim());
        if (!Number.isInteger(weight) || weight <= 0) {
          setAddError('Weight per bag must be a positive whole number of kilograms.');
          return;
        }
        sellBody.weightKg = weight;
      }
      if (addMoisture.trim()) sellBody.moisture = addMoisture.trim();
      if (addColor.trim()) sellBody.color = addColor.trim();
      if (addSize.trim()) sellBody.size = addSize.trim();
      if (addPrice.trim()) {
        const price = Number(addPrice.trim());
        if (!Number.isFinite(price) || price < 0) {
          setAddError('Price must be zero or more, or leave it blank for open-to-offers.');
          return;
        }
        sellBody.price = price;
      }
      if (addPaymentTerms.trim()) {
        const terms = Number(addPaymentTerms.trim());
        if (!Number.isInteger(terms) || terms < 0) {
          setAddError('Payment terms must be a whole number of days (0 means immediate payment).');
          return;
        }
        sellBody.paymentTerms = terms;
      }
      if (addSellerQuality.trim()) sellBody.sellerQuality = addSellerQuality.trim();
      if (addNotes.trim()) sellBody.notes = addNotes.trim();
      body = sellBody;
    }

    setAddSaving(true);
    try {
      await listingsApi.create(body);
      const createdFor = addOwner ? ownerLabel(addOwner) : 'the selected owner';
      admin.flash(`Created ${addSide} ${addSide === 'BUY' ? 'requirement' : 'listing'}.`);
      setAddSuccess(
        `Created a ${addSide === 'SELL' ? 'sell listing' : 'buy requirement'} for ${createdFor}.`,
      );
      setAddValidationAttempted(false);
      setAddQuantity('');
      setAddSellerQuality('');
      setAddWeight('');
      setAddMoisture('');
      setAddColor('');
      setAddSize('');
      setAddPrice('');
      setAddPaymentTerms('');
      setAddNotes('');
      await admin.refreshListings();
    } catch (error: unknown) {
      setAddError(errorMessage(error, 'Could not create listing.'));
    } finally {
      setAddSaving(false);
    }
  };

  /* ----- bulk upload + preview + confirm ----- */
  const [bulkSide, setBulkSide] = useState<BackendListingSide>('SELL');
  const [bulkOwnerId, setBulkOwnerId] = useState('');
  const [bulkOwner, setBulkOwner] = useState<BackendListingOwner | null>(null);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BulkUploadResult | null>(null);
  const [overrides, setOverrides] = useState<Record<number, RowTaxonomy>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [rowSearch, setRowSearch] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmResult, setConfirmResult] = useState<BulkConfirmListingsResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const clearBulk = () => {
    setUploadFile(null);
    setPreview(null);
    setOverrides({});
    setSelected(new Set());
    setRowFilter('all');
    setRowSearch('');
    setConfirmResult(null);
    setConfirmError(null);
    setUploadError(null);
    setDragActive(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  const changeBulkSide = (next: BackendListingSide) => {
    setBulkSide(next);
    setBulkOwnerId('');
    setBulkOwner(null);
    setTemplateError(null);
    clearBulk();
  };

  const changeBulkOwner = (id: string, owner: BackendListingOwner | null) => {
    setBulkOwnerId(id);
    setBulkOwner(owner);
    // A preview belongs to the owner it was parsed for — changing the owner
    // invalidates it, but the chosen file stays so it can be re-uploaded.
    if (preview) {
      setPreview(null);
      setOverrides({});
      setSelected(new Set());
      setConfirmResult(null);
      setConfirmError(null);
    }
  };

  const downloadTemplate = async () => {
    setTemplateLoading(true);
    setTemplateError(null);
    try {
      const blob = await listingsApi.downloadTemplate(bulkSide);
      saveBlob(
        blob,
        bulkSide === 'BUY' ? 'requirement-bulk-template.xlsx' : 'listing-bulk-template.xlsx',
      );
      admin.flash('Template downloaded.');
    } catch (error: unknown) {
      setTemplateError(errorMessage(error, 'Could not download the template.'));
    } finally {
      setTemplateLoading(false);
    }
  };

  const pickFile = (file: File | null) => {
    setUploadError(null);
    setConfirmResult(null);
    setPreview(null);
    setOverrides({});
    setSelected(new Set());
    if (!file) {
      setUploadFile(null);
      return;
    }
    if (!/\.xlsx$/i.test(file.name)) {
      setUploadFile(null);
      setUploadError('Only .xlsx files are allowed.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadFile(null);
      setUploadError('This file is larger than the 5MB limit.');
      return;
    }
    setUploadFile(file);
  };

  const uploadWorkbook = async () => {
    if (!bulkOwnerId) {
      setUploadError(`Choose an active ${bulkSide === 'SELL' ? 'seller' : 'buyer'} to own this sheet.`);
      return;
    }
    if (!uploadFile) {
      setUploadError('Choose a filled-in .xlsx template first.');
      return;
    }
    setUploadLoading(true);
    setUploadError(null);
    setConfirmResult(null);
    setConfirmError(null);
    try {
      const result = await listingsApi.bulkUpload(uploadFile, bulkSide, bulkOwnerId);
      setPreview(result);
      setOverrides({});
      setSelected(new Set(result.rows.filter((row) => isConfirmable(row, {})).map((row) => row.rowIndex)));
      setRowFilter('all');
      setRowSearch('');
      admin.flash(`Parsed ${result.summary.totalRows} rows — ${result.summary.readyRows} ready.`);
    } catch (error: unknown) {
      setUploadError(errorMessage(error, 'Could not parse this workbook.'));
    } finally {
      setUploadLoading(false);
    }
  };

  const changeRowTaxonomy = (row: BulkUploadRow, patch: Partial<RowTaxonomy>) => {
    const current = effectiveTaxonomy(row, overrides);
    const nextOverrides = {
      ...overrides,
      [row.rowIndex]: { ...current, ...patch },
    };
    setOverrides(nextOverrides);
    setSelected((previous) => {
      const next = new Set(previous);
      if (isConfirmable(row, nextOverrides)) next.add(row.rowIndex);
      else next.delete(row.rowIndex);
      return next;
    });
  };

  const useCategorySuggestion = (row: BulkUploadRow, suggestion: BulkNameSuggestion) => {
    changeRowTaxonomy(row, { categoryId: suggestion.id, commodityId: '', qualityId: '' });
  };

  const useCommoditySuggestion = (row: BulkUploadRow, suggestion: BulkNameSuggestion) => {
    const commodity = commodities.find((candidate) => candidate.id === suggestion.id);
    changeRowTaxonomy(row, {
      categoryId: commodity?.categoryId ?? effectiveTaxonomy(row, overrides).categoryId,
      commodityId: suggestion.id,
      qualityId: '',
    });
  };

  const useQualitySuggestion = (row: BulkUploadRow, suggestion: BulkNameSuggestion) => {
    const quality = qualities.find((candidate) => candidate.id === suggestion.id);
    const current = effectiveTaxonomy(row, overrides);
    const commodityId = quality?.commodityId ?? current.commodityId;
    changeRowTaxonomy(row, {
      categoryId: quality?.commodity?.categoryId ?? current.categoryId,
      commodityId,
      qualityId: suggestion.id,
    });
  };

  const toggleRow = (row: BulkUploadRow) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(row.rowIndex)) next.delete(row.rowIndex);
      else next.add(row.rowIndex);
      return next;
    });
  };

  const confirmImport = async () => {
    if (!preview) return;
    if (selected.size === 0) {
      setConfirmError('Select at least one row to confirm.');
      return;
    }

    const rows: BulkConfirmListingRow[] = [];
    for (const row of preview.rows) {
      if (!selected.has(row.rowIndex) || !isConfirmable(row, overrides)) continue;
      const ids = effectiveTaxonomy(row, overrides);
      const quantityBags = row.resolved.quantityBags;
      if (!ids.categoryId || !ids.commodityId || quantityBags == null) continue;
      const body: BulkConfirmListingRow = {
        rowIndex: row.rowIndex,
        categoryId: ids.categoryId,
        commodityId: ids.commodityId,
        ...(ids.qualityId ? { qualityId: ids.qualityId } : {}),
        quantityBags,
      };
      if (preview.side === 'SELL') {
        body.weightKg = row.resolved.weightKg ?? null;
        body.price = row.resolved.price ?? null;
        body.paymentTerms = row.resolved.paymentTerms ?? null;
        body.notes = row.resolved.notes ?? null;
        body.moisture = row.resolved.moisture ?? null;
        body.color = row.resolved.color ?? null;
        body.size = row.resolved.size ?? null;
        body.sellerQuality = row.resolved.sellerQuality ?? null;
      }
      rows.push(body);
    }

    if (rows.length === 0) {
      setConfirmError('None of the selected rows has a complete category, commodity, and quantity.');
      return;
    }

    setConfirmLoading(true);
    setConfirmError(null);
    try {
      const result = await listingsApi.bulkConfirm(rows, preview.side, preview.ownerUserId);
      setConfirmResult(result);
      admin.flash(bulkImportMessage(result, preview.side));
      await admin.refreshListings();
    } catch (error: unknown) {
      setConfirmError(errorMessage(error, 'Could not confirm these rows.'));
    } finally {
      setConfirmLoading(false);
    }
  };

  const readyCount = useMemo(
    () => (preview ? preview.rows.filter((row) => isConfirmable(row, overrides)).length : 0),
    [preview, overrides],
  );
  const updateCount = useMemo(
    () => (preview ? preview.rows.filter((row) => Boolean(row.willUpdateExisting)).length : 0),
    [preview],
  );
  const reviewCount = preview ? preview.summary.totalRows - readyCount : 0;

  const visibleRows = useMemo(() => {
    if (!preview) return [];
    const query = rowSearch.trim().toLowerCase();
    return preview.rows.filter((row) => {
      const confirmable = isConfirmable(row, overrides);
      if (rowFilter === 'ready' && !confirmable) return false;
      if (rowFilter === 'review' && confirmable) return false;
      if (rowFilter === 'update' && !row.willUpdateExisting) return false;
      if (!query) return true;
      return Object.values(row.raw).some((value) =>
        String(value ?? '').toLowerCase().includes(query),
      );
    });
  }, [preview, overrides, rowFilter, rowSearch]);

  const selectedCount = preview
    ? preview.rows.filter((row) => selected.has(row.rowIndex) && isConfirmable(row, overrides)).length
    : 0;

  const selectAllImportable = () => {
    if (!preview) return;
    setSelected(
      new Set(
        preview.rows
          .filter((row) => isConfirmable(row, overrides))
          .map((row) => row.rowIndex),
      ),
    );
  };

  useEffect(() => {
    if (preview) previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [preview]);

  useEffect(() => {
    if (confirmResult) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [confirmResult]);

  const stageIndex = confirmResult ? 3 : preview ? 2 : uploadFile ? 1 : 0;
  const steps = ['Download template', 'Upload sheet', 'Review rows', 'Confirm import'];

  return (
    <>
      <div className="panel tools-tabs">
        <div
          className="tools-tablist"
          role="tablist"
          aria-label="Add listing"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next: Tab = event.key === 'ArrowLeft' || event.key === 'Home' ? 'add' : 'bulk';
            setTab(next);
            document.getElementById(next === 'add' ? 'tab-add' : 'tab-bulk')?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            id="tab-add"
            aria-selected={tab === 'add'}
            aria-controls="panel-add"
            tabIndex={tab === 'add' ? 0 : -1}
            className={`tools-tab${tab === 'add' ? ' tools-tab-active' : ''}`}
            onClick={() => setTab('add')}
          >
            <span className="tools-tab-icon"><PlusIcon /></span>
            <span className="tools-tab-body">
              <span className="tools-tab-title">Add listing</span>
              <span className="tools-tab-desc">Create one sell listing or buy requirement</span>
            </span>
          </button>
          <button
            type="button"
            role="tab"
            id="tab-bulk"
            aria-selected={tab === 'bulk'}
            aria-controls="panel-bulk"
            tabIndex={tab === 'bulk' ? 0 : -1}
            className={`tools-tab${tab === 'bulk' ? ' tools-tab-active' : ''}`}
            onClick={() => setTab('bulk')}
          >
            <span className="tools-tab-icon"><UploadIcon /></span>
            <span className="tools-tab-body">
              <span className="tools-tab-title">Bulk listing</span>
              <span className="tools-tab-desc">Import many rows from an Excel template</span>
            </span>
          </button>
        </div>
      </div>

      {!liveMode ? (
        <div className="callout-info">
          This screen talks to the live listings service. Connect the backend
          (<code>VITE_API_BASE_URL</code>) and sign in as an admin to use it.
        </div>
      ) : null}

      {taxonomyError ? <div className="field-error">{taxonomyError}</div> : null}

      {tab === 'add' ? (
        <div
          className="panel listing-add-panel"
          id="panel-add"
          role="tabpanel"
          aria-labelledby="tab-add"
        >
          <div className="listing-add-head">
            <span className="listing-add-icon" aria-hidden="true">
              <PlusIcon />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="listing-add-title">Add a listing</div>
              <p className="listing-add-sub">Create one sell listing or buy requirement for an active owner.</p>
            </div>
            <span className={`tag ${addSide === 'SELL' ? 'tag-accent' : 'tag-accent-2'} listing-add-side`}>
              {addSide}
            </span>
          </div>

          <div className="listing-add-body">
            <FormSection
              title="Ownership"
            >
              <div className="form-2col">
                <Field label="Listing side" required>
                  <select
                    className="input"
                    value={addSide}
                    onChange={(event) => changeAddSide(event.target.value as BackendListingSide)}
                  >
                    <option value="SELL">SELL · seller offers stock</option>
                    <option value="BUY">BUY · buyer requirement</option>
                  </select>
                </Field>
                <Field label={`Active ${addSide === 'SELL' ? 'seller' : 'buyer'}`} required>
                  <OwnerPicker
                    key={addSide}
                    side={addSide}
                    value={addOwnerId}
                    invalid={addOwnerMissing || (addValidationAttempted && !addOwnerId)}
                    onChange={(id) => {
                      setAddOwnerId(id);
                      if (id) setAddOwnerMissing(false);
                      setAddError(null);
                      setAddSuccess(null);
                    }}
                    onSelect={setAddOwner}
                  />
                </Field>
              </div>
              {addSide === 'SELL' && addOwner ? (
                <div className="listing-inline-note">
                  Seller default payment terms:{' '}
                  {addOwner.defaultPaymentTerms == null
                    ? 'not set — enter terms below'
                    : `${addOwner.defaultPaymentTerms} days`}.
                </div>
              ) : null}
            </FormSection>

            <FormSection
              title="Commodity"
            >
              <div className="form-3col">
                <Field label="Category" required>
                  <select
                    className={`input${addValidationAttempted && !addCategoryId ? ' input-error' : ''}`}
                    value={addCategoryId}
                    aria-invalid={addValidationAttempted && !addCategoryId ? true : undefined}
                    disabled={taxonomyLoading}
                    onChange={(event) => {
                      setAddCategoryId(event.target.value);
                      setAddCommodityId('');
                      setAddQualityId('');
                      setAddSellerQuality('');
                      setAddError(null);
                    }}
                  >
                    <option value="">{taxonomyLoading ? 'Loading categories…' : 'Choose a category'}</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Commodity" required>
                  <select
                    className={`input${addValidationAttempted && !addCommodityId ? ' input-error' : ''}`}
                    value={addCommodityId}
                    aria-invalid={addValidationAttempted && !addCommodityId ? true : undefined}
                    disabled={!addCategoryId || addCommodities.length === 0}
                    onChange={(event) => {
                      setAddCommodityId(event.target.value);
                      setAddQualityId('');
                      setAddSellerQuality('');
                      setAddError(null);
                    }}
                  >
                    <option value="">Choose a commodity</option>
                    {addCommodities.map((commodity) => (
                      <option key={commodity.id} value={commodity.id}>{commodity.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Quality">
                  <select
                    className={`input${addSide === 'SELL' && (addQualityMissing || (addValidationAttempted && !addQualityId && !addSellerQuality.trim())) ? ' input-error' : ''}`}
                    value={addQualityId}
                    disabled={!addCommodityId}
                    aria-invalid={addSide === 'SELL' && (addQualityMissing || (addValidationAttempted && !addQualityId && !addSellerQuality.trim())) ? true : undefined}
                    onChange={(event) => {
                      setAddQualityId(event.target.value);
                      if (event.target.value) setAddQualityMissing(false);
                      setAddError(null);
                    }}
                  >
                    <option value="">
                      {!addCommodityId
                        ? 'Choose a commodity first'
                        : addQualities.length
                          ? 'select quality'
                          : 'No qualities available (optional)'}
                    </option>
                    {addQualities.map((quality) => (
                      <option key={quality.id} value={quality.id}>{quality.name}</option>
                    ))}
                  </select>
                  {/* <div className="listing-field-note">
                    Optional — leave blank if this listing is not tied to a specific quality.
                  </div> */}
                </Field>
              </div>
              {addSide === 'SELL' ? (
                <Field label="Brand name">
                  <input
                    className={`input${addQualityMissing || (addValidationAttempted && !addQualityId && !addSellerQuality.trim()) ? ' input-error' : ''}`}
                    placeholder="Your own Brand / Quality Name"
                    maxLength={100}
                    value={addSellerQuality}
                    aria-invalid={addQualityMissing || (addValidationAttempted && !addQualityId && !addSellerQuality.trim()) ? true : undefined}
                    onChange={(event) => {
                      setAddSellerQuality(event.target.value);
                      if (event.target.value.trim()) setAddQualityMissing(false);
                      setAddError(null);
                    }}
                  />
                  <div className={addQualityMissing || (addValidationAttempted && !addQualityId && !addSellerQuality.trim()) ? 'listing-required-note' : 'listing-field-note'}>
                    Select a quality or enter a brand name — one is required.
                  </div>
                </Field>
              ) : null}
            </FormSection>

            <FormSection
              title="Listing details"
            >
              <div className="form-2col">
                <Field label="Quantity (bags)" required>
                  <input
                    className={`input${addValidationAttempted && !addQuantity.trim() ? ' input-error' : ''}`}
                    value={addQuantity}
                    onChange={(event) => { setAddQuantity(event.target.value); setAddError(null); }}
                    aria-invalid={addValidationAttempted && !addQuantity.trim() ? true : undefined}
                    inputMode="numeric"
                    placeholder="e.g. 500"
                  />
                </Field>
                <Field label="Weight per bag (kg)">
                  <input
                    className="input"
                    value={addWeight}
                    onChange={(event) => setAddWeight(event.target.value)}
                    inputMode="numeric"
                    placeholder="Optional"
                  />
                </Field>
              </div>

              {addSide === 'SELL' ? (
                <>
                  <Field label="Moisture">
                    <input
                      className="input"
                      value={addMoisture}
                      onChange={(event) => setAddMoisture(event.target.value)}
                      placeholder="e.g. 12%"
                    />
                  </Field>
                  <div className="form-2col">
                    <Field label="Color">
                      <input
                        className="input"
                        value={addColor}
                        onChange={(event) => setAddColor(event.target.value)}
                        placeholder="e.g. Pila"
                      />
                    </Field>
                    <Field label="Size">
                      <input
                        className="input"
                        value={addSize}
                        onChange={(event) => setAddSize(event.target.value)}
                        placeholder="Optional"
                      />
                    </Field>
                  </div>
                  <div className="form-2col">
                    <Field label="Price (₹)">
                      <input
                        className="input"
                        value={addPrice}
                        onChange={(event) => setAddPrice(event.target.value)}
                        inputMode="decimal"
                        placeholder="Blank = open to offers"
                      />
                    </Field>
                    <Field label="Payment terms (days)">
                      <input
                        className="input"
                        value={addPaymentTerms}
                        onChange={(event) => setAddPaymentTerms(event.target.value)}
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        placeholder="Blank =  seller's  default"
                      />
                    </Field>
                  </div>
                  <Field label="Notes (optional)">
                    <input
                      className="input"
                      value={addNotes}
                      onChange={(event) => setAddNotes(event.target.value)}
                      placeholder="Optional details for your team"
                    />
                  </Field>
                </>
              ) : (
                <Field label="Payment terms (days)">
                  <input
                    className="input"
                    value={addPaymentTerms}
                    onChange={(event) => setAddPaymentTerms(event.target.value)}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    placeholder="Optional"
                  />
                </Field>
              )}
            </FormSection>

            {addSuccess ? (
              <div className="callout-info" role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ flex: 1 }}>{addSuccess}</span>
                <Link
                  to="/listings"
                  className="btn btn-secondary"
                  style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                >
                  View listings
                </Link>
              </div>
            ) : null}
            {addError || (addValidationAttempted && addRequiredMissing) ? (
              <div className="field-error" role="alert">
                {addError || 'Complete all required fields highlighted above.'}
              </div>
            ) : null}
          </div>

          <div className="listing-add-footer">
            {/* <span className="listing-footer-note">Required fields are marked *</span> */}
            <div className="listing-footer-actions">
              <button
                className="btn btn-secondary"
                onClick={resetAddForm}
                disabled={addSaving}
                style={{ height: 36, padding: '0 16px', fontSize: 13 }}
              >
                Reset
              </button>
              <button
                className="btn btn-primary"
                onClick={() => { void submitAdd(); }}
                disabled={addSaving || !liveMode}
                style={{ height: 36, padding: '0 18px', fontSize: 13 }}
              >
                {addSaving ? 'Creating…' : `Create ${addSide === 'SELL' ? 'listing' : 'requirement'}`}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          id="panel-bulk"
          role="tabpanel"
          aria-labelledby="tab-bulk"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div className="step-row" aria-label="Bulk upload progress">
            {steps.map((step, index) => (
              <div
                key={step}
                className={`step${index === stageIndex ? ' step-active' : index < stageIndex ? ' step-done' : ''}`}
                aria-current={index === stageIndex ? 'step' : undefined}
              >
                <span className="step-num">{index < stageIndex ? '✓' : index + 1}</span>
                {step}
              </div>
            ))}
          </div>

          <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="form-2col">
              <Field label="Sheet side" required>
                <select
                  className="input"
                  value={bulkSide}
                  onChange={(event) => changeBulkSide(event.target.value as BackendListingSide)}
                >
                  <option value="SELL">SELL · listing template (11 columns)</option>
                  <option value="BUY">BUY · requirement template (4 columns)</option>
                </select>
              </Field>
              <Field label={`Active ${bulkSide === 'SELL' ? 'seller' : 'buyer'}`} required>
                <OwnerPicker
                  key={bulkSide}
                  side={bulkSide}
                  value={bulkOwnerId}
                  onChange={changeBulkOwner}
                  onSelect={setBulkOwner}
                />
              </Field>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <SectionTitle>1 · Get the template</SectionTitle>
              <div>
                <button
                  className="btn btn-secondary"
                  onClick={() => { void downloadTemplate(); }}
                  disabled={templateLoading || !liveMode}
                  style={{ height: 36, padding: '0 16px', fontSize: 13 }}
                >
                  {templateLoading
                    ? 'Downloading…'
                    : `Download ${bulkSide === 'BUY' ? 'requirement' : 'listing'} template (.xlsx)`}
                </button>
              </div>
              {templateError ? <div className="field-error" role="alert">{templateError}</div> : null}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <SectionTitle>2 · Upload the filled sheet</SectionTitle>
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null;
                  event.currentTarget.value = '';
                  pickFile(file);
                }}
              />
              <div
                className={`dropzone${dragActive ? ' dropzone-active' : ''}`}
                role="button"
                tabIndex={0}
                aria-label="Choose or drop an .xlsx template"
                onClick={() => fileInput.current?.click()}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    fileInput.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  pickFile(event.dataTransfer.files?.[0] ?? null);
                }}
              >
                {uploadFile ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <span className="tag tag-accent" style={{ fontSize: 10, padding: '2px 8px' }}>.xlsx</span>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{uploadFile.name}</span>
                    <span className="text-muted" style={{ fontSize: 12 }}>{formatFileSize(uploadFile.size)}</span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={(event) => {
                        event.stopPropagation();
                        pickFile(null);
                      }}
                      style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="dropzone-title">Drag &amp; drop the filled-in template here</div>
                    <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                      or click to browse · .xlsx only · 5MB max
                    </div>
                  </>
                )}
              </div>

              {uploadError ? <div className="field-error" role="alert">{uploadError}</div> : null}

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="text-muted" style={{ fontSize: 12 }}>
                  {!bulkOwnerId
                    ? 'Choose the owner above before uploading.'
                    : uploadFile
                      ? `Ready to parse for ${ownerLabel(bulkOwner)}.`
                      : 'Choose the filled-in .xlsx file to continue.'}
                </span>
                <button
                  className="btn btn-primary"
                  onClick={() => { void uploadWorkbook(); }}
                  disabled={uploadLoading || !uploadFile || !bulkOwnerId || !liveMode}
                  style={{ height: 36, padding: '0 16px', fontSize: 13, marginLeft: 'auto' }}
                >
                  {uploadLoading ? 'Parsing…' : 'Upload & preview'}
                </button>
              </div>
            </div>
          </div>

          {confirmError ? <div className="field-error" role="alert">{confirmError}</div> : null}

          {confirmResult ? (
            <div
              ref={resultRef}
              className="panel panel-pad"
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="callout-info" role="status" style={{ fontWeight: 600 }}>
                {bulkImportMessage(confirmResult, preview?.side ?? 'SELL')}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ fontWeight: 700 }}>Import complete</div>
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link
                    to="/listings"
                    className="btn btn-secondary"
                    style={{ height: 34, padding: '0 14px', fontSize: 12.5 }}
                  >
                    View listings
                  </Link>
                  <button
                    className="btn btn-primary"
                    onClick={clearBulk}
                    style={{ height: 34, padding: '0 14px', fontSize: 12.5 }}
                  >
                    Import another file
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="tag tag-accent" style={{ fontSize: 11, padding: '3px 10px' }}>
                  {confirmResult.created.length} created
                </span>
                <span className="tag tag-accent-2" style={{ fontSize: 11, padding: '3px 10px' }}>
                  {confirmResult.updated.length} updated
                </span>
                <span className="tag tag-neutral" style={{ fontSize: 11, padding: '3px 10px' }}>
                  {confirmResult.failed.length} failed
                </span>
              </div>
              {confirmResult.failed.length > 0 ? (
                <ul className="field-error" style={{ margin: 0, paddingLeft: 18 }}>
                  {confirmResult.failed.map((failure) => (
                    <li key={failure.rowIndex}>Row {failure.rowIndex}: {failure.reason}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {preview ? (
            <div className="panel" ref={previewRef} style={{ scrollMarginTop: 16 }}>
              <div style={{
                padding: '12px 16px', borderBottom: '1px solid var(--color-neutral-200)',
                display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>
                    Review · {preview.side === 'SELL' ? 'sell listings' : 'buy requirements'}
                  </div>
                  <div className="text-muted" style={{ fontSize: 12 }}>
                    {ownerLabel(bulkOwner)}
                    {uploadFile ? ` · ${uploadFile.name}` : ''}
                  </div>
                </div>
                <span className="tag tag-neutral" style={{ fontSize: 10, padding: '2px 8px' }}>
                  {preview.summary.totalRows} rows
                </span>
                <span className="tag tag-accent" style={{ fontSize: 10, padding: '2px 8px' }}>
                  {readyCount} importable
                </span>
                <span className="tag tag-accent-2" style={{ fontSize: 10, padding: '2px 8px' }}>
                  {reviewCount} need review
                </span>
                <button
                  className="btn btn-secondary"
                  onClick={clearBulk}
                  disabled={confirmLoading}
                  style={{ height: 30, padding: '0 12px', fontSize: 12, marginLeft: 'auto' }}
                >
                  Change file
                </button>
              </div>

              <div style={{
                padding: '10px 16px', borderBottom: '1px solid var(--color-neutral-200)',
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
              }}>
                <input
                  className="input"
                  type="search"
                  value={rowSearch}
                  onChange={(event) => setRowSearch(event.target.value)}
                  placeholder="Search rows by item, category, or quality"
                  aria-label="Search preview rows"
                  style={{ height: 32, width: 260, fontSize: 12.5 }}
                />
                <FilterTag label="All" active={rowFilter === 'all'} onClick={() => setRowFilter('all')} />
                <FilterTag label="Importable" active={rowFilter === 'ready'} onClick={() => setRowFilter('ready')} />
                <FilterTag label="Needs review" active={rowFilter === 'review'} onClick={() => setRowFilter('review')} />
                <FilterTag
                  label={`Will update${updateCount ? ` (${updateCount})` : ''}`}
                  active={rowFilter === 'update'}
                  onClick={() => setRowFilter('update')}
                />
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-secondary"
                    onClick={selectAllImportable}
                    disabled={readyCount === 0}
                    style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                  >
                    Select all importable
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={() => setSelected(new Set())}
                    disabled={selectedCount === 0}
                    style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                  >
                    Clear selection
                  </button>
                </div>
              </div>

              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                {visibleRows.length === 0 ? (
                  <div className="text-muted" style={{ padding: '22px 16px', fontSize: 13 }}>
                    {preview.rows.length === 0
                      ? 'This workbook has no data rows.'
                      : 'No rows match this filter.'}
                  </div>
                ) : null}
                {visibleRows.map((row) => {
                  const ids = effectiveTaxonomy(row, overrides);
                  const confirmable = isConfirmable(row, overrides);
                  const needsResolution =
                    row.resolved.categoryMatch !== 'exact' ||
                    row.resolved.commodityMatch !== 'exact' ||
                    row.resolved.qualityMatch !== 'exact';
                  const rowCommodities = commodities.filter((commodity) => commodity.categoryId === ids.categoryId);
                  const rowQualities = qualities.filter((quality) => quality.commodityId === ids.commodityId);
                  const blockingErrors = row.errors.filter(
                    (message) => !(confirmable && isTaxonomyError(message)),
                  );
                  const hasFieldError = blockingErrors.some((message) => !isTaxonomyError(message));
                  const itemLabel = row.resolved.itemName
                    ?? (rawValue(row, 'commodity') === '—' ? 'Commodity not matched' : rawValue(row, 'commodity'));
                  const qualityLabel = row.resolved.quality
                    ?? (rawValue(row, 'quality') === '—' ? 'Quality not matched' : rawValue(row, 'quality'));
                  return (
                    <div
                      key={row.rowIndex}
                      style={{
                        padding: '12px 16px',
                        borderBottom: '1px solid var(--color-neutral-200)',
                        display: 'flex',
                        gap: 12,
                        alignItems: 'flex-start',
                        background: selected.has(row.rowIndex) ? 'var(--color-accent-2-100)' : undefined,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(row.rowIndex)}
                        disabled={!confirmable}
                        onChange={() => toggleRow(row)}
                        aria-label={`Include row ${row.rowIndex}`}
                        title={
                          confirmable
                            ? 'Include this row in the import'
                            : 'Resolve the row errors before including it'
                        }
                        style={{ marginTop: 3 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13 }}>Row {row.rowIndex}</strong>
                          <span className={`tag ${confirmable ? 'tag-accent' : 'tag-neutral'}`} style={{ fontSize: 10, padding: '2px 8px' }}>
                            {confirmable ? (row.ready ? 'Ready' : 'Resolved manually') : 'Needs review'}
                          </span>
                          {row.willUpdateExisting ? (
                            <span className="tag tag-accent-2" style={{ fontSize: 10, padding: '2px 8px' }}>
                              Will update existing
                            </span>
                          ) : null}
                        </div>

                        <div style={{ fontSize: 13, marginTop: 3, fontWeight: 600 }}>
                          {itemLabel}
                          {qualityLabel ? <span className="text-muted" style={{ fontWeight: 400 }}> · {qualityLabel}</span> : null}
                        </div>
                        <div className="text-muted" style={{ fontSize: 11.5, marginTop: 1 }}>
                          Sheet: {rawValue(row, 'category')} · {rawValue(row, 'commodity')} · {rawValue(row, 'quality')}
                          {' · '}{rawValue(row, 'quantityBags')} bags
                          {preview.side === 'SELL' ? (
                            <>
                              {' · '}{rawValue(row, 'weightKg')} kg
                              {' · '}₹{rawValue(row, 'price')}
                            </>
                          ) : null}
                        </div>

                        {preview.side === 'SELL' ? (
                          <div className="text-muted" style={{ fontSize: 11.5, marginTop: 1 }}>
                            Payment terms: {row.resolved.paymentTerms ?? '—'}
                            {row.resolved.paymentTermsSource
                              ? ` · ${row.resolved.paymentTermsSource.replace('_', ' ')}`
                              : ''}
                          </div>
                        ) : null}

                        {needsResolution ? (
                          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                              Match these cells to the live taxonomy
                            </div>
                            <div className="form-3col">
                              <Field label="Category">
                                <select
                                  className="input"
                                  value={ids.categoryId}
                                  onChange={(event) =>
                                    changeRowTaxonomy(row, {
                                      categoryId: event.target.value,
                                      commodityId: '',
                                      qualityId: '',
                                    })
                                  }
                                >
                                  <option value="">Choose a category</option>
                                  {categories.map((category) => (
                                    <option key={category.id} value={category.id}>{category.name}</option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Commodity">
                                <select
                                  className="input"
                                  value={ids.commodityId}
                                  disabled={!ids.categoryId || rowCommodities.length === 0}
                                  onChange={(event) =>
                                    changeRowTaxonomy(row, {
                                      commodityId: event.target.value,
                                      qualityId: '',
                                    })
                                  }
                                >
                                  <option value="">Choose a commodity</option>
                                  {rowCommodities.map((commodity) => (
                                    <option key={commodity.id} value={commodity.id}>{commodity.name}</option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Quality">
                                <select
                                  className="input"
                                  value={ids.qualityId}
                                  disabled={!ids.commodityId || rowQualities.length === 0}
                                  onChange={(event) =>
                                    changeRowTaxonomy(row, { qualityId: event.target.value })
                                  }
                                >
                                  <option value="">Choose a quality</option>
                                  {rowQualities.map((quality) => (
                                    <option key={quality.id} value={quality.id}>{quality.name}</option>
                                  ))}
                                </select>
                              </Field>
                            </div>
                            {row.resolved.categorySuggestion ? (
                              <div className="text-muted" style={{ fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span>
                                  Category suggestion: <strong>{row.resolved.categorySuggestion.name}</strong>
                                  {' '}({Math.round(row.resolved.categorySuggestion.similarity * 100)}% match)
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => useCategorySuggestion(row, row.resolved.categorySuggestion!)}
                                  style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                                >
                                  Use
                                </button>
                              </div>
                            ) : null}
                            {row.resolved.commoditySuggestion ? (
                              <div className="text-muted" style={{ fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span>
                                  Commodity suggestion: <strong>{row.resolved.commoditySuggestion.name}</strong>
                                  {' '}({Math.round(row.resolved.commoditySuggestion.similarity * 100)}% match)
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => useCommoditySuggestion(row, row.resolved.commoditySuggestion!)}
                                  style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                                >
                                  Use
                                </button>
                              </div>
                            ) : null}
                            {row.resolved.qualitySuggestion ? (
                              <div className="text-muted" style={{ fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span>
                                  Quality suggestion: <strong>{row.resolved.qualitySuggestion.name}</strong>
                                  {' '}({Math.round(row.resolved.qualitySuggestion.similarity * 100)}% match)
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => useQualitySuggestion(row, row.resolved.qualitySuggestion!)}
                                  style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                                >
                                  Use
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        {blockingErrors.length > 0 ? (
                          <>
                            <ul className="field-error" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                              {blockingErrors.map((message) => (
                                <li key={message}>{message}</li>
                              ))}
                            </ul>
                            {hasFieldError ? (
                              <div className="text-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                                These values come from the workbook. Correct them in Excel and upload the file again.
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{
                padding: '12px 16px', borderTop: '1px solid var(--color-neutral-200)',
                display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              }}>
                <span className="text-muted" style={{ fontSize: 12 }}>
                  {selectedCount} of {readyCount} importable rows selected.
                  {' '}Rows
                </span>
                <button
                  className="btn btn-primary"
                  onClick={() => { void confirmImport(); }}
                  disabled={confirmLoading || selectedCount === 0 || Boolean(confirmResult)}
                  style={{ height: 36, padding: '0 18px', fontSize: 13, marginLeft: 'auto' }}
                >
                  {confirmLoading ? 'Importing…' : `Confirm ${selectedCount} row${selectedCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}
