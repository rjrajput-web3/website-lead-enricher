# Publish checklist (parent / Rohit step — account, KYC, payout)

Status: MVP built + tested locally 2026-12-15. NOT published, NO account created.
Browser/KYC/payout steps are Rohit's. Verify every fee/term live in Console before publishing.

## Niche chosen and why
Website Lead Enricher (user-provided company URLs → public contacts + tech stack +
marketing/hiring signals + outreach score). Buyer intent: agencies/freelancers/lead-gen
teams enriching domain lists they already have. Chosen over directory/job-board scraping
because those depend on one site's ToS and break when layouts change; this works on any
public website, needs no login, no paid API, no proxy, no CAPTCHA bypass.

## Before publish (free, do in order)
1. Create Apify account (Continue with Google). Free plan is enough to build/test.
2. Install Apify CLI locally (`npm i -g apify-cli`), `apify login` with the account token
   from Console → Settings → Integrations. Token stays in CLI config, never in repo/chat.
3. From this folder: `apify push` (creates the Actor from .actor/actor.json + Dockerfile).
4. In Console, run once with default input (https://example.com). Confirm: run succeeds,
   dataset has 1 item, logs clean. Then run with 5-10 real public business sites and
   eyeball emails/tech/score quality before going public.
5. Set memory to the lowest that runs cleanly (start 512 MB; plain HTTP, no browser).
   Lower memory = lower platform cost deducted from payout.
6. Listing: title/description from .actor/actor.json, README.md as the Store page,
   categories: Lead generation / Business / Developer tools (pick closest in Console),
   icon: simple custom SVG/PNG (no default letter box), input/output examples from examples/.
7. Monetization (Pay-per-event):
   - Custom event `website-enriched`: $0.01 per successfully enriched website
     ($10 / 1,000). Code charges it only on status=success (src/main.js chargeSuccess).
   - Keep synthetic `apify-actor-start` at its default; set
     `apify-default-dataset-item` to $0 so failed/robots rows are never charged.
   - Economics: profit = 0.8 × revenue − platform costs. HTTP-only, no proxy, low
     memory keeps platform cost near zero, so margin stays close to the 80% share.
     Only paid-plan users count toward payout; free users still help ranking/reviews.
   - Price changes: increases reportedly need a 14-day notice period — start at $0.01,
     do not start near-free hoping to raise later.
8. Publish to Store only after step 4 quality check passes. Apify reportedly runs
   public Actors daily with default input (must succeed with non-empty dataset),
   which is why the default input is https://example.com.

## Payout (Rohit's step, when money exists)
- Identity verification/KYC in Console, payout method PayPal or Wise.
- Minimum payout $20 (PayPal/Wise), monthly cycle. No payout setup needed to publish;
  do KYC only when balance is real. $0 rule: never buy a paid plan to "unlock" earnings
  without re-verifying live terms first.

## Maintenance loop (15 min/week)
- Check runs/reviews/issues; fix extraction misses users report.
- Add tech signatures users ask for; bump version, `apify push`, re-run default input.
- Watch success rate: if many JS-only sites fail, consider a v2 with optional
  browser rendering at a higher per-event price (higher platform cost — price it in).

## Known limits to state honestly to buyers
Static HTML only (no JS rendering), public contacts only, robots.txt respected,
private IPs/ports blocked, signature-based tech detection. All in README already.
