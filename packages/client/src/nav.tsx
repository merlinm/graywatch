/*
 * The menu at the top of every page but the map screen (which has its own
 * working bar in the same style): the Graywatch mark, where you are, and
 * who is signed in.
 */

import type { Me } from './api';

export interface Crumb {
  label: string;
  href?: string;
}

/** Where a page sits, from its route and what the signed-in account knows the names of. */
export function crumbsFor(hash: string, me: Me): Crumb[] {
  const campaign = /^#\/campaign\/(\d+)(\/tokens)?$/.exec(hash);
  if (campaign) {
    const name = me.campaigns.find((c) => c.campaignId === Number(campaign[1]))?.name ?? 'Campaign';
    return campaign[2] ? [{ label: name, href: `#/campaign/${campaign[1]}` }, { label: 'Token library' }] : [{ label: name }];
  }
  const character = /^#\/character\/(\d+)(\/sheet)?$/.exec(hash);
  if (character) {
    const name = me.characters.find((c) => c.characterId === Number(character[1]))?.name || 'Character';
    return character[2] ? [{ label: name, href: `#/character/${character[1]}` }, { label: 'Character sheet' }] : [{ label: name }];
  }
  if (/^#\/invite\//.test(hash)) return [{ label: 'Invitation' }];
  return [];
}

/** The mark, linking home. */
export function Brand() {
  return (
    <a className="brand" href="#/" title="Graywatch: home">
      <span className="brand-mark" aria-hidden="true">
        ◆
      </span>
      Graywatch
    </a>
  );
}

export function TopNav({ me, crumbs, onSignOut }: { me: Me; crumbs: Crumb[]; onSignOut(): void }) {
  return (
    <header className="topnav">
      <Brand />
      <nav className="crumbs" aria-label="You are here">
        {crumbs.length === 0 ? <span aria-current="page">Characters & campaigns</span> : <a href="#/">Home</a>}
        {crumbs.map((c, i) => (
          <span key={i}>
            <i aria-hidden="true">›</i>
            {c.href ? <a href={c.href}>{c.label}</a> : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{c.label}</span>}
          </span>
        ))}
      </nav>
      <span className="who">{me.displayName}</span>
      <button className="link signout" onClick={onSignOut}>
        Sign out
      </button>
    </header>
  );
}
