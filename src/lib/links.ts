/**
 * Public addresses of the project. The footer shows a link only when its value is set, so nothing
 * on the site points to a place that does not exist yet. Use full addresses: https:// or mailto:.
 */
export type PublicLink = 'x' | 'telegram' | 'github' | 'security';

export const LINKS: Record<PublicLink, string | null> = {
  x: 'https://x.com/LocalPadAI',
  telegram: 'https://t.me/LocalPad',
  /** The public repository. */
  github: 'https://github.com/LocalPadAI/LocalPad-AI',
  /** A private way to report a security problem. Not the issue tracker, which everyone can read. */
  security: null,
};
