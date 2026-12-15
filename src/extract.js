// Pure extraction logic: no network, no Apify SDK. Fully unit-testable offline.

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s().-]?)?(?:\(?\d{2,5}\)?[\s().-]?){2,4}\d{2,5}/g;
const ROLE_PREFIXES = ['info', 'sales', 'support', 'contact', 'hello', 'admin', 'office', 'enquiry', 'enquiries', 'inquiry', 'marketing', 'hr', 'careers', 'jobs', 'help', 'team', 'business', 'connect'];
const EMAIL_BLOCKLIST = ['example.com', 'example.org', 'sentry.io', 'wixpress.com', 'domain.com', 'yourdomain.com', 'email.com', 'test.com', 'localhost'];
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|ico|css|js)$/i;

export function decodeEntities(s = '') {
  return String(s)
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

export function stripTags(html = '') {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

function metaContent(html, key) {
  const re = new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  if (!tag) return null;
  const m = tag.match(/content\s*=\s*["']([^"']*)["']/i);
  return m ? decodeEntities(m[1]).trim() || null : null;
}

export function extractEmails(html) {
  const found = new Map();
  const add = (raw, source) => {
    const email = decodeEntities(String(raw)).trim().toLowerCase().replace(/[.,;:)\]]+$/, '');
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return;
    if (IMAGE_EXT.test(email)) return;
    const domain = email.split('@')[1];
    if (EMAIL_BLOCKLIST.some((b) => domain === b || domain.endsWith('.' + b))) return;
    if (/^[0-9a-f]{16,}@/.test(email)) return; // tracking / hash addresses
    if (!found.has(email)) {
      const local = email.split('@')[0];
      found.set(email, { email, roleBased: ROLE_PREFIXES.includes(local), source });
    }
  };
  for (const m of html.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi)) add(m[1], 'mailto');
  const text = stripTags(html);
  for (const m of text.matchAll(EMAIL_RE)) add(m[0], 'page-text');
  // Common obfuscation: name [at] domain [dot] com
  for (const m of text.matchAll(/([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\sdot\s)\s*([a-zA-Z]{2,})/g)) {
    add(`${m[1]}@${m[2]}.${m[3]}`, 'obfuscated-text');
  }
  for (const m of text.matchAll(/([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\))\s*([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g)) {
    add(`${m[1]}@${m[2]}`, 'obfuscated-text');
  }
  return [...found.values()];
}

export function extractPhones(html) {
  const found = new Map();
  const add = (raw, source) => {
    const cleaned = decodeEntities(String(raw)).trim();
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return;
    if (/^(\d)\1+$/.test(digits)) return;
    if (/^(19|20)\d{6}$/.test(digits)) return; // date-like
    const key = digits;
    if (!found.has(key)) found.set(key, { phone: cleaned.startsWith('+') ? '+' + digits : cleaned, digits, source });
  };
  for (const m of html.matchAll(/href\s*=\s*["']tel:([^"']+)/gi)) add(m[1], 'tel-link');
  return [...found.values()];
}

const SOCIAL_PATTERNS = [
  ['linkedin', /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[^\s"'<>]+/i],
  ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/[^\s"'<>]+/i],
  ['facebook', /https?:\/\/(?:www\.|m\.)?facebook\.com\/[^\s"'<>]+/i],
  ['x', /https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^\s"'<>]+/i],
  ['youtube', /https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)[^\s"'<>]+/i],
  ['whatsapp', /https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send)[^\s"'<>]*/i],
  ['telegram', /https?:\/\/t\.me\/[^\s"'<>]+/i],
  ['github', /https?:\/\/(?:www\.)?github\.com\/[^\s"'<>]+/i],
];

export function extractSocials(html) {
  const out = {};
  for (const [name, re] of SOCIAL_PATTERNS) {
    const m = html.match(re);
    if (m) out[name] = decodeEntities(m[0]).replace(/[.,;)\]]+$/, '');
  }
  return out;
}

const TECH_SIGNATURES = [
  ['WordPress', /wp-content|wp-includes|wordpress/i],
  ['WooCommerce', /woocommerce/i],
  ['Shopify', /cdn\.shopify\.com|shopify/i],
  ['Wix', /static\.wixstatic\.com|wix\.com/i],
  ['Squarespace', /squarespace/i],
  ['Webflow', /webflow/i],
  ['Next.js', /\/_next\/|__NEXT_DATA__/],
  ['Nuxt', /\/_nuxt\/|__NUXT__/],
  ['React', /react(?:\.production|\.development)?(?:\.min)?\.js|data-reactroot/i],
  ['Vue.js', /vue(?:\.runtime)?(?:\.min)?\.js|data-v-[0-9a-f]{8}/i],
  ['Angular', /ng-version|angular(?:\.min)?\.js/i],
  ['jQuery', /jquery(?:-\d[\d.]*)?(?:\.min)?\.js/i],
  ['Bootstrap', /bootstrap(?:\.min)?\.(?:css|js)/i],
  ['Google Analytics', /googletagmanager\.com\/gtag|google-analytics\.com|gtag\(/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]+/],
  ['Meta Pixel', /connect\.facebook\.net|fbq\(/i],
  ['Hotjar', /static\.hotjar\.com|hotjar/i],
  ['HubSpot', /js\.hs-scripts\.com|hubspot/i],
  ['Intercom', /widget\.intercom\.io|intercom/i],
  ['Crisp', /client\.crisp\.chat|crisp/i],
  ['Tawk.to', /embed\.tawk\.to/i],
  ['Zendesk', /static\.zdassets\.com|zendesk/i],
  ['Stripe', /js\.stripe\.com|stripe/i],
  ['Razorpay', /checkout\.razorpay\.com|razorpay/i],
  ['PayPal', /paypal\.com\/sdk|paypalobjects/i],
  ['Cloudflare', /cloudflare/i],
];

export function detectTech(html, headers = {}) {
  const tech = [];
  for (const [name, re] of TECH_SIGNATURES) if (re.test(html)) tech.push(name);
  const server = String(headers.server || '');
  if (/nginx/i.test(server)) tech.push('Nginx');
  if (/apache/i.test(server)) tech.push('Apache');
  if (headers['cf-ray'] && !tech.includes('Cloudflare')) tech.push('Cloudflare');
  if (headers['x-shopify-stage'] && !tech.includes('Shopify')) tech.push('Shopify');
  return [...new Set(tech)];
}

export function extractSchemaOrg(html) {
  const orgs = [];
  for (const m of html.matchAll(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(decodeEntities(m[1]).trim());
      const items = Array.isArray(data) ? data : (data['@graph'] || [data]);
      for (const item of items) {
        const type = String(item?.['@type'] || '');
        if (/Organization|LocalBusiness|Corporation|Store|Restaurant|ProfessionalService/i.test(type)) {
          orgs.push({
            type,
            name: item.name || null,
            email: item.email || null,
            telephone: item.telephone || null,
            address: typeof item.address === 'object'
              ? [item.address.streetAddress, item.address.addressLocality, item.address.addressRegion, item.address.postalCode, item.address.addressCountry].filter(Boolean).join(', ') || null
              : (item.address || null),
            sameAs: Array.isArray(item.sameAs) ? item.sameAs : (item.sameAs ? [item.sameAs] : []),
          });
        }
      }
    } catch { /* invalid JSON-LD is common; ignore */ }
  }
  return orgs;
}

export function extractKeyLinks(html, baseUrl) {
  const links = { contactPageUrl: null, aboutPageUrl: null, pricingPageUrl: null, careersPageUrl: null, blogUrl: null };
  const rules = [
    ['contactPageUrl', /contact|get-in-touch|reach-us/i],
    ['aboutPageUrl', /about|who-we-are|our-story/i],
    ['pricingPageUrl', /pricing|plans/i],
    ['careersPageUrl', /careers?|jobs|hiring|join-us|work-with-us/i],
    ['blogUrl', /blog|insights|articles/i],
  ];
  for (const m of html.matchAll(/<a[^>]+href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let href;
    try { href = new URL(decodeEntities(m[1]), baseUrl); } catch { continue; }
    if (!/^https?:$/.test(href.protocol)) continue;
    const haystack = href.pathname + ' ' + stripTags(m[2]);
    for (const [key, re] of rules) {
      if (!links[key] && re.test(haystack)) links[key] = href.toString();
    }
  }
  return links;
}

export function scoreLead({ emails, phones, socials, tech, links, schemaOrg, isHttps }) {
  let score = 0;
  const reasons = [];
  const add = (pts, reason) => { score += pts; reasons.push(reason); };
  if (emails.length) add(25, 'public contact email found');
  if (phones.length) add(15, 'public phone number found');
  if (socials.whatsapp) add(10, 'WhatsApp contact link');
  if (Object.keys(socials).filter((k) => k !== 'whatsapp').length) add(10, 'social profiles linked');
  if (links.contactPageUrl) add(10, 'dedicated contact page');
  if (isHttps) add(5, 'HTTPS enabled');
  if (tech.some((t) => ['Google Analytics', 'Google Tag Manager', 'Meta Pixel'].includes(t))) add(10, 'analytics/ads tracking installed (marketing-active)');
  if (tech.some((t) => ['WooCommerce', 'Shopify', 'Stripe', 'Razorpay', 'PayPal'].includes(t))) add(5, 'e-commerce or payments detected');
  if (schemaOrg.length) add(5, 'structured business data (schema.org)');
  if (links.careersPageUrl) add(5, 'careers page (possible hiring/growth signal)');
  return { outreachScore: Math.min(100, score), scoreReasons: reasons };
}

export function extractFromHtml(html, finalUrl, headers = {}) {
  const url = new URL(finalUrl);
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim() || null;
  const emails = extractEmails(html);
  const phones = extractPhones(html);
  const socials = extractSocials(html);
  const tech = detectTech(html, headers);
  const schemaOrg = extractSchemaOrg(html);
  const links = extractKeyLinks(html, finalUrl);
  const isHttps = url.protocol === 'https:';
  const { outreachScore, scoreReasons } = scoreLead({ emails, phones, socials, tech, links, schemaOrg, isHttps });
  return {
    domain: url.hostname.replace(/^www\./, ''),
    finalUrl,
    isHttps,
    title,
    metaDescription: metaContent(html, 'description'),
    ogTitle: metaContent(html, 'og:title'),
    ogDescription: metaContent(html, 'og:description'),
    language: html.match(/<html[^>]+lang\s*=\s*["']([^"']+)["']/i)?.[1] || null,
    businessName: schemaOrg[0]?.name || metaContent(html, 'og:site_name') || null,
    emails,
    emailAddresses: emails.map((e) => e.email),
    phones,
    phoneNumbers: phones.map((p) => p.phone),
    socials,
    techStack: tech,
    schemaOrg,
    address: schemaOrg[0]?.address || null,
    ...links,
    signals: {
      hasContactEmail: emails.length > 0,
      hasPhone: phones.length > 0,
      hasWhatsApp: Boolean(socials.whatsapp),
      hasLiveChat: tech.some((t) => ['Intercom', 'Crisp', 'Tawk.to', 'Zendesk', 'HubSpot'].includes(t)),
      hasAnalytics: tech.some((t) => ['Google Analytics', 'Google Tag Manager'].includes(t)),
      hasAdsPixel: tech.includes('Meta Pixel'),
      hasEcommerce: tech.some((t) => ['WooCommerce', 'Shopify'].includes(t)),
      hiringSignal: Boolean(links.careersPageUrl),
    },
    outreachScore,
    scoreReasons,
  };
}

// --- robots.txt -----------------------------------------------------------
export function parseRobots(text) {
  const groups = [];
  let current = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
    } else if (current && (field === 'disallow' || field === 'allow')) {
      current.rules.push({ type: field, path: value });
    }
  }
  return groups;
}

function robotsPatternMatches(pattern, path) {
  if (!pattern) return false;
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

export function isAllowedByRobots(groups, path, agentToken = 'websiteleadenricher') {
  // Conservative: apply wildcard AND agent-specific groups together.
  // Stricter than RFC 9309 group selection, so we never fetch a path
  // that either group disallows.
  const use = groups.filter((g) => g.agents.includes(agentToken) || g.agents.includes('*'));
  let best = null;
  for (const group of use) {
    for (const rule of group.rules) {
      if (robotsPatternMatches(rule.path, path)) {
        if (!best || rule.path.length > best.path.length) best = rule;
      }
    }
  }
  if (!best) return true;
  return best.type === 'allow';
}
