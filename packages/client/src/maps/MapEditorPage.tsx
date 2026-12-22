/*
 * The map page: a map in the library, full screen. Its owner edits what a
 * new scene on it starts from (terrain, doors, heights, light, lights and labels),
 * and names it; everyone else only looks. Saving
 * reaches the scenes opened on it afterwards; scenes already open keep their
 * own copy.
 */

import {
  HEIGHT_CODE,
  heightCodes,
  LABEL_LIMITS,
  IMAGE_LIMITS,
  heightLetters,
  adoptedPieces,
  newImageAt,
  pieceLights,
  MAP_FILE_VERSION,
  mapEdit,
  PLACED_LIGHTS,
  rleDecode,
  rleEncode,
  type Board as RulesBoard,
  type Cell,
  type GridMap,
  type Height,
  type LightLevel,
  type MapFile,
  type MapImage,
  type MapLight,
  type SceneIntent,
} from '@graywatch/engine';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { artUrl, pickImage, upload } from '../art';
import { PictureDialog } from '../pictures/PictureDialog';
import { AreaChoice, drawHint } from '../pictures/AreaFields';
import { isCloudArt } from '../scene/GroundArt';
import { asToken, clickedBox } from '../scene/MapImages';
import { PicturePicker } from '../pictures/PicturePicker';
import { droppedPicture, laidAs, type Placeable } from '../pictures/pictures';
import { Board, TERRAIN_COLORS, type EditKind, type EditOp, type Tool } from '../scene/Board';
import { ask } from '../dialog';
import { LabelModal, type LabelOpen } from '../scene/LabelModal';

/** A map as GET /maps/<owner>/<id> gives it. */
interface StoredMap {
  accountId: number;
  mapId: number;
  name: string;
  owner: string;
  mine: boolean;
  picture: string | null;
  file: MapFile;
  /** Campaigns with a scene on it (named when you are in them): while any do, it cannot be deleted. */
  usedIn: { campaignId: number | null; name: string | null }[];
}

/** What the page edits; saved as a map file's fields. */
interface Draft {
  name: string;
  terrain: string;
  /** A code per foot (HEIGHT_CODE); null: flat. */
  heights: string | null;
  light: LightLevel;
  lights: MapFile['lights'];
  /** Labels and signs, as the map file keeps them. */
  labels: NonNullable<MapFile['labels']>;
  /** Pictures placed on it, in drawing order, their art the owner's (a<account>.<n>). */
  images: Omit<MapImage, 'id'>[];
}

type PageTool = EditKind | 'height' | 'picture' | 'pan';

const TOOLS: { tool: PageTool; label: string; note: string }[] = [
  { tool: 'brush', label: 'Brush', note: 'Drag to paint squares with the terrain picked' },
  { tool: 'line', label: 'Wall', note: 'Drag along the grid lines, corner to corner: a wall a foot thick' },
  { tool: 'room', label: 'Room', note: 'Drag corner to corner: floor inside a wall' },
  { tool: 'fill', label: 'Fill', note: 'Click: the area joined to that spot takes the terrain picked' },
  { tool: 'door', label: 'Door', note: 'Drag across a gap in a wall: a shut door. Click a door to open or shut it' },
  { tool: 'height', label: 'Heights', note: 'Drag to paint ground high, low, or a ramp between' },
  { tool: 'light', label: 'Lights', note: 'Click to place the light picked; click a light to take it away' },
  { tool: 'label', label: 'Labels', note: 'Click to put a label or sign there; click one to change or remove it' },
  {
    tool: 'picture',
    label: 'Pictures',
    note: 'Drag a picture onto the map, or click it, then the map. Click one to pick it: drag to move, its handles size and turn it',
  },
  { tool: 'pan', label: 'Move map', note: 'Drag the map around (the middle button always does)' },
];
const CODES: { code: string; label: string }[] = [
  { code: '.', label: 'Floor' },
  { code: '#', label: 'Wall' },
  { code: ',', label: 'Difficult' },
  { code: '~', label: 'Water' },
  { code: 'o', label: 'Obstacle' },
  { code: '^', label: 'Hazard' },
  { code: '=', label: 'Ice' },
];
const LEVELS: { level: Height; label: string }[] = [
  { level: 'high', label: 'High' },
  { level: 'middle', label: 'Middle' },
  { level: 'low', label: 'Low' },
  { level: 'ramp', label: 'Ramp' },
];

function draftOf(m: StoredMap): Draft {
  const n = m.file.widthFt * m.file.heightFt;
  const letters = m.file.heights ? rleDecode(m.file.heights, n) : null;
  return {
    name: m.name,
    terrain: rleDecode(m.file.terrain, n) ?? '.'.repeat(n),
    heights: letters ? heightCodes(letters, m.file.version === 1 ? 1 : 2) : null,
    ...withPieces(
      { width: m.file.widthFt, height: m.file.heightFt },
      m.file.labels ?? [],
      m.file.lights,
      (m.file.images ?? []).flatMap((x) => (typeof x.art === 'string' ? [{ ...x, art: x.art }] : [])),
    ),
    light: m.file.light,
  };
}

/** A map's signs and lights of old made pieces, as a scene opened on it would make them: as many as there is room for among its pictures. */
function withPieces(
  map: { width: number; height: number },
  labels: Draft['labels'],
  lights: Draft['lights'],
  images: Draft['images'],
): Pick<Draft, 'labels' | 'lights' | 'images'> {
  const signs = labels.filter((l) => l.kind === 'sign');
  const made = adoptedPieces(map, signs, lights).slice(0, Math.max(0, IMAGE_LIMITS.count - images.length));
  const signsMade = Math.min(signs.length, made.length);
  const lightsMade = made.length - signsMade;
  const keptSigns = new Set(signs.slice(signsMade));
  return {
    labels: labels.filter((l) => l.kind !== 'sign' || keptSigns.has(l)),
    lights: lights.slice(lightsMade),
    images: [...images, ...made],
  };
}

/** A label as a map file keeps it: what is left unsaid (no more words, medium, shown) left out. */
function tidy(l: Draft['labels'][number]): Draft['labels'][number] {
  const out = { ...l, text: l.text.trim() };
  if (out.more?.trim()) out.more = out.more.trim();
  else delete out.more;
  if (!out.hidden) delete out.hidden;
  if (out.size === 'm' || out.kind === 'sign') delete out.size;
  return out;
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
/* The map itself, leaving out its name (which undo leaves alone). */
const sameMap = (a: Draft, b: Draft) => same({ ...a, name: b.name }, b);
/** How many steps back undo reaches. */
const UNDO_STEPS = 100;

export function MapEditorPage({ owner, mapId }: { owner: number; mapId: number }) {
  const [stored, setStored] = useState<StoredMap | null>(null);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tool, setTool] = useState<PageTool>('brush');
  const [labelKind, setLabelKind] = useState<'label' | 'sign'>('label');
  const [labelOpen, setLabelOpen] = useState<LabelOpen | null>(null);
  const [pickedImage, setPickedImage] = useState<string | null>(null);
  /* The picture whose properties are open. */
  const [imageOpen, setImageOpen] = useState<string | null>(null);
  const [placingImage, setPlacingImage] = useState<Placeable | null>(null);
  const [ft, setFt] = useState<1 | 5>(5);
  const [code, setCode] = useState('#');
  const [level, setLevel] = useState<Height>('low');
  const [lightKind, setLightKind] = useState(1);
  const [opacity, setOpacity] = useState(0.6);

  /*
   * Undo and redo: the draft as it was before each step, newest last. A
   * step is one gesture (a whole brush drag, a wall, a fill, a height box,
   * a light, the light level, flattening, a revert); the name and sharing
   * are not steps, and undo leaves them as they are. Saving keeps them.
   */
  const past = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  const [, setSteps] = useState(0);
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const step = () => {
    const d = draftRef.current;
    if (!d) return;
    past.current = [...past.current.slice(1 - UNDO_STEPS), d];
    future.current = [];
    setSteps((n) => n + 1);
  };
  /* Back (or forward) to the nearest draft that differs from this one: a step that changed nothing is passed over. */
  const travel = (from: { current: Draft[] }, to: { current: Draft[] }) => {
    const d = draftRef.current;
    if (!d) return;
    let back = from.current.pop();
    while (back && sameMap(back, d)) back = from.current.pop();
    if (!back) return setSteps((n) => n + 1);
    to.current.push(d);
    setDraft({ ...back, name: d.name });
    setSteps((n) => n + 1);
  };
  const undo = () => travel(past, future);
  const redo = () => travel(future, past);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        pictureKey.current(e);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoKey.current();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        redoKey.current();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  /* Esc stops placing a picture and lets go of the picked one; Delete removes it. */
  const pictureKey = useRef((_: KeyboardEvent) => undefined as void);
  pictureKey.current = (e) => {
    if (e.key === 'Escape') {
      setPlacingImage(null);
      setPickedImage(null);
    } else if (
      e.key === 'Enter' &&
      pickedImage &&
      stored?.mine &&
      tool === 'picture' &&
      !(e.target as Element).closest?.('input, textarea, select, button, [role=dialog]')
    ) {
      e.preventDefault();
      setImageOpen(pickedImage);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && pickedImage && stored?.mine && tool === 'picture') {
      e.preventDefault();
      void imageEdit({ type: 'image.remove', id: pickedImage });
      setPickedImage(null);
    }
  };
  const undoKey = useRef(undo);
  const redoKey = useRef(redo);
  undoKey.current = stored?.mine ? undo : () => undefined;
  redoKey.current = stored?.mine ? redo : () => undefined;

  useEffect(() => {
    api<StoredMap>('GET', `/maps/${owner}/${mapId}`).then(
      (m) => {
        setStored(m);
        setSaved(draftOf(m));
        setDraft(draftOf(m));
        past.current = [];
        future.current = [];
      },
      (err) => setError((err as Error).message),
    );
  }, [owner, mapId]);

  const dirty = !!draft && !!saved && !same(draft, saved);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const width = stored?.file.widthFt ?? 0;
  const height = stored?.file.heightFt ?? 0;
  const map: GridMap | null = useMemo(
    () => (draft ? { id: `edit.${owner}.${mapId}`, width, height, terrain: draft.terrain } : null),
    [draft, owner, mapId, width, height],
  );
  const objects: MapLight[] = useMemo(() => (draft?.lights ?? []).map((l, i) => ({ ...l, id: `ob${i + 1}`, kind: 'light' })), [draft]);
  const board: RulesBoard | null = useMemo(
    () =>
      map
        ? {
            map,
            creatures: {},
            heights: draft!.heights,
            objects: [
              ...objects,
              ...pieceLights(
                map,
                draft!.images.map((m, i) => ({ ...m, id: `im${i + 1}` })),
              ),
            ],
            zones: [],
          }
        : null,
    [map, draft, objects],
  );

  if (error) return <p className="error">{error}</p>;
  if (!stored || !draft || !map || !board) return <p className="loading">Loading…</p>;
  const editable = stored.mine;
  const set = (patch: Partial<Draft>) => {
    if ('light' in patch || 'heights' in patch) step();
    setDraft((d) => d && { ...d, ...patch });
  };

  const onEdit = (op: EditOp) => {
    if (op.kind === 'click' && tool === 'label') {
      const sign = draft.images.findIndex((m) => m.sign && Math.hypot(m.x - (op.at.x + 0.5), m.y - (op.at.y + 0.5)) <= Math.max(2.5, m.w / 2 + 1));
      if (sign >= 0) return setLabelOpen({ piece: { ...draft.images[sign]!, id: `im${sign + 1}` } });
      const near = draft.labels.findIndex((l) => Math.hypot(l.pos.x - op.at.x, l.pos.y - op.at.y) <= 4);
      return setLabelOpen(near >= 0 ? { label: { ...draft.labels[near]!, id: `lb${near + 1}` } } : { add: labelKind, pos: op.at });
    }
    /* A brush drag comes as strokes, the first on one spot: that one starts the step. */
    if (op.kind !== 'stroke' || (op.from.x === op.to.x && op.from.y === op.to.y)) step();
    setDraft((d) => {
      if (!d) return d;
      const t = { width, height, terrain: d.terrain };
      if (op.kind === 'click' && tool === 'light') {
        const near = d.lights.findIndex((l) => Math.hypot(l.pos.x - op.at.x, l.pos.y - op.at.y) <= 2);
        if (near >= 0) return { ...d, lights: d.lights.filter((_, i) => i !== near) };
        const piece = d.images.findIndex((m) => m.light && Math.hypot(m.x - (op.at.x + 0.5), m.y - (op.at.y + 0.5)) <= Math.max(2, m.w / 2 + 0.5));
        if (piece >= 0) return { ...d, images: d.images.filter((_, i) => i !== piece) };
        if (d.images.length >= IMAGE_LIMITS.count) return d;
        const kind = PLACED_LIGHTS[lightKind]!;
        const [lantern] = adoptedPieces(t, [], [{ pos: op.at, name: kind.name, brightFt: kind.brightFt, dimFt: kind.dimFt, lit: true }]);
        return { ...d, images: [...d.images, lantern!] };
      }
      let terrain = d.terrain;
      if (op.kind === 'stroke') terrain = mapEdit.brush(t, op.from, op.to, ft, code);
      else if (op.kind === 'room') terrain = mapEdit.room(t, op.from, op.to);
      else if (op.kind === 'line') terrain = mapEdit.line(t, op.from, op.to, tool === 'door' ? '+' : '#');
      else if (op.kind === 'click' && tool === 'fill') terrain = mapEdit.fill(t, op.at, code);
      else if (op.kind === 'click' && tool === 'door') terrain = mapEdit.toggleDoor(t, op.at) ?? terrain;
      return terrain === d.terrain ? d : { ...d, terrain };
    });
  };
  /* The label window's changes, made to the draft (labels are numbered lb1, lb2, … by their place in the list). */
  const labelEdit = async (i: SceneIntent): Promise<boolean> => {
    const at = 'id' in i ? Number(String(i.id).slice(2)) - 1 : -1;
    step();
    setDraft((d) => {
      if (!d) return d;
      if (i.type === 'label.add') {
        const { type: _t, ...l } = i;
        return { ...d, labels: [...d.labels, tidy(l)].slice(0, LABEL_LIMITS.count) };
      }
      if (i.type === 'label.remove') return { ...d, labels: d.labels.filter((_, k) => k !== at) };
      if (i.type === 'label.set')
        return {
          ...d,
          labels: d.labels.map((l, k) => {
            if (k !== at) return l;
            const { type: _t, id: _id, ...ch } = i;
            return tidy({ ...l, ...ch });
          }),
        };
      return d;
    });
    return true;
  };
  /* Pictures (numbered im1, im2, … by their place in the list), changed as the scene's intents would change them. */
  const imageEdit = async (i: SceneIntent): Promise<boolean> => {
    step();
    setDraft((d) => {
      if (!d) return d;
      if (i.type === 'image.add') {
        const { type: _t, light, sign, shape, tile, area, spreads, ragged, effect, ...m } = i;
        const made: Omit<MapImage, 'id'> = {
          ...m,
          ...(tile && m.look !== 'token'
            ? { tile, ...(area ? { area } : {}), ...(spreads ? { spreads } : {}), ...(ragged ? { ragged } : {}), ...(effect ? { effect } : {}) }
            : shape
              ? { shape }
              : {}),
          ...(light ? { light: { brightFt: light.brightFt, dimFt: light.dimFt, lit: light.lit ?? true } } : {}),
          ...(sign ? { sign } : {}),
        };
        if (d.images.length >= IMAGE_LIMITS.count) return d;
        /* Floor scenery goes under the loose pictures on the floor, as in a scene. */
        const images = [...d.images];
        images.splice(newImageAt(images, made), 0, asToken(made, width, height));
        return { ...d, images };
      }
      const at = 'id' in i ? Number(String(i.id).slice(2)) - 1 : -1;
      const was = d.images[at];
      if (!was) return d;
      if (i.type === 'image.remove') return { ...d, images: d.images.filter((_, k) => k !== at) };
      if (i.type === 'image.lit')
        return was.light ? { ...d, images: d.images.map((m, k) => (k === at ? { ...m, light: { ...was.light!, lit: i.lit } } : m)) } : d;
      if (i.type !== 'image.set') return d;
      const { type: _t, id: _id, to, ...ch } = i;
      const { light, sign, shape, tile, area, effect, ...plain } = ch;
      let now: Omit<MapImage, 'id'> = { ...was, ...plain };
      if (shape === null) delete now.shape;
      else if (shape) now.shape = shape;
      if (tile === null) delete now.tile;
      else if (tile) now.tile = tile;
      /* A repeating one covers all its box; a token never repeats. */
      if (now.tile) delete now.shape;
      if (now.look === 'token') delete now.tile;
      if (area === null) delete now.area;
      else if (area) now.area = area;
      if (effect === null) delete now.effect;
      else if (effect) now.effect = effect;
      for (const k of ['spreads', 'ragged'] as const) if (!now[k]) delete now[k];
      if (!now.tile) for (const k of ['area', 'spreads', 'ragged', 'effect'] as const) delete now[k];
      if (light === null) delete now.light;
      else if (light) now.light = { brightFt: light.brightFt, dimFt: light.dimFt, lit: light.lit ?? was.light?.lit ?? true };
      if (sign === null) delete now.sign;
      else if (sign) now.sign = sign.more?.trim() ? { more: sign.more.trim() } : {};
      if (now.look !== 'token') delete now.look;
      now = asToken(now, width, height, ch.w !== undefined);
      if (!now.rot) delete now.rot;
      if (now.layer !== 'over') delete now.layer;
      if (!now.name?.trim()) delete now.name;
      if (!now.hidden) delete now.hidden;
      if (!now.scenery) delete now.scenery;
      const rest = d.images.filter((_, k) => k !== at);
      const layer = (m: Omit<MapImage, 'id'>) => m.layer ?? 'floor';
      const k =
        to === 'front'
          ? rest.length
          : to === 'back'
            ? Math.max(
                0,
                rest.findIndex((m) => layer(m) === layer(now)),
              )
            : at;
      rest.splice(k, 0, now);
      /* The picked one keeps its pick where it went. */
      if (to) setPickedImage(`im${k + 1}`);
      return { ...d, images: rest };
    });
    return true;
  };
  const placePicture = (p: Cell) => {
    if (!placingImage) return;
    /* Placed once: another is picked from the picker again. */
    setPlacingImage(null);
    addPicture(placingImage, p);
  };
  const addPicture = (pic: Placeable, p: Cell, area?: { x: number; y: number; w: number; h: number; rot?: number }) => {
    const { art, w, h, layer, name, scenery, look, tile } = pic;
    const { x, y, w: bw, h: bh } = area ?? clickedBox(w, h, tile, p);
    void imageEdit({
      type: 'image.add',
      art,
      x,
      y,
      w: bw,
      h: bh,
      ...(area?.rot ? { rot: area.rot } : {}),
      ...(layer ? { layer } : {}),
      ...(name ? { name } : {}),
      ...(scenery ? { scenery } : {}),
      ...(look ? { look } : {}),
      ...laidAs(pic),
    });
    setPickedImage(`im${newImageAt(draft.images, { scenery, layer, look }) + 1}`);
  };
  const paintHeight = (from: Cell, to: Cell) => {
    step();
    setDraft((d) => {
      if (!d) return d;
      const cells = (d.heights ?? HEIGHT_CODE.middle.repeat(width * height)).split('');
      for (let y = from.y; y <= to.y; y++) for (let x = from.x; x <= to.x; x++) cells[y * width + x] = HEIGHT_CODE[level];
      const heights = cells.join('');
      /* All middle ground is a flat map. */
      return { ...d, heights: cells.some((c) => c !== HEIGHT_CODE.middle) ? heights : null };
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const file: Partial<MapFile> = {
        widthFt: width,
        heightFt: height,
        name: draft.name,
        terrain: rleEncode(draft.terrain),
        version: MAP_FILE_VERSION,
        heights: draft.heights ? rleEncode(heightLetters(draft.heights)) : null,
        light: draft.light,
        lights: draft.lights,
        labels: draft.labels,
        images: draft.images,
      };
      const m = await api<StoredMap>('PUT', `/maps/${owner}/${mapId}`, { name: draft.name, file });
      setStored(m);
      setSaved(draftOf(m));
      setDraft(draftOf(m));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const replacePicture = async () => {
    const f = await pickImage();
    if (!f) return;
    setError(null);
    try {
      const m = await upload<StoredMap>(`/maps/${owner}/${mapId}/picture`, f);
      setStored(m);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async () => {
    if (!(await ask({ title: 'Delete map', body: `Delete “${stored.name}” for good? This cannot be undone.`, ok: 'Delete', danger: true }))) return;
    try {
      await api('DELETE', `/maps/${owner}/${mapId}`);
      location.hash = '#/maps';
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const revert = async () => {
    if (!saved || !(await ask({ title: 'Revert', body: 'Throw away your changes since the last save? (Undo brings them back.)', ok: 'Revert' }))) return;
    step();
    setDraft(saved);
  };

  const picture = stored.picture?.startsWith('builtin/') ? `/art/${stored.picture.slice(8)}` : stored.picture ? `/api/maps/${owner}/${mapId}/picture` : null;
  const boardTool: Tool = !editable || tool === 'picture' ? 'inspect' : tool === 'pan' ? 'pan' : tool === 'height' ? 'height' : 'map';
  const noop = () => undefined;

  return (
    <div className="map-page">
      <header className="map-page-bar">
        <a href="#/maps" className="back">
          ← Maps
        </a>
        {editable ? (
          <input className="map-page-name" aria-label="Name" value={draft.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        ) : (
          <h1>{stored.name}</h1>
        )}
        <span className="muted">
          {width} × {height} ft{editable ? '' : ` · by ${stored.owner}`}
        </span>
        <span className="spacer" />
        {error && <span className="error">{error}</span>}
        <a className="link" href={`/api/maps/${owner}/${mapId}/file`} download>
          Download map
        </a>
        {editable && (
          <>
            <button disabled={!past.current.length} onClick={undo} title="Undo the last change (Ctrl+Z)">
              Undo
            </button>
            <button disabled={!future.current.length} onClick={redo} title="Redo what was undone (Ctrl+Shift+Z)">
              Redo
            </button>
            <button disabled={!dirty} onClick={revert}>
              Revert
            </button>
            <button className="primary" disabled={!dirty || saving || !draft.name.trim()} onClick={() => void save()}>
              {saving ? 'Saving…' : dirty ? 'Save map' : 'Saved'}
            </button>
          </>
        )}
      </header>
      <div className="map-page-body">
        {editable && (
          <aside className="map-page-tools" aria-label="Map tools">
            <h3>Tool</h3>
            <div className="tool-list" role="radiogroup" aria-label="Tool">
              {TOOLS.map((t) => (
                <button
                  key={t.tool}
                  role="radio"
                  aria-checked={tool === t.tool}
                  className={tool === t.tool ? 'on' : ''}
                  title={t.note}
                  onClick={() => setTool(t.tool)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="muted small">{TOOLS.find((t) => t.tool === tool)?.note}</p>

            {(tool === 'brush' || tool === 'fill') && (
              <>
                <h3>Terrain</h3>
                <div className="tool-list" role="radiogroup" aria-label="Terrain">
                  {CODES.map((c) => (
                    <button key={c.code} role="radio" aria-checked={code === c.code} className={code === c.code ? 'on' : ''} onClick={() => setCode(c.code)}>
                      <span className="terrain-swatch" style={{ background: TERRAIN_COLORS[c.code] }} aria-hidden="true" />
                      {c.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tool === 'height' && (
              <>
                <h3>Height</h3>
                <div className="tool-list" role="radiogroup" aria-label="Height">
                  {LEVELS.map((l) => (
                    <button
                      key={l.level}
                      role="radio"
                      aria-checked={level === l.level}
                      className={level === l.level ? 'on' : ''}
                      onClick={() => setLevel(l.level)}
                    >
                      <span className={`height-swatch ${l.level}`} aria-hidden="true" />
                      {l.label}
                    </button>
                  ))}
                </div>
                <button className="link" disabled={!draft.heights} onClick={() => set({ heights: null })}>
                  Make it all flat
                </button>
              </>
            )}
            {tool === 'label' && (
              <>
                <h3>To place</h3>
                <span className="seg" role="radiogroup" aria-label="To place">
                  {(['label', 'sign'] as const).map((k) => (
                    <button key={k} role="radio" aria-checked={labelKind === k} className={labelKind === k ? 'on' : ''} onClick={() => setLabelKind(k)}>
                      {k === 'label' ? 'Label' : 'Sign'}
                    </button>
                  ))}
                </span>
                <p className="muted small">
                  {labelKind === 'label' ? 'A place’s name, seen once the party has explored there.' : 'A marker to read, seen while the party can see it.'}
                </p>
              </>
            )}
            {tool === 'picture' && (
              <>
                <h3>Pictures ({draft.images.length})</h3>
                <PicturePicker armed={placingImage?.art ?? null} onPick={setPlacingImage} />
                {placingImage?.tile && !placingImage.look && (
                  <AreaChoice
                    draw={placingImage.draw ?? 'rect'}
                    spreads={!!placingImage.spreads}
                    onChange={(to) => setPlacingImage((p) => p && { ...p, ...to })}
                  />
                )}
                {placingImage && (
                  <p className="hud-armed small">
                    {placingImage.tile ? drawHint(placingImage.draw ?? 'rect', isCloudArt(placingImage.art)) : 'Click the map where it goes. Esc to stop.'}
                  </p>
                )}
                {pickedImage && draft.images[Number(pickedImage.slice(2)) - 1] && (
                  <>
                    <div className="buttons">
                      <button onClick={() => setImageOpen(pickedImage)}>Properties…</button>
                      {(() => {
                        const m = draft.images[Number(pickedImage.slice(2)) - 1]!;
                        return (
                          <>
                            {m.look !== 'token' && (
                              <button onClick={() => void imageEdit({ type: 'image.set', id: pickedImage, layer: m.layer === 'over' ? 'floor' : 'over' })}>
                                {m.layer === 'over' ? 'Put it on the floor' : 'Put it overhead'}
                              </button>
                            )}
                            <button onClick={() => void imageEdit({ type: 'image.set', id: pickedImage, hidden: !m.hidden })}>
                              {m.hidden ? 'Show players' : 'Hide from players'}
                            </button>
                            <button
                              className="danger"
                              onClick={() => {
                                void imageEdit({ type: 'image.remove', id: pickedImage });
                                setPickedImage(null);
                              }}
                            >
                              Remove
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </>
                )}
                <p className="muted small">
                  Click a picture to pick it and drag it to move it. Its corners size it, keeping its shape (a repeating one's sides too: more tiles, never
                  stretched), the knob above turns it; Shift for no snapping. Double-click it, press Enter or click its ⚙ for its properties. Overhead pictures
                  (a roof, a canopy) cover the creatures.
                </p>
              </>
            )}
            {tool === 'light' && (
              <>
                <h3>Light to place</h3>
                <select aria-label="Light to place" value={lightKind} onChange={(e) => setLightKind(Number(e.target.value))}>
                  {PLACED_LIGHTS.map((l, i) => (
                    <option key={l.name} value={i}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            {['brush', 'line', 'room', 'door', 'height'].includes(tool) && (
              <>
                <h3>Grid</h3>
                <div className="tool-seg" role="radiogroup" aria-label="Grid">
                  {([5, 1] as const).map((k) => (
                    <button key={k} role="radio" aria-checked={ft === k} className={ft === k ? 'on' : ''} onClick={() => setFt(k)}>
                      {k} ft
                    </button>
                  ))}
                </div>
              </>
            )}

            <h3>The map</h3>
            <label className="field">
              Light
              <select value={draft.light} onChange={(e) => set({ light: e.target.value as LightLevel })}>
                <option value="bright">Bright</option>
                <option value="dim">Dim</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            {picture && (
              <label className="field">
                Terrain over the picture
                <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
              </label>
            )}
            <button onClick={() => void replacePicture()} title="The picture is stretched over the map as it is">
              {picture ? 'Replace picture…' : 'Add a picture…'}
            </button>
            <p className="muted small">Saving changes the scenes opened on this map from now on. Scenes already open keep their own copy.</p>
            {stored.usedIn.length ? (
              <div className="map-in-use">
                <button className="link danger" disabled title="Delete the campaigns that have a scene on it first">
                  Delete this map
                </button>
                <p className="muted small">
                  It can't be deleted while a campaign has a scene on it:{' '}
                  {stored.usedIn.map((u, i) => (
                    <span key={u.campaignId ?? `other${i}`}>
                      {i > 0 && ', '}
                      {u.campaignId ? <a href={`#/campaign/${u.campaignId}`}>{u.name}</a> : 'another GM’s campaign'}
                    </span>
                  ))}
                  .
                </p>
              </div>
            ) : (
              <button className="link danger" onClick={() => void remove()}>
                Delete this map
              </button>
            )}
          </aside>
        )}
        <main className="map-area">
          <Board
            map={map}
            lightMarks
            board={board}
            tool={boardTool}
            aiming={false}
            selectedId={null}
            activeId={null}
            inspectId={null}
            targets={[]}
            candidates={[]}
            path={null}
            warn={null}
            area={null}
            marks={[]}
            fx={[]}
            objects={objects}
            labels={draft.labels.map((l, i) => ({ ...l, id: `lb${i + 1}` }))}
            images={draft.images.map((m, i) => ({ ...m, id: `im${i + 1}` }))}
            imageSrc={(a) => artUrl(a, null)}
            drawArea={
              editable && placingImage?.tile && !placingImage.look
                ? {
                    tile: placingImage.tile,
                    src: artUrl(placingImage.art, null),
                    shape: placingImage.draw ?? 'rect',
                    spreads: placingImage.spreads,
                    cloud: isCloudArt(placingImage.art) ? placingImage.art : undefined,
                    onArea: (r) => (setPlacingImage(null), addPicture(placingImage, { x: 0, y: 0 }, r)),
                  }
                : null
            }
            arrange={
              editable && tool === 'picture'
                ? {
                    picked: pickedImage,
                    onPick: setPickedImage,
                    onChange: (id, to) => imageEdit({ type: 'image.set', id, ...to }),
                    onOpen: setImageOpen,
                  }
                : null
            }
            editLabels={editable}
            onOpenLabel={(id) => {
              const i = Number(id.slice(2)) - 1;
              if (draft.labels[i]) setLabelOpen({ label: { ...draft.labels[i]!, id } });
            }}
            exactHp={() => true}
            canDrag={() => false}
            planPath={() => null}
            onHover={noop}
            onPoint={placePicture}
            onDropPicture={
              editable
                ? (at) =>
                    void droppedPicture()?.then((p) => {
                      setPlacingImage(null);
                      addPicture(p, at);
                    })
                : undefined
            }
            onToken={noop}
            onDrop={noop}
            onMark={noop}
            ghost={null}
            artUrl={(a) => a}
            background={picture}
            terrainOpacity={picture ? opacity : 1}
            heights={draft.heights}
            showHeights
            paintLevel={level}
            paintFt={ft}
            onPaintHeight={editable ? paintHeight : undefined}
            shapes={[]}
            shapeKind="rect"
            shapeColor="#000"
            selectedShape={null}
            editKind={tool === 'height' || tool === 'pan' || tool === 'picture' ? undefined : tool}
            editFt={ft}
            onEdit={editable ? onEdit : undefined}
            onMenu={noop}
          />
          {imageOpen &&
            editable &&
            (() => {
              const m = draft.images[Number(imageOpen.slice(2)) - 1];
              return m ? (
                <PictureDialog
                  key={imageOpen}
                  open={{ kind: 'piece', m: { ...m, id: imageOpen }, src: artUrl(m.art, null), campaignId: null }}
                  submit={(i) => imageEdit(i)}
                  onClose={() => setImageOpen(null)}
                />
              ) : null;
            })()}
          {labelOpen && editable && (
            <LabelModal
              open={labelOpen}
              gm
              submit={(i) => (i.type.startsWith('image.') ? imageEdit(i) : labelEdit(i))}
              onClose={() => setLabelOpen(null)}
              map={{ width, height }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
