import React, { useState, useEffect } from 'react';
import { Search, Eye, Download, Edit3, MessageSquare, Archive, RotateCcw } from 'lucide-react';
import { api } from '../api';
import RowActionsMenu from './RowActionsMenu';

export default function EvaluationHistory({ user, onViewReport, onRevisePolicy }) {
  const [reports, setReports] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadReports(showArchived);
  }, [showArchived]);

  async function loadReports(archived = showArchived) {
    try {
      setLoading(true);
      const data = await api.getReports(archived);
      setReports(data);
    } catch (err) {
      console.error('Failed to load reports', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleArchive(id) {
    try {
      await api.archiveReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleRestore(id) {
    try {
      await api.restoreReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      alert(err.message);
    }
  }

  const isAnalyst = user?.role === 'Security Analyst';
  const isAuditor = user?.role === 'Auditor' || user?.role === 'Viewer';
  const canArchive = user?.role === 'Security Analyst' || user?.role === 'Administrator';

  const filtered = reports.filter((r) => {
    const matchesSearch =
      r.policy_name.toLowerCase().includes(search.toLowerCase()) ||
      r.standard_name.toLowerCase().includes(search.toLowerCase()) ||
      r.evaluated_by_user.toLowerCase().includes(search.toLowerCase());
    const status = r.review_status || 'Pending Review';
    const matchesStatus = statusFilter === 'ALL' || status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="workspace-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '28px' }}>
        <div>
          <span className="page-eyebrow">Saved work</span>
          <h1>Reports</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Review and export your saved policy evaluations.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: '6px' }}>
            <button
              type="button"
              className={`btn-secondary-custom btn-sm-custom${!showArchived ? ' active-tab' : ''}`}
              onClick={() => setShowArchived(false)}
            >
              Active
            </button>
            <button
              type="button"
              className={`btn-secondary-custom btn-sm-custom${showArchived ? ' active-tab' : ''}`}
              onClick={() => setShowArchived(true)}
            >
              <Archive size={14} /> Archived
            </button>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="sec-input"
            style={{ minWidth: '175px', width: 'auto' }}
            aria-label="Filter by review status"
          >
            <option value="ALL">All Statuses</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Needs Revision">Needs Revision</option>
            <option value="Flagged">Flagged</option>
            <option value="Addressed">Addressed</option>
            <option value="Approved">Approved</option>
          </select>
          <div style={{ position: 'relative', minWidth: '240px' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search policies or standards..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sec-input"
              style={{ paddingLeft: '36px' }}
            />
          </div>
        </div>
      </div>

      <div className="sec-card data-table-wrap" style={{ padding: 0 }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
          <thead>
            <tr style={{ background: 'var(--bg-table-head)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.05em' }}>
              <th style={{ padding: '14px 20px' }}>Policy Name</th>
              <th style={{ padding: '14px 20px' }}>Benchmark Standard</th>
              <th style={{ padding: '14px 20px' }}>Rating &amp; Grade</th>
              <th style={{ padding: '14px 20px' }}>Risk Level</th>
              <th style={{ padding: '14px 20px' }}>Review Status</th>
              <th style={{ padding: '14px 20px' }}>Evaluator</th>
              <th style={{ padding: '14px 20px' }}>Date</th>
              <th style={{ padding: '14px 20px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              let badgeClass = 'badge-pass';
              if (r.risk_level === 'Critical' || r.risk_level === 'High') badgeClass = 'badge-fail';
              else if (r.risk_level === 'Moderate') badgeClass = 'badge-warning';

              const reviewStatus = r.review_status || 'Pending Review';
              const statusSlug = reviewStatus.toLowerCase().replace(/\s+/g, '-');
              const needsRevision = reviewStatus === 'Needs Revision' || reviewStatus === 'Flagged';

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
                    <span className={badgeClass}>{r.risk_level}</span>
                  </td>
                  <td style={{ padding: '14px 20px' }}>
                    <span className={`feedback-status-pill status-${statusSlug}`}>
                      {reviewStatus}
                    </span>
                  </td>
                  <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>{r.evaluated_by_user}</td>
                  <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                    {new Date(r.evaluated_at).toLocaleString()}
                  </td>
                  <td style={{ padding: '14px 20px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <RowActionsMenu
                      items={[
                        ...(isAnalyst && !showArchived && needsRevision && onRevisePolicy
                          ? [{
                              label: 'Revise Policy',
                              icon: <Edit3 size={14} />,
                              tone: 'warning',
                              onClick: () => onRevisePolicy(r.id),
                            }]
                          : []),
                        {
                          label: isAuditor ? 'Review Report' : 'View Report',
                          icon: isAuditor ? <MessageSquare size={14} /> : <Eye size={14} />,
                          tone: 'primary',
                          onClick: () => onViewReport(r.id),
                        },
                        {
                          label: 'Export CSV',
                          icon: <Download size={14} />,
                          onClick: () => api.downloadReportCsv(r.id).catch((err) => alert(err.message)),
                        },
                        ...(canArchive && !showArchived
                          ? [{
                              label: 'Archive',
                              icon: <Archive size={14} />,
                              onClick: () => handleArchive(r.id),
                            }]
                          : []),
                        ...(canArchive && showArchived
                          ? [{
                              label: 'Restore',
                              icon: <RotateCcw size={14} />,
                              tone: 'primary',
                              onClick: () => handleRestore(r.id),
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
        {filtered.length === 0 && !loading && (
          <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
            {showArchived
              ? 'No archived evaluation reports.'
              : 'No evaluation reports matched your search criteria.'}
          </div>
        )}
      </div>
    </div>
  );
}
