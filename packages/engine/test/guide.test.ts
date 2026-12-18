import { describe, expect, it } from 'vitest';
import { cleanGuide, GuideError, mergeGuide } from '../src';

const ev = (id: string, after?: unknown) => ({ id, title: `Event ${id}`, when: '', details: '', ...(after === undefined ? {} : { after }) });

describe('guide events in order', () => {
  it('keeps the events each comes after, trimmed and once each; none when not given', () => {
    const g = cleanGuide({ events: [ev('a'), ev('b', [' a ', 'a']), ev('c')] });
    expect(g.events.map((e) => e.after)).toEqual([[], ['a'], []]);
  });

  it('refuses an event after itself, after one that is not there, or a loop', () => {
    expect(() => cleanGuide({ events: [ev('a', ['a'])] })).toThrow(GuideError);
    expect(() => cleanGuide({ events: [ev('a', ['zz'])] })).toThrow(/no event/);
    expect(() => cleanGuide({ events: [ev('a', ['c']), ev('b', ['a']), ev('c', ['b'])] })).toThrow(/come round/);
    expect(() => cleanGuide({ events: [ev('a', 'b'), ev('b')] })).toThrow(/list of event ids/);
  });

  it('allows a chain and a fork', () => {
    const g = cleanGuide({ events: [ev('a'), ev('b', ['a']), ev('c', ['a', 'b']), ev('d', ['b'])] });
    expect(g.events.find((e) => e.id === 'c')!.after).toEqual(['a', 'b']);
  });
});

describe('merging a built-in guide', () => {
  it('gives an event of the same id with no order the order the campaign sets out; one with its own keeps it', () => {
    const mine = cleanGuide({ events: [ev('a'), ev('b'), ev('c', ['a'])] });
    const theirs = cleanGuide({ events: [ev('a'), ev('b', ['a']), ev('c', ['b']), ev('d', ['c'])] });
    const m = mergeGuide(mine, theirs);
    expect(m.events.map((e) => [e.id, e.after])).toEqual([
      ['a', []],
      ['b', ['a']],
      ['c', ['a']],
      ['d', ['c']],
    ]);
  });
});
