import {makePlugin, makeProject} from '@canvas-commons/core';

import scene from '../../../examples/src/scenes/quickstart?scene';

const ReportPlayer = makePlugin({
  name: 'e2e-report-player',
  player() {
    document.body.dataset.playerHook = 'called';
  },
});

export default makeProject({
  scenes: [scene],
  plugins: [ReportPlayer()],
});
