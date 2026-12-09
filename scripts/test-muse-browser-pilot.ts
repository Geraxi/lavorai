import assert from 'node:assert/strict';
import { runMusePilot } from './muse/pilot';

const endpoint = 'https://api.meta.ai/v1/responses';
const fakeKey = 'synthetic-key-not-for-network';
const preview = { type: 'click', button: 'left', x: 120, y: 330 };
const no = (reason: string) => ({ outcome: 'stopped', mode: 'synthetic', reason });
const call = (actions: unknown[], checks: unknown[] = []) => ({
  type: 'computer_call', call_id: 'call_fixture', status: 'completed',
  actions, pending_safety_checks: checks,
});
const output = (...items: unknown[]) => ({ id: 'resp_fixture', status: 'completed', output: items });

async function main() {
  let calls = 0;
  let mock: typeof fetch = async () => { throw Error('unconfigured stub'); };
  const tracked: typeof fetch = async (target, init) => {
    calls++;
    assert.equal(target, endpoint);
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + fakeKey);
    return mock(target, init);
  };
  const run = (apiKey = fakeKey) => runMusePilot({
    apiKey, request: tracked, executablePath: process.env.MUSE_PILOT_CHROMIUM_PATH,
  });
  const replyWith = (value: unknown) => { mock = async () => Response.json(value); };

  delete process.env.MUSE_BROWSER_PILOT;
  assert.deepEqual(await run(), no('disabled'));
  process.env.MUSE_BROWSER_PILOT = '1';
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  assert.deepEqual(await run(), no('disabled'));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  assert.deepEqual(await run(' '), no('missing_key'));
  assert.equal(calls, 0);

  const observed: unknown[] = [];
  mock = async (_target, init) => {
    const body = JSON.parse(String(init?.body));
    observed.push(body);
    assert.equal(body.model, 'muse-wonder-1.0');
    assert.deepEqual(body.tools, [{ type: 'computer' }]);
    if (observed.length === 1) {
      assert.equal(body.previous_response_id, undefined);
      assert.match(body.input[0].content[1].image_url, /^data:image\/png;base64,/);
      return Response.json(output(call([{ type: 'screenshot' }])));
    }
    assert.equal(body.previous_response_id, 'resp_fixture');
    assert.equal(body.input[0].type, 'computer_call_output');
    assert.equal(body.input[0].call_id, 'call_fixture');
    assert.deepEqual(body.input[0].acknowledged_safety_checks, []);
    assert.match(body.input[0].output.image_url, /^data:image\/png;base64,/);
    return Response.json(output(call([preview])));
  };
  assert.deepEqual(await run(), { outcome: 'preview_ready', mode: 'synthetic' });
  assert.equal(observed.length, 2);

  for (const [payload, reason] of [
    [output(call([preview], [{ id: 'check' }])), 'safety_check'],
    [output(call([{ ...preview, y: 440 }])), 'action_denied'], // disabled submit
    [output(call([{ ...preview, x: -1 }])), 'action_denied'],
    [output(call([{ ...preview, button: 'right' }])), 'action_denied'],
    [output(call([{ type: 'keypress', keys: ['Enter'] }])), 'action_denied'],
    [output(call([{ type: 'type', text: 'not allowed' }])), 'action_denied'],
    [output(call([preview, preview])), 'action_denied'],
    [output(call([preview]), call([preview])), 'action_denied'],
    [output({ ...call([preview]), pending_safety_checks: undefined }), 'action_denied'],
    [output({ type: 'message', content: [{ text: 'I opened it' }] }), 'no_action'],
    [{ ...output(call([preview])), status: 'incomplete' }, 'incomplete'],
    [{ error: 'invalid' }, 'invalid_response'],
  ] as const) {
    replyWith(payload);
    const before: number = calls;
    assert.deepEqual(await run(), no(reason));
    assert.equal(calls - before, 1, reason);
  }

  for (const [status, reason] of [[401, 'credentials'], [429, 'rate_limit'], [503, 'provider_error']] as const) {
    mock = async () => new Response('body not surfaced', { status });
    const before: number = calls;
    assert.deepEqual(await run(), no(reason));
    assert.equal(calls - before, 1, 'never retry provider errors automatically');
  }
  mock = async () => new Response('{');
  assert.deepEqual(await run(), no('invalid_response'));
  replyWith(output(call([{ type: 'screenshot' }])));
  const before: number = calls;
  assert.deepEqual(await run(), no('step_limit'));
  assert.equal(calls - before, 3);

  console.log('Muse pilot: mock API + real Chromium, preview and stop conditions verified');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
