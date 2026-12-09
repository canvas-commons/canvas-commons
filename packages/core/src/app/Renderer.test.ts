import {describe, expect, it, vi} from 'vitest';
import {MetaFile} from '../meta/MetaFile';
import {ObjectMetaField} from '../meta/ObjectMetaField';
import {Vector2} from '../types/Vector';
import {DetailedError} from '../utils/DetailedError';
import {bootstrap} from './bootstrap';
import type {Exporter, ExporterClass} from './Exporter';
import {Logger} from './Logger';
import type {RendererSettings} from './Renderer';
import {Renderer, RendererResult} from './Renderer';

vi.mock('./Stage', () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention
  Stage: class {
    public finalBuffer = {};
    public context = {};
    public configure() {}
    public async render() {}
  },
}));

vi.mock('./PlaybackManager', () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention
  PlaybackState: {Rendering: 1},
  // eslint-disable-next-line @typescript-eslint/naming-convention
  PlaybackManager: class {
    public fps = 0;
    public state = 0;
    public duration = 0;
    public frame = 0;
    public finished = true;
    public currentScene = {firstFrame: 0, name: 'scene'};
    public previousScene = null;
    public onScenesRecalculated = {current: []};
    public setup() {}
    public async recalculate() {}
    public async reset() {}
    public async seek() {}
    public async progress() {}
  },
}));

vi.mock('./PlaybackStatus', () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention
  PlaybackStatus: class {
    public secondsToFrames() {
      return 0;
    }
  },
}));

vi.mock('./SharedWebGLContext', () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention
  SharedWebGLContext: class {
    public dispose() {}
  },
}));

const SETTINGS: RendererSettings = {
  name: 'test',
  range: [0, 1],
  fps: 30,
  size: new Vector2(1, 1),
  resolutionScale: 1,
  colorSpace: 'srgb',
  background: null,
  exporter: {name: 'test-exporter', options: null},
};

function setup(
  makeExporter: (abort: () => void) => Partial<Exporter> = () => ({}),
) {
  const created: {stop: ReturnType<typeof vi.fn>}[] = [];
  const abort = {run: () => {}};
  const exporterClass: ExporterClass = {
    id: 'test-exporter',
    displayName: 'Test',
    meta: () => new ObjectMetaField('test', {}),
    async create() {
      const stop = vi.fn(async () => {});
      created.push({stop});
      return {
        handleFrame: async () => {},
        stop,
        ...makeExporter(() => abort.run()),
      };
    },
  };
  const project = bootstrap(
    'test',
    {core: '', two: null, ui: null, vitePlugin: null},
    [{name: 'test-exporter', exporters: () => [exporterClass]}],
    {scenes: []},
    new MetaFile('meta'),
    new MetaFile('settings'),
    new Logger(),
  );
  const renderer = new Renderer(project);
  abort.run = () => renderer.abort();
  return {renderer, created, logger: project.logger};
}

describe('Renderer', () => {
  it('stops its exporter when aborted before the first frame', async () => {
    const {renderer, created} = setup(abort => ({
      configuration: async () => {
        abort();
      },
    }));
    const results: RendererResult[] = [];
    renderer.onFinished.subscribe(result => results.push(result));

    await renderer.render(SETTINGS);
    await renderer.render(SETTINGS);

    expect(created).toHaveLength(2);
    expect(created[0].stop).toHaveBeenCalledExactlyOnceWith(
      RendererResult.Aborted,
    );
    expect(created[1].stop).toHaveBeenCalledExactlyOnceWith(
      RendererResult.Aborted,
    );
    expect(results).toEqual([RendererResult.Aborted, RendererResult.Aborted]);
  });

  it('stops its exporter once when stop fails', async () => {
    const stop = vi.fn(async () => {
      throw new Error('stop failed');
    });
    const {renderer, logger} = setup(() => ({stop}));
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    const results: RendererResult[] = [];
    renderer.onFinished.subscribe(result => results.push(result));

    await renderer.render(SETTINGS);

    expect(stop).toHaveBeenCalledOnce();
    expect(results).toEqual([RendererResult.Error]);
  });

  it.each([
    ['a LogPayload', {message: 'Export failed.', remarks: 'Disk full.'}],
    ['a DetailedError', new DetailedError('Export failed.', 'Disk full.')],
  ])('logs %s thrown by stop with its remarks', async (_, thrown) => {
    const {renderer, logger} = setup(() => ({
      stop: async () => {
        throw thrown;
      },
    }));
    const logged: unknown[] = [];
    vi.spyOn(logger, 'error').mockImplementation(entry => logged.push(entry));

    await renderer.render(SETTINGS);

    expect(logged).toEqual([
      expect.objectContaining({
        message: 'Export failed.',
        remarks: 'Disk full.',
      }),
    ]);
  });
});
