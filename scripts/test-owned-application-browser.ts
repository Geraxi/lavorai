import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { once } from 'node:events';
import { chromium } from 'playwright';
import headless from '@sparticuz/chromium';
import { WorkspaceEngine } from '../src/lib/local-workspace/engine';
import { createOwnedApplicationBrowser } from '../src/lib/local-workspace/owned-application-browser';

async function main() {
  const request = new AsyncLocalStorage<string>();
  const records = new Map([['app-alpha', 'alpha'], ['app-beta', 'beta'], ['app-second', 'alpha'], ['app-after-expiry', 'alpha']]);
  const egress = new Set<string>();
  const launch: NonNullable<ConstructorParameters<typeof WorkspaceEngine>[1]> = async options =>
    chromium.launch(process.platform === 'darwin'
      ? { ...options, channel: 'chrome' }
      : { ...options, executablePath: await headless.executablePath(), args: [...headless.args, ...options.args ?? []] });
  const engine = new WorkspaceEngine(60_000, launch);
  const expiryEngine = new WorkspaceEngine(6_000, launch);
  const dependencies = {
    enabled: true, engine,
    authenticatedOwner: async () => request.getStore() ?? null,
    ownedFixture: async (applicationId: string, owner: string) => records.get(applicationId) === owner
      ? { applicationId, owner, synthetic: true as const } : null,
  };
  const worker = createOwnedApplicationBrowser(dependencies);
  const as = <T>(owner: string, fn: () => T) => request.run(owner, fn);
  try {
    await assert.rejects(worker.open('app-alpha'), /unavailable/);
    await assert.rejects(as('beta', () => worker.open('app-alpha')), /unavailable/);
    const concurrent = await as('alpha', () => Promise.allSettled([worker.open('app-alpha'), worker.open('app-second')]));
    assert.equal(concurrent.filter(x => x.status === 'fulfilled').length, 1, 'same account gets one live browser across separate applications');
    assert.equal(concurrent[0].status, 'fulfilled');
    const first = concurrent[0].value;
    const second = await as('beta', () => worker.open('app-beta'));
    const a = { applicationId: 'app-alpha', sessionId: first.id };
    const b = { applicationId: 'app-beta', sessionId: second.id };
    for (const action of ['take','close'] as const) {
      await assert.rejects(as('beta', () => worker.act({ ...a, revision: first.revision, action })), /unavailable/);
    }
    await assert.rejects(as('beta', () => worker.view(a)), /unavailable/);
    await assert.rejects(as('alpha', () => worker.view({ ...a, applicationId: 'app-second' })), /unavailable/);
    for (const session of [first, second]) {
      const page = engine.sessions.get(session.id)!.page;
      page.on('response', r => { if (!r.url().startsWith('https://fixture.invalid/')) egress.add(r.url()); });
    }
    const ap = engine.sessions.get(first.id)!.page;
    const bp = engine.sessions.get(second.id)!.page;
    await ap.context().addCookies([{ name: 'pilot-state', value: 'alpha-only', url: ap.url() }]);
    await ap.evaluate(() => { localStorage.setItem('testState', 'alpha-only'); });
    assert.equal((await bp.context().cookies()).length, 0);
    assert.equal(await bp.evaluate(() => localStorage.getItem('testState')), null);
    assert.equal(await ap.evaluate(async () => fetch('https://external.invalid/blocked').then(() => 'loaded', () => 'blocked')), 'blocked');
    assert.equal(await ap.evaluate(async () => new Promise(resolve => {
      const ws = new WebSocket('wss://external.invalid/blocked');
      ws.onopen = () => resolve('connected'); ws.onclose = () => resolve('blocked'); ws.onerror = () => resolve('blocked');
    })), 'blocked');
    assert.deepEqual([...egress], []);
    const prepared = await as('alpha', () => worker.act({ ...a, revision: first.revision, action: 'prepare' }));
    await assert.rejects(as('alpha', () => worker.act({ ...a, revision: first.revision, action: 'take' })), /Control changed/);
    assert.equal(await bp.locator('[name=name]').inputValue(), '');
    const ready = await as('alpha', () => worker.act({ ...a, revision: prepared.revision, action: 'answer', answer: 'Remote' }));
    await assert.rejects(as('alpha', () => worker.confirmSyntheticSubmit({ ...a, revision: ready.revision, approved: false })), /Explicit/);
    await assert.rejects(as('alpha', () => worker.confirmSyntheticSubmit({ ...a, revision: prepared.revision, approved: true })), /changed/);
    assert.equal((await as('alpha', () => worker.view(a))).posts, 0);
    const tries = await as('alpha', () => Promise.allSettled(Array.from({ length: 2 }, () => worker.confirmSyntheticSubmit({ ...a, revision: ready.revision, approved: true }))));
    const accepted = tries.find(result => result.status === 'fulfilled');
    assert.equal(tries.filter(x => x.status === 'fulfilled').length, 1);
    assert.ok(accepted?.value.receipt?.startsWith('fixture_'));
    assert.equal(accepted?.value.posts, 1);
    assert.equal((await as('beta', () => worker.view(b))).posts, 0);
    await as('alpha', () => worker.act({ ...a, action: 'close', revision: accepted!.value.revision }));
    await assert.rejects(as('alpha', () => worker.open('app-alpha')), /no browser retry/);
    const clean = await as('alpha', () => worker.open('app-second'));
    const cleanPage = engine.sessions.get(clean.id)!.page;
    assert.equal((await cleanPage.context().cookies()).length, 0);
    assert.equal(await cleanPage.evaluate(() => localStorage.getItem('testState')), null);
    records.delete('app-beta');
    await assert.rejects(as('beta', () => worker.view(b)), /unavailable/);
    await as('beta', () => worker.act({ ...b, action: 'close', revision: second.revision }));
    const expiry = createOwnedApplicationBrowser({ ...dependencies, engine: expiryEngine });
    const expires = await as('alpha', () => expiry.open('app-second'));
    const target = { applicationId: 'app-second', sessionId: expires.id };
    const browserClosed = once(expiryEngine.sessions.get(expires.id)!.browser, 'disconnected', { signal: AbortSignal.timeout(15_000) });
    const expPrepared = await as('alpha', () => expiry.act({ ...target, revision: expires.revision, action: 'prepare' }));
    const expReady = await as('alpha', () => expiry.act({ ...target, revision: expPrepared.revision, action: 'answer', answer: 'Remote' }));
    const expAccepted = await as('alpha', () => expiry.confirmSyntheticSubmit({ ...target, revision: expReady.revision, approved: true }));
    assert.equal(expAccepted.posts, 1);
    assert.ok(expAccepted.receipt);
    await assert.rejects(as('alpha', () => expiry.open('app-after-expiry')), /session already exists/);
    await browserClosed;
    const terminal = await as('alpha', () => expiry.view(target));
    assert.equal(terminal.status, 'accepted', 'expiry closes Chromium but retains the outcome');
    assert.equal(terminal.receipt, expAccepted.receipt);
    assert.equal(terminal.posts, 1);
    assert.equal(terminal.image, null);
    await assert.rejects(as('alpha', () => expiry.act({ ...target, revision: terminal.revision, action: 'take' })), /terminal/);
    await assert.rejects(as('alpha', () => expiry.open('app-second')), /no browser retry/);
    const fresh = await as('alpha', () => expiry.open('app-after-expiry'));
    assert.equal(fresh.status, 'ready', 'accepted/closed browser no longer consumes the account cap');
    assert.notEqual(fresh.id, expAccepted.id);
    assert.equal((await as('alpha', () => expiry.view(target))).receipt, expAccepted.receipt);
    await assert.rejects(as('alpha', () => worker.view(target)), /unavailable/);
    assert.throws(() => createOwnedApplicationBrowser({ ...dependencies, enabled: false }), /disabled/);
    const env = process.env as Record<string, string | undefined>;
    const prior = env.NODE_ENV;
    try {
      env.NODE_ENV = 'production';
      await assert.rejects(as('alpha', () => worker.open('app-second')), /disabled/);
      assert.throws(() => createOwnedApplicationBrowser(dependencies), /disabled/);
    } finally { if (prior === undefined) delete env.NODE_ENV; else env.NODE_ENV = prior; }
    console.log('PASS synthetic owned browser: concurrent cap, two accounts, session binding, no cookie/storage reuse or external traffic, expiry, explicit single submit and receipt.');
  } finally { await Promise.all([engine.destroy(),expiryEngine.destroy()]); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
