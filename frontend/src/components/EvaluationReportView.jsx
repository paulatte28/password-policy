import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Download,
  Printer,
  Calendar,
  User,
  CheckCircle,
  AlertOctagon,
  AlertTriangle,
  MessageSquare,
  Send,
  BellRing,
  Edit3,
  ShieldAlert,
  CheckCheck,
  Archive,
  RotateCcw,
} from 'lucide-react';
import { api } from '../api';

export default function EvaluationReportView({
  report,
  user,
  onBack,
  onCompare,
  onNotifySuccess,
  onRevisePolicy,
  onViewReport,
}) {
  const [filter, setFilter] = useState('ALL');
  const [feedbacks, setFeedbacks] = useState([]);
  const [reviewStatus, setReviewStatus] = useState(report?.review_status || 'Pending Review');
  const [isArchived, setIsArchived] = useState(Boolean(report?.is_archived));
  const [feedbackStatus, setFeedbackStatus] = useState(
    user?.role === 'Auditor' ? 'Needs Revision' : 'Addressed'
  );
  const [feedbackComment, setFeedbackComment] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const feedbackInputRef = useRef(null);

  useEffect(() => {
    setReviewStatus(report?.review_status || 'Pending Review');
    setIsArchived(Boolean(report?.is_archived));
    if (report?.id) {
      api.getReportFeedback(report.id).then(setFeedbacks).catch(() => setFeedbacks([]));
    } else {
      setFeedbacks([]);
    }
    setActionNotice('');
  }, [report?.id, report?.review_status, report?.is_archived]);

  if (!report) return null;

  const isAuditor = user?.role === 'Auditor' || user?.role === 'Viewer';
  const isAnalyst = user?.role === 'Security Analyst';
  const canArchive = isAnalyst || user?.role === 'Administrator';
  const isRejectedOrFlagged = reviewStatus === 'Needs Revision' || reviewStatus === 'Flagged';
  const statusSlug = reviewStatus.toLowerCase().replace(/\s+/g, '-');

  async function handleToggleArchive() {
    if (!report?.id) return;
    setArchiving(true);
    try {
      if (isArchived) {
        await api.restoreReport(report.id);
        setIsArchived(false);
        setActionNotice('Report restored to active reports.');
      } else {
        await api.archiveReport(report.id);
        setIsArchived(true);
        setActionNotice('Report archived.');
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setArchiving(false);
    }
  }

  function prepareQuickReply(status, defaultComment = '') {
    setFeedbackStatus(status);
    if (!feedbackComment.trim() && defaultComment) {
      setFeedbackComment(defaultComment);
    }
    setTimeout(() => {
      feedbackInputRef.current?.focus();
      feedbackInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  async function handleSubmitFeedback(e) {
    e.preventDefault();
    if (!report.id || !feedbackComment.trim()) return;
    setSubmittingFeedback(true);
    try {
      const created = await api.addReportFeedback(report.id, feedbackStatus, feedbackComment.trim());
      setFeedbacks((prev) => [created, ...prev]);
      if (isAuditor && ['Approved', 'Needs Revision', 'Flagged'].includes(feedbackStatus)) {
        setReviewStatus(feedbackStatus);
      } else if (isAnalyst && feedbackStatus === 'Addressed') {
        setReviewStatus('Addressed');
      }
      setFeedbackComment('');
      setActionNotice(
        isAuditor
          ? `Feedback (${feedbackStatus}) submitted and Security Analyst notified.`
          : 'Response posted and Auditor notified.'
      );
      onNotifySuccess?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmittingFeedback(false);
    }
  }

  async function handleNotifyAdmin() {
    setNotifyingAdmin(true);
    try {
      const res = await api.notifyAdmin({
        report_id: report.id || null,
        policy_name: report.policy_name,
        compliance_score: report.overall_compliance_score,
        message: `Evaluated under ${report.standard_name} (${report.overall_compliance_score}%, Grade ${report.grade_letter}).`,
      });
      setActionNotice(res.message || 'Administrator notified.');
      onNotifySuccess?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setNotifyingAdmin(false);
    }
  }

  const findings = report.findings || [];
  const filteredFindings = findings.filter((f) => filter === 'ALL' || f.status === filter);
  const breakdown = report.scores_breakdown || {
    length_score: 80,
    complexity_score: 80,
    lockout_score: 80,
    expiration_score: 80,
    reuse_score: 80,
    hygiene_score: 80,
  };

  let scoreColor = 'var(--color-pass)';
  if (report.overall_compliance_score < 60) scoreColor = 'var(--color-fail)';
  else if (report.overall_compliance_score < 80) scoreColor = 'var(--color-warning)';

  let riskBadgeClass = 'badge-pass';
  if (report.risk_level === 'Critical' || report.risk_level === 'High') riskBadgeClass = 'badge-fail';
  else if (report.risk_level === 'Moderate') riskBadgeClass = 'badge-warning';

  const dimensions = [
    { label: '1. Length', score: breakdown.length_score, weight: '30%' },
    { label: '2. Complexity', score: breakdown.complexity_score, weight: '15%' },
    { label: '3. Lockout', score: breakdown.lockout_score, weight: '25%' },
    { label: '4. Expiration', score: breakdown.expiration_score, weight: '10%' },
    { label: '5. Reuse / History', score: breakdown.reuse_score, weight: '10%' },
    { label: '6. Hygiene', score: breakdown.hygiene_score, weight: '10%' },
  ];

  return (
    <div className="workspace-page">
      <div className="no-print report-toolbar">
        <button onClick={onBack} className="btn-secondary-custom">
          <ArrowLeft size={16} /> All reports
        </button>
        <div className="report-toolbar-actions">
          {isAnalyst && isRejectedOrFlagged && onRevisePolicy && (
            <button
              type="button"
              onClick={() => onRevisePolicy(report)}
              className="btn-cyan-custom"
            >
              <Edit3 size={16} /> Revise Policy
            </button>
          )}
          {isAnalyst && (
            <button
              type="button"
              onClick={handleNotifyAdmin}
              disabled={notifyingAdmin || isRejectedOrFlagged}
              className="btn-secondary-custom"
              title={
                isRejectedOrFlagged
                  ? `Blocked: Report is marked "${reviewStatus}". Revise the policy or address auditor findings first.`
                  : 'Notify Administrator for policy activation'
              }
            >
              <BellRing size={16} /> {notifyingAdmin ? 'Notifying...' : 'Notify Admin'}
            </button>
          )}
          {report.id && (
            <button
              onClick={() => api.downloadReportCsv(report.id).catch((err) => alert(err.message))}
              className="btn-secondary-custom"
            >
              <Download size={16} /> Export CSV
            </button>
          )}
          {report.id && canArchive && (
            <button
              type="button"
              onClick={handleToggleArchive}
              disabled={archiving}
              className="btn-secondary-custom"
            >
              {isArchived ? <RotateCcw size={16} /> : <Archive size={16} />}
              {archiving ? 'Updating...' : isArchived ? 'Restore Report' : 'Archive'}
            </button>
          )}
          <button onClick={() => window.print()} className="btn-cyan-custom">
            <Printer size={16} /> Print / Save PDF
          </button>
        </div>
      </div>

      {actionNotice && (
        <div className="no-print status-banner status-banner-success" style={{ marginBottom: '20px' }}>
          {actionNotice}
        </div>
      )}

      {isRejectedOrFlagged && (
        <div
          className="no-print sec-card"
          style={{
            marginBottom: '20px',
            borderLeft: '4px solid var(--color-fail)',
            background: 'var(--color-fail-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '14px 18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flex: 1 }}>
            <ShieldAlert size={20} style={{ color: 'var(--color-fail)', flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>
                Audit Status: {reviewStatus} — Activation Blocked
              </strong>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '2px', marginBottom: 0 }}>
                {isAnalyst
                  ? 'An Auditor marked this report as not ready for approval. Administrator activation requests are blocked until you revise the policy in the editor and re-evaluate, or address the auditor feedback below.'
                  : isAuditor
                    ? 'You marked this report as requiring changes. The Security Analyst has been notified to revise the policy and submit a new evaluation or response.'
                    : 'This report was flagged by an Auditor and cannot be activated until the Security Analyst revises and resolves the findings.'}
              </p>
            </div>
          </div>
          {isAnalyst && onRevisePolicy && (
            <button
              type="button"
              className="btn-cyan-custom btn-sm-custom"
              onClick={() => onRevisePolicy(report)}
            >
              <Edit3 size={14} /> Revise Policy in Editor
            </button>
          )}
        </div>
      )}

      <div className="sec-card" style={{ marginBottom: '28px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '24px', marginBottom: '24px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
              <span className={riskBadgeClass}>{report.risk_level} Risk</span>
              <span className={`feedback-status-pill status-${statusSlug}`}>
                Review: {reviewStatus}
              </span>
              {isArchived && (
                <span className="feedback-role-pill">
                  Archived
                </span>
              )}
              {report.parent_report_id && (
                <button
                  type="button"
                  onClick={() => onViewReport?.(report.parent_report_id)}
                  className="feedback-role-pill"
                  style={{ border: 'none', cursor: 'pointer' }}
                >
                  Revised from Report #{report.parent_report_id}
                </button>
              )}
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Benchmark: {report.standard_name}</span>
            </div>
            <h1 style={{ fontSize: '2.1rem', fontWeight: 800, marginBottom: '8px' }}>{report.policy_name}</h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Calendar size={14} /> {new Date(report.evaluated_at || Date.now()).toLocaleString()}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <User size={14} /> Evaluated by: {report.evaluated_by_user || report.evaluated_by || 'Security Analyst'}
              </span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface)', border: `2px solid ${scoreColor}`, borderRadius: 'var(--radius-lg)', padding: '20px 32px', textAlign: 'center', boxShadow: `0 8px 30px ${scoreColor}33`, minWidth: '180px' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', fontWeight: 700 }}>
              Compliance Rating
            </div>
            <div style={{ fontSize: '3.2rem', fontWeight: 900, color: scoreColor, lineHeight: 1.1 }}>
              {report.overall_compliance_score}%
            </div>
            <div style={{ display: 'inline-block', marginTop: '6px', background: 'var(--bg-inset)', padding: '2px 10px', borderRadius: '9999px', fontSize: '0.85rem', fontWeight: 800 }}>
              Grade {report.grade_letter}
            </div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-table-head)', borderLeft: `4px solid ${scoreColor}`, padding: '16px 20px', borderRadius: '0 var(--radius-sm) var(--radius-sm) 0', fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '24px' }}>
          <strong>Executive Assessment:</strong> {report.executive_summary}
        </div>

        <div>
          <h4 style={{ fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: '14px' }}>
            Dimension Breakdown Scores
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
            {dimensions.map((d, i) => {
              let barColor = 'var(--color-pass)';
              if (d.score < 60) barColor = 'var(--color-fail)';
              else if (d.score < 80) barColor = 'var(--color-warning)';

              return (
                <div key={i} style={{ background: 'var(--bg-inset)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 600, marginBottom: '6px' }}>
                    <span>{d.label}</span>
                    <span style={{ color: barColor }}>{d.score}%</span>
                  </div>
                  <div style={{ width: '100%', height: '6px', background: 'var(--bg-inset)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ width: `${d.score}%`, height: '100%', background: barColor, borderRadius: '3px' }} />
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Weight: {d.weight}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px', marginBottom: '20px' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800 }}>Audit Findings & Recommendations</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            Detailed breakdown of rule compliance, detected security risks, and suggested fixes.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            onClick={() => setFilter('ALL')}
            className={`btn-secondary-custom ${filter === 'ALL' ? 'active-tab' : ''}`}
            style={{ padding: '6px 14px', fontSize: '0.8rem', borderColor: filter === 'ALL' ? 'var(--accent-cyan)' : 'transparent' }}
          >
            All ({findings.length})
          </button>
          <button
            onClick={() => setFilter('FAIL')}
            className="btn-secondary-custom"
            style={{ padding: '6px 14px', fontSize: '0.8rem', color: 'var(--color-fail)', borderColor: filter === 'FAIL' ? 'var(--color-fail)' : 'transparent' }}
          >
            Fails ({report.failed_count || findings.filter((f) => f.status === 'FAIL').length})
          </button>
          <button
            onClick={() => setFilter('WARNING')}
            className="btn-secondary-custom"
            style={{ padding: '6px 14px', fontSize: '0.8rem', color: 'var(--color-warning)', borderColor: filter === 'WARNING' ? 'var(--color-warning)' : 'transparent' }}
          >
            Warnings ({report.warning_count || findings.filter((f) => f.status === 'WARNING').length})
          </button>
          <button
            onClick={() => setFilter('PASS')}
            className="btn-secondary-custom"
            style={{ padding: '6px 14px', fontSize: '0.8rem', color: 'var(--color-pass)', borderColor: filter === 'PASS' ? 'var(--color-pass)' : 'transparent' }}
          >
            Pass ({report.passed_count || findings.filter((f) => f.status === 'PASS').length})
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '40px' }}>
        {filteredFindings.map((f, idx) => {
          let badge = (
            <span className="badge-pass">
              <CheckCircle size={12} /> PASS
            </span>
          );
          let borderColor = 'rgba(16, 185, 129, 0.3)';
          if (f.status === 'FAIL') {
            badge = (
              <span className="badge-fail">
                <AlertOctagon size={12} /> FAIL ({f.severity})
              </span>
            );
            borderColor = 'rgba(244, 63, 94, 0.4)';
          } else if (f.status === 'WARNING') {
            badge = (
              <span className="badge-warning">
                <AlertTriangle size={12} /> WARNING ({f.severity})
              </span>
            );
            borderColor = 'rgba(245, 158, 11, 0.4)';
          }

          return (
            <div key={idx} className="sec-card" style={{ borderLeft: `5px solid ${borderColor}`, padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span style={{ fontSize: '0.72rem', background: 'var(--bg-inset)', padding: '2px 8px', borderRadius: '4px', color: 'var(--text-muted)', fontWeight: 600 }}>
                      {f.rule_category}
                    </span>
                    {badge}
                  </div>
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{f.title}</h3>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', background: 'var(--bg-inset)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', marginBottom: '12px', border: '1px solid var(--border-subtle)' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Current Configuration
                  </div>
                  <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {f.current_value}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Standard Benchmark Requirement
                  </div>
                  <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--accent-cyan)', marginTop: '2px' }}>
                    {f.standard_requirement}
                  </div>
                </div>
              </div>

              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Security Risk:</strong> {f.risk_description}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--accent-cyan)', background: 'rgba(141, 53, 105, 0.08)', padding: '8px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(141, 53, 105, 0.2)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Remediation:</strong> {f.recommendation}
              </div>
            </div>
          );
        })}
      </div>

      {report.id && (
        <section className="sec-card feedback-section">
          <div className="feedback-header">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <MessageSquare size={18} /> Auditor Review &amp; Feedback
                  <span className={`feedback-status-pill status-${statusSlug}`}>
                    {reviewStatus}
                  </span>
                </h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: '4px' }}>
                  {isAuditor
                    ? 'Leave read-only audit feedback and set the report review status to notify the Security Analyst.'
                    : isAnalyst
                      ? 'View auditor feedback, revise the policy if needed, or reply once an auditor has reviewed this report.'
                      : 'Read-only view of auditor review comments and analyst responses.'}
                </p>
              </div>
              {isAnalyst && isRejectedOrFlagged && onRevisePolicy && (
                <button
                  type="button"
                  className="no-print btn-secondary-custom btn-sm-custom"
                  onClick={() => onRevisePolicy(report)}
                  style={{ borderColor: 'var(--color-warning)', color: 'var(--color-warning)' }}
                >
                  <Edit3 size={14} /> Revise Policy in Editor
                </button>
              )}
            </div>
          </div>

          {(isAuditor || (isAnalyst && feedbacks.some((fb) => fb.author_role === 'Auditor'))) && (
            <form onSubmit={handleSubmitFeedback} className="no-print feedback-form">
              <div className="feedback-form-row">
                <select
                  value={feedbackStatus}
                  onChange={(e) => setFeedbackStatus(e.target.value)}
                  className="sec-input"
                  style={{ maxWidth: '210px' }}
                >
                  {isAuditor ? (
                    <>
                      <option value="Approved">Approved</option>
                      <option value="Needs Revision">Needs Revision</option>
                      <option value="Flagged">Flagged</option>
                      <option value="Comment">General Comment</option>
                    </>
                  ) : (
                    <>
                      <option value="Addressed">Addressed</option>
                      <option value="Comment">Response / Note</option>
                    </>
                  )}
                </select>
                <textarea
                  ref={feedbackInputRef}
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  placeholder={
                    isAuditor
                      ? 'Write your audit review or feedback for the Security Analyst...'
                      : 'Reply to auditor feedback or note corrective actions taken...'
                  }
                  rows={2}
                  className="sec-input"
                  required
                />
                <button
                  type="submit"
                  disabled={submittingFeedback || !feedbackComment.trim()}
                  className="btn-cyan-custom"
                >
                  <Send size={15} /> {submittingFeedback ? 'Sending...' : isAuditor ? 'Send to Analyst' : 'Reply to Auditor'}
                </button>
              </div>
            </form>
          )}

          {feedbacks.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: '12px' }}>
              No auditor feedback on this report yet.
            </p>
          ) : (
            <div className="feedback-list">
              {feedbacks.map((fb) => {
                const isAuditorRejection =
                  fb.author_role === 'Auditor' &&
                  (fb.status === 'Needs Revision' || fb.status === 'Flagged');
                const isAnalystAddressed =
                  fb.author_role === 'Security Analyst' && fb.status === 'Addressed';

                return (
                  <div key={fb.id} className="feedback-item">
                    <div className="feedback-item-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong>{fb.author_name}</strong>
                        <span className="feedback-role-pill">{fb.author_role}</span>
                        <span className={`feedback-status-pill status-${fb.status.toLowerCase().replace(/\s+/g, '-')}`}>
                          {fb.status}
                        </span>
                      </div>
                      <small style={{ color: 'var(--text-muted)' }}>
                        {new Date(fb.created_at).toLocaleString()}
                      </small>
                    </div>
                    <p className="feedback-item-body">{fb.comment}</p>
                    <div className="no-print" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                      {isAnalyst && isAuditorRejection && (
                        <>
                          {onRevisePolicy && (
                            <button
                              type="button"
                              className="btn-cyan-custom btn-xs-custom"
                              onClick={() => onRevisePolicy(report)}
                            >
                              <Edit3 size={12} /> Revise Policy in Editor
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-secondary-custom btn-xs-custom"
                            onClick={() =>
                              prepareQuickReply(
                                'Addressed',
                                'Updated policy settings to address the auditor findings.'
                              )
                            }
                          >
                            <CheckCheck size={12} /> Mark Addressed
                          </button>
                        </>
                      )}
                      {isAuditor && isAnalystAddressed && (
                        <>
                          <button
                            type="button"
                            className="btn-cyan-custom btn-xs-custom"
                            onClick={() =>
                              prepareQuickReply(
                                'Approved',
                                'Verified analyst revisions. Report is approved.'
                              )
                            }
                          >
                            <CheckCircle size={12} /> Approve Report
                          </button>
                          <button
                            type="button"
                            className="btn-secondary-custom btn-xs-custom"
                            onClick={() =>
                              prepareQuickReply('Needs Revision', '')
                            }
                          >
                            <AlertTriangle size={12} /> Request Revision
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
