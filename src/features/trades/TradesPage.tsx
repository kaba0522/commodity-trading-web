import { useEffect, useMemo, useState } from 'react';
import { EmptyState, Field, Pagination, usePagination } from '../../components/common/controls';
import { ApiError } from '../../services/api';
import {
  commissionsApi,
  tradesApi,
  type BackendCommissionType,
  type BackendTradeCommissionResult,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import {
  COMMISSION_TYPE_LABEL,
  commissionLabel,
  commissionRateError,
  inr,
  lakhs,
} from '../../utils/format';

const GRID: React.CSSProperties = {
  gridTemplateColumns:
    '84px minmax(0,1.5fr) minmax(0,1.1fr) minmax(0,1.1fr) minmax(0,.6fr) minmax(0,.8fr) minmax(0,.95fr) minmax(0,1fr)',
};

export function TradesPage() {
  const { trades, exportCsv, searchQuery, liveMode, flash } = useAdmin();
  const [defaultsCount, setDefaultsCount] = useState<number | null>(null);
  const [tradeId, setTradeId] = useState('');
  const [type, setType] = useState<BackendCommissionType>('per_bag');
  const [rate, setRate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BackendTradeCommissionResult | null>(null);

  useEffect(() => {
    if (!liveMode) return;
    let active = true;
    commissionsApi.list()
      .then((rows) => { if (active) setDefaultsCount(rows.filter((row) => row.isSet).length); })
      .catch(() => { if (active) setDefaultsCount(null); });
    return () => { active = false; };
  }, [liveMode]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trades;
    return trades.filter((t) =>
      [t.code, t.item, t.seller, t.buyer, t.broker].some((value) => value.toLowerCase().includes(q)));
  }, [trades, searchQuery]);
  const tradeValue = (t: { bags: number; price: number }) => t.price * t.bags;
  const {
    page, setPage, totalPages, pageItems,
  } = usePagination(filtered, 10, searchQuery);
  const totalValue = filtered.reduce((s, t) => s + tradeValue(t), 0);
  const viaBroker = filtered.filter((t) => t.broker !== 'Self').length;
  const direct = filtered.length - viaBroker;
  const firms = new Set(filtered.flatMap((t) => [t.seller, t.buyer])).size;

  const summary = [
    { label: 'Trades closed', value: String(filtered.length), meta: filtered.length ? `${viaBroker} through a broker, ${direct} direct` : 'no trades recorded this session', hot: false },
    { label: 'Value traded', value: lakhs(totalValue), meta: filtered.length ? `across ${firms} firms` : '—', hot: false },
    { label: 'Category defaults', value: defaultsCount == null ? '—' : String(defaultsCount), meta: 'commissions configured by category', hot: false },
    { label: 'Commission snapshots', value: '—', meta: 'set on a trade at confirmation; patch not_set below', hot: true },
  ];

  const submitCommission = async () => {
    const id = tradeId.trim();
    if (!id) {
      setFormError('Enter the trade id.');
      return;
    }
    const invalid = commissionRateError(rate, type);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    setFormError(null);
    setSaving(true);
    setResult(null);
    try {
      const updated = await tradesApi.setCommission(id, {
        commissionType: type,
        commissionRate: Number(rate),
      });
      setResult(updated);
      flash('Commission recorded on the trade');
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Could not set this commission.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    exportCsv('trades', 'trades.csv', [
      ['Trade', 'Item', 'Seller', 'Buyer', 'Bags', 'Price', 'Broker'],
      ...filtered.map((t) => [
        t.code, t.item, t.seller, t.buyer, String(t.bags), String(t.price), t.broker,
      ]),
    ]);
  };

  return (
    <>
      <div className="broker-grid">
        {summary.map((b) => (
          <div
            key={b.label}
            style={b.hot
              ? { background: 'var(--color-accent-2-100)', border: '1px solid var(--color-accent-2-300)', borderRadius: 10, padding: '15px 16px' }
              : { background: 'var(--color-bg)', border: '1px solid var(--color-neutral-300)', borderRadius: 10, padding: '15px 16px' }}
          >
            <div className="text-muted" style={{ fontSize: 11.5 }}>{b.label}</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 5, fontVariantNumeric: 'tabular-nums' }}>{b.value}</div>
            <div style={{ fontSize: 11.5, color: 'var(--color-neutral-600)', marginTop: 3 }}>{b.meta}</div>
          </div>
        ))}
      </div>

      <div className="panel">
        <div className="table-scroll">
          <div className="grid-head" style={{ ...GRID, minWidth: 1020 }}>
            <div>TRADE</div><div>ITEM</div><div>SELLER</div><div>BUYER</div><div>BAGS</div><div>PRICE</div><div>VALUE</div><div>BROKER</div>
          </div>
          {pageItems.map((t) => (
            <div key={t.code} className="grid-row" style={{ ...GRID, minWidth: 1020 }}>
              <div style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--color-neutral-600)' }}>{t.code}</div>
              <div style={{ fontWeight: 600 }}>{t.item}</div>
              <div>{t.seller}</div>
              <div>{t.buyer}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{t.bags}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>{inr(t.price)}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{lakhs(t.price * t.bags)}</div>
              <div>
                <span className={`tag ${t.broker === 'Self' ? 'tag-neutral' : 'tag-accent'}`} style={{ fontSize: 10, padding: '2px 8px' }}>
                  {t.broker}
                </span>
              </div>
            </div>
          ))}
          {filtered.length === 0 ? <EmptyState message="No trades yet — closed trades recorded this session appear here." /> : null}
        </div>
        {totalPages > 1 ? (
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--color-neutral-200)' }}>
            <Pagination
              page={page}
              totalPages={totalPages}
              total={filtered.length}
              pageSize={10}
              onPageChange={setPage}
            />
          </div>
        ) : null}
      </div>

      <div className="panel" style={{ padding: 20 }}>
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Fill a not_set commission</div>
        <p className="text-muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 14 }}>
          A commission is decided once when a trade is confirmed. If a listed broker had no matching rate,
          the trade is marked <em>not_set</em> and an admin can set it here. The rate rules are the same as
          for category and broker rates; the amount is calculated from this trade's price and bags.
        </p>
        <div className="commission-rate-form">
          <Field label="Trade id" required>
            <input
              className="input"
              placeholder="uuid of the trade"
              value={tradeId}
              onChange={(event) => setTradeId(event.target.value)}
              disabled={!liveMode || saving}
              aria-label="Trade id"
            />
          </Field>
          <Field label="Type" required>
            <select
              className="input"
              value={type}
              onChange={(event) => setType(event.target.value as BackendCommissionType)}
              aria-label="Commission type"
            >
              <option value="per_bag">{COMMISSION_TYPE_LABEL.per_bag}</option>
              <option value="percent">{COMMISSION_TYPE_LABEL.percent}</option>
            </select>
          </Field>
          <Field label="Rate" error={formError} required>
            <input
              className="input"
              type="number"
              min={0}
              max={type === 'percent' ? 100 : undefined}
              step="0.01"
              placeholder={type === 'percent' ? 'e.g. 0.5' : 'e.g. 5'}
              value={rate}
              onChange={(event) => setRate(event.target.value)}
              disabled={!liveMode || saving}
              aria-label="Commission rate"
            />
          </Field>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => { void submitCommission(); }}
            disabled={!liveMode || saving}
          >
            {saving ? 'Saving…' : 'Set commission'}
          </button>
        </div>
        {result ? (
          <div className="callout-info" style={{ marginTop: 14, marginBottom: 0 }}>
            <strong>{result.commissionStatus === 'set' ? 'Saved' : result.commissionStatus}</strong>
            {' · '}{commissionLabel(result.commissionType, result.commissionRate)}
            {' · '}{result.commissionAmount == null ? 'amount unavailable' : inr(result.commissionAmount)}
            {' · source: '}{result.commissionSource ?? '—'}
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="callout-info" style={{ flex: 1, minWidth: 260 }}>
          Trade confirmation is not part of this console yet and no admin trade-list endpoint is published,
          so the table above only holds trades closed in this session. Use a trade id from the broker's own
          trade list or your records to patch a commission.
        </div>
        <button className="btn btn-secondary" onClick={handleExport} style={{ height: 40, padding: '0 18px', fontSize: 13, flex: 'none' }}>
          Export CSV
        </button>
      </div>
    </>
  );
}
