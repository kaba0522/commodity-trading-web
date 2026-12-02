import { useEffect, useState } from 'react';
import { Field, Pagination, usePagination } from '../../components/common/controls';
import { ApiError } from '../../services/api';
import { settingsApi } from '../../services/backend';
import type { BackendSetting } from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface NegotiationForm {
  offerExpiryTime: string;
  offerCutoffHours: string;
  marketOpenTime: string;
  maxCountersPerSide: string;
  minOfferPct: string;
  notificationMaxAttempts: string;
}

const NEGOTIATION_DEFAULTS: NegotiationForm = {
  offerExpiryTime: '00:00',
  offerCutoffHours: '2',
  marketOpenTime: '09:30',
  maxCountersPerSide: '2',
  minOfferPct: '90',
  notificationMaxAttempts: '3',
};

function readSettingValue(setting: BackendSetting | undefined, prop: string, fallback: string): string {
  const value = setting?.value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const raw = (value as Record<string, unknown>)[prop];
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : fallback;
}

function negotiationFormFromSettings(settings: BackendSetting[]): NegotiationForm {
  const byKey = new Map(settings.map((setting) => [setting.key, setting]));
  return {
    offerExpiryTime: readSettingValue(byKey.get('offer_expiry_time'), 'time', NEGOTIATION_DEFAULTS.offerExpiryTime),
    offerCutoffHours: readSettingValue(byKey.get('offer_cutoff_hours'), 'hours', NEGOTIATION_DEFAULTS.offerCutoffHours),
    marketOpenTime: readSettingValue(byKey.get('market_open_time'), 'time', NEGOTIATION_DEFAULTS.marketOpenTime),
    maxCountersPerSide: readSettingValue(byKey.get('max_counters_per_side'), 'value', NEGOTIATION_DEFAULTS.maxCountersPerSide),
    minOfferPct: readSettingValue(byKey.get('min_offer_pct'), 'value', NEGOTIATION_DEFAULTS.minOfferPct),
    notificationMaxAttempts: readSettingValue(byKey.get('notification_max_attempts'), 'value', NEGOTIATION_DEFAULTS.notificationMaxAttempts),
  };
}

function SettingsIcon({ name }: { name: 'clock' | 'truck' | 'card' | 'document' | 'chat' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'clock' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3.5 2" />
        </>
      ) : name === 'truck' ? (
        <>
          <path d="M14 18V6a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h2" />
          <path d="M14 9h4l4 4v4a1 1 0 0 1-1 1h-2" />
          <circle cx="7.5" cy="18.5" r="2.5" />
          <circle cx="17.5" cy="18.5" r="2.5" />
        </>
      ) : name === 'card' ? (
        <>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M2 10h20" />
        </>
      ) : name === 'chat' ? (
        <>
          <path d="M21 11.5a8 8 0 0 1-8 8H8l-5 3 1.5-4.5a8 8 0 1 1 16.5-6.5z" />
          <path d="M8 11.5h8" />
        </>
      ) : (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
        </>
      )}
    </svg>
  );
}

export function SettingsPage() {
  const admin = useAdmin();
  const {
    expiryTime, setExpiryTime, freightExpiryTime, setFreightExpiryTime, timezone,
    defaultPaymentTerms, setDefaultPaymentTerms, saveSettings,
    saveFreightExpiry,
    flash,
    liveMode, settingsLoading, settingsError,
    refreshLiveSettings,
    tosVersions, tosVersionsLoading, tosVersionsError, refreshTosVersions, publishTosVersion,
  } = admin;

  const [tosForm, setTosForm] = useState({ effectiveDate: '', termsUrl: '', privacyUrl: '' });
  const [tosError, setTosError] = useState<string | null>(null);

  const [negotiationForm, setNegotiationForm] = useState<NegotiationForm>(NEGOTIATION_DEFAULTS);
  const [negotiationLoading, setNegotiationLoading] = useState(liveMode);
  const [negotiationSaving, setNegotiationSaving] = useState(false);
  const [negotiationError, setNegotiationError] = useState<string | null>(null);
  const [negotiationSuccess, setNegotiationSuccess] = useState<string | null>(null);

  const {
    page: tosPage, setPage: setTosPage, totalPages: tosTotalPages, pageItems: tosPageItems,
  } = usePagination(tosVersions, 5, 'tos');

  // Live backend: price_expiry_time and ToS versions (admin-only).
  useEffect(() => {
    if (!liveMode) return;
    void refreshTosVersions();
  }, [liveMode, refreshTosVersions]);

  // Reuse the shared settings load; it also supplies the expiry values used elsewhere.
  useEffect(() => {
    if (!liveMode) return;
    let active = true;
    setNegotiationLoading(true);
    setNegotiationError(null);
    void refreshLiveSettings()
      .then((data) => {
        if (active) setNegotiationForm(negotiationFormFromSettings(data));
      })
      .catch((error: unknown) => {
        if (active) setNegotiationError(error instanceof ApiError ? error.message : 'Could not load negotiation settings.');
      })
      .finally(() => {
        if (active) setNegotiationLoading(false);
      });
    return () => { active = false; };
  }, [liveMode, refreshLiveSettings]);

  const updateNegotiationField = (field: keyof NegotiationForm, value: string) => {
    setNegotiationForm((previous) => ({ ...previous, [field]: value }));
    setNegotiationSuccess(null);
  };

  const saveNegotiationSettings = async () => {
    const { offerExpiryTime, marketOpenTime } = negotiationForm;
    if (!TIME_PATTERN.test(offerExpiryTime) || !TIME_PATTERN.test(marketOpenTime)) {
      setNegotiationError('Offer expiry and market open time must be HH:mm (24-hour).');
      setNegotiationSuccess(null);
      return;
    }
    const numericFields = [
      negotiationForm.offerCutoffHours,
      negotiationForm.maxCountersPerSide,
      negotiationForm.minOfferPct,
      negotiationForm.notificationMaxAttempts,
    ];
    if (numericFields.some((value) => value.trim() === '')) {
      setNegotiationError('All numeric negotiation settings are required.');
      setNegotiationSuccess(null);
      return;
    }
    const hours = Number(negotiationForm.offerCutoffHours);
    const counters = Number(negotiationForm.maxCountersPerSide);
    const minPct = Number(negotiationForm.minOfferPct);
    const attempts = Number(negotiationForm.notificationMaxAttempts);
    if (![hours, counters, minPct, attempts].every((value) => Number.isFinite(value))) {
      setNegotiationError('Numeric settings must be valid numbers.');
      setNegotiationSuccess(null);
      return;
    }
    if (hours < 0 || !Number.isInteger(counters) || counters < 1 || !Number.isInteger(attempts) || attempts < 1) {
      setNegotiationError('Cutoff hours must be 0 or more; counters and attempts must be whole numbers of at least 1.');
      setNegotiationSuccess(null);
      return;
    }
    if (minPct < 0 || minPct > 100) {
      setNegotiationError('Minimum offer percentage must be between 0 and 100.');
      setNegotiationSuccess(null);
      return;
    }

    setNegotiationError(null);
    setNegotiationSuccess(null);
    setNegotiationSaving(true);
    try {
      await Promise.all([
        settingsApi.update('offer_expiry_time', { time: offerExpiryTime }),
        settingsApi.update('offer_cutoff_hours', { hours }),
        settingsApi.update('market_open_time', { time: marketOpenTime }),
        settingsApi.update('max_counters_per_side', { value: counters }),
        settingsApi.update('min_offer_pct', { value: minPct }),
        settingsApi.update('notification_max_attempts', { value: attempts }),
      ]);
      const savedSettings = await refreshLiveSettings(true);
      setNegotiationForm(negotiationFormFromSettings(savedSettings));
      setNegotiationSuccess('Negotiation settings saved.');
    } catch (error) {
      setNegotiationError(error instanceof ApiError ? error.message : 'Could not save negotiation settings.');
    } finally {
      setNegotiationSaving(false);
    }
  };

  const submitTos = async () => {
    if (!tosForm.effectiveDate || !tosForm.termsUrl.trim() || !tosForm.privacyUrl.trim()) {
      setTosError('Effective date, terms URL and privacy URL are all required.');
      return;
    }
    setTosError(null);
    try {
      await publishTosVersion({
        effectiveDate: new Date(tosForm.effectiveDate).toISOString(),
        termsUrl: tosForm.termsUrl.trim(),
        privacyUrl: tosForm.privacyUrl.trim(),
      });
      setTosForm({ effectiveDate: '', termsUrl: '', privacyUrl: '' });
    } catch (e) {
      setTosError(e instanceof Error ? e.message : 'Publish failed.');
    }
  };

  const savePaymentTerms = () => {
    try {
      localStorage.setItem('kkpk-default-payment-terms', defaultPaymentTerms);
      flash('Payment terms saved in this browser');
    } catch {
      flash('Could not save payment terms in this browser');
    }
  };

  return (
    <div className={`settings-board${liveMode ? '' : ' settings-board--two'}`}>
      {settingsError ? <div className="field-error settings-board-error" role="alert">{settingsError}</div> : null}

      {/* — commodity price expiry — */}
      <section className="panel settings-card" aria-labelledby="settings-price-title">
        <div className="settings-card-head">
          <span className="settings-card-icon"><SettingsIcon name="clock" /></span>
          <div style={{ minWidth: 0 }}>
            <div className="settings-card-title" id="settings-price-title">
              Price expiry {settingsLoading ? <span className="settings-loading">Loading…</span> : null}
            </div>
            <p className="settings-card-sub">Daily cutoff for sell listings and buy requirements.</p>
          </div>
        </div>
        <div className="settings-card-body">
          <div className="form-2col">
            <Field label="Expires daily at">
              <input className="input" type="time" value={expiryTime} onChange={(e) => setExpiryTime(e.target.value)} />
            </Field>
            <Field label="Timezone">
              <input
                className="input"
                value={liveMode ? 'Asia/Kolkata' : timezone}
                onChange={(e) => admin.setTimezone(e.target.value)}
                disabled={liveMode}
              />
            </Field>
          </div>
          <p className="settings-hint">
            All listings clear at this time. Sellers are pushed a reminder 30 minutes before.
            {liveMode ? ' Timezone is fixed in live mode.' : ''}
          </p>
        </div>
        <div className="settings-card-foot">
          <span className="settings-foot-note">Applies platform-wide</span>
          <button className="btn btn-primary" onClick={saveSettings} disabled={settingsLoading}>
            {liveMode ? 'Save price expiry' : 'Save settings'}
          </button>
        </div>
      </section>

      {/* — freight price expiry (live only) — */}
      {liveMode ? (
        <section className="panel settings-card" aria-labelledby="settings-freight-title">
          <div className="settings-card-head">
            <span className="settings-card-icon"><SettingsIcon name="truck" /></span>
            <div style={{ minWidth: 0 }}>
              <div className="settings-card-title" id="settings-freight-title">
                Freight expiry {settingsLoading ? <span className="settings-loading">Loading…</span> : null}
              </div>
              <p className="settings-card-sub">Daily cutoff for road-freight route prices.</p>
            </div>
          </div>
          <div className="settings-card-body">
            <Field label="Routes expire daily at">
              <input
                className="input"
                type="time"
                value={freightExpiryTime}
                onChange={(e) => setFreightExpiryTime(e.target.value)}
              />
            </Field>
            <p className="settings-hint">
              Independent from commodity prices. An unset value defaults to 02:00 Asia/Kolkata.
            </p>
          </div>
          <div className="settings-card-foot">
            <span className="settings-foot-note">Freight only</span>
            <button className="btn btn-primary" onClick={saveFreightExpiry} disabled={settingsLoading}>
              Save freight expiry
            </button>
          </div>
        </section>
      ) : null}

      {/* — payment terms defaults — */}
      <section className="panel settings-card" aria-labelledby="settings-terms-title">
        <div className="settings-card-head">
          <span className="settings-card-icon"><SettingsIcon name="card" /></span>
          <div style={{ minWidth: 0 }}>
            <div className="settings-card-title" id="settings-terms-title">Payment terms defaults</div>
            <p className="settings-card-sub">Default text shown on every listing.</p>
          </div>
        </div>
        <div className="settings-card-body">
          <Field label="Default text shown on every listing">
            <input
              className="input"
              value={defaultPaymentTerms}
              onChange={(e) => setDefaultPaymentTerms(e.target.value)}
              style={{ minHeight: 40 }}
            />
          </Field>
          <p className="settings-hint">
            Sellers can override this per listing. Saved in this browser only — not synced to the backend.
          </p>
        </div>
        <div className="settings-card-foot">
          <span className="settings-foot-note">Browser only</span>
          <button className="btn btn-primary" onClick={savePaymentTerms}>Save payment terms</button>
        </div>
      </section>

      {/* — negotiation settings (live only) — */}
      {liveMode ? (
        <section className="panel settings-card settings-card-wide" aria-labelledby="settings-negotiation-title">
          <div className="settings-card-head">
            <span className="settings-card-icon"><SettingsIcon name="chat" /></span>
            <div style={{ minWidth: 0 }}>
              <div className="settings-card-title" id="settings-negotiation-title">
                Negotiation settings {negotiationLoading ? <span className="settings-loading">Loading…</span> : null}
              </div>
              <p className="settings-card-sub">Offer windows, counters, minimum offers and notification retries.</p>
            </div>
          </div>
          <div className="settings-card-body">
            {negotiationError ? <div className="field-error" role="alert">{negotiationError}</div> : null}
            {negotiationSuccess ? <div className="callout-info" role="status">{negotiationSuccess}</div> : null}
            <div className="form-3col">
              <Field label="Offer expires daily at">
                <input
                  className="input"
                  type="time"
                  value={negotiationForm.offerExpiryTime}
                  onChange={(e) => updateNegotiationField('offerExpiryTime', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
              <Field label="Market opens daily at">
                <input
                  className="input"
                  type="time"
                  value={negotiationForm.marketOpenTime}
                  onChange={(e) => updateNegotiationField('marketOpenTime', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
              <Field label="Offer cutoff (hours)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  value={negotiationForm.offerCutoffHours}
                  onChange={(e) => updateNegotiationField('offerCutoffHours', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
            </div>
            <div className="form-3col">
              <Field label="Max counters per side">
                <input
                  className="input"
                  type="number"
                  min="1"
                  value={negotiationForm.maxCountersPerSide}
                  onChange={(e) => updateNegotiationField('maxCountersPerSide', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
              <Field label="Min offer (% of asking price)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  max="100"
                  value={negotiationForm.minOfferPct}
                  onChange={(e) => updateNegotiationField('minOfferPct', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
              <Field label="Notification max attempts">
                <input
                  className="input"
                  type="number"
                  min="1"
                  value={negotiationForm.notificationMaxAttempts}
                  onChange={(e) => updateNegotiationField('notificationMaxAttempts', e.target.value)}
                  disabled={negotiationLoading || negotiationSaving}
                />
              </Field>
            </div>
            <p className="settings-hint">These values apply to every negotiation. Missing settings fall back to the defaults above.</p>
          </div>
          <div className="settings-card-foot">
            <span className="settings-foot-note">Applies platform-wide</span>
            <button
              className="btn btn-primary"
              onClick={() => { void saveNegotiationSettings(); }}
              disabled={negotiationLoading || negotiationSaving}
            >
              {negotiationSaving ? 'Saving…' : 'Save negotiation settings'}
            </button>
          </div>
        </section>
      ) : null}

      {/* — terms & privacy versions (live only) — */}
      {liveMode ? (
        <section className="panel settings-card settings-card-wide" aria-labelledby="settings-tos-title">
          <div className="settings-card-head">
            <span className="settings-card-icon"><SettingsIcon name="document" /></span>
            <div style={{ minWidth: 0 }}>
              <div className="settings-card-title" id="settings-tos-title">
                Terms &amp; privacy versions {tosVersionsLoading ? <span className="settings-loading">Loading…</span> : null}
              </div>
              <p className="settings-card-sub">Publishing a version forces every user to re-accept on next login.</p>
            </div>
            <span className="tag tag-neutral settings-head-tag">Admin only</span>
          </div>

          <div className="settings-card-body">
            {tosVersionsError ? <div className="field-error" role="alert">{tosVersionsError}</div> : null}
            <div className="settings-legal-grid">
              <div className="settings-version-list">
                <div className="settings-section-label">Published versions</div>
                {tosPageItems.map((v) => (
                  <div key={v.id} className="settings-version-row">
                    <span className="settings-version-badge">v{v.version}</span>
                    <div className="settings-version-meta">
                      <div className="settings-version-date">
                        Effective {new Date(v.effectiveDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </div>
                      <div className="settings-version-links">
                        {v.termsUrl ? <a href={v.termsUrl} target="_blank" rel="noreferrer">Terms ↗</a> : null}
                        {v.privacyUrl ? <a href={v.privacyUrl} target="_blank" rel="noreferrer">Privacy ↗</a> : null}
                      </div>
                    </div>
                  </div>
                ))}
                {tosVersions.length === 0 && !tosVersionsLoading ? (
                  <div className="empty-note">No terms versions published yet.</div>
                ) : null}
                {tosTotalPages > 1 ? (
                  <Pagination
                    page={tosPage}
                    totalPages={tosTotalPages}
                    total={tosVersions.length}
                    pageSize={5}
                    onPageChange={setTosPage}
                  />
                ) : null}
              </div>

              <div className="settings-publish">
                <div className="settings-section-label">Publish a new version</div>
                <div className="settings-publish-fields">
                  <Field label="Effective date" required>
                    <input className="input" type="date" value={tosForm.effectiveDate} onChange={(e) => setTosForm({ ...tosForm, effectiveDate: e.target.value })} />
                  </Field>
                  <Field label="Terms URL" required>
                    <input className="input" placeholder="https://…" value={tosForm.termsUrl} onChange={(e) => setTosForm({ ...tosForm, termsUrl: e.target.value })} />
                  </Field>
                  <Field label="Privacy URL" required>
                    <input className="input" placeholder="https://…" value={tosForm.privacyUrl} onChange={(e) => setTosForm({ ...tosForm, privacyUrl: e.target.value })} />
                  </Field>
                </div>
                {tosError ? <div className="field-error" role="alert">{tosError}</div> : null}
                <button className="btn btn-primary settings-publish-btn" onClick={() => void submitTos()}>
                  Publish version
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
