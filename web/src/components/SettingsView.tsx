import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { AppConfig, SourceProviderConfig, SourcesFileConfig, SystemHealth } from '../types';

interface SettingsViewProps {
  health: SystemHealth | null;
  onSaved: () => void;
}

export function SettingsView({ health, onSaved }: SettingsViewProps) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [sources, setSources] = useState<SourcesFileConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingTmdb, setTestingTmdb] = useState(false);
  const [tmdbTestMsg, setTmdbTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then((res) => {
      setConfig(res.config);
      setSources(res.sources);
    });
  }, []);

  if (!config || !sources) {
    return <div className="empty-state">Loading local settings…</div>;
  }

  function updateProvider(index: number, patch: Partial<SourceProviderConfig>) {
    setSources((prev) => {
      if (!prev) return prev;
      const next = [...prev.providers];
      next[index] = { ...next[index], ...patch };
      return { providers: next };
    });
  }

  function addCustomProvider() {
    setSources((prev) => {
      if (!prev) return prev;
      return {
        providers: [
          ...prev.providers,
          {
            id: `custom-${Date.now()}`,
            name: 'Custom Provider',
            type: 'http-json',
            enabled: true,
            endpoint: 'http://127.0.0.1:9000/api/search?q={query}&year={year}&tmdbId={tmdbId}'
          }
        ]
      };
    });
  }

  function removeProvider(index: number) {
    setSources((prev) => {
      if (!prev) return prev;
      return { providers: prev.providers.filter((_, i) => i !== index) };
    });
  }

  async function handleTestTmdb() {
    if (!config) return;
    setTestingTmdb(true);
    setTmdbTestMsg(null);
    try {
      const res = await api.testTmdb(config.tmdb.apiKey);
      setTmdbTestMsg({ ok: res.ok, text: res.message });
    } catch (err) {
      setTmdbTestMsg({ ok: false, text: err instanceof Error ? err.message : 'Test failed' });
    } finally {
      setTestingTmdb(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !sources) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      await api.saveSettings({ config, sources });
      setStatusMsg('Saved to local private config (config.local.json / sources.local.json — excluded from Git).');
      onSaved();
    } catch (err) {
      setStatusMsg(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">Local Settings</h2>
          <span className="section-meta">
            All keys, paths, and custom providers stay in gitignored local config files
          </span>
        </div>
      </div>

      {health && (
        <div className={`notice-bar ${health.jellyfin.authenticated && health.drive.ok ? '' : 'warn'}`}>
          <span>
            Jellyfin: {health.jellyfin.message} | Google Drive: {health.drive.message}
          </span>
        </div>
      )}

      {statusMsg && <div className="notice-bar">{statusMsg}</div>}

      <form className="settings-grid" onSubmit={handleSave}>
        <div className="settings-card">
          <h3>Jellyfin Media Server</h3>
          <div className="form-stack">
            <div className="field-row">
              <div className="field">
                <label>Jellyfin URL</label>
                <input
                  className="text-input"
                  value={config.jellyfin.url}
                  onChange={(e) => setConfig({ ...config, jellyfin: { ...config.jellyfin, url: e.target.value } })}
                  placeholder="http://127.0.0.1:8096"
                />
              </div>
              <div className="field">
                <label>Target Library Name</label>
                <input
                  className="text-input"
                  value={config.jellyfin.libraryName}
                  onChange={(e) =>
                    setConfig({ ...config, jellyfin: { ...config.jellyfin, libraryName: e.target.value } })
                  }
                  placeholder="Drive 4K"
                />
              </div>
            </div>
            <div className="field">
              <label>Jellyfin API Key</label>
              <input
                className="text-input"
                type="password"
                value={config.jellyfin.apiKey}
                onChange={(e) => setConfig({ ...config, jellyfin: { ...config.jellyfin, apiKey: e.target.value } })}
                placeholder="Create under Jellyfin Dashboard → Advanced → API Keys"
              />
            </div>
          </div>
        </div>

        <div className="settings-card">
          <h3>TMDB Metadata &amp; Posters</h3>
          <div className="form-stack">
            <div className="field">
              <label>TMDB API Key (v3) or Read Access Token (v4) (Optional)</label>
              <div className="input-with-btn">
                <input
                  className="text-input"
                  type="password"
                  value={config.tmdb.apiKey}
                  onChange={(e) => setConfig({ ...config, tmdb: { ...config.tmdb, apiKey: e.target.value } })}
                  placeholder="Leave blank to use the built-in demo catalog"
                />
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ flexShrink: 0 }}
                  disabled={testingTmdb}
                  onClick={handleTestTmdb}
                >
                  {testingTmdb ? 'Testing…' : 'Test Connection'}
                </button>
              </div>
              {tmdbTestMsg && (
                <span
                  className="field-help"
                  style={{ color: tmdbTestMsg.ok ? 'var(--status-live)' : 'var(--status-warn)' }}
                >
                  {tmdbTestMsg.text}
                </span>
              )}
              <span className="field-help">
                Free personal developer keys are available at themoviedb.org. Both v3 keys and v4 Bearer tokens are supported.
              </span>
            </div>
          </div>
        </div>

        <div className="settings-card">
          <h3>Watched Inbox Auto-Ingest</h3>
          <div className="form-stack">
            <div className="field-row">
              <div className="field">
                <label>Inbox Directory</label>
                <input
                  className="text-input"
                  value={config.inbox.dir}
                  onChange={(e) => setConfig({ ...config, inbox: { ...config.inbox, dir: e.target.value } })}
                  placeholder="./Inbox"
                />
              </div>
              <div className="field">
                <label>Poll Interval (Seconds)</label>
                <input
                  className="text-input tabular"
                  type="number"
                  min={5}
                  max={300}
                  value={config.inbox.pollIntervalSec}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      inbox: { ...config.inbox, pollIntervalSec: Math.max(5, Number(e.target.value) || 15) }
                    })
                  }
                />
              </div>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.inbox.enabled}
                onChange={(e) => setConfig({ ...config, inbox: { ...config.inbox, enabled: e.target.checked } })}
              />
              <span>Enable watched Inbox folder monitoring</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.inbox.autoIngest}
                disabled={!config.inbox.enabled}
                onChange={(e) => setConfig({ ...config, inbox: { ...config.inbox, autoIngest: e.target.checked } })}
              />
              <span>Automatically copy settled subtitled movies to Drive and trigger Jellyfin scan</span>
            </label>
          </div>
        </div>

        <div className="settings-card">
          <h3>Google Drive Storage &amp; Sync Verification</h3>
          <div className="form-stack">
            <div className="field">
              <label>Google Drive Movies Directory</label>
              <input
                className="text-input"
                value={config.storage.driveMoviesDir}
                onChange={(e) =>
                  setConfig({ ...config, storage: { ...config.storage, driveMoviesDir: e.target.value } })
                }
              />
              <span className="field-help">
                Organizes releases into "Title (Year)" folders using Jellyfin multi-version naming.
              </span>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.storage.verifyCloudSync}
                onChange={(e) =>
                  setConfig({ ...config, storage: { ...config.storage, verifyCloudSync: e.target.checked } })
                }
              />
              <span>Enable optional Google Drive API cloud byte-size verification</span>
            </label>

            {config.storage.verifyCloudSync && (
              <div className="field">
                <label>Google Drive API Bearer Token</label>
                <input
                  className="text-input"
                  type="password"
                  value={config.storage.driveApiToken}
                  onChange={(e) =>
                    setConfig({ ...config, storage: { ...config.storage, driveApiToken: e.target.value } })
                  }
                  placeholder="Optional OAuth token for confirming cloud upload completion"
                />
              </div>
            )}
          </div>
        </div>

        <div className="settings-card">
          <div className="section-header" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Pluggable Source Providers (JSON / HTTP)</h3>
            <button type="button" className="ghost-btn" onClick={addCustomProvider}>
              <Plus size={14} />
              Add Provider
            </button>
          </div>
          <p className="field-help" style={{ marginTop: 0 }}>
            See docs/SOURCE_ADAPTER.md for the JSON schema. Custom providers are stored privately in sources.local.json.
          </p>

          <div>
            {sources.providers.map((p, idx) => (
              <div key={p.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="provider-row" style={{ padding: 0, borderBottom: 'none' }}>
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) => updateProvider(idx, { enabled: e.target.checked })}
                    aria-label={`Enable ${p.name}`}
                  />
                  <input
                    className="text-input"
                    value={p.name}
                    onChange={(e) => updateProvider(idx, { name: e.target.value })}
                    placeholder="Provider name"
                  />
                  <select
                    className="select-input"
                    value={p.type}
                    disabled={p.type === 'builtin-blender'}
                    onChange={(e) =>
                      updateProvider(idx, { type: e.target.value as SourceProviderConfig['type'] })
                    }
                  >
                    {p.type === 'builtin-blender' && <option value="builtin-blender">Built-in Blender</option>}
                    <option value="http-json">HTTP JSON</option>
                    <option value="local-json">Local JSON</option>
                  </select>
                  {p.type !== 'builtin-blender' ? (
                    <button type="button" className="danger-btn" onClick={() => removeProvider(idx)}>
                      <Trash2 size={13} />
                    </button>
                  ) : (
                    <span className="section-meta">Built-in</span>
                  )}
                </div>

                {p.type === 'http-json' && (
                  <div style={{ marginTop: 8 }}>
                    <input
                      className="text-input"
                      value={p.endpoint ?? ''}
                      onChange={(e) => updateProvider(idx, { endpoint: e.target.value })}
                      placeholder="http://127.0.0.1:9000/api/search?q={query}&year={year}&tmdbId={tmdbId}"
                    />
                  </div>
                )}

                {p.type === 'local-json' && (
                  <div style={{ marginTop: 8 }}>
                    <input
                      className="text-input"
                      value={p.filePath ?? ''}
                      onChange={(e) => updateProvider(idx, { filePath: e.target.value })}
                      placeholder="e.g. ./my-catalog.local.json"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="settings-card">
          <h3>BT Downloader Adapter (Optional)</h3>
          <div className="form-stack">
            <div className="field-row">
              <div className="field">
                <label>Adapter</label>
                <select
                  className="select-input"
                  value={config.downloader.btAdapter}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      downloader: {
                        ...config.downloader,
                        btAdapter: e.target.value as AppConfig['downloader']['btAdapter']
                      }
                    })
                  }
                >
                  <option value="none">Disabled</option>
                  <option value="qbittorrent">qBittorrent WebUI</option>
                  <option value="aria2">aria2 JSON-RPC</option>
                </select>
              </div>
              <div className="field">
                <label>WebUI / RPC Endpoint</label>
                <input
                  className="text-input"
                  value={config.downloader.btEndpoint}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      downloader: { ...config.downloader, btEndpoint: e.target.value }
                    })
                  }
                  placeholder="http://127.0.0.1:8080"
                />
              </div>
            </div>
          </div>
        </div>

        <div>
          <button type="submit" className="primary-btn" disabled={saving}>
            <Save size={14} />
            {saving ? 'Saving…' : 'Save Local Settings'}
          </button>
        </div>
      </form>
    </section>
  );
}
