import { useState, useEffect } from 'react';
import { User, ArrowRight } from 'lucide-react';
import { Card, Button } from './ui';
import { getUser, createUser } from '../api';

export default function UserGate({ children, onUser }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    getUser()
      .then((d) => {
        setUser(d.user);
        setLoading(false);
        if (d.user) onUser?.(d.user);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    try {
      const d = await createUser({ displayName: name.trim() });
      setUser(d.user);
      onUser?.(d.user);
    } catch { /* ignore */ }
    setCreating(false);
  };

  if (loading) {
    return (
      <div className="gate-screen">
        <div className="gate-card">
          <div className="gate-spinner" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="gate-screen">
        <Card className="gate-card" pad>
          <div className="gate-logo">
            <div className="gate-logo-icon">
              <User size={32} />
            </div>
          </div>
          <h2 className="gate-title">Welcome to TerraFlow</h2>
          <p className="gate-sub">
            Your workflow engine is ready. Enter your name to get started — everything stays on your machine.
          </p>
          <div className="gate-form">
            <input
              className="input gate-input"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoFocus
              maxLength={40}
            />
            <Button
              variant="primary"
              size="lg"
              icon={ArrowRight}
              onClick={handleCreate}
              disabled={creating || !name.trim()}
            >
              {creating ? 'Setting up…' : 'Continue as Local User'}
            </Button>
          </div>
          <p className="gate-footer">
            No account, no cloud, no tracking. Just you and your machine.
          </p>
        </Card>
      </div>
    );
  }

  return children;
}
