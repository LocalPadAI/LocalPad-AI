import type { Manifest, WrittenAnswer } from './manifest';
import { stem } from './retrieval';

/**
 * Answers a creator wrote for a question of their choice. They are shown word for word, without the
 * model, so a match has to be certain. Two questions are the same only if every word that carries
 * meaning is the same, in the same order: "how long" is not "how much", and "isn't" is not "is".
 * A question that only comes close goes to the model, which gets the written answer as a source.
 */
const FILLER = new Set('a an the is are am be do does of for to in on at please tell just know let i we there and so now currently exactly really hey hi hello gm'.split(' '));
const SAME: Record<string, string> = { could: 'can', whats: 'what', wheres: 'where', whos: 'who', hows: 'how', whens: 'when', which: 'what', cant: 'can not', dont: 'not', doesnt: 'not', isnt: 'not', arent: 'not', wont: 'will not', cannot: 'can not', "can't": 'can not', "won't": 'will not' };

function meaning(question: string, manifest: Pick<Manifest, 'name' | 'symbol'>): string {
  let text = question.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'");
  // The agent can be called by its name or its ticker.
  for (const own of [manifest.name, manifest.symbol]) {
    const name = own.normalize('NFKC').toLowerCase().trim();
    if (name) text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])\\$?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'), ' § ');
  }
  const words = (text.match(/§|[\p{L}\p{M}\p{N}ー]+(?:'[\p{L}]+)*/gu) ?? [])
    .flatMap((w) => (Object.hasOwn(SAME, w) ? SAME[w]! : w.endsWith("n't") ? 'not' : w.replace(/'(s|re|m|ve|ll|d)$/, '')).split(' '))
    .filter((w) => !FILLER.has(w));
  return words.map(stem).join(' ');
}

export function writtenAnswer(manifest: Manifest, question: string): WrittenAnswer | null {
  const asked = meaning(question, manifest);
  if (!asked) return null;
  return manifest.answers?.find((a) => [a.question, ...a.also].some((q) => meaning(q, manifest) === asked)) ?? null;
}

/** Two of an agent's questions that mean the same would hide one of the answers. */
export const sameQuestion = (a: string, b: string, manifest: Pick<Manifest, 'name' | 'symbol'>) => meaning(a, manifest) !== '' && meaning(a, manifest) === meaning(b, manifest);
