"""
Graywatch's own subclasses and spells (content/original). High fantasy,
written for Graywatch; mechanics lean on what the engine automates:
feature data (acFormula, acBonus, weapon riders, initiative, speedBonus,
attacksPerAction), grants (resist, darkvision, hpPerLevel, skills, profs,
spells, spellList) and spells built from the engine's steps.

Run it after changing it; it rewrites both JSON files and the catalogue:

    python3 packages/engine/scripts/gen-original.py
"""
import json, os, importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'src', 'content')
DOCS = os.path.join(HERE, '..', '..', '..', 'docs')
spec = importlib.util.spec_from_file_location('fmt', os.path.join(HERE, 'format-content.py'))
fmt = importlib.util.module_from_spec(spec); spec.loader.exec_module(fmt)

SRD_SPELLS = {s['id'] for s in json.load(open(f'{ROOT}/srd51/spells.json'))}
LISTS = json.load(open(f'{ROOT}/srd51/lists.json'))
SKILLS = {s['id'] for s in LISTS['skills']}
TOOLS = {t['id'] for t in LISTS['tools']}

# ------------------------------------------------------------------ spells

SPELLS = []
def spell(id, name, level, school, summary, target, steps, *, time='action', range=60, conc=False, rounds=None, rangeText=None):
    s = {'id': f'original:spell:{id}', 'name': name, 'level': level, 'school': school, 'castingTime': time, 'rangeFt': range}
    if rangeText: s['rangeText'] = rangeText
    s.update({'concentration': conc, 'durationRounds': rounds, 'target': target, 'steps': steps, 'summary': summary, 'classes': []})
    SPELLS.append(s)

one = {'kind': 'creatures', 'count': 1}
def upto(n, per=1): return {'kind': 'creatures', 'count': n, 'perSlot': per, 'upTo': True}
def sphere(r): return {'kind': 'sphere', 'radiusFt': r}
def cone(l): return {'kind': 'cone', 'lengthFt': l}
def dmg(dice, type, per=None):
    d = {'dice': dice, 'type': type}
    if per: d['perSlot'] = per
    return d

spell('undertow', 'Undertow', 1, 'conjuration',
      'A churning current seizes one creature: Strength save or 2d8 bludgeoning and restrained (it repeats the save at the end of each of its turns). 1d8 more per slot level.',
      one, [{'op': 'save', 'ability': 'str', 'half': False, 'damage': [dmg('2d8', 'bludgeoning', '1d8')], 'effect': {'conditions': ['restrained'], 'repeatSave': True}}],
      conc=True, rounds=10)
spell('stage-fright', 'Stage Fright', 1, 'enchantment',
      'You fix a creature with the dread of every forgotten line: Wisdom save or frightened (it repeats the save at the end of each of its turns). One more creature per slot level.',
      upto(1), [{'op': 'save', 'ability': 'wis', 'half': False, 'effect': {'conditions': ['frightened'], 'repeatSave': True}}], conc=True, rounds=10)
spell('falling-star', 'Falling Star', 1, 'evocation',
      'A mote of starlight streaks down on a creature you can see: ranged spell attack, 2d10 radiant. 1d10 more per slot level.',
      one, [{'op': 'attack', 'kind': 'ranged', 'damage': [dmg('2d10', 'radiant', '1d10')]}], range=120)
spell('kindled-welcome', 'Kindled Welcome', 1, 'evocation',
      'The warmth of a hearth fire mends up to three creatures you can see: each regains 1d6 + your spellcasting modifier hit points. 1d6 more per slot level.',
      {'kind': 'creatures', 'count': 3, 'upTo': True}, [{'op': 'heal', 'dice': '1d6', 'addMod': True, 'perSlot': '1d6', 'notTypes': ['undead', 'construct']}], range=30)
spell('wayfarers-boon', "Wayfarer's Boon", 1, 'divination',
      "As a bonus action you point one traveller down the luckier road: it adds 1d4 to its attack rolls and saving throws while you concentrate. One more creature per slot level.",
      upto(1), [{'op': 'apply', 'mods': {'attackDice': '1d4', 'saveDice': '1d4'}}], time='bonus', range=30, conc=True, rounds=10)
spell('briar-grasp', 'Briar Grasp', 1, 'conjuration',
      'Thorned vines burst from the ground under up to two creatures within 30 ft of each other: Strength save or 1d6 piercing and restrained (each repeats the save at the end of its turns). One more creature per slot level.',
      {'kind': 'creatures', 'count': 2, 'perSlot': 1, 'upTo': True, 'withinFtOfEachOther': 30},
      [{'op': 'save', 'ability': 'str', 'half': False, 'damage': [dmg('1d6', 'piercing')], 'effect': {'conditions': ['restrained'], 'repeatSave': True}}],
      conc=True, rounds=10)
spell('veil-of-mist', 'Veil of Mist', 1, 'conjuration',
      'A bank of silver mist rolls over a 10-ft-radius sphere: each creature in it makes a Constitution save or is blinded while you concentrate (repeating the save at the end of each of its turns).',
      sphere(10), [{'op': 'save', 'ability': 'con', 'half': False, 'effect': {'conditions': ['blinded'], 'repeatSave': True}}], range=90, conc=True, rounds=10)
spell('stone-fist', 'Stone Fist', 1, 'transmutation',
      'Your hand turns to living granite for one blow: melee spell attack, 3d8 bludgeoning. 1d8 more per slot level.',
      one, [{'op': 'attack', 'kind': 'melee', 'damage': [dmg('3d8', 'bludgeoning', '1d8')]}], range='touch')
spell('shardstorm', 'Shardstorm', 1, 'evocation',
      'A spray of glittering glass shards fans out in a 15-ft cone: Dexterity save, 2d8 piercing, half on a success. 1d8 more per slot level.',
      cone(15), [{'op': 'save', 'ability': 'dex', 'half': True, 'damage': [dmg('2d8', 'piercing', '1d8')]}], range='self', rangeText='self (15-ft cone)')
spell('searing-syllable', 'Searing Syllable', 1, 'enchantment',
      'You speak one word of the first language into a creature\'s mind: Wisdom save, 3d6 psychic, half on a success. 1d6 more per slot level.',
      one, [{'op': 'save', 'ability': 'wis', 'half': True, 'damage': [dmg('3d6', 'psychic', '1d6')]}])
spell('cinder-bloom', 'Cinder Bloom', 2, 'evocation',
      'A flower of embers opens in a 10-ft-radius sphere: Dexterity save, 3d6 fire, half on a success. 1d6 more per slot level.',
      sphere(10), [{'op': 'save', 'ability': 'dex', 'half': True, 'damage': [dmg('3d6', 'fire', '1d6')]}], range=90)
spell('swarm-sting', 'Swarm Sting', 2, 'conjuration',
      'A humming cloud of golden bees fills a 10-ft-radius sphere: Constitution save, 2d8 poison and poisoned while you concentrate (repeating the save each turn), half damage and no poison on a success. 1d8 more per slot level.',
      sphere(10), [{'op': 'save', 'ability': 'con', 'half': True, 'damage': [dmg('2d8', 'poison', '1d8')], 'effect': {'conditions': ['poisoned'], 'repeatSave': True}}],
      range=60, conc=True, rounds=10)
spell('beacon-flare', 'Beacon Flare', 2, 'evocation',
      'A lighthouse blaze bursts in a 10-ft-radius sphere: Constitution save, 3d8 radiant and blinded until the end of your next turn, half damage and not blinded on a success. 1d8 more per slot level.',
      sphere(10), [{'op': 'save', 'ability': 'con', 'half': True, 'damage': [dmg('3d8', 'radiant', '1d8')], 'effect': {'conditions': ['blinded']}}], range=60, rounds=1)
spell('hourglass-curse', 'Hourglass Curse', 2, 'transmutation',
      'Sand runs slow around up to two creatures: Wisdom save or each takes 1d6 off its attack rolls and saving throws while you concentrate (repeating the save at the end of its turns). One more creature per slot level.',
      upto(2), [{'op': 'save', 'ability': 'wis', 'half': False, 'effect': {'mods': {'attackDice': '-1d6', 'saveDice': '-1d6'}, 'repeatSave': True}}], conc=True, rounds=10)
spell('prism-ray', 'Prism Ray', 2, 'evocation',
      'A beam split through a crystal lens: ranged spell attack, 2d6 radiant and 2d6 fire. 1d6 more radiant per slot level.',
      one, [{'op': 'attack', 'kind': 'ranged', 'damage': [dmg('2d6', 'radiant', '1d6'), dmg('2d6', 'fire')]}], range=120)
spell('wyrmfire', 'Wyrmfire', 2, 'evocation',
      'You exhale the fire of an elder dragon in a 15-ft cone: Dexterity save, 4d6 fire, half on a success. 1d6 more per slot level.',
      cone(15), [{'op': 'save', 'ability': 'dex', 'half': True, 'damage': [dmg('4d6', 'fire', '1d6')]}], range='self', rangeText='self (15-ft cone)')
spell('starward-blessing', 'Starward Blessing', 2, 'abjuration',
      'Up to three creatures are marked with a constellation: each adds 1d6 to its saving throws while you concentrate. One more creature per slot level.',
      upto(3), [{'op': 'apply', 'mods': {'saveDice': '1d6'}}], range=30, conc=True, rounds=10)
spell('maelstrom', 'Maelstrom', 3, 'conjuration',
      'A whirlpool of sea water spins in a 15-ft-radius sphere: Strength save, 4d8 bludgeoning and restrained while you concentrate (repeating the save each turn); half damage and free on a success. 1d8 more per slot level.',
      sphere(15), [{'op': 'save', 'ability': 'str', 'half': True, 'damage': [dmg('4d8', 'bludgeoning', '1d8')], 'effect': {'conditions': ['restrained'], 'repeatSave': True}}],
      range=120, conc=True, rounds=10)
spell('tremor-ring', 'Tremor Ring', 3, 'evocation',
      'You strike the earth and a ring of force rolls out in a 15-ft-radius sphere: Dexterity save, 4d6 bludgeoning and 2d6 thunder, half on a success. 1d6 more bludgeoning per slot level.',
      sphere(15), [{'op': 'save', 'ability': 'dex', 'half': True, 'damage': [dmg('4d6', 'bludgeoning', '1d6'), dmg('2d6', 'thunder')]}], range=60)
spell('pearl-tide', 'Pearl Tide', 3, 'evocation',
      'A shimmering wave of pearl-light washes over up to five creatures you can see: each regains 2d6 + your spellcasting modifier hit points. 1d6 more per slot level.',
      {'kind': 'creatures', 'count': 5, 'upTo': True}, [{'op': 'heal', 'dice': '2d6', 'addMod': True, 'perSlot': '1d6', 'notTypes': ['undead', 'construct']}], range=60)

SPELL_IDS = {s['id'] for s in SPELLS}

def sp(*names):
    out = []
    for n in names:
        sid = f'original:spell:{n}' if f'original:spell:{n}' in SPELL_IDS else f'srd51:spell:{n}'
        assert sid in SRD_SPELLS or sid in SPELL_IDS, n
        out.append(sid)
    return out

# ------------------------------------------------------------------ features

def feat(id, name, summary, *, auto=True, data=None, uses=None):
    f = {'id': id, 'name': name, 'summary': summary, 'automated': auto}
    if uses: f['uses'] = uses
    if data: f['data'] = data
    return f

def rider(**kw): return {'weapon': kw}
WEAPONS = ['simple', 'martial']

SUBCLASSES = {}
def sub(cls, id, label, summary, levels):
    for n, l in levels.items():
        g = l.get('grants', {})
        for c in l.get('choices', []):
            for s in c['from']: assert s in SKILLS, s
        for t in g.get('tools', []): assert t in TOOLS, t
    SUBCLASSES.setdefault(f'srd51:class:{cls}', []).append({'id': id, 'label': label, 'summary': summary, 'levels': levels})

ALTS = {
    'deception': ['persuasion', 'performance', 'insight'], 'arcana': ['history', 'religion', 'investigation'], 'performance': ['persuasion', 'intimidation', 'acrobatics'],
    'stealth': ['perception', 'survival', 'acrobatics'], 'history': ['arcana', 'insight', 'investigation', 'religion'], 'sleight-of-hand': ['deception', 'insight'],
    'acrobatics': ['athletics', 'stealth', 'perception'], 'athletics': ['acrobatics', 'stealth', 'perception'],
}
def G(**kw):
    skills = kw.pop('skills', None)
    out = {'grants': kw}
    if skills:
        opts = list(dict.fromkeys(skills + [a for k in skills for a in ALTS[k]]))
        label = ' or '.join(x.replace('-', ' ').title() for x in skills)
        out['choices'] = [{'id': 'skill', 'label': f'Skill: {label} (another if you have it)', 'kind': 'skill', 'count': len(skills), 'from': opts}]
    return out

# ---------------------------------------------------------------- barbarian (3, 6, 10)

sub('barbarian', 'stormborn', 'Path of the Stormborn', 'Your fury is a thunderhead: blows that boom, a hide that shrugs off lightning.', {
    '3': G(resist=['lightning', 'thunder'], features=[
        feat('thunderhead', 'Thunderhead', 'Your melee weapon attacks crack like thunder: 1d4 extra thunder damage.', data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d4', 'type': 'thunder'})),
        feat('storm-hide', 'Storm Hide', 'You have resistance to lightning and thunder damage.')]),
    '6': G(features=[
        feat('gale-runner', 'Gale Runner', 'The wind is at your back: +10 ft speed while not in heavy armor.', data={'speedBonus': 10, 'speedWhen': 'not-heavy'}),
        feat('thunderhead', 'Thunderhead', 'Your melee weapon attacks crack like thunder: 1d6 extra thunder damage.', data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d6', 'type': 'thunder'}))]),
    '10': G(features=[
        feat('thunderhead', 'Thunderhead', 'Your melee weapon attacks crack like thunder: 1d8 extra thunder damage.', data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d8', 'type': 'thunder'})),
        feat('lightning-rod', 'Lightning Rod', 'Once per short rest, when a creature within 5 ft hits you, your reaction calls down 2d8 lightning on it.', auto=False, uses={'max': 1, 'per': 'short'})]),
})
sub('barbarian', 'siegebreaker', 'Path of the Siegebreaker', 'You fight with the long, heavy weapons that broke castle gates, and you do not fall easily.', {
    '3': G(features=[
        feat('long-haft', 'Long Haft', 'With a two-handed melee weapon you reach 5 ft further.', data=rider(kind='melee', needs=['two-handed'], reachFt=5)),
        feat('gate-breaker', 'Gate-Breaker', 'Heavy weapons land with the weight of a ram: +2 damage with heavy melee weapons.', data=rider(kind='melee', needs=['heavy'], damage=2))]),
    '6': G(hpPerLevel=1, features=[feat('iron-frame', 'Iron Frame', 'Your hit point maximum rises by 1 for each of your levels.')]),
    '10': G(features=[feat('earthshaker', 'Earthshaker', 'Your heavy weapon attacks score a critical hit on a 19 or 20.', data=rider(kind='melee', needs=['heavy'], critOn=19))]),
})
sub('barbarian', 'sunforged', 'Path of the Sunforged', 'Sworn at a dawn shrine, you rage with the heat of noon and stand in fire unburnt.', {
    '3': G(resist=['fire'], features=[
        feat('noonday-blows', 'Noonday Blows', 'Your melee weapon attacks burn with sunlight: 1d4 extra radiant damage.', data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d4', 'type': 'radiant'})),
        feat('sunhide', 'Sunhide', 'You have resistance to fire damage.')]),
    '6': G(resist=['radiant'], features=[
        feat('dawn-vigil', 'Dawn Vigil', 'You are first awake and first to act: add your Wisdom modifier to initiative. You also resist radiant damage.', data={'initiative': 'wis'})]),
    '10': G(features=[
        feat('noonday-blows', 'Noonday Blows', 'Your melee weapon attacks burn with sunlight: 1d8 extra radiant damage.', data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d8', 'type': 'radiant'}))]),
})

# ---------------------------------------------------------------- bard (3, 6) known: granted spells are always known

sub('bard', 'masks', 'College of Masks', 'Players of the masked theatre, who wear a dozen faces and frighten kings with a line.', {
    '3': G(skills=['deception'], tools=['disguise-kit'], spells=sp('stage-fright', 'disguise-self'), features=[
        feat('many-faces', 'Many Faces', 'You gain proficiency in Deception and the disguise kit, and always know Stage Fright and Disguise Self.')]),
    '6': G(spells=sp('hideous-laughter', 'blindness-deafness'), features=[
        feat('spotlight', 'Spotlight', 'All eyes turn to you: add your Charisma modifier to initiative. You always know Hideous Laughter and Blindness/Deafness.', data={'initiative': 'cha'})]),
})
sub('bard', 'iron-chorus', 'College of the Iron Chorus', 'Forge-singers of the dwarf-holds, who beat battle hymns on shield and anvil.', {
    '3': G(armorProf=['medium', 'shield'], weaponProf=['martial'], features=[
        feat('anvil-hymn', 'Anvil Hymn', 'You train with medium armor, shields and martial weapons, and your melee weapon attacks ring: 1d4 extra thunder damage.',
             data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d4', 'type': 'thunder'}))]),
    '6': G(spells=sp('shatter'), features=[
        feat('extra-attack', 'Extra Attack', 'You attack twice when you take the Attack action. You always know Shatter.', data={'attacksPerAction': 2})]),
})
sub('bard', 'starlight', 'College of Starlight', 'Astronomer-poets who read fate in the night sky and sing it down as light.', {
    '3': G(skills=['arcana'], spells=sp('falling-star', 'guiding-bolt'), features=[
        feat('star-chart', 'Star Chart', 'You gain proficiency in Arcana and always know Falling Star and Guiding Bolt.')]),
    '6': G(spells=sp('starward-blessing'), darkvisionFt=60, features=[
        feat('night-eyes', 'Night Eyes', 'You see in darkness within 60 ft, and you always know Starward Blessing.'),
        feat('constellation-ward', 'Constellation Ward', 'Faint stars circle you: +1 AC.', data={'acBonus': {'value': 1}})]),
})

# ---------------------------------------------------------------- cleric (1, 2, 6, 8; domain spells at 1, 3, 5, 7, 9)

sub('cleric', 'tide', 'Tide Domain', 'Priests of the sea, who keep the harbour lights and call the waves to heel.', {
    '1': G(spells=sp('undertow', 'cure-wounds'), resist=['cold'], weaponProf=['martial'], features=[
        feat('sea-blessed', 'Sea-Blessed', 'You resist cold, can use martial weapons (the trident is sacred to you), and always have Undertow and Cure Wounds prepared.')]),
    '2': G(features=[feat('cd-riptide', 'Channel Divinity: Riptide', 'As an action, creatures of your choice within 30 ft make a Strength save or are pulled 15 ft toward you or pushed 15 ft away.', auto=False)]),
    '3': G(spells=sp('hold-person', 'shatter')),
    '5': G(spells=sp('maelstrom', 'sleet-storm')),
    '6': G(features=[feat('tidal-poise', 'Tidal Poise', 'You move like water: +1 AC in any armor.', data={'acBonus': {'value': 1, 'when': 'armored'}})]),
    '7': G(spells=sp('ice-storm', 'control-water')),
    '8': G(features=[feat('crashing-wave', 'Crashing Wave', 'Your weapon attacks carry the weight of the sea: 1d8 extra cold damage.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'cold'}))]),
    '9': G(spells=sp('cone-of-cold', 'pearl-tide')),
})
sub('cleric', 'hearth', 'Hearth Domain', 'Keepers of the hearth-flame, the guest-right and the home that holds against the night.', {
    '1': G(armorProf=['heavy'], spells=sp('kindled-welcome', 'sanctuary'), features=[
        feat('hearthkeeper', 'Hearthkeeper', 'You train with heavy armor and always have Kindled Welcome and Sanctuary prepared.'),
        feat('warm-hands', 'Warm Hands', 'When a spell of yours restores hit points, the creature regains 2 + the spell\'s level more.', auto=False)]),
    '2': G(features=[feat('cd-open-door', 'Channel Divinity: Open Door', 'As an action, allies within 30 ft gain temporary hit points equal to your cleric level.', auto=False)]),
    '3': G(spells=sp('aid', 'warding-bond')),
    '5': G(spells=sp('cinder-bloom', 'tiny-hut')),
    '6': G(resist=['fire'], features=[feat('banked-coals', 'Banked Coals', 'You resist fire damage.')]),
    '7': G(spells=sp('guardian-of-faith', 'fire-shield')),
    '8': G(features=[feat('ember-strike', 'Ember Strike', 'Your weapon attacks carry hearth-fire: 1d8 extra fire damage.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'fire'}))]),
    '9': G(spells=sp('mass-cure-wounds', 'hallow')),
})
sub('cleric', 'crossroads', 'Crossroads Domain', 'Servants of the god at the fork in the road: travellers, luck, and the right choice made quickly.', {
    '1': G(spells=sp('wayfarers-boon', 'longstrider'), features=[
        feat('first-step', 'First Step', 'Add your Wisdom modifier to initiative. You always have Wayfarer\'s Boon and Longstrider prepared.', data={'initiative': 'wis'})]),
    '2': G(features=[feat('cd-which-way', 'Channel Divinity: Which Way', 'As a reaction when a creature you can see makes an attack roll or save, roll a d6 and add or subtract it.', auto=False)]),
    '3': G(spells=sp('misty-step', 'augury')),
    '5': G(spells=sp('haste', 'sending')),
    '6': G(features=[feat('road-legs', 'Road Legs', '+10 ft speed while not in heavy armor.', data={'speedBonus': 10, 'speedWhen': 'not-heavy'})]),
    '7': G(spells=sp('dimension-door', 'freedom-of-movement')),
    '8': G(features=[feat('signpost-strike', 'Signpost Strike', 'Your weapon attacks land true: 1d8 extra force damage.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'force'}))]),
    '9': G(spells=sp('teleportation-circle', 'commune')),
})

# ---------------------------------------------------------------- druid (2, 6, 10; circle spells at 3, 5, 7, 9)

sub('druid', 'ash', 'Circle of Ash', 'Druids of the burn and the green after it: fire that clears, ash that feeds the seed.', {
    '2': G(resist=['fire'], spells=sp('burning-hands'), features=[
        feat('ashbark', 'Ashbark', 'Your skin hardens like charred bark: without armor, AC 11 + Dexterity + Wisdom. You resist fire and always have Burning Hands prepared.',
             data={'acFormula': {'base': 11, 'add': ['dex', 'wis']}})]),
    '3': G(spells=sp('cinder-bloom', 'flaming-sphere')),
    '5': G(spells=sp('fireball', 'plant-growth')),
    '6': G(features=[feat('green-after-fire', 'Green After Fire', 'When a spell of yours deals fire damage, one creature you can see regains hit points equal to your Wisdom modifier.', auto=False)]),
    '7': G(spells=sp('wall-of-fire', 'fire-shield')),
    '9': G(spells=sp('flame-strike', 'mass-cure-wounds')),
    '10': G(features=[feat('phoenix-seed', 'Phoenix Seed', 'Once per long rest, when you drop to 0 hit points you burst into flame and rise with half your hit points instead.', auto=False, uses={'max': 1, 'per': 'long'})]),
})
sub('druid', 'stone', 'Circle of Stone', 'Druids of the mountain\'s heart, patient as granite and as hard to move.', {
    '2': G(hpPerLevel=1, armorProf=['heavy'], spells=sp('stone-fist'), features=[
        feat('granite-heart', 'Granite Heart', 'Your hit point maximum rises by 1 per level, you can wear heavy armor (of stone and bone, never metal), and you always have Stone Fist prepared.')]),
    '3': G(spells=sp('barkskin', 'spike-growth')),
    '5': G(spells=sp('tremor-ring', 'meld-into-stone')),
    '6': G(resist=['bludgeoning'], features=[feat('weathered', 'Weathered', 'You resist bludgeoning damage.')]),
    '7': G(spells=sp('stoneskin', 'stone-shape')),
    '9': G(spells=sp('wall-of-stone', 'passwall')),
    '10': G(features=[feat('mountains-patience', "Mountain's Patience", 'Add your Wisdom modifier to initiative; you are never caught off balance.', data={'initiative': 'wis'})]),
})
sub('druid', 'hive', 'Circle of the Hive', 'Druids who keep the great meadow-hives and speak the dance-language of bees.', {
    '2': G(spells=sp('healing-word', 'swarm-sting'), features=[
        feat('honeyed-words', 'Honeyed Words', 'You always have Healing Word and Swarm Sting prepared; your healing tastes faintly of clover.'),
        feat('hive-mind', 'Hive Mind', 'Add your Wisdom modifier to initiative: the swarm warns you.', data={'initiative': 'wis'})]),
    '3': G(spells=sp('aid', 'enhance-ability')),
    '5': G(spells=sp('mass-healing-word', 'stinking-cloud')),
    '6': G(resist=['poison'], features=[feat('royal-jelly', 'Royal Jelly', 'You resist poison damage.')]),
    '7': G(spells=sp('giant-insect', 'freedom-of-movement')),
    '9': G(spells=sp('insect-plague', 'mass-cure-wounds')),
    '10': G(features=[feat('stinging-guard', 'Stinging Guard', 'A guard of bees circles you: +2 AC.', data={'acBonus': {'value': 2}})]),
})

# ---------------------------------------------------------------- fighter (3, 7, 10)

sub('fighter', 'gladiator', 'Gladiator', 'Champions of the great arenas, who fight for the crowd and never stop moving.', {
    '3': G(skills=['performance'], features=[
        feat('arena-footwork', 'Arena Footwork', 'In light or medium armor you are hard to pin down: +1 AC in armor. You gain proficiency in Performance.', data={'acBonus': {'value': 1, 'when': 'armored'}}),
        feat('crowd-pleaser', 'Crowd-Pleaser', 'Your critical hits come on a 19 or 20 with finesse or thrown weapons.', data=rider(needs=['finesse', 'thrown'], critOn=19))]),
    '7': G(features=[feat('showstopper', 'Showstopper', 'Add your Charisma modifier to initiative.', data={'initiative': 'cha'})]),
    '10': G(features=[feat('thumbs-down', 'Thumbs Down', 'Finesse and thrown weapon attacks deal +2 damage.', data=rider(needs=['finesse', 'thrown'], damage=2))]),
})
sub('fighter', 'bulwark', 'Bulwark', 'Shield-bearers of the old shield-walls, who hold the line so others can live.', {
    '3': G(features=[
        feat('shield-wall', 'Shield Wall', 'Trained behind a shield: +1 AC in armor.', data={'acBonus': {'value': 1, 'when': 'armored'}}),
        feat('hold-the-line', 'Hold the Line', 'As a reaction when a creature within 5 ft attacks an ally, impose disadvantage on the attack.', auto=False)]),
    '7': G(hpPerLevel=1, features=[feat('stalwart', 'Stalwart', 'Your hit point maximum rises by 1 per level.')]),
    '10': G(resist=['bludgeoning', 'piercing', 'slashing'], features=[
        feat('unbroken', 'Unbroken', 'You resist bludgeoning, piercing and slashing damage.')]),
})
sub('fighter', 'skirmisher', 'Skirmisher', 'Outriders and border scouts who strike from range and are gone before the answer comes.', {
    '3': G(skills=['stealth'], features=[
        feat('light-foot', 'Light Foot', '+10 ft speed while not in heavy armor. You gain proficiency in Stealth.', data={'speedBonus': 10, 'speedWhen': 'not-heavy'}),
        feat('hawk-eye', 'Hawk Eye', 'Ranged weapon attacks deal +2 damage.', data=rider(kind='ranged', damage=2))]),
    '7': G(features=[feat('first-arrow', 'First Arrow', 'Add your Wisdom modifier to initiative.', data={'initiative': 'wis'})]),
    '10': G(features=[feat('deadeye', 'Deadeye', 'Your ranged weapon attacks score a critical hit on a 19 or 20.', data=rider(kind='ranged', critOn=19))]),
})

# ---------------------------------------------------------------- monk (3, 6, 11)

sub('monk', 'iron-bell', 'Way of the Iron Bell', 'Monks of the bell-tower monastery, whose every strike rings like a temple bell.', {
    '3': G(features=[feat('bell-strike', 'Bell Strike', 'Your unarmed strikes ring out: 1d4 extra thunder damage.', data=rider(needs=['unarmed'], extra={'dice': '1d4', 'type': 'thunder'}))]),
    '6': G(resist=['thunder'], features=[
        feat('resonant-body', 'Resonant Body', 'Your body hums like bronze: +1 AC without armor, and you resist thunder damage.', data={'acBonus': {'value': 1, 'when': 'unarmored'}})]),
    '11': G(features=[feat('bell-strike', 'Bell Strike', 'Your unarmed strikes ring out: 1d8 extra thunder damage.', data=rider(needs=['unarmed'], extra={'dice': '1d8', 'type': 'thunder'}))]),
})
sub('monk', 'lantern-moth', 'Way of the Lantern Moth', 'Night-walking monks who carry an inner lantern and move like moths around its flame.', {
    '3': G(darkvisionFt=60, features=[
        feat('inner-lantern', 'Inner Lantern', 'Your unarmed strikes glow: 1d4 extra radiant damage. You see in darkness within 60 ft.', data=rider(needs=['unarmed'], extra={'dice': '1d4', 'type': 'radiant'}))]),
    '6': G(features=[feat('moth-wing', 'Moth Wing', 'You flutter rather than step: +5 ft speed without armor and +1 AC without armor.', data={'speedBonus': 5, 'speedWhen': 'unarmored', 'acBonus': {'value': 1, 'when': 'unarmored'}})]),
    '11': G(resist=['radiant', 'necrotic'], features=[
        feat('lantern-unshuttered', 'Lantern Unshuttered', 'Your strikes burn bright: 1d8 extra radiant damage. You resist radiant and necrotic damage.', data=rider(needs=['unarmed'], extra={'dice': '1d8', 'type': 'radiant'}))]),
})
sub('monk', 'serpent', 'Way of the Serpent', 'Monks of the jade temple whose long, coiling strikes land from beyond a sword\'s reach.', {
    '3': G(features=[feat('coiling-reach', 'Coiling Reach', 'Your unarmed strikes reach 5 ft further.', data=rider(needs=['unarmed'], reachFt=5))]),
    '6': G(resist=['poison'], features=[feat('serpent-fang', 'Serpent Fang', 'Your unarmed strikes carry venom: 1d4 extra poison damage. You resist poison.', data=rider(needs=['unarmed'], extra={'dice': '1d4', 'type': 'poison'}))]),
    '11': G(features=[feat('strike-first', 'Strike First', 'Add your Wisdom modifier to initiative, and your unarmed strikes crit on a 19 or 20.', data={'initiative': 'wis', 'weapon': {'needs': ['unarmed'], 'critOn': 19}})]),
})

# ---------------------------------------------------------------- paladin (3, 7; oath spells 3, 5, 9)

sub('paladin', 'lighthouse', 'Oath of the Lighthouse', 'You swear to be the light that brings the lost home, on sea or in darkness.', {
    '3': G(spells=sp('guiding-bolt', 'falling-star'), features=[
        feat('keepers-watch', "Keeper's Watch", 'Add your Wisdom modifier to initiative. You always have Guiding Bolt and Falling Star prepared.', data={'initiative': 'wis'}),
        feat('cd-beacon', 'Channel Divinity: Beacon', 'As an action, shed bright light 30 ft for a minute; hostile creatures in it can\'t become hidden.', auto=False)]),
    '5': G(spells=sp('beacon-flare', 'see-invisibility')),
    '7': G(resist=['radiant', 'necrotic'], features=[feat('unwavering-light', 'Unwavering Light', 'You resist radiant and necrotic damage.')]),
    '9': G(spells=sp('daylight', 'pearl-tide')),
})
sub('paladin', 'thorns', 'Oath of Thorns', 'Wardens of the wild places who swear to defend the green as the briar defends the rose.', {
    '3': G(spells=sp('briar-grasp', 'entangle'), features=[
        feat('thorned-steel', 'Thorned Steel', 'Your melee weapon attacks tear like briars: 1d4 extra piercing damage. You always have Briar Grasp and Entangle prepared.',
             data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d4', 'type': 'piercing'}))]),
    '5': G(spells=sp('barkskin', 'spike-growth')),
    '7': G(features=[feat('bramble-guard', 'Bramble Guard', 'Living thorns knit over your armor: +1 AC.', data={'acBonus': {'value': 1}})]),
    '9': G(spells=sp('plant-growth', 'swarm-sting')),
})
sub('paladin', 'broken-chain', 'Oath of the Broken Chain', 'Liberators sworn to break every chain and stand between the weak and those who would bind them.', {
    '3': G(spells=sp('undertow', 'sanctuary'), resist=['psychic'], features=[
        feat('unbound', 'Unbound', 'No will but your own: you resist psychic damage, and always have Undertow and Sanctuary prepared.'),
        feat('cd-shatter-bonds', 'Channel Divinity: Shatter Bonds', 'As an action, end being grappled, restrained or charmed for you and allies within 10 ft.', auto=False)]),
    '5': G(spells=sp('shatter', 'misty-step')),
    '7': G(features=[feat('freedoms-stride', "Freedom's Stride", '+10 ft speed.', data={'speedBonus': 10})]),
    '9': G(spells=sp('haste', 'remove-curse')),
})

# ---------------------------------------------------------------- ranger (3, 7, 11; known: granted spells are always known)

sub('ranger', 'wyrmstalker', 'Wyrmstalker', 'Hunters of dragons and their kin, armored in scale-lore and patient as a siege.', {
    '3': G(resist=['fire'], skills=['history'], spells=sp('wyrmfire'), features=[
        feat('scale-splitter', 'Scale-Splitter', 'Your weapon attacks find the gap between scales: 1d4 extra piercing damage. You resist fire, know History, and always know Wyrmfire.',
             data=rider(needs=WEAPONS, extra={'dice': '1d4', 'type': 'piercing'}))]),
    '7': G(features=[feat('wyrm-sense', 'Wyrm Sense', 'Add your Wisdom modifier to initiative.', data={'initiative': 'wis'})]),
    '11': G(features=[feat('scale-splitter', 'Scale-Splitter', 'Your weapon attacks find the gap between scales: 1d8 extra piercing damage.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'piercing'}))]),
})
sub('ranger', 'fogwalker', 'Fogwalker', 'Moor-wardens who walk in the mist and strike from where no one is looking.', {
    '3': G(skills=['stealth'], spells=sp('veil-of-mist', 'fog-cloud'), features=[
        feat('mist-born', 'Mist-Born', 'You gain proficiency in Stealth and always know Veil of Mist and Fog Cloud.'),
        feat('from-the-grey', 'From the Grey', 'Your ranged weapon attacks deal +2 damage.', data=rider(kind='ranged', damage=2))]),
    '7': G(features=[feat('moor-stride', 'Moor Stride', '+10 ft speed while not in heavy armor.', data={'speedBonus': 10, 'speedWhen': 'not-heavy'})]),
    '11': G(features=[feat('ghost-shot', 'Ghost Shot', 'Your ranged weapon attacks crit on a 19 or 20.', data=rider(kind='ranged', critOn=19))]),
})

# ---------------------------------------------------------------- rogue (3, 9)

sub('rogue', 'cardsharp', 'Cardsharp', 'Gamblers and swindlers whose thrown blades fly like dealt cards.', {
    '3': G(tools=['playing-card-set'], skills=['sleight-of-hand'], features=[
        feat('dealt-blade', 'Dealt Blade', 'Thrown weapons fly true: +1 to hit and +2 damage. You gain proficiency with playing cards and Sleight of Hand.',
             data=rider(needs=['thrown'], toHit=1, damage=2))]),
    '9': G(features=[feat('house-always-wins', 'The House Always Wins', 'Add your Charisma modifier to initiative, and thrown weapons crit on a 19 or 20.', data={'initiative': 'cha', 'weapon': {'needs': ['thrown'], 'critOn': 19}})]),
})
sub('rogue', 'skyrunner', 'Skyrunner', 'Rooftop thieves of the spired cities, who run along ridgelines and drop from above.', {
    '3': G(skills=['acrobatics', 'athletics'], features=[
        feat('rooftop-runner', 'Rooftop Runner', '+10 ft speed while not in heavy armor. You gain proficiency in Acrobatics and Athletics.', data={'speedBonus': 10, 'speedWhen': 'not-heavy'})]),
    '9': G(features=[feat('hard-to-catch', 'Hard to Catch', '+1 AC in light armor or none.', data={'acBonus': {'value': 1}})]),
})

# ---------------------------------------------------------------- sorcerer (1, 6; known)

sub('sorcerer', 'starborn', 'Starborn Bloodline', 'A fallen star lit your ancestor\'s hearth; its light still burns in your blood.', {
    '1': G(resist=['radiant'], spells=sp('falling-star', 'guiding-bolt'), features=[
        feat('starlit-skin', 'Starlit Skin', 'Faint constellations glimmer on your skin: without armor, AC 13 + Dexterity. You resist radiant damage and always know Falling Star and Guiding Bolt.',
             data={'acFormula': {'base': 13, 'add': ['dex']}})]),
    '6': G(darkvisionFt=60, spells=sp('beacon-flare', 'starward-blessing'), features=[
        feat('star-sight', 'Star Sight', 'You see in darkness within 60 ft, add your Charisma modifier to initiative, and always know Beacon Flare and Starward Blessing.', data={'initiative': 'cha'})]),
})
sub('sorcerer', 'brambleborn', 'Brambleborn Bloodline', 'Fey of the briar courts are in your family tree; roses grow where you sleep.', {
    '1': G(hpPerLevel=1, spells=sp('briar-grasp', 'entangle'), features=[
        feat('rosewood-heart', 'Rosewood Heart', 'Your hit point maximum rises by 1 per level, and you always know Briar Grasp and Entangle.')]),
    '6': G(resist=['poison'], spells=sp('swarm-sting', 'misty-step'), features=[
        feat('thornmantle', 'Thornmantle', 'A cloak of thorns guards you: +1 AC. You resist poison and always know Swarm Sting and Misty Step.', data={'acBonus': {'value': 1}})]),
})

# ---------------------------------------------------------------- warlock (1, 6, 10; patron spells widen the list)

sub('warlock', 'pearl-queen', 'The Pearl Queen', 'Your patron rules a palace of pearl beneath the waves and asks for songs and sunken treasure.', {
    '1': G(resist=['cold'], spellList=sp('undertow', 'cure-wounds', 'hold-person', 'shatter', 'maelstrom', 'pearl-tide', 'control-water', 'ice-storm', 'cone-of-cold'), features=[
        feat('tide-blessed', 'Tide-Blessed', 'You resist cold. Undertow, Cure Wounds, Hold Person, Shatter, Maelstrom, Pearl Tide, Control Water, Ice Storm and Cone of Cold are warlock spells for you.')]),
    '6': G(features=[feat('nacre-skin', 'Nacre Skin', 'Your skin takes a pearly sheen: +1 AC.', data={'acBonus': {'value': 1}})]),
    '10': G(resist=['bludgeoning'], features=[feat('deep-pressure', 'Deep Pressure', 'You resist bludgeoning damage.')]),
})
sub('warlock', 'hourglass-sage', 'The Hourglass Sage', 'Your patron is an ancient sphinx who keeps the sands of time and trades riddles for moments.', {
    '1': G(spellList=sp('wayfarers-boon', 'hourglass-curse', 'haste', 'slow', 'dimension-door', 'freedom-of-movement', 'legend-lore'), features=[
        feat('borrowed-moment', 'Borrowed Moment', 'Add your Charisma modifier to initiative. Wayfarer\'s Boon, Hourglass Curse, Haste, Slow, Dimension Door, Freedom of Movement and Legend Lore are warlock spells for you.',
             data={'initiative': 'cha'})]),
    '6': G(skills=['history'], features=[feat('riddle-keeper', 'Riddle-Keeper', 'You gain proficiency in History (or another lore skill) and add your Intelligence modifier to initiative as well.', data={'initiative': 'int'})]),
    '10': G(features=[feat('sands-ward', 'Sands Ward', 'Time bends around blows meant for you: +2 AC.', data={'acBonus': {'value': 2}})]),
})
sub('warlock', 'emberwyrm', 'The Emberwyrm', 'Your patron is an old red-gold dragon who sleeps on a mountain of coin and dreams of you.', {
    '1': G(resist=['fire'], spellList=sp('burning-hands', 'wyrmfire', 'cinder-bloom', 'fireball', 'fire-shield', 'wall-of-fire', 'flame-strike'), features=[
        feat('dragon-scale', 'Dragon Scale', 'You resist fire. Burning Hands, Wyrmfire, Cinder Bloom, Fireball, Fire Shield, Wall of Fire and Flame Strike are warlock spells for you.')]),
    '6': G(features=[feat('wyrm-hide', 'Wyrm Hide', 'Gold-red scales armor you: without armor, AC 13 + Dexterity.', data={'acFormula': {'base': 13, 'add': ['dex']}})]),
    '10': G(features=[feat('hoard-sense', 'Hoard Sense', 'Add your Charisma modifier to initiative.', data={'initiative': 'cha'})]),
})

# ---------------------------------------------------------------- wizard (2, 6, 10; spellbook: granted spells are always prepared)

sub('wizard', 'glass', 'School of Glass', 'Wizards of the crystal towers who bend light through lenses and ward themselves in prisms.', {
    '2': G(tools=['glassblowers-tools'], spells=sp('shardstorm', 'prism-ray'), features=[
        feat('prismatic-ward', 'Prismatic Ward', 'A shell of shifting light surrounds you: without armor, AC 13 + Dexterity. You know glassblowing and always have Shardstorm and Prism Ray prepared.',
             data={'acFormula': {'base': 13, 'add': ['dex']}})]),
    '6': G(resist=['radiant'], features=[feat('refraction', 'Refraction', 'You resist radiant damage.')]),
    '10': G(features=[feat('prismatic-ward', 'Prismatic Ward', 'Your ward deepens: without armor, AC 13 + Dexterity + Intelligence (no shield).',
                           data={'acFormula': {'base': 13, 'add': ['dex', 'int'], 'noShield': True}})]),
})
sub('wizard', 'lexicomancy', 'School of Lexicomancy', 'Scholars of the first language, whose words have weight and whose names have power.', {
    '2': G(skills=['history'], spells=sp('searing-syllable', 'comprehend-languages'), features=[
        feat('true-words', 'True Words', 'You gain proficiency in History and always have Searing Syllable and Comprehend Languages prepared.')],
        ),
    '6': G(resist=['psychic'], features=[feat('quick-tongue', 'Quick Tongue', 'Add your Intelligence modifier to initiative, and you resist psychic damage.', data={'initiative': 'int'})]),
    '10': G(features=[feat('word-ward', 'Word of Warding', 'A single word written on the air shields you: +2 AC.', data={'acBonus': {'value': 2}})]),
})

fmt.write(f'{ROOT}/original/spells.json', SPELLS)
fmt.write(f'{ROOT}/original/subclasses.json', SUBCLASSES)
print(len(SPELLS), 'spells;', sum(len(v) for v in SUBCLASSES.values()), 'subclasses')

# ------------------------------------------------------------------ the catalogue, for people
NAMES = {s['id']: s['name'] for s in json.load(open(f'{ROOT}/srd51/spells.json'))} | {s['id']: s['name'] for s in SPELLS}
CLASS_NAMES = {c['id']: c['name'] for c in json.load(open(f'{ROOT}/srd51/classes.json'))}
lines = ['# Graywatch original content', '',
         'Subclasses and spells written for Graywatch (source `original`), not taken from any published book. High fantasy;',
         'each feature is marked **auto** when the engine applies it (sheet numbers, damage, reach, critical range, spells on the map)',
         'or *with the GM* when the table settles it. Generated by `packages/engine/scripts/gen-original.py` — edit that, not this file.', '']
for cid, subs in SUBCLASSES.items():
    lines += [f'## {CLASS_NAMES[cid]}', '']
    for sc in subs:
        lines += [f"### {sc['label']}", '', f"_{sc['summary']}_", '']
        for n in sorted(sc['levels'], key=int):
            l = sc['levels'][n]; g = l.get('grants', {})
            bits = []
            for f in g.get('features', []):
                bits.append(f"**{f['name']}** ({'auto' if f['automated'] else '*with the GM*'}): {f['summary']}")
            if g.get('spells'): bits.append('Spells always ready: ' + ', '.join(NAMES[s] for s in g['spells']) + '.')
            if g.get('spellList'): bits.append('Added to the spell list: ' + ', '.join(NAMES[s] for s in g['spellList']) + '.')
            for c in l.get('choices', []): bits.append(f"{c['label']}.")
            extra = []
            if g.get('resist'): extra.append('resist ' + ', '.join(g['resist']))
            if g.get('armorProf'): extra.append('armor: ' + ', '.join(g['armorProf']))
            if g.get('weaponProf'): extra.append('weapons: ' + ', '.join(g['weaponProf']))
            if g.get('tools'): extra.append('tools: ' + ', '.join(t.replace('-', ' ') for t in g['tools']))
            if g.get('darkvisionFt'): extra.append(f"darkvision {g['darkvisionFt']} ft")
            if g.get('hpPerLevel'): extra.append(f"+{g['hpPerLevel']} hp per level")
            if extra: bits.append('Also: ' + '; '.join(extra) + '.')
            if bits:
                lines.append(f'- **Level {n}.** ' + ' '.join(bits))
        lines.append('')
lines += ['## Spells', '', 'On no class list: the subclasses above grant them. Every one is played on the map.', '']
for s in sorted(SPELLS, key=lambda s: (s['level'], s['name'])):
    extra = ' (bonus action)' if s['castingTime'] == 'bonus' else ''
    conc = ', concentration' if s['concentration'] else ''
    lines.append(f"- **{s['name']}** — level {s['level']} {s['school']}{extra}{conc}. {s['summary']}")
open(os.path.join(DOCS, 'original-content.md'), 'w').write('\n'.join(lines) + '\n')
