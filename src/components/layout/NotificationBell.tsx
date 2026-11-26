import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ApiError } from '../../services/api';
import { notificationsApi, type BackendNotification } from '../../services/backend';
import { useAdmin } from '../../store/AdminContext';
import { notificationStatusLabel, notificationTemplateLabel } from '../../utils/format';

const LIMIT = 10;

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

function statusColor(status: BackendNotification['status']): string {
  if (status === 'sent') return 'var(--color-accent-700)';
  if (status === 'failed') return '#d64545';
  return '#b7791f';
}

/**
 * Header bell: the 10 most recent delivery attempts, with a badge for any
 * notification that is still queued or failed. Live backend only.
 */
export function NotificationBell() {
  const { liveMode } = useAdmin();
  const location = useLocation();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<BackendNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!liveMode) return;
    setLoading(true);
    setError(null);
    try {
      const { data } = await notificationsApi.list({ page: 1, limit: LIMIT });
      setRows(data);
    } catch (e) {
      setRows([]);
      setError(e instanceof ApiError ? e.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [liveMode]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const attention = rows.filter((row) => row.status !== 'sent').length;

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    void load();
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', flex: 'none' }}>
      <button
        className="btn btn-secondary"
        type="button"
        onClick={toggle}
        aria-label="Latest notifications"
        aria-expanded={open}
        title="Latest notifications"
        style={{ position: 'relative', height: 36, width: 38, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {attention > 0 ? (
          <span
            style={{
              position: 'absolute', top: -5, right: -5, minWidth: 17, height: 17, padding: '0 4px',
              borderRadius: 999, background: '#d64545', color: '#fff', fontSize: 10, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
            }}
          >
            {attention > 9 ? '9+' : attention}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Latest notifications"
          style={{
            position: 'absolute', top: 'calc(100% + 10px)', right: 0, width: 390, maxWidth: 'calc(100vw - 32px)',
            background: 'var(--color-bg)', border: '1px solid var(--color-neutral-300)', borderRadius: 10,
            boxShadow: '0 18px 45px rgba(15, 23, 42, .16)', zIndex: 1200, overflow: 'hidden',
          }}
        >
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--color-neutral-200)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <strong style={{ fontSize: 13.5 }}>Latest notifications</strong>
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              style={{ fontSize: 12, color: 'var(--color-accent-700)', fontWeight: 600, textDecoration: 'none' }}
            >
              View all →
            </Link>
          </div>
          <div style={{ maxHeight: 370, overflowY: 'auto' }}>
            {!liveMode ? (
              <div className="text-muted" style={{ padding: 18, fontSize: 12.5 }}>
                Notifications require the live backend.
              </div>
            ) : null}
            {liveMode && loading ? (
              <div className="text-muted" style={{ padding: 18, fontSize: 12.5 }}>Loading…</div>
            ) : null}
            {liveMode && !loading && error ? (
              <div className="field-error" style={{ margin: 12, fontSize: 12 }}>{error}</div>
            ) : null}
            {liveMode && !loading && !error && rows.length === 0 ? (
              <div className="text-muted" style={{ padding: 18, fontSize: 12.5 }}>No notifications yet.</div>
            ) : null}
            {liveMode && !loading && !error
              ? rows.map((row) => (
                <div
                  key={row.id}
                  style={{
                    padding: '11px 14px', borderBottom: '1px solid var(--color-neutral-200)',
                    display: 'flex', gap: 10, alignItems: 'flex-start',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8, height: 8, borderRadius: 999, flex: 'none', marginTop: 5,
                      background: statusColor(row.status),
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {notificationTemplateLabel(row.template)}
                      </span>
                      <span className="text-muted" style={{ fontSize: 10.5, flex: 'none' }}>{formatTime(row.createdAt)}</span>
                    </div>
                    <div className="text-muted" style={{ fontSize: 11, marginTop: 2 }}>
                      {notificationStatusLabel(row.status)} · {row.simulated ? 'Simulated' : 'Live delivery'}
                    </div>
                    <div
                      className="text-muted"
                      style={{
                        fontSize: 11.5, marginTop: 4, display: '-webkit-box', WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        ...(row.lastError ? { color: '#d64545' } : {}),
                      }}
                    >
                      {row.lastError || row.text || '—'}
                    </div>
                  </div>
                </div>
              ))
              : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
