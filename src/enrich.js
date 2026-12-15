// Network layer: public pages only, robots.txt respected, SSRF-guarded,
// no login, no CAPTCHA solving, no proxy rotation, polite concurrency.
import { lookup } from 'node:dns/promises';
import { extractFromHtml, parseRobots, isAllowedByRobots } from './extract.js';

export const USER_AGENT = 'WebsiteLeadEnricher/0.1 (+https://apify.com/store; public business contact enrichment; respects robots.txt)';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
// Test-only escape hatch (local fixture server). Never exposed in input schema.
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_HOSTS === '1';

export function isPrivateIp(ip) {
  const v4 = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
      || a >= 224;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')
    || lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:192.168.');
}

export async function assertPublicUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error(`Invalid URL: ${rawUrl}`); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http/https URLs are supported');
  if (url.username || url.password) throw new Error('URLs with embedded credentials are not supported');
  const host = url.hostname.toLowerCase();
  if (!ALLOW_PRIVATE) {
    if (host === 'localhost' || host.endsWith('.local') || host === 'metadata.google.internal') {
      throw new Error('Private/internal hosts are blocked');
    }
    if (url.port && !['80', '443'].includes(url.port)) throw new Error('Only standard ports 80/443 are supported');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
      if (isPrivateIp(host.replace(/^\[|\]$/g, ''))) throw new Error('Private/internal IPs are blocked');
    } else {
      const records = await lookup(host, { all: true }).catch(() => []);
      if (!records.length) throw new Error(`DNS lookup failed for ${host}`);
      if (records.some((r) => isPrivateIp(r.address))) throw new Error('Host resolves to a private/internal IP (blocked)');
    }
  }
  return url;
}

async function fetchLimited(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
    });
    return { res, controller, timer };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function readBodyCapped(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_HTML_BYTES) { await reader.cancel(); break; }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchPublicPage(rawUrl, timeoutMs = 15000, { acceptText = false } = {}) {
  let url = await assertPublicUrl(rawUrl);
  let redirects = 0;
  for (;;) {
    const { res, timer } = await fetchLimited(url.toString(), timeoutMs);
    try {
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location || redirects >= 5) throw new Error(`Too many redirects (last status ${res.status})`);
        redirects += 1;
        url = await assertPublicUrl(new URL(location, url).toString()); // re-validate every hop
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const html = /text\/html|application\/xhtml/i.test(contentType) || !contentType
        || (acceptText && /text\/plain/i.test(contentType))
        ? await readBodyCapped(res) : '';
      const headers = {};
      for (const key of ['server', 'cf-ray', 'x-shopify-stage', 'content-type']) {
        const v = res.headers.get(key);
        if (v) headers[key] = v;
      }
      return { status: res.status, finalUrl: url.toString(), html, headers, redirects, contentType };
    } finally {
      clearTimeout(timer);
    }
  }
}

const robotsCache = new Map();
export async function robotsAllows(urlString, timeoutMs = 10000) {
  const url = new URL(urlString);
  const origin = url.origin;
  if (!robotsCache.has(origin)) {
    robotsCache.set(origin, (async () => {
      try {
        const page = await fetchPublicPage(new URL('/robots.txt', origin).toString(), timeoutMs, { acceptText: true });
        return page.status === 200 ? parseRobots(page.html) : [];
      } catch { return []; } // unreachable robots.txt = no restrictions stated
    })());
  }
  const groups = await robotsCache.get(origin);
  return isAllowedByRobots(groups, url.pathname + url.search);
}

function normalizeInputUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export async function enrichOne(rawUrl, options = {}) {
  const started = Date.now();
  const inputUrl = normalizeInputUrl(rawUrl);
  const base = { inputUrl, status: 'error', error: null, robotsChecked: true, robotsAllowed: null };
  try {
    if (!inputUrl) throw new Error('Empty URL');
    const allowed = await robotsAllows(inputUrl, options.timeoutMs);
    base.robotsAllowed = allowed;
    if (!allowed) {
      return { ...base, status: 'skipped-robots', error: 'Disallowed by robots.txt for this path', responseTimeMs: Date.now() - started };
    }
    const page = await fetchPublicPage(inputUrl, options.timeoutMs);
    if (page.status >= 400) throw new Error(`HTTP ${page.status} from ${page.finalUrl}`);
    if (!page.html) throw new Error(`No HTML returned (content-type: ${page.contentType || 'unknown'})`);
    const data = extractFromHtml(page.html, page.finalUrl, page.headers);

    let contactPageChecked = false;
    if (options.includeContactPage && data.contactPageUrl
        && new URL(data.contactPageUrl).origin === new URL(page.finalUrl).origin
        && data.contactPageUrl !== page.finalUrl) {
      try {
        if (await robotsAllows(data.contactPageUrl, options.timeoutMs)) {
          const contact = await fetchPublicPage(data.contactPageUrl, options.timeoutMs);
          if (contact.status < 400 && contact.html) {
            const extra = extractFromHtml(contact.html, contact.finalUrl, contact.headers);
            const seenEmails = new Set(data.emailAddresses);
            for (const e of extra.emails) if (!seenEmails.has(e.email)) { data.emails.push({ ...e, source: 'contact-page' }); data.emailAddresses.push(e.email); }
            const seenPhones = new Set(data.phones.map((p) => p.digits));
            for (const p of extra.phones) if (!seenPhones.has(p.digits)) { data.phones.push({ ...p, source: 'contact-page' }); data.phoneNumbers.push(p.phone); }
            for (const [k, v] of Object.entries(extra.socials)) if (!data.socials[k]) data.socials[k] = v;
            data.signals.hasContactEmail = data.emails.length > 0;
            data.signals.hasPhone = data.phones.length > 0;
            data.signals.hasWhatsApp = Boolean(data.socials.whatsapp);
            contactPageChecked = true;
          }
        }
      } catch { /* contact page is best-effort; homepage result still valid */ }
    }

    return {
      ...base,
      ...data,
      status: 'success',
      httpStatus: page.status,
      redirectCount: page.redirects,
      htmlBytes: Buffer.byteLength(page.html),
      contactPageChecked,
      responseTimeMs: Date.now() - started,
      extractedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { ...base, error: String(err?.message || err), responseTimeMs: Date.now() - started, extractedAt: new Date().toISOString() };
  }
}

export async function enrichMany(urls, options = {}) {
  const maxUrls = Math.min(Math.max(Number(options.maxUrls) || 100, 1), 500);
  const concurrency = Math.min(Math.max(Number(options.concurrency) || 3, 1), 5);
  const list = [...new Set((urls || []).map(normalizeInputUrl).filter(Boolean))].slice(0, maxUrls);
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      results[i] = await enrichOne(list[i], options);
      if (options.onResult) await options.onResult(results[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length || 1) }, worker));
  return results;
}
