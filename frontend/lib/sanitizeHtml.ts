/**
 * Strict allowlist HTML sanitizer for rendering eBay listing description previews.
 * Strips dangerous tags (script, style, iframe, object, embed, form, svg, math),
 * all event handler attributes (on*), and unsafe URL protocols.
 */

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'h3',
  'h4',
  'span',
  'div',
]);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&(?!(?:amp|lt|gt|quot|#39|apos|nbsp|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeListingHtml(input: string): string {
  if (!input || typeof input !== 'string') return '';

  // Remove HTML comments
  let cleaned = input.replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous container tags along with their inner content
  for (const tag of DROP_WITH_CONTENT_TAGS) {
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairRe, '').replace(selfRe, '');
  }

  // Process remaining tags: allowlist only, strip all attributes
  let out = '';
  let lastIndex = 0;
  const tagRe = /<\/?([a-zA-Z0-9-]+)(?:\s[^>]*)?\/?>/g;

  for (const match of cleaned.matchAll(tagRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += escapeHtml(cleaned.slice(lastIndex, idx));
    }
    lastIndex = idx + match[0].length;

    const full = match[0];
    const tagName = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tagName)) {
      continue;
    }
    const isClosing = full.startsWith('</');
    if (tagName === 'br') {
      out += '<br />';
    } else if (isClosing) {
      out += `</${tagName}>`;
    } else {
      out += `<${tagName}>`;
    }
  }

  if (lastIndex < cleaned.length) {
    out += escapeHtml(cleaned.slice(lastIndex));
  }

  return out;
}
