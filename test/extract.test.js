import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extractFromHtml, parseRobots, isAllowedByRobots } from '../src/extract.js';

const fixture = await readFile(new URL('./fixtures/sample.html', import.meta.url), 'utf8');

test('extracts contacts, tech, socials, links and score from fixture HTML', () => {
  const r = extractFromHtml(fixture, 'https://acmedental.example.in/', { server: 'nginx' });
  assert.equal(r.domain, 'acmedental.example.in');
  assert.equal(r.businessName, 'Acme Dental Studio');
  assert.ok(r.emailAddresses.includes('sales@acmedental.example.in'));
  assert.ok(r.emailAddresses.includes('support@acmedental.example.in'), 'obfuscated [at] email decoded');
  assert.ok(r.phoneNumbers.some((p) => p.includes('9822012345')));
  assert.ok(r.socials.whatsapp.includes('wa.me'));
  assert.ok(r.socials.linkedin.includes('linkedin.com/company/acme-dental'));
  assert.ok(r.techStack.includes('WordPress'));
  assert.ok(r.techStack.includes('WooCommerce'));
  assert.ok(r.techStack.includes('Google Analytics'));
  assert.ok(r.techStack.includes('Meta Pixel'));
  assert.ok(r.techStack.includes('Nginx'));
  assert.equal(r.contactPageUrl, 'https://acmedental.example.in/contact-us');
  assert.equal(r.careersPageUrl, 'https://acmedental.example.in/careers');
  assert.equal(r.signals.hiringSignal, true);
  assert.equal(r.signals.hasEcommerce, true);
  assert.ok(r.address.includes('Pune'));
  assert.ok(r.outreachScore >= 90, `score was ${r.outreachScore}`);
});

test('robots.txt: disallowed path blocked, allowed path passes, specific agent wins', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/public.html\n\nUser-agent: WebsiteLeadEnricher\nDisallow: /no-bots/\n');
  assert.equal(isAllowedByRobots(groups, '/private/secret'), false);
  assert.equal(isAllowedByRobots(groups, '/private/public.html'), true);
  assert.equal(isAllowedByRobots(groups, '/about'), true);
  assert.equal(isAllowedByRobots(groups, '/no-bots/page'), false);
});

test('private IPs are recognised for SSRF guard', async () => {
  process.env.ALLOW_PRIVATE_HOSTS = '1';
  const { isPrivateIp } = await import('../src/enrich.js');
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('end-to-end enrich against a local fixture server (incl. contact page merge)', async () => {
  process.env.ALLOW_PRIVATE_HOSTS = '1';
  const { enrichMany } = await import('../src/enrich.js');
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end('User-agent: *\nDisallow: /blocked/\n'); }
    if (req.url === '/contact-us') return res.end('<html><body><a href="mailto:extra@acmedental.example.in">extra</a></body></html>');
    if (req.url.startsWith('/blocked')) return res.end('<html><body>secret</body></html>');
    return res.end(fixture.replaceAll('https://acmedental.example.in', ''));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const results = await enrichMany(
      [`http://127.0.0.1:${port}/`, `http://127.0.0.1:${port}/blocked/page`],
      { includeContactPage: true, timeoutMs: 5000 }
    );
    assert.equal(results[0].status, 'success');
    assert.ok(results[0].emailAddresses.includes('extra@acmedental.example.in'), 'contact-page email merged');
    assert.equal(results[0].contactPageChecked, true);
    assert.equal(results[1].status, 'skipped-robots');
  } finally {
    server.close();
  }
});
