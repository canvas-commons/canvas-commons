import {makeProject} from '@canvas-commons/core';
import scene from '../scenes/code-unit-hooks?scene';

export default makeProject({experimentalFeatures: true, scenes: [scene]});
