import { useState, useEffect, useRef } from 'react';
import { LayoutDashboard, UploadCloud, Workflow, Sparkles, FileSpreadsheet, Eye, Settings, TerminalSquare, Info, Bell, Search, ChevronDown, FolderTree, Puzzle } from 'lucide-react';
import Logo from './Logo';
import { Dot } from './ui';
import { getWorkspaces, switchWorkspace } from '../api';

export const NAV = [
  { id: '/', label: 'Dashboard', icon: LayoutDashboard },
  { id: '/workflows', label: 'Workflows', icon: Workflow },
  { id: '/import', label: 'Import workflow', icon: UploadCloud },
  { id: '/watchers', label: 'Watch workflows', icon: Eye },
  { id: '/ai', label: 'AI Configuration', icon: Sparkles, pro: true },
  { id: '/templates', label: 'Templates', icon: FileSpreadsheet, pro: true },
];
export const NAV_BOTTOM = [
  { id: '/workspaces', label: 'Workspaces', icon: FolderTree },
  { id: '/plugins', label: 'Plugins', icon: Puzzle, pro: true },
  { id: '/settings', label: 'Settings', icon: Settings, pro: true },
  { id: '/logs', label: 'Logs', icon: TerminalSquare, pro: true },
  { id: '/about', label: 'About', icon: Info },
];

function WorkspaceSwitcher({ go }) {
  const [open, setOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState([]);
  const [active, setActive] = useState(() => localStorage.getItem('tf:workspace') || 'default');
  const ref = useRef(null);

  useEffect(() => {
    getWorkspaces().then((d) => { setWorkspaces(d.workspaces || []); if (d.active) { setActive(d.active); localStorage.setItem('tf:workspace', d.active); } }).catch(() => {});
  }, []);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const current = workspaces.find((w) => w.id === active) || { name: 'Default', id: 'default' };

  const switchTo = async (id) => {
    try {
      await switchWorkspace(id);
      setActive(id);
      localStorage.setItem('tf:workspace', id);
      setOpen(false);
      window.location.reload();
    } catch { /* ignore */ }
  };

  return (
    <div className="ws-switcher" ref={ref}>
      <button className="ws-switcher-btn" onClick={() => setOpen(!open)}>
        <FolderTree size={14} />
        <span className="ws-switcher-name">{current.name}</span>
        <ChevronDown size={12} className={open ? 'rotated' : ''} />
      </button>
      {open && (
        <div className="ws-switcher-dropdown">
          {workspaces.map((w) => (
            <div key={w.id} className={`ws-switcher-item ${w.id === active ? 'active' : ''}`} onClick={() => switchTo(w.id)}>
              <span className="ws-dot" style={{ background: w.id === active ? 'var(--accent)' : 'var(--text-3)' }} />
              <span>{w.name}</span>
              {w.id === 'default' && <span className="ws-badge">Default</span>}
            </div>
          ))}
          <div className="ws-switcher-divider" />
          <div className="ws-switcher-item manage" onClick={() => { setOpen(false); go('/workspaces'); }}>
            <span>Manage workspaces…</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ route, go, mode, setMode, user }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo size={30} />
        <div>
          <div className="brand-name">TerraFlow</div>
          <div className="brand-sub">Engine</div>
        </div>
      </div>

      <WorkspaceSwitcher go={go} />

      {NAV.filter((n) => mode === 'pro' || !n.pro).map((n) => {
        const Icon = n.icon;
        return (
          <div key={n.id} className={`nav-item ${route === n.id ? 'active' : ''}`} onClick={() => go(n.id)}>
            <Icon />
            <span>{n.label}</span>
            {n.pro && <span className="pro-tag">PRO</span>}
          </div>
        );
      })}

      <div className="spacer" />

      {user && (
        <div className="sidebar-user" onClick={() => go('/settings')}>
          <div className="avatar avatar-sm">{user.initials || 'U'}</div>
          <span className="sidebar-user-name">{user.displayName}</span>
        </div>
      )}

      <div className="mode-switch">
        <button className={mode === 'basic' ? 'on' : ''} onClick={() => setMode('basic')}>Basic</button>
        <button className={mode === 'pro' ? 'on' : ''} onClick={() => setMode('pro')}>Professional</button>
      </div>

      {NAV_BOTTOM.filter((n) => mode === 'pro' || !n.pro).map((n) => {
        const Icon = n.icon;
        return (
          <div key={n.id} className={`nav-item ${route === n.id ? 'active' : ''}`} onClick={() => go(n.id)}>
            <Icon />
            <span>{n.label}</span>
            {n.pro && <span className="pro-tag">PRO</span>}
          </div>
        );
      })}
    </aside>
  );
}

export function TopBar({ route, provider, connected, user }) {
  return (
    <header className="topbar">
      <span className="crumb">
        TerraFlow <span style={{ margin: '0 4px' }}>/</span> <b>{route === '/' ? 'Dashboard' : routeLabel(route)}</b>
      </span>
      <div className="grow" />
      {connected === false && <span className="chip"><Dot tone="err" /> Reconnecting…</span>}
      {provider && <span className="chip"><Dot /> AI engine</span>}
      <button className="icon-btn" title="Search"><Search /></button>
      <button className="icon-btn" title="Notifications"><Bell /><span className="ping" /></button>
      <div className="flex gap-8">
        <div className="avatar" title={user?.displayName || 'Local User'}>{user?.initials || 'U'}</div>
        <ChevronDown size={14} style={{ color: 'var(--text-3)' }} />
      </div>
    </header>
  );
}

function routeLabel(r) {
  const all = [...NAV, ...NAV_BOTTOM];
  const n = all.find((x) => x.id === r);
  return n ? n.label : '…';
}

export function StatusBar({ msg, running, connected }) {
  return (
    <footer className="statusbar">
      <Dot tone={running ? 'info' : 'ok'} />
      <span className="live">{msg}</span>
      <span className="nowrap">v0.7.4 · {connected ? 'SSE connected' : 'SSE offline'}</span>
    </footer>
  );
}
