import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState, Field, Modal, Pagination } from '../../components/common/controls';
import { ApiError, type MetaResult } from '../../services/api';
import {
  brokerCommissionsApi,
  brokersApi,
  categoriesApi,
  commoditiesApi,
  type BackendBroker,
  type BackendBrokerCommissionRate,
  type BackendCategory,
  type BackendCommissionLevel,
  type BackendCommissionType,
  type BackendCommodity,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import type { Broker, BrokerLoginStatus } from '../../types';
import {
  COMMISSION_TYPE_LABEL,
  commissionLabel,
  commissionRateError,
} from '../../utils/format';

/** Follows backend pagination so the rate form sees the whole taxonomy. */
async function fetchAllPages<TItem>(
  fetchPage: (page: number) => Promise<MetaResult<TItem[]>>,
): Promise<TItem[]> {
  const first = await fetchPage(1);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, (first.meta?.totalPages ?? 1) - 1) }, (_, index) =>
      fetchPage(index + 2).then((result) => result.data)),
  );
  let rows: TItem[] = [...first.data];
  for (const pageRows of rest) rows = rows.concat(pageRows);
  return rows;
}

const LOGIN_STATUS_LABEL: Record<BrokerLoginStatus, string> = {
  logged_in: 'Logged in',
  invite_pending: 'Invite pending',
  inactive: 'Inactive',
  no_invite: 'No invite',
};

function formatPhone(phone: string): string {
  // +91XXXXXXXXXX → +91 XXXXX XXXXX
  if (/^\+91\d{10}$/.test(phone)) {
    return `+91 ${phone.slice(3, 8)} ${phone.slice(8)}`;
  }
  return phone;
}

export function BrokersPage() {
  const admin = useAdmin();
  const {
    brokers, brokersLoading, brokersError,
    brokerPage, setBrokerPage, brokerTotalPages, brokerTotal,
    brokerSearch, setBrokerSearch, brokerActiveFilter,
    refreshBrokers,
    brokerAddOpen, closeBrokerAdd,
    brokerAddName, setBrokerAddName, brokerAddPhone, setBrokerAddPhone,
    brokerAddError, brokerAddSaving, submitBrokerAdd,
    brokerEditId, openBrokerEdit, closeBrokerEdit,
    brokerEditName, setBrokerEditName, brokerEditPhone, setBrokerEditPhone,
    brokerEditError, brokerEditSaving, submitBrokerEdit,
    deactivateBroker, reactivateBroker,
    liveMode,
    searchQuery,
    flash,
  } = admin;
  const [selectedBrokerId, setSelectedBrokerId] = useState<string | null>(null);
  const [brokerToDeactivate, setBrokerToDeactivate] = useState<Broker | null>(null);
  const [deactivatingBroker, setDeactivatingBroker] = useState(false);
  const [brokerDetail, setBrokerDetail] = useState<BackendBroker | null>(null);
  const [brokerDetailLoading, setBrokerDetailLoading] = useState(false);
  const [brokerDetailError, setBrokerDetailError] = useState<string | null>(null);
  const [commodities, setCommodities] = useState<BackendCommodity[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<BackendCategory[]>([]);
  const [commoditiesLoading, setCommoditiesLoading] = useState(false);
  const [commoditiesError, setCommoditiesError] = useState<string | null>(null);
  /* broker's own rates (§22B) */
  const [rates, setRates] = useState<BackendBrokerCommissionRate[]>([]);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [rateCategoryId, setRateCategoryId] = useState('');
  const [rateCommodityId, setRateCommodityId] = useState('');
  const [rateType, setRateType] = useState<BackendCommissionType>('per_bag');
  const [rateValue, setRateValue] = useState('');
  const [rateFormError, setRateFormError] = useState<string | null>(null);
  const [rateSaving, setRateSaving] = useState(false);
  const [busyRateId, setBusyRateId] = useState<string | null>(null);
  const [clearingLevel, setClearingLevel] = useState<BackendCommissionLevel | null>(null);
  const addBrokerPanel = useRef<HTMLDivElement>(null);
  const addBrokerPhone = useRef<HTMLInputElement>(null);

  // Debounce the top-level searchQuery into brokerSearch so users can type
  // without hammering the API on every keystroke.
  const [localSearch, setLocalSearch] = useState(brokerSearch);

  useEffect(() => {
    setLocalSearch(brokerSearch);
  }, [brokerSearch]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (localSearch !== brokerSearch) {
        setBrokerSearch(localSearch);
        setBrokerPage(1);
      }
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [localSearch, brokerSearch, setBrokerSearch, setBrokerPage]);

  // Sync the global header search bar into the broker search as well.
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    const nextSearch = searchQuery.trim();
    if (q !== localSearch.toLowerCase()) {
      setLocalSearch(nextSearch);
    }
    // Only trigger when the global query changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  useEffect(() => {
    if (liveMode) void refreshBrokers();
  }, [liveMode, brokerPage, brokerSearch, brokerActiveFilter, refreshBrokers]);

  useEffect(() => {
    if (!brokerAddOpen) return;
    addBrokerPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    addBrokerPhone.current?.focus({ preventScroll: true });
    closeBrokerAdd();
  }, [brokerAddOpen, closeBrokerAdd]);

  useEffect(() => {
    if (!liveMode) return;
    let active = true;
    const loadTaxonomy = async () => {
      setCommoditiesLoading(true);
      setCommoditiesError(null);
      try {
        const [commodityRows, categoryRows] = await Promise.all([
          fetchAllPages((page) => commoditiesApi.list({ page, limit: 100 })),
          fetchAllPages((page) => categoriesApi.list({ page, limit: 100 })),
        ]);
        if (active) {
          setCommodities(commodityRows);
          setCategoryOptions(categoryRows);
        }
      } catch (error: unknown) {
        if (active) {
          setCommoditiesError(error instanceof ApiError ? error.message : 'Could not load categories / commodities.');
        }
      } finally {
        if (active) setCommoditiesLoading(false);
      }
    };
    void loadTaxonomy();
    return () => { active = false; };
  }, [liveMode]);

  // Client-side filter for demo / non-live mode
  const view = useMemo(() => {
    if (liveMode) return brokers;
    const q = localSearch.trim().toLowerCase();
    return brokers.filter(
      (b) =>
        (brokerActiveFilter === 'all' || String(b.active) === brokerActiveFilter) &&
        (!q || b.name.toLowerCase().includes(q) || b.phone.includes(q)),
    );
  }, [brokers, liveMode, localSearch, brokerActiveFilter]);

  const selectedBroker = useMemo(
    () => view.find((b) => b.id === selectedBrokerId) ?? view[0] ?? null,
    [view, selectedBrokerId],
  );
  const editRow = useMemo(
    () => brokers.find((broker) => broker.id === brokerEditId) ?? null,
    [brokers, brokerEditId],
  );

  useEffect(() => {
    if (!selectedBroker) {
      setBrokerDetail(null);
      setBrokerDetailError(null);
      return;
    }

    let active = true;
    setBrokerDetailLoading(true);
    setBrokerDetailError(null);
    void brokersApi.getById(selectedBroker.id)
      .then((detail) => {
        if (active) setBrokerDetail(detail);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setBrokerDetail(null);
        setBrokerDetailError(error instanceof ApiError ? error.message : 'Could not load broker details.');
      })
      .finally(() => {
        if (active) setBrokerDetailLoading(false);
      });

    return () => { active = false; };
  }, [selectedBroker?.id]);

  const refreshRates = useCallback(async (brokerId: string) => {
    setRatesLoading(true);
    setRatesError(null);
    try {
      setRates(await brokerCommissionsApi.list(brokerId));
    } catch (e) {
      setRates([]);
      setRatesError(e instanceof ApiError ? e.message : 'Could not load this broker’s rates.');
    } finally {
      setRatesLoading(false);
    }
  }, []);

  useEffect(() => {
    setRates([]);
    setRatesError(null);
    setRateCategoryId('');
    setRateCommodityId('');
    setRateValue('');
    setRateFormError(null);
    if (!selectedBroker || !liveMode) return;
    void refreshRates(selectedBroker.id);
  }, [selectedBroker?.id, liveMode, refreshRates]);

  useEffect(() => {
    if (!categoryOptions.length) return;
    if (!rateCategoryId || !categoryOptions.some((category) => category.id === rateCategoryId)) {
      setRateCategoryId(categoryOptions[0].id);
    }
  }, [categoryOptions, rateCategoryId]);

  const commoditiesForRate = useMemo(
    () => commodities.filter((commodity) => commodity.categoryId === rateCategoryId),
    [commodities, rateCategoryId],
  );

  const saveRate = async () => {
    if (!selectedBroker) return;
    if (!rateCategoryId) {
      setRateFormError('Pick a category first.');
      return;
    }
    const invalid = commissionRateError(rateValue, rateType);
    if (invalid) {
      setRateFormError(invalid);
      return;
    }
    setRateFormError(null);
    setRateSaving(true);
    try {
      const saved = await brokerCommissionsApi.set(selectedBroker.id, {
        categoryId: rateCategoryId,
        commodityId: rateCommodityId || undefined,
        commissionType: rateType,
        commissionRate: Number(rateValue),
      });
      flash(`${saved.level === 'commodity' ? 'Commodity' : 'Category'} rate saved`);
      setRateValue('');
      setRateCommodityId('');
      await refreshRates(selectedBroker.id);
    } catch (e) {
      setRateFormError(e instanceof ApiError ? e.message : 'Could not save this rate.');
    } finally {
      setRateSaving(false);
    }
  };

  const deleteRate = async (rate: BackendBrokerCommissionRate) => {
    if (!selectedBroker) return;
    if (!window.confirm(`Remove the ${rate.level} rate for ${rate.commodityName ?? rate.categoryName}?`)) return;
    setBusyRateId(rate.id);
    try {
      await brokerCommissionsApi.removeOne(selectedBroker.id, rate.id);
      flash('Rate removed');
      await refreshRates(selectedBroker.id);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : 'Could not remove this rate.');
    } finally {
      setBusyRateId(null);
    }
  };

  const clearRates = async (level: BackendCommissionLevel) => {
    if (!selectedBroker) return;
    if (!window.confirm(`Remove all ${level}-level rates for this broker?`)) return;
    setClearingLevel(level);
    try {
      const result = await brokerCommissionsApi.removeLevel(selectedBroker.id, level);
      flash(`${result.deleted} ${level}-level rate${result.deleted === 1 ? '' : 's'} removed`);
      await refreshRates(selectedBroker.id);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : 'Could not remove these rates.');
    } finally {
      setClearingLevel(null);
    }
  };

  const confirmDeactivate = (b: Broker) => {
    setBrokerToDeactivate(b);
  };

  const handleDeactivate = async () => {
    if (!brokerToDeactivate || deactivatingBroker) return;
    setDeactivatingBroker(true);
    try {
      if (await deactivateBroker(brokerToDeactivate.id)) setBrokerToDeactivate(null);
    } finally {
      setDeactivatingBroker(false);
    }
  };

  const confirmReactivate = (b: Broker) => {
    void reactivateBroker(b.id);
  };

  return (
    <>
      {!liveMode ? (
        <div className="callout-info">
          Connect to a live backend (configure <strong>VITE_API_BASE_URL</strong>) to manage brokers — the broker directory is stored server-side and requires an admin session.
        </div>
      ) : null}

      <div className="broker-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel">
            {liveMode && brokerTotal > 0 ? (
              <div className="text-muted" style={{ padding: '10px 14px', fontSize: 11.5, borderBottom: '1px solid var(--color-neutral-200)' }}>
                {brokerTotal} broker{brokerTotal !== 1 ? 's' : ''}
              </div>
            ) : null}
            {brokersLoading ? (
              <div className="text-muted" style={{ padding: '18px 16px', fontSize: 13 }}>Loading brokers…</div>
            ) : null}
            {brokersError ? (
              <div className="field-error" style={{ padding: '12px 16px' }}>{brokersError}</div>
            ) : null}
            {view.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`broker-select-row${selectedBroker?.id === b.id ? ' selected' : ''}`}
                onClick={() => setSelectedBrokerId(b.id)}
                aria-pressed={selectedBroker?.id === b.id}
              >
                <span style={{ display: 'block', minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name}</span>
                  <span className="text-muted" style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>
                    {formatPhone(b.phone)}
                  </span>
                  <span className="text-muted" style={{ display: 'block', fontSize: 11, marginTop: 2 }}>
                    {LOGIN_STATUS_LABEL[b.loginStatus] ?? b.loginStatus}
                  </span>
                </span>
                <span className={`tag ${b.active ? 'tag-accent' : 'tag-neutral'}`} style={{ fontSize: 10, padding: '2px 8px' }}>
                  {b.active ? 'Active' : 'Inactive'}
                </span>
              </button>
            ))}
            {view.length === 0 && !brokersLoading && !brokersError ? (
              <EmptyState
                message={
                  liveMode
                    ? 'No brokers found. Add your first broker below.'
                    : 'No brokers yet — connect a live backend to load the broker directory.'
                }
              />
            ) : null}
            {brokerTotalPages > 1 ? (
              <div style={{ padding: '10px 12px', borderTop: '1px solid var(--color-neutral-200)' }}>
                <Pagination
                  page={brokerPage}
                  totalPages={brokerTotalPages}
                  total={brokerTotal}
                  pageSize={20}
                  onPageChange={setBrokerPage}
                  disabled={brokersLoading}
                />
              </div>
            ) : null}
          </div>

          <div className="panel" ref={addBrokerPanel} style={{ padding: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Add a broker</div>
            <p className="text-muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 12 }}>
              Name and phone only. Adding a broker creates their pending invite automatically, so they can
              log in with OTP straight away. Rates are set separately below.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submitBrokerAdd();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <Field label="Phone number" required>
                <div style={{ display: 'flex', gap: 6 }}>
                  <span className="input" aria-hidden="true" style={{ width: 44, flex: 'none', display: 'grid', placeItems: 'center', padding: 0 }}>+91</span>
                  <input
                    ref={addBrokerPhone}
                    className="input"
                    placeholder="98xxx xxxxx"
                    value={brokerAddPhone}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, '');
                      setBrokerAddPhone(digits.replace(/^91(?=\d{10}$)/, '').slice(0, 10));
                    }}
                    inputMode="tel"
                    autoComplete="tel-national"
                    aria-label="Broker phone number"
                    minLength={10}
                    maxLength={10}
                    pattern="[6-9][0-9]{9}"
                    title="Enter a valid 10-digit mobile number."
                    required
                    disabled={!liveMode || brokerAddSaving}
                  />
                </div>
              </Field>
              <Field label="Name" required>
                <input
                  className="input"
                  placeholder="e.g. Ratan"
                  value={brokerAddName}
                  onChange={(event) => setBrokerAddName(event.target.value)}
                  maxLength={100}
                  required
                  disabled={!liveMode || brokerAddSaving}
                />
              </Field>
              {brokerAddError ? <div className="field-error" role="alert">{brokerAddError}</div> : null}
              <button className="btn btn-primary btn-block" type="submit" disabled={!liveMode || brokerAddSaving}>
                {brokerAddSaving ? 'Adding…' : 'Add broker'}
              </button>
            </form>
          </div>
        </div>

        {selectedBroker ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="panel" style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 style={{ fontSize: 18, marginBottom: 3 }}>{selectedBroker.name}</h2>
                  <div className="text-muted" style={{ fontSize: 13 }}>{formatPhone(selectedBroker.phone)}</div>
                  <div className="text-muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                    {LOGIN_STATUS_LABEL[selectedBroker.loginStatus] ?? selectedBroker.loginStatus}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className={`tag ${selectedBroker.active ? 'tag-accent' : 'tag-neutral'}`}>
                    {selectedBroker.active ? 'Active' : 'Inactive'}
                  </span>
                  <button
                    className="btn btn-primary"
                    onClick={() => openBrokerEdit(selectedBroker.id)}
                    style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
                  >
                    Edit
                  </button>
                  {selectedBroker.active ? (
                    <button
                      className="btn btn-danger"
                      onClick={() => confirmDeactivate(selectedBroker)}
                      style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      className="btn btn-secondary"
                      onClick={() => confirmReactivate(selectedBroker)}
                      style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
                    >
                      Reactivate
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="panel" style={{ padding: 20 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>Broker rates</div>
              <p className="text-muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 14 }}>
                A rate for one commodity overrides this broker's rate for the whole category, which in turn
                overrides the category default. Changing rates never changes past trades.
              </p>
              {brokerDetailError ? <div className="field-error" role="alert">{brokerDetailError}</div> : null}
              {commoditiesError ? <div className="field-error" role="alert">{commoditiesError}</div> : null}
              {brokerDetailLoading ? <div className="text-muted" style={{ fontSize: 12 }}>Loading broker details…</div> : null}
              {brokerDetail && !brokerDetailLoading ? (
                <div className="text-muted" style={{ fontSize: 12, marginBottom: 14 }}>
                  Trades attributed: {brokerDetail.tradeCount ?? 0}
                </div>
              ) : null}
              <div style={{ borderTop: '1px solid var(--color-neutral-200)', paddingTop: 14 }}>
                <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 10 }}>Set a rate</div>
                <div className="commission-rate-form">
                  <Field label="Category" required>
                    <select
                      className="input"
                      value={rateCategoryId}
                      onChange={(event) => {
                        setRateCategoryId(event.target.value);
                        setRateCommodityId('');
                      }}
                      disabled={!liveMode || commoditiesLoading || !!commoditiesError || categoryOptions.length === 0}
                      aria-label="Rate category"
                    >
                      <option value="">{commoditiesLoading ? 'Loading…' : 'Select category'}</option>
                      {categoryOptions.map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Commodity">
                    <select
                      className="input"
                      value={rateCommodityId}
                      onChange={(event) => setRateCommodityId(event.target.value)}
                      disabled={!rateCategoryId || commoditiesLoading || commoditiesForRate.length === 0}
                      aria-label="Rate commodity"
                    >
                      <option value="">
                        Whole category{categoryOptions.find((c) => c.id === rateCategoryId)?.name
                          ? ` (${categoryOptions.find((c) => c.id === rateCategoryId)?.name})`
                          : ''}
                      </option>
                      {commoditiesForRate.map((commodity) => (
                        <option key={commodity.id} value={commodity.id}>{commodity.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Type" required>
                    <select
                      className="input"
                      value={rateType}
                      onChange={(event) => setRateType(event.target.value as BackendCommissionType)}
                      aria-label="Rate type"
                    >
                      <option value="per_bag">{COMMISSION_TYPE_LABEL.per_bag}</option>
                      <option value="percent">{COMMISSION_TYPE_LABEL.percent}</option>
                    </select>
                  </Field>
                  <Field label="Rate" error={rateFormError} required>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={rateType === 'percent' ? 100 : undefined}
                      step="0.01"
                      placeholder={rateType === 'percent' ? 'e.g. 0.5' : 'e.g. 5'}
                      value={rateValue}
                      onChange={(event) => setRateValue(event.target.value)}
                      disabled={!liveMode || rateSaving}
                      aria-label="Rate value"
                    />
                  </Field>
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => { void saveRate(); }}
                    disabled={!liveMode || rateSaving || commoditiesLoading}
                  >
                    {rateSaving ? 'Saving…' : 'Save rate'}
                  </button>
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--color-neutral-200)', paddingTop: 14, marginTop: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Current rates</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => { void clearRates('commodity'); }}
                      disabled={!rates.some((rate) => rate.level === 'commodity') || clearingLevel !== null}
                    >
                      {clearingLevel === 'commodity' ? '…' : 'Clear commodity rates'}
                    </button>
                    <button
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => { void clearRates('category'); }}
                      disabled={!rates.some((rate) => rate.level === 'category') || clearingLevel !== null}
                    >
                      {clearingLevel === 'category' ? '…' : 'Clear category rates'}
                    </button>
                  </div>
                </div>
                {ratesError ? <div className="field-error" role="alert">{ratesError}</div> : null}
                {ratesLoading ? <div className="text-muted" style={{ fontSize: 12 }}>Loading rates…</div> : null}
                {!ratesLoading && !rates.length && !ratesError ? (
                  <EmptyState message="No own rates yet — this broker falls back to the category default." />
                ) : null}
                {rates.map((rate) => {
                  const categoryName = categoryOptions.find((c) => c.id === rate.categoryId)?.name ?? rate.categoryName;
                  return (
                    <div
                      key={rate.id}
                      className="grid-row"
                      style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,.8fr) minmax(0,.8fr) auto', padding: '10px 0' }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{rate.commodityName ?? `${categoryName} (all)`}</div>
                        <div className="text-muted" style={{ fontSize: 11 }}>
                          {rate.level === 'commodity' ? `Commodity · ${categoryName}` : 'Category'}
                        </div>
                      </div>
                      <div className="text-muted">{COMMISSION_TYPE_LABEL[rate.commissionType]}</div>
                      <div style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {commissionLabel(rate.commissionType, rate.commissionRate)}
                      </div>
                      <button
                        className="btn btn-danger-ghost btn-sm"
                        onClick={() => { void deleteRate(rate); }}
                        disabled={busyRateId === rate.id}
                      >
                        {busyRateId === rate.id ? '…' : 'Remove'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="panel">
            <EmptyState message="Select a broker to view their details and commission." />
          </div>
        )}
      </div>

      {editRow ? (
        <Modal
          title="Edit broker"
          subtitle={editRow.name}
          onClose={closeBrokerEdit}
          onSave={() => { void submitBrokerEdit(); }}
          saveLabel={brokerEditSaving ? 'Saving…' : 'Save changes'}
          saveDisabled={brokerEditSaving}
        >
          <div className="form-2col">
            <Field label="Name">
              <input
                className="input"
                value={brokerEditName}
                onChange={(event) => setBrokerEditName(event.target.value)}
                maxLength={100}
                disabled={brokerEditSaving}
              />
            </Field>
            <Field label="Mobile number">
              <input
                className="input"
                value={brokerEditPhone}
                onChange={(event) => setBrokerEditPhone(event.target.value.replace(/\D/g, '').slice(0, 10))}
                inputMode="tel"
                minLength={10}
                maxLength={10}
                pattern="[6-9][0-9]{9}"
                title="Enter a valid 10-digit mobile number."
                disabled={brokerEditSaving}
              />
            </Field>
          </div>
          {brokerEditError ? <div className="field-error" role="alert">{brokerEditError}</div> : null}
        </Modal>
      ) : null}
      {brokerToDeactivate ? (
        <Modal
          title="Deactivate this broker?"
          subtitle="Please confirm this account change."
          onClose={() => {
            if (!deactivatingBroker) setBrokerToDeactivate(null);
          }}
          onSave={() => { void handleDeactivate(); }}
          saveLabel={deactivatingBroker ? 'Deactivating…' : 'Yes, deactivate'}
          saveDisabled={deactivatingBroker}
          saveClassName="btn btn-danger"
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 12, padding: '4px 8px 8px' }}>
            <div
              aria-hidden="true"
              style={{
                width: 58, height: 58, borderRadius: '50%', display: 'grid', placeItems: 'center',
                background: 'color-mix(in srgb, #d64545 12%, transparent)', color: '#d64545',
                fontSize: 28, fontWeight: 700,
              }}
            >
              !
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.6 }}>
              <strong>{brokerToDeactivate.name}</strong> will no longer appear in the active broker list.
              <div className="text-muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                Past trades will keep their broker attribution.
              </div>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

