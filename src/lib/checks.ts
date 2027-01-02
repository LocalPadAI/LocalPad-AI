/**
 * What has been checked, and what has not. The page /proof reads all of it from here.
 * Copy new results from QA.md. Change a number only after the run that produced it.
 */
export type OfflineSwitch = {
  /** The day of the run, as shown to people. */
  ranOn: string;
  /** True only if every step below held. A failed run belongs here too, with `passed: false`. */
  passed: boolean;
  /** Tide's answer to a question from its own notes, with the network still blocked. */
  own: { question: string; answer: string; seconds: number };
  /** Tide was asked Lyra's question. True if it said that its notes don't cover it. */
  keptApart: boolean;
  /** How many requests of the whole run contained the words of a question. */
  requestsWithQuestion: number;
  /** One plain sentence if something went wrong. */
  note?: string;
};

export type Checks = {
  updated: string;
  real: {
    device: string;
    browser: string;
    model: string;
    readySeconds: number;
    cachedStartSeconds: number;
    offline: { question: string; answer: string; source: string; seconds: number };
    /** An earlier run that went wrong, and what changed since. */
    failed: { how: string; answer: string; since: string } | null;
    /** null while the run is in progress. */
    offlineSwitch: OfflineSwitch | null;
  };
  /** The same steps in a browser without a graphics adapter, where the model runs through wllama. */
  processor: {
    ranOn: string;
    device: string;
    browser: string;
    model: string;
    readySeconds: number;
    cachedStartSeconds: number;
    /** Lyra's answer with all outside addresses blocked. `firstSeconds` is the wait for its first words. */
    offline: { question: string; answer: string; firstSeconds: number; seconds: number };
    own: { question: string; answer: string; seconds: number };
    keptApart: boolean;
    requestsWithQuestion: number;
    /** Shorter runs in other browser engines. */
    others: string;
    /** The same test on a machine of GitHub's, by .github/workflows/real-model.yml. `run` is its number there. */
    onGitHub: { run: number; ranOn: string; answer: string; seconds: number };
  };
  /** Suites that never run the model. */
  standIn: { name: string; covers: string; passed: number; total: number }[];
  /** The compiled model code was also fetched from MLC's own repository and had the same fingerprint. */
  upstreamCompared: string;
  untested: { what: string; note?: string }[];
  off: { what: string; note: string }[];
  unwritten: { what: string; note: string }[];
};

export const CHECKS: Checks = {
  updated: '31 December 2026',
  real: {
    device: 'A cloud Linux machine without a graphics card. Software imitated one, which is far slower than real hardware.',
    browser: 'Chrome for Testing 159',
    model: 'Qwen3 0.6B',
    readySeconds: 10,
    cachedStartSeconds: 10,
    offline: {
      question: 'Who can read this chat?',
      answer: 'Only you can read this chat.',
      source: 'This chat',
      seconds: 689,
    },
    failed: {
      how: 'An earlier run failed. We had added a random word to the question, and the model said',
      answer: 'The notes don’t say.',
      since: 'It repeated that until it ran out of room. We have changed the prompt since, and LocalPad now stops a repeating answer and shows the closest line of the notes. Odd wording can still make this small model refuse a question it could answer.',
    },
    offlineSwitch: {
      ranOn: '31 December 2026', passed: true, keptApart: true, requestsWithQuestion: 0,
      own: { question: 'Can two tokens share a ticker?', answer: 'Yes.', seconds: 508 },
    },
  },
  processor: {
    ranOn: '31 December 2026',
    device: 'A shared cloud Linux machine with four cores at 2.3 GHz. The model used two of them.',
    browser: 'Chromium 159',
    model: 'Qwen3 0.6B, for processors',
    readySeconds: 8,
    cachedStartSeconds: 3,
    offline: { question: 'Who can read this chat?', answer: 'Only you can read this chat, because it stays on your device.', firstSeconds: 5, seconds: 6 },
    own: { question: 'Can two tokens share a ticker?', answer: 'Yes, two tokens can share a ticker.', seconds: 9 },
    keptApart: true,
    requestsWithQuestion: 0,
    others: 'Playwright’s Linux builds of Firefox 155 and WebKit 26.6 also answered two of Lyra’s questions on the same machine. These are test builds, not Firefox or Safari as people install them.',
    onGitHub: { run: 52911645662, ranOn: '31 December 2026', answer: 'Only you can read this chat, because it stays on your device.', seconds: 13 },
  },
  standIn: [
    { name: 'Unit and server tests', covers: 'Sign-in, signatures, reused and expired approvals, interrupted publications, note search', passed: 425, total: 425 },
    { name: 'Browser tests', covers: 'Consent before a download, stop and resume, sources, saved chats, keyboard use, screens from 320 to 1920 pixels, and a search of every request for the question', passed: 167, total: 167 },
    { name: 'Publishing tests', covers: 'The whole publishing path with a pretend wallet and a pretend Solana', passed: 17, total: 17 },
  ],
  upstreamCompared: '31 December 2026',
  untested: [
    { what: 'The real model on a laptop, a phone or any graphics card' },
    { what: 'Speed on real hardware', note: 'Time to the first word, words per second and smooth motion.' },
    { what: 'Safari, Firefox, Edge, Android and iPhone', note: 'Only test builds of two engines, on Linux. See the results above.' },
    { what: 'A real wallet extension', note: 'Phantom, Solflare and Backpack.' },
    { what: 'A whole publication on the live site', note: 'It reads real tokens and their creators from Solana. Nobody has published there with a real wallet yet.' },
    { what: 'A graphics driver reset or a full disk', note: 'Only simulated, to see how the interface reacts.' },
    { what: 'Screen readers, by ear', note: 'Names, roles, focus and announcements are checked by the browser tests.' },
  ],
  off: [
    { what: 'Launching a token', note: 'Builds and simulates the transaction, lists its costs, sends it once it is signed and follows it. It has run on our own computer against copies of the real Pump programs, never on a public network.' },
  ],
  unwritten: [
    { what: 'An independent review', note: 'Nobody outside the project has reviewed the registry or the launch transaction.' },
  ],
};
