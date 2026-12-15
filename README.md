# Website Lead Enricher — Tech Stack, Contacts & Outreach Signals

Turn a plain list of company websites into outreach-ready B2B leads. Give this Actor the websites you already have — from a directory, a Google search, a trade-show list, or your CRM — and it enriches each one with the public business contact details and buying signals an agency, freelancer, or sales rep actually needs before sending the first message.

## Who this is for

- **Agencies and freelancers** prospecting local businesses (clinics, restaurants, real estate, salons, coaching institutes, e-commerce stores) who need to know: is there a public email or WhatsApp number, what is the site built on, and are they already spending on marketing?
- **B2B sales and lead-gen teams** cleaning and scoring a raw domain list before importing it into a CRM or outreach tool.
- **Automation builders** who want a cheap enrichment step inside Make, n8n, Zapier, or a custom pipeline via the Apify API.

## What you get for every website

- **Public contact emails** (from `mailto:` links, visible page text, and common `[at]` obfuscation), flagged role-based (`sales@`, `info@`, `support@`…) or named
- **Public phone numbers** from `tel:` links, normalized
- **WhatsApp, LinkedIn, Instagram, Facebook, X, YouTube, Telegram, GitHub** profile links
- **Tech stack detection**: WordPress, WooCommerce, Shopify, Wix, Squarespace, Webflow, Next.js, React, Vue, Angular, jQuery, Bootstrap, Nginx, Apache, Cloudflare, and more
- **Marketing signals**: Google Analytics, Google Tag Manager, Meta Pixel, Hotjar, live-chat tools (Intercom, Crisp, Tawk.to, Zendesk, HubSpot), payment gateways (Stripe, Razorpay, PayPal)
- **Business identity**: name, address, and social profiles from schema.org structured data when the site publishes it
- **Key pages**: contact, about, pricing, careers (a hiring/growth signal), and blog URLs
- **Outreach score (0–100)** with plain-English reasons, so you can sort 500 domains and message the reachable, marketing-active ones first
- **Honest status per URL**: `success`, `skipped-robots`, or `error` with the exact reason — no silent empty rows

Optionally, the Actor also checks the site's own linked contact page (same domain only) and merges any extra public emails, phones, and social links it finds there.

## How it works

1. Paste company website URLs (bare domains like `example.com` work too), up to 500 per run. Duplicates are removed automatically.
2. For each site, the Actor checks `robots.txt` first and skips any path the site disallows.
3. It fetches the public homepage (and optionally the linked contact page), extracts the fields above, scores the lead, and saves one dataset item per URL.
4. Export the dataset as CSV, JSON, or Excel, or pull it via API into your CRM/automation.

## Input example

```json
{
  "urls": ["https://example.com", "acmedental.example.in"],
  "maxUrls": 100,
  "includeContactPage": true,
  "concurrency": 3,
  "timeoutSecs": 15
}
```

## Output example (trimmed)

```json
{
  "inputUrl": "https://acmedental.example.in",
  "status": "success",
  "domain": "acmedental.example.in",
  "businessName": "Acme Dental Studio",
  "emailAddresses": ["sales@acmedental.example.in", "support@acmedental.example.in"],
  "phoneNumbers": ["+919822012345"],
  "socials": { "whatsapp": "https://wa.me/919822012345", "linkedin": "https://www.linkedin.com/company/acme-dental" },
  "techStack": ["WordPress", "WooCommerce", "Google Analytics", "Meta Pixel", "Nginx"],
  "signals": { "hasContactEmail": true, "hasWhatsApp": true, "hasAdsPixel": true, "hiringSignal": true },
  "outreachScore": 100,
  "scoreReasons": ["public contact email found", "WhatsApp contact link", "analytics/ads tracking installed (marketing-active)"]
}
```

## Pricing

Pay per event: you are charged only for each **successfully enriched website** (`website-enriched` event). URLs that fail, time out, or are blocked by robots.txt still appear in your dataset with an explanation, but they do not trigger the enrichment charge. Suggested launch price: **$0.01 per enriched website ($10 per 1,000)** — set in the Apify Console monetization tab; see `PUBLISH-CHECKLIST.md` in the source repo.

## Responsible use & limitations (read this)

- This Actor reads **public pages only** from URLs **you** provide. It does not log in, solve CAPTCHAs, rotate proxies to evade blocks, or access anything behind authentication. It respects `robots.txt`, identifies itself with an honest User-Agent, and caps concurrency.
- Only submit websites you have a legitimate reason to process, and use the results in line with applicable law (e.g. GDPR, CAN-SPAM, India's DPDP Act) and each site's terms. Publicly listed business contact details are still personal data in some jurisdictions — you are responsible for how you contact people.
- Extraction is from static HTML. Contact details rendered only by JavaScript, hidden behind forms, or shown as images will not be found. A missing email means "not publicly listed in the page HTML", not "this business has no email".
- Tech detection is signature-based and best-effort; treat it as a strong hint, not a guarantee.
- Private/internal IP addresses, localhost, non-standard ports, and credential-embedded URLs are blocked by design.

## Support

Found a site where extraction clearly missed public contact details? Open an issue with the URL and what was missed, and it will be investigated. Feature requests (more tech signatures, extra signals) are welcome.
