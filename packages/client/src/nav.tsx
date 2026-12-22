/*
 * The menu at the top of every page but the map screen (which has its own
 * working bar in the same style): the Graywatch mark, where you are, and
 * who is signed in.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SRD_CONTENT } from '@graywatch/engine';
import type { Me } from './api';
import { Crest } from './Crest';
import { GUIDES } from './help/guides';
import { homeName } from './character/MyClasses';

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
  if (hash === '#/spells') return [{ label: 'Spell library' }];
  if (hash === '#/feats') return [{ label: 'Feats' }];
  if (hash === '#/items') return [{ label: 'Items' }];
  if (hash === '#/maps') return [{ label: 'Maps' }];
  if (hash === '#/pictures') return [{ label: 'Pictures' }];
  if (hash === '#/campaigns') return [{ label: 'Campaigns' }];
  if (hash === '#/account') return [{ label: 'Your account' }];
  if (hash === '#/admin') return [{ label: 'Admin' }];
  if (hash === '#/monsters') return [{ label: 'Monsters' }];
  if (hash === '#/homebrew') return [{ label: 'Homebrew' }];
  const hb = /^#\/homebrew\/classes\/([a-z0-9-]+)$/.exec(hash);
  if (hb) return [{ label: 'Homebrew', href: '#/homebrew' }, { label: homeName(hb[1]!) }];
  const lore = /^#\/(classes|races)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/.exec(hash);
  if (lore) {
    const top = lore[1] === 'classes' ? 'Classes' : 'Races';
    if (!lore[2]) return [{ label: top }];
    if (lore[2] === 'yours' && lore[3]) return [{ label: 'Classes', href: '#/classes' }, { label: homeName(lore[3]) }];
    const list = lore[1] === 'classes' ? SRD_CONTENT.classes : SRD_CONTENT.races;
    const name = list.find((x) => x.id.split(':').pop() === lore[2])?.name ?? lore[2];
    return [{ label: top, href: `#/${lore[1]}` }, { label: name }];
  }
  if (/^#\/invite\//.test(hash)) return [{ label: 'Invitation' }];
  if (hash === '#/about') return [{ label: 'About' }];
  const help = /^#\/help(?:\/([a-z-]+))?/.exec(hash);
  if (help) {
    const g = GUIDES.find((x) => x.slug === help[1]);
    return g ? [{ label: 'Help', href: '#/help' }, { label: g.title }] : [{ label: 'Help' }];
  }
  return [];
}

/** The crest with the name on a ribbon running out from behind it: the way home. */
export function Brand() {
  return (
    <a className="brand" href="#/" title="Graywatch: home">
      <Crest className="brand-crest" />
      <span className="brand-ribbon">Graywatch</span>
    </a>
  );
}

/** A drop-down menu's box: closed by a click elsewhere (and, by its links, once one is followed). */
export function useMenuBox() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false;
    };
    addEventListener('pointerdown', onDown, true);
    return () => removeEventListener('pointerdown', onDown, true);
  }, []);
  return box;
}

/**
 * The Library's links, the same for everyone: spells, classes, races, feats,
 * items, monsters, maps, campaigns, and the token library of each campaign
 * the account is in. `newTab`: open them beside the page (from the map, so
 * the table stays where it is).
 */
function LibraryLinks({ me, newTab = false, close }: { me: Me; newTab?: boolean; close(): void }) {
  const ins = me.campaigns;
  const target = newTab ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <>
      <a role="menuitem" href="#/spells" onClick={close} {...target}>
        Spells
      </a>
      <a role="menuitem" href="#/classes" onClick={close} {...target}>
        Classes
      </a>
      <a role="menuitem" href="#/races" onClick={close} {...target}>
        Races
      </a>
      <a role="menuitem" href="#/feats" onClick={close} {...target}>
        Feats
      </a>
      <a role="menuitem" href="#/items" onClick={close} {...target}>
        Items
      </a>
      <a role="menuitem" href="#/monsters" onClick={close} {...target}>
        Monsters
      </a>
      <a role="menuitem" href="#/maps" onClick={close} {...target}>
        Maps
      </a>
      <a role="menuitem" href="#/pictures" onClick={close} {...target}>
        Pictures
      </a>
      <a role="menuitem" href="#/campaigns" onClick={close} {...target}>
        Campaigns
      </a>
      <a role="menuitem" href="#/homebrew" onClick={close} {...target}>
        Homebrew
      </a>
      {ins.map((c) => (
        <a role="menuitem" key={c.campaignId} href={`#/campaign/${c.campaignId}/tokens`} onClick={close} {...target}>
          Tokens{ins.length > 1 ? <small> · {c.name}</small> : null}
        </a>
      ))}
    </>
  );
}

/** The Help links: the guides, the welcome, the map format, all help. `newTab` as for the Library. */
function HelpLinks({ newTab = false, close }: { newTab?: boolean; close(): void }) {
  const target = newTab ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <>
      {GUIDES.map((g) => (
        <a role="menuitem" key={g.slug} href={`#/help/${g.slug}`} onClick={close} {...target}>
          {g.title}
        </a>
      ))}
      <a role="menuitem" href="#/welcome" onClick={close}>
        Welcome and demo battle
      </a>
      <a role="menuitem" href="/map-format.html" onClick={close} target="_blank" rel="noopener">
        Map format
      </a>
      <a role="menuitem" href="#/help" onClick={close} {...target}>
        All help
      </a>
    </>
  );
}

type Sub = 'library' | 'help' | 'admin';

/** An account's initials, for the menu's badge: the first letters of its first two words ("The Professor" is TP). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((w) => [...w][0]!.toUpperCase())
      .join('') || '?'
  );
}

/**
 * Who is signed in (a token of their initials), which opens the one menu
 * for everything but where you are: your account, the Library, Help and (where this browser has unlocked
 * it) Admin, these three opening to the side, then About, and signing out
 * last, under a rule. `gm`: the map adds a GM mark; `newTab`: its pages open
 * beside this one (from the map, so the table stays where it is); `admin`: the
 * Admin rows, given a way to close the menu.
 */
export function NameMenu({
  me,
  gm = false,
  newTab = false,
  onSignOut,
  admin,
}: {
  me: Me;
  gm?: boolean;
  newTab?: boolean;
  onSignOut(): void;
  admin?: ((close: () => void) => ReactNode) | null;
}) {
  const box = useMenuBox();
  const [sub, setSub] = useState<Sub | null>(null);
  const close = () => {
    if (box.current) box.current.open = false;
    setSub(null);
  };
  const target = newTab ? { target: '_blank', rel: 'noopener' } : {};
  const side = (key: Sub, title: string, rows: ReactNode) => (
    <div className={`nav-sub${sub === key ? ' open' : ''}`} onPointerEnter={(e) => e.pointerType === 'mouse' && setSub(key)}>
      <button
        type="button"
        role="menuitem"
        className="link nav-sub-head"
        aria-haspopup="menu"
        aria-expanded={sub === key}
        onClick={() => setSub(sub === key ? null : key)}
      >
        {title}
      </button>
      {sub === key && (
        <div className="nav-menu-list nav-sub-list" role="menu" aria-label={title}>
          {rows}
        </div>
      )}
    </div>
  );
  return (
    <div className="who-box">
      {/* Who is signed in: a token of their initials (the full name in its tip), which opens the menu. */}
      <details ref={box} className="nav-menu main-menu" onToggle={(e) => !e.currentTarget.open && setSub(null)}>
        <summary
          className="who-menu"
          title={`Signed in as ${me.displayName}${gm ? ', the GM here' : ''}. Menu: your account, the Library, Help`}
          aria-label={`Menu (signed in as ${me.displayName})`}
        >
          <span className="who-token" aria-hidden="true">
            {initials(me.displayName)}
          </span>
        </summary>
        <div className="nav-menu-list" role="menu" onPointerLeave={(e) => e.pointerType === 'mouse' && setSub(null)}>
          <a role="menuitem" href="#/account" onClick={close} title="Your account: the name other players see" {...target}>
            Your account
          </a>
          {side('library', 'Library', <LibraryLinks me={me} newTab={newTab} close={close} />)}
          {side('help', 'Help', <HelpLinks newTab={newTab} close={close} />)}
          {admin && side('admin', 'Admin', admin(close))}
          <a role="menuitem" href="#/about" onClick={close} {...target}>
            About Graywatch
          </a>
          <hr />
          <button
            type="button"
            role="menuitem"
            className="link"
            onClick={() => {
              close();
              onSignOut();
            }}
          >
            Sign out
          </button>
        </div>
      </details>
      {gm && (
        <span className="who-gm" title="You are the GM of this map">
          GM
        </span>
      )}
    </div>
  );
}

/** The bar atop every page but the map screen: the mark, where you are, and the menu under your name. */
export function TopNav({ me, crumbs, onSignOut, admin }: { me: Me; crumbs: Crumb[]; onSignOut(): void; admin?: ((close: () => void) => ReactNode) | null }) {
  return (
    <header className="topnav">
      <Brand />
      <nav className="crumbs" aria-label="You are here">
        {crumbs.length === 0 && <span aria-current="page">Characters & campaigns</span>}
        {crumbs.map((c, i) => (
          <span key={i}>
            {i > 0 && <i aria-hidden="true">›</i>}
            {c.href ? <a href={c.href}>{c.label}</a> : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{c.label}</span>}
          </span>
        ))}
      </nav>
      <NameMenu me={me} onSignOut={onSignOut} admin={admin} />
    </header>
  );
}
