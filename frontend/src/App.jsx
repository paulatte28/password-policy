import React, { useState, useEffect } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import Navbar from './components/Navbar';
import Login from './components/Login';
import PasswordChange from './components/PasswordChange';
import Dashboard from './components/Dashboard';
import PolicyEvaluator from './components/PolicyEvaluator';
import EvaluationReportView from './components/EvaluationReportView';
import PolicyCompare from './components/PolicyCompare';
import EvaluationHistory from './components/EvaluationHistory';
import StandardsManager from './components/StandardsManager';
import UserManagement from './components/UserManagement';
import AuditLogsView from './components/AuditLogsView';
import NotificationsView from './components/NotificationsView';
import ProfileModal from './components/ProfileModal';
import { api } from './api';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [selectedReport, setSelectedReport] = useState(null);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [topBellOpen, setTopBellOpen] = useState(false);

  async function refreshNotifications() {
    if (!localStorage.getItem('token')) return;
    try {
      const data = await api.getNotifications();
      setNotifications(data.items || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // ignore background notification errors
    }
  }

  useEffect(() => {
    if (localStorage.getItem('token')) {
      api.getMe()
        .then((u) => {
          setUser(u);
          refreshNotifications();
        })
        .catch(() => localStorage.removeItem('token'))
        .finally(() => setCheckingSession(false));
    } else {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const interval = setInterval(refreshNotifications, 20000);
    return () => clearInterval(interval);
  }, [user]);

  function handleLogin(data) {
    localStorage.setItem('token', data.access_token);
    setUser(data.user);
    setShowChangePassword(false);
    refreshNotifications();
  }

  function handleLogout() {
    api.logout().catch(() => { });
    localStorage.removeItem('token');
    setUser(null);
    setNotifications([]);
    setUnreadCount(0);
    setActiveTab('dashboard');
    setShowChangePassword(false);
  }

  async function handleOpenNotification(notif) {
    if (!notif.is_read) {
      await api.markNotificationRead(notif.id).catch(() => { });
      refreshNotifications();
    }
    if (notif.report_id) {
      await handleViewReport(notif.report_id);
    }
  }

  async function handleMarkNotificationRead(id) {
    await api.markNotificationRead(id).catch(() => { });
    refreshNotifications();
  }

  async function handleMarkAllRead() {
    await api.markAllNotificationsRead().catch(() => { });
    refreshNotifications();
  }

  async function handleViewReport(id) {
    try {
      const report = await api.getReport(id);
      setSelectedReport(report);
      setActiveTab('report');
    } catch (err) {
      alert(`Could not load report: ${err.message}`);
    }
  }

  function renderContent() {
    if (checkingSession) {
      return <main style={{ padding: 32 }}>Checking session...</main>;
    }
    if (!user) {
      return <Login onLogin={handleLogin} />;
    }
    if (showChangePassword) {
      return (
        <PasswordChange
          required={false}
          onChanged={handleLogout}
        />
      );
    }

    return (
      <main className="app-main">
        {activeTab === 'dashboard' && (
          <Dashboard
            user={user}
            onStartEvaluation={() => setActiveTab('evaluate')}
            onViewReport={handleViewReport}
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'evaluate' && (
          <PolicyEvaluator
            user={user}
            onNotifySuccess={refreshNotifications}
            onEvaluationComplete={(report) => {
              setSelectedReport(report);
              setActiveTab('report');
              refreshNotifications();
            }}
          />
        )}
        {activeTab === 'report' && (
          <EvaluationReportView
            report={selectedReport}
            user={user}
            onNotifySuccess={refreshNotifications}
            onBack={() => setActiveTab('history')}
            onCompare={() => setActiveTab('compare')}
          />
        )}
        {activeTab === 'compare' && <PolicyCompare onViewReport={handleViewReport} />}
        {activeTab === 'history' && <EvaluationHistory onViewReport={handleViewReport} />}
        {activeTab === 'standards' && <StandardsManager user={user} />}
        {activeTab === 'audit' && (user.role === 'Administrator' || user.role === 'Auditor' || user.role === 'Viewer') && <AuditLogsView />}
        {activeTab === 'users' && user.role === 'Administrator' && <UserManagement />}
        {activeTab === 'notifications' && (
          <NotificationsView
            notifications={notifications}
            unreadCount={unreadCount}
            onOpenNotification={handleOpenNotification}
            onMarkRead={handleMarkNotificationRead}
            onMarkAllRead={handleMarkAllRead}
          />
        )}
      </main>
    );
  }

  return (
    <div className={user ? 'app-shell' : 'public-shell'}>
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        onLogout={handleLogout}
        onChangePassword={() => setShowChangePassword(true)}
        onOpenProfile={() => setShowProfile(true)}
        unreadCount={unreadCount}
      />
      <div className={user ? 'app-content' : 'public-content'}>
        {user && !showChangePassword && (
          <>
            <header className={`app-topbar no-print role-topbar-${user.role.toLowerCase().replace(/\s+/g, '-')}`}>
              <div className="topbar-role-info">
                <span className={`topbar-role-pill role-pill-${user.role.toLowerCase().replace(/\s+/g, '-')}`}>
                  {user.role}
                </span>
                {(user.role === 'Auditor' || user.role === 'Viewer') && (
                  <span className="topbar-readonly-badge">READ-ONLY MODE</span>
                )}
                <span className="topbar-user-name">{user.full_name}</span>
              </div>
              <div className="topbar-bell-wrap">
                <button
                  type="button"
                  className="topbar-bell-btn"
                  onClick={() => setTopBellOpen((prev) => !prev)}
                  aria-label="Notifications"
                  title="Notifications"
                >
                  <Bell size={18} />
                  {unreadCount > 0 && <span className="topbar-bell-badge">{unreadCount}</span>}
                </button>
                {topBellOpen && (
                  <div className="topbar-notif-dropdown">
                    <div className="notif-popover-head">
                      <strong>Notifications</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        {unreadCount > 0 && (
                          <button type="button" className="notif-mark-all" onClick={handleMarkAllRead}>
                            <CheckCheck size={13} /> Mark all read
                          </button>
                        )}
                        <button
                          type="button"
                          className="notif-mark-all"
                          onClick={() => {
                            setTopBellOpen(false);
                            setActiveTab('notifications');
                          }}
                        >
                          View all
                        </button>
                      </div>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="notif-empty">No notifications yet.</p>
                    ) : (
                      <div className="notif-list">
                        {notifications.slice(0, 5).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            className={`notif-item${n.is_read ? '' : ' is-unread'}`}
                            onClick={() => {
                              setTopBellOpen(false);
                              handleOpenNotification(n);
                            }}
                          >
                            <div className="notif-item-title">{n.title}</div>
                            <div className="notif-item-msg">{n.message}</div>
                            <div className="notif-item-meta">
                              {n.sender_name} · {new Date(n.created_at).toLocaleString()}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </header>
            {(user.role === 'Auditor' || user.role === 'Viewer') && (
              <div className="readonly-role-banner no-print">
                <strong>Auditor View (Read-Only):</strong> You cannot edit policies, benchmarks, or users. You can inspect reports, compare policies, view activity logs, and submit review feedback to the Security Analyst.
              </div>
            )}
          </>
        )}
        {renderContent()}
        {showProfile && user && (
          <ProfileModal
            user={user}
            onClose={() => setShowProfile(false)}
            onProfileUpdated={(updated) => setUser(updated)}
            onChangePassword={() => setShowChangePassword(true)}
          />
        )}
      </div>
    </div>
  );
}
