import React, { useState, useEffect } from 'react';
import { UserPlus, KeyRound, UserX, UserCheck, Copy, Check, RefreshCw } from 'lucide-react';
import { api } from '../api';

export default function UserManagement() {
  const [users, setUsers] = useState([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [credentialsModal, setCredentialsModal] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [demoError, setDemoError] = useState('');
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [newUser, setNewUser] = useState({
    email: '',
    full_name: '',
    role: 'Security Analyst',
    department: 'IT Security',
  });
  const [error, setError] = useState('');

  useEffect(() => {
    loadUsers();
  }, []);

  async function loadUsers() {
    try {
      const data = await api.getUsers();
      setUsers(data);
    } catch (err) {
      console.error('Failed to load users', err);
    }
  }

  async function copyText(key, text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      setError('');
      const created = await api.createUser(newUser);
      setShowCreateModal(false);
      setNewUser({
        email: '',
        full_name: '',
        role: 'Security Analyst',
        department: 'IT Security',
      });
      await loadUsers();
      if (created.temporary_password) {
        setCredentialsModal({
          title: 'Account created',
          subtitle: 'Copy this one-time temporary password now. The user will be required to set their own password on first sign-in.',
          items: [
            {
              email: created.email,
              role: created.role,
              temporary_password: created.temporary_password,
            },
          ],
        });
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleStatus(u) {
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      loadUsers();
    } catch (err) {
      alert(`Update failed: ${err.message}`);
    }
  }

  async function handleConfirmResetPassword() {
    if (!resetTarget) return;
    try {
      setError('');
      const res = await api.resetUserPassword(resetTarget.id);
      setResetTarget(null);
      setCredentialsModal({
        title: `Password reset for ${res.full_name}`,
        subtitle: 'Active sessions have been signed out. Copy this one-time temporary password and share it privately.',
        items: [
          {
            email: res.email,
            role: res.role,
            temporary_password: res.temporary_password,
          },
        ],
      });
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSeedDemo() {
    setSeedingDemo(true);
    setDemoError('');
    try {
      const res = await api.seedDemoUsers();
      await loadUsers();
      setCredentialsModal({
        title: 'Core role accounts provisioned',
        subtitle: 'Old accounts were removed. These one-time temporary passwords are shown once—copy them now. Each user must change their password on first sign-in.',
        items: res.created || [],
      });
    } catch (err) {
      setDemoError(err.message);
    } finally {
      setSeedingDemo(false);
    }
  }

  function getRolePillClass(role) {
    if (role === 'Administrator') return 'role-pill role-pill--admin';
    if (role === 'Security Analyst') return 'role-pill role-pill--analyst';
    return 'role-pill role-pill--auditor';
  }

  return (
    <div className="workspace-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '28px' }}>
        <div>
          <span className="page-eyebrow">Administration</span>
          <h1>Users</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Add accounts, assign roles, and manage access.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            onClick={handleSeedDemo}
            disabled={seedingDemo}
            className="btn-secondary-custom"
            style={{ padding: '10px 16px', fontSize: '0.85rem' }}
          >
            <RefreshCw size={15} /> {seedingDemo ? 'Provisioning...' : 'Reset to 3 core accounts'}
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="btn-cyan-custom"
            style={{ padding: '10px 20px', fontSize: '0.85rem' }}
          >
            <UserPlus size={16} /> Add User
          </button>
        </div>
      </div>

      {demoError && (
        <p role="alert" style={{ color: 'var(--color-fail)', marginBottom: 16 }}>
          {demoError}
        </p>
      )}

      <div className="sec-card data-table-wrap" style={{ padding: 0 }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
          <thead>
            <tr style={{ background: 'var(--bg-table-head)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.05em' }}>
              <th style={{ padding: '14px 20px' }}>Full Name</th>
              <th style={{ padding: '14px 20px' }}>Email Address</th>
              <th style={{ padding: '14px 20px' }}>System Role</th>
              <th style={{ padding: '14px 20px' }}>Department / Unit</th>
              <th style={{ padding: '14px 20px' }}>Status</th>
              <th style={{ padding: '14px 20px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <td style={{ padding: '14px 20px', fontWeight: 600, color: 'var(--text-primary)' }}>{u.full_name}</td>
                <td style={{ padding: '14px 20px', color: 'var(--text-secondary)' }}>{u.email}</td>
                <td style={{ padding: '14px 20px' }}>
                  <span className={getRolePillClass(u.role)}>
                    {u.role}
                  </span>
                </td>
                <td style={{ padding: '14px 20px', color: 'var(--text-muted)' }}>{u.department || 'N/A'}</td>
                <td style={{ padding: '14px 20px' }}>
                  {u.is_active ? <span className="badge-pass">Active</span> : <span className="badge-fail">Inactive</span>}
                </td>
                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                  <div className="table-actions">
                    <button
                      type="button"
                      onClick={() => toggleStatus(u)}
                      className="btn-secondary-custom btn-xs-custom"
                    >
                      {u.is_active ? <UserX size={13} /> : <UserCheck size={13} />}
                      {u.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setResetTarget(u);
                      }}
                      className="btn-secondary-custom btn-xs-custom"
                    >
                      <KeyRound size={13} />
                      Reset password
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {credentialsModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'grid', placeItems: 'center', zIndex: 100, padding: 20 }}>
          <div className="sec-card" style={{ maxWidth: 620, width: '100%', padding: 28, maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ marginBottom: 8 }}>{credentialsModal.title}</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.87rem', marginBottom: 18 }}>
              {credentialsModal.subtitle}
            </p>
            {credentialsModal.items.length ? (
              credentialsModal.items.map((acc) => (
                <div key={acc.email} style={{ borderTop: '1px solid var(--border-subtle)', padding: '12px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong>{acc.role}</strong>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 2 }}>{acc.email}</div>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary-custom btn-xs-custom"
                      onClick={() => copyText(acc.email, `Email: ${acc.email}\nTemporary Password: ${acc.temporary_password}`)}
                    >
                      {copiedKey === acc.email ? <Check size={13} /> : <Copy size={13} />}
                      {copiedKey === acc.email ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code style={{ display: 'block', overflowWrap: 'anywhere', marginTop: 8, padding: 10, background: 'var(--bg-inset)', borderRadius: 6, fontSize: '0.85rem' }}>
                    {acc.temporary_password}
                  </code>
                </div>
              ))
            ) : (
              <p>No accounts were updated.</p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
              <button className="btn-cyan-custom" onClick={() => setCredentialsModal(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'grid', placeItems: 'center', zIndex: 100, padding: 20 }}>
          <div className="sec-card" style={{ maxWidth: 440, width: '100%', padding: 28 }}>
            <h3 style={{ marginBottom: 10 }}>Reset password for {resetTarget.full_name}?</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: 16 }}>
              This will end their active sessions and generate a new one-time temporary password that you can copy once.
            </p>
            {error && (
              <p role="alert" style={{ color: 'var(--color-fail)', marginBottom: 12 }}>
                {error}
              </p>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              <button
                type="button"
                className="btn-secondary-custom"
                onClick={() => setResetTarget(null)}
              >
                Cancel
              </button>
              <button type="button" className="btn-cyan-custom" onClick={handleConfirmResetPassword}>
                Generate temporary password
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '20px' }}>
          <div className="sec-card" style={{ maxWidth: '480px', width: '100%', padding: '28px' }}>
            <h3 style={{ fontSize: '1.3rem', fontWeight: 700, marginBottom: '6px' }}>Create New User</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem', marginBottom: '20px' }}>
              Provision a staff profile. A policy-compliant temporary password will be generated automatically for first sign-in.
            </p>
            {error && (
              <div style={{ background: 'rgba(244,63,94,0.15)', border: '1px solid var(--color-fail)', padding: '10px', borderRadius: 'var(--radius-sm)', color: 'var(--color-fail)', fontSize: '0.85rem', marginBottom: '16px' }}>
                {error}
              </div>
            )}
            <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Full Name</label>
                <input type="text" required value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} className="sec-input" placeholder="e.g. Maria Santos" />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Email Address</label>
                <input type="email" required value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className="sec-input" placeholder="e.g. maria@secpolicy.org" />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Role</label>
                <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })} className="sec-input">
                  <option value="Security Analyst">Security Analyst</option>
                  <option value="Administrator">Administrator</option>
                  <option value="Auditor">Auditor (IT Auditor / Management — Read-Only)</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Department</label>
                <input type="text" value={newUser.department} onChange={(e) => setNewUser({ ...newUser, department: e.target.value })} className="sec-input" placeholder="e.g. IT Audit & Compliance" />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn-secondary-custom">
                  Cancel
                </button>
                <button type="submit" className="btn-cyan-custom">
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
