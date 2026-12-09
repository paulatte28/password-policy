import React, { useState } from 'react';
import { Bell, CheckCheck, ExternalLink, Inbox } from 'lucide-react';

export default function NotificationsView({
  notifications = [],
  unreadCount = 0,
  onOpenNotification,
  onMarkRead,
  onMarkAllRead,
}) {
  const [filter, setFilter] = useState('ALL');

  const visible = filter === 'UNREAD'
    ? notifications.filter((n) => !n.is_read)
    : notifications;

  return (
    <div className="workspace-page">
      <div className="page-header-row">
        <div>
          <span className="page-eyebrow">Inbox</span>
          <h1>Notifications</h1>
          <p className="page-subtitle">
            Updates from Auditors, Security Analysts, and Administrators.
          </p>
        </div>
        <div className="report-toolbar-actions">
          <button
            type="button"
            className={`btn-secondary-custom btn-sm-custom${filter === 'ALL' ? ' active-tab' : ''}`}
            onClick={() => setFilter('ALL')}
          >
            All ({notifications.length})
          </button>
          <button
            type="button"
            className={`btn-secondary-custom btn-sm-custom${filter === 'UNREAD' ? ' active-tab' : ''}`}
            onClick={() => setFilter('UNREAD')}
          >
            Unread ({unreadCount})
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              className="btn-cyan-custom btn-sm-custom"
              onClick={onMarkAllRead}
            >
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="sec-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <Inbox size={36} style={{ color: 'var(--text-muted)', marginBottom: '12px' }} />
          <h2 style={{ fontSize: '1.15rem', marginBottom: '6px' }}>
            {filter === 'UNREAD' ? 'No unread notifications' : 'No notifications yet'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Notifications appear here when an Auditor leaves feedback, an Analyst requests activation, or an Admin activates a policy.
          </p>
        </div>
      ) : (
        <div className="notif-page-list">
          {visible.map((n) => (
            <div
              key={n.id}
              className={`sec-card notif-page-card${n.is_read ? '' : ' is-unread'}`}
            >
              <div className="notif-page-main">
                <div className="notif-page-icon" aria-hidden="true">
                  <Bell size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="notif-page-head">
                    <strong>{n.title}</strong>
                    {!n.is_read && <span className="notif-unread-dot">Unread</span>}
                  </div>
                  <p className="notif-page-msg">{n.message}</p>
                  <div className="notif-page-meta">
                    From <strong>{n.sender_name}</strong> ({n.sender_role}) ·{' '}
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
              <div className="notif-page-actions">
                {!n.is_read && (
                  <button
                    type="button"
                    className="btn-secondary-custom btn-xs-custom"
                    onClick={() => onMarkRead?.(n.id)}
                  >
                    Mark read
                  </button>
                )}
                {n.report_id && (
                  <button
                    type="button"
                    className="btn-cyan-custom btn-xs-custom"
                    onClick={() => onOpenNotification?.(n)}
                  >
                    <ExternalLink size={13} /> Open report
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
