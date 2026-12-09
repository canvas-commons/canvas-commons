import {describe, expect, it} from 'vitest';
import {TextAlign} from '../../partials';
import {PathAlign, PathSplit, Txt} from '../Txt';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {archProfile} from './pathFixtures';
import {recordingTextContext} from './recordingTextContext';
import {add} from './sceneFixtures';

class Probe extends Txt {
  public probeDraw(context: CanvasRenderingContext2D) {
    this.draw(context);
  }
}

type Glyph = [text: string, x: number, y: number, angle: number];

/** Where an arch-shaped path puts the glyphs of `hello big world`, as measured before glyph placement was shared. */
const Placements: {
  textAlign: TextAlign;
  pathOffset: number;
  pathSplit: PathSplit;
  pathAlign?: PathAlign;
  glyphs: Glyph[];
}[] = [
  {
    textAlign: 'center',
    pathOffset: 10,
    pathSplit: 'grapheme',
    glyphs: [
      ['h', -63.015, -136.197, -0.4],
      ['e', -53.802, -140.094, -0.334],
      ['l', -44.35, -143.369, -0.267],
      ['l', -34.7, -146.007, -0.2],
      ['o', -24.896, -147.997, -0.134],
      ['b', -5.0, -150.0, 0.0],
      ['i', 5.004, -149.998, 0.067],
      ['g', 14.985, -149.329, 0.134],
      ['w', 34.704, -146.007, 0.267],
      ['o', 44.353, -143.368, 0.334],
      ['r', 53.805, -140.093, 0.4],
      ['l', 63.017, -136.196, 0.467],
      ['d', 71.95, -131.694, 0.533],
    ],
  },
  {
    textAlign: 'right',
    pathOffset: -30,
    pathSplit: 'word',
    glyphs: [
      ['hello', 55.303, -141.637, 0.537],
      ['big', 105.044, -108.096, 0.871],
      ['world', 131.049, -77.11, 1.204],
    ],
  },
  {
    textAlign: 'left',
    pathOffset: 0,
    pathSplit: 'grapheme',
    pathAlign: 'smooth',
    glyphs: [
      ['h', -140.318, 0.321, -1.583],
      ['e', -140.253, -9.045, -1.47],
      ['l', -139.336, -18.369, -1.404],
      ['l', -137.8, -27.61, -1.337],
      ['o', -135.653, -36.728, -1.271],
      ['b', -129.562, -54.435, -1.137],
      ['i', -125.646, -62.946, -1.071],
      ['g', -121.173, -71.176, -1.004],
      ['w', -110.633, -86.652, -0.871],
      ['o', -104.614, -93.83, -0.804],
      ['r', -98.13, -100.591, -0.737],
      ['l', -91.21, -106.904, -0.671],
      ['d', -83.885, -112.744, -0.604],
    ],
  },
];

describe('Txt on a curved path', () => {
  mockScene2D();
  mockTextContext();

  for (const {glyphs, ...props} of Placements) {
    it(`places each glyph of a ${props.textAlign} run split by ${props.pathSplit}${
      props.pathAlign ? ` and aligned ${props.pathAlign}` : ''
    }`, () => {
      const txt = new Probe({
        text: 'hello big world',
        fontSize: 20,
        fill: 'white',
        textPath: archProfile(),
        ...props,
      });
      add(txt);
      const {calls, context} = recordingTextContext();
      txt.probeDraw(context);
      const placed = calls.filter(call => call.text.trim() !== '');
      expect(placed.map(call => call.text)).toEqual(glyphs.map(g => g[0]));
      placed.forEach((call, i) => {
        const [, x, y, angle] = glyphs[i];
        expect(call.penX).toBeCloseTo(x, 2);
        expect(call.penY).toBeCloseTo(y, 2);
        expect(call.angle).toBeCloseTo(angle, 2);
      });
    });
  }

  it('draws a right-to-left word from its left edge', () => {
    const txt = new Probe({
      text: 'שלום',
      fontSize: 20,
      fill: 'white',
      textPath: archProfile(),
      textDirection: 'rtl',
      pathSplit: 'word',
    });
    add(txt);
    const {calls, context} = recordingTextContext();
    txt.probeDraw(context);
    expect(calls.map(call => [call.text, call.x])).toEqual([['שלום', -20]]);
  });

  it('reads a caret of the layout as the arc distance the glyph sits at', () => {
    const profile = archProfile();
    const txt = new Txt({
      text: 'hello big world',
      fontSize: 20,
      fill: 'white',
      textPath: profile,
      textAlign: 'center',
    });
    add(txt);
    const layout = txt.layoutText(txt.text.context.units());
    const start = (profile.arcLength - 150) / 2;
    expect(layout.caret(0).x).toBeCloseTo(start, 5);
    expect(layout.caret(6).x).toBeCloseTo(start + 60, 5);
    expect(layout.caret(15).y).toBeCloseTo(0, 5);
    expect(layout.lineAt(15)).toBe(0);
  });
});
