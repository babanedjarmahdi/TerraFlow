import { useState, useEffect } from 'react';
import { Puzzle, Plus, Trash2, Power, PowerOff, FolderOpen, RefreshCw, ExternalLink, Check, X, AlertCircle } from 'lucide-react';
import { Card, Badge, Button, Empty } from '../components/ui';
import { getPlugins, getPluginDetail, installPlugin, uninstallPlugin, enablePlugin, disablePlugin, scanPlugins } from '../api';

const TYPE_COLORS = { input: 'info', output: 'ok', ai: 'warn', workflow: 'muted' };
const TYPE_LABELS = { input: 'Input', output: 'Output', ai: 'AI', workflow: 'Workflow' };

export default function Plugins() {
  const [plugins, setPlugins] = useState([]);
  const [available, setAvailable] = useState([]);
  const [detail, setDetail] = useState(null);
  const [installPath, setInstallPath] = useState('');
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);

  const refresh = () => getPlugins().then((d) => setPlugins(d.plugins || [])).catch(() => {});
  useEffect(() => { refresh(); }, []);

  const handleScan = async () => {
    setScanning(true);
    try {
      const result = await scanPlugins();
      setAvailable(result.available || []);
    } catch { /* ignore */ }
    setScanning(false);
  };

  const handleInstall = async (path) => {
    setLoading(true);
    try {
      await installPlugin(path || installPath);
      setInstallPath('');
      refresh();
      handleScan();
    } catch (e) {
      alert(`Install failed: ${e.message}`);
    }
    setLoading(false);
  };

  const handleUninstall = async (id) => {
    if (!confirm(`Uninstall plugin "${id}"? This removes it from the registry.`)) return;
    try {
      await uninstallPlugin(id);
      if (detail?.id === id) setDetail(null);
      refresh();
    } catch { /* ignore */ }
  };

  const handleToggle = async (plugin) => {
    try {
      if (plugin.enabled && plugin.source !== 'builtin') {
        await disablePlugin(plugin.id);
      } else if (!plugin.enabled) {
        await enablePlugin(plugin.id);
      }
      refresh();
    } catch { /* ignore */ }
  };

  const showDetail = async (id) => {
    try {
      const info = await getPluginDetail(id);
      setDetail(info);
    } catch { /* ignore */ }
  };

  const builtin = plugins.filter((p) => p.source === 'builtin');
  const external = plugins.filter((p) => p.source !== 'builtin');

  return (
    <div className="page">
      <section className="hero" style={{ paddingBottom: 16 }}>
        <span className="hero-eyebrow"><Puzzle size={14} /> Plugins</span>
        <h1 className="hero-title">Plugins</h1>
        <p className="hero-sub">
          Plugins extend TerraFlow with custom input adapters, output targets, AI providers, and workflow steps. Built-in plugins are always available; install external plugins from local directories.
        </p>
        <div className="hero-actions">
          <Button variant="primary" size="lg" icon={RefreshCw} onClick={handleScan} disabled={scanning}>
            {scanning ? 'Scanning…' : 'Scan for plugins'}
          </Button>
        </div>
      </section>

      {/* Install from path */}
      <Card pad className="mb-24">
        <h3 className="card-title">Install plugin</h3>
        <p className="muted text-sm mb-8">Enter the path to a plugin directory containing a <code>manifest.json</code>.</p>
        <div className="flex gap-8">
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="/path/to/plugin/directory"
            value={installPath}
            onChange={(e) => setInstallPath(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && installPath.trim() && handleInstall()}
          />
          <Button variant="primary" size="sm" icon={Plus} onClick={() => handleInstall()} disabled={loading || !installPath.trim()}>
            Install
          </Button>
        </div>
      </Card>

      {/* Discovered but not installed */}
      {available.filter((a) => !a.installed).length > 0 && (
        <Card pad className="mb-24">
          <h3 className="card-title">Available in plugin directory</h3>
          <div className="flex-col gap-8 mt-8">
            {available.filter((a) => !a.installed).map((a) => (
              <div key={a.id} className="flex between" style={{ alignItems: 'center' }}>
                <div className="flex gap-8" style={{ alignItems: 'center' }}>
                  <Badge tone={TYPE_COLORS[a.type] || 'muted'}>{TYPE_LABELS[a.type] || a.type}</Badge>
                  <div>
                    <b>{a.name || a.id}</b>
                    <span className="muted text-sm" style={{ marginLeft: 8 }}>v{a.version}</span>
                  </div>
                </div>
                <Button variant="primary" size="sm" icon={Plus} onClick={() => handleInstall(a.path)} disabled={loading}>
                  Install
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* External plugins */}
      {external.length > 0 && (
        <div className="mb-24">
          <h3 className="section-title mb-8">Installed plugins</h3>
          <div className="grid cols-2">
            {external.map((p) => (
              <Card key={p.id} pad>
                <div className="flex between" style={{ alignItems: 'flex-start' }}>
                  <div className="flex-col" style={{ flex: 1 }}>
                    <div className="flex gap-8" style={{ alignItems: 'center' }}>
                      <Puzzle size={16} style={{ color: 'var(--accent)' }} />
                      <b>{p.name || p.id}</b>
                      <Badge tone={TYPE_COLORS[p.type] || 'muted'}>{TYPE_LABELS[p.type] || p.type}</Badge>
                      {p.enabled ? <Badge tone="ok">Enabled</Badge> : <Badge tone="muted">Disabled</Badge>}
                    </div>
                    {p.description && <p className="muted text-sm mt-4">{p.description}</p>}
                    <div className="flex gap-12 mt-8" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      <span>v{p.version}</span>
                      {p.author && <span>by {p.author}</span>}
                      {p.installedAt && <span>Installed {new Date(p.installedAt).toLocaleDateString()}</span>}
                    </div>
                  </div>
                  <div className="flex gap-4">
                    {p.source !== 'builtin' && (
                      <>
                        <button className="icon-btn" title={p.enabled ? 'Disable' : 'Enable'} onClick={() => handleToggle(p)}>
                          {p.enabled ? <PowerOff size={14} /> : <Power size={14} />}
                        </button>
                        <button className="icon-btn" title="Uninstall" onClick={() => handleUninstall(p.id)} style={{ color: 'var(--error)' }}>
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Built-in plugins */}
      <div>
        <h3 className="section-title mb-8">Built-in plugins</h3>
        <div className="grid cols-2">
          {builtin.map((p) => (
            <Card key={p.id} pad onClick={() => showDetail(p.id)} style={{ cursor: 'pointer' }}>
              <div className="flex gap-8" style={{ alignItems: 'center' }}>
                <Puzzle size={16} style={{ color: 'var(--text-3)' }} />
                <b>{p.name || p.id}</b>
                <Badge tone={TYPE_COLORS[p.type] || 'muted'}>{TYPE_LABELS[p.type] || p.type}</Badge>
                <Badge tone="ok">Built-in</Badge>
              </div>
              {p.description && <p className="muted text-sm mt-4">{p.description}</p>}
              <div className="flex gap-12 mt-8" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                <span>v{p.version}</span>
                {p.contract?.length > 0 && <span>methods: {p.contract.join(', ')}</span>}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {plugins.length === 0 && (
        <Empty icon={Puzzle} title="No plugins" text="No plugins are currently registered. Install an external plugin or check the built-in plugins above." />
      )}

      {/* Detail drawer */}
      {detail && (
        <div className="plugin-detail-overlay" onClick={() => setDetail(null)}>
          <Card pad className="plugin-detail-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="flex between mb-12">
              <h3>{detail.name || detail.id}</h3>
              <button className="icon-btn" onClick={() => setDetail(null)}><X size={16} /></button>
            </div>
            <div className="flex-col gap-8">
              <div className="flex gap-8">
                <Badge tone={TYPE_COLORS[detail.type] || 'muted'}>{TYPE_LABELS[detail.type] || detail.type}</Badge>
                <span className="text-sm muted">v{detail.version}</span>
                {detail.author && <span className="text-sm muted">by {detail.author}</span>}
              </div>
              {detail.description && <p className="text-sm">{detail.description}</p>}
              {detail.contract?.length > 0 && (
                <div>
                  <span className="text-sm muted">Contract methods:</span>
                  <div className="flex gap-4 mt-4">
                    {detail.contract.map((m) => <Badge key={m} tone="info">{m}</Badge>)}
                  </div>
                </div>
              )}
              {detail.path && (
                <div className="text-sm muted flex gap-4" style={{ alignItems: 'center' }}>
                  <FolderOpen size={12} /> {detail.path}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
