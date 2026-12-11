"""
Writes content JSON the way the hand-kept files look: two-space indents,
with any object or list short enough kept on one line.

    python3 packages/engine/scripts/format-content.py FILE...
"""

import json
import sys

WIDTH = 160


def fmt(v, indent=0):
    one = json.dumps(v, ensure_ascii=False, separators=(', ', ': '))
    if len(one) + indent <= WIDTH or not isinstance(v, (dict, list)) or not v:
        return one
    pad = ' ' * (indent + 2)
    if isinstance(v, list):
        return '[\n' + ',\n'.join(pad + fmt(x, indent + 2) for x in v) + '\n' + ' ' * indent + ']'
    return '{\n' + ',\n'.join(pad + json.dumps(k) + ': ' + fmt(x, indent + 2) for k, x in v.items()) + '\n' + ' ' * indent + '}'


def write(path, data):
    with open(path, 'w') as f:
        f.write(fmt(data) + '\n')


if __name__ == '__main__':
    for p in sys.argv[1:]:
        write(p, json.load(open(p)))
