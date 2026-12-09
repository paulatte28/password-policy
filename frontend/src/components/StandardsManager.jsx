import React, { useState, useEffect } from 'react';
import { Check, Save, PenLine, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../api';

export default function StandardsManager({ user }) {
  const [standards, setStandards] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({});
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    loadStandards();
  }, []);

  async function loadStandards() {
    try {
      const data = await api.getStandards();
      setStandards(data);
    } catch (err) {
      console.error('Failed to load standards', err);
    }
  }

  function startEdit(s) {
    setEditingId(s.id);
    setFormData({
      recommended_min_length: s.recommended_min_length,
      requires_complexity: s.requires_complexity,
      max_failed_attempts_threshold: s.max_failed_attempts_threshold,
      min_lockout_duration_minutes: s.min_lockout_duration_minutes,
      recommended_max_password_age_days: s.recommended_max_password_age_days,
      recommended_password_history_count: s.recommended_password_history_count,
      requires_breached_dictionary_check: s.requires_breached_dictionary_check,
      mfa_recommendation: s.mfa_recommendation,
    });
  }

  async function handleSave(id) {
    try {
      await api.updateStandard(id, formData);
      setEditingId(null);
      setSaveMessage('Standard parameters updated successfully!');
      loadStandards();
      setTimeout(() => setSaveMessage(''), 3000);
    } catch (err) {
      alert(`Update failed: ${err.message}`);
    }
  }

  function goPrev() {
    if (!standards.length) return;
    setEditingId(null);
    setActiveIndex((prev) => (prev - 1 + standards.length) % standards.length);
  }

  function goNext() {
    if (!standards.length) return;
    setEditingId(null);
    setActiveIndex((prev) => (prev + 1) % standards.length);
  }

  const currentStandard = standards[activeIndex] || null;
  const isEditing = currentStandard ? editingId === currentStandard.id : false;
  const canEdit = user?.role === 'Administrator';

  return (
    <div className="workspace-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        <div>
          <span className="page-eyebrow">Reference material</span>
          <h1>Benchmarks</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Reference thresholds used to score a policy. Administrators can edit these copies.
          </p>
        </div>
        {saveMessage && (
          <div style={{ color: 'var(--color-pass)', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Check size={16} /> {saveMessage}
          </div>
        )}
      </div>

      {standards.length > 0 && currentStandard && (
        <>
          <div className="benchmark-carousel-nav">
            <div className="benchmark-carousel-tabs" role="tablist" aria-label="Security benchmarks">
              {standards.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  className={`benchmark-tab-btn${idx === activeIndex ? ' is-active' : ''}`}
                  onClick={() => {
                    setEditingId(null);
                    setActiveIndex(idx);
                  }}
                >
                  {s.name}
                </button>
              ))}
            </div>
            <div className="benchmark-carousel-arrows">
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginRight: '4px' }}>
                {activeIndex + 1} / {standards.length}
              </span>
              <button type="button" className="benchmark-arrow-btn" onClick={goPrev} aria-label="Previous benchmark">
                <ChevronLeft size={18} />
              </button>
              <button type="button" className="benchmark-arrow-btn" onClick={goNext} aria-label="Next benchmark">
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="sec-card" style={{ padding: '28px' }}>
            <div className="benchmark-slide-grid">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <span style={{ fontSize: '0.75rem', background: 'rgba(141, 53, 105, 0.12)', color: 'var(--accent-cyan)', padding: '3px 10px', borderRadius: '9999px', fontWeight: 700 }}>
                    {currentStandard.publisher}
                  </span>
                  {currentStandard.is_custom_editable && (
                    <span style={{ fontSize: '0.72rem', background: 'rgba(99, 35, 70, 0.15)', color: 'var(--primary)', padding: '3px 10px', borderRadius: '9999px', fontWeight: 600 }}>
                      Customizable
                    </span>
                  )}
                </div>
                <h3 style={{ fontSize: '1.4rem', fontWeight: 700, marginBottom: '6px' }}>{currentStandard.name}</h3>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '16px' }}>{currentStandard.subtitle}</div>
                <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
                  {currentStandard.description}
                </p>
              </div>

              <div>
                {isEditing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--bg-inset)', padding: '16px', borderRadius: 'var(--radius-sm)', marginBottom: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Min Length (Chars)</label>
                      <input
                        type="number"
                        value={formData.recommended_min_length}
                        onChange={(e) => setFormData({ ...formData, recommended_min_length: parseInt(e.target.value, 10) })}
                        className="sec-input"
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Max Lockout Attempts</label>
                      <input
                        type="number"
                        value={formData.max_failed_attempts_threshold}
                        onChange={(e) => setFormData({ ...formData, max_failed_attempts_threshold: parseInt(e.target.value, 10) })}
                        className="sec-input"
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Lockout Duration (Mins)</label>
                      <input
                        type="number"
                        value={formData.min_lockout_duration_minutes}
                        onChange={(e) => setFormData({ ...formData, min_lockout_duration_minutes: parseInt(e.target.value, 10) })}
                        className="sec-input"
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Max Age Days (0 = never)</label>
                      <input
                        type="number"
                        value={formData.recommended_max_password_age_days}
                        onChange={(e) => setFormData({ ...formData, recommended_max_password_age_days: parseInt(e.target.value, 10) })}
                        className="sec-input"
                      />
                    </div>
                  </div>
                ) : (
                  <div style={{ background: 'var(--bg-inset)', padding: '16px 18px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Recommended Min Length:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>{currentStandard.recommended_min_length} chars</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Lockout Max Failures:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>{currentStandard.max_failed_attempts_threshold} attempts</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Lockout Duration:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>{currentStandard.min_lockout_duration_minutes} mins</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Max Password Age:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {currentStandard.recommended_max_password_age_days === 0 ? 'No arbitrary rotation' : `${currentStandard.recommended_max_password_age_days} days`}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>History Retention:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>{currentStandard.recommended_password_history_count} remembered</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>MFA Recommendation:</span>
                      <strong style={{ color: 'var(--accent-cyan)' }}>{currentStandard.mfa_recommendation}</strong>
                    </div>
                  </div>
                )}

                {canEdit && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                    {isEditing ? (
                      <>
                        <button onClick={() => setEditingId(null)} className="btn-secondary-custom" style={{ padding: '7px 14px', fontSize: '0.82rem' }}>
                          Cancel
                        </button>
                        <button onClick={() => handleSave(currentStandard.id)} className="btn-cyan-custom" style={{ padding: '7px 16px', fontSize: '0.82rem' }}>
                          <Save size={14} /> Save Rules
                        </button>
                      </>
                    ) : (
                      <button onClick={() => startEdit(currentStandard)} className="btn-secondary-custom" style={{ padding: '7px 16px', fontSize: '0.82rem' }}>
                        <PenLine size={14} /> Edit Limits
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="benchmark-dots" aria-label="Slide indicators">
            {standards.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                className={`benchmark-dot${idx === activeIndex ? ' is-active' : ''}`}
                onClick={() => {
                  setEditingId(null);
                  setActiveIndex(idx);
                }}
                aria-label={`Show ${s.name}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
