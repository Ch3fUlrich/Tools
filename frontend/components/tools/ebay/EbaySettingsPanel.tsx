'use client';

import React, { useEffect, useState } from 'react';
import CardSection from '@/components/ui/CardSection';
import ErrorAlert from '@/components/ui/ErrorAlert';
import {
  createEbayAgentToken,
  deleteEbayAgentToken,
  discoverEbayPolicies,
  exchangeEbayAuthCode,
  getEbayAuthUrl,
  listEbayAgentTokens,
  updateEbaySettings,
} from '@/lib/api/client';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import type { AgentToken, EbayOptionsCatalogue, EbaySellerSettings } from '@/lib/types/ebay';

interface EbaySettingsPanelProps {
  settings: EbaySellerSettings | null;
  options?: EbayOptionsCatalogue;
  onSettingsUpdated: (settings: EbaySellerSettings) => void;
}

const LLM_PRESETS = [
  {
    label: 'OpenAI (GPT-4o mini)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    label: 'Google Gemini (OpenAI-Compat)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
  },
  {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
  },
  {
    label: 'Local Ollama',
    baseUrl: 'http://host.docker.internal:11434/v1',
    model: 'qwen2.5vl:7b',
  },
];

export const EbaySettingsPanel: React.FC<EbaySettingsPanelProps> = ({
  settings,
  options = DEFAULT_EBAY_OPTIONS,
  onSettingsUpdated,
}) => {
  const [environment, setEnvironment] = useState(settings?.environment ?? 'PRODUCTION');
  const [marketplaceId, setMarketplaceId] = useState(settings?.marketplaceId ?? 'EBAY_DE');
  const [itemLocation, setItemLocation] = useState(settings?.itemLocation ?? 'Deutschland');
  const [postalCode, setPostalCode] = useState(settings?.postalCode ?? '10115');
  const [dispatchDays, setDispatchDays] = useState(String(settings?.dispatchDays ?? 3));
  const [shippingService, setShippingService] = useState(
    settings?.shippingService ?? 'DE_DHLPaket'
  );
  const [shippingCost, setShippingCost] = useState(String(settings?.shippingCost ?? 5.49));
  const [returnsOption, setReturnsOption] = useState(
    settings?.returnsOption ?? 'ReturnsNotAccepted'
  );
  const [auctionDays, setAuctionDays] = useState(String(settings?.auctionDays ?? 7));
  const [merchantLocationKey, setMerchantLocationKey] = useState(
    settings?.merchantLocationKey ?? 'default_warehouse'
  );
  const [fulfillmentPolicyId, setFulfillmentPolicyId] = useState(
    settings?.fulfillmentPolicyId ?? ''
  );
  const [paymentPolicyId, setPaymentPolicyId] = useState(settings?.paymentPolicyId ?? '');
  const [returnPolicyId, setReturnPolicyId] = useState(settings?.returnPolicyId ?? '');
  const [ebayRedirectUri, setEbayRedirectUri] = useState(settings?.ebayRedirectUri ?? '');

  // Secret inputs (write-only)
  const [ebayClientId, setEbayClientId] = useState('');
  const [ebayClientSecret, setEbayClientSecret] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState(
    settings?.llmBaseUrl ?? 'https://api.openai.com/v1'
  );
  const [llmModel, setLlmModel] = useState(settings?.llmModel ?? 'gpt-4o-mini');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [imageHostProvider, setImageHostProvider] = useState(
    settings?.imageHostProvider ?? 'local'
  );
  const [imageHostPublicUrl, setImageHostPublicUrl] = useState(
    settings?.imageHostPublicUrl ?? ''
  );
  const [imageHostApiKey, setImageHostApiKey] = useState('');
  const [clearImageHostApiKey, setClearImageHostApiKey] = useState(false);

  // OAuth code exchange
  const [authUrl, setAuthUrl] = useState('');
  const [authCode, setAuthCode] = useState('');

  // PAT Tokens
  const [tokens, setTokens] = useState<AgentToken[]>([]);
  const [tokenName, setTokenName] = useState('Remote AI Agent');
  const [newRawToken, setNewRawToken] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    listEbayAgentTokens()
      .then((res) => setTokens(res.tokens))
      .catch(() => {
        // ignore if not signed in
      });
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateEbaySettings({
        environment,
        marketplaceId,
        itemLocation,
        postalCode,
        dispatchDays: parseInt(dispatchDays, 10) || 3,
        shippingService,
        shippingCost: parseFloat(shippingCost) || 0,
        returnsOption,
        auctionDays: parseInt(auctionDays, 10) || 7,
        merchantLocationKey,
        fulfillmentPolicyId,
        paymentPolicyId,
        returnPolicyId,
        ebayRedirectUri,
        llmBaseUrl,
        llmModel,
        imageHostProvider,
        imageHostPublicUrl: imageHostPublicUrl.trim(),
        imageHostApiKey: imageHostApiKey.trim() || undefined,
        clearImageHostApiKey: clearImageHostApiKey || undefined,
        ebayClientId: ebayClientId.trim() || undefined,
        ebayClientSecret: ebayClientSecret.trim() || undefined,
        llmApiKey: llmApiKey.trim() || undefined,
      });
      onSettingsUpdated(updated);
      setEbayClientId('');
      setEbayClientSecret('');
      setLlmApiKey('');
      setImageHostApiKey('');
      setClearImageHostApiKey(false);
      setNotice('Settings encrypted and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleStartOAuth = async () => {
    setError(null);
    try {
      const res = await getEbayAuthUrl();
      setAuthUrl(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate consent URL');
    }
  };

  const handleExchangeCode = async () => {
    if (!authCode.trim()) return;
    setError(null);
    try {
      await exchangeEbayAuthCode(authCode.trim());
      setAuthCode('');
      setNotice('eBay user refresh token saved!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OAuth exchange failed');
    }
  };

  const handleDiscoverPolicies = async () => {
    setError(null);
    try {
      const pol = await discoverEbayPolicies();
      setFulfillmentPolicyId(pol.fulfillmentPolicyId);
      setPaymentPolicyId(pol.paymentPolicyId);
      setReturnPolicyId(pol.returnPolicyId);
      if (pol.merchantLocationKey) setMerchantLocationKey(pol.merchantLocationKey);
      setNotice('Business policies discovered from eBay account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Policy discovery failed');
    }
  };

  const handleCreateToken = async () => {
    if (!tokenName.trim()) return;
    setError(null);
    try {
      const created = await createEbayAgentToken(tokenName.trim());
      setNewRawToken(created.token);
      const res = await listEbayAgentTokens();
      setTokens(res.tokens);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create token');
    }
  };

  const handleRevokeToken = async (id: string) => {
    setError(null);
    try {
      await deleteEbayAgentToken(id);
      setTokens((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke token');
    }
  };

  return (
    <div className="space-y-6">
      {error && <ErrorAlert error={error} />}
      {notice && (
        <div
          className="p-3 rounded-xl text-sm font-medium"
          style={{
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid var(--success)',
            color: 'var(--success)',
          }}
        >
          {notice}
        </div>
      )}

      <form onSubmit={handleSaveSettings} aria-label="Settings form" className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <CardSection title="Seller Hub & Shipping Defaults" gradient="from-sky-400 to-blue-600">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium mb-1">Marketplace</span>
                <div role="group" aria-label="Marketplace" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {options.marketplaces.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setMarketplaceId(m.value)}
                      className={`op-btn ${marketplaceId === m.value ? 'active' : ''}`}
                      style={{ padding: '0.3rem 0.55rem', fontSize: '0.72rem' }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-xs font-medium mb-1">eBay Environment</span>
                <div role="group" aria-label="eBay Environment" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {options.environments.map((env) => (
                    <button
                      key={env.value}
                      type="button"
                      onClick={() => setEnvironment(env.value)}
                      className={`op-btn ${environment === env.value ? 'active' : ''}`}
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.72rem' }}
                    >
                      {env.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="set-loc" className="block text-xs font-medium mb-1">
                  Item Location
                </label>
                <input
                  id="set-loc"
                  type="text"
                  value={itemLocation}
                  onChange={(e) => setItemLocation(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div>
                <label htmlFor="set-zip" className="block text-xs font-medium mb-1">
                  Postal Code
                </label>
                <input
                  id="set-zip"
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs font-medium mb-1">
                  Default Shipping Tariff ({options.marketplaceId} — click a preset)
                </span>
                <div
                  role="group"
                  aria-label="Shipping Presets"
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.5rem' }}
                >
                  {options.shippingPresets.map((preset) => {
                    const active =
                      shippingService === preset.serviceCode &&
                      Math.abs((parseFloat(shippingCost) || 0) - preset.cost) < 0.01;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setShippingService(preset.serviceCode);
                          setShippingCost(String(preset.cost));
                        }}
                        className={`op-btn ${active ? 'active' : ''}`}
                        style={{ padding: '0.3rem 0.6rem', fontSize: '0.73rem' }}
                      >
                        {preset.shortLabel} ({preset.currencySymbol}
                        {preset.cost.toFixed(2)})
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label htmlFor="set-ship" className="block text-xs font-medium mb-1">
                  Shipping Service
                </label>
                <input
                  id="set-ship"
                  type="text"
                  value={shippingService}
                  onChange={(e) => setShippingService(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div>
                <label htmlFor="set-ship-cost" className="block text-xs font-medium mb-1">
                  Shipping Cost
                </label>
                <input
                  id="set-ship-cost"
                  type="number"
                  step="0.01"
                  value={shippingCost}
                  onChange={(e) => setShippingCost(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div>
                <span className="block text-xs font-medium mb-1">Dispatch Days</span>
                <div role="group" aria-label="Dispatch Days" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {options.dispatchDays.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setDispatchDays(String(days))}
                      className={`op-btn ${Number(dispatchDays) === days ? 'active' : ''}`}
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                    >
                      {days} {days === 1 ? 'day' : 'days'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-xs font-medium mb-1">Auction Duration</span>
                <div role="group" aria-label="Auction Duration" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {options.auctionDurations.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setAuctionDays(String(days))}
                      className={`op-btn ${Number(auctionDays) === days ? 'active' : ''}`}
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                    >
                      {days} days
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs font-medium mb-1">Returns Option</span>
                <div role="group" aria-label="Returns Option" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {options.returnsOptions.map((ret) => (
                    <button
                      key={ret.value}
                      type="button"
                      onClick={() => setReturnsOption(ret.value)}
                      className={`op-btn ${returnsOption === ret.value ? 'active' : ''}`}
                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem' }}
                    >
                      {ret.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </CardSection>

          <CardSection title="Vision LLM Connection (OpenAI-Compatible)" gradient="from-purple-500 to-pink-500">
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {LLM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setLlmBaseUrl(p.baseUrl);
                      setLlmModel(p.model);
                    }}
                    className="btn-ghost py-1 px-2.5 text-xs"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div>
                <label htmlFor="set-llm-url" className="block text-xs font-medium mb-1">
                  API Base URL
                </label>
                <input
                  id="set-llm-url"
                  type="url"
                  value={llmBaseUrl}
                  onChange={(e) => setLlmBaseUrl(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div>
                <label htmlFor="set-llm-model" className="block text-xs font-medium mb-1">
                  Vision Model Name
                </label>
                <input
                  id="set-llm-model"
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  className="form-input h-10 w-full"
                />
              </div>
              <div>
                <label htmlFor="set-llm-key" className="block text-xs font-medium mb-1">
                  LLM API Key {settings?.hasLlmApiKey ? '(Saved ✓ — enter to replace)' : ''}
                </label>
                <input
                  id="set-llm-key"
                  type="password"
                  value={llmApiKey}
                  onChange={(e) => setLlmApiKey(e.target.value)}
                  placeholder={settings?.hasLlmApiKey ? '••••••••••••' : 'sk-... / AIza...'}
                  className="form-input h-10 w-full"
                />
              </div>
            </div>
          </CardSection>
        </div>

        <CardSection title="eBay API Credentials & Direct Publishing" gradient="from-emerald-500 to-cyan-600">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="set-ebay-cid" className="block text-xs font-medium mb-1">
                eBay Client ID {settings?.hasUserEbayCredentials ? '(Saved ✓)' : ''}
              </label>
              <input
                id="set-ebay-cid"
                type="password"
                value={ebayClientId}
                onChange={(e) => setEbayClientId(e.target.value)}
                placeholder="Enter to set/update"
                className="form-input h-10 w-full"
              />
            </div>
            <div>
              <label htmlFor="set-ebay-sec" className="block text-xs font-medium mb-1">
                eBay Client Secret
              </label>
              <input
                id="set-ebay-sec"
                type="password"
                value={ebayClientSecret}
                onChange={(e) => setEbayClientSecret(e.target.value)}
                placeholder="Enter to set/update"
                className="form-input h-10 w-full"
              />
            </div>
            <div>
              <label htmlFor="set-ebay-redir" className="block text-xs font-medium mb-1">
                Redirect URI (RuName)
              </label>
              <input
                id="set-ebay-redir"
                type="text"
                value={ebayRedirectUri}
                onChange={(e) => setEbayRedirectUri(e.target.value)}
                className="form-input h-10 w-full"
              />
            </div>

            <div>
              <label htmlFor="set-fp" className="block text-xs font-medium mb-1">
                Fulfillment Policy ID
              </label>
              <input
                id="set-fp"
                type="text"
                value={fulfillmentPolicyId}
                onChange={(e) => setFulfillmentPolicyId(e.target.value)}
                className="form-input h-10 w-full"
              />
            </div>
            <div>
              <label htmlFor="set-pp" className="block text-xs font-medium mb-1">
                Payment Policy ID
              </label>
              <input
                id="set-pp"
                type="text"
                value={paymentPolicyId}
                onChange={(e) => setPaymentPolicyId(e.target.value)}
                className="form-input h-10 w-full"
              />
            </div>
            <div>
              <label htmlFor="set-rp" className="block text-xs font-medium mb-1">
                Return Policy ID
              </label>
              <input
                id="set-rp"
                type="text"
                value={returnPolicyId}
                onChange={(e) => setReturnPolicyId(e.target.value)}
                className="form-input h-10 w-full"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-3 items-center">
            <button type="button" onClick={handleStartOAuth} className="btn-ghost py-2 px-3 text-xs">
              1. Generate eBay Consent URL
            </button>
            <button
              type="button"
              onClick={handleDiscoverPolicies}
              className="btn-ghost py-2 px-3 text-xs"
            >
              2. Discover Business Policies
            </button>
            <span className="text-xs" style={{ color: 'var(--muted)' }}>
              User OAuth: {settings?.hasEbayRefreshToken ? 'Connected ✓' : 'Not connected'} · Direct
              Publish: {settings?.canPublish ? 'Ready ✓' : 'CSV Export mode'}
            </span>
          </div>

          {authUrl && (
            <div className="mt-3 p-3 rounded-xl space-y-2" style={{ background: 'var(--input-bg)' }}>
              <a
                href={authUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs underline break-all"
                style={{ color: 'var(--accent)' }}
              >
                Open eBay Consent Page ↗
              </a>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={authCode}
                  onChange={(e) => setAuthCode(e.target.value)}
                  placeholder="Paste ?code= value from redirect"
                  className="form-input h-9 flex-1 text-xs"
                />
                <button
                  type="button"
                  onClick={handleExchangeCode}
                  className="btn-success py-1 px-3 text-xs"
                >
                  Save User Token
                </button>
              </div>
            </div>
          )}
        </CardSection>

        <CardSection
          title="Public Image Hosting (Cloud / Public URL for eBay)"
          gradient="from-emerald-500 to-teal-600"
        >
          <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>
            eBay servers cannot download <code>http://localhost</code> image links. Choose ImgBB
            cloud upload (free API key), configure a public reverse-proxy URL (Tunnel / domain), or
            paste Google Drive / Dropbox share links directly on items.
          </p>
          <div className="mb-3">
            <span className="block text-xs font-medium mb-1">Upload Hosting Mode</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {[
                { id: 'local', label: 'Local / Custom Public URL' },
                { id: 'imgbb', label: 'ImgBB Cloud Upload' },
                { id: 'drive', label: 'Google Drive / External Links' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setImageHostProvider(m.id)}
                  className={`op-btn ${imageHostProvider === m.id ? 'active' : ''}`}
                  style={{ padding: '0.4rem 0.7rem', fontSize: '0.78rem' }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="set-img-public-url" className="block text-xs font-medium mb-1">
                Public Base URL (optional Tunnel / Domain)
              </label>
              <input
                id="set-img-public-url"
                type="url"
                value={imageHostPublicUrl}
                onChange={(e) => setImageHostPublicUrl(e.target.value)}
                placeholder="https://your-public-domain.example"
                className="form-input h-10 w-full text-xs"
              />
            </div>

            <div>
              <label htmlFor="set-imgbb-key" className="block text-xs font-medium mb-1">
                ImgBB API Key {settings?.hasImageHostApiKey && !clearImageHostApiKey ? '(Saved ✓)' : ''}
              </label>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <input
                  id="set-imgbb-key"
                  type="password"
                  value={imageHostApiKey}
                  onChange={(e) => {
                    setImageHostApiKey(e.target.value);
                    setClearImageHostApiKey(false);
                  }}
                  placeholder={imageHostProvider === 'imgbb' ? 'Paste ImgBB API key' : 'Optional for ImgBB mode'}
                  className="form-input h-10 flex-1 text-xs"
                />
                {settings?.hasImageHostApiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageHostApiKey('');
                      setClearImageHostApiKey(true);
                    }}
                    className="btn-ghost px-2.5 text-xs"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        </CardSection>

        <button
          type="submit"
          disabled={saving}
          className="btn-primary px-6 py-3 text-sm font-semibold"
        >
          {saving ? 'Saving Settings…' : 'Save Encrypted Settings'}
        </button>
      </form>

      <CardSection title="Remote AI Agent Personal Access Tokens (PAT)" gradient="from-amber-400 to-orange-500">
        <div className="space-y-4">
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            Create a scoped Bearer token so AI agents on any device can upload photos, inspect categories,
            create/edit listings, and export CSVs against this account.
          </p>
          <div className="flex gap-2 flex-wrap">
            <input
              type="text"
              aria-label="New agent token name"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Token label (e.g. Laptop Claude Agent)"
              className="form-input h-10 flex-1 min-w-[200px]"
            />
            <button
              type="button"
              onClick={handleCreateToken}
              className="btn-primary px-4 py-2 text-xs font-semibold"
            >
              Generate Agent Token
            </button>
          </div>

          {newRawToken && (
            <div
              className="p-3 rounded-xl text-xs space-y-1"
              style={{ background: 'rgba(16,185,129,0.12)', border: '1px solid var(--success)' }}
            >
              <div className="font-bold" style={{ color: 'var(--success)' }}>
                Copy this token now (shown once):
              </div>
              <code className="block break-all font-mono select-all">{newRawToken}</code>
            </div>
          )}

          {tokens.length > 0 && (
            <div className="space-y-2">
              {tokens.map((tok) => (
                <div
                  key={tok.id}
                  className="flex items-center justify-between p-2.5 rounded-lg text-xs"
                  style={{ background: 'var(--input-bg)', border: '1px solid var(--card-border)' }}
                >
                  <div>
                    <span className="font-semibold">{tok.name}</span>{' '}
                    <span className="font-mono" style={{ color: 'var(--muted)' }}>
                      ({tok.tokenPrefix}…)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRevokeToken(tok.id)}
                    className="btn-danger py-1 px-2.5 text-xs"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardSection>
    </div>
  );
};

export default EbaySettingsPanel;
