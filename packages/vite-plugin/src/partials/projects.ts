import path from 'path';
import {inspect} from 'util';
import {Plugin, ResolvedConfig} from 'vite';
import {
  Plugin as CanvasCommonsPlugin,
  PLUGIN_OPTIONS,
  PluginOptions,
  ProjectData,
} from '../plugins';
import {createMeta} from '../utils';
import {getVersions} from '../versions';

const PROJECT_QUERY_REGEX = /[?&]project\b/;

interface ProjectPluginConfig {
  buildForEditor?: boolean;
  plugins: CanvasCommonsPlugin[];
  projects: ProjectData[];
}

async function serializeRuntimeConfig(options: PluginOptions) {
  const runtimeConfig = (await options.runtimeConfig?.()) ?? '';
  return typeof runtimeConfig === 'string'
    ? runtimeConfig
    : JSON.stringify(runtimeConfig);
}

function invalidLoadInWarning(plugin: CanvasCommonsPlugin) {
  const {loadIn} = plugin[PLUGIN_OPTIONS];
  const problem =
    loadIn === undefined
      ? 'does not set `loadIn`'
      : `sets \`loadIn\` to ${inspect(loadIn)}`;
  return (
    `The Vite plugin "${plugin.name}" ${problem}, so its \`entryPoint\` ` +
    `is left out of built projects. Set \`loadIn: 'editor'\` to keep it ` +
    `out, or \`loadIn: 'project'\` to include it.`
  );
}

export function projectsPlugin({
  buildForEditor,
  plugins,
  projects,
}: ProjectPluginConfig): Plugin {
  const versions = JSON.stringify(getVersions());
  let config: ResolvedConfig;
  let runsInEditor = false;
  return {
    name: 'canvas-commons:project',

    configResolved(resolvedConfig) {
      config = resolvedConfig;
      runsInEditor = buildForEditor || config.command === 'serve';
    },

    buildStart() {
      for (const plugin of plugins) {
        const {entryPoint, loadIn} = plugin[PLUGIN_OPTIONS];
        if (!entryPoint || loadIn === 'editor' || loadIn === 'project') {
          continue;
        }
        if (loadIn !== undefined || !runsInEditor) {
          config.logger.warn(invalidLoadInWarning(plugin));
        }
      }
    },

    async load(id) {
      if (!PROJECT_QUERY_REGEX.test(id)) {
        return;
      }

      const [base] = id.split('?');
      const {name, dir} = path.posix.parse(base);

      const metaFile = `${name}.meta`;
      await createMeta(path.join(dir, metaFile));

      const imports: string[] = [];
      const pluginCalls: string[] = [];
      for (const plugin of plugins) {
        const options = plugin[PLUGIN_OPTIONS];
        if (
          !options.entryPoint ||
          (!runsInEditor && options.loadIn !== 'project')
        ) {
          continue;
        }

        const pluginName = `plugin${imports.length}`;
        imports.push(
          `import ${pluginName} from ${JSON.stringify(options.entryPoint)};`,
        );
        pluginCalls.push(
          `${pluginName}(${await serializeRuntimeConfig(options)})`,
        );
      }

      /* language=typescript */
      return `\
${imports.join('\n')}
import {${
        runsInEditor ? 'editorBootstrap' : 'bootstrap'
      }} from '@canvas-commons/core';
import {MetaFile} from '@canvas-commons/core';
        import metaFile from './${metaFile}';
        import config from './${name}';
        import settings from 'virtual:settings.meta';
        export default ${runsInEditor ? 'await editorBootstrap' : 'bootstrap'}(
          '${name}',
          ${versions},
          [${pluginCalls.join(', ')}],
          config,
          metaFile,
          settings,
        );`;
    },

    config(config) {
      return {
        build: {
          target: buildForEditor ? 'esnext' : 'es2022',
          assetsDir: './',
          rollupOptions: {
            preserveEntrySignatures: 'strict',
            input: Object.fromEntries(
              projects.map(project => [
                project.name,
                project.filePath + '?project',
              ]),
            ),
          },
        },
        server: {
          port: config?.server?.port ?? 9000,
        },
        oxc: {
          jsx: {
            runtime: 'automatic',
            importSource: '@canvas-commons/2d',
          },
        },
        resolve: {
          // The editor and the 2d editor plugin treat preact as external, so a
          // consumer can otherwise resolve duplicate copies and break hooks.
          dedupe: ['preact', '@preact/signals', '@preact/signals-core'],
        },
        optimizeDeps: {
          entries: projects.map(project => project.filePath),
          // Deps of the excluded @canvas-commons/2d that vite would otherwise
          // discover lazily mid-session and re-optimize, forcing a full page
          // reload. The `2d >` prefix resolves them relative to 2d, which
          // isn't a direct consumer dependency. The mathjax entries mirror
          // the imports in packages/2d/src/lib/components/Latex.ts; mathjax
          // and parse-svg-path are additionally pure-CommonJS with no ESM
          // entry, so served raw they break import interop.
          include: [
            '@canvas-commons/core > chroma-js',
            '@canvas-commons/2d > @chenglou/pretext',
            '@canvas-commons/2d > @chenglou/pretext/rich-inline',
            '@canvas-commons/2d > mathjax-full/js/adaptors/liteAdaptor.js',
            '@canvas-commons/2d > mathjax-full/js/handlers/html.js',
            '@canvas-commons/2d > mathjax-full/js/input/tex.js',
            '@canvas-commons/2d > mathjax-full/js/input/tex/AllPackages.js',
            '@canvas-commons/2d > mathjax-full/js/mathjax.js',
            '@canvas-commons/2d > mathjax-full/js/output/svg.js',
            '@canvas-commons/2d > mathjax-full/js/util/Options.js',
            '@canvas-commons/2d > parse-svg-path',
            '@canvas-commons/2d > yoga-layout',
            '@canvas-commons/2d > @codemirror/language',
            '@canvas-commons/2d > @lezer/common',
            '@canvas-commons/2d > @lezer/highlight',
            '@canvas-commons/2d > escape-string-regexp',
            '@canvas-commons/2d > roughjs',
          ],
          exclude: [
            '@canvas-commons/2d',
            '@canvas-commons/2d/*',
            '@canvas-commons/core',
            '@canvas-commons/core/*',
            'preact',
            'preact/*',
            '@preact/signals',
          ],
        },
      };
    },
  };
}
