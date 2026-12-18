import { WorkspaceEngine, type Action, type BrowserInput } from './engine';

/**
 * Worker-side composition for a synthetic pilot only. Never register this behind
 * a production or public route. The account comes from trusted session lookup,
 * never from a browser command. The reader must return only synthetic records.
 */
export function createOwnedApplicationBrowser(
  options: {
    enabled: boolean;
    engine: WorkspaceEngine;
    authenticatedOwner: () => Promise<string | null>;
    ownedFixture: (applicationId: string, owner: string) => Promise<{ applicationId: string; owner: string; synthetic: true } | null>;
  },
) {
  function assertEnabled() {
    if (!options.enabled || process.env.NODE_ENV === 'production') throw Error('Synthetic application browser disabled');
  }
  assertEnabled();
  const bySession = new Map<string, { owner: string; applicationId: string }>();
  const finalBoundaries = new Set<string>();
  type Target = { applicationId: string; sessionId: string };
  type Command = Target & {
    revision: number;
    action: Exclude<Action, 'submit' | 'uncertain'>;
    answer?: string;
    input?: BrowserInput;
    resolution?: { key: string; value: unknown };
  };
  async function checkApplication(applicationId: string) {
    assertEnabled();
    const owner = await options.authenticatedOwner();
    if (!owner || !applicationId || applicationId.length > 200) throw Error('Application unavailable');
    const record = await options.ownedFixture(applicationId, owner);
    if (!record || record.owner !== owner || record.applicationId !== applicationId || record.synthetic !== true) throw Error('Application unavailable');
    return owner;
  }
  async function bound(target: Target, closing = false) {
    assertEnabled();
    // Revoking application access must stop view/control but the authenticated
    // session owner can still explicitly close their own pending browser.
    const owner = closing ? await options.authenticatedOwner() : await checkApplication(target.applicationId);
    const binding = bySession.get(target.sessionId);
    if (!owner || !binding || binding.owner !== owner || binding.applicationId !== target.applicationId) throw Error('Application unavailable');
    return owner;
  }
  return {
    async open(applicationId: string) {
      const owner = await checkApplication(applicationId);
      if (finalBoundaries.has(applicationId)) throw Error('Reconcile this application; no browser retry');
      // WorkspaceEngine owns the concurrent creation lock, one-per-owner cap,
      // isolated contexts and expiry. This binding adds application ownership.
      const session = await options.engine.create(owner);
      bySession.set(session.id, { owner, applicationId });
      return session;
    },
    async view(target: Target) {
      const owner = await bound(target);
      return options.engine.snapshot(target.sessionId, owner);
    },
    async act(command: Command) {
      if (!['prepare', 'pause', 'take', 'answer', 'return', 'close', 'input', 'manual', 'resolve', 'restore'].includes(command.action)) throw Error('Unsupported browser command');
      const owner = await bound(command, command.action === 'close');
      return options.engine.act(command.sessionId, owner, command.revision, command.action, command.answer, command.input, command.resolution);
    },
    async confirmSyntheticSubmit(c: Target & { revision: number; approved: boolean }) {
      const owner = await bound(c);
      if (c.approved !== true) throw Error('Explicit confirmation required');
      const session = options.engine.inspect(c.sessionId, owner);
      if (c.revision !== session.revision || session.status !== 'prepared' || session.controller !== 'agent' || session.expiresAt <= Date.now()) {
        throw Error('Prepared browser view changed; review again');
      }
      if (finalBoundaries.has(c.applicationId)) throw Error('Reconcile this application; no browser retry');
      // Fail closed after the final boundary, even if the driver fails before a
      // receipt. Production needs a durable worker/DB fence, not this memory.
      finalBoundaries.add(c.applicationId);
      return options.engine.act(c.sessionId, owner, c.revision, 'submit');
    },
  };
}
