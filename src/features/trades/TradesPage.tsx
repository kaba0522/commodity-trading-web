import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Pagination,
  usePagination,
} from '../../components/common/controls';
import { SortableHeaderButton, useSortableRows } from '../../components/common/sorting';
import { ApiError } from '../../services/api';
import {
  brokersApi,
  commissionsApi,
  tradesApi,
  type BackendBrokerOption,
  type BackendCommissionType,
  type BackendTrade,
  type BackendTradeCommissionResult,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import type { Trade } from '../../types';
import {
  COMMISSION_TYPE_LABEL,
  commissionLabel,
  commissionRateError,
  inr,
  lakhs,
} from '../../utils/format';

const GRID: React.CSSProperties = {
  gridTemplateColumns:
    '76px minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) 58px 88px 96px 82px 92px minmax(0,1fr) 104px',
};

interface TradeRow {
  ui: Trade;
  raw: BackendTrade | undefined;
  index: number;
}

type TradeSortKey =
  | 'code'
  | 'item'
  | 'seller'
  | 'buyer'
  | 'bags'
  | 'price'
  | 'value'
  | 'status'
  | 'commission'
  | 'broker';

interface TradesOutletContext {
  registerPrimaryAction: (action: (() => void) | null) => void;
  registerSecondaryAction: (action: (() => void) | null) => void;
}

function commissionTone(status?: string): string {
  if (status === 'set') return 'tag-accent';
  if (status === 'not_set' || status === 'broker_pending') return 'tag-accent-2';
  return 'tag-neutral';
}

function errorText(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  if (e.details == null) return e.message;
  try {
    return `${e.message} — ${JSON.stringify(e.details)}`;
  } catch {
    return e.message;
  }
}

export function TradesPage() {
  const {
    trades, liveTrades, tradesLoading, tradesError, refreshTrades, cancelTrade, setTradeBroker,
    exportCsv, searchQuery, liveMode, flash,
  } = useAdmin();
  const { registerPrimaryAction, registerSecondaryAction } = useOutletContext<TradesOutletContext>();
  const [defaultsCount, setDefaultsCount] = useState<number | null>(null);
  const [brokerOptions, setBrokerOptions] = useState<BackendBrokerOption[]>([]);
  const [tradeId, setTradeId] = useState('');
  const [type, setType] = useState<BackendCommissionType>('per_bag');
  const [rate, setRate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [commissionModalOpen, setCommissionModalOpen] = useState(false);
  const [rowActionId, setRowActionId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TradeRow | null>(null);
  const [result, setResult] = useState<BackendTradeCommissionResult | null>(null);

  useEffect(() => {
    registerPrimaryAction(() => setCommissionModalOpen(true));
    return () => registerPrimaryAction(null);
  }, [registerPrimaryAction]);

  useEffect(() => {
    if (!liveMode) return;
    void refreshTrades();
    let active = true;
    commissionsApi.list()
      .then((rows) => { if (active) setDefaultsCount(rows.filter((row) => row.isSet).length); })
      .catch(() => { if (active) setDefaultsCount(null); });
    brokersApi.options()
      .then((rows) => { if (active) setBrokerOptions(rows); })
      .catch(() => { if (active) setBrokerOptions([]); });
    return () => { active = false; };
  }, [liveMode, refreshTrades]);

  const rows = useMemo<TradeRow[]>(
    () => trades.map((ui, index) => ({ ui, raw: liveTrades[index], index })),
    [trades, liveTrades],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(({ ui }) =>
      [ui.code, ui.item, ui.seller, ui.buyer, ui.broker].some((value) => value.toLowerCase().includes(q)));
  }, [rows, searchQuery]);

  const {
    sortedRows: sortedTrades,
    sortKey,
    sortDirection,
    toggleSort,
  } = useSortableRows<TradeRow, TradeSortKey>(
    filtered,
    'code',
    (row, key) => {
      switch (key) {
        case 'code': return row.ui.code;
        case 'item': return row.ui.item;
        case 'seller': return row.ui.seller;
        case 'buyer': return row.ui.buyer;
        case 'bags': return row.ui.bags;
        case 'price': return row.ui.price;
        case 'value': return row.ui.price * row.ui.bags;
        case 'status': return row.raw?.status ?? 'confirmed';
        case 'commission': return row.raw?.commissionStatus ?? '—';
        case 'broker': return row.ui.broker;
      }
    },
  );

  const tradeValue = (t: Trade) => t.price * t.bags;
  const {
    page, setPage, totalPages, pageItems,
  } = usePagination(
    sortedTrades,
    10,
    `${searchQuery}|${sortKey}|${sortDirection}`,
  );
  const totalValue = filtered.reduce((sum, row) => sum + tradeValue(row.ui), 0);
  const viaBroker = filtered.filter((row) => row.ui.broker !== 'Self').length;
  const pendingCommission = filtered.filter(
    (row) => row.raw?.commissionStatus === 'not_set'
      || row.raw?.commissionStatus === 'broker_pending',
  ).length;
  const cancelled = filtered.filter((row) => row.raw?.status === 'cancelled').length;
  const firms = new Set(filtered.flatMap((row) => [row.ui.seller, row.ui.buyer])).size;

  const summary = [
    { label: 'Trades closed', value: String(filtered.length), meta: filtered.length ? `${viaBroker} through a broker, ${filtered.length - viaBroker} direct` : 'no trades recorded', hot: false },
    { label: 'Value traded', value: lakhs(totalValue), meta: filtered.length ? `across ${firms} firms` : '—', hot: false },
    { label: 'Category defaults', value: defaultsCount == null ? '—' : String(defaultsCount), meta: 'commissions configured by category', hot: false },
    { label: 'Commission pending', value: String(pendingCommission), meta: `${cancelled} cancelled trade${cancelled === 1 ? '' : 's'}`, hot: true },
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
      await refreshTrades(true);
    } catch (e) {
      setFormError(errorText(e, 'Could not set this commission.'));
    } finally {
      setSaving(false);
    }
  };

  const changeBroker = async (row: TradeRow, value: string) => {
    if (!row.raw) return;
    setRowActionId(row.raw.id);
    try {
      if (value === '__self__') await setTradeBroker(row.raw.id, { isSelf: true });
      else await setTradeBroker(row.raw.id, { brokerId: value });
    } catch (e) {
      flash(errorText(e, 'Could not change the broker.'));
    } finally {
      setRowActionId(null);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget?.raw) return;
    const id = cancelTarget.raw.id;
    setCancelTarget(null);
    setRowActionId(id);
    try {
      await cancelTrade(id);
    } catch (e) {
      flash(errorText(e, 'Could not cancel this trade.'));
    } finally {
      setRowActionId(null);
    }
  };

  const handleExport = () => {
    exportCsv('trades', 'trades.csv', [
      ['Trade', 'Item', 'Seller', 'Buyer', 'Bags', 'Price', 'Broker', 'Status', 'Commission'],
      ...filtered.map(({ ui, raw }) => [
        ui.code, ui.item, ui.seller, ui.buyer, String(ui.bags), String(ui.price), ui.broker,
        raw?.status ?? 'confirmed', raw?.commissionStatus ?? '—',
      ]),
    ]);
  };

  const sortableHeader = (label: string, key: TradeSortKey) => {
    const active = sortKey === key;
    return (
      <div
        aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <SortableHeaderButton
          label={label}
          sortKey={key}
          activeSortKey={sortKey}
          direction={sortDirection}
          onSort={toggleSort}
        />
      </div>
    );
  };

  useEffect(() => {
    registerSecondaryAction(handleExport);
    return () => registerSecondaryAction(null);
  }, [handleExport, registerSecondaryAction]);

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
          <div className="grid-head" style={{ ...GRID, minWidth: 1240 }}>
            {sortableHeader('TRADE', 'code')}
            {sortableHeader('ITEM', 'item')}
            {sortableHeader('SELLER', 'seller')}
            {sortableHeader('BUYER', 'buyer')}
            {sortableHeader('BAGS', 'bags')}
            {sortableHeader('PRICE', 'price')}
            {sortableHeader('VALUE', 'value')}
            {sortableHeader('STATUS', 'status')}
            {sortableHeader('COMMISSION', 'commission')}
            {sortableHeader('BROKER', 'broker')}
            <div>ACTION</div>
          </div>
          {pageItems.map((row) => {
            const { ui, raw } = row;
            const brokerValue = !raw || raw.isSelf
              ? '__self__'
              : raw.brokerId || '';
            return (
              <div key={ui.code} className="grid-row" style={{ ...GRID, minWidth: 1240 }}>
                <div style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--color-neutral-600)' }}>{ui.code}</div>
                <div style={{ fontWeight: 600 }}>{ui.item}</div>
                <div>{ui.seller}</div>
                <div>{ui.buyer}</div>
                <div style={{ fontVariantNumeric: 'tabular-nums' }}>{ui.bags}</div>
                <div style={{ fontVariantNumeric: 'tabular-nums' }}>{inr(ui.price)}</div>
                <div style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{lakhs(ui.price * ui.bags)}</div>
                <div>
                  <span
                    className={`tag ${raw?.status === 'cancelled' ? 'tag-neutral' : 'tag-accent'}`}
                    style={{ fontSize: 10, padding: '2px 8px', ...(raw?.status === 'cancelled' ? { color: '#d64545' } : {}) }}
                  >
                    {raw?.status === 'cancelled' ? 'Cancelled' : 'Confirmed'}
                  </span>
                </div>
                <div>
                  <button
                    className={`tag ${commissionTone(raw?.commissionStatus)}`}
                    type="button"
                    style={{ fontSize: 10, padding: '2px 8px', border: 0, cursor: 'pointer' }}
                    title="Fill this trade's commission below"
                    onClick={() => {
                      setTradeId(raw?.id ?? '');
                      setRate('');
                      setFormError(null);
                      setCommissionModalOpen(true);
                    }}
                  >
                    {raw?.commissionStatus === 'not_set' ? 'not_set' : raw?.commissionStatus ?? '—'}
                  </button>
                </div>
                <div>
                  <select
                    className="input"
                    value={brokerValue}
                    disabled={!liveMode || !raw || rowActionId === raw.id || raw.status === 'cancelled'}
                    onChange={(event) => { void changeBroker(row, event.target.value); }}
                    style={{ height: 30, fontSize: 12, padding: '0 6px' }}
                    aria-label={`Broker for trade ${ui.code}`}
                  >
                    {brokerValue && !brokerOptions.some((option) => option.id === brokerValue) && brokerValue !== '__self__' ? (
                      <option value={brokerValue}>{ui.broker}</option>
                    ) : null}
                    {brokerOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                    <option value="__self__">Self</option>
                  </select>
                </div>
                <div>
                  <button
                    className="btn btn-secondary"
                    type="button"
                    disabled={!liveMode || !raw || rowActionId === raw.id || raw.status === 'cancelled'}
                    onClick={() => setCancelTarget(row)}
                    style={{ height: 30, padding: '0 9px', fontSize: 11.5 }}
                  >
                    {rowActionId === raw?.id ? 'Working…' : 'Cancel'}
                  </button>
                </div>
              </div>
            );
          })}
          {tradesLoading ? <div className="text-muted" style={{ padding: 18 }}>Loading trades…</div> : null}
          {tradesError ? <div className="field-error" style={{ padding: 18 }}>{tradesError}</div> : null}
          {!tradesLoading && !tradesError && filtered.length === 0 ? (
            <EmptyState message="No trades yet — confirmed trades from the backend appear here." />
          ) : null}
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

      {cancelTarget ? (
        <ConfirmDialog
          title="Cancel this trade?"
          message="The trade will be marked cancelled for both parties. Its commission snapshot stays on the record for audit."
          detail={`${cancelTarget.ui.code} · ${cancelTarget.ui.item}`}
          confirmLabel="Cancel trade"
          onClose={() => setCancelTarget(null)}
          onConfirm={() => { void confirmCancel(); }}
        />
      ) : null}

      {commissionModalOpen ? (
        <Modal
          title="Fill a not_set commission"
          subtitle="Set the commission for a confirmed trade that has no matching rate."
          onClose={() => { if (!saving) setCommissionModalOpen(false); }}
          onSave={() => { void submitCommission(); }}
          saveLabel={saving ? 'Saving…' : 'Set commission'}
          saveDisabled={!liveMode || saving}
        >
          <p className="text-muted" style={{ fontSize: 11.5, lineHeight: 1.5, margin: 0 }}>
            A commission is decided once when a trade is confirmed. If a listed broker had no matching rate,
            the trade is marked <em>not_set</em> or <em>broker_pending</em> and an admin can set it here.
            The rate rules are the same as for category and broker rates; the amount is calculated from
            this trade's price and bags.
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
                disabled={!liveMode || saving}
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
          </div>
          {result ? (
            <div className="callout-info" style={{ margin: 0 }}>
              <strong>{result.commissionStatus === 'set' ? 'Saved' : result.commissionStatus}</strong>
              {' · '}{commissionLabel(result.commissionType, result.commissionRate)}
              {' · '}{result.commissionAmount == null ? 'amount unavailable' : inr(result.commissionAmount)}
              {' · source: '}{result.commissionSource ?? '—'}
            </div>
          ) : null}
        </Modal>
      ) : null}
    </>
  );
}
