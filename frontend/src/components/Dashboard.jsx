import React, { useState, useEffect } from 'react';
import {
  ClipboardList,
  ShieldCheck,
  ArrowRight,
  FileText,
  Users,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../api';

export default function Dashboard({ user, onStartEvaluation, onViewReport, onNavigate }) {
  const [stats, setStats] = useState(null);
  const [activePolicy, setActivePolicy] = useState(null);
  const [integrations, setIntegrations] = useState(null);
  const [refreshingIntegrations, setRefreshingIntegrations] = useState(false);
  const [hibpPassword, setHibpPassword] = useState('');
  const [hibpResult, setHibpResult] = useState(null);
  const [hibpTesting, setHibpTesting] = useState(false);
  const [error, setError] = useState('');
  const isReadOnly = user?.role === 'Auditor' || user?.role === 'Viewer';

  async function refreshIntegrations() {
    setRefreshingIntegrations(true);
    try {
      const data = await api.getIntegrationsStatus();
      setIntegrations(data);
    } catch {
      // keep existing state
    } finally {
      setRefreshingIntegrations(false);
    }
  }

  async function handleHibpTest(e) {
    e.preventDefault();
    if (!hibpPassword) return;
    setHibpTesting(true);
    try {
      const res = await api.testHibpLive(hibpPassword);
      setHibpResult(res);
    } catch (err) {
      setHibpResult({ reachable: false, error: err.message });
    } finally {
      setHibpTesting(false);
    }
  }

  useEffect(() => {
    Promise.all([
      api.getDashboardStats(),
      api.getActivePolicy(),
      api.getIntegrationsStatus().catch(() => null),
    ])
      .then(([statsData, policyData, integrationsData]) => {
        setStats(statsData);
        setActivePolicy(policyData);
        setIntegrations(integrationsData);
      })
      .catch(() => setError('Could not load the overview. Refresh the page to try again.'));
  }, []);

  const recent = stats?.recent_evaluations || [];
  const highRiskCount = (stats?.risk_breakdown?.High || 0) + (stats?.risk_breakdown?.Critical || 0);

  return (
    <div className="overview-page">
      <div className="page-heading">
        <div>
          <span className="page-eyebrow">
            {isReadOnly
              ? 'Auditor workspace · Read-only'
              : user?.role === 'Security Analyst'
                ? 'Security Analyst workspace'
                : 'Administrator workspace'}
          </span>
          <h1>Good to see you, {user?.full_name?.split(' ')[0] || 'there'}.</h1>
          <p>
            {isReadOnly
              ? 'Inspect the active policy, review evaluation reports, and send audit feedback.'
              : user?.role === 'Security Analyst'
                ? 'Evaluate password policies, address auditor feedback, and notify administrators for activation.'
                : 'Review the active policy, approve analyst requests, and manage workspace access.'}
          </p>
        </div>
        {!isReadOnly ? (
          <button className="btn-primary-custom" onClick={onStartEvaluation}>
            <ClipboardList size={17} /> Open policy editor
          </button>
        ) : (
          <button className="btn-secondary-custom" onClick={() => onNavigate('history')}>
            <FileText size={17} /> Review reports
          </button>
        )}
      </div>

      {error && (
        <div className="overview-error" role="alert">
          {error}
        </div>
      )}

      <div className="overview-grid">
        <section className="overview-main">
          <div className="overview-panel active-policy-panel">
            <div className="panel-heading">
              <div>
                <span className="section-label">Current configuration</span>
                <h2>Active policy</h2>
              </div>
              <span className={`status-pill ${activePolicy ? 'status-live' : 'status-empty'}`}>
                {activePolicy ? 'Active' : 'Not set'}
              </span>
            </div>

            {activePolicy ? (
              <>
                <h3 className="active-policy-name">{activePolicy.name}</h3>
                <p className="panel-description">
                  These rules apply when people set or change passwords for accounts in this app.
                </p>
                <div className="policy-facts">
                  <div>
                    <span>Minimum length</span>
                    <strong>{activePolicy.min_length} characters</strong>
                  </div>
                  <div>
                    <span>Failed sign-ins</span>
                    <strong>{activePolicy.max_failed_attempts || 'No lockout limit'}</strong>
                  </div>
                  <div>
                    <span>Previous passwords</span>
                    <strong>{activePolicy.password_history_count}</strong>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-policy">
                <ShieldCheck size={26} strokeWidth={1.5} />
                <div>
                  <strong>No policy is active yet</strong>
                  <p>Use the policy editor to review rules, then activate them for app accounts.</p>
                </div>
              </div>
            )}

            {!isReadOnly && (
              <button className="text-action" onClick={onStartEvaluation}>
                {activePolicy ? 'Review policy' : 'Set up a policy'} <ArrowRight size={16} />
              </button>
            )}
          </div>

          <div className="overview-panel recent-panel">
            <div className="panel-heading">
              <div>
                <span className="section-label">Saved work</span>
                <h2>Recent evaluations</h2>
              </div>
              <button className="text-action" onClick={() => onNavigate('history')}>
                All reports <ArrowRight size={16} />
              </button>
            </div>

            {recent.length ? (
              <div className="recent-list">
                {recent.map((item) => (
                  <button
                    key={item.id}
                    className="recent-item"
                    onClick={() => onViewReport(item.id)}
                  >
                    <span className="recent-icon">
                      <FileText size={18} />
                    </span>
                    <span className="recent-copy">
                      <strong>{item.policy_name}</strong>
                      <small>
                        {item.standard_name} · {new Date(item.evaluated_at).toLocaleDateString()}
                      </small>
                    </span>
                    <span
                      className={`recent-score ${
                        item.overall_compliance_score >= 80
                          ? 'is-pass'
                          : item.overall_compliance_score >= 60
                            ? 'is-warn'
                            : 'is-fail'
                      }`}
                    >
                      {item.overall_compliance_score}%
                    </span>
                    <ArrowRight size={16} className="recent-arrow" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="recent-empty">
                <FileText size={24} strokeWidth={1.5} />
                <strong>No evaluations yet</strong>
                <p>Run a policy check to create your first report.</p>
              </div>
            )}
          </div>
        </section>

        <aside className="overview-aside">
          <div className="overview-panel summary-panel">
            <span className="section-label">At a glance</span>
            <h2>Reports</h2>
            <div className="summary-row">
              <span>Evaluations</span>
              <strong>{stats?.total_evaluations ?? '—'}</strong>
            </div>
            <div className="summary-row">
              <span>Average score</span>
              <strong>
                {stats?.total_evaluations ? `${stats.average_compliance_score}%` : '—'}
              </strong>
            </div>
            <div className="summary-row">
              <span>High or critical risk</span>
              <strong>{stats ? highRiskCount : '—'}</strong>
            </div>
          </div>

          <div className="overview-panel next-panel">
            <span className="section-label">Quick access</span>
            <button onClick={() => onNavigate('history')}>
              <FileText size={18} /> View reports <ArrowRight size={15} />
            </button>
            <button onClick={() => onNavigate('standards')}>
              <ShieldCheck size={18} /> Browse benchmarks <ArrowRight size={15} />
            </button>
            {user?.role === 'Administrator' && (
              <button onClick={() => onNavigate('users')}>
                <Users size={18} /> Manage users <ArrowRight size={15} />
              </button>
            )}
          </div>

          {integrations && (
            <div className="overview-panel summary-panel">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span className="section-label">Third-Party &amp; Integrations</span>
                <button
                  type="button"
                  onClick={refreshIntegrations}
                  disabled={refreshingIntegrations}
                  className="btn-secondary-custom btn-xs-custom"
                  title="Re-run live connection checks"
                >
                  <RefreshCw size={12} className={refreshingIntegrations ? 'spin' : ''} /> Probe
                </button>
              </div>
              <h2>Connected services</h2>
              <div className="summary-row">
                <span>Database</span>
                <strong>
                  {integrations.database?.dialect === 'postgresql' ? 'Supabase SSL' : 'SQLite'}{' '}
                  ({integrations.database?.connected ? `${integrations.database?.latency_ms ?? 0} ms` : 'Offline'})
                </strong>
              </div>
              <div className="summary-row">
                <span>Benchmarks</span>
                <strong>{integrations.benchmarks?.count ?? 0} standards</strong>
              </div>
              <div className="summary-row">
                <span>Policy import</span>
                <strong>{integrations.policy_import?.formats?.join(' / ') || 'JSON / CSV / INF'}</strong>
              </div>
              <div className="summary-row">
                <span>REST API</span>
                <strong>{integrations.openapi?.docs_url || '/api/docs'}</strong>
              </div>
              <div className="summary-row">
                <span>HIBP API</span>
                <strong style={{ color: integrations.hibp?.online ? 'var(--color-pass)' : 'var(--color-fail)' }}>
                  {integrations.hibp?.online
                    ? `Online (${integrations.hibp?.latency_ms ?? 0} ms)`
                    : 'Offline'}
                </strong>
              </div>

              <form onSubmit={handleHibpTest} className="hibp-live-form">
                <label className="hibp-live-label">
                  <ShieldAlert size={13} /> Live HIBP k-anonymity test
                </label>
                <div className="hibp-live-row">
                  <input
                    type="password"
                    value={hibpPassword}
                    onChange={(e) => setHibpPassword(e.target.value)}
                    placeholder="Test a password..."
                    className="sec-input"
                  />
                  <button
                    type="submit"
                    disabled={hibpTesting || !hibpPassword}
                    className="btn-secondary-custom btn-sm-custom"
                  >
                    {hibpTesting ? '...' : 'Check'}
                  </button>
                </div>
                {hibpResult && (
                  <div className={`hibp-live-result ${hibpResult.breached ? 'is-breached' : 'is-safe'}`}>
                    {!hibpResult.reachable
                      ? 'HIBP API unreachable'
                      : hibpResult.breached
                        ? `Breached (${hibpResult.breach_count.toLocaleString()} hits) · prefix ${hibpResult.prefix_sent} · ${hibpResult.latency_ms} ms`
                        : `Not found in HIBP · prefix ${hibpResult.prefix_sent} · ${hibpResult.latency_ms} ms`}
                  </div>
                )}
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
