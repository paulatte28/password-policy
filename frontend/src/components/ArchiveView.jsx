import React, { useState, useEffect } from 'react';
import { Archive, Bell, Download, Eye, FileText, Inbox, RotateCcw, Search } from 'lucide-react';
import { api } from '../api';
import RowActionsMenu from './RowActionsMenu';

function extractFeedbackStatus(title) {
  if (!title) return null;
  const match = title.match(/\((Approved|Needs Revision|Flagged|Addressed|Comment)\)/);
  return match ? match[1] : null;
}

export default function ArchiveView({
  user,
  archivedNotifications = [],
  onViewReport,
  onOpenNotification,
  onRestoreNotification,
  onRefreshNotifications,
}) {
  const [section, setSection] = useState('REPORTS');
  const [archivedReports, setArchivedReports] = useState([]);
  const [search, setSearch] = useState('');
  const [loadingReports, setLoadingReports] = useState(true);

  const canRestoreReport = user?.role === 'Security Analyst' || user?.role === 'Administrator';

  useEffect(() => {
    loadArchivedReports();
    onRefreshNotifications?.();
  }, []);

  async function loadArchivedReports() {
    try {
      setLoadingReports(true);
      const data = await api.getReports(true);
      setArchivedReports(data);
    } catch (err) {
      console.error('Failed to load archived reports', err);
    } finally {
      setLoadingReports(false);
    }
  }

  async function handleRestoreReport(id) {
    try {
      await api.restoreReport(id);
      setArchivedReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      alert(err.message);
    }
  }

  const filteredReports = archivedReports.filter(
    (r) =>
      r.policy_name.toLowerCase().includes(search.toLowerCase()) ||
      r.standard_name.toLowerCase().includes(search.toLowerCase()) ||
      (r.archived_by || '').toLowerCase().includes(search.toLowerCase())
  );

  const filteredNotifs = archivedNotifications.filter(
    (n) =>
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.message.toLowerCase().includes(search.toLowerCase()) ||
      n.sender_name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="workspace-page">
      <div className="page-header-row">
        <div>
          <span className="page-eyebrow">Saved &amp; Inbox</span>
          <h1>Archive</h1>
          <p className="page-subtitle">
            View and restore archived evaluation reports and notifications.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: '6px' }}>
            <button
              type="button"
              className={`btn-secondary-custom btn-sm-custom${section === 'REPORTS' ? ' active-tab' : ''}`}
              onClick={() => setSection('REPORTS')}
            >
              <FileText size={14} /> Reports ({archivedReports.length})
            </button>
            <button
              type="button"
              className={`btn-secondary-custom btn-sm-custom${section === 'NOTIFICATIONS' ? ' active-tab' : ''}`}
              onClick={() => setSection('NOTIFICATIONS')}
            >
              <Bell size={14} /> Notifications ({archivedNotifications.length})
            </button>
          </div>
          <div style={{ position: 'relative', minWidth: '230px' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              type="text"
              placeholder={section === 'REPORTS' ? 'Search archived reports...' : 'Search archived notifications...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sec-input"
              style={{ paddingLeft: '36px' }}
            />
          </div>
        </div>
      </div>

      {section === 'REPORTS' ? (
        <div className="sec-card data-table-wrap" style={{ padding: 0 }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg-table-head)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.05em' }}>
                <th style={{ padding: '14px 20px' }}>Policy Name</th>
                <th style={{ padding: '14px 20px' }}>Benchmark Standard</th>
                <th style={{ padding: '14px 20px' }}>Rating &amp; Grade</th>
                <th style={{ padding: '14px 20px' }}>Review Status</th>
                <th style={{ padding: '14px 20px' }}>Archived By</th>
                <th style={{ padding: '14px 20px' }}>Archived Date</th>
                <th style={{ padding: '14px 20px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredReports.map((r) => {
                const reviewStatus = r.review_status || 'Pending Review';
                const statusSlug = reviewStatus.toLowerCase().replace(/\s+/g, '-');
                return (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '14px 20px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {r.policy_name}
                      {r.parent_report_id && (
                        <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                          Revised from Report #{r.parent_report_id}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '14px 20px', color: 'var(--text-secondary)' }}>{r.standard_name}</td>
                    <td style={{ padding: '14px 20px' }}>
                      <span style={{ fontWeight: 700, color: r.overall_compliance_score >= 80 ? 'var(--color-pass)' : r.overall_compliance_score >= 60 ? 'var(--color-warning)' : 'var(--color-fail)' }}>
                        {r.overall_compliance_score}%
                      </span>
                      <span style={{ marginLeft: '6px', fontSize: '0.75rem', background: 'var(--bg-inset)', padding: '2px 6px', borderRadius: '4px' }}>
                        {r.grade_letter}
                      </span>
                    </td>
                    <td style={{ padding: '14px 20px' }}>
                      <span className={`feedback-status-pill status-${statusSlug}`}>
                        {reviewStatus}
                      </span>
                    </td>
                    <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                      {r.archived_by || r.evaluated_by_user}
                    </td>
                    <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                      {r.archived_at ? new Date(r.archived_at).toLocaleString() : new Date(r.evaluated_at).toLocaleString()}
                    </td>
                    <td style={{ padding: '14px 20px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <RowActionsMenu
                        items={[
                          {
                            label: 'View Report',
                            icon: <Eye size={14} />,
                            onClick: () => onViewReport(r.id),
                          },
                          {
                            label: 'Export CSV',
                            icon: <Download size={14} />,
                            onClick: () => api.downloadReportCsv(r.id).catch((err) => alert(err.message)),
                          },
                          ...(canRestoreReport
                            ? [{
                                label: 'Restore',
                                icon: <RotateCcw size={14} />,
                                tone: 'primary',
                                onClick: () => handleRestoreReport(r.id),
                              }]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredReports.length === 0 && !loadingReports && (
            <div style={{ textAlign: 'center', padding: '44px 24px', color: 'var(--text-muted)' }}>
              <Archive size={32} style={{ marginBottom: '10px', opacity: 0.7 }} />
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                No archived reports
              </div>
              <div style={{ fontSize: '0.86rem' }}>
                Reports you archive from the Reports page or Report View will appear here.
              </div>
            </div>
          )}
        </div>
      ) : filteredNotifs.length === 0 ? (
        <div className="sec-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <Inbox size={36} style={{ color: 'var(--text-muted)', marginBottom: '12px' }} />
          <h2 style={{ fontSize: '1.15rem', marginBottom: '6px' }}>No archived notifications</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Notifications you archive from your Inbox will appear here and can be restored anytime.
          </p>
        </div>
      ) : (
        <div className="notif-page-list">
          {filteredNotifs.map((n) => {
            const fbStatus = extractFeedbackStatus(n.title);
            return (
              <div key={n.id} className="sec-card notif-page-card">
                <div className="notif-page-main">
                  <div className="notif-page-icon" aria-hidden="true">
                    <Bell size={18} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="notif-page-head">
                      <strong>{n.title}</strong>
                      {fbStatus && (
                        <span className={`feedback-status-pill status-${fbStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                          {fbStatus}
                        </span>
                      )}
                    </div>
                    <p className="notif-page-msg">{n.message}</p>
                    <div className="notif-page-meta">
                      From <strong>{n.sender_name}</strong> ({n.sender_role}) ·{' '}
                      {new Date(n.created_at).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="notif-page-actions">
                  {n.report_id && (
                    <button
                      type="button"
                      className="btn-secondary-custom btn-xs-custom"
                      onClick={() => onOpenNotification?.(n)}
                    >
                      <Eye size={13} /> Open report
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-cyan-custom btn-xs-custom"
                    onClick={() => onRestoreNotification?.(n.id)}
                  >
                    <RotateCcw size={13} /> Restore
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
