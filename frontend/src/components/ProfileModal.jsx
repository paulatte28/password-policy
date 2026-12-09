import React, { useState, useEffect } from 'react';
import { User, KeyRound, ShieldCheck, X } from 'lucide-react';
import { api } from '../api';

export default function ProfileModal({ user, onClose, onProfileUpdated, onChangePassword }) {
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [activePolicy, setActivePolicy] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    api.getActivePolicy().then(setActivePolicy).catch(() => {});
  }, []);

  async function handleSaveName(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const updated = await api.updateProfile(fullName);
      onProfileUpdated(updated);
      setSavedMsg('Display name updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'grid', placeItems: 'center', zIndex: 110, padding: 20 }}>
      <div className="sec-card" style={{ maxWidth: 480, width: '100%', padding: 28, position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="account-avatar" aria-hidden="true">
              {user.full_name?.[0]?.toUpperCase() || 'U'}
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>My Profile</h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Role and access are provisioned by your Administrator
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ background: 'var(--bg-inset)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '12px 14px', fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-muted)' }}>Email</span>
            <strong>{user.email}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-muted)' }}>System Role</span>
            <strong>{user.role}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-muted)' }}>Department</span>
            <strong>{user.department || 'N/A'}</strong>
          </div>
        </div>

        <form onSubmit={handleSaveName} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label htmlFor="profile-full-name" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
              Display Name
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="profile-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="sec-input"
              />
              <button type="submit" className="btn-cyan-custom" disabled={saving} style={{ whiteSpace: 'nowrap' }}>
                <User size={14} /> {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
          {error && <p role="alert" style={{ color: 'var(--color-fail)', fontSize: '0.82rem', margin: 0 }}>{error}</p>}
          {savedMsg && <p style={{ color: 'var(--color-pass)', fontSize: '0.82rem', margin: 0 }}>{savedMsg}</p>}
        </form>

        <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 18, paddingTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <strong style={{ fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={15} /> Account Password
              </strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {activePolicy
                  ? `Enforces active policy: min ${activePolicy.min_length} chars`
                  : 'Validated against the active organization policy'}
              </span>
            </div>
            <button
              type="button"
              className="btn-secondary-custom btn-sm-custom"
              onClick={() => {
                onClose();
                onChangePassword();
              }}
            >
              <KeyRound size={14} /> Change password
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
