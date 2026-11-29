import { useNavigate } from 'react-router-dom';
import { Eye, FolderTree, Layers, RefreshCw, ShieldAlert, ArrowLeft, Download, CheckCircle2, Link2 } from 'lucide-react';
import { Card, Button, Badge, Dot } from '../components/ui';
import { DESKTOP_DOWNLOAD_URL, WATCHER_ENABLED } from '../env';

const FEATURES = [
  { icon: FolderTree, title: 'Watch a folder or file', text: 'Point at any folder (e.g. a GOOGLE EARTH export) or a single file, with a debounce so bursts of changes run as one batch.' },
  { icon: Layers, title: 'Run your workflow stages', text: 'On every change the watched input runs its own stages — extract, AI analysis, database sync, fill or modify a workbook.' },
  { icon: RefreshCw, title: 'Apply automatically', text: 'Auto-apply updates the destination, or review each batch first. Run-on-startup resumes watchers after a restart.' },
];

const INSTALL = [
  { n: '01', title: 'Download TerraFlow Desktop', text: 'One small zip with everything inside — installer, engine and dashboard. No accounts, no terminal, no admin rights.' },
  { n: '02', title: 'Run the one-click installer', text: 'Unzip and double-click Install-TerraFlow.cmd. It prepares Node.js (internet needed once), installs to your user folder, adds a desktop icon and starts at login.' },
  { n: '03', title: 'This page becomes the dashboard', text: 'The site and the desktop engine connect automatically — the landing page is replaced by the full Watch workflows dashboard. Same URL, no ports.' },
];

const PREVIEW = [
  'Watched folders & files — folder or single-file watchers with a debounce',
  'Sync now / start / stop per watcher, plus run-on-startup after a reboot',
  'Per-watcher stages: Extract → AI analysis → Database sync → Excel fill (auto-apply or review)',
  'Path picker that reads your own disks (no manual typing)',
];

const LIMITS = [
  { title: 'Continuous background execution', text: 'A watcher must stay alive in the background for hours or days. A website tab is paused, throttled or closed by the browser.' },
  { title: 'Direct access to your machine', text: 'Watching needs read/write access to local folders and disks — exactly what browsers refuse to grant to sites from the internet.' },
  { title: 'Running local processes', text: 'The engine spawns native processes and keeps files open. A hosted web page cannot do that in the browser sandbox.' },
  { title: 'Your files stay local', text: 'Nothing leaves your machine: watch paths, workbooks and data are processed on your own disk — the web version has nowhere to put them.' },
];

export default function WatcherLanding({ checking = false, onRecheck }) {
  const nav = useNavigate();

  return (
    <div className="page">
      <section className="hero">
        <span className="hero-eyebrow"><Dot tone="warn" /> Watch workflows</span>
        <h1 className="hero-title">Automate from folders & files that live on this PC.</h1>
        <p className="hero-sub">
          Watch workflows slice the gap between your disk and your pipeline. TerraFlow Desktop watches a folder or
          file in the background, runs its import stages and fills Excel — automatically, and entirely on your machine.
        </p>
        <div className="hero-actions">
          <a className="btn primary lg" href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">
            <Download /> Download TerraFlow Desktop
          </a>
          <Button variant="ghost" size="lg" icon={RefreshCw} disabled={checking} onClick={onRecheck}>
            {checking ? 'Connecting…' : 'Check connection'}
          </Button>
          <Button variant="ghost" size="lg" icon={ArrowLeft} onClick={() => nav('/')}>Back to dashboard</Button>
        </div>
        <div className="hero-meta">
          <div className="m"><b>27.9 MB</b>Setup.exe</div>
          <div className="m"><b>Win 10/11</b>No admin needed</div>
          <div className="m"><b>One click</b>Install &amp; run</div>
          <div className="m"><b>Local</b>Files never upload</div>
        </div>
        {!WATCHER_ENABLED && (
          <div className="flex mt-8" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Dot tone={checking ? 'info' : 'err'} />
            <span className="muted text-sm">
              {checking
                ? 'Looking for a local TerraFlow engine on this machine…'
                : 'No local engine detected yet — install TerraFlow Desktop and this page becomes the full watchdog dashboard.'}
            </span>
          </div>
        )}
      </section>

      <div className="grid cols-3 gap-16 mt-24">
        {FEATURES.map((f) => (
          <Card key={f.title} className="pad hoverable">
            <div className="icon-tile" style={{ background: 'rgba(59,130,246,.12)', marginBottom: 14 }}>
              <f.icon size={20} style={{ color: 'var(--accent)' }} />
            </div>
            <h3 className="card-title">{f.title}</h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>{f.text}</p>
          </Card>
        ))}
      </div>

      <Card className="pad mt-24" title="From download to dashboard in 3 steps" sub="The desktop engine is a per-user app — nothing is installed system-wide or needs admin rights.">
        <div className="grid cols-3 gap-16">
          {INSTALL.map((s) => (
            <div key={s.title} className="feature-row" style={{ borderBottom: 'none' }}>
              <div className="icon-tile" style={{ background: 'rgba(59,130,246,.12)', minWidth: 40 }}>
                <span style={{ color: 'var(--accent)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{s.n}</span>
              </div>
              <div>
                <b style={{ fontSize: 13.5 }}>{s.title}</b>
                <p className="card-sub mt-8" style={{ marginBottom: 0 }}>{s.text}</p>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid cols-2 gap-16 mt-24">
        <Card className="pad" title="What you'll get on this page" sub="Once the engine is connected, the Watch workflows dashboard shows:">
          <div className="flex-col gap-12">
            {PREVIEW.map((p) => (
              <div key={p} className="flex gap-8" style={{ alignItems: 'flex-start' }}>
                <CheckCircle2 size={16} style={{ color: 'var(--ok)', flexShrink: 0, marginTop: 2 }} />
                <span className="text-sm" style={{ color: 'var(--text-2)', lineHeight: 1.55 }}>{p}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="pad" title="Why it isn't on the web version" sub="Watch workflows need permissions a website can never have — so they ship in the desktop engine instead.">
          <div className="flex-col gap-12">
            {LIMITS.map((l) => (
              <div key={l.title} className="flex gap-8" style={{ alignItems: 'flex-start' }}>
                <ShieldAlert size={16} style={{ color: 'var(--warn)', flexShrink: 0, marginTop: 2 }} />
                <div>
                  <b style={{ fontSize: 13 }}>{l.title}</b>
                  <p className="card-sub" style={{ marginTop: 3, marginBottom: 0 }}>{l.text}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="pad mt-24">
        <div className="flex gap-16" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="icon-tile" style={{ background: 'rgba(16,185,129,.12)' }}>
            <Eye size={24} style={{ color: 'var(--ok)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h3 className="card-title" style={{ fontSize: 16 }}>Set it up once, then it just watches</h3>
            <p className="card-sub" style={{ marginBottom: 0 }}>
              Download TerraFlow Desktop, run it, and come back here — the dashboard replaces this page and everything
              (watchers, jobs, Excel) stays on your PC.
            </p>
          </div>
          <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
            <a className="btn primary" href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">
              <Download /> Download TerraFlow Desktop
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
}