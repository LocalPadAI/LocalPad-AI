// Checks a published LocalPad agent without trusting LocalPad. Node built-ins only, no app code.
// Usage: node scripts/verify-publication.mjs <origin> <network> <mint> [--signed-origin <origin>]
import { createHash, createPublicKey, verify } from 'node:crypto';

const args = process.argv.slice(2);
const at = args.indexOf('--signed-origin');
const signedOrigin = at >= 0 ? args.splice(at, 2)[1] : args[0];
const [origin, network, mint] = args;
if (!origin || !network || !mint || !signedOrigin) {
  console.error('Usage: node scripts/verify-publication.mjs <origin> <network> <mint> [--signed-origin <origin>]');
  process.exit(2);
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(text, length) {
  let n = 0n;
  for (const c of text) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error(`Not base58: ${text}`);
    n = n * 58n + BigInt(v);
  }
  const bytes = Buffer.from(n.toString(16).padStart(length * 2, '0'), 'hex');
  if (bytes.length !== length) throw new Error(`Expected ${length} bytes in ${text}`);
  return bytes;
}

// Keys sorted by code unit, no whitespace. Equal to RFC 8785 for the strings, integers, arrays and null in a manifest.
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

let failed = false;
function check(label, ok, detail = '') {
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${ok || !detail ? '' : `: ${detail}`}`);
}

try {
  const response = await fetch(`${origin}/api/agents/${network}/${mint}`);
  if (!response.ok) throw new Error(`${origin} answered ${response.status} for this mint`);
  const { agent, proof } = await response.json();
  const { manifest } = agent;

  check('The manifest is for this network and mint', manifest.network === network && manifest.mint === mint);
  check('The manifest names the same creator as the proof', manifest.creator === proof.creator);
  const digest = sha256(canonical(manifest));
  check('The manifest matches its digest', digest === proof.digest, `computed ${digest}`);

  const stored = await fetch(new URL(proof.uri, origin));
  check('The stored copy matches the digest', stored.ok && sha256(Buffer.from(await stored.arrayBuffer())) === proof.digest);

  const field = (name) => new RegExp(`^${name}: (.+)$`, 'm').exec(proof.signedMessage)?.[1];
  const message = [
    'LocalPad: approve this public agent', '', `Site: ${signedOrigin}`, `Network: ${network}`, `Mint: ${mint}`, `Revision: ${manifest.revision}`,
    `Content SHA-256: ${digest}`, `Expires: ${field('Expires')}`, '', 'Signing makes this revision public. It is not a transaction and moves no funds.',
  ].join('\n');
  check('The signed text approves exactly this revision', proof.signedMessage === message, `it was signed for ${field('Site')}, revision ${field('Revision')}, digest ${field('Content SHA-256')}`);

  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), base58(manifest.creator, 32)]), format: 'der', type: 'spki' });
  check('The creator wallet signed that text', verify(null, Buffer.from(proof.signedMessage), key, base58(proof.signature, 64)));

  console.log(failed ? '\nThis publication could not be verified.' : `\nVerified: ${manifest.creator} approved revision ${manifest.revision}.`);
  console.log('This does not check who created the mint. See docs/publication-proof.md.');
} catch (error) {
  console.error(`Could not verify: ${error.message}`);
  failed = true;
}
process.exitCode = failed ? 1 : 0;
