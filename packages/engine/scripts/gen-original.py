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
spell('eldritch-curse', 'Eldritch Curse', 1, 'enchantment',
      'As a bonus action you wreathe your magic in an eldritch curse: while you concentrate, your spells deal 2 more force damage to each creature they damage, on every hit or beam that lands and on every save made or failed.',
      {'kind': 'self'}, [{'op': 'apply', 'mods': {'curse': 2}}], time='bonus', range='self', conc=True, rounds=600)
SPELLS[-1]['classes'] = ['warlock']
spell('wyrms-breath', "Wyrm's Breath", 0, 'evocation',
      "The Emberwyrm's fire in your lungs: a 15-ft cone, Dexterity save, 2d6 fire, half on a success; 4d6 at 5th level, 6d6 at 11th and 8d6 at 17th.",
      cone(15), [{'op': 'save', 'ability': 'dex', 'half': True, 'damage': [{'dice': '2d6', 'type': 'fire'}]}], range='self')
SPELLS[-1]['cantripScaling'] = True
spell('stopped-clock', 'Stopped Clock', 5, 'transmutation',
      'The Hourglass Fiend stills the sand: every enemy within 30 ft makes a Wisdom save or is slowed for a minute (house rule: -2 AC, -2 on Dexterity saves, -2 to hit, no reactions), repeating the save at the end of each of its turns.',
      {'kind': 'foes'}, [{'op': 'save', 'ability': 'wis', 'half': False, 'effect': {'mods': {'slowed': True, 'acBonus': -2}, 'repeatSave': True}}], range=30, rounds=10)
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
      'A signal blaze bursts in a 10-ft-radius sphere: Constitution save, 3d8 radiant and blinded until the end of your next turn, half damage and not blinded on a success. 1d8 more per slot level.',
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
    '3': G(features=[
        feat('living-conductor', 'Living Conductor', 'While raging, the storm runs through you: you have resistance to lightning and thunder damage, and a creature within 5 ft of you that hits you with a melee attack takes lightning damage equal to your Rage damage bonus.', data={'livingConductor': True}),
        feat('arc-strike', 'Arc Strike', 'Once on each turn while raging, when you hit with a melee weapon attack, lightning leaps from the target to the nearest other foe within 10 ft of it, dealing 1d6 lightning damage.', data={'arcStrike': '1d6'})]),
    '6': G(features=[
        feat('ride-the-lightning', 'Ride the Lightning', 'As a bonus action while raging, you flash up to 15 ft to an unoccupied space you can see, without provoking opportunity attacks. Each foe within 5 ft of where you land makes a Dexterity save (DC 8 + your proficiency bonus + your Constitution modifier) or takes 1d6 lightning damage, half on a success. 3 uses per long rest.', data={'rideLightning': True}, uses={'max': 3, 'per': 'long'})]),
    '10': G(features=[
        feat('arc-strike', 'Arc Strike', 'Once on each turn while raging, when you hit with a melee weapon attack, lightning leaps from the target to the nearest other foe within 10 ft of it, dealing 1d8 lightning damage.', data={'arcStrike': '1d8'}),
        feat('ride-the-lightning', 'Ride the Lightning', 'As a bonus action while raging, you flash up to 15 ft to an unoccupied space you can see, without provoking opportunity attacks. Each foe within 5 ft of where you land makes a Dexterity save (DC 8 + your proficiency bonus + your Constitution modifier) or takes 1d6 lightning damage, half on a success. 4 uses per long rest.', data={'rideLightning': True}, uses={'max': 4, 'per': 'long'}),
        feat('eye-of-the-storm', 'Eye of the Storm', 'Once on each of your turns while raging, you can call a bolt down on a creature you can see within 30 ft (no action needed). It makes a Dexterity save (DC 8 + your proficiency bonus + your Constitution modifier): 2d8 lightning damage on a failure, half on a success.', data={'eyeOfStorm': True})]),
})
sub('barbarian', 'siegebreaker', 'Path of the Siegebreaker', 'You fight with the long, heavy weapons that broke castle gates: you drive foes back like a ram and hold your ground like a wall.', {
    '3': G(features=[
        feat('long-haft', 'Long Haft', 'With a two-handed melee weapon you reach 5 ft further.', data=rider(kind='melee', needs=['two-handed'], reachFt=5)),
        feat('battering-ram', 'Battering Ram', 'Once on each of your turns while raging, when you hit a creature no bigger than Large with a heavy melee weapon, it makes a Strength save (DC 8 + your proficiency bonus + your Strength modifier) or is driven 10 ft straight away from you. If a wall or another creature stops it short, it and whatever creature it struck each take 1d6 bludgeoning damage and fall prone. You can switch it off among your automatic reactions.', data={'batteringRam': True})]),
    '6': G(hpPerLevel=1, features=[
        feat('iron-frame', 'Iron Frame', 'Your hit point maximum rises by 1 for each of your levels.'),
        feat('hold-the-breach', 'Hold the Breach', 'While you rage, nothing can push, pull or knock you prone, and enemies within 10 ft of you move at half speed.', data={'holdBreach': True})]),
    '10': G(features=[feat('earthshaker', 'Earthshaker', 'As an action while raging, you slam your weapon into the ground. Each other creature within 10 ft of you makes a Strength save (DC 8 + your proficiency bonus + your Strength modifier): 2d8 thunder damage and knocked prone on a failure, half the damage on a success. The broken ground is difficult terrain until the start of your next turn. Uses: your Constitution modifier (at least 1) per long rest.', data={'earthshaker': True}, uses={'max': 0, 'per': 'long', 'plusMod': 'con'})]),
})
sub('barbarian', 'sunforged', 'Path of the Sunforged', 'Sworn at a dawn shrine, you rage like the noon sun: blazing with light, burning those who crowd you, and lifting your allies as the dawn does.', {
    '3': G(features=[
        feat('noon-heat', 'Noon Heat', 'While you rage you have resistance to fire damage and shed bright light for 20 ft and dim light for 20 ft more, and an enemy that starts its turn within 5 ft of you takes fire damage equal to your Rage damage bonus.', data={'noonHeat': True}),
        feat('sunstrike', 'Sunstrike', 'Once on each of your turns while raging, when you hit a creature with a melee weapon attack, it glows with sunlight until the start of your next turn: being invisible does not hide it, and the next attack roll against it has advantage (which ends the glow).', data={'sunstrike': True})]),
    '6': G(features=[feat('dawnbreak', 'Dawnbreak', 'When you start raging, you and each ally within 10 ft of you gain temporary hit points equal to your barbarian level.', data={'dawnbreak': True})]),
    '10': G(features=[feat('solar-flare', 'Solar Flare', 'Once per rage, as a bonus action, you flare like the sun. Each enemy within 15 ft of you makes a Constitution save (DC 8 + your proficiency bonus + your Constitution modifier): on a failure it takes 2d8 radiant damage and is blinded until the end of its next turn; on a success it takes half and is not blinded.', data={'solarFlare': True})]),
})

# ---------------------------------------------------------------- bard (3, 6) known: granted spells are always known

sub('bard', 'masks', 'College of Masks', 'Players of the masked theatre, who wear a dozen faces and frighten kings with a line.', {
    '3': G(skills=['deception'], tools=['disguise-kit'], spells=sp('disguise-self'), features=[
        feat('many-faces', 'Many Faces', 'You gain proficiency in Deception (or Persuasion, Performance or Insight if you have it) and the disguise kit, and always know Disguise Self.'),
        feat('masks', 'The Masks', 'As an action, spend a use of Bardic Inspiration to put on a mask for up to a minute (concentration): a 30-ft aura around you. Mask of the Devil: each foe that starts its turn in the aura, or first enters it on a turn, makes a Wisdom save or is frightened until its next turn. Mask of the Jester: the same, but a failure leaves it prone and helpless with laughter (incapacitated). Mask of the Myrmidon: you and your allies in the aura add 1d4 to attack rolls and saves, and deal 1 more damage with each attack hit.')]),
    '6': G(spells=sp('hideous-laughter', 'blindness-deafness'), features=[
        feat('spotlight', 'Spotlight', 'All eyes turn to you: add your Charisma modifier to initiative. You always know Hideous Laughter and Blindness/Deafness.', data={'initiative': 'cha'}),
        feat('masterful-masks', 'Masterful Masks', "Your masks grow stronger: foes save against the Devil and the Jester at -2, and the Myrmidon's allies deal 3 more damage with each attack hit instead of 1.")]),
})
sub('bard', 'iron-chorus', 'College of Song', 'Battle-singers who carry the party on a song: a verse to stand firm, a verse to run, a verse to strike.', {
    '3': G(features=[
        feat('verses', 'Verses', 'As a bonus action, spend a use of Bardic Inspiration to sing a verse for 3 rounds. It needs no concentration: you can hold a spell and sing at once. You and your allies within 30 ft of you share it, wherever you go; it ends early if you are incapacitated or drop to 0 HP. One verse at a time: a new one takes the old one\'s place. Verse of Valor: weapon hits deal 1d4 more thunder damage. Verse of Swiftness: +10 ft of speed. Verse of Resolve: temporary hit points equal to your Charisma modifier at the start of each turn, and advantage on saves against being frightened or charmed.')]),
    '6': G(features=[
        feat('encore', 'Encore', 'You can sing two different verses at once (each its own use of Bardic Inspiration), and your verses reach 60 ft.')]),
})
sub('bard', 'starlight', 'College of Dance', 'Blade-dancers for whom a duel is a performance, and every step is a strike.', {
    '3': G(weaponProf=['martial'], features=[feat('dances', 'Dances', "You train with martial weapons and a fighting style. As a bonus action on your turn, spend a use of Bardic Inspiration to dance; none can be danced in medium or heavy armor. Ballet of the Warrior: until your turn ends your moves provoke no opportunity attacks, and you strike each enemy within your reach as you begin, or that you come within reach of as you move, once each (no attack of yours spent). Waltz of the Mirror: until your next turn attacks against you have disadvantage, and the first melee attack that misses you is answered with a riposte, for your reaction. Tarantella: until your turn ends +15 ft of speed, you move through enemies' spaces, and each one you pass through makes a Dexterity save against your spell DC or falls prone. Pas de Deux: swap places with an ally of your size within 30 ft; its next attack adds your inspiration die to the roll, and to the damage if it hits.")]),
    '6': G(features=[feat('extra-attack', 'Extra Attack', 'You attack twice when you take the Attack action.', data={'attacksPerAction': 2})]),
})
# The fighting-style choice at 3rd (Dueling or Two-Weapon Fighting) was added by hand to subclasses.json.

# ---------------------------------------------------------------- cleric (1, 2, 6, 8; domain spells at 1, 3, 5, 7, 9)

sub('cleric', 'tide', 'Tide Domain', 'Priests of the sea, who keep the harbour lights and call the waves to heel.', {
    '1': G(spells=sp('undertow', 'cure-wounds'), resist=['cold'], weaponProf=['martial'], features=[
        feat('sea-blessed', 'Sea-Blessed', 'You resist cold, can use martial weapons (the trident is sacred to you), and always have Undertow and Cure Wounds prepared.'),
        feat('tidal-flats', 'Tidal Flats', 'Once per short rest, you can cast Create or Destroy Water without a spell slot.',
             data={'castSpell': {'spell': 'srd51:spell:create-or-destroy-water', 'free': True, 'per': 'short'}})]),
    '2': G(features=[feat('cd-riptide', 'Channel Divinity: Riptide', 'As an action, creatures of your choice within 30 ft make a Strength save against your spell save DC. On a failure, one takes 2d8 cold damage (3d8 from 8th level) and, if Large or smaller, is pulled 15 ft toward you or pushed 15 ft away (your choice, the same for all); on a success, half the damage and it stays put.', data={'tide': 'riptide'})]),
    '3': G(spells=sp('hold-person', 'shatter')),
    '5': G(spells=sp('maelstrom', 'sleet-storm')),
    '6': G(features=[feat('storm-surge', 'Storm Surge', 'As an action, once per short rest, the sea bursts out around you: every other creature within 10 ft, friend or foe, makes a Strength save against your spell save DC. On a failure, it takes 3d6 bludgeoning damage and, if Large or smaller, is thrown 10 ft back; on a success, half the damage and it stays put.', uses={'max': 1, 'per': 'short'}, data={'tide': 'surge'})]),
    '7': G(spells=sp('ice-storm', 'control-water')),
    '8': G(features=[feat('crashing-wave', 'Crashing Wave', 'Once on each of your turns, a weapon hit carries the weight of the sea: 1d8 extra cold damage, and a Large or smaller target is driven 5 ft away. If a wall or a creature stops it, it falls prone, and a creature it is driven into takes 1d8 bludgeoning damage.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'cold', 'oncePerTurn': True}))]),
    '9': G(spells=sp('cone-of-cold', 'pearl-tide')),
})
sub('cleric', 'hearth', 'Hearth Domain', 'Keepers of the hearth-flame, the guest-right and the home that holds against the night.', {
    '1': G(armorProf=['heavy'], spells=sp('kindled-welcome', 'sanctuary'), features=[
        feat('hearthkeeper', 'Hearthkeeper', 'You train with heavy armor and always have Kindled Welcome and Sanctuary prepared.'),
        feat('hearths-welcome', "Hearth's Welcome", 'When a spell of yours restores hit points to a creature, it also gains temporary hit points equal to your Wisdom modifier (at least 1).', data={'hearth': 'welcome'})]),
    '2': G(features=[feat('cd-hearthfire', 'Channel Divinity: Hearthfire', 'As an action, flame bursts out around you: every enemy within 15 ft makes a Dexterity save against your spell save DC, taking 2d10 fire damage (3d10 from 8th level) on a failure, or half on a success.', data={'hearth': 'fire'})]),
    '3': G(spells=sp('aid', 'warding-bond')),
    '5': G(spells=sp('cinder-bloom', 'tiny-hut')),
    '6': G(resist=['fire'], features=[feat('banked-coals', 'Banked Coals', 'While you are conscious, you and your allies within 10 ft of you resist fire damage and have +2 AC.', data={'hearth': 'guard'})]),
    '7': G(spells=sp('guardian-of-faith', 'fire-shield')),
    '8': G(features=[feat('shared-flame', 'Shared Flame', 'Once on each of your turns, a weapon hit carries hearth-fire: 1d8 extra fire damage, and you gain 1d8 temporary hit points.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'fire', 'oncePerTurn': True}))]),
    '9': G(spells=sp('mass-cure-wounds', 'hallow')),
})
sub('cleric', 'crossroads', 'Crossroads Domain', 'Servants of the god at the fork in the road: travellers, luck, and the right choice made quickly.', {
    '1': G(armorProf=['heavy'], spells=sp('wayfarers-boon', 'longstrider'), features=[
        feat('first-step', 'First Step', "You train with heavy armor and add your Wisdom modifier to initiative. You always have Wayfarer's Boon and Longstrider prepared.", data={'initiative': 'wis'})]),
    '2': G(features=[feat('cd-wrong-turn', 'Channel Divinity: Wrong Turn', 'As an action, every enemy within 30 ft makes a Wisdom save against your spell save DC. On a failure, it takes 2d8 psychic damage (3d8 from 8th level) and its speed is halved until the end of its next turn; on a success, half the damage and no slowing.', data={'crossroads': 'turn'})]),
    '3': G(spells=sp('misty-step', 'augury')),
    '5': G(spells=sp('haste', 'sending')),
    '6': G(features=[feat('road-legs', 'Road Legs', 'Your speed increases by 10 ft.', data={'speedBonus': 10}),
        feat('crossing', 'Crossing', 'Once per short rest, as a bonus action, you swap places with a willing creature you can see within 30 ft.', uses={'max': 1, 'per': 'short'}, data={'crossroads': 'crossing'})]),
    '7': G(spells=sp('dimension-door', 'freedom-of-movement')),
    '8': G(features=[feat('paralysis-of-choice', 'Paralysis of Choice', 'Once on each of your turns, a weapon hit deals 1d8 extra force damage, and the target is left standing at the crossroads: its speed is 0 on its next turn.', data=rider(needs=WEAPONS, extra={'dice': '1d8', 'type': 'force', 'oncePerTurn': True}))]),
    '9': G(spells=sp('teleportation-circle', 'commune')),
})

# ---------------------------------------------------------------- druid (2, 6, 10; circle spells at 3, 5, 7, 9)

sub('druid', 'ash', 'Circle of Ash', 'Druids of the burn and the green after it: fire that clears, ash that feeds the seed.', {
    '2': G(resist=['fire'], spells=sp('burning-hands'), features=[
        feat('ashbark', 'Ashbark', 'Your skin hardens like charred bark: without armor, AC 11 + Dexterity + Wisdom. You resist fire and always have Burning Hands prepared.',
             data={'acFormula': {'base': 11, 'add': ['dex', 'wis']}})]),
    '3': G(spells=sp('cinder-bloom', 'flaming-sphere')),
    '5': G(spells=sp('fireball', 'plant-growth')),
    '6': G(features=[feat('green-after-fire', 'Green After Fire', 'Once on each of your turns, when you deal fire damage, the most hurt of you and your allies within 30 ft regains hit points equal to your Wisdom modifier (at least 1).', data={'circle': 'green'})]),
    '7': G(spells=sp('wall-of-fire', 'fire-shield')),
    '9': G(spells=sp('flame-strike', 'mass-cure-wounds')),
    '10': G(features=[feat('phoenix-seed', 'Phoenix Seed', 'Once per long rest, when you drop to 0 hit points without being killed outright, you burst into flame and rise with half your hit points instead, and every enemy within 10 ft of you takes 2d8 fire damage.', uses={'max': 1, 'per': 'long'}, data={'circle': 'phoenix'})]),
})
sub('druid', 'stone', 'Circle of Stone', 'Druids of the mountain\'s heart, patient as granite and as hard to move.', {
    '2': G(hpPerLevel=1, armorProf=['heavy'], spells=sp('stone-fist'), features=[
        feat('granite-heart', 'Granite Heart', 'Your hit point maximum rises by 1 per level, you can wear heavy armor (of stone and bone, never metal), and you always have Stone Fist prepared.')]),
    '3': G(spells=sp('barkskin', 'spike-growth')),
    '5': G(spells=sp('tremor-ring', 'meld-into-stone')),
    '6': G(features=[feat('stonefall', 'Stonefall', 'As an action, spend a use of Wild Shape: the ground heaves around you, and every enemy within 10 ft makes a Strength save against your spell save DC, taking 2d8 bludgeoning damage and falling prone on a failure, or half the damage on a success.', data={'circle': 'stonefall'})]),
    '7': G(spells=sp('stoneskin', 'stone-shape')),
    '9': G(spells=sp('wall-of-stone', 'passwall')),
    '10': G(resist=['bludgeoning'], features=[feat('unmoved', 'Unmoved', 'You resist bludgeoning damage, and nothing but your own will can push you, pull you or knock you prone.', data={'circle': 'unmoved'})]),
})
sub('druid', 'hive', 'Circle of the Hive', 'Druids who keep the great meadow-hives and speak the dance-language of bees.', {
    '2': G(spells=sp('healing-word', 'swarm-sting'), features=[
        feat('call-the-swarm', 'Call the Swarm', 'As a bonus action, spend a use of Wild Shape to call a swarm of bees to a point within 30 ft for 1 minute. The swarm has AC 12 and hit points equal to five times your druid level; it shares spaces with other creatures, and its space is difficult terrain for your enemies. It takes no turn of its own: as a bonus action on your turn, you move it up to 30 ft and it stings a creature within 5 ft of it (a melee spell attack, 1d8 + your Wisdom modifier piercing damage; 2d8 from 10th level). You also always have Healing Word and Swarm Sting prepared.', data={'circle': 'swarm'})]),
    '3': G(spells=sp('aid', 'enhance-ability')),
    '5': G(spells=sp('mass-healing-word', 'stinking-cloud')),
    '6': G(resist=['poison'], features=[feat('royal-jelly', 'Royal Jelly', 'You resist poison damage. When you command your swarm, you can send it to an ally (or yourself) instead of an enemy: it feeds them, and they regain 1d8 + your Wisdom modifier hit points.', data={'circle': 'jelly'})]),
    '7': G(spells=sp('giant-insect', 'freedom-of-movement')),
    '9': G(spells=sp('insect-plague', 'mass-cure-wounds')),
    '10': G(features=[feat('the-hive-answers', 'The Hive Answers', 'Call the Swarm calls two swarms. One bonus action commands both, each moving and acting once.', data={'circle': 'hive'})]),
})
sub('druid', 'wild-heart', 'Circle of the Wild Heart', "Druids who keep the beast close under the skin, borrowing a hawk's grip, a bear's hide or a hare's speed without leaving their own shape.", {
    '2': G(features=[feat('aspect-of-the-wild', 'Aspect of the Wild', "As a bonus action, spend a use of Wild Shape to take on one aspect of a beast for 1 minute, staying yourself and able to cast spells: Hawk's Talons (a talon attack at your spell attack bonus, 1d8 + your Wisdom modifier slashing damage), Bear's Hide (+2 AC) or Hare's Legs (+15 ft walking speed). Taking a new aspect ends the old.", data={'circle': 'aspect'})]),
    '3': G(spells=sp('enhance-ability', 'animal-messenger')),
    '5': G(spells=sp('conjure-animals', 'haste')),
    '6': G(features=[feat('twin-aspects', 'Twin Aspects', 'Aspect of the Wild gives you two different aspects at once.', data={'circle': 'twin'})]),
    '7': G(spells=sp('polymorph', 'dominate-beast')),
    '9': G(spells=sp('awaken', 'commune-with-nature')),
    '10': G(features=[feat('primal-roar', 'Primal Roar', 'When you take on your aspects, every enemy within 15 ft makes a Wisdom save against your spell save DC or is frightened of you until the end of your next turn.', data={'circle': 'roar'})]),
})

# ---------------------------------------------------------------- fighter (3, 7, 10)

sub('fighter', 'executioner', 'Executioner', 'A finisher who keeps count: every blow marks a foe for the next, and nothing that falls low gets up again.', {
    '3': G(features=[
        feat('grim-tally', 'Grim Tally', 'Each of your melee weapon hits puts a tally mark on the creature. Your melee weapon hits on it deal 1d4 more for each mark already there, up to your proficiency bonus. The marks last until it dies or the fight ends.', data={'grimTally': True}),
        feat('heavy-hand', 'Heavy Hand', 'Once on each of your turns, a melee weapon hit deals extra damage equal to your proficiency bonus.')]),
    '7': G(features=[
        feat('cleave', 'Cleave', "Once on each of your turns, when your melee weapon hit is a critical hit or drops a creature to 0 hit points, you strike the nearest other foe within your reach with the same weapon, free. A slain creature's tally marks pass to it. Each foe you drop also gives you 10 ft more movement this turn, and your movement provokes no opportunity attacks for the rest of the turn (Momentum).", data={'cleave': True})]),
    '10': G(features=[
        feat('finishing-blow', 'Finishing Blow', 'Against a creature below half its hit point maximum, your melee weapon hits deal one more weapon die and score a critical hit on a roll 1 lower.', data={'finishingBlow': True}),
        feat('reap', 'Reap', 'Once on each of your turns, when your melee weapon hit leaves a foe with 20 hit points or fewer, it makes a Constitution save (DC 8 + your proficiency bonus + your Strength modifier) or drops to 0 hit points. A foe carrying three or more of your tally marks gets no save.', data={'reap': True})]),
})
sub('fighter', 'defender', 'Defender', 'A wall with a sword: you stand where the blows fall, hold the ground around you, and take the hurt meant for others.', {
    '3': G(features=[
        feat('shieldwall', 'Shieldwall', 'While you are conscious, you and each ally within 5 ft of you have +2 AC.', data={'shieldwall': True}),
        feat('anchor', 'Anchor', 'While you are conscious, enemies within 5 ft of you move at half speed: the ground around you is hard going.')]),
    '7': G(features=[
        feat('shield-bash', 'Shield Bash', 'As a bonus action in a fight, you slam into a foe within 5 ft of you. It makes a Strength save (DC 8 + your proficiency bonus + your Strength modifier) or is driven 10 ft straight away from you and knocked prone.', data={'shieldBash': True}),
        feat('immovable', 'Immovable', 'While you are conscious, nothing can push or pull you or knock you prone against your will, and you have advantage on saves against being frightened.', data={'immovable': True, 'saveAdvantage': {'vs': 'frightened'}})]),
    '10': G(features=[
        feat('shared-wounds', 'Shared Wounds', 'When an ally within 10 ft of you takes damage from another creature, you take half of it (rounded down) in its place, your own resistances applying. No reaction is needed.', data={'sharedWounds': True}),
        feat('last-stand', 'Last Stand', 'Once per long rest, when damage would drop you to 0 hit points, you drop to 1 instead. Until the end of your next turn, foes within 30 ft of you can attack no one but you.', data={'lastStand': True}, uses={'max': 1, 'per': 'long'})]),
})
sub('fighter', 'sigil-knight', 'Sigil Knight', 'Four elemental sigils are cut into your blade and armor: you kindle one to fight in fire, frost, storm or stone, and let it go dark in a burst.', {
    '3': G(features=[
        feat('kindle-sigil', 'Kindle a Sigil', "As a bonus action (free outside a fight), you kindle one of your four sigils; it stays lit until another takes its place. Your weapon hits deal 1d4 more damage of its element, with a touch of it, and it gives you a gift while lit. Ember (fire): a creature within 5 ft that hits you in melee takes 1d4 fire. Rime (cold): your hits cut the target's speed by 10 ft until the end of its next turn, and enemies within 5 ft of you move at half speed. Storm (lightning): your hits leave the target unable to take reactions until its next turn, and your speed rises by 10 ft. Quake (thunder): your hits shove a Large or smaller target 5 ft away, you have +1 AC, and nothing can push or pull you. When a sigil goes dark it bursts: each foe within 5 ft of you makes a Dexterity save (DC 8 + your proficiency bonus + your Strength or Dexterity modifier, the higher) or takes 2d6 damage of its element, half on a success.", data={'sigils': True})]),
    '7': G(features=[
        feat('sigil-flare', 'Sigil Flare', 'A sigil going dark bursts within 10 ft of you instead of 5.', data={'sigilBurstFt': 10})]),
    '10': G(features=[
        feat('twin-sigils', 'Twin Sigils', 'Two of your sigils can be lit at once, their hits, touches and gifts together. Kindling a third lets the older of the two go dark.', data={'sigilSlots': 2})]),
})
sub('fighter', 'fletchwarden', 'Fletchwarden', 'Archers who fletch every arrow for a purpose, and leave the field strung with the ones that missed.', {
    '3': G(features=[
        feat('marked-shafts', 'Marked Shafts', 'Twice your proficiency bonus times per short rest, once a turn, you can nock a marked shaft before a bow or crossbow shot. It deals +1d8 damage and carries one of four shots. Ricochet: after the attack, hit or miss, the arrow bounces to the nearest other foe within 20 ft of the first and makes a new attack roll against it. Skewer: the arrow flies on as a 60-ft line, and the same attack roll is compared to the AC of every other creature along it. Stake: a hit pins the target, whose speed is 0 until it uses its action to pull free with a Strength check (DC 8 + your proficiency bonus + your Dexterity modifier); a miss plants the arrow, making that square difficult ground for 1 minute. Flare: the d8 is radiant, foes within 10 ft of where the arrow falls make a Constitution save against the same DC or are blinded until the end of their next turn, and the spot burns with light 20 ft round for 1 minute, in which nothing invisible goes unseen.', data={'markedShafts': True}, uses={'max': 0, 'per': 'short', 'pb': 2}),
        feat('nock-and-loose', 'Nock and Loose', 'When you take the Attack action, you can make one more bow shot as a bonus action, without your ability modifier on its damage.', data={'nockAndLoose': True})]),
    '7': G(features=[
        feat('waymarks', 'Waymarks', "Arrows from your marked shafts stay where they fell as waymarks for 1 minute. As a bonus action, you can link two waymarks within 30 ft of each other. Tripwire: a foe whose move crosses the line takes 2d6 piercing damage and makes a Dexterity save or falls prone (once a turn). Tether: if one waymark's stake still pins a creature, that creature can't move more than 15 ft from the other waymark for as long as they last, even after it pulls free. When you roll initiative with no marked shafts left, you regain two.", data={'waymarks': True})]),
    '10': G(features=[
        feat('storm-of-shafts', 'Storm of Shafts', "As an action, you loose a hail of arrows: one attack roll against every foe you choose within 30 ft of a creature you can shoot, each one hit taking your bow's damage. No marked shot rides on it.", data={'stormOfShafts': True}),
        feat('fated-shaft', 'Fated Shaft', 'Once per short rest, you can nock the Fated Shaft before a bow or crossbow shot. It cannot miss, strikes as a critical hit, and carries two marked shots of your choice (+1d8 each), without spending marked shafts.', data={'fatedShaft': True}, uses={'max': 1, 'per': 'short'})]),
})

# ---------------------------------------------------------------- monk (3, 6, 11)

sub('monk', 'iron-bell', 'Way of the Iron Bell', 'Monks of the bell-tower monastery, whose every strike rings like a temple bell.', {
    '3': G(features=[feat('resonance', 'Resonance and Toll', "Each unarmed strike hit leaves the target ringing, up to 3 rings, until the end of your next turn. Toll: once on your turn, for 1 ki and no action, every ringing foe within 30 ft takes 1d8 thunder damage per ring, then makes a Constitution save against your ki save DC or is deafened and can't take reactions until your next turn. The rings clear.", data={'resonance': True})]),
    '6': G(resist=['thunder'], features=[
        feat('bronze-body', 'Bronze Body', 'You resist thunder damage. When a melee attack hits you, your reaction and 1 ki take 1d10 + your Wisdom modifier off the damage, and the attacker takes that much thunder damage (automatic, switched off under Reactions).', data={'bronzeBody': True})]),
    '11': G(features=[feat('great-bell', 'Great Bell', 'As an action, for 3 ki, you ring like a great bell. Each foe within 20 ft makes a Constitution save against your ki save DC: 4d8 thunder damage, driven 10 ft away and knocked prone on a failure; half the damage on a success. Once per short rest.', data={'greatBell': True}, uses={'max': 1, 'per': 'short'})]),
})
sub('monk', 'lantern-moth', 'Way of the Lantern Moth', 'Night-walking monks who carry an inner lantern and move like moths around its flame.', {
    '3': G(darkvisionFt=60, features=[feat('inner-lantern', 'Inner Lantern', "As a bonus action, you open or shutter the lantern inside you. While it is open you shed bright light for 15 ft and dim light for 15 ft beyond, and you can't hide. A foe in your bright light has disadvantage on attack rolls against anyone but you. You see in darkness within 60 ft.", data={'lantern': True})]),
    '6': G(features=[feat('moth-to-the-flame', 'Moth to the Flame', 'When a foe in your bright light hits a creature other than you, your reaction and 1 ki carry you up to half your speed toward it without provoking opportunity attacks; if you end within reach, you make one unarmed strike against it (automatic, switched off under Reactions).', data={'mothFlame': True})]),
    '11': G(features=[feat('flare', 'Flare', 'As an action, for 3 ki, your lantern flares. Each foe within 30 ft that can see you makes a Wisdom save against your ki save DC. On a failure it is pulled 15 ft toward you, is blinded until the end of your next turn, and is drawn to you for 1 minute: disadvantage on attack rolls against anyone but you, wherever it is. A drawn foe repeats the save at the end of each of its turns. Once per short rest.', data={'flare': True}, uses={'max': 1, 'per': 'short'})]),
})
sub('monk', 'serpent', 'Way of the Serpent', 'Monks of the jade temple whose long, coiling strikes land from beyond a sword\'s reach.', {
    '3': G(features=[
        feat('coiling-reach', 'Coiling Reach', 'Your unarmed strikes reach 5 ft further.', data=rider(needs=['unarmed'], reachFt=5)),
        feat('strike-first', 'Strike First', 'Add your Wisdom modifier to initiative, and your unarmed strikes crit on a 19 or 20.', data={'initiative': 'wis', 'weapon': {'needs': ['unarmed'], 'critOn': 19}}),
    ]),
    '6': G(resist=['poison'], features=[feat('venom-fang', 'Venom Fang', 'Once a turn, when an unarmed strike hits, you can spend 1 ki to poison it: the target takes 2d6 more poison damage and makes a Constitution save against your ki save DC or is poisoned until the end of your next turn. You resist poison.', data={'venomFang': True})]),
    '11': G(features=[feat('thousand-fangs', 'Thousand Fangs', 'As an action, for 3 ki, you make one unarmed strike against every foe within your reach. Each hit carries Venom Fang without spending ki. Once per short rest.', data={'thousandFangs': True}, uses={'max': 1, 'per': 'short'})]),
})

# ---------------------------------------------------------------- paladin (3, 7; oath spells 3, 5, 9)

sub('paladin', 'radiant-star', 'Oath of the Radiant Star', 'You swear to burn so the lost can find their way: a fixed star that holds its place while anyone still needs its light.', {
    '3': G(spells=sp('guiding-bolt', 'falling-star'), features=[
        feat('illuminated-bulwark', 'Illuminated Bulwark', 'Starlight braces you like a wall. While you are conscious, nothing can push or pull you or knock you prone against your will. You always have Guiding Bolt and Falling Star prepared.',
             data={'illuminatedBulwark': True}),
        feat('cd-nova', 'Channel Divinity: Nova', 'As an action, starlight bursts from you. Each foe within 10 ft makes a Constitution save against your spell save DC: on a failure it takes 2d8 + your paladin level radiant damage and is blinded until the end of your next turn; on a success, half damage and not blinded.',
             data={'nova': True}),
        feat('cd-guiding-star', 'Channel Divinity: Guiding Star', 'When an ally within 30 ft misses an attack and your Charisma modifier plus proficiency bonus would turn the miss into a hit, you may use your reaction to add it: the attack hits and deals an extra 1d8 radiant damage.',
             data={'guidingStar': True})]),
    '5': G(spells=sp('starward-blessing', 'see-invisibility')),
    '7': G(features=[feat('aura-of-gravity', 'Aura of Gravity', 'Everything is drawn toward you. While you are conscious, a foe that starts its turn within 10 ft of you has its speed halved until the end of that turn. At 18th level the aura reaches 30 ft.',
        data={'gravity': True})]),
    '9': G(spells=sp('daylight', 'dispel-magic')),
})
sub('paladin', 'thorns', 'Oath of Thorns', 'Penitents who wear the thorn as their vow. They keep vigil in pain, take the wounds of others as their own, and give back every hurt they endure as grace.', {
    '3': G(spells=sp('bane', 'briar-grasp'), features=[
        feat('scourged-zeal', 'Scourged Zeal', 'Pain sharpens your devotion. If you have taken damage since the start of your last turn, your melee weapon hits deal an extra 1d6 piercing. You always have Bane and Briar Grasp prepared.',
             data={'scourgedZeal': '1d6'}),
        feat('cd-offering-of-blood', 'Channel Divinity: Offering of Blood', 'As an action, you open your wounds as an offering: you take piercing damage equal to your paladin level, which nothing can reduce and which cannot drop you below 1 hit point, and each ally within 30 ft regains as many hit points as you lost.',
             data={'offering': True}),
        feat('cd-bear-their-wounds', 'Channel Divinity: Bear Their Wounds', 'When an ally within 30 ft takes damage from an attack or a spell, you may use your reaction to take it in their place; your own resistances apply.',
             data={'bearWounds': True})]),
    '5': G(spells=sp('aid', 'spike-growth')),
    '7': G(features=[feat('aura-of-vigil', 'Aura of Vigil', 'While you are conscious, any foe that begins its turn within 10 ft of you takes piercing damage equal to your Charisma modifier (at least 1). You and your allies within it have advantage on death saving throws: no one is let go while you keep watch.',
        data={'vigil': True})]),
    '9': G(spells=sp('beacon-of-hope', 'revivify')),
})
sub('paladin', 'shackled-knight', 'Shackled Knight', 'Knights who broke their oath and kept its chains. No vow binds them now, only the weight of the one they broke, and they lay that weight on everyone they fight.', {
    '3': G(spells=sp('command', 'inflict-wounds'), features=[
        feat('weight-of-the-vow', 'Weight of the Vow', 'The oath is gone, but its weight is not, and you lay it on others. Once on each of your turns, when you hit with a melee weapon attack, the target takes an extra 1d6 necrotic damage and its speed drops by 10 ft until the end of its next turn. You always have Command and Inflict Wounds prepared.',
             data=rider(kind='melee', needs=WEAPONS, extra={'dice': '1d6', 'type': 'necrotic', 'oncePerTurn': True})),
        feat('cd-binding-chain', 'Channel Divinity: Binding Chain', 'As a bonus action, you cast a spectral chain at one creature you can see within 30 ft. It makes a Strength save against your spell save DC: on a failure it is dragged up to 15 ft toward you and restrained until the end of its next turn.',
             data={'bindingChain': True}),
        feat('cd-forsworn-strength', 'Channel Divinity: Forsworn Strength', 'As an action, you draw on the power of the oath you broke. For 1 minute your weapon hits deal an extra 1d8 necrotic damage, and you gain temporary hit points equal to your paladin level.',
             data={'forswornStrength': True})]),
    '5': G(spells=sp('hold-person', 'ray-of-enfeeblement')),
    '7': G(features=[feat('aura-of-shackles', 'Aura of Shackles', "Chains drag at everything near you. While you are conscious, foes within 10 ft of you can't regain hit points, and you and your allies within it have resistance to necrotic damage. At 18th level the aura reaches 30 ft.",
        data={'shackles': True})]),
    '9': G(spells=sp('bestow-curse', 'slow')),
})

# ---------------------------------------------------------------- ranger (3, 7, 11; known: granted spells are always known)

sub('ranger', 'wyrmstalker', 'Wyrmstalker', 'Hunters of dragons and their kin, armored in scale-lore and patient as a siege.', {
    '3': G(resist=['fire'], skills=['history'], spells=sp('wyrmfire'), features=[
        feat('scale-splitter', 'Scale-Splitter', 'Once on each of your turns, a weapon hit pries a scale loose: 1d6 extra piercing damage, and the next attack roll against that creature before your next turn has advantage. You resist fire, know History, and always know Wyrmfire.',
             data={'hunt': 'scale-splitter', **rider(needs=WEAPONS, extra={'dice': '1d6', 'type': 'piercing', 'oncePerTurn': True})})]),
    '7': G(features=[feat('dragonhide-cloak', 'Dragonhide Cloak', 'When you make a Dexterity save against an effect that deals half damage on a success, you take none on a success and half on a failure. You have advantage on saves against being frightened.', data={'evasion': True, 'saveAdvantage': {'vs': 'frightened'}})]),
    '11': G(features=[feat('bring-it-down', 'Bring It Down', 'Once per short rest, ready this before a weapon hit (no action). The hit deals 2d8 extra damage, and the creature makes a Strength save against your spell save DC: on a failure it falls prone and its speed, flying included, is 0 until the end of its next turn.', uses={'max': 1, 'per': 'short'}, data={'hunt': 'bring-down'})]),
})
sub('ranger', 'fogwalker', 'Fogwalker', 'Moor-wardens who walk in the mist and strike from where no one is looking.', {
    '3': G(skills=['stealth'], spells=sp('veil-of-mist', 'fog-cloud'), features=[
        feat('mist-born', 'Mist-Born', 'You gain proficiency in Stealth and always know Veil of Mist and Fog Cloud.'),
        feat('mistwalk', 'Mistwalk', 'As a bonus action, you step into mist and out of it up to 30 ft away, in a space you can see, without provoking opportunity attacks. Your next weapon attack this turn has advantage and deals 1d6 extra damage. You can do this a number of times equal to your proficiency bonus per long rest.', uses={'max': 0, 'per': 'long', 'pb': 1}, data={'hunt': 'mistwalk'})]),
    '7': G(features=[feat('grey-stride', 'Grey Stride', '+10 ft speed while not in heavy armor, and you can Disengage as a bonus action.', data={'speedBonus': 10, 'speedWhen': 'not-heavy', 'hunt': 'grey-stride'})]),
    '11': G(features=[feat('ghost-shot', 'Ghost Shot', 'Once on each of your turns, when you hit with a weapon attack you made with advantage, the creature makes a Wisdom save against your spell save DC or is frightened of you until the end of its next turn.', data={'hunt': 'ghost-shot'})]),
})

# ---------------------------------------------------------------- rogue (3, 9)

sub('rogue', 'glimmerhand', 'Glimmerhand', 'Thieves with a little hedge magic up their sleeves: a few tricks, never a spellbook.', {
    '3': G(features=[
        feat('hedge-craft', 'Hedge Craft', 'You learn two cantrips from Mage Hand, Minor Illusion, Prestidigitation and Light. Intelligence is your spellcasting ability for your tricks.'),
        feat('bag-of-tricks', 'Bag of Tricks', 'Pick two 1st-level spells from Disguise Self, Fog Cloud, Sleep, Charm Person and Silent Image. You can cast each once per short rest without a spell slot.'),
        feat('vanishing-trick', 'Vanishing Trick', 'Once per short rest, as a bonus action, you turn invisible until the end of your next turn, or until you attack or cast a spell, and your Stealth switch turns on.', uses={'max': 1, 'per': 'short'})]),
    '9': G(features=[feat('deeper-pockets', 'Deeper Pockets', 'Pick one 2nd-level spell from Invisibility, Misty Step and Mirror Image, to cast once per long rest without a spell slot, and one more 1st-level trick for your Bag of Tricks.')]),
})
# The Glimmerhand's choices (Hedge Craft's cantrips at 3rd; the Bag of Tricks spells at 3rd and 9th, and the 2nd-level spell at 9th,
# each a feature with castSpell data, the tricks sharing feature ids so a spell is not picked twice) were added by hand to subclasses.json.
sub('rogue', 'nightshade', 'Nightshade', 'Killers who carry a case of small vials: poison for the blade, tinctures for the blood.', {
    '3': G(tools=['poisoners-kit'], features=[
        feat('vials-and-tinctures', 'Vials and Tinctures', "You know the poisoner's kit and carry doses equal to your proficiency bonus, all back on a short rest. As a bonus action, spend a dose: coat your weapons until your next weapon hit or for a minute (one coating at a time) with Nightshade Oil (2d6 poison more; Con save against 8 + proficiency + Dex or poisoned until the end of its next turn) or Blackroot Paste (Con save or half speed and no reactions until the end of its next turn); or drink Quickwater (+15 ft speed this turn) or Steelblood (temporary hit points equal to your rogue level).",
             uses={'max': 0, 'per': 'short', 'pb': 1}),
        feat('unseen-hand', 'Unseen Hand', 'A coated weapon hit made from stealth: the target makes its save with disadvantage.')]),
    '9': G(features=[feat('lethal-dose', 'Lethal Dose', 'Your poison damage ignores resistance (immunity still holds). Once per long rest, without a dose, you can coat your weapons with Dreamless: Con save or incapacitated until the end of its next turn.', uses={'max': 1, 'per': 'long'}, data={'pierceResist': ['poison']})]),
})
sub('rogue', 'sellsword', 'Sellsword', 'Blades for hire who fight in the open: half duelist, half soldier, paid by the job.', {
    '3': G(weaponProf=['martial'], features=[
        feat('blade-for-hire', 'Blade for Hire', 'You train with martial weapons (still light armor only) and take a fighting style: Dueling, Great Weapon Fighting or Archery.'),
        feat('guarded-stance', 'Guarded Stance', 'In a fight, as a bonus action with a melee weapon in hand: +2 AC until the start of your next turn.')]),
    '4': G(features=[feat('action-surge', 'Action Surge', 'Once per short or long rest, on your turn, take one more action.', uses={'max': 1, 'per': 'short'})]),
    '6': G(features=[feat('second-contract', 'Second Contract', 'You attack twice when you take the Attack action.', data={'attacksPerAction': 2})]),
})
# The Sellsword's fighting-style choice at 3rd (Dueling, Great Weapon Fighting or Archery) was added by hand to subclasses.json.

# ---------------------------------------------------------------- sorcerer (1, 6; known)

sub('sorcerer', 'bloodbound', 'Bloodbound', "Your magic runs in your veins, and you have learned to pay for it in blood.", {
    '1': G(spells=['srd51:spell:false-life'], features=[
        feat('blood-price', 'Blood Price', "When you lack the sorcery points for Metamagic or Font of Magic, pay the rest in hit points: 3 for each point. It is not damage, and it can never take you below 1 hit point."),
        feat('quickened-pulse', 'Quickened Pulse', "While you are below half your hit point maximum, your damaging spells add your spellcasting modifier to one damage roll."),
        feat('metamagic-empowered', 'Empowered Spell', "You know Empowered Spell from 1st level: reroll up to your Charisma modifier (at least 1) of a spell's damage dice for 1 sorcery point, paid in blood until you have points of your own. Works alongside other Metamagic."),
        feat('blood-spells', 'Blood Spells', "You always know False Life.")]),
    '3': G(spells=['srd51:spell:ray-of-enfeeblement'], features=[feat('blood-spells', 'Blood Spells', "You always know False Life and Ray of Enfeeblement.")]),
    '5': G(spells=['srd51:spell:vampiric-touch'], features=[feat('blood-spells', 'Blood Spells', "You always know False Life, Ray of Enfeeblement and Vampiric Touch.")]),
    '6': G(features=[
        feat('crimson-rite', 'Crimson Rite', "Once per short rest, cast a spell of 1st level or higher without spending a slot: pay 5 hit points for each level of the slot instead (it must be a slot level you have).", uses={'max': 1, 'per': 'short'}),
        feat('iron-in-the-blood', 'Iron in the Blood', "While you are below half your hit point maximum, you have advantage on saves to keep your concentration.")]),
})
sub('sorcerer', 'mirrorsoul', 'Mirrorsoul', "You were born with a reflection that does not quite follow you.", {
    '1': G(spells=['original:spell:reflection', 'srd51:spell:shield'], features=[
        feat('reflection', 'Reflection', "You always know Reflection: as a bonus action your reflection appears in an open space within 30 ft for a minute, with your AC and 1 hit point (a new one ends the old). As a bonus action you may move it up to 30 ft. You may cast your spells from its space: range, sight and areas are measured from it."),
        feat('mirror-spells', 'Mirror Spells', "You always know Shield.")]),
    '3': G(spells=['srd51:spell:blur'], features=[feat('mirror-spells', 'Mirror Spells', "You always know Shield and Blur.")]),
    '5': G(spells=['srd51:spell:haste'], features=[feat('mirror-spells', 'Mirror Spells', "You always know Shield, Blur and Haste.")]),
    '6': G(features=[
        feat('glass-step', 'Glass Step', "As a bonus action, swap places with your reflection. Nobody gets an opportunity attack."),
        feat('shatterpoint', 'Shatterpoint', "When your reflection is destroyed, dismissed or replaced, it bursts: each creature within 5 ft of it makes a Dexterity save against your spell save DC, taking 2d6 force damage, half on a success.")]),
})

sub('sorcerer', 'weaver', 'Channel Weaver', "Magic snags on you like wool on a thorn; your staff gathers it until it must be let go, one way or another.", {
    '1': G(spells=['original:spell:gather-the-weave', 'original:spell:weave-discharge', 'srd51:spell:color-spray'], features=[
        feat('weave-staff', "Weaver's Staff", "Your staff stores loose magic as Charge. You always know Gather the Weave (a bonus action, concentration: Charge each turn by the slot's level, up to your sorcerer level, and a d20 at or under it overflows the staff) and Discharge (a bonus action: a 15 ft cone, 1d6 per Charge of a random type, Dexterity save for half; those who fail lose their reactions; Gather the Weave ends). When the staff overflows its Charge is gone; roll a d6: 1 Backlash, 1d4 force to you per Charge; 2 Scatter, you blink to a random open space within 30 ft; 3 Static, every creature within 10 ft of you, friends too, loses its reactions until your next turn; 4 Glimmer, Shimmery Barbs on you; 5 Shell, temporary hit points twice the Charge; 6 Wellspring, sorcery points back, half the Charge (at least 1)."),
        feat('woven-spells', 'Woven Spells', 'You always know Color Spray.')]),
    '3': G(spells=['original:spell:shimmery-barbs', 'srd51:spell:mirror-image'], features=[
        feat('woven-spells', 'Woven Spells', 'You always know Color Spray, Shimmery Barbs and Mirror Image.')]),
    '5': G(spells=['srd51:spell:slow'], features=[
        feat('woven-spells', 'Woven Spells', 'You always know Color Spray, Shimmery Barbs, Mirror Image and Slow.')]),
    '6': G(features=[
        feat('weave-static', 'Static Aura', "While you hold Gather the Weave, enemies within 30 ft of you cannot take reactions and have disadvantage on saves to keep their concentration."),
        feat('weave-siphon', 'Siphon', "Once per long rest, as a bonus action, turn your staff's Charge into a spell slot of half its level (rounded down, at most 3rd) instead of Discharging it. Gather the Weave ends; the slot vanishes after a long rest.", uses={'max': 1, 'per': 'long'}),
        feat('steady-hand', 'Steady Hand', "When your staff overflows, roll two d6 and use the higher.")]),
})

# ---------------------------------------------------------------- warlock (1, 6, 10; patron spells widen the list)

THRALL = {'id': 'orchard-thrall', 'name': 'Orchard thrall', 'text': 'A skeleton grown in the Bone Orchard. It takes its own turn and claws with your spell attack.',
               'size': 'medium', 'creatureType': 'undead', 'ac': {'base': 13}, 'hp': {'base': 5, 'perLevel': 3}, 'speedFt': 30,
               'abilities': {'str': 14, 'dex': 14, 'con': 14, 'int': 6, 'wis': 10, 'cha': 4}, 'saves': [], 'skills': [], 'resist': [], 'immune': ['poison'],
               'conditionImmune': ['poisoned', 'frightened'], 'darkvisionFt': 60,
               'attacks': [{'id': 'claws', 'name': 'Bone claws', 'kind': 'melee', 'reachFt': 5, 'toHit': 'spell', 'dice': '1d8', 'plus': {'mod': 'cha'}, 'type': 'slashing'}],
               'turn': 'own-turn', 'actCost': 'none', 'summon': {'when': 'rest', 'cost': 'action'}, 'lasts': None, 'limit': 1, 'rebuild': {'cost': 'action', 'spends': 'spell-slot'}}
sub('warlock', 'bone-orchard', 'The Bone Orchard', 'Your patron is a grove where the dead are planted in rows; something old tends them, and pays in what it harvests.', {
    '1': G(spellList=sp('inflict-wounds', 'false-life', 'ray-of-enfeeblement', 'vampiric-touch', 'animate-dead', 'blight', 'death-ward', 'contagion', 'cloudkill'), features=[
        feat('grave-harvest', 'Grave Harvest', 'When you drop a hostile creature to 0 hit points, you gain temporary hit points equal to your Charisma modifier plus your warlock level. Inflict Wounds, False Life, Ray of Enfeeblement, Vampiric Touch, Animate Dead, Blight, Death Ward, Contagion and Cloudkill are warlock spells for you.',
             data={'tempHpOnKill': 'cha'})]),
    '6': G(features=[feat('orchard-thrall', 'Orchard Thrall', "A skeletal servant rises from the orchard's soil at the end of each long rest and takes its own turn. It claws with your spell attack. Destroyed, it rises again for an action and a spell slot.",
        data={'companion': THRALL})]),
    '10': G(features=[feat('withering-root', 'Withering Root', "Your necrotic damage ignores resistance, and your thrall's hits heal you for half the damage they deal.", data={'pierceResist': ['necrotic'], 'thrallDrain': True})]),
})
sub('warlock', 'hourglass-fiend', 'The Hourglass Fiend', 'Your patron is a fiend that keeps an hourglass of stolen moments: it lends you seconds, and always collects.', {
    '1': G(spellList=sp('wayfarers-boon', 'hourglass-curse', 'haste', 'slow', 'dimension-door', 'freedom-of-movement', 'legend-lore'), features=[
        feat('borrowed-moment', 'Borrowed Moment', "Once per short or long rest, after using your action on your turn, take another action; the debt is paid at once: your speed is halved until the end of your next turn. Wayfarer's Boon, Hourglass Curse, Haste, Slow, Dimension Door, Freedom of Movement and Legend Lore are warlock spells for you.",
             data={'borrowedMoment': True}, uses={'max': 1, 'per': 'short'})]),
    '6': G(features=[feat('rewind', 'Rewind', 'Once per long rest, when damage would drop you to 0 hit points, the fiend turns its glass: the blow never lands, and you take none of it.', data={'rewind': True}, uses={'max': 1, 'per': 'long'})]),
    '10': G(features=[feat('stopped-clock', 'Stopped Clock', 'Once per long rest, as an action, every enemy within 30 ft makes a Wisdom save against your spell save DC or is slowed for a minute (it repeats the save at the end of each of its turns).',
        data={'castSpell': {'spell': 'original:spell:stopped-clock', 'free': True, 'per': 'long'}})]),
})
sub('warlock', 'emberwyrm', 'The Emberwyrm', 'Your patron is an old red-gold dragon who sleeps on a mountain of coin and dreams of you.', {
    '1': G(spellList=sp('burning-hands', 'wyrmfire', 'cinder-bloom', 'fireball', 'fire-shield', 'wall-of-fire', 'flame-strike'), features=[
        feat('wyrms-breath', "Wyrm's Breath", 'Once per short or long rest, as an action, you breathe a 15-ft cone of fire: Dexterity save against your spell save DC, 2d6 fire (4d6 at 5th level, 6d6 at 11th, 8d6 at 17th), half on a success. Burning Hands, Wyrmfire, Cinder Bloom, Fireball, Fire Shield, Wall of Fire and Flame Strike are warlock spells for you.',
             data={'castSpell': {'spell': 'original:spell:wyrms-breath', 'free': True, 'per': 'short'}})]),
    '6': G(features=[feat('hoards-hunger', "Hoard's Hunger", 'When you deal fire damage to a creature, your temporary hit points rise to your Charisma modifier (at least 1) if they are lower.', data={'fireHunger': True})]),
    '10': G(resist=['fire'], features=[feat('scales-of-the-wyrm', 'Scales of the Wyrm', 'You resist fire, and a creature that hits you with a melee attack takes fire damage equal to your Charisma modifier.',
        data={'retaliate': {'type': 'fire', 'ability': 'cha'}})]),
})

# ---------------------------------------------------------------- wizard (2, 6, 10; spellbook: granted spells are always prepared)

sub('wizard', 'glass', 'School of Glass', 'Wizards of the crystal towers who bend light through lenses and ward themselves in prisms.', {
    '2': G(tools=['glassblowers-tools'], spells=sp('shardstorm', 'prism-ray'), features=[
        feat('prismatic-ward', 'Prismatic Ward', 'A shell of shifting light surrounds you: without armor, AC 13 + Dexterity. You know glassblowing and always have Shardstorm and Prism Ray prepared.',
             data={'acFormula': {'base': 13, 'add': ['dex']}})]),
    '6': G(features=[feat('refraction', 'Refraction', 'When your spell attack that deals radiant damage hits, the beam splits: the nearest other foe within 10 ft of the target takes radiant damage equal to your Intelligence modifier (at least 1).',
                          data={'school': 'refraction'})]),
    '10': G(features=[feat('dazzling-shell', 'Dazzling Shell', 'While you wear no armor, your ward flares at whoever strikes you: a creature that hits you with a melee attack has disadvantage on its next attack roll (within a minute).',
                           data={'school': 'dazzle'})]),
})
sub('wizard', 'lexicomancy', 'School of Lexicomancy', 'Scholars of the first language, whose words have weight and whose names have power.', {
    '2': G(skills=['history'], spells=sp('searing-syllable', 'comprehend-languages'), features=[
        feat('true-words', 'True Words', 'You gain proficiency in History and always have Searing Syllable and Comprehend Languages prepared.')],
        ),
    '6': G(resist=['psychic'], features=[feat('quick-tongue', 'Quick Tongue', 'Add your Intelligence modifier to initiative, and you resist psychic damage.', data={'initiative': 'int'})]),
    '10': G(features=[feat('word-ward', 'Word of Warding', 'A single word written on the air shields you: +2 AC.', data={'acBonus': {'value': 2}})]),
})

# ---------------------------------------------------------------- subraces
#
# Classic races keep close to the familiar fantasy tropes, under our own names.
# The others get lineages of our own; where the race has no SRD subrace they
# are optional, and may trade one of the race's traits (`replaces`) for theirs.

SUBRACES = {}
def SRD(name):
    id = f'srd51:spell:{name}'
    assert id in SRD_SPELLS, id
    return id
def subrace(race, id, name, summary, grants, choices=None, replaces=None):
    x = {'id': f'original:subrace:{id}', 'name': name, 'summary': summary, 'grants': grants}
    if choices: x['choices'] = choices
    if replaces: x['replaces'] = replaces
    SUBRACES.setdefault(f'srd51:race:{race}', []).append(x)

def skill_choice(id, label, opts, count=1):
    return {'id': id, 'label': label, 'kind': 'skill', 'count': count, 'from': opts}

# Dwarf: Con +2, darkvision, poison resistance, axes and hammers.
subrace('dwarf', 'ironhold-dwarf', 'Ironhold dwarf', 'Dwarves of the great mountain halls, raised in mail and drilled in the shield-wall.', {
    'abilityBonus': {'str': 1}, 'armorProf': ['light', 'medium'],
    'features': [feat('shieldwall-drill', 'Shield-Wall Drill', 'You know light and medium armor, and are hard to move: advantage against being shoved or knocked prone.', auto=False)]})
subrace('dwarf', 'deepdelver-dwarf', 'Deepdelver dwarf', 'Miners of the deepest roads, whose eyes drink the dark and whose hands read the stone.', {
    'abilityBonus': {'int': 1}, 'darkvisionFt': 120, 'tools': ['masons-tools'],
    'features': [feat('stone-whisper', 'Stone-Whisper', 'You see 120 ft in darkness, and feel footsteps through the stone you stand on within 15 ft.', auto=False)]})

# Elf: Dex +2, darkvision, Perception, fey ancestry, trance.
subrace('elf', 'greenwood-elf', 'Greenwood elf', 'Elves of the deep forests: swift, watchful, and gone between one leaf and the next.', {
    'abilityBonus': {'wis': 1}, 'weaponProf': ['srd51:weapon:longbow', 'srd51:weapon:shortbow', 'srd51:weapon:spear'],
    'features': [feat('greenwood-stride', 'Greenwood Stride', 'Your speed is 35 ft.', data={'speedBonus': 5}),
                 feat('leafshade', 'Leafshade', 'You can try to hide when only lightly hidden by foliage, rain, mist or falling snow.', auto=False)]})
subrace('elf', 'starsong-elf', 'Starsong elf', 'Elves who keep the night-watch songs, with a little starlight always about them.', {
    'abilityBonus': {'cha': 1}, 'cantrips': [SRD('dancing-lights')], 'castingAbility': 'cha', 'resist': ['radiant'],
    'features': [feat('starsong', 'Starsong', 'You know Dancing Lights (Charisma) and resist radiant damage.')]})

# Halfling: Dex +2, lucky, brave, nimble.
subrace('halfling', 'hearthstead-halfling', 'Hearthstead halfling', 'Halflings of the deep-cellared villages, sturdy on good food and better company.', {
    'abilityBonus': {'con': 1}, 'resist': ['poison'],
    'features': [feat('hearty', 'Hearty', 'You resist poison damage, and have advantage on saves against poison.', data={'saveAdvantage': {'vs': 'poison'}})]})
subrace('halfling', 'thistledown-halfling', 'Thistledown halfling', 'Wanderers who follow the wind and the seasons, as light on their feet as seeds on the air.', {
    'abilityBonus': {'wis': 1},
    'features': [feat('windblown', 'Windblown', 'Your speed is 30 ft.', data={'speedBonus': 5})]},
    choices=[skill_choice('skill', 'Thistledown lore: one skill', ['nature', 'survival', 'animal-handling'])])

# Gnome: Int +2, darkvision, gnome cunning.
subrace('gnome', 'thicket-gnome', 'Thicket gnome', 'Shy gnomes of the hedgerows and hollow trees, who talk with badgers and hide behind illusions.', {
    'abilityBonus': {'dex': 1}, 'cantrips': [SRD('minor-illusion')],
    'features': [feat('hedge-craft', 'Hedge-Craft', 'You know Minor Illusion (Intelligence).'),
                 feat('small-talk', 'Small Talk', 'You can make simple ideas understood by small beasts, and understand them.', auto=False)]})
subrace('gnome', 'glimmer-gnome', 'Glimmer gnome', 'Gem-cutters and lamp-makers who see the light inside every stone.', {
    'abilityBonus': {'wis': 1}, 'cantrips': [SRD('light')], 'tools': ['jewelers-tools'],
    'features': [feat('facet-sight', 'Facet Sight', 'You know Light (Intelligence) and the jeweler\'s trade, and can tell a gem\'s worth at a glance.')]})

# Tiefling: Int +1, Cha +2, darkvision, fire resistance, infernal legacy. Lineages trade the fire and the legacy.
subrace('tiefling', 'brasshorn-tiefling', 'Brasshorn tiefling', 'Heirs of a pact with the brass-and-smoke lords of the burning wastes: merchants, poets and liars of renown.', {
    'cantrips': [SRD('produce-flame')], 'castingAbility': 'cha', 'skills': ['persuasion'],
    'features': [feat('brass-legacy', 'Brass Legacy', 'Instead of the infernal legacy: you know Produce Flame (Charisma) and are proficient in Persuasion.')]},
    replaces={'features': ['infernal-legacy']})
subrace('tiefling', 'stormhorn-tiefling', 'Stormhorn tiefling', 'Their forebears bargained with the lords of the high winds; their horns crackle before a storm.', {
    'resist': ['lightning'], 'cantrips': [SRD('shocking-grasp')], 'castingAbility': 'cha',
    'features': [feat('storm-legacy', 'Storm Legacy', 'Instead of fire and the infernal legacy: you resist lightning, know Shocking Grasp (Charisma), and your speed is 35 ft.',
                      data={'speedBonus': 5})]},
    replaces={'features': ['infernal-legacy'], 'resist': ['fire']})
subrace('tiefling', 'frostmantle-tiefling', 'Frostmantle tiefling', 'A pact sealed in the courts of the eternal winter left their blood cold and their skin rimed like a frozen lake.', {
    'resist': ['cold'], 'cantrips': [SRD('ray-of-frost')], 'castingAbility': 'cha',
    'features': [feat('rime-legacy', 'Rime Legacy', 'Instead of fire and the infernal legacy: you resist cold, know Ray of Frost (Charisma), and a skin of rime gives +1 AC when you wear no armor.',
                      data={'acBonus': {'value': 1, 'when': 'unarmored'}})]},
    replaces={'features': ['infernal-legacy'], 'resist': ['fire']})

# Dragonborn: Str +2, Cha +1, draconic ancestry and breath.
subrace('dragonborn', 'wyrmguard-dragonborn', 'Wyrmguard dragonborn', 'Bred for centuries as the honour guard of the elder dragons, with scales like a shield.', {
    'features': [feat('scaled-hide', 'Scaled Hide', 'Without armor, your AC is 13 + your Dexterity modifier (a shield still counts).', data={'acFormula': {'base': 13, 'add': ['dex']}})]})
subrace('dragonborn', 'skyborn-dragonborn', 'Skyborn dragonborn', 'Hatched in eyries above the clouds; their wings are too small to fly, but they remember how.', {
    'skills': ['perception'],
    'features': [feat('vestigial-wings', 'Vestigial Wings', 'Your speed is 35 ft and you are proficient in Perception.', data={'speedBonus': 5}),
                 feat('gliding-fall', 'Gliding Fall', 'Spread your wings as you fall: you take no falling damage and land up to 10 ft aside for every 10 ft fallen.', auto=False)]})
subrace('dragonborn', 'hoardsworn-dragonborn', 'Hoardsworn dragonborn', 'Keepers of the dragon-hoards, with a jeweler\'s eye and a guardian\'s quickness.', {
    'tools': ['jewelers-tools'],
    'features': [feat('hoard-sense', 'Hoard-Sense', 'You are quick to defend what is yours: +2 to initiative. You know the jeweler\'s trade.', data={'initiative': 2})]})

# Half-elf: Cha +2, two +1s, darkvision, fey ancestry, skill versatility. Lineages trade the two skills.
subrace('half-elf', 'wildborn-half-elf', 'Wildborn half-elf', 'Raised at the forest\'s edge between elven rangers and human foresters, at home on any trail.', {
    'features': [feat('trailborn', 'Trailborn', 'Instead of two skills of your choice: your speed is 35 ft and you know Survival.', data={'speedBonus': 5})], 'skills': ['survival']},
    replaces={'choices': ['skills']})
subrace('half-elf', 'twilight-half-elf', 'Twilight half-elf', 'Children of the hour between, with a touch of elven glamour in their voice.', {
    'cantrips': [SRD('minor-illusion')], 'castingAbility': 'cha', 'skills': ['deception'],
    'features': [feat('glamour', 'Glamour', 'Instead of two skills of your choice: you know Minor Illusion (Charisma) and Deception.')]},
    replaces={'choices': ['skills']})
subrace('half-elf', 'tidekin-half-elf', 'Tidekin half-elf', 'Born of sailors and the elves of the shore, who swim before they walk.', {
    'resist': ['cold'], 'skills': ['athletics'],
    'features': [feat('tidekin', 'Tidekin', 'Instead of two skills of your choice: you resist cold, know Athletics, and swim as fast as you walk.', auto=False)]},
    replaces={'choices': ['skills']})

# Half-orc: Str +2, Con +1, darkvision, Intimidation, relentless endurance, savage attacks.
subrace('half-orc', 'steppe-rider-half-orc', 'Steppe-rider half-orc', 'Riders of the wide grass seas, at home in the saddle and fast on foot.', {
    'skills': ['animal-handling'],
    'features': [feat('long-stride', 'Long Stride', 'Your speed is 35 ft and you know Animal Handling.', data={'speedBonus': 5})]})
subrace('half-orc', 'forgeborn-half-orc', 'Forgeborn half-orc', 'Born in the forge-holds where orc and dwarf made peace over the anvil.', {
    'resist': ['fire'], 'tools': ['smiths-tools'],
    'features': [feat('forge-tempered', 'Forge-Tempered', 'You resist fire damage and know the smith\'s trade.')]})
subrace('half-orc', 'moonhunter-half-orc', 'Moonhunter half-orc', 'Of the clans who hunt by moonlight, with eyes like a wolf\'s.', {
    'darkvisionFt': 120, 'skills': ['perception'],
    'features': [feat('moon-eyes', 'Moon-Eyes', 'You see 120 ft in darkness and are proficient in Perception.')]})

# ------------------------------------------------------------------ feats
# Taken in place of an ability score improvement. Each does something the engine plays.
FEATS = []
def gfeat(id, name, summary, features, *, raise_=None, grants=None):
    """raise_: abilities the feat can raise by 1 (one is picked), or one ability it always raises."""
    f = {'id': f'graywatch:feat:{id}', 'name': name, 'summary': summary, 'grants': dict(grants or {})}
    f['grants']['features'] = [feat(x['id'], x['name'], x['summary'], data=x['data']) for x in features]
    if isinstance(raise_, str): f['grants']['abilityBonus'] = {raise_: 1}
    elif raise_: f['choices'] = [{'id': 'ability', 'label': 'Raise by 1', 'kind': 'ability', 'count': 1, 'from': raise_}]
    FEATS.append(f)
def F(id, name, summary, **data): return {'id': id, 'name': name, 'summary': summary, 'data': data}

gfeat('ready-for-anything', 'Ready for Anything', 'You are never caught flat-footed: advantage on initiative, and +1 to Dexterity or Wisdom.',
      [F('ready-for-anything', 'Ready for Anything', 'Advantage on initiative rolls.', initiativeAdvantage=True)], raise_=['dex', 'wis'])
gfeat('hardy-frame', 'Hardy Frame', 'Thick-boned and hard to put down: +1 Constitution and one more hit point every level.',
      [F('hardy-frame', 'Hardy Frame', 'One more hit point for every level.', note='hp')], raise_='con', grants={'hpPerLevel': 1})
gfeat('steadfast-heart', 'Steadfast Heart', 'Fear and enchantment slide off you: advantage on saves against being charmed or frightened, and +1 to Wisdom or Charisma.',
      [F('steadfast-heart', 'Steadfast Heart', 'Advantage on saves against being frightened.', saveAdvantage={'vs': 'frightened'}),
       F('steadfast-heart-charm', 'Steadfast Heart', 'Advantage on saves against being charmed.', saveAdvantage={'vs': 'charmed'})], raise_=['wis', 'cha'])
gfeat('heavy-hitter', 'Heavy Hitter', 'Both hands on the haft, all your weight behind it: +2 damage with a melee weapon held in two hands, and +1 Strength.',
      [F('heavy-hitter', 'Heavy Hitter', '+2 damage with a melee weapon held in two hands.', weapon={'kind': 'melee', 'needs': ['two-handed-grip'], 'damage': 2})], raise_='str')
gfeat('hawks-eye', "Hawk's Eye", "You find the gap in the armour from across the field: ranged weapon attacks score a critical hit on 19 or 20, and +1 Dexterity.",
      [F('hawks-eye', "Hawk's Eye", 'Ranged weapon attacks score a critical hit on a 19 or 20.', weapon={'kind': 'ranged', 'critOn': 19})], raise_='dex')
gfeat('finish-the-wounded', 'Finish the Wounded', 'You smell blood: once a turn, 1d6 more weapon damage to a creature already hurt.',
      [F('finish-the-wounded', 'Finish the Wounded', 'Once a turn, 1d6 more weapon damage to a creature below its hit point maximum.',
         weapon={'extra': {'dice': '1d6', 'oncePerTurn': True, 'when': 'wounded'}})])
gfeat('mending-hands', 'Mending Hands', 'Your healing magic runs deeper: spells of 1st level or higher heal 1 + the spell\'s level more, and +1 Wisdom.',
      [F('mending-hands', 'Mending Hands', "Healing spells of 1st level or higher restore 1 + the spell's level more.", healBonus=1)], raise_='wis')
for f in FEATS:
    for x in f['grants']['features']: x['data'].pop('note', None)

# ------------------------------------------------------------------ backgrounds
# Where a character comes from, in a medieval world. The feature is a story hook the table plays out.
BACKGROUNDS = []
INSTRUMENTS = ['lute', 'flute', 'drum', 'bagpipes', 'dulcimer', 'lyre', 'horn', 'pan-flute', 'shawm', 'viol']
GAMES = ['dice-set', 'playing-card-set']
ARTISAN = ['brewers-supplies', 'carpenters-tools', 'cobblers-tools', 'cooks-utensils', 'glassblowers-tools', 'jewelers-tools', 'leatherworkers-tools',
           'masons-tools', 'potters-tools', 'smiths-tools', 'weavers-tools', 'woodcarvers-tools']
def I(id, qty=None): return {'id': f'srd51:item:{id}', **({'qty': qty} if qty else {})}
def bg(id, name, summary, skills, feature, feature_text, items, gp, *, tools=None, choices=()):
    g = {'skills': skills}
    if tools: g['tools'] = tools
    g['items'] = [*items, I('pouch'), I('gp', gp)]
    g['features'] = [feat(id + '-feature', feature, feature_text, auto=False)]
    BACKGROUNDS.append({'id': f'graywatch:background:{id}', 'name': name, 'source': 'graywatch', 'summary': summary, 'grants': g, 'choices': list(choices)})
def pick(id, label, kind, frm, count=1): return {'id': id, 'label': label, 'kind': kind, 'count': count, 'from': frm}

bg('noble', 'Noble', 'Born to a hall and a coat of arms, raised on etiquette, lineage and the quiet weight of expectation.',
   ['history', 'persuasion'], 'Name That Opens Doors',
   'Minor lords and their stewards will receive you, and a letter under your seal reaches people who would ignore a commoner.',
   [I('clothes-fine'), I('signet-ring')], 25, choices=[pick('game', 'One gaming set', 'tool', GAMES), pick('language', 'One language', 'language', 'any')])
bg('sage', 'Sage', 'Years among dusty folios and candle smoke; you know a little about a great deal, and where to find the rest.',
   ['arcana', 'history'], 'Where Knowledge Lies',
   'When you do not know something, you usually know which library, archive or learned recluse does, and how to get a hearing.',
   [I('book'), I('ink-1-ounce-bottle'), I('ink-pen'), I('common-clothes')], 10, choices=[pick('languages', 'Two languages', 'language', 'any', 2)])
bg('vagabond', 'Vagabond', 'No hearth, no lord, no fixed road: you have slept in hedgerows and haylofts from one end of the realm to the other.',
   ['survival', 'sleight-of-hand'], 'Roadside Fellowship',
   'Tinkers, drovers and other wanderers share their fire and their news with you, and you know which barns and bridges are safe to sleep under.',
   [I('clothes-travelers'), I('bedroll'), I('tinderbox')], 5, choices=[pick('game', 'One gaming set', 'tool', GAMES)])
bg('man-at-arms', 'Man-at-Arms', "You served in a lord's levy or a castle garrison, learning drill, the pike wall and how to sleep in the rain.",
   ['athletics', 'intimidation'], 'Old Comrades',
   "Garrison soldiers recognise one of their own: they will share a meal, a bunk and barracks gossip, and may look the other way on small matters.",
   [I('common-clothes'), I('whetstone')], 10, choices=[pick('game', 'One gaming set', 'tool', GAMES)])
bg('hedge-healer', 'Hedge Healer', 'The village came to your door with fevers, broken bones and bad births; you answered with herbs, hot water and nerve.',
   ['medicine', 'nature'], "Village Trust",
   'Common folk trust you with their sick and their secrets: in any village you can find a bed, and learn who is ailing and why.',
   [I('healers-kit'), I('common-clothes')], 8, tools=['herbalism-kit'])
bg('journeyman', 'Guild Journeyman', 'You served your years as an apprentice and carry your master\'s mark; now you travel to learn the craft in other towns.',
   ['insight', 'persuasion'], 'Brothers of the Craft',
   'Guildhalls of your craft give you lodging and a fair hearing, and their members will vouch for you before the town watch or a magistrate.',
   [I('clothes-travelers')], 15, choices=[pick('craft', 'Your craft', 'tool', ARTISAN), pick('language', 'One language', 'language', 'any')])
bg('minstrel', 'Minstrel', 'Ballads of old kings, bawdy tavern songs and news set to verse: you sing for your supper from castle to crossroads.',
   ['performance', 'persuasion'], 'A Song for Supper',
   'Inns and halls give you room and board in return for an evening\'s music, and a good song wins you a word with whoever is listening.',
   [I('clothes-costume'), I('lute')], 10, choices=[pick('instrument', 'One musical instrument', 'tool', INSTRUMENTS)])
bg('pilgrim', 'Pilgrim', 'You have walked the long roads between holy places, carrying a vow, a staff and very little else.',
   ['religion', 'survival'], "Pilgrim's Road",
   'Shrines, abbeys and hostels along the pilgrim roads give you shelter and plain food, and other pilgrims share what they have seen.',
   [I('robes'), I('waterskin'), I('holy-symbol-amulet')], 5, choices=[pick('language', 'One language', 'language', 'any')])
bg('poacher', 'Poacher', "The lord's deer were never yours to take, but your family ate all the same; you know the woods better than his foresters.",
   ['stealth', 'survival'], 'Hidden Ways',
   "You can find the deer paths and hidden tracks through any forest or private chase, and know how wardens and foresters keep their rounds.",
   [I('hunting-trap'), I('clothes-travelers')], 5, tools=['leatherworkers-tools'])
bg('squire', 'Squire', "You polished a knight's armour, groomed the warhorses and held the lance; now you are ready for spurs of your own.",
   ['animal-handling', 'athletics'], "In a Knight's Service",
   "Knights and their households treat you as one of the order's own: you can find stabling, a farrier and a fair welcome at any manor that keeps them.",
   [I('common-clothes'), I('whetstone')], 10, tools=['smiths-tools'])
bg('cutpurse', 'Cutpurse', 'Crowded fairs and market squares were your living: a quick knife, a quicker smile, and an exit down the nearest alley.',
   ['sleight-of-hand', 'stealth'], 'Friends in Low Places',
   'In any town you can find a fence for stolen goods, a back room to hide in, and someone who knows which guards take a bribe.',
   [I('thieves-tools'), I('common-clothes')], 10, tools=['thieves-tools'])
bg('scribe', 'Chancery Scribe', 'You copied charters, writs and tax rolls in a lord\'s chancery, and learned how power really moves: on parchment.',
   ['investigation', 'history'], 'The Paper Trail',
   'You can find your way through any court\'s records, deeds and registers, and clerks will help a fellow scribe find what is filed there.',
   [I('ink-1-ounce-bottle'), I('ink-pen'), I('parchment-one-sheet', 10), I('sealing-wax'), I('common-clothes')], 10,
   tools=['calligraphers-supplies'], choices=[pick('language', 'One language', 'language', 'any')])

# ------------------------------------------------------------------ weapon effects: special uses a weapon class gives, once between short rests
W = lambda n: f'srd51:weapon:{n}'
WEAPON_EFFECTS = [{
    'id': 'overdraw', 'name': 'Overdraw', 'cost': 'attack', 'toHit': -3,
    'weapons': {W('hand-crossbow'): {'damage': 3}, W('sling'): {'damage': 3}, W('shortbow'): {'damage': 6}, W('light-crossbow'): {'damage': 6},
                W('longbow'): {'damage': 8}, W('heavy-crossbow'): {'damage': 12}},
    'summary': 'One attack of your Attack action: haul the string past its limit and loose one shot at -3 to hit. A hit deals extra damage by the weapon: '
               'hand crossbow or sling +3, shortbow or light crossbow +6, longbow +8, heavy crossbow +12. Once between short rests.',
}, {
    'id': 'parry', 'name': 'Parry', 'cost': 'bonus', 'ac': 2,
    'weapons': {W('rapier'): {}},
    'summary': 'Bonus action: you hold the blade point-first between you and every blow. +2 AC until the start of your next turn. Once between short rests.',
}, {
    'id': 'defensive-stance', 'name': 'Defensive Stance', 'cost': 'bonus', 'ac': 2,
    'weapons': {W('quarterstaff'): {}},
    'summary': 'Bonus action: the staff held crosswise, both ends guarding. +2 AC until the start of your next turn. Once between short rests.',
}, {
    'id': 'measured-strike', 'name': 'Measured Strike', 'cost': 'attack', 'toHit': 2, 'steady': True,
    'weapons': {W('longsword'): {}, W('battleaxe'): {}},
    'summary': 'One attack of your Attack action, taken with care: +2 to hit, and nothing gives it disadvantage. Once between short rests.',
}, {
    'id': 'pierce-armor', 'name': 'Pierce Armor', 'cost': 'attack', 'toHit': 2, 'dice': '1d6',
    'weapons': {W('war-pick'): {}},
    'summary': 'One attack of your Attack action, aimed at a seam in the armour: +2 to hit (as if its AC were 2 lower), and 1d6 more damage on a hit. '
               'Once between short rests.',
}, {
    'id': 'thump', 'name': 'Thump', 'cost': 'attack', 'dice': '1d4',
    'weapons': {W('club'): {}},
    'summary': 'One attack of your Attack action, with everything behind it: 1d4 more damage on a hit. Once between short rests.',
}, {
    'id': 'crushing-blow', 'name': 'Crushing Blow', 'cost': 'attack', 'dice': '1d8', 'pushFt': 10,
    'weapons': {W('maul'): {}, W('warhammer'): {}, W('greatclub'): {}},
    'summary': 'One attack of your Attack action, swung from the heels: on a hit, 1d8 more damage and the target is driven 10 ft straight back. '
               'Once between short rests.',
}, {
    'id': 'sweep', 'name': 'Sweep', 'cost': 'attack', 'prone': {'save': 'str'},
    'weapons': {W('glaive'): {}, W('halberd'): {}, W('pike'): {}},
    'summary': 'One attack of your Attack action, low across the legs: on a hit, the target makes a Strength save (DC 8 + your proficiency bonus + your '
               'Strength modifier) or falls prone. Once between short rests.',
}, {
    'id': 'trip', 'name': 'Trip', 'cost': 'attack', 'prone': {'vs': ['humanoid']},
    'weapons': {W('whip'): {}},
    'summary': 'One attack of your Attack action, the lash round an ankle: a humanoid hit falls prone. Once between short rests.',
}, {
    'id': 'twist-the-blade', 'name': 'Twist the Blade', 'cost': 'attack', 'dice': '1d6', 'bleed': '1d4',
    'weapons': {W('dagger'): {}, W('sickle'): {}},
    'summary': 'One attack of your Attack action, the blade turned in the wound: on a hit, 1d6 more damage, and the wound bleeds 1d4 more at the start '
               "of the target's next turn. Once between short rests.",
}, {
    'id': 'rattle', 'name': 'Rattle', 'cost': 'attack', 'rattle': True,
    'weapons': {W('mace'): {}, W('morningstar'): {}, W('flail'): {}},
    'summary': "One attack of your Attack action, ringing off the skull: on a hit, the target's next attack roll before the end of its next turn has "
               'disadvantage. Once between short rests.',
}, {
    'id': 'flourish', 'name': 'Flourish', 'cost': 'bonus', 'slipFt': 10, 'poised': 2,
    'weapons': {W('shortsword'): {}, W('scimitar'): {}},
    'summary': 'Bonus action: a spin of the blade. Your next 10 ft of movement this turn provokes no opportunity attacks, and your next attack roll '
               'this turn has +2. Once between short rests.',
}, {
    'id': 'quick-throw', 'name': 'Quick Throw', 'cost': 'bonus', 'throw': True,
    'weapons': {W('dagger'): {}, W('handaxe'): {}, W('light-hammer'): {}, W('javelin'): {}, W('dart'): {}},
    'summary': 'Bonus action: the weapon thrown at a target in its range, without your ability modifier on its damage. Once between short rests.',
}, {
    'id': 'cleave', 'name': 'Cleave', 'cost': 'attack', 'second': True, 'diceOnly': True,
    'weapons': {W('greatsword'): {}, W('greataxe'): {}},
    'summary': 'One attack of your Attack action, a single swing through two creatures next to each other, both within your reach: roll to hit each '
               'one, and each hit deals the damage dice without your ability modifier. Once between short rests.',
}, {
    'id': 'brace', 'name': 'Brace', 'cost': 'bonus', 'brace': True,
    'weapons': {W('spear'): {}, W('trident'): {}},
    'summary': 'Bonus action: you set the butt against the ground and the point at the foe. Until the start of your next turn, each foe that moves into '
               "your reach takes the weapon's damage, once each (no roll to hit, no reaction). Once between short rests.",
}]

fmt.write(f'{ROOT}/original/spells.json', SPELLS)
fmt.write(f'{ROOT}/original/weapon-effects.json', WEAPON_EFFECTS)
fmt.write(f'{ROOT}/original/backgrounds.json', BACKGROUNDS)
fmt.write(f'{ROOT}/original/feats.json', FEATS)
fmt.write(f'{ROOT}/original/subclasses.json', SUBCLASSES)
fmt.write(f'{ROOT}/original/subraces.json', SUBRACES)
print(sum(len(v) for v in SUBRACES.values()), 'subraces')

# ------------------------------------------------------------------ intros: what each class and race is, for the pickers
C={
 'barbarian':('Fury made into a fighting style.',['str','con'],"A barbarian wins by being the hardest thing on the field to put down. Rage turns a turn of combat into a wall of muscle: bonus damage, resistance to the blows that land, and advantage on feats of strength. Light or no armor suits them, since a tough body and quick reflexes guard them well enough. Simple to play, hard to stop."),
 'bard':('A performer whose art is a kind of magic.',['cha','dex'],"Bards collect songs, stories and tricks, and every one of them is a tool. They inspire allies, unsettle foes and pick up a little of every skill. Their spells lean on charm, illusion and healing, and later they reach into other classes' spellbooks. Few parties regret having one."),
 'cleric':('A sworn servant of a power greater than any mortal.',['wis','con'],"Clerics carry their god's favour onto the battlefield: healing, protection and blessings, and the will to smite when needed. They prepare spells each day from the whole cleric list, wear real armor, and choose a domain at 1st level that colours everything they do."),
 'druid':('A keeper of the wild who can become the wild.',['wis','con'],"Druids draw on the land itself. Their spells call storms, roots and beasts, and from 2nd level they can take the shape of an animal they have seen. They prepare from the whole druid list each day and choose a circle that shapes their bond with nature."),
 'fighter':('A master of arms and armor.',['str','dex','con'],"Fighters are the steadiest hand in any battle. They wear any armor, wield any weapon, and pick a fighting style to match. Second Wind and Action Surge get them out of trouble, and from 5th level they swing more than once a turn. Their archetype at 3rd level decides what kind of warrior they become."),
 'monk':('A disciplined fighter whose body is the weapon.',['dex','wis'],"Monks move fast and strike often. Without armor their training guards them, their unarmed strikes hit like weapons, and ki fuels a flurry of blows, a sudden dash or a dodge. They grow quicker every few levels and eventually catch arrows out of the air."),
 'paladin':('A holy warrior bound by an oath.',['str','cha'],"Paladins pair heavy armor and a weapon with divine magic. They heal with a touch, sense evil, and spend spell slots to smite with radiant force. Their aura protects nearby allies. At 3rd level they swear an oath, and its tenets and powers define them."),
 'ranger':('A hunter and guide at home beyond the walls.',['dex','wis'],"Rangers track, scout and fight from the wilds. They choose favoured foes and lands, master a fighting style, and cast a handful of nature spells they know by heart. At 3rd level their archetype decides what they hunt and how."),
 'rogue':('A specialist who wins with skill and timing.',['dex','int'],"Rogues are the most skilled class in the game and the deadliest when they catch a foe off guard: Sneak Attack adds a growing pile of damage once a turn. Cunning Action lets them dash, hide or slip away as a bonus action. Their archetype at 3rd level shapes their trade."),
 'sorcerer':('A spellcaster with magic in the blood.',['cha','con'],"Sorcerers never studied: their power simply is. They know fewer spells than a wizard but bend them with sorcery points, casting quicker, farther or twice over. Their origin at 1st level explains where the power came from and what it does to them."),
 'warlock':('A seeker of power who struck a bargain for it.',['cha','con'],"Warlocks owe their magic to a patron. They have few spell slots, but every one is their highest level and all return on a short rest. Eldritch Blast and invocations make them dangerous at range, and their pact boon at 3rd level shapes their style."),
 'wizard':('A scholar who learned magic from books.',['int','con'],"Wizards have the broadest spell list in the game and a spellbook that grows as they find new spells. They prepare a few each day to suit what lies ahead. Fragile up close, they win by choosing the right spell. Their tradition at 2nd level marks the school they master."),
}
S={
 'berserker':'Rage without restraint: extra attacks in a frenzy, at the cost of exhaustion afterwards.',
 'lore':'Collectors of every story and secret: more skills, cutting words, and spells from any list.',
 'life':'The healer\'s domain: heavy armor and healing that outdoes every other cleric.',
 'champion':'Plain excellence: a wider critical range, better athletics and a second fighting style.',
 'open-hand':'The classic monk: flurries that knock foes down or push them away, and self-healing.',
 'devotion':'The shining knight: sacred weapons, turning the unholy, and an aura against charms.',
 'hunter':'A specialist in bringing down whatever threatens the land: bonus damage and defensive tricks.',
 'thief':'Quick hands and climbing feet: use objects as a bonus action and scale walls at speed.',
 'draconic':'Dragon blood: hardy scales, an affinity for one element, and wings later on.',
 'fiend':'A patron from below: temporary hit points when foes fall, and fiery spells.',
 'evocation':'Blasting magic, shaped to spare your allies.',
}
for t in ['arctic','coast','desert','forest','grassland','mountain','swamp']:
  S['land-'+t]=f'Druids of the {t}: extra spells from that land, recovered slots, and freedom from rough ground.'
R={
 'dwarf':('Stubborn, sturdy folk of stone and forge.',"Dwarves are built to last: tough enough to shrug off poison, slow to move and slower to give ground. They see in the dark of their mountain halls and swing an axe or hammer as easily as a pick. Their subrace says which halls raised them."),
 'elf':('Graceful folk of the old forests and starlit towers.',"Elves live for centuries and carry that patience into everything. Quick and keen-eyed, they meditate rather than sleep and shrug off charms that would bind lesser minds. Their subrace tells where their people dwell."),
 'halfling':('Small, cheerful and luckier than they have any right to be.',"Halflings slip through crowds and out of trouble. They are brave beyond their size, nimble enough to dart past larger folk, and fortune tends to forgive their fumbles. Their subrace says which hills and roads they call home."),
 'human':('Short-lived, ambitious and everywhere.',"Humans make up in drive what they lack in years. They are a little good at everything, and adapt to any calling."),
 'dragonborn':('Proud heirs of the dragons, with breath of fire or frost.',"Dragonborn carry their draconic ancestry in their scales and their breath. Strong and commanding, they resist the element of their forebears. A lineage, if they claim one, tells which dragons shaped them."),
 'gnome':('Curious, clever and endlessly inventive.',"Gnomes are small and bright-eyed, with minds that turn every problem into a puzzle. Their wits guard them against magic. Their subrace says whether they tinker, hide in the hedges or cut gems."),
 'half-elf':('At home in two worlds and fully in neither.',"Half-elves blend human drive with elven grace. Charming and adaptable, they pick up skills wherever they go and are hard to charm themselves. A lineage, if they claim one, tells where they were raised."),
 'half-orc':('Fierce, enduring and hard to put down.',"Half-orcs hit hard and refuse to fall: once a day they shrug off a blow that should have dropped them, and their critical hits land with savage force. A lineage, if they claim one, tells which clan raised them."),
 'tiefling':('Marked by an ancient pact, and carrying its power.',"Tieflings bear the horns and eyes of a bargain struck by their forebears. The classic tiefling's pact was with the burning lords below; other lineages trace theirs to stranger courts, and trade the fire for something else."),
}
RS={
 'srd51:subrace:hill-dwarf':'Dwarves of the foothills: wise and uncommonly hardy.',
 'srd51:subrace:high-elf':"Elves of the towers of learning, who know a wizard's cantrip.",
 'srd51:subrace:lightfoot':'Wandering halflings who hide behind anyone bigger.',
 'srd51:subrace:rock-gnome':'Tinkerers who build tiny clockwork marvels.',
}
intros={'classes':{f'srd51:class:{k}':{'tagline':a,'primary':p,'intro':i} for k,(a,p,i) in C.items()},'subclasses':S,
        'races':{f'srd51:race:{k}':{'tagline':a,'intro':i} for k,(a,i) in R.items()},'subraces':RS}
fmt.write(f'{ROOT}/original/intros.json', intros)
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
RACE_NAMES = {r['id']: r['name'] for r in json.load(open(f'{ROOT}/srd51/races.json'))}
lines += ['## Subraces and lineages', '',
          'Beside the SRD\'s own. A race the SRD gives no subrace takes these as optional lineages; *instead of* marks the race traits one gives up.', '']
for rid, subs in SUBRACES.items():
    lines += [f'### {RACE_NAMES[rid]}', '']
    for x in subs:
        g = x['grants']; bits = []
        if g.get('abilityBonus'): bits.append(', '.join(f"{k.capitalize()} +{v}" for k, v in g['abilityBonus'].items()) + '.')
        for f in g.get('features', []): bits.append(f"**{f['name']}** ({'auto' if f['automated'] else '*with the GM*'}): {f['summary']}")
        for c in x.get('choices', []): bits.append(f"{c['label']}.")
        if x.get('replaces'):
            r = x['replaces']
            bits.append('*Instead of:* ' + ', '.join([*r.get('features', []), *(f'{t} resistance' for t in r.get('resist', [])), *(f'the {c} choice' for c in r.get('choices', []))]) + '.')
        lines.append(f"- **{x['name']}** — _{x['summary']}_ " + ' '.join(bits))
    lines.append('')
lines += ['## Backgrounds', '', 'Medieval walks of life beside the SRD\'s Acolyte. Each feature is a story hook, with the GM.', '']
SKILL = lambda x: x.replace('-', ' ')
for b in BACKGROUNDS:
    g = b['grants']; f = g['features'][0]
    extra = [*(t.replace('-', ' ') for t in g.get('tools', [])), *(c['label'].lower() for c in b['choices'])]
    lines.append(f"- **{b['name']}** — _{b['summary']}_ Skills: {', '.join(SKILL(x) for x in g['skills'])}" + (f"; also {', '.join(extra)}" if extra else '') + f". **{f['name']}**: {f['summary']}")
lines.append('')
lines += ['## Feats', '', 'Taken in place of an ability score improvement, beside the SRD\'s Grappler. Every one is played by the engine.', '']
for f in FEATS: lines.append(f"- **{f['name']}** — {f['summary']}")
lines.append('')
lines += ['## Spells', '', 'On no class list: the subclasses above grant them. Every one is played on the map.', '']
for s in sorted(SPELLS, key=lambda s: (s['level'], s['name'])):
    extra = ' (bonus action)' if s['castingTime'] == 'bonus' else ''
    conc = ', concentration' if s['concentration'] else ''
    lines.append(f"- **{s['name']}** — level {s['level']} {s['school']}{extra}{conc}. {s['summary']}")
open(os.path.join(DOCS, 'original-content.md'), 'w').write('\n'.join(lines) + '\n')
