import { useState } from 'react';
import type { ApiSettings, ApiTier } from '../types';
import { DEFAULT_SOLANA_RPC } from '../lib/coingeckoApi';

interface SettingsModalProps {
  settings: ApiSettings;
  onSave: (next: ApiSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, onSave, onClose }: SettingsModalProps) {
  const [tier, setTier] = useState<ApiTier>(settings.tier);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [solanaRpcUrl, setSolanaRpcUrl] = useState(settings.solanaRpcUrl);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      tier,
      apiKey: apiKey.trim(),
      solanaRpcUrl: solanaRpcUrl.trim() || DEFAULT_SOLANA_RPC,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <p className="panel-kicker">BYO Credentials · Local Only</p>
            <h2 id="settings-title" className="panel-title">
              Data Sources &amp; API Settings
            </h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close settings">
            ×
          </button>
        </div>

        <form className="settings-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>CoinGecko API Tier</span>
            <select value={tier} onChange={(e) => setTier(e.target.value as ApiTier)}>
              <option value="public">Public ($0, no key — api.geckoterminal.com/api/v2)</option>
              <option value="demo">Demo Key (x-cg-demo-api-key)</option>
              <option value="pro">Analyst / Pro Key (x-cg-pro-api-key)</option>
            </select>
          </label>

          {tier !== 'public' ? (
            <label className="field">
              <span>CoinGecko API Key (stored strictly in localStorage)</span>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="CG-xxxxxxxxxxxxxxxxxxxx"
                autoComplete="off"
              />
            </label>
          ) : null}

          <label className="field">
            <span>Solana Mainnet JSON-RPC Endpoint</span>
            <input
              type="url"
              value={solanaRpcUrl}
              onChange={(e) => setSolanaRpcUrl(e.target.value)}
              placeholder={DEFAULT_SOLANA_RPC}
            />
            <small>
              Default <code>publicnode</code> supports live <code>getAccountInfo</code> ($0). Supply an
              indexed RPC (Helius/QuickNode/Alchemy) to also run direct{' '}
              <code>getTokenLargestAccounts</code> wallet concentration audits.
            </small>
          </label>

          <div className="modal-foot">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setTier('public');
                setApiKey('');
                setSolanaRpcUrl(DEFAULT_SOLANA_RPC);
              }}
            >
              Reset to $0 Defaults
            </button>
            <button type="submit" className="btn-primary">
              Save &amp; Refresh
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
