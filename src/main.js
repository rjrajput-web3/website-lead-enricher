// Entry point. On Apify: uses the official SDK (Actor.init/getInput/pushData).
// Locally (LOCAL_RUN=1 or SDK missing outside Apify): reads INPUT_FILE or
// examples/input.json and writes OUTPUT_FILE or output.json, testable at $0.
//
// Bug fixed 2026-12-16: the old code called Actor.exit() in a `finally`
// block, which exits the process with code 0 and therefore masked any
// error thrown while processing input. A run with unusable input (for
// example the platform's placeholder example input) then reported
// SUCCEEDED with an empty dataset instead of failing loudly. Errors now
// go through Actor.fail(), input shapes are parsed defensively, and an
// empty URL list falls back to the schema default so the dataset is
// never silently empty.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { enrichMany } from './enrich.js';

export const DEFAULT_URLS = ['https://example.com'];

function splitUrlString(value) {
  return String(value).split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
}

export function collectUrls(input = {}) {
  const urls = [];
  const add = (item) => {
    if (typeof item === 'string') urls.push(...splitUrlString(item));
    else if (item && typeof item.url === 'string') urls.push(...splitUrlString(item.url));
  };
  if (Array.isArray(input.urls)) input.urls.forEach(add);
  else if (typeof input.urls === 'string') add(input.urls);
  if (Array.isArray(input.startUrls)) input.startUrls.forEach(add);
  else if (typeof input.startUrls === 'string') add(input.startUrls);
  if (typeof input.url === 'string') add(input.url);
  if (Array.isArray(input.websites)) input.websites.forEach(add);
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

export async function runWithInput(input = {}, pushResult = null) {
  let urls = collectUrls(input);
  if (!urls.length) {
    console.warn('No URLs found in input (keys: '
      + `${Object.keys(input).join(', ') || 'none'}); `
      + `falling back to default ${DEFAULT_URLS.join(', ')}`);
    urls = [...DEFAULT_URLS];
  }
  console.log(`Enriching ${urls.length} URL(s): ${urls.slice(0, 5).join(', ')}${urls.length > 5 ? ', ...' : ''}`);

  let pushed = 0;
  let pushFailures = 0;
  const onResult = pushResult ? async (result) => {
    try {
      await pushResult(result);
      pushed += 1;
    } catch (err) {
      pushFailures += 1;
      console.error(`Failed to save result for ${result.inputUrl}: ${err?.message || err}`);
    }
  } : null;

  const results = await enrichMany(urls, {
    maxUrls: input.maxUrls,
    concurrency: input.concurrency,
    timeoutMs: Math.min(Math.max(Number(input.timeoutSecs) || 15, 5), 60) * 1000,
    includeContactPage: input.includeContactPage !== false,
    onResult,
  });
  const ok = results.filter((r) => r.status === 'success').length;
  console.log(`Done: ${ok}/${results.length} websites enriched successfully`
    + (pushResult ? `, ${pushed} item(s) saved to dataset, ${pushFailures} save failure(s).` : '.'));
  if (pushResult && pushed === 0) {
    throw new Error(`No results could be saved to the dataset (${pushFailures} save failure(s) for ${results.length} URL(s))`);
  }
  return results;
}

function isOnApifyPlatform() {
  return Boolean(process.env.APIFY_ACTOR_RUN_ID || process.env.ACTOR_RUN_ID
    || process.env.APIFY_TOKEN || process.env.ACTOR_ID);
}

async function main() {
  let Actor = null;
  if (process.env.LOCAL_RUN !== '1') {
    try {
      ({ Actor } = await import('apify'));
    } catch (err) {
      if (isOnApifyPlatform()) {
        // Never fall back to local file mode on the platform: that writes
        // output.json inside the container and leaves the dataset empty
        // while the run still reports success.
        throw new Error(`Apify SDK failed to load on the platform: ${err?.message || err}`);
      }
      Actor = null;
    }
  }

  if (Actor && (isOnApifyPlatform() || process.env.LOCAL_RUN !== '1')) {
    await Actor.init();
    try {
      const input = (await Actor.getInput()) || {};
      const results = await runWithInput(input, async (result) => {
        await Actor.pushData(result);
        if (result.status === 'success') await chargeSuccess(Actor);
      });
      const ok = results.filter((r) => r.status === 'success').length;
      await Actor.exit(`Enriched ${ok}/${results.length} website(s); ${results.length} item(s) in dataset.`);
    } catch (err) {
      console.error(err);
      // Actor.fail exits with a non-zero code so the run is marked FAILED
      // with this message, instead of SUCCEEDED with an empty dataset.
      await Actor.fail(`Website Lead Enricher failed: ${err?.message || err}`);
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

const isDirectRun = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
