import React, { useState } from 'react';
import { Lock, Save, Shield, Store, User } from 'lucide-react';
import type {
  AuditLog,
  BusinessSettings,
  PublicUser,
  UserRole,
} from '../types/domain';
import { api } from '../services/api';
import { formatDateTime } from './ui/Primitives';

export function SettingsView({
  user,
  settings,
  users,
  auditLogs,
  theme,
  onToggleTheme,
  onSettingsUpdated,
  onUserUpdated,
  onTeamUpdated,
  onToast,
}: {
  user: PublicUser;
  settings: BusinessSettings;
  users: PublicUser[];
  auditLogs: AuditLog[];
  theme: 'light' | 'dark';
  onToggleTheme: (next: 'light' | 'dark') => void;
  onSettingsUpdated: (s: BusinessSettings) => void;
  onUserUpdated: (u: PublicUser) => void;
  onTeamUpdated: (u: PublicUser) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'business' | 'account' | 'team' | 'audit'>(
    user.permissions.includes('settings:write') ? 'business' : 'account',
  );
  const [bizForm, setBizForm] = useState<BusinessSettings>(settings);
  const [accountName, setAccountName] = useState(user.name);
  const [notifEnabled, setNotifEnabled] = useState(user.notificationsEnabled);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const canWriteSettings = user.permissions.includes('settings:write');
  const canManageUsers = user.permissions.includes('users:manage');
  const canViewAudit = user.permissions.includes('audit:view');

  async function handleSaveBusiness(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings(bizForm);
      onSettingsUpdated(res.settings);
      onToast('success', 'Business settings updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        name: accountName,
        notificationsEnabled: notifEnabled,
        themePreference: theme,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      onToast('success', 'Account preferences updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRoleChange(targetId: string, role: UserRole) {
    try {
      const res = await api.updateUserRole(targetId, role);
      onTeamUpdated(res.user);
      onToast('success', `Updated ${res.user.name}'s role to ${role}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update role.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Settings & Governance
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Configure store profile, tax rules, loyalty policies, staff permissions, and security logs.
        </p>
      </div>

      <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 gap-1">
        {canWriteSettings && (
          <button
            type="button"
            onClick={() => setTab('business')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'business'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Store className="h-3.5 w-3.5" /> Store, Tax & Loyalty
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('account')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
            tab === 'account'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <User className="h-3.5 w-3.5" /> My Profile
        </button>
        {canManageUsers && (
          <button
            type="button"
            onClick={() => setTab('team')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'team'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Shield className="h-3.5 w-3.5" /> Team & Roles
          </button>
        )}
        {canViewAudit && (
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'audit'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Lock className="h-3.5 w-3.5" /> Audit Log ({auditLogs.length})
          </button>
        )}
      </div>

      {tab === 'business' && canWriteSettings && (
        <form
          onSubmit={handleSaveBusiness}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-3xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Business Name</label>
              <input
                type="text"
                value={bizForm.businessName}
                onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Contact Email</label>
              <input
                type="email"
                value={bizForm.email}
                onChange={(e) => setBizForm({ ...bizForm, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Currency Symbol</label>
              <input
                type="text"
                value={bizForm.currencySymbol}
                onChange={(e) => setBizForm({ ...bizForm, currencySymbol: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tax Rate (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="35"
                value={bizForm.taxRatePercent}
                onChange={(e) => setBizForm({ ...bizForm, taxRatePercent: Number(e.target.value) })}
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Discount Approval Threshold (%)
              </label>
              <input
                type="number"
                min="0"
                max="50"
                value={bizForm.manualDiscountApprovalThresholdPercent}
                onChange={(e) =>
                  setBizForm({
                    ...bizForm,
                    manualDiscountApprovalThresholdPercent: Number(e.target.value),
                  })
                }
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={bizForm.loyaltyEnabled}
                  onChange={(e) => setBizForm({ ...bizForm, loyaltyEnabled: e.target.checked })}
                />
                Enable Loyalty Points & Tier Rewards
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Receipt Footer Message</label>
            <input
              type="text"
              value={bizForm.receiptFooter}
              onChange={(e) => setBizForm({ ...bizForm, receiptFooter: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </form>
      )}

      {tab === 'account' && (
        <form
          onSubmit={handleSaveAccount}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Display Name</label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Appearance Theme</label>
              <select
                value={theme}
                onChange={(e) => onToggleTheme(e.target.value as 'light' | 'dark')}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={notifEnabled}
              onChange={(e) => setNotifEnabled(e.target.checked)}
            />
            Receive low-stock & daily sales notifications
          </label>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-semibold">Change Password (Optional)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
              <input
                type="password"
                placeholder="New password (8+ chars)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Update Profile'}
          </button>
        </form>
      )}

      {tab === 'team' && canManageUsers && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-3">Email</th>
                <th className="py-3 px-3">Role</th>
                <th className="py-3 px-4">Last Sign-In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                    {u.name}
                  </td>
                  <td className="py-3 px-3 text-slate-500">{u.email}</td>
                  <td className="py-3 px-3">
                    <select
                      value={u.role}
                      disabled={u.id === user.id}
                      onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                      aria-label={`Role for ${u.name}`}
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs disabled:opacity-50"
                    >
                      <option value="admin">Admin</option>
                      <option value="manager">Manager</option>
                      <option value="cashier">Cashier</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-slate-500">
                    {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-3">Actor</th>
                  <th className="py-3 px-3">Action</th>
                  <th className="py-3 px-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {auditLogs.slice(0, 50).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 font-medium">
                      {log.actorName}{' '}
                      <span className="text-[11px] text-slate-400">({log.actorRole})</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {log.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
