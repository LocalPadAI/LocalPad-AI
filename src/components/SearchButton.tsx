'use client';

import { openPalette } from './discover/search';
import { Icon } from './Icon';

/** Opens the command menu. On a phone, where the header has no links, it is also the way around the site. */
export function SearchButton() {
  return <button type="button" className="icon-btn header-search" aria-label="Search LocalPad" aria-haspopup="dialog" onClick={openPalette}><Icon name="search" /></button>;
}
