/* global navigator */
'use client';

import React, { useEffect, useState } from 'react';
import CardSection from '@/components/ui/CardSection';
import { getEbayAgentGuide } from '@/lib/api/client';
import type { AgentGuide } from '@/lib/types/ebay';

export const EbayAgentGuide: React.FC = () => {
  const [guide, setGuide] = useState<AgentGuide | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getEbayAgentGuide()
      .then(setGuide)
      .catch(() => {
        // fallback static guide if backend offline
      });
  }, []);

  // Images are built same-origin (empty NEXT_PUBLIC_API_URL), so the prompt names the origin
  // the page was served from. Set after mount: the static export renders without `window`.
  const [apiBase, setApiBase] = useState(process.env.NEXT_PUBLIC_API_URL || '');
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_API_URL) setApiBase(window.location.origin);
  }, []);
  const agentPrompt = `You have access to the Tools eBay Seller API at ${apiBase}/api/tools/ebay.
Authenticate every request with header: Authorization: Bearer <YOUR_TOOLS_PAT>
1. Read ${apiBase}/api/tools/ebay/agent-guide and ${apiBase}/api/tools/ebay/options?marketplace=EBAY_DE for live endpoints, articleCreationRules, and canonical shipping tariffs.
2. Upload local photos via POST /api/tools/ebay/images (multipart 'file' or JSON {filename, dataBase64}) to obtain publicUrl and id.
3. Crop/rotate/split photos via POST /api/tools/ebay/images/{id}/crop, /rotate, or /split, or call POST /api/tools/ebay/analyze.
4. Search category via GET /api/tools/ebay/categories/search?q=... and rules via GET /api/tools/ebay/categories/{id}/rules.
5. Check active prices via POST /api/tools/ebay/price-check.
6. Create/update catalog entries via POST /api/tools/ebay/items using exact shippingService/shippingCost from /options (e.g. DE_DHLPackchen, DE_DPBuecherWarensendung, DE_DHLPaket, DE_Pickup), non-empty brand ('Markenlos' if unbranded), single-value aspects (Farbe, Marke, Produktart max 1 value), and no literal '|' inside aspect values.
7. Validate with POST /api/tools/ebay/validate and export Seller Hub CSV via POST /api/tools/ebay/export-csv (requires public HTTPS image URLs / PUBLIC_BASE_URL) or publish directly via POST /api/tools/ebay/publish.`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(agentPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in test env
    }
  };

  return (
    <div className="space-y-6">
      <CardSection title="Human Workflow Guide (Photo → Listing → eBay)" gradient="from-sky-400 to-indigo-500">
        <ol className="list-decimal pl-5 space-y-2 text-sm" style={{ color: 'var(--fg-secondary)' }}>
          <li>
            <strong>Stage Photos:</strong> Upload photos in <em>AI Photo Intake</em> (hosted temporarily with automatic expiry) or link Google Drive / HTTPS URLs. Split or crop multi-item photos into individual tiles.
          </li>
          <li>
            <strong>AI Vision Detection:</strong> Connect any OpenAI-compatible Vision model (Gemini, OpenAI, OpenRouter, or local Ollama) in <em>Settings &amp; Keys</em>, then click <em>Detect Articles &amp; Draft Listings</em>.
          </li>
          <li>
            <strong>Review Preview Cards:</strong> Inspect each preview card (pictures, price, auction start bid, condition, specifics, and sanitized HTML description). Edit inline or open the full editor with live eBay Category Search and Price Check.
          </li>
          <li>
            <strong>Validate &amp; Export or Publish:</strong> Click <em>Validate All</em> (0 errors required), then either download the UTF-8 BOM Seller Hub CSV (upload at <code>ebay.de/sh/reports/uploads</code> and import the report back so listed SKUs are never duplicated) or click <em>Publish via eBay API</em> when your user OAuth &amp; business policies are configured.
          </li>
        </ol>
      </CardSection>

      <CardSection title="Connect Any Remote AI Agent (PAT + REST API)" gradient="from-purple-500 to-pink-600">
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--fg-secondary)' }}>
            Forward any external AI agent (Claude Code, Codex, OpenClaw, n8n, or a custom script on another device) to this server using a Personal Access Token (<code>tools_pat_...</code>) from <em>Settings &amp; Keys</em>.
          </p>

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
              Ready-to-paste Agent Prompt &amp; Endpoint Contract
            </span>
            <button type="button" onClick={handleCopy} className="btn-ghost py-1 px-3 text-xs">
              {copied ? 'Copied ✓' : 'Copy Prompt'}
            </button>
          </div>

          <pre
            className="p-3 rounded-xl text-xs font-mono overflow-x-auto whitespace-pre-wrap"
            style={{ background: 'var(--input-bg)', border: '1px solid var(--card-border)' }}
          >
            {agentPrompt}
          </pre>

          {guide && (
            <div className="space-y-2 text-xs">
              <div className="font-semibold" style={{ color: 'var(--fg)' }}>
                Live Server Discovery ({guide.name} v{guide.version})
              </div>
              <ul className="space-y-1 font-mono" style={{ color: 'var(--muted)' }}>
                {Object.entries(guide.endpoints).map(([k, v]) => (
                  <li key={k}>
                    <strong>{k}:</strong> {v}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </CardSection>
    </div>
  );
};

export default EbayAgentGuide;
