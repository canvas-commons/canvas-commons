import {makeProject, type FullSceneDescription} from '@canvas-commons/core';
import '@canvas-commons/editor';
import '@canvas-commons/ffmpeg';
import '@canvas-commons/player';
import '@canvas-commons/vite-plugin';
import '@canvas-commons/webcodecs';

import csv from './a.csv';
import glsl from './a.glsl';
import anim from './a?anim';
import img from './a?img';
import scene from './scene?scene';

export const assets: [
  Promise<HTMLImageElement>,
  Promise<HTMLImageElement[]>,
  unknown,
  string,
  FullSceneDescription,
] = [img, anim, csv, glsl, scene];

export default makeProject({scenes: [scene]});
