import {makeProject} from '@canvas-commons/core';
import '@canvas-commons/editor';
import '@canvas-commons/ffmpeg';
import '@canvas-commons/player';
import '@canvas-commons/vite-plugin';
import '@canvas-commons/webcodecs';

import scene from './scene?scene';

export default makeProject({scenes: [scene]});
