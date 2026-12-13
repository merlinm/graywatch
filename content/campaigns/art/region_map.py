"""
The region map of the Lantern Vale, drawn as SVG in three growing versions,
one for each campaign: what the party knows of the land so far.

    python3 content/campaigns/art/region_map.py OUTDIR

writes vale-1.svg, vale-2.svg and vale-3.svg; render-maps.cjs turns them
into the WebP pictures the campaigns carry as lore. The geography is shared,
so each version only reveals more of the same land.
"""

import math
import os
import random
import sys

W, H = 1600, 1120
INK = '#3b2614'
FADE = '#7a5c3a'
WATER = '#3f6f8f'
SERIF = "'Liberation Serif', 'FreeSerif', 'Palatino Linotype', Georgia, serif"

# The river Wend, from the pass down to the lowlands.
WEND = [(612, 150), (636, 232), (668, 318), (700, 400), (722, 480), (744, 560), (736, 640), (764, 720), (790, 800), (786, 880), (812, 970), (806, 1120)]
# The road: lowlands, Kettle Cross, the ferry, Millrace, up the river to the Watch and the pass.
ROAD = [(700, 1120), (660, 960), (640, 884), (720, 840), (778, 800), (760, 720), (748, 610), (722, 520), (690, 430), (650, 352), (622, 300), (630, 232), (604, 150), (590, 60)]
FEN_ROAD = [(748, 610), (620, 590), (500, 570), (408, 560)]
DELL_ROAD = [(760, 600), (880, 560), (980, 520), (1050, 500), (1120, 430)]


def rnd(seed):
    return random.Random(seed)


def smooth(points):
    """A soft path through points (Catmull-Rom as cubic Béziers)."""
    d = f'M{points[0][0]},{points[0][1]}'
    for i in range(len(points) - 1):
        p0 = points[i - 1] if i else points[i]
        p1, p2 = points[i], points[i + 1]
        p3 = points[i + 2] if i + 2 < len(points) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f' C{c1[0]:.1f},{c1[1]:.1f} {c2[0]:.1f},{c2[1]:.1f} {p2[0]},{p2[1]}'
    return d


def mountains_sorted(x0, y0, x1, y1, n, seed, scale=1.0):
    r = rnd(seed)
    peaks = sorted(((r.uniform(x0, x1), r.uniform(y0, y1), r.uniform(26, 46) * scale, r.uniform(0.8, 1.15), r.uniform(-4, 4)) for _ in range(n)), key=lambda p: p[1])
    out = []
    for x, y, h, k, j in peaks:
        w = h * k
        peak = x + j
        out.append(
            f'<path d="M{x - w:.1f},{y:.1f} L{peak:.1f},{y - h:.1f} L{x + w:.1f},{y:.1f}" fill="#efe0bd" stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"/>'
        )
        out.append(f'<path d="M{peak:.1f},{y - h:.1f} L{peak + w * 0.4:.1f},{y - h * 0.4:.1f}" stroke="{INK}" stroke-width="0.9" opacity="0.55"/>')
        for t in range(3):
            hx = peak + w * (0.12 + 0.14 * t)
            out.append(f'<path d="M{hx:.1f},{y - h * (0.7 - 0.2 * t):.1f} l{w * 0.18:.1f},{h * 0.12:.1f}" stroke="{INK}" stroke-width="0.7" opacity="0.45"/>')
        if h > 36:
            out.append(f'<path d="M{peak - w * 0.2:.1f},{y - h * 0.78:.1f} L{peak:.1f},{y - h:.1f} L{peak + w * 0.22:.1f},{y - h * 0.76:.1f} Z" fill="#fffaf0"/>')
    return ''.join(out)


def trees(cx, cy, rx, ry, n, seed, dark=False):
    r = rnd(seed)
    pts = []
    while len(pts) < n:
        a, d = r.uniform(0, 2 * math.pi), math.sqrt(r.random())
        pts.append((cx + math.cos(a) * rx * d, cy + math.sin(a) * ry * d))
    pts.sort(key=lambda p: p[1])
    out = []
    for x, y in pts:
        s = r.uniform(7, 10)
        fill = '#9aa27a' if not dark else '#6f7a5a'
        out.append(f'<path d="M{x:.1f},{y - s * 1.5:.1f} L{x + s:.1f},{y:.1f} L{x - s:.1f},{y:.1f} Z" fill="{fill}" stroke="{INK}" stroke-width="1"/>')
        out.append(f'<path d="M{x:.1f},{y:.1f} v3" stroke="{INK}" stroke-width="1.2"/>')
    return ''.join(out)


def marsh(cx, cy, rx, ry, n, seed):
    r = rnd(seed)
    out = [f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="#b9c3a0" opacity="0.45"/>']
    for _ in range(n):
        a, d = r.uniform(0, 2 * math.pi), math.sqrt(r.random())
        x, y = cx + math.cos(a) * rx * d * 0.92, cy + math.sin(a) * ry * d * 0.9
        out.append(f'<path d="M{x - 9:.1f},{y:.1f} h18" stroke="{WATER}" stroke-width="1" opacity="0.7"/>')
        out.append(f'<path d="M{x - 4:.1f},{y:.1f} l-2,-8 M{x:.1f},{y:.1f} v-10 M{x + 4:.1f},{y:.1f} l2,-8" stroke="{INK}" stroke-width="0.9"/>')
    return ''.join(out)


def hills(points, seed):
    r = rnd(seed)
    out = []
    for x, y in points:
        w = r.uniform(26, 36)
        out.append(f'<path d="M{x - w:.1f},{y:.1f} Q{x:.1f},{y - w * 0.9:.1f} {x + w:.1f},{y:.1f}" fill="#e8d6ab" stroke="{INK}" stroke-width="1.4"/>')
        out.append(f'<path d="M{x + w * 0.1:.1f},{y - w * 0.4:.1f} q{w * 0.3:.1f},{w * 0.1:.1f} {w * 0.5:.1f},{w * 0.4:.1f}" fill="none" stroke="{INK}" stroke-width="0.8" opacity="0.5"/>')
    return ''.join(out)


def village(x, y, n=3):
    out = []
    for i in range(n):
        hx, hy = x - 12 + i * 11, y + (4 if i % 2 else 0)
        out.append(f'<path d="M{hx - 6},{hy} v-8 l6,-6 l6,6 v8 Z" fill="#f6ead0" stroke="{INK}" stroke-width="1.3" stroke-linejoin="round"/>')
    return ''.join(out)


def keep(x, y, big=False):
    s = 1.6 if big else 1.0
    return (
        f'<g transform="translate({x},{y}) scale({s})"><path d="M-14,0 v-16 h5 v4 h4 v-4 h5 v4 h4 v-4 h5 v16 Z" fill="#f2e4c4" stroke="{INK}" stroke-width="1.4"/>'
        f'<path d="M-4,-16 v-12 h3 v3 h3 v-3 h3 v12" fill="#f2e4c4" stroke="{INK}" stroke-width="1.4"/><path d="M-2,0 v-6 a2,2 0 0 1 4,0 v6" fill="{INK}"/></g>'
    )


def light(x, y, lit=True):
    glow = '<circle r="20" fill="url(#glow)"/>' if lit else ''
    flame = '#f2b33d' if lit else '#9a8f7c'
    return (
        f'<g transform="translate({x},{y})">{glow}<path d="M0,-11 l3,8 l8,3 l-8,3 l-3,8 l-3,-8 l-8,-3 l8,-3 Z" fill="{flame}" stroke="{INK}" stroke-width="1"/>'
        + ('' if lit else f'<path d="M-7,-7 L7,7" stroke="{INK}" stroke-width="1.4"/>')
        + '</g>'
    )


def label(x, y, text, size=19, italic=True, anchor='middle', weight='normal', color=INK, spacing=0):
    style = 'italic' if italic else 'normal'
    return (
        f'<text x="{x}" y="{y}" font-family="{SERIF}" font-size="{size}" font-style="{style}" font-weight="{weight}" text-anchor="{anchor}" '
        f'fill="{color}" letter-spacing="{spacing}" stroke="#f3e6c6" stroke-width="4" paint-order="stroke" stroke-linejoin="round">{text}</text>'
    )


def compass(x, y):
    return (
        f'<g transform="translate({x},{y})" stroke="{INK}" stroke-width="1.2">'
        f'<circle r="34" fill="none" opacity="0.6"/><circle r="27" fill="none" opacity="0.4"/>'
        f'<path d="M0,-46 L8,0 L0,46 L-8,0 Z" fill="#efe0bd"/><path d="M0,-46 L8,0 L-8,0 Z" fill="{INK}"/>'
        f'<path d="M-46,0 L0,-7 L46,0 L0,7 Z" fill="#efe0bd"/>'
        f'</g>' + label(x, y - 52, 'N', 20, italic=False, weight='bold')
    )


def defs():
    return f'''<defs>
<filter id="paper" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="4" seed="7"/>
  <feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.40  0 0 0 0 0.20  0 0 0 0.22 0"/>
  <feComposite in2="SourceGraphic" operator="in"/>
</filter>
<filter id="grain" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/>
  <feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.2  0 0 0 0 0.1  0 0 0 0.08 0"/>
  <feComposite in2="SourceGraphic" operator="in"/>
</filter>
<filter id="fogedge"><feGaussianBlur stdDeviation="38"/></filter>
<radialGradient id="glow"><stop offset="0" stop-color="#ffd46b" stop-opacity="0.85"/><stop offset="1" stop-color="#ffd46b" stop-opacity="0"/></radialGradient>
<radialGradient id="vignette" cx="50%" cy="50%" r="75%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#5a3a14" stop-opacity="0.35"/></radialGradient>
</defs>'''


def paper():
    return (
        f'<rect width="{W}" height="{H}" fill="#f1e2bd"/>'
        f'<rect width="{W}" height="{H}" fill="#f1e2bd" filter="url(#paper)"/>'
        f'<rect width="{W}" height="{H}" fill="#f1e2bd" filter="url(#grain)"/>'
    )


def land():
    """Everything drawn on the land, known or not; the fog decides what shows."""
    g = []
    # The northern mountains, the pass a gap in them, and the eastern hills.
    g.append(mountains_sorted(40, 90, 520, 300, 46, 11))
    g.append(mountains_sorted(700, 80, 1560, 290, 60, 12))
    g.append(mountains_sorted(1180, 280, 1560, 640, 34, 13, 0.85))
    g.append(mountains_sorted(40, 280, 230, 520, 16, 14, 0.8))
    g.append(hills([(980, 420), (1040, 380), (1110, 470), (1000, 560), (900, 500), (870, 600), (1180, 700), (1260, 760), (1100, 640)], 21))
    g.append(hills([(860, 560), (300, 720), (360, 780), (420, 860), (240, 840)], 22))
    # Forests: the Greenway south-west of Millrace, the woods by the fen, the pines under the mountains.
    g.append(trees(540, 740, 120, 70, 70, 31))
    g.append(trees(1000, 860, 160, 90, 80, 32))
    g.append(trees(470, 380, 110, 70, 50, 33, dark=True))
    g.append(trees(880, 330, 120, 60, 50, 34, dark=True))
    g.append(trees(1300, 940, 140, 80, 60, 35))
    # Sallow Fen.
    g.append(marsh(340, 520, 130, 80, 40, 41))
    # Roads under the river.
    g.append(f'<path d="{smooth(ROAD)}" fill="none" stroke="{FADE}" stroke-width="2.2" stroke-dasharray="9 6"/>')
    g.append(f'<path d="{smooth(FEN_ROAD)}" fill="none" stroke="{FADE}" stroke-width="2" stroke-dasharray="7 6"/>')
    g.append(f'<path d="{smooth(DELL_ROAD)}" fill="none" stroke="{FADE}" stroke-width="2" stroke-dasharray="7 6"/>')
    # The Wend, widening as it goes.
    g.append(f'<path d="{smooth(WEND)}" fill="none" stroke="#f3e6c6" stroke-width="13"/>')
    g.append(f'<path d="{smooth(WEND)}" fill="none" stroke="{WATER}" stroke-width="7" stroke-linecap="round"/>')
    g.append(f'<path d="{smooth(WEND)}" fill="none" stroke="#9fc0d4" stroke-width="2.5" stroke-linecap="round"/>')
    return ''.join(g)


# Places: (key, x, y, drawing, label, label dx, dy, size) — shown on each map whose list names them.
def places(lit):
    return {
        'millrace': (village(740, 604, 4), label(690, 636, 'Millrace', 24, italic=False, weight='bold', anchor='end')),
        'hill': (light(862, 520, lit['hill']), label(866, 500, 'Beacon Hill', 17) + label(866, 556, 'the Hill Light', 14, color=FADE)),
        'ford': ('', label(812, 696, 'the willow ford', 15, anchor='start')),
        'greenway': ('', label(540, 820, 'the Greenway', 22, spacing=1)),
        'ferry': (village(790, 802, 2), label(820, 790, 'Tollow’s Ferry', 19, anchor='start')),
        'ferrylight': (light(846, 840, lit['ferry']), label(870, 862, 'the Ferry Light', 14, anchor='start', color=FADE)),
        'kettle': (village(640, 884, 1), label(626, 914, 'the Crook and Kettle', 15, anchor='end')),
        'south': ('', label(700, 1090, 'to Thornford, Hearthmoot and the lowlands ↓', 16, color=FADE)),
        'dell': (village(1050, 506, 2), label(1050, 540, 'Ditchley', 16)),
        'mine': (f'<g transform="translate(1120,430)"><path d="M-12,0 a12,12 0 0 1 24,0 Z" fill="{INK}"/></g>', label(1140, 440, 'Copperdell mine', 17, anchor='start')),
        'delllight': (light(1124, 404, lit['dell']), label(1140, 410, 'the Dell Light', 14, anchor='start', color=FADE)),
        'fen': ('', label(330, 620, 'Sallow Fen', 24, spacing=1)),
        'reedwick': (village(410, 560, 2), label(420, 590, 'Reedwick', 16, anchor='start')),
        'fenlight': (light(300, 486, lit['fen']), label(300, 466, 'the Fen Light', 14, color=FADE)),
        'shepcote': (village(676, 422, 2), label(700, 430, 'Shepcote', 16, anchor='start')),
        'halfway': (village(652, 340, 1), label(676, 346, 'the Halfway Hut', 15, anchor='start')),
        'watch': (keep(632, 236, True) + light(632, 184, lit['high']), label(560, 246, 'the Gray Watch', 22, italic=False, weight='bold', anchor='end')),
        'pass': ('', label(600, 96, 'Hollowcrown Pass', 21, spacing=1)),
        'beyond': ('', label(600, 40, 'to Vael Karoth', 17, color='#5a3d6a')),
        'mountains': ('', label(1000, 150, 'the mountains', 22, spacing=2)),
    }


def fog(holes):
    """Parchment over what the party has not seen, softly edged; holes are (x, y, rx, ry)."""
    cut = ''.join(f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="#000"/>' for x, y, rx, ry in holes)
    return (
        f'<mask id="known"><rect width="{W}" height="{H}" fill="#fff"/><g filter="url(#fogedge)">{cut}</g></mask>'
        f'<g mask="url(#known)"><rect width="{W}" height="{H}" fill="#efdfb8"/><rect width="{W}" height="{H}" fill="#efdfb8" filter="url(#paper)"/></g>'
    )


def frame(title, subtitle):
    return (
        f'<rect width="{W}" height="{H}" fill="url(#vignette)"/>'
        f'<rect x="14" y="14" width="{W - 28}" height="{H - 28}" fill="none" stroke="{INK}" stroke-width="3"/>'
        f'<rect x="24" y="24" width="{W - 48}" height="{H - 48}" fill="none" stroke="{INK}" stroke-width="1"/>'
        f'<g transform="translate(1290,1000)"><rect x="-230" y="-58" width="460" height="104" fill="#f6ead0" stroke="{INK}" stroke-width="2"/>'
        f'<rect x="-222" y="-50" width="444" height="88" fill="none" stroke="{INK}" stroke-width="0.8"/></g>'
        + label(1290, 994, title, 34, italic=False, weight='bold', spacing=2)
        + label(1290, 1026, subtitle, 17)
        + compass(160, 1000)
    )


VERSIONS = {
    1: dict(
        title='The Lantern Vale',
        subtitle='as known in Millrace, in the tithe-month',
        holes=[(745, 640, 250, 200), (560, 760, 200, 120), (790, 840, 170, 120), (700, 1000, 120, 160), (650, 160, 700, 120)],
        show=['millrace', 'hill', 'ford', 'greenway', 'ferry', 'ferrylight', 'south', 'mountains'],
        lit=dict(hill=True, ferry=True, dell=True, fen=True, high=False),
    ),
    2: dict(
        title='The Lantern Vale',
        subtitle='its five lights, in the Frost Moon',
        holes=[(745, 640, 300, 230), (560, 760, 220, 140), (790, 860, 220, 150), (700, 1000, 160, 170), (380, 540, 230, 160), (1060, 480, 210, 160), (660, 300, 170, 160), (650, 160, 700, 120)],
        show=['millrace', 'hill', 'ford', 'greenway', 'ferry', 'ferrylight', 'kettle', 'south', 'dell', 'mine', 'delllight', 'fen', 'reedwick', 'fenlight', 'watch', 'mountains'],
        lit=dict(hill=True, ferry=True, dell=True, fen=True, high=False),
    ),
    3: dict(
        title='The Lantern Vale',
        subtitle='and the road to Hollowcrown Pass',
        holes=[(745, 640, 320, 250), (560, 760, 240, 150), (790, 860, 240, 160), (700, 1000, 180, 180), (380, 540, 240, 170), (1060, 480, 230, 170), (650, 300, 200, 230), (610, 90, 130, 110), (650, 160, 760, 130)],
        show=['millrace', 'hill', 'ford', 'greenway', 'ferry', 'ferrylight', 'kettle', 'south', 'dell', 'mine', 'delllight', 'fen', 'reedwick', 'fenlight', 'shepcote', 'halfway', 'watch', 'pass', 'beyond', 'mountains'],
        lit=dict(hill=True, ferry=True, dell=True, fen=True, high=True),
    ),
}


def svg(n):
    v = VERSIONS[n]
    p = places(v['lit'])
    marks = ''.join(p[k][0] for k in v['show'])
    names = ''.join(p[k][1] for k in v['show'])
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{defs()}{paper()}{land()}'
        f'{marks}{fog(v["holes"])}{names}{frame(v["title"], v["subtitle"])}</svg>'
    )


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    for n in VERSIONS:
        with open(os.path.join(out, f'vale-{n}.svg'), 'w') as f:
            f.write(svg(n))
