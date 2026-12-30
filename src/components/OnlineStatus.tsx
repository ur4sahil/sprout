import { useEffect, useState } from 'react';
import { useAppStore } from '../app/store';
import { logError } from '../lib/errorLog';
import type { Unsent } from '../storage/index';
import { openRepo, syncFamily, unsent, waitingToSend } from '../storage/index';
import BigButton from './BigButton';
import Notice from './Notice';

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// What a record the server would not take is called, for a grown-up.
const KINDS: Record<string, string> = {
  children: "a child's profile",
  skillStates: 'a skill score',
  attempts: 'an answer',
  sessions: 'a practice session',
  awards: 'a sticker',
  plans: 'a skill plan',
  diagnostics: 'a check-in result',
  flags: 'a flagged question',
  diagnosticProgress: 'a check-in',
  factStates: 'a fast fact',
  printedSheets: 'a printed worksheet',
  dayPlans: "a day's plan",
  family: 'the family settings',
};

// For the parent data screen: whether this device is in step with the server, how much it still
// has to send, and a button to do it now.
export default function OnlineStatus() {
  const link = useAppStore((s) => s.link);
  const [busy, setBusy] = useState(false);
  const [facts, setFacts] = useState<{ waiting: number; last: string | null; trouble: Unsent } | null>(null);

  useEffect(() => {
    if (busy) return;
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const [waiting, device] = [await waitingToSend(), await repo.getDeviceState()];
      const trouble = await unsent();
      if (alive) setFacts({ waiting, last: device.lastSyncAt, trouble });
    })().catch(logError);
    return () => {
      alive = false;
    };
  }, [busy, link]);

  async function run(): Promise<void> {
    setBusy(true);
    try {
      await syncFamily();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {facts && (
        <Notice role="status">
          <span data-fact="last-sync">{facts.last ? `In step with the server: ${WHEN.format(new Date(facts.last))}.` : 'Not yet in step with the server.'}</span>{' '}
          <span data-fact="waiting">{facts.waiting === 0 ? 'Nothing is waiting to be sent.' : `${facts.waiting} ${facts.waiting === 1 ? 'change is' : 'changes are'} waiting to be sent.`}</span>
        </Notice>
      )}
      {facts && facts.trouble.refused.length > 0 && (
        <Notice role="alert">
          <span data-fact="refused">
            {`Kept on this device only, because the server would not take ${facts.trouble.refused.length === 1 ? 'it' : 'them'}: `}
            {facts.trouble.refused.map((each) => `${KINDS[each.store] ?? each.store}${each.name ? ` (${each.name})` : ''}`).join(', ')}.
          </span>
        </Notice>
      )}
      {facts?.trouble.since && link !== 'offline' && (
        <Notice role="alert">
          <span data-fact="behind">Sprout has not been able to save online since {WHEN.format(new Date(facts.trouble.since))}. Nothing is lost: it is kept on this device, and Sprout keeps trying.</span>
        </Notice>
      )}
      {link === 'offline' && <Notice role="alert">No internet. Changes are kept on this device and sent when it is back.</Notice>}
      <BigButton disabled={busy} onClick={() => void run()}>
        {busy ? 'Working' : 'Send and fetch now'}
      </BigButton>
    </>
  );
}
