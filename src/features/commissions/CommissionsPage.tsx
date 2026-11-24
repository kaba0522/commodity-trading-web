import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConfirmDialog,
  EmptyState,
  Field,
  FilterTag,
} from '../../components/common/controls';
import { ApiError } from '../../services/api';
import {
  commissionsApi,
  type BackendCategoryCommission,
  type BackendCommissionType,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import {
  COMMISSION_TYPE_LABEL,
  commissionAmount,
  commissionLabel,
  commissionRateError,
  inr,
} from '../../utils/format';

type StatusFilter = 'all' | 'set' | 'unset';

const TYPE_OPTIONS: BackendCommissionType[] = ['per_bag', 'percent'];

function formatAudit(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

/**
 * §22A — the default commission for each commodity category. These rates are
 * the last fallback for a listed broker (broker commodity → broker category →
 * category default). Past trades keep their own snapshot.
 */
export function CommissionsPage() {
  const { liveMode, flash } = useAdmin();
  const [rows, setRows] = useState<BackendCategoryCommission[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [type, setType] = useState<BackendCommissionType>('per_bag');
  const [rate, setRate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [removeTarget, setRemoveTarget] = useState<BackendCategoryCommission | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!liveMode) return;
    setLoading(true);
    setError(null);
    try {
      const data = await commissionsApi.list();
      setRows(data);
      setCategoryId((current) =>
        data.some((row) => row.categoryId === current) ? current : data[0]?.categoryId ?? '',
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load category commissions.');
    } finally {
      setLoading(false);
    }
  }, [liveMode]);

  useEffect(() => { void load(); }, [load]);

  const selectedRow = useMemo(
    () => rows.find((row) => row.categoryId === categoryId) ?? null,
    [rows, categoryId],
  );

  // Keep the editor in sync when the selection changes or a save/remove reloads.
  useEffect(() => {
    if (!selectedRow) {
      setRate('');
      return;
    }
    setType(selectedRow.commissionType ?? 'per_bag');
    setRate(selectedRow.commissionRate != null ? String(selectedRow.commissionRate) : '');
    setFormError(null);
  }, [selectedRow?.categoryId, selectedRow?.commissionType, selectedRow?.commissionRate]);

  const stats = useMemo(() => {
    const configured = rows.filter((row) => row.isSet);
    return {
      total: rows.length,
      set: configured.length,
      unset: rows.length - configured.length,
      perBag: configured.filter((row) => row.commissionType === 'per_bag').length,
      percent: configured.filter((row) => row.commissionType === 'percent').length,
      progress: rows.length ? Math.round((configured.length / rows.length) * 100) : 0,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 'set' && !row.isSet) return false;
      if (statusFilter === 'unset' && row.isSet) return false;
      return !q || row.categoryName.toLowerCase().includes(q);
    });
  }, [rows, search, statusFilter]);

  const selectRow = (row: BackendCategoryCommission) => {
    setCategoryId(row.categoryId);
    setType(row.commissionType ?? 'per_bag');
    setRate(row.commissionRate != null ? String(row.commissionRate) : '');
    setFormError(null);
  };

  const submit = async () => {
    if (!selectedRow) {
      setFormError('Pick a category first.');
      return;
    }
    const invalid = commissionRateError(rate, type);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await commissionsApi.set(selectedRow.categoryId, {
        commissionType: type,
        commissionRate: Number(rate),
      });
      flash(`Default saved for ${selectedRow.categoryName}`);
      await load();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Could not save this rate.');
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setBusyId(removeTarget.categoryId);
    try {
      await commissionsApi.remove(removeTarget.categoryId);
      flash(`Default commission removed for ${removeTarget.categoryName}`);
      setRemoveTarget(null);
      setFormError(null);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : 'Could not remove this rate.');
      setRemoveTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  const canEdit = liveMode && !!selectedRow && !saving;

  const currentRate = selectedRow?.commissionRate ?? null;
  const currentType = selectedRow?.commissionType ?? null;
  const numericRate = rate.trim() === '' ? null : Number(rate);
  const isDirty = !!selectedRow && (
    type !== (currentType ?? 'per_bag') || numericRate !== currentRate
  );
  const noChanges = !!selectedRow?.isSet && !isDirty;
  const previewAmount = numericRate != null && Number.isFinite(numericRate) && numericRate >= 0
    ? commissionAmount(type, numericRate, 100, 2500)
    : null;

  return (
    <>
      {!liveMode ? (
        <div className="callout-info">
          Connect to a live backend (<strong>VITE_API_BASE_URL</strong>) to manage commission defaults.
        </div>
      ) : null}

      <div className="commission-metrics">
        <div className="commission-metric">
          <div className="commission-metric-label">Configured</div>
          <div className="commission-metric-value">
            {stats.set}<span className="commission-metric-total"> / {stats.total}</span>
          </div>
          <div className="commission-progress" aria-hidden="true">
            <span style={{ width: `${stats.progress}%` }} />
          </div>
        </div>
        <div className="commission-metric">
          <div className="commission-metric-label">Not set</div>
          <div className="commission-metric-value">{stats.unset}</div>
          <div className="commission-metric-meta">fallback to no default</div>
        </div>
        <div className="commission-metric">
          <div className="commission-metric-label">₹ / bag</div>
          <div className="commission-metric-value">{stats.perBag}</div>
          <div className="commission-metric-meta">fixed per bag rates</div>
        </div>
        <div className="commission-metric">
          <div className="commission-metric-label">% of value</div>
          <div className="commission-metric-value">{stats.percent}</div>
          <div className="commission-metric-meta">percentage rates</div>
        </div>
      </div>

      <div className="commission-layout">
        {/* — category picker — */}
        <section className="panel commission-picker" aria-labelledby="commission-categories-title">
          <div className="commodity-card-head">
            <div className="commodity-card-heading">
              <span className="commodity-card-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="commodity-card-title" id="commission-categories-title">
                  Categories <span className="tag tag-neutral">{rows.length}</span>
                </div>
                <p className="commodity-card-sub">Pick a category to view or change its default.</p>
              </div>
            </div>
          </div>

          <div className="commission-picker-body">
            {error ? <div className="field-error" role="alert">{error}</div> : null}

            <div className="commission-search">
              <span className="commission-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="20" y1="20" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                className="input"
                type="search"
                placeholder="Search categories"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={!liveMode || loading}
                aria-label="Search categories"
              />
            </div>

            <div className="commission-filters" role="group" aria-label="Filter categories">
              <FilterTag active={statusFilter === 'all'} label="All" onClick={() => setStatusFilter('all')} />
              <FilterTag active={statusFilter === 'set'} label="Configured" onClick={() => setStatusFilter('set')} />
              <FilterTag active={statusFilter === 'unset'} label="Not set" onClick={() => setStatusFilter('unset')} />
            </div>

            <div className="commission-rows">
              {loading ? <div className="empty-note">Loading categories…</div> : null}
              {!loading && !filteredRows.length && !error ? (
                <EmptyState
                  message={!liveMode
                    ? 'Connect a live backend to load categories.'
                    : rows.length
                      ? 'No categories match this view.'
                      : 'No commodity categories yet.'}
                />
              ) : null}
              {filteredRows.map((row) => {
                const isSelected = row.categoryId === categoryId;
                return (
                  <button
                    key={row.categoryId}
                    type="button"
                    className={`commission-row${isSelected ? ' is-selected' : ''}${row.isSet ? ' is-set' : ''}`}
                    onClick={() => selectRow(row)}
                    aria-pressed={isSelected}
                  >
                    <span className="commission-row-main">
                      <span className="commission-row-name">{row.categoryName}</span>
                      <span className="commission-row-rate">
                        {row.isSet ? commissionLabel(row.commissionType, row.commissionRate) : 'No default rate'}
                      </span>
                    </span>
                    <span className={`tag ${row.isSet ? 'tag-accent' : 'tag-neutral'}`}>
                      {row.isSet ? 'Set' : 'Not set'}
                    </span>
                    <span className="commission-row-flag" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* — rate editor — */}
        <section className="panel commission-editor" aria-labelledby="commission-editor-title">
          <div className="commodity-card-head">
            <div className="commodity-card-heading">
              <span className="commodity-card-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v10" />
                  <path d="M14.8 9.5c-.6-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1 1.7 2.8 2.1c1.9.4 2.8 1 2.8 2.2s-1.2 2-2.8 2c-1.2 0-2.3-.5-2.9-1.4" />
                </svg>
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="commodity-card-title" id="commission-editor-title">Category default</div>
                <p className="commodity-card-sub">
                  {selectedRow ? `Editing ${selectedRow.categoryName}` : 'Pick a category from the list.'}
                </p>
              </div>
            </div>
            {loading ? <span className="commodity-loading">Loading…</span> : null}
          </div>

          <div className="commission-editor-body">
            <div className="commission-summary">
              <div style={{ minWidth: 0 }}>
                <div className="commission-summary-label">Current default</div>
                <div className="commission-summary-value">
                  {selectedRow?.isSet ? commissionLabel(selectedRow.commissionType, selectedRow.commissionRate) : 'Not set'}
                </div>
                <div className="commission-summary-meta">
                  <span>{selectedRow?.isSet ? COMMISSION_TYPE_LABEL[selectedRow.commissionType ?? ''] ?? '—' : 'No fallback configured'}</span>
                  {selectedRow?.isSet ? (
                    <>
                      <span className="sep" aria-hidden="true">·</span>
                      <span>Updated {formatAudit(selectedRow.updatedAt ?? selectedRow.createdAt)}</span>
                      <span className="sep" aria-hidden="true">·</span>
                      <span>{selectedRow.updatedBy?.name ?? selectedRow.createdBy?.name ?? '—'}</span>
                    </>
                  ) : null}
                </div>
              </div>
              <span className={`tag ${selectedRow?.isSet ? 'tag-accent' : 'tag-neutral'}`}>
                {selectedRow?.isSet ? 'Configured' : 'Not set'}
              </span>
            </div>

            <div className="commission-edit-card">
              <div className="commission-edit-head">
                <div style={{ minWidth: 0 }}>
                  <div className="commission-edit-title">New default</div>
                  <p className="commission-edit-sub">Set how commission is calculated for future trades.</p>
                </div>
                {selectedRow ? (
                  <span className={`tag ${isDirty ? 'tag-accent-2' : 'tag-neutral'}`}>
                    {isDirty ? 'Unsaved changes' : selectedRow.isSet ? 'No changes' : 'New rate'}
                  </span>
                ) : null}
              </div>

              <div className="commission-edit-body">
                <div className="commission-form-grid">
                  <Field label="Commission type" required>
                    <div className="commission-type-toggle" role="group" aria-label="Commission type">
                      {TYPE_OPTIONS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          className={`btn ${type === option ? 'btn-primary' : 'btn-secondary'}`}
                          aria-pressed={type === option}
                          onClick={() => { setType(option); setFormError(null); }}
                          disabled={!canEdit}
                        >
                          {COMMISSION_TYPE_LABEL[option]}
                        </button>
                      ))}
                    </div>
                  </Field>

                  <Field label="Rate" error={formError} required>
                    <div className="commission-rate-input">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        max={type === 'percent' ? 100 : undefined}
                        step="0.01"
                        placeholder={type === 'percent' ? '0.5' : '5'}
                        value={rate}
                        onChange={(event) => setRate(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Enter') void submit(); }}
                        disabled={!canEdit}
                        aria-label="Commission rate"
                      />
                      <span className="commission-rate-affix">
                        {type === 'percent' ? '%' : '₹ / bag'}
                      </span>
                    </div>
                  </Field>
                </div>

                <div className="commission-preview" aria-live="polite">
                  <span className="commission-preview-icon" aria-hidden="true">↳</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="commission-preview-label">Example: 100 bags × ₹2,500 per bag</div>
                    <div className="commission-preview-value">
                      {previewAmount == null
                        ? 'Enter a rate to see the commission'
                        : `${inr(previewAmount)} commission on the trade`}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="commission-editor-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => { void submit(); }}
                disabled={!canEdit || saving || loading || noChanges}
              >
                {saving
                  ? 'Saving…'
                  : noChanges
                    ? 'No changes to save'
                    : selectedRow?.isSet
                      ? 'Update default'
                      : 'Set default'}
              </button>
              <button
                className="btn btn-danger-ghost"
                type="button"
                onClick={() => selectedRow && setRemoveTarget(selectedRow)}
                disabled={!selectedRow?.isSet || saving || busyId === selectedRow?.categoryId}
              >
                {busyId === selectedRow?.categoryId ? 'Removing…' : 'Remove default'}
              </button>
              <span className="commission-action-note">Applies to future trades only.</span>
            </div>

            <div className="commission-lookup">
              <div className="commission-lookup-title">Lookup order</div>
              <div className="commission-lookup-flow">
                <span className="commission-lookup-step">Broker commodity</span>
                <span className="commission-arrow" aria-hidden="true">→</span>
                <span className="commission-lookup-step">Broker category</span>
                <span className="commission-arrow" aria-hidden="true">→</span>
                <span className="commission-lookup-step is-current">Category default</span>
              </div>
              <p className="commission-lookup-note">
                Self / free-text brokers pay no commission. If no rate matches, the trade is marked{' '}
                <em>not_set</em> until an admin fills it in.
              </p>
            </div>
          </div>
        </section>
      </div>

      {removeTarget ? (
        <ConfirmDialog
          title="Remove category default?"
          message={`Remove the default commission for ${removeTarget.categoryName}?`}
          detail="Existing trades keep their snapshot. New trades for this category will fall back to no default until one is set."
          confirmLabel="Remove default"
          busy={busyId === removeTarget.categoryId}
          onConfirm={() => { void confirmRemove(); }}
          onClose={() => setRemoveTarget(null)}
        />
      ) : null}
    </>
  );
}
