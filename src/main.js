// Entry point. On Apify: uses the official SDK (Actor.init/getInput/pushData).
// Locally (no token, SDK not installed): reads INPUT_FILE or examples/input.json
// and writes OUTPUT_FILE or output.json, so the MVP is testable at $0.
import { readFile, writeFile } from 'node:fs/promises';
import { enrichMany } from './enrich.js';

function collectUrls(input = {}) {
  const urls = [];
  if (Array.isArray(input.urls)) urls.push(...input.urls);
  if (Array.isArray(input.startUrls)) {
    for (const item of input.startUrls) urls.push(typeof item === 'string' ? item : item?.url);
  }
  if (typeof input.url === 'string') urls.push(input.url);
  return urls.filter(Boolean);
}

async function chargeSuccess(Actor) {
  // Pay-per-event: charge only for a successfully enriched website.
  // Guarded so local runs and unconfigured pricing never crash the run.
  try {
    if (typeof Actor.charge === 'function') {
      await Actor.charge({ eventName: 'website-enriched', count: 1 });
    } else if (typeof Actor.addChargeForEvent === 'function') {
      await Actor.addChargeForEvent({ eventName: 'website-enriched', count: 1 });
    }
  } catch (err) {
    console.warn(`Charge event skipped: ${err?.message || err}`);
  }
}

async function runWithInput(input, pushResult) {
  const urls = collectUrls(input);
  if (!urls.length) throw new Error('No URLs provided. Add at least one company website URL in the "urls" input.');
  const results = await enrichMany(urls, {
    maxUrls: input.maxUrls,
    concurrency: input.concurrency,
    timeoutMs: Math.min(Math.max(Number(input.timeoutSecs) || 15, 5), 60) * 1000,
    includeContactPage: input.includeContactPage !== false,
    onResult: pushResult,
  });
  const ok = results.filter((r) => r.status === 'success').length;
  console.log(`Done: ${ok}/${results.length} websites enriched successfully.`);
  return results;
}

async function main() {
  let Actor = null;
  if (process.env.LOCAL_RUN !== '1') {
    try { ({ Actor } = await import('apify')); } catch { Actor = null; }
  }

  if (Actor) {
    await Actor.init();
    try {
      const input = (await Actor.getInput()) || {};
      await runWithInput(input, async (result) => {
        await Actor.pushData(result);
        if (result.status === 'success') await chargeSuccess(Actor);
      });
    } finally {
      await Actor.exit();
    }
    return;
  }

  const inputFile = process.env.INPUT_FILE || process.argv[2] || 'examples/input.json';
  const outputFile = process.env.OUTPUT_FILE || 'output.json';
  const input = JSON.parse(await readFile(inputFile, 'utf8'));
  const results = await runWithInput(input, null);
  await writeFile(outputFile, JSON.stringify(results, null, 2));
  console.log(`Local mode: wrote ${results.length} result(s) to ${outputFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
