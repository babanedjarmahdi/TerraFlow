import { useState, useEffect } from 'react';
import { FolderTree, Plus, Trash2, Download, Upload, RefreshCw, Edit3, Check, X } from 'lucide-react';
import { Card, Badge, Button, Empty } from '../components/ui';
import { getWorkspaces, createWorkspace, updateWorkspace, deleteWorkspace, switchWorkspace, getWorkspaceStats, backupWorkspace } from '../api';

export default function Workspaces() {
  const [data, setData] = useState({ workspaces: [], active: 'default' });
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editing, setEditing] = useState(null);
  const [editName, setEditName] = useState('');
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(false);

  const refresh = () => getWorkspaces().then(setData).catch(() => {});

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    for (const ws of data.workspaces) {
      getWorkspaceStats(ws.id).then((s) => setStats((prev) => ({ ...prev, [ws.id]: s }))).catch(() => {});
    }
  }, [data.workspaces.length]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setLoading(true);
    try {
      await createWorkspace({ name: newName.trim(), description: newDesc.trim() });
      setNewName(''); setNewDesc(''); setShowNew(false);
      refresh();
    } catch { /* ignore */ }
    setLoading(false);
  };

  const handleSwitch = async (id) => {
    try {
      await switchWorkspace(id);
      localStorage.setItem('tf:workspace', id);
      window.location.reload();
    } catch { /* ignore */ }
  };

  const handleRename = async (id) => {
    if (!editName.trim()) return;
    try {
      await updateWorkspace(id, { name: editName.trim() });
      setEditing(null);
      refresh();
    } catch { /* ignore */ }
  };

  const handleDelete = async (ws) => {
    if (!confirm(`Delete workspace "${ws.name}"? This cannot be undone.`)) return;
    try {
      await deleteWorkspace(ws.id);
      refresh();
    } catch { /* ignore */ }
  };

  const handleBackup = async (ws) => {
    try {
      const result = await backupWorkspace(ws.id);
      alert(`Backup created: ${result.name} (${Math.round(result.size / 1024)}KB)`);
    } catch (e) {
      alert(`Backup failed: ${e.message}`);
    }
  };

  return (
    <div className="page">
      <section className="hero" style={{ paddingBottom: 16 }}>
        <span className="hero-eyebrow"><FolderTree size={14} /> Workspaces</span>
        <h1 className="hero-title">Workspaces</h1>
        <p className="hero-sub">
          Workspaces organize your workflows, templates, jobs and settings. Each workspace is a self-contained unit with its own data. Backup and restore individual workspaces.
        </p>
        <div className="hero-actions">
          <Button variant="primary" size="lg" icon={Plus} onClick={() => setShowNew(true)}>New workspace</Button>
        </div>
      </section>

      {showNew && (
        <Card pad className="mb-24">
          <h3 className="card-title">Create workspace</h3>
          <div className="flex-col gap-12 mt-12">
            <input className="input" placeholder="Workspace name" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && handleCreate()} />
            <input className="input" placeholder="Description (optional)" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
            <div className="flex gap-8">
              <Button variant="primary" size="sm" onClick={handleCreate} disabled={loading || !newName.trim()}>Create</Button>
              <Button variant="ghost" size="sm" onClick={() => { setShowNew(false); setNewName(''); setNewDesc(''); }}>Cancel</Button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid cols-2">
        {data.workspaces.map((ws) => {
          const isActive = ws.id === data.active;
          const s = stats[ws.id] || {};
          return (
            <Card key={ws.id} pad className={isActive ? 'ws-card-active' : ''}>
              <div className="flex between" style={{ alignItems: 'flex-start' }}>
                <div className="flex-col" style={{ flex: 1 }}>
                  <div className="flex gap-8" style={{ alignItems: 'center' }}>
                    <FolderTree size={16} style={{ color: isActive ? 'var(--accent)' : 'var(--text-3)' }} />
                    {editing === ws.id ? (
                      <div className="flex gap-4" style={{ alignItems: 'center' }}>
                        <input className="input" style={{ width: 200 }} value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleRename(ws.id)} autoFocus />
                        <button className="icon-btn" onClick={() => handleRename(ws.id)}><Check size={14} /></button>
                        <button className="icon-btn" onClick={() => setEditing(null)}><X size={14} /></button>
                      </div>
                    ) : (
                      <b style={{ fontSize: 15 }}>{ws.name}</b>
                    )}
                    {isActive && <Badge tone="ok">Active</Badge>}
                    {ws.id === 'default' && <Badge>Default</Badge>}
                  </div>
                  {ws.description && <p className="muted text-sm mt-4">{ws.description}</p>}
                  <div className="flex gap-16 mt-8" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    <span>{s.jobs ?? 0} jobs</span>
                    <span>{s.workflows ?? 0} workflows</span>
                    <span>{s.watchers ?? 0} watchers</span>
                    <span>Created {new Date(ws.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="flex gap-4">
                  {!isActive && (
                    <Button variant="primary" size="sm" onClick={() => handleSwitch(ws.id)}>Switch</Button>
                  )}
                  <button className="icon-btn" title="Rename" onClick={() => { setEditing(ws.id); setEditName(ws.name); }}><Edit3 size={14} /></button>
                  <button className="icon-btn" title="Backup" onClick={() => handleBackup(ws)}><Download size={14} /></button>
                  {ws.id !== 'default' && (
                    <button className="icon-btn" title="Delete" onClick={() => handleDelete(ws)} style={{ color: 'var(--error)' }}><Trash2 size={14} /></button>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {data.workspaces.length === 0 && (
        <Empty icon={FolderTree} title="No workspaces" text="Create your first workspace to organize workflows, templates and jobs." />
      )}
    </div>
  );
}
