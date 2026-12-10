'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, Fragment, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  IconUser, IconLogout, IconDashboard, IconUsers, IconBan, IconBuilding, IconCalendar,
  IconChart, IconReceipt, IconBanknote, IconTicket, IconClipboard, IconStore, IconChevronLeft, IconChevronsLeft,
} from './icons';
import type { BranchSettings } from '../app/admin/branches/page';
import { IconSettings } from './SettingsIcon';
import BackupReminder from './BackupReminder';

function loadBranchSettings(): Record<string, BranchSettings> {
  try { return JSON.parse(localStorage.getItem('branch_settings') || '{}'); } catch { return {}; }
}

// Fallback hardcoded themes for branches that haven't been customized yet
const FALLBACK_THEMES: Record<string, string> = {
  HERO:   '#c0392b',
  STELLA: '#1b4332',
  DOIS:   '#b8540a',
};
const DEFAULT_COLOR = '#1b4332';

function getThemeColor(branch: string | null, settings: Record<string, BranchSettings>): string {
  if (!branch) return DEFAULT_COLOR;
  const key = branch.toUpperCase();
  return settings[key]?.color ?? FALLBACK_THEMES[key] ?? DEFAULT_COLOR;
}

function getThemeImage(branch: string | null, settings: Record<string, BranchSettings>): string {
  if (!branch) return '';
  return settings[branch.toUpperCase()]?.image ?? '';
}

// `group` decides where the thin dividers go in the sidebar.
const ADMIN_LINKS = [
  { group: 0, to: '/admin',             label: 'Dashboard',      icon: <IconDashboard size={19} /> },
  { group: 1, to: '/admin/customers',   label: 'Customers',      icon: <IconUsers size={19} /> },
  { group: 1, to: '/admin/block',       label: 'Block Medrep',   icon: <IconBan size={19} /> },
  { group: 1, to: '/admin/companies',   label: 'Companies',      icon: <IconBuilding size={19} /> },
  { group: 2, to: '/admin/daily',       label: 'Daily Sales',    icon: <IconCalendar size={19} /> },
  { group: 2, to: '/admin/monthly',     label: 'Sales Reports',  icon: <IconChart size={19} /> },
  { group: 2, to: '/admin/receivables', label: 'Receivables',    icon: <IconReceipt size={19} /> },
  { group: 2, to: '/admin/cashout',     label: 'Cashout Report', icon: <IconBanknote size={19} /> },
  { group: 2, to: '/admin/vouchers',    label: 'Vouchers',       icon: <IconTicket size={19} /> },
  { group: 3, to: '/admin/users',       label: 'Users',          icon: <IconUser size={19} /> },
  { group: 3, to: '/admin/tracking',    label: 'Audit Log',      icon: <IconClipboard size={19} /> },
  { group: 3, to: '/admin/branches',    label: 'Branches',       icon: <IconStore size={19} /> },
  { group: 3, to: '/admin/settings',    label: 'Settings',       icon: <IconSettings size={19} /> },
];

const CASHIER_LINKS = [
  { group: 0, to: '/staff',          label: 'Daily Transaction', icon: <IconDashboard size={19} /> },
  { group: 0, to: '/staff/vouchers', label: 'Vouchers',          icon: <IconTicket size={19} /> },
];

export default function Layout({ children, sidebarStatus }: { children: ReactNode; sidebarStatus?: ReactNode }) {
  const { username, role, branch, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const links = role === 'admin' ? ADMIN_LINKS : CASHIER_LINKS;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [branchSettings, setBranchSettings] = useState<Record<string, BranchSettings>>({});

  // Load settings and re-apply whenever they change (e.g. after saving from branches page)
  useEffect(() => {
    setBranchSettings(loadBranchSettings());
    const handler = () => setBranchSettings(loadBranchSettings());
    window.addEventListener('branch_settings_changed', handler);
    return () => window.removeEventListener('branch_settings_changed', handler);
  }, []);

  // Remember whether the sidebar was collapsed
  useEffect(() => {
    try { setCollapsed(localStorage.getItem('sidebar_collapsed') === '1'); } catch { /* ignore */ }
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem('sidebar_collapsed', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  async function handleLogout() {
    await logout();
    router.push('/login');
  }

  const color = getThemeColor(branch, branchSettings);
  const image = getThemeImage(branch, branchSettings);

  return (
    <div
      className={'app-shell' + (collapsed ? ' collapsed' : '')}
      style={{
        ['--sidebar-bg' as any]: color + '22',
        ['--sidebar-bg-dark' as any]: color,
        ['--sidebar-accent' as any]: color,
        ['--brand-primary' as any]: color,
        ['--sidebar-solid' as any]: color + 'ee',
      }}
    >
      <div className="mobile-topbar" style={{ background: color }}>
        <button className="hamburger-btn" onClick={() => setMobileOpen((v) => !v)} aria-label="Toggle menu">
          <span /><span /><span />
        </button>
        <div className="mobile-brand">
          <div style={{
            width: 26, height: 26, borderRadius: 7, overflow: 'hidden',
            background: 'rgba(255,255,255,0.2)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            {image
              ? <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <span style={{ color: '#fff', fontWeight: 800, fontSize: 13 }}>{(branch || 'M').charAt(0)}</span>
            }
          </div>
          <strong>MEDREP</strong> {branch || '—'}
        </div>
      </div>

      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}

      <nav className={'sidebar' + (mobileOpen ? ' open' : '')} aria-label="Main">
        <button
          type="button"
          className="sidebar-toggle"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <IconChevronLeft size={14} />
        </button>

        <div className="sidebar-brand">
          <div className="brand-logo">
            {image
              ? <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <span style={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>{(branch || 'M').charAt(0)}</span>
            }
          </div>
          <span className="brand-text">
            <strong>MEDREP</strong>
            <span>{branch || '—'}</span>
          </span>
        </div>

        <div className="nav-list">
          {links.map((l, i) => {
            const isActive = l.to === '/admin' || l.to === '/staff' ? pathname === l.to : pathname.startsWith(l.to);
            const newGroup = i > 0 && links[i - 1].group !== l.group;
            return (
              <Fragment key={l.to}>
                {newGroup && <div className="nav-sep" />}
                <Link
                  href={l.to}
                  className={'nav-link' + (isActive ? ' active' : '')}
                  data-label={l.label}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="nav-icon">{l.icon}</span>
                  <span className="nav-label">{l.label}</span>
                </Link>
              </Fragment>
            );
          })}
        </div>

        <button
          type="button"
          className="sidebar-collapse"
          onClick={toggleCollapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <IconChevronsLeft size={16} />
          <span className="nav-label">Collapse sidebar</span>
        </button>

        <div className="sidebar-user bottom">
          <span className="user-avatar" aria-hidden="true">
            <IconUser size={17} />
          </span>
          <span className="user-text">
            <strong>{username}{sidebarStatus}</strong>
            <span className="user-role-badge">{role}</span>
          </span>
          <button className="logout-icon-btn" onClick={handleLogout} title="Log out" aria-label="Log out">
            <IconLogout />
          </button>
        </div>
      </nav>
      <main className="main">
        <BackupReminder />
        {children}
      </main>
    </div>
  );
}