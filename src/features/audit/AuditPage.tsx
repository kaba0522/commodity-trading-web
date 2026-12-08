import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { EmptyState, Pagination, usePagination } from '../../components/common/controls';
import { SortableHeaderButton, useSortableRows } from '../../components/common/sorting';
import { auditLogsApi } from '../../services/backend';
import { ApiError } from '../../services/api';
import { useAdmin } from '../../store/AdminContext';
import type { BackendAuditEntry, BackendAuditFilterOptions, BackendAuditFilters } from '../../services/backend';

interface AuditOutletContext {
  registerPrimaryAction: (action: (() => void) | null) => void;
}

const LIVE_GRID: React.CSSProperties = {
  gridTemplateColumns: '155px minmax(140px,1fr) minmax(170px,1.2fr) minmax(150px,1fr) minmax(190px,1.3fr) 100px',
};

const DEMO_GRID: React.CSSProperties = {
  gridTemplateColumns: '150px minmax(0,.9fr) minmax(0,1.1fr) minmax(0,1.4fr) minmax(0,1.5fr)',
};

type LiveAuditSortKey = 'createdAt' | 'admin' | 'action' | 'entity' | 'summary';
type DemoAuditSortKey = 'when' | 'admin' | 'action' | 'entity' | 'summary';

function actionCls(action: string): string {
  if (action.endsWith('_CREATED')) return 'tag-accent';
  if (action.endsWith('_UPDATED')) return 'tag-accent-2';
  return 'tag-neutral';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
}

const AUDIT_METADATA_FIELDS = new Set([
  'id', 'unit', 'createdAt', 'updatedAt', 'updatedById', 'priceValidUntil',
]);

const AUDIT_SUMMARY_PRIORITY = [
  'price', 'priceLow', 'weightKg', 'bags', 'status', 'message', 'phone',
  'time', 'priceExpiryTime', 'name', 'firmName', 'destinationName',
  'paymentTerms', 'roles', 'commissionRate', 'commissionType',
];

function snapshotRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatAuditValue(value: unknown, field: string): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'number' && ['price', 'priceLow', 'priceHigh'].includes(field)) {
    return `₹${value.toLocaleString('en-IN')}`;
  }
  if (typeof value === 'number' && ['bags', 'quantityBags'].includes(field)) return `${value} bags`;
  if (typeof value === 'number' && field === 'weightKg') return `${value} kg`;
  if (typeof value === 'number' && field === 'paymentTerms') return `${value} days`;
  if (field === 'status') {
    const statusLabels: Record<string, string> = {
      active: 'Active',
      suspended: 'Suspended',
      price_expired: 'Price expired',
      pending: 'Pending',
      traded: 'Traded',
      withdrawn: 'Unlisted',
    };
    if (typeof value === 'string') return statusLabels[value] ?? value;
  }
  if (field === 'commissionType' && value === 'per_bag') return 'per bag';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function auditFieldChanges(entry: BackendAuditEntry) {
  const before = snapshotRecord(entry.before);
  const after = snapshotRecord(entry.after);
  const fields = entry.changedFields.length
    ? entry.changedFields
    : [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
      .filter((field) => JSON.stringify(before?.[field]) !== JSON.stringify(after?.[field]));

  if (!before && !after && (entry.before !== undefined || entry.after !== undefined)) {
    return [{
      field: 'Value',
      before: entry.before === undefined ? 'Not recorded' : formatAuditValue(entry.before, ''),
      after: entry.after === undefined ? 'Not recorded' : formatAuditValue(entry.after, ''),
    }];
  }

  return fields.map((field) => ({
    field: field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '),
    before: before && field in before ? formatAuditValue(before[field], field) : 'Not present',
    after: after && field in after ? formatAuditValue(after[field], field) : 'Not present',
  }));
}

function auditSummary(entry: BackendAuditEntry): { before: string; after: string } {
  const before = snapshotRecord(entry.before);
  const after = snapshotRecord(entry.after);
  if (!before && !after) {
    return { before: formatAuditValue(entry.before, ''), after: formatAuditValue(entry.after, '') };
  }
  const beforeValues = before ?? {};
  const afterValues = after ?? {};

  const fields = (entry.changedFields.length
    ? entry.changedFields
    : [...new Set([...Object.keys(beforeValues), ...Object.keys(afterValues)])])
    .filter((field) => !AUDIT_METADATA_FIELDS.has(field) && !field.endsWith('Id'))
    .filter((field) => JSON.stringify(beforeValues[field]) !== JSON.stringify(afterValues[field]));

  if (entry.entity.toLowerCase() === 'freightroute') {
    const changedRoute = fields.includes('originName') || fields.includes('destinationName');
    if (changedRoute) {
      const route = (values: Record<string, unknown>) => {
        const origin = formatAuditValue(values.originName, 'originName');
        const destination = formatAuditValue(values.destinationName, 'destinationName');
        return [origin, destination].filter((part) => part !== '—').join(' → ') || '—';
      };
      return { before: route(beforeValues), after: route(afterValues) };
    }
  }

  const field = AUDIT_SUMMARY_PRIORITY.find((candidate) => fields.includes(candidate)) ?? fields[0];
  if (!field) return { before: '—', after: '—' };
  return {
    before: formatAuditValue(beforeValues[field], field),
    after: formatAuditValue(afterValues[field], field),
  };
}

function AuditChangeSummary({ entry }: { entry: BackendAuditEntry }) {
  const summary = auditSummary(entry);
  return (
    <div style={{ fontVariantNumeric: 'tabular-nums' }}>
      <span className="text-muted" style={{ textDecoration: 'line-through' }}>{summary.before}</span>
      <span style={{ margin: '0 6px', color: 'var(--color-neutral-400)' }}>→</span>
      <span style={{ fontWeight: 600 }}>{summary.after}</span>
    </div>
  );
}

export function AuditPage() {
  const { liveMode } = useAdmin();
  const { registerPrimaryAction } = useOutletContext<AuditOutletContext>();
  return liveMode
    ? <LiveAuditPage registerPrimaryAction={registerPrimaryAction} />
    : <DemoAuditPage registerPrimaryAction={registerPrimaryAction} />;
}

async function fetchAllAuditEntries(filters: Omit<BackendAuditFilters, 'page' | 'limit'>) {
  const limit = 100;
  const firstPage = await auditLogsApi.list({ ...filters, page: 1, limit });
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, (firstPage.meta?.totalPages ?? 1) - 1) }, (_, index) =>
      auditLogsApi.list({ ...filters, page: index + 2, limit }).then((result) => result.data),
    ),
  );
  return [...firstPage.data, ...remainingPages.flat()];
}

function LiveAuditPage({ registerPrimaryAction }: AuditOutletContext) {
  const { exportCsv, flash } = useAdmin();
  const [filterOptions, setFilterOptions] = useState<BackendAuditFilterOptions | null>(null);
  const [filtersError, setFiltersError] = useState<string | null>(null);
  const [entries, setEntries] = useState<BackendAuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [actorUserId, setActorUserId] = useState('');
  const [action, setAction] = useState('');
  const [category, setCategory] = useState('');
  const [entity, setEntity] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const exportInProgress = useRef(false);
  const detailRequestId = useRef(0);
  const [detailEntry, setDetailEntry] = useState<BackendAuditEntry | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailChanges = detailEntry ? auditFieldChanges(detailEntry) : [];
  const detailEntityIdLabel = detailEntry?.entity.toLowerCase().includes('listing')
    ? 'Listing ID'
    : `${detailEntry?.entity ?? 'Entity'} ID`;

  const closeDetails = useCallback(() => {
    detailRequestId.current += 1;
    setDetailEntry(null);
    setDetailLoading(false);
    setDetailError(null);
  }, []);

  useEffect(() => {
    if (!detailEntry) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDetails();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeDetails, detailEntry]);

  const viewDetails = async (entry: BackendAuditEntry) => {
    const requestId = detailRequestId.current + 1;
    detailRequestId.current = requestId;
    setDetailEntry(entry);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const fullEntry = await auditLogsApi.getById(entry.id);
      if (detailRequestId.current === requestId) setDetailEntry(fullEntry);
    } catch (error: unknown) {
      if (detailRequestId.current === requestId) {
        setDetailError(error instanceof ApiError ? error.message : 'Could not load audit details.');
      }
    } finally {
      if (detailRequestId.current === requestId) setDetailLoading(false);
    }
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    let active = true;
    void auditLogsApi.filters()
      .then((data) => {
        if (active) setFilterOptions(data);
      })
      .catch((error: unknown) => {
        if (active) setFiltersError(error instanceof ApiError ? error.message : 'Could not load audit filters.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setListError(null);
    void auditLogsApi.list({
      actorUserId: actorUserId || undefined,
      action: action || undefined,
      category: category || undefined,
      entity: entity || undefined,
      q: debouncedSearch || undefined,
      page,
      limit: 20,
    }).then(async ({ data, meta }) => {
      if (!active) return;
      const entriesWithSnapshots = await Promise.all(data.map(async (entry) => {
        if (!entry.changedFields.length || (entry.before !== undefined && entry.after !== undefined)) return entry;
        return auditLogsApi.getById(entry.id);
      }));
      if (!active) return;
      setEntries(entriesWithSnapshots);
      setTotal(meta?.total ?? 0);
      setTotalPages(meta?.totalPages ?? 0);
    }).catch((error: unknown) => {
      if (!active) return;
      setEntries([]);
      setTotal(0);
      setTotalPages(0);
      setListError(error instanceof ApiError ? error.message : 'Could not load audit entries.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [actorUserId, action, category, entity, debouncedSearch, page]);

  const {
    sortedRows: sortedEntries,
    sortKey,
    sortDirection,
    toggleSort,
  } = useSortableRows<BackendAuditEntry, LiveAuditSortKey>(
    entries,
    'createdAt',
    (entry, key) => {
      switch (key) {
        case 'createdAt': return entry.createdAt;
        case 'admin': return entry.actor?.name || 'Unknown admin';
        case 'action': return entry.action;
        case 'entity': return entry.entity;
        case 'summary': {
          const summary = auditSummary(entry);
          return `${summary.before} ${summary.after}`;
        }
      }
    },
  );

  const sortableHeader = (label: string, key: LiveAuditSortKey) => {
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

  const resetPage = <T,>(setter: (value: T) => void, value: T) => {
    setter(value);
    setPage(1);
  };

  const exportAuditLog = useCallback(async () => {
    if (exportInProgress.current) return;
    exportInProgress.current = true;
    flash('Preparing audit log export…');
    try {
      const allEntries = await fetchAllAuditEntries({
        actorUserId: actorUserId || undefined,
        action: action || undefined,
        category: category || undefined,
        entity: entity || undefined,
        q: debouncedSearch || undefined,
      });
      const entriesWithSnapshots: BackendAuditEntry[] = [];
      for (let index = 0; index < allEntries.length; index += 10) {
        const batch = await Promise.all(allEntries.slice(index, index + 10).map(async (entry) => {
          if (!entry.changedFields.length || (entry.before !== undefined && entry.after !== undefined)) return entry;
          return auditLogsApi.getById(entry.id);
        }));
        entriesWithSnapshots.push(...batch);
      }
      exportCsv('generic', 'audit-log.csv', [
        ['Created at', 'Admin', 'Admin phone', 'Action', 'Entity', 'Entity ID', 'Changed fields', 'Before', 'After'],
        ...entriesWithSnapshots.map((entry) => {
          const summary = auditSummary(entry);
          return [
            entry.createdAt,
            entry.actor?.name || 'Unknown admin',
            entry.actor?.phone ?? '',
            entry.action,
            entry.entity,
            entry.entityId,
            entry.changedFields.join(', '),
            summary.before,
            summary.after,
          ];
        }),
      ]);
    } catch (error) {
      flash(error instanceof ApiError ? error.message : 'Could not export audit log.');
    } finally {
      exportInProgress.current = false;
    }
  }, [actorUserId, action, category, entity, debouncedSearch, exportCsv, flash]);

  useEffect(() => {
    registerPrimaryAction(() => { void exportAuditLog(); });
    return () => registerPrimaryAction(null);
  }, [exportAuditLog, registerPrimaryAction]);

  return (
    <>
      <div className="panel filter-bar">
        <select
          className="input"
          value={actorUserId}
          onChange={(event) => resetPage(setActorUserId, event.target.value)}
          style={{ height: 34, width: 190, fontSize: 12.5 }}
          aria-label="Filter by admin"
        >
          <option value="">All admins</option>
          {(filterOptions?.actors ?? []).map((actor) => (
            <option key={actor.id} value={actor.id}>{actor.name || actor.phone}</option>
          ))}
        </select>
        <select
          className="input"
          value={action}
          onChange={(event) => resetPage(setAction, event.target.value)}
          style={{ height: 34, width: 210, fontSize: 12.5 }}
          aria-label="Filter by action"
        >
          <option value="">All actions</option>
          {(filterOptions?.actions ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select
          className="input"
          value={entity}
          onChange={(event) => resetPage(setEntity, event.target.value)}
          style={{ height: 34, width: 160, fontSize: 12.5 }}
          aria-label="Filter by entity"
        >
          <option value="">All entities</option>
          {(filterOptions?.entities ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select
          className="input"
          value={category}
          onChange={(event) => resetPage(setCategory, event.target.value)}
          style={{ height: 34, width: 160, fontSize: 12.5 }}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          <option value="commission">Commission</option>
          {(filterOptions?.categories ?? [])
            .filter((value) => value.toLowerCase() !== 'commission')
            .map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <input
          className="input"
          placeholder="Entity or firm"
          value={search}
          onChange={(event) => resetPage(setSearch, event.target.value)}
          style={{ height: 34, width: 200, fontSize: 12.5 }}
          aria-label="Search entity or firm"
        />
        <div className="text-muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {total} entr{total === 1 ? 'y' : 'ies'}
        </div>
      </div>

      {filtersError ? <div className="field-error" role="alert">{filtersError}</div> : null}
      {listError ? <div className="field-error" role="alert">{listError}</div> : null}

      <div className="panel">
        <div className="table-scroll">
          <div className="grid-head" style={{ ...LIVE_GRID, minWidth: 1150 }}>
            {sortableHeader('TIME', 'createdAt')}
            {sortableHeader('ADMIN', 'admin')}
            {sortableHeader('ACTION', 'action')}
            {sortableHeader('ENTITY', 'entity')}
            {sortableHeader('BEFORE → AFTER', 'summary')}
            <div>ACTIONS</div>
          </div>
          {loading ? <div className="text-muted" style={{ padding: '18px 16px', fontSize: 13 }}>Loading audit entries…</div> : null}
          {sortedEntries.map((entry) => (
            <div key={entry.id} className="grid-row" style={{ ...LIVE_GRID, minWidth: 1150 }}>
              <div className="text-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatDate(entry.createdAt)}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.actor?.name || 'Unknown admin'}</div>
                <div className="text-muted" style={{ fontSize: 11 }}>{entry.actor?.phone ?? entry.actorUserId}</div>
              </div>
              <div><span className={`tag ${actionCls(entry.action)}`} style={{ fontSize: 10, padding: '2px 8px' }}>{entry.action}</span></div>
              <div style={{ minWidth: 0 }}>
                <div>{entry.entity}</div>
                {/* <div className="text-muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }} title={entry.entityId}>{entry.entityId}</div> */}
              </div>
              <div style={{ fontSize: 12 }}><AuditChangeSummary entry={entry} /></div>
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                  onClick={() => { void viewDetails(entry); }}
                >
                  View
                </button>
              </div>
            </div>
          ))}
          {!loading && !listError && entries.length === 0 ? <EmptyState message="No audit entries match these filters." /> : null}
        </div>
        {totalPages > 1 ? (
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--color-neutral-200)' }}>
            <Pagination
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={20}
              onPageChange={setPage}
              disabled={loading}
            />
          </div>
        ) : null}
      </div>

      {detailEntry ? (
        <div className="dialog-backdrop" onClick={closeDetails} role="presentation">
          <div
            className="dialog-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Audit log details"
            onClick={(event) => event.stopPropagation()}
            style={{ width: 760, maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-neutral-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>Audit log details</div>
                <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {detailEntry.action} · {detailEntry.entity}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={closeDetails}
                aria-label="Close audit log details"
                title="Close"
                style={{ width: 30, height: 30, flex: 'none', padding: 0, fontSize: 20, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
              {detailLoading ? <div className="text-muted">Loading full audit details…</div> : null}
              {detailError ? <div className="field-error" role="alert">{detailError}</div> : null}
              <div className="form-2col">
                <div><strong>Time</strong><div>{formatDate(detailEntry.createdAt)}</div></div>
                <div><strong>Admin</strong><div>{detailEntry.actor?.name || 'Unknown admin'}</div></div>
                <div><strong>Admin phone</strong><div>{detailEntry.actor?.phone || '—'}</div></div>
                <div><strong>Admin ID</strong><div style={{ overflowWrap: 'anywhere' }}>{detailEntry.actorUserId}</div></div>
                <div><strong>Action</strong><div>{detailEntry.action}</div></div>
                <div><strong>Entity</strong><div>{detailEntry.entity}</div></div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>{detailEntityIdLabel}</strong>
                  <div style={{ overflowWrap: 'anywhere' }}>{detailEntry.entityId}</div>
                </div>
              </div>
              <div>
                <strong>Changed details</strong>
                {detailChanges.length ? (
                  <div style={{ marginTop: 6, overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr>
                          {['Field', 'Previous value', 'Updated value'].map((heading) => (
                            <th
                              key={heading}
                              scope="col"
                              style={{
                                padding: '8px 10px',
                                textAlign: 'left',
                                borderBottom: '1px solid var(--color-neutral-300)',
                                background: 'var(--color-neutral-100)',
                              }}
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {detailChanges.map((change) => (
                          <tr key={change.field}>
                            <th scope="row" style={{ padding: '8px 10px', textAlign: 'left', verticalAlign: 'top', borderBottom: '1px solid var(--color-neutral-200)' }}>
                              {change.field}
                            </th>
                            <td style={{ padding: '8px 10px', verticalAlign: 'top', overflowWrap: 'anywhere', borderBottom: '1px solid var(--color-neutral-200)' }}>
                              {change.before}
                            </td>
                            <td style={{ padding: '8px 10px', verticalAlign: 'top', overflowWrap: 'anywhere', borderBottom: '1px solid var(--color-neutral-200)' }}>
                              {change.after}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-muted" style={{ marginTop: 4 }}>No field-level changes were recorded.</div>
                )}
              </div>
              <details>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Full before/after snapshots</summary>
                <div className="audit-snapshots" style={{ marginTop: 8 }}>
                  {(['before', 'after'] as const).map((snapshot) => {
                    const value = detailEntry[snapshot];
                    return (
                      <div key={snapshot} style={{ minWidth: 0 }}>
                        <strong>{snapshot === 'before' ? 'Before' : 'After'}</strong>
                        <pre style={{
                          margin: '6px 0 0',
                          padding: 10,
                          maxHeight: 260,
                          overflow: 'auto',
                          whiteSpace: 'pre-wrap',
                          overflowWrap: 'anywhere',
                          border: '1px solid var(--color-neutral-200)',
                          borderRadius: 6,
                          background: 'var(--color-neutral-100)',
                          fontSize: 11,
                        }}>
                          {value === undefined ? 'No snapshot recorded' : JSON.stringify(value, null, 2) ?? String(value)}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--color-neutral-200)', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={closeDetails} style={{ height: 36, padding: '0 16px' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function DemoAuditPage({ registerPrimaryAction }: AuditOutletContext) {
  const { audit, auditAdmin, setAuditAdmin, auditAction, setAuditAction, auditQuery, setAuditQuery, exportCsv } = useAdmin();

  const filtered = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return audit.filter(
      (entry) =>
        (auditAdmin === 'All admins' || entry.admin === auditAdmin) &&
        (auditAction === 'All actions' || entry.action === auditAction) &&
        (!q || entry.entity.toLowerCase().includes(q) || entry.admin.toLowerCase().includes(q)),
    );
  }, [audit, auditAdmin, auditAction, auditQuery]);

  const admins = useMemo(() => ['All admins', ...Array.from(new Set(audit.map((entry) => entry.admin)))], [audit]);
  const actions = useMemo(() => ['All actions', ...Array.from(new Set(audit.map((entry) => entry.action)))], [audit]);
  const {
    sortedRows: sortedEntries,
    sortKey,
    sortDirection,
    toggleSort,
  } = useSortableRows<(typeof filtered)[number], DemoAuditSortKey>(
    filtered,
    'when',
    (entry, key) => {
      switch (key) {
        case 'when': return entry.when;
        case 'admin': return entry.admin;
        case 'action': return entry.action;
        case 'entity': return entry.entity;
        case 'summary': return `${entry.before} ${entry.after}`;
      }
    },
  );
  const { page, setPage, totalPages, pageItems } = usePagination(
    sortedEntries, 10,
    `${auditAdmin}|${auditAction}|${auditQuery}|${sortKey}|${sortDirection}`,
  );

  const sortableHeader = (label: string, key: DemoAuditSortKey) => {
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

  const exportAuditLog = useCallback(() => {
    exportCsv('generic', 'audit-log.csv', [
      ['When', 'Admin', 'Action', 'Entity', 'Before', 'After'],
      ...filtered.map((entry) => [
        entry.when,
        entry.admin,
        entry.action,
        entry.entity,
        entry.before,
        entry.after,
      ]),
    ]);
  }, [exportCsv, filtered]);

  useEffect(() => {
    registerPrimaryAction(exportAuditLog);
    return () => registerPrimaryAction(null);
  }, [exportAuditLog, registerPrimaryAction]);

  return (
    <>
      <div className="panel filter-bar">
        <select className="input" value={auditAdmin} onChange={(event) => setAuditAdmin(event.target.value)} style={{ height: 34, width: 180, fontSize: 12.5 }}>
          {admins.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select className="input" value={auditAction} onChange={(event) => setAuditAction(event.target.value)} style={{ height: 34, width: 200, fontSize: 12.5 }}>
          {actions.map((value) => <option key={value}>{value}</option>)}
        </select>
        <input
          className="input"
          placeholder="Entity or admin"
          value={auditQuery}
          onChange={(event) => setAuditQuery(event.target.value)}
          style={{ height: 34, width: 200, fontSize: 12.5 }}
        />
        <div className="text-muted" style={{ marginLeft: 'auto', fontSize: 12 }}>Session entries · {filtered.length} entries</div>
      </div>
      <div className="panel">
        <div className="table-scroll">
          <div className="grid-head" style={{ ...DEMO_GRID, minWidth: 860 }}>
            {sortableHeader('TIME', 'when')}
            {sortableHeader('ADMIN', 'admin')}
            {sortableHeader('ACTION', 'action')}
            {sortableHeader('ENTITY', 'entity')}
            {sortableHeader('BEFORE → AFTER', 'summary')}
          </div>
          {pageItems.map((entry, index) => (
            <div key={`${entry.when}-${entry.entity}-${index}`} className="grid-row" style={{ ...DEMO_GRID, minWidth: 860 }}>
              <div className="text-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{entry.when}</div>
              <div style={{ fontWeight: 600 }}>{entry.admin}</div>
              <div><span className={`tag ${actionCls(entry.action)}`} style={{ fontSize: 10, padding: '2px 8px' }}>{entry.action}</span></div>
              <div>{entry.entity}</div>
              <div style={{ fontVariantNumeric: 'tabular-nums' }}>
                <span className="text-muted" style={{ textDecoration: 'line-through' }}>{entry.before}</span>
                <span style={{ margin: '0 6px', color: 'var(--color-neutral-400)' }}>→</span>
                <span style={{ fontWeight: 600 }}>{entry.after}</span>
              </div>
            </div>
          ))}
          {filtered.length === 0 ? <EmptyState message="No session audit entries match these filters." /> : null}
        </div>
        {totalPages > 1 ? (
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--color-neutral-200)' }}>
            <Pagination page={page} totalPages={totalPages} total={filtered.length} pageSize={10} onPageChange={setPage} />
          </div>
        ) : null}
      </div>
    </>
  );
}
