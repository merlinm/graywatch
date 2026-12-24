/*
 * The page after sign-in: your characters and your campaigns, as cards, and
 * campaigns of other GMs that are looking for players. Characters belong to
 * the account and join one campaign at a time; anyone can start a campaign
 * and run it as GM.
 */

import { useEffect, useState, type CSSProperties } from 'react';
import { SRD_CONTENT, talents } from '@graywatch/engine';
import { api, session, type CampaignPackageInfo, type Me } from '../api';
import { artUrl, thumbUrl } from '../art';
import { PortraitFx } from '../character/PortraitFx';
import { GwChip } from '../character/Talents';
import { installPackage } from '../lore/packages';
import { deleteCampaign } from '../campaign/deleteCampaign';
import { readBackup, restoreCharacter } from './restore';
import { homeKey, homeName } from '../character/MyClasses';
import { ask } from '../dialog';

export const nameOf = (id: string | null | undefined) =>
  id
    ? ([...SRD_CONTENT.races, ...SRD_CONTENT.classes, ...SRD_CONTENT.backgrounds, ...talents.TALENT_CLASSES].find((x) => x.id === id)?.name ??
      (homeKey(id) ? homeName(id) : id))
    : '';

/** "Wizard", or "Fighter 3 / Wizard 1" for a character with more than one class. */
export const classText = (x: { classId?: string | null; classes?: { classId: string; level: number }[] | null | undefined }) =>
  x.classes && x.classes.length > 1 ? x.classes.map((k) => `${nameOf(k.classId)} ${k.level}`).join(' / ') : nameOf(x.classId);

/** As classText, with each class's subclass beside it: "Cleric 1 (Life Domain) / Warlock 2 (The Fiend)", or "Wizard (School of Evocation)". */
export const classSubText = (x: {
  classId?: string | null;
  subclass?: string | null;
  classes?: { classId: string; level: number; subclass?: string | null }[] | null | undefined;
}) =>
  x.classes && x.classes.length > 1
    ? x.classes.map((k) => `${nameOf(k.classId)} ${k.level}${k.subclass ? ` (${k.subclass})` : ''}`).join(' / ')
    : `${nameOf(x.classId)}${x.subclass ? ` (${x.subclass})` : ''}`;

type Character = Me['characters'][number];
type Campaign = Me['campaigns'][number];
type Listed = Me['looking'][number];

/* A campaign card's colour when it has no map picture to show: steady for each campaign. */
const tint = (id: number): CSSProperties => {
  const h = (id * 67) % 360;
  return { background: `linear-gradient(150deg, hsl(${h} 32% 30%), hsl(${(h + 20) % 360} 30% 15%))` };
};

/** A character's round token, with its picture (or initial); the ring fills with its hit points. */
function Token({
  c,
  size,
}: {
  c: { characterId: number; name: string; portrait: string | null; portraitFx?: string | null; hp?: number | null; maxHp?: number | null };
  size: number;
}) {
  const hurt = c.hp != null && c.maxHp ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 1;
  const initial = c.name.trim().charAt(0).toUpperCase() || '?';
  return (
    <PortraitFx fx={c.portraitFx}>
      <span className="hm-token" style={{ width: size, height: size, background: `conic-gradient(#e2b34a 0 ${hurt * 100}%, #5a4630 ${hurt * 100}% 100%)` }}>
        <span className="hm-face" style={{ fontSize: size * 0.4 }}>
          {c.portrait ? <img src={artUrl(c.portrait, null, c.characterId)} alt="" draggable={false} /> : initial}
        </span>
      </span>
    </PortraitFx>
  );
}

export function Home({ me, reloadMe }: { me: Me; reloadMe: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [joining, setJoining] = useState<Listed | null>(null);

  const newCharacter = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await session.submit(me.accountId, { newCharacter: true }, { type: 'character.create', name: '' });
      if (!r.ok) throw new Error(r.message);
      location.hash = `#/character/${r.characterId}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /* A backup file comes back as a new character; the one it was made from is never touched. */
  const restore = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(true);
      setError(null);
      try {
        location.hash = `#/character/${await restoreCharacter(me.accountId, await readBackup(file))}`;
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    };
    input.click();
  };

  const campaignName = (id: number | null) => me.campaigns.find((c) => c.campaignId === id)?.name;

  return (
    <div className="page wide homepage fitted">
      {error && <p className="error">{error}</p>}
      <div className="hm-grid">
        <section className="hm-panel">
          <div className="hm-head">
            <h2>Your characters</h2>
            <span className="hm-count">{me.characters.length || ''}</span>
          </div>
          <div className="hm-scroll">
            <div className="hm-cards">
              <button className="hm-card hm-blank hm-char" disabled={busy} onClick={() => void newCharacter()}>
                <span className="hm-blank-token">+</span>
                <b>Click to create</b>
                <span className="hm-sub">a new character</span>
              </button>
              <button className="hm-card hm-blank hm-char" disabled={busy} title="Bring back a character from a backup file, as a new copy" onClick={restore}>
                <span className="hm-blank-token">
                  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="M12 3v12M7 10l5 5 5-5M4 19h16" />
                  </svg>
                </span>
                <b>Restore</b>
                <span className="hm-sub">a character from a backup file</span>
              </button>
              {me.characters.map((c) => (
                <CharacterCard key={c.characterId} c={c} campaignName={campaignName} onDeleted={reloadMe} onError={setError} />
              ))}
            </div>
          </div>
        </section>

        <section className="hm-panel">
          <div className="hm-head">
            <h2>Your campaigns</h2>
            <span className="hm-count">{me.campaigns.length || ''}</span>
          </div>
          <div className="hm-scroll">
            {making && <NewCampaign onCancel={() => setMaking(false)} accountId={me.accountId} />}
            <div className="hm-cards">
              {!making && (
                <button className="hm-card hm-blank hm-camp" onClick={() => setMaking(true)}>
                  <span className="hm-blank-map">+</span>
                  <b>Click to create</b>
                  <span className="hm-sub">a campaign, or start from a pack</span>
                </button>
              )}
              {me.campaigns.map((c) => (
                <CampaignCard key={c.campaignId} c={c} accountId={me.accountId} onDeleted={reloadMe} onError={setError} />
              ))}
            </div>

            {me.looking.length > 0 && (
              <div className="hm-looking">
                <div className="hm-head">
                  <h3>Looking for players</h3>
                  <span className="hm-sub">Campaigns whose GM has opened them to anyone. Click one to join.</span>
                </div>
                <div className="hm-cards">
                  {me.looking.map((l) => (
                    <button key={l.campaignId} className="hm-card hm-camp hm-listed" onClick={() => setJoining(l)}>
                      <span className="hm-banner" style={l.background ? undefined : tint(l.campaignId)}>
                        {l.background && <img src={listedPicture(l.background)} alt="" draggable={false} />}
                        <span className="hm-chips">
                          {l.gmName && <span className="hm-chip">GM {l.gmName}</span>}
                          <span className={`hm-chip ${l.open ? 'hm-open' : ''}`}>{l.open ? 'Playing' : 'Offline'}</span>
                          {l.ruleset && <GwChip />}
                        </span>
                      </span>
                      <span className="hm-body">
                        <b className="hm-name">{l.name}</b>
                        <span className="hm-line">
                          {l.players === 0 ? 'No players yet' : `${l.players} ${l.players === 1 ? 'player' : 'players'} so far`}
                          {l.approvalRequired ? ' · the GM approves' : ''}
                        </span>
                        <span className="button primary hm-join">{l.approvalRequired ? 'Ask to join' : 'Join'}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="hm-sub">Campaigns you are already in, or have been removed from, are not listed.</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {joining && (
        <JoinDialog
          listed={joining}
          me={me}
          onClose={() => setJoining(null)}
          onJoined={() => {
            setJoining(null);
            reloadMe();
          }}
        />
      )}
    </div>
  );
}

function CharacterCard({
  c,
  campaignName,
  onDeleted,
  onError,
}: {
  c: Character;
  campaignName: (id: number | null) => string | undefined;
  onDeleted: () => void;
  onError: (m: string | null) => void;
}) {
  const [menu, setMenu] = useState(false);
  const remove = async () => {
    const name = c.name || 'this unnamed character';
    if (c.joined) {
      onError(`${name} is in ${campaignName(c.joined.campaignId) ?? 'a campaign'}: leave it first, from the character's page, then delete it.`);
      return;
    }
    if (
      !(await ask({
        title: 'Delete character',
        body: `Delete ${name} for good? Download a backup first (the ⋯ menu) if you may want it back.`,
        ok: 'Delete',
        danger: true,
      }))
    )
      return;
    onError(null);
    try {
      await api('DELETE', `/characters/${c.characterId}`);
      onDeleted();
    } catch (err) {
      onError((err as Error).message);
    }
  };
  const tag =
    c.status === 'draft'
      ? { text: 'Draft: not finished', kind: 'draft' }
      : c.joined?.status === 'pending'
        ? { text: `Waiting for GM · ${campaignName(c.joined.campaignId) ?? 'a campaign'}`, kind: 'wait' }
        : c.joined
          ? { text: `In ${campaignName(c.joined.campaignId) ?? 'a campaign'}`, kind: 'in' }
          : { text: 'Free', kind: 'free' };
  const what = [c.race ? nameOf(c.race) : '', classText(c)].filter(Boolean).join(' ');
  /* On the card: the total level has its own line, so classes go without theirs. */
  const short = [c.race ? nameOf(c.race) : '', c.classes && c.classes.length > 1 ? c.classes.map((k) => nameOf(k.classId)).join(' / ') : nameOf(c.classId)]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="hm-card hm-char">
      <button className="hm-trash" aria-label={`Delete ${c.name || 'this character'}`} data-tip="Delete…" onClick={() => void remove()}>
        <TrashIcon />
      </button>
      <button className="hm-more" aria-label={`More for ${c.name || 'this character'}`} aria-expanded={menu} onClick={() => setMenu(!menu)}>
        ⋯
      </button>
      {menu && (
        <div className="hm-menu" onMouseLeave={() => setMenu(false)}>
          <a href={`/api/characters/${c.characterId}/backup`} download onClick={() => setMenu(false)}>
            Download backup
          </a>
        </div>
      )}
      {/* A finished character opens on its sheet (Edit & level up is there); one not finished, in the builder. */}
      <a className="hm-char-link" href={c.status === 'draft' ? `#/character/${c.characterId}` : `#/character/${c.characterId}/sheet`}>
        <Token c={c} size={112} />
        <b className="hm-name">{c.name || 'Unnamed character'}</b>
        {c.level > 0 && <span className="hm-level">Level {c.level}</span>}
        <span className="hm-line" title={what}>
          {short || (c.status === 'draft' ? 'Not finished' : '')}
        </span>
        {c.hp !== null && c.maxHp !== null && (
          <span className="hm-hp">
            HP {c.hp} / {c.maxHp}
          </span>
        )}
        <span className={`hm-tag ${tag.kind}`}>{tag.text}</span>
      </a>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  );
}

/** A listed campaign's picture, as anyone may fetch it: built-in art, or a library map's thumbnail. */
const listedPicture = (art: string) => {
  const m = /^m(\d+)\.(\d+)$/.exec(art);
  return m ? `/api/maps/${m[1]}/${m[2]}/picture?thumb` : thumbUrl(artUrl(art, null));
};

function CampaignCard({ c, accountId, onDeleted, onError }: { c: Campaign; accountId: number; onDeleted: () => void; onError: (m: string | null) => void }) {
  /* The map the players are on; players are only ever sent there. */
  const live = c.scenes.find((s) => s.sceneId === c.currentSceneId) ?? c.scenes[0];
  const picture = live?.background ? thumbUrl(artUrl(live.background, c.campaignId)) : null;
  const players = c.party.length;
  return (
    <div className="hm-card hm-camp">
      <span className="hm-banner" style={picture ? undefined : tint(c.campaignId)}>
        {picture && <img src={picture} alt="" draggable={false} />}
        <span className="hm-chips">
          <span className="hm-chip">{c.role === 'gm' ? 'GM' : 'Player'}</span>
          <span className={`hm-chip ${c.open ? 'hm-open' : ''}`}>{c.open ? 'Playing' : 'Offline'}</span>
          {c.lookingForPlayers && <span className="hm-chip hm-lfp">Looking for players</span>}
        </span>
        {players > 0 && (
          <span className="hm-party">
            {c.party.slice(0, 6).map((p) => (
              <span key={p.characterId} title={p.name}>
                <Token c={p} size={30} />
              </span>
            ))}
            {players > 6 && <span className="hm-more-party">+{players - 6}</span>}
          </span>
        )}
      </span>
      <span className="hm-body">
        <a className="hm-name" href={`#/campaign/${c.campaignId}`}>
          {c.name}
        </a>
        <span className="hm-line">
          {live ? `Now: ${live.name}` : c.role === 'gm' ? 'No maps yet' : 'Waiting for the GM'} · {players} {players === 1 ? 'character' : 'characters'}
        </span>
        <span className="hm-actions">
          {live && (c.role === 'gm' || c.open) ? (
            <a className="button primary" href={`#/scene/${c.campaignId}/${live.sceneId}`}>
              Enter
            </a>
          ) : (
            <a className="button primary" href={`#/campaign/${c.campaignId}`}>
              Campaign page
            </a>
          )}
          {c.role === 'gm' && (
            <button
              className="hm-gear hm-camp-trash"
              aria-label={`Delete ${c.name}`}
              data-tip="Delete… (type its name)"
              onClick={async () => {
                onError(null);
                try {
                  if (await deleteCampaign(accountId, c)) onDeleted();
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
            >
              <TrashIcon />
            </button>
          )}
          <a className="button hm-gear" href={`#/campaign/${c.campaignId}`} aria-label={`${c.name}: campaign page`} data-tip="Campaign page">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 20h4L19 9l-4-4L4 16z" />
              <path d="M13.5 6.5l4 4" />
            </svg>
          </a>
        </span>
      </span>
    </div>
  );
}

function NewCampaign({ accountId, onCancel }: { accountId: number; onCancel: () => void }) {
  const [ruleset, setRuleset] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  /* The built-in campaigns one can start from; '' starts a blank one. */
  const [packs, setPacks] = useState<CampaignPackageInfo[]>([]);
  const [from, setFrom] = useState('');
  const pack = packs.find((p) => p.id === from);
  useEffect(() => {
    api<{ packages: CampaignPackageInfo[] }>('GET', '/packages').then(
      (r) => setPacks(r.packages),
      () => {},
    );
  }, []);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ campaignId: number }>('POST', '/campaigns', { name: name.trim() || pack?.title, ...(ruleset ? { ruleset } : {}) });
      if (pack) await installPackage(accountId, r.campaignId, pack.id);
      location.hash = `#/campaign/${r.campaignId}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form
      className="hm-new"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label>
        Ruleset{' '}
        <select
          value={ruleset}
          onChange={(e) => {
            setRuleset(e.target.value);
            setFrom('');
          }}
        >
          <option value="">5e</option>
          <option value="talents">Graywatch</option>
        </select>
      </label>
      {/* The built-in campaigns, and the monsters in them, are 5e. */}
      {!ruleset && (
        <label>
          Start from{' '}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">A blank campaign</option>
            {packs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} (levels {p.levels})
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Campaign name <input autoFocus value={name} maxLength={80} placeholder={pack?.title} onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="primary" disabled={busy || !(name.trim() || pack)}>
        {busy && pack ? 'Setting up…' : 'Create'}
      </button>
      <button type="button" className="link" onClick={onCancel}>
        cancel
      </button>
      {pack && <p className="small">{pack.summary} Its handouts, GM guides and maps come with it; you reveal the handouts in play.</p>}
      <p className="hm-sub">You will be its GM. Invite players from the campaign page, or list it as looking for players.</p>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/** Joining a listed campaign: which character goes (a free one, or a new one made for it). */
function JoinDialog({ listed, me, onClose, onJoined }: { listed: Listed; me: Me; onClose: () => void; onJoined: () => void }) {
  const all = me.characters.filter((c) => c.status === 'active' && !c.joined);
  /* Only a character of the campaign's own ruleset can join it. */
  const free = all.filter((c) => c.ruleset === listed.ruleset);
  const others = listed.ruleset ? all.filter((c) => !c.ruleset) : [];
  const taken = me.characters.filter((c) => c.status === 'active' && c.joined);
  const [picked, setPicked] = useState<number | 'new'>(free[0]?.characterId ?? 'new');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickedName = picked === 'new' ? 'a new character' : (free.find((c) => c.characterId === picked)?.name ?? '');
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('POST', `/campaigns/${listed.campaignId}/join`);
      if (picked === 'new') {
        const r = await session.submit(me.accountId, { newCharacter: true }, { type: 'character.create', name: '' });
        if (!r.ok) throw new Error(r.message);
        location.hash = `#/character/${r.characterId}`;
        return;
      }
      const r = await session.submit(me.accountId, { characterId: picked }, { type: 'character.attach', campaignId: String(listed.campaignId) });
      if (!r.ok) throw new Error(r.message);
      onJoined();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const fresh = (
    <button className={picked === 'new' ? 'on' : ''} onClick={() => setPicked('new')}>
      <span className="hm-blank-token small">+</span>
      <b>New…</b>
      <span>Make one for it</span>
    </button>
  );
  return (
    <div className="hm-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hm-dialog" role="dialog" aria-label={`Join ${listed.name}`}>
        <h2>
          Join {listed.name} {listed.ruleset && <GwChip />}
        </h2>
        <p className="hm-sub">
          {listed.gmName ? `GM ${listed.gmName} · ` : ''}
          {listed.players === 0 ? 'no players yet' : `${listed.players} ${listed.players === 1 ? 'player' : 'players'} so far`}
        </p>
        <p>Which character joins?</p>
        <div className="hm-pick">
          {listed.ruleset && fresh}
          {free.map((c) => (
            <button key={c.characterId} className={picked === c.characterId ? 'on' : ''} onClick={() => setPicked(c.characterId)}>
              <Token c={c} size={60} />
              <b>{c.name}</b>
              <span>Level {c.level}</span>
            </button>
          ))}
          {others.map((c) => (
            <button key={c.characterId} disabled style={{ opacity: 0.45 }}>
              <Token c={c} size={60} />
              <b>{c.name}</b>
              <span>Level {c.level}</span>
              <span>5e</span>
            </button>
          ))}
          {!listed.ruleset && fresh}
        </div>
        <p className="hm-sub">
          {taken.length > 0 &&
            `${taken.length === 1 ? 'One of your characters is' : `${taken.length} of your characters are`} in other campaigns: a character plays in one at a time. `}
          {listed.approvalRequired ? 'The GM approves your character; until then its card says Waiting for GM.' : 'Your character joins at once.'}{' '}
          {others.length > 0 && 'This campaign uses the Graywatch ruleset, so your 5e characters can’t join it. '}
          {picked === 'new'
            ? listed.ruleset
              ? 'You join now, and make a Graywatch character next; bring it in from its page.'
              : 'You join now, and make the character next; bring it in from its page.'
            : ''}
        </p>
        {error && <p className="error">{error}</p>}
        <div className="hm-dialog-foot">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy} onClick={() => void join()}>
            {listed.approvalRequired ? 'Ask to join' : 'Join'} with {pickedName}
          </button>
        </div>
      </div>
    </div>
  );
}
