import { useEffect, useState } from 'react';
import { EmptyState, Pagination } from '../../components/common/controls';
import { SortableHeaderButton, useSortableRows } from '../../components/common/sorting';
import { ApiError } from '../../services/api';
import { notificationsApi } from '../../services/backend';
import type {
  BackendNotification,
  BackendNotificationStatus,
  NotificationFilters,
} from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import {
  NOTIFICATION_TEMPLATE_LABELS,
  notificationStatusLabel,
  notificationTemplateLabel,
} from '../../utils/format';

type NotificationTab = 'all' | 'failed';

const PAGE_SIZE = 20;

const GRID: React.CSSProperties = {
  gridTemplateColumns:
    '155px minmax(140px,1.1fr) 150px minmax(190px,1.5fr) 90px 95px minmax(190px,1.5fr)',
};

const TEMPLATES = Object.keys(NOTIFICATION_TEMPLATE_LABELS);
const STATUSES: BackendNotificationStatus[] = ['queued', 'sent', 'failed'];

type NotificationSortKey =
  | 'createdAt'
  | 'user'
  | 'template'
  | 'message'
  | 'status'
  | 'attempts'
  | 'error';

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
}

function statusCls(status: string): string {
  if (status === 'sent') return 'tag-accent';
  if (status === 'queued' || status === 'pending') return 'tag-accent-2';
  return 'tag-neutral';
}

export function NotificationsPage() {
  const { liveMode } = useAdmin();
  return liveMode ? <LiveNotificationsPage /> : <DemoNotificationsPage />;
}

function DemoNotificationsPage() {
  return (
    <div className="panel">
      <EmptyState message="Notifications require the live backend. Connect to the live service to inspect delivery attempts." />
    </div>
  );
}

function LiveNotificationsPage() {
  const { flash } = useAdmin();
  const [tab, setTab] = useState<NotificationTab>('all');
  const [status, setStatus] = useState<BackendNotificationStatus | ''>('');
  const [template, setTemplate] = useState('');
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<BackendNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [tab, status, template, userId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const filters: Omit<NotificationFilters, 'status'> = {
      userId: userId.trim() || undefined,
      template: template || undefined,
      page,
      limit: PAGE_SIZE,
    };
    const request = tab === 'failed'
      ? notificationsApi.failed(filters)
      : notificationsApi.list({ ...filters, status: status || undefined });

    void request.then(({ data, meta }) => {
      if (!active) return;
      setRows(data);
      setTotal(meta?.total ?? 0);
      setTotalPages(meta?.totalPages ?? 0);
    }).catch((reason: unknown) => {
      if (!active) return;
      setRows([]);
      setTotal(0);
      setTotalPages(0);
      setError(reason instanceof ApiError ? reason.message : 'Could not load notifications.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [tab, status, template, userId, page]);

  useEffect(() => {
    if (error) flash(error);
  }, [error, flash]);

  const switchTab = (next: NotificationTab) => {
    if (next === tab) return;
    setTab(next);
    setPage(1);
    // The failed endpoint has no status filter; clear any stale choice.
    if (next === 'failed') setStatus('');
  };

  const {
    sortedRows,
    sortKey,
    sortDirection,
    toggleSort,
  } = useSortableRows<BackendNotification, NotificationSortKey>(
    rows,
    'createdAt',
    (row, key) => {
      switch (key) {
        case 'createdAt': return row.createdAt;
        case 'user': return row.user?.name || row.user?.firmName || row.user?.phone || '';
        case 'template': return notificationTemplateLabel(row.template);
        case 'message': return row.text ?? '';
        case 'status': return notificationStatusLabel(row.status);
        case 'attempts': return row.attempts;
        case 'error': return row.lastError ?? '';
      }
    },
  );

  const sortableHeader = (label: string, key: NotificationSortKey) => {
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

  return (
    <>
      <div className="panel filter-bar">
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`btn ${tab === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={tab === 'all'}
            onClick={() => switchTab('all')}
            style={{ height: 34, padding: '0 14px', fontSize: 12.5 }}
          >
            All
          </button>
          <button
            type="button"
            className={`btn ${tab === 'failed' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={tab === 'failed'}
            onClick={() => switchTab('failed')}
            style={{ height: 34, padding: '0 14px', fontSize: 12.5 }}
          >
            Failed
          </button>
        </div>
        {tab === 'all' ? (
          <select
            className="input"
            value={status}
            onChange={(event) => setStatus(event.target.value as BackendNotificationStatus | '')}
            aria-label="Filter by status"
            style={{ height: 34, width: 170, fontSize: 12.5 }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>{notificationStatusLabel(value)}</option>
            ))}
          </select>
        ) : (
          <span className="tag tag-neutral" title="The failed tab only lists attempts that exhausted their retries">
            Status: Failed
          </span>
        )}
        <select
          className="input"
          value={template}
          onChange={(event) => setTemplate(event.target.value)}
          aria-label="Filter by template"
          style={{ height: 34, width: 190, fontSize: 12.5 }}
        >
          <option value="">All templates</option>
          {TEMPLATES.map((value) => (
            <option key={value} value={value}>{notificationTemplateLabel(value)}</option>
          ))}
        </select>
        <input
          className="input"
          placeholder="User ID"
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
          aria-label="Filter by user ID"
          style={{ height: 34, width: 190, fontSize: 12.5 }}
        />
        <div className="text-muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {total} delivery {total === 1 ? 'attempt' : 'attempts'}
        </div>
      </div>

      {error ? <div className="field-error" role="alert">{error}</div> : null}

      <div className="panel">
        <div className="table-scroll">
          <div className="grid-head" style={{ ...GRID, minWidth: 1080 }}>
            {sortableHeader('TIME', 'createdAt')}
            {sortableHeader('USER / PHONE', 'user')}
            {sortableHeader('TEMPLATE', 'template')}
            {sortableHeader('MESSAGE', 'message')}
            {sortableHeader('STATUS', 'status')}
            {sortableHeader('ATTEMPTS', 'attempts')}
            {sortableHeader('ERROR', 'error')}
          </div>
          {loading ? (
            <div className="text-muted" style={{ padding: '18px 16px', fontSize: 13 }}>
              Loading notifications…
            </div>
          ) : null}
          {sortedRows.map((row) => (
            <div key={row.id} className="grid-row" style={{ ...GRID, minWidth: 1080 }}>
              <div
                className="text-muted"
                style={{ fontVariantNumeric: 'tabular-nums' }}
                title={row.sentAt ? `Sent ${formatDate(row.sentAt)}` : undefined}
              >
                {formatDate(row.createdAt)}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>
                  {row.user?.name || row.user?.firmName || '—'}
                </div>
                <div className="text-muted" style={{ fontSize: 11 }}>
                  {row.user?.phone ?? '—'}
                </div>
              </div>
              <div style={{ minWidth: 0 }}>
                <span className="tag tag-accent-2" style={{ fontSize: 10, padding: '2px 8px' }}>
                  {notificationTemplateLabel(row.template)}
                </span>
              </div>
              <div
                style={{
                  minWidth: 0, fontSize: 11.5, display: '-webkit-box', WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}
                title={row.text}
              >
                {row.text || '—'}
              </div>
              <div>
                <span className={`tag ${statusCls(row.status)}`} style={{ fontSize: 10, padding: '2px 8px' }}>
                  {notificationStatusLabel(row.status)}
                </span>
                {row.simulated ? (
                  <div className="text-muted" style={{ fontSize: 10, marginTop: 3 }}>Simulated</div>
                ) : null}
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>
                {row.attempts}
              </div>
              <div style={{ minWidth: 0 }}>
                {row.lastError ? (
                  <span title={row.lastError} style={{ color: '#d64545', fontSize: 11.5 }}>{row.lastError}</span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </div>
            </div>
          ))}
          {!loading && !error && rows.length === 0 ? (
            <EmptyState message="No notifications match these filters." />
          ) : null}
        </div>
        {totalPages > 1 ? (
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--color-neutral-200)' }}>
            <Pagination
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              disabled={loading}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
