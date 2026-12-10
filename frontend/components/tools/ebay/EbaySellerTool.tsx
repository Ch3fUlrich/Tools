/* global Blob, FileList */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/auth/AuthContext';
import CardSection from '@/components/ui/CardSection';
import ErrorAlert from '@/components/ui/ErrorAlert';
import {
  createEbayItem,
  deleteEbayItem,
  exportEbayCsv,
  getEbayOptions,
  getEbaySettings,
  importEbayJsonCatalog,
  importEbayResults,
  listEbayItems,
  listTempEbayImages,
  publishEbayItems,
  updateEbayItem,
  validateEbayItems,
} from '@/lib/api/client';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import { DEMO_EBAY_ITEMS, toUpsertPayload } from '@/lib/ebayExamples';
import type {
  CategoryRules,
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  TempImage,
  UpsertEbayItemPayload,
  ValidationIssue,
} from '@/lib/types/ebay';
import AiPhotoIntake from './AiPhotoIntake';
import EbayAgentGuide from './EbayAgentGuide';
import EbaySettingsPanel from './EbaySettingsPanel';
import ImageLightboxModal from './ImageLightboxModal';
import ListingEditorModal from './ListingEditorModal';
import ListingGridView from './ListingGridView';
import ListingPreviewCard from './ListingPreviewCard';
import ListingTableView from './ListingTableView';

type ActiveTab = 'listings' | 'ai' | 'settings' | 'guide';

export const EbaySellerTool: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const [tab, setTab] = useState<ActiveTab>('listings');
  const [viewMode, setViewMode] = useState<'cards' | 'grid' | 'table'>('cards');
  const [items, setItems] = useState<EbayItem[]>([]);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [rulesByCat, setRulesByCat] = useState<Record<string, CategoryRules>>({});
  const [settings, setSettings] = useState<EbaySellerSettings | null>(null);
  const [options, setOptions] = useState<EbayOptionsCatalogue>(DEFAULT_EBAY_OPTIONS);
  const [tempImages, setTempImages] = useState<TempImage[]>([]);
  const [demoItems, setDemoItems] = useState<EbayItem[]>(DEMO_EBAY_ITEMS);
  const [loadingExamples, setLoadingExamples] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    item: EbayItem;
    index: number;
    isDemo: boolean;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'listed' | 'failed'>('all');
  const [editingItem, setEditingItem] = useState<EbayItem | null | undefined>(undefined);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [catalogJsonText, setCatalogJsonText] = useState('');
  const [driveJsonText, setDriveJsonText] = useState('');

  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [catRes, setRes, imgRes] = await Promise.all([
        listEbayItems(),
        getEbaySettings(),
        listTempEbayImages(),
      ]);
      setItems(catRes.items);
      setIssues(catRes.issues);
      setRulesByCat(catRes.rules);
      setSettings(setRes);
      setTempImages(imgRes.images);
      if (typeof getEbayOptions === 'function') {
        try {
          const optRes = await getEbayOptions(setRes?.marketplaceId);
          if (optRes?.shippingPresets) setOptions(optRes);
        } catch {
          // keep DEFAULT_EBAY_OPTIONS fallback
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const issuesBySku = useMemo(() => {
    const map: Record<string, ValidationIssue[]> = {};
    for (const iss of issues) {
      if (!map[iss.sku]) map[iss.sku] = [];
      map[iss.sku].push(iss);
    }
    return map;
  }, [issues]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.listingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.categoryId.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const stats = useMemo(() => {
    const listed = items.filter((i) => i.listingStatus === 'listed').length;
    const pending = items.filter((i) => i.listingStatus === 'pending').length;
    const errorCount = issues.filter((i) => i.level === 'ERROR').length;
    const totalValue = items.reduce((acc, i) => acc + i.price * i.quantity, 0);
    return { total: items.length, listed, pending, errorCount, totalValue };
  }, [items, issues]);

  const handleValidate = async (refresh = false) => {
    setError(null);
    setNotice(null);
    try {
      const res = await validateEbayItems([], refresh);
      setIssues(res.issues);
      setNotice(
        res.valid
          ? `All listings valid (${res.warningCount} warning(s)).`
          : `Found ${res.errorCount} error(s) and ${res.warningCount} warning(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed');
    }
  };

  const handleExportCsv = async (action: 'Add' | 'Revise' = 'Add') => {
    setError(null);
    setNotice(null);
    try {
      const csvText = await exportEbayCsv({
        action,
        includeListed: action === 'Revise',
      });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        action === 'Revise'
          ? 'ebay_seller_hub_revise.csv'
          : 'ebay_seller_hub_listings.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice(`Exported Seller Hub ${action} CSV.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  };

  const handleImportReport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    try {
      const text = await files[0].text();
      const res = await importEbayResults(text);
      await loadWorkspace();
      setNotice(`Imported Seller Hub report: ${res.updated}/${res.parsed} listings updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import Seller Hub report');
    }
  };

  const handleImportJson = async () => {
    if (!catalogJsonText.trim()) return;
    setError(null);
    try {
      const res = await importEbayJsonCatalog(
        catalogJsonText,
        driveJsonText.trim() || undefined
      );
      setShowJsonImport(false);
      setCatalogJsonText('');
      setDriveJsonText('');
      await loadWorkspace();
      setNotice(
        `Imported ${res.imported} item(s).${
          res.missingImages.length ? ` Missing Drive images: ${res.missingImages.length}.` : ''
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON import failed');
    }
  };

  const handlePublish = async (skus: string[] = []) => {
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await publishEbayItems(skus);
      const okCount = res.outcomes.filter((o) => o.ok).length;
      const failCount = res.outcomes.length - okCount;
      await loadWorkspace();
      setNotice(`Published ${okCount} listing(s) via eBay API (${failCount} failed).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveEditor = async (payload: UpsertEbayItemPayload, isNew: boolean) => {
    if (isNew) {
      await createEbayItem(payload);
    } else {
      await updateEbayItem(payload.sku, payload);
    }
    await loadWorkspace();
  };

  const handleQuickSave = async (item: EbayItem) => {
    setError(null);
    await updateEbayItem(item.sku, {
      sku: item.sku,
      title: item.title,
      titleEn: item.titleEn,
      categoryId: item.categoryId,
      price: item.price,
      startPrice: item.startPrice,
      listingFormat: item.listingFormat,
      quantity: item.quantity,
      condition: item.condition,
      conditionDescription: item.conditionDescription,
      brand: item.brand,
      model: item.model,
      aspects: item.aspects,
      description: item.description,
      images: item.images,
      imageUrls: item.imageUrls,
      shippingService: item.shippingService ?? null,
      shippingCost: item.shippingCost ?? null,
      verified: item.verified ?? false,
    });
    await loadWorkspace();
  };

  const handleToggleVerify = async (item: EbayItem) => {
    const nextVerified = !item.verified;
    try {
      await handleQuickSave({ ...item, verified: nextVerified });
      setNotice(
        nextVerified
          ? `Marked ${item.sku} as verified.`
          : `Cleared verification for ${item.sku}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update verification');
    }
  };

  const handleUpdateShipping = async (
    item: EbayItem,
    shippingService: string | null,
    shippingCost: number | null
  ) => {
    try {
      await handleQuickSave({ ...item, shippingService, shippingCost });
      setNotice(
        shippingService
          ? `Updated shipping for ${item.sku}: ${shippingService} (€${(shippingCost ?? 0).toFixed(2)})`
          : `Reset shipping for ${item.sku} to account default.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update shipping');
    }
  };

  const handleDelete = async (sku: string) => {
    setError(null);
    try {
      await deleteEbayItem(sku);
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleLoadExamples = async () => {
    setLoadingExamples(true);
    setError(null);
    try {
      for (const example of DEMO_EBAY_ITEMS) {
        await createEbayItem(toUpsertPayload(example));
      }
      setNotice(`Loaded ${DEMO_EBAY_ITEMS.length} example listings into your catalog.`);
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load example listings');
    } finally {
      setLoadingExamples(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-6">
      {/* Top Tab Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
      >
        <div
          className="flex flex-wrap gap-2"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}
          role="tablist"
          aria-label="eBay Seller sections"
        >
          {(
            [
              ['listings', 'Listings & Preview'],
              ['ai', 'AI Photo Intake'],
              ['settings', 'Settings & Keys'],
              ['guide', 'Agent & Guide'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={tab === id ? 'btn-primary px-4 py-2 text-sm font-semibold' : 'btn-ghost px-4 py-2 text-sm'}
            >
              {label}
            </button>
          ))}
        </div>

        {isAuthenticated && (
          <div
            className="flex flex-wrap gap-2 text-xs"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem' }}
          >
            <span
              className="px-3 py-1.5 rounded-lg"
              style={{ background: 'var(--input-bg)', padding: '0.35rem 0.65rem', borderRadius: '0.5rem', border: '1px solid var(--card-border)' }}
            >
              Total: <strong>{stats.total}</strong>
            </span>
            <span
              className="px-3 py-1.5 rounded-lg"
              style={{ background: 'var(--input-bg)', padding: '0.35rem 0.65rem', borderRadius: '0.5rem', border: '1px solid var(--card-border)' }}
            >
              Pending: <strong>{stats.pending}</strong>
            </span>
            <span
              className="px-3 py-1.5 rounded-lg"
              style={{ background: 'var(--input-bg)', color: 'var(--success)', padding: '0.35rem 0.65rem', borderRadius: '0.5rem', border: '1px solid var(--card-border)' }}
            >
              Listed: <strong>{stats.listed}</strong>
            </span>
            <span
              className="px-3 py-1.5 rounded-lg"
              style={{
                background: 'var(--input-bg)',
                color: stats.errorCount > 0 ? 'var(--error)' : 'var(--fg)',
                padding: '0.35rem 0.65rem',
                borderRadius: '0.5rem',
                border: '1px solid var(--card-border)',
              }}
            >
              Errors: <strong>{stats.errorCount}</strong>
            </span>
            <span
              className="px-3 py-1.5 rounded-lg"
              style={{ background: 'var(--input-bg)', padding: '0.35rem 0.65rem', borderRadius: '0.5rem', border: '1px solid var(--card-border)' }}
            >
              Est. Value: <strong>€{stats.totalValue.toFixed(2)}</strong>
            </span>
          </div>
        )}
      </div>

      {!isAuthenticated && tab !== 'guide' ? (
        <div className="space-y-6">
          <CardSection title="Sign In Required for Persistent Workspace" gradient="from-sky-400 to-indigo-500">
            <div className="space-y-3 text-sm" style={{ color: 'var(--fg-secondary)' }}>
              <p>
                Sign in to store your article catalog, temporary hosted photos, encrypted eBay/LLM API keys,
                and Personal Access Tokens for remote AI agents in PostgreSQL.
              </p>
              <div className="flex gap-3 flex-wrap">
                <Link href="/auth" className="btn-primary px-5 py-2.5 text-sm font-semibold no-underline">
                  Sign In / Create Account
                </Link>
                <button
                  type="button"
                  onClick={() => setTab('guide')}
                  className="btn-ghost px-4 py-2.5 text-sm"
                >
                  View AI Agent &amp; Workflow Guide
                </button>
              </div>
            </div>
          </CardSection>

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

          <CardSection title="Interactive Example Preview (Demo)" gradient="from-amber-400 to-orange-500">
            <div className="space-y-4">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.75rem',
                }}
              >
                {[
                  {
                    step: '1. Upload Photos / Draft',
                    text: 'Drop multi-angle article photos or let AI Vision detect title, category, condition, and specs.',
                  },
                  {
                    step: '2. Preview Cards & Pick Shipping',
                    text: 'Switch between Preview Cards, Compact Grid, and Table views and pick canonical parcel rates.',
                  },
                  {
                    step: '3. Export CSV or Publish',
                    text: 'Download Seller Hub CSV, publish directly via eBay API, or automate from any agent with a PAT.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    style={{
                      padding: '0.75rem',
                      borderRadius: '0.75rem',
                      background: 'var(--input-bg)',
                      border: '1px solid var(--card-border)',
                    }}
                  >
                    <div className="text-xs font-bold mb-1" style={{ color: 'var(--fg)' }}>
                      {item.step}
                    </div>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>
                      {item.text}
                    </p>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                }}
              >
                <div
                  role="group"
                  aria-label="Demo view mode"
                  style={{
                    background: 'var(--input-bg)',
                    border: '1px solid var(--card-border)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    padding: '0.25rem',
                    borderRadius: '0.5rem',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`op-btn ${viewMode === 'cards' ? 'active' : ''}`}
                  >
                    Preview Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`op-btn ${viewMode === 'grid' ? 'active' : ''}`}
                  >
                    Compact Grid
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`op-btn ${viewMode === 'table' ? 'active' : ''}`}
                  >
                    Table
                  </button>
                </div>

                {demoItems.length !== DEMO_EBAY_ITEMS.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setDemoItems(DEMO_EBAY_ITEMS);
                      setNotice('Demo listings reset to defaults.');
                    }}
                    className="btn-ghost px-3 py-1.5 text-xs font-semibold"
                  >
                    Reset Demo
                  </button>
                )}
              </div>

              {viewMode === 'cards' ? (
                <div
                  className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                    gap: '1.25rem',
                  }}
                >
                  {demoItems.map((item) => (
                    <ListingPreviewCard
                      key={item.sku}
                      item={item}
                      issues={[]}
                      settings={null}
                      options={options}
                      onEdit={() =>
                        setNotice('Demo preview: sign in to edit and save your own listings permanently.')
                      }
                      onDelete={(sku) => {
                        setDemoItems((prev) => prev.filter((it) => it.sku !== sku));
                        setNotice(`Demo: removed ${sku} from preview.`);
                      }}
                      onPublishOne={() =>
                        setNotice('Sign in and add eBay API keys in Settings to publish directly.')
                      }
                      onUpdateShipping={async (target, shippingService, shippingCost) => {
                        setDemoItems((prev) =>
                          prev.map((it) =>
                            it.sku === target.sku ? { ...it, shippingService, shippingCost } : it
                          )
                        );
                        setNotice(
                          shippingService
                            ? `Demo: updated shipping for ${target.sku}: ${shippingService} (€${(shippingCost ?? 0).toFixed(2)})`
                            : `Demo: reset shipping for ${target.sku} to account default.`
                        );
                      }}
                      onToggleVerify={(target) => {
                        setDemoItems((prev) =>
                          prev.map((it) =>
                            it.sku === target.sku ? { ...it, verified: !it.verified } : it
                          )
                        );
                      }}
                      onMaximizeImage={(target, index) =>
                        setLightboxState({ item: target, index, isDemo: true })
                      }
                      publishing={false}
                    />
                  ))}
                </div>
              ) : viewMode === 'grid' ? (
                <ListingGridView
                  items={demoItems}
                  issuesBySku={{}}
                  settings={null}
                  options={options}
                  onEdit={() =>
                    setNotice('Demo preview: sign in to edit and save your own listings permanently.')
                  }
                  onDelete={(sku) => {
                    setDemoItems((prev) => prev.filter((it) => it.sku !== sku));
                    setNotice(`Demo: removed ${sku} from preview.`);
                  }}
                  onUpdateShipping={async (target, shippingService, shippingCost) => {
                    setDemoItems((prev) =>
                      prev.map((it) =>
                        it.sku === target.sku ? { ...it, shippingService, shippingCost } : it
                      )
                    );
                    setNotice(
                      shippingService
                        ? `Demo: updated shipping for ${target.sku}: ${shippingService} (€${(shippingCost ?? 0).toFixed(2)})`
                        : `Demo: reset shipping for ${target.sku} to account default.`
                    );
                  }}
                  onToggleVerify={(target) => {
                    setDemoItems((prev) =>
                      prev.map((it) =>
                        it.sku === target.sku ? { ...it, verified: !it.verified } : it
                      )
                    );
                  }}
                  onMaximizeImage={(target, index) =>
                    setLightboxState({ item: target, index, isDemo: true })
                  }
                />
              ) : (
                <ListingTableView
                  items={demoItems}
                  issuesBySku={{}}
                  settings={null}
                  options={options}
                  onQuickSave={async (updated) => {
                    setDemoItems((prev) =>
                      prev.map((it) => (it.sku === updated.sku ? updated : it))
                    );
                    setNotice(`Demo: updated ${updated.sku}.`);
                  }}
                  onEdit={() =>
                    setNotice('Demo preview: sign in to edit and save your own listings permanently.')
                  }
                  onDelete={(sku) => {
                    setDemoItems((prev) => prev.filter((it) => it.sku !== sku));
                    setNotice(`Demo: removed ${sku} from preview.`);
                  }}
                  onToggleVerify={(target) => {
                    setDemoItems((prev) =>
                      prev.map((it) =>
                        it.sku === target.sku ? { ...it, verified: !it.verified } : it
                      )
                    );
                  }}
                  onMaximizeImage={(target, index) =>
                    setLightboxState({ item: target, index, isDemo: true })
                  }
                />
              )}
            </div>
          </CardSection>
        </div>
      ) : (
        <>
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

          {tab === 'listings' && (
            <div className="space-y-6">
              {/* Action Toolbar */}
              <div
                className="flex flex-wrap items-center justify-between gap-3"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  marginBottom: '1.25rem',
                }}
              >
                <div
                  className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]"
                  style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', flex: '1 1 260px' }}
                >
                  <input
                    type="search"
                    aria-label="Filter listings"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by SKU, title, brand, category…"
                    className="form-input h-10 flex-1 max-w-sm"
                    style={{ flex: '1 1 14rem', minWidth: '12rem', maxWidth: '24rem', height: '2.5rem' }}
                  />
                  <div
                    role="group"
                    aria-label="Filter by status"
                    style={{
                      display: 'inline-flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '0.25rem',
                      padding: '0.25rem',
                      background: 'var(--input-bg)',
                      border: '1px solid var(--card-border)',
                      borderRadius: '0.5rem',
                    }}
                  >
                    {options.statuses.map((st) => (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() =>
                          setStatusFilter(st.value as 'all' | 'pending' | 'listed' | 'failed')
                        }
                        className={`op-btn ${statusFilter === st.value ? 'active' : ''}`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="flex items-center gap-1 p-1 rounded-lg"
                    style={{
                      background: 'var(--input-bg)',
                      border: '1px solid var(--card-border)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      padding: '0.25rem',
                      borderRadius: '0.5rem',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      className={`op-btn ${viewMode === 'cards' ? 'active' : ''}`}
                    >
                      Preview Cards
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`op-btn ${viewMode === 'grid' ? 'active' : ''}`}
                    >
                      Compact Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      className={`op-btn ${viewMode === 'table' ? 'active' : ''}`}
                    >
                      Table
                    </button>
                  </div>
                </div>

                <div
                  className="flex flex-wrap gap-2"
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}
                >
                  <button
                    type="button"
                    onClick={() => setEditingItem(null)}
                    className="btn-primary px-3.5 py-2 text-xs font-semibold"
                  >
                    + New Listing
                  </button>
                  <button
                    type="button"
                    onClick={() => handleValidate(false)}
                    className="btn-ghost px-3.5 py-2 text-xs font-semibold"
                  >
                    Validate
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv('Add')}
                    className="btn-success px-3.5 py-2 text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                  <label className="btn-ghost px-3.5 py-2 text-xs font-semibold cursor-pointer">
                    Import Report CSV
                    <input
                      type="file"
                      accept=".csv"
                      className="hidden"
                      onChange={(e) => handleImportReport(e.target.files)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowJsonImport((s) => !s)}
                    className="btn-ghost px-3.5 py-2 text-xs font-semibold"
                  >
                    Import JSON
                  </button>
                  {settings?.canPublish && (
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => handlePublish([])}
                      className="btn-primary px-3.5 py-2 text-xs font-semibold"
                    >
                      {publishing ? 'Publishing…' : 'Publish via eBay API'}
                    </button>
                  )}
                </div>
              </div>

              {showJsonImport && (
                <CardSection title="Import Python ebay-seller Catalog JSON" gradient="from-amber-400 to-orange-500">
                  <div className="space-y-3">
                    <textarea
                      rows={4}
                      aria-label="items_catalog.json content"
                      value={catalogJsonText}
                      onChange={(e) => setCatalogJsonText(e.target.value)}
                      placeholder="Paste data/items_catalog.json array here…"
                      className="form-input w-full p-2.5 text-xs font-mono"
                    />
                    <textarea
                      rows={2}
                      aria-label="drive_images.json content"
                      value={driveJsonText}
                      onChange={(e) => setDriveJsonText(e.target.value)}
                      placeholder="Optional: paste data/drive_images.json map here…"
                      className="form-input w-full p-2.5 text-xs font-mono"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleImportJson}
                        className="btn-primary px-4 py-2 text-xs font-semibold"
                      >
                        Import into Catalog
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowJsonImport(false)}
                        className="btn-ghost px-4 py-2 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </CardSection>
              )}

              {loading ? (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  Loading catalog…
                </p>
              ) : filteredItems.length === 0 ? (
                <CardSection title="No Listings Yet" gradient="from-sky-400 to-indigo-500">
                  <div className="space-y-3">
                    <p className="text-sm" style={{ color: 'var(--muted)' }}>
                      Upload photos in <strong>AI Photo Intake</strong>, import an existing{' '}
                      <code>items_catalog.json</code>, or click <strong>+ New Listing</strong>.
                    </p>
                    {items.length === 0 && (
                      <button
                        type="button"
                        disabled={loadingExamples}
                        onClick={handleLoadExamples}
                        className="btn-primary px-4 py-2 text-xs font-semibold"
                      >
                        {loadingExamples ? 'Loading Examples…' : 'Load 3 Example Listings'}
                      </button>
                    )}
                  </div>
                </CardSection>
              ) : viewMode === 'cards' ? (
                <div
                  className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                    gap: '1.25rem',
                  }}
                >
                  {filteredItems.map((item) => (
                    <ListingPreviewCard
                      key={item.sku}
                      item={item}
                      issues={issuesBySku[item.sku] ?? []}
                      settings={settings}
                      options={options}
                      onEdit={(it) => setEditingItem(it)}
                      onDelete={handleDelete}
                      onPublishOne={(sku) => handlePublish([sku])}
                      onUpdateShipping={handleUpdateShipping}
                      onToggleVerify={handleToggleVerify}
                      onMaximizeImage={(target, index) =>
                        setLightboxState({ item: target, index, isDemo: false })
                      }
                      publishing={publishing}
                    />
                  ))}
                </div>
              ) : viewMode === 'grid' ? (
                <ListingGridView
                  items={filteredItems}
                  issuesBySku={issuesBySku}
                  settings={settings}
                  options={options}
                  onEdit={(it) => setEditingItem(it)}
                  onDelete={handleDelete}
                  onUpdateShipping={handleUpdateShipping}
                  onToggleVerify={handleToggleVerify}
                  onMaximizeImage={(target, index) =>
                    setLightboxState({ item: target, index, isDemo: false })
                  }
                />
              ) : (
                <ListingTableView
                  items={filteredItems}
                  issuesBySku={issuesBySku}
                  settings={settings}
                  options={options}
                  onQuickSave={handleQuickSave}
                  onEdit={(it) => setEditingItem(it)}
                  onDelete={handleDelete}
                  onToggleVerify={handleToggleVerify}
                  onMaximizeImage={(target, index) =>
                    setLightboxState({ item: target, index, isDemo: false })
                  }
                />
              )}
            </div>
          )}

          {tab === 'ai' && (
            <AiPhotoIntake
              tempImages={tempImages}
              options={options}
              onTempImagesChange={setTempImages}
              onItemSaved={loadWorkspace}
            />
          )}

          {tab === 'settings' && (
            <EbaySettingsPanel
              settings={settings}
              options={options}
              onSettingsUpdated={(updated) => {
                setSettings(updated);
                if (typeof getEbayOptions === 'function') {
                  void getEbayOptions(updated.marketplaceId)
                    .then(setOptions)
                    .catch(() => {});
                }
              }}
            />
          )}

          {tab === 'guide' && <EbayAgentGuide />}
        </>
      )}

      {editingItem !== undefined && (
        <ListingEditorModal
          initialItem={editingItem}
          rulesByCat={rulesByCat}
          settings={settings}
          options={options}
          onSave={handleSaveEditor}
          onClose={() => setEditingItem(undefined)}
          onRulesLoaded={(rules) =>
            setRulesByCat((prev) => ({ ...prev, [rules.categoryId]: rules }))
          }
        />
      )}

      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.item.imageUrls}
          initialIndex={lightboxState.index}
          title={lightboxState.item.title}
          onClose={() => setLightboxState(null)}
          onReplaceImage={
            lightboxState.isDemo
              ? undefined
              : async (idx, newUrl) => {
                  const snapshot = lightboxState.item;
                  const nextUrls = snapshot.imageUrls.map((u, i) => (i === idx ? newUrl : u));
                  const updated = { ...snapshot, imageUrls: nextUrls };
                  setLightboxState((prev) => (prev ? { ...prev, item: updated } : null));
                  try {
                    await handleQuickSave(updated);
                    setNotice(`Updated photo #${idx + 1} for ${updated.sku}.`);
                  } catch (err) {
                    setLightboxState((prev) => (prev ? { ...prev, item: snapshot } : null));
                    throw err;
                  }
                }
          }
        />
      )}
    </div>
  );
};

export default EbaySellerTool;
