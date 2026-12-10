import fs from 'fs';
import path from 'path';
import {build, createLogger, createServer, InlineConfig} from 'vite';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import canvasCommons from '../main';
import {Plugin, PLUGIN_OPTIONS, PluginOptions} from '../plugins';

const PROJECT_FILES = ['first.ts', 'second.ts'];

const UNSET_PLUGIN = 'unset-plugin';
const INVALID_PLUGIN = 'invalid-plugin';
const EDITOR_PLUGIN = 'editor-plugin';
const PROJECT_PLUGIN = 'project-plugin';

const UNSET_ENTRY = 'unset-entry';
const INVALID_ENTRY = 'invalid-entry';
const EDITOR_ENTRY = 'editor-entry';
const PROJECT_ENTRY = 'project-entry';
const ENTRY_POINTS = [UNSET_ENTRY, INVALID_ENTRY, EDITOR_ENTRY, PROJECT_ENTRY];
const INVALID_LOAD_IN = 'both';

function canvasCommonsPlugin(name: string, options: PluginOptions): Plugin {
  return {name, [PLUGIN_OPTIONS]: options};
}

const INVALID_OPTIONS: PluginOptions = {
  entryPoint: INVALID_ENTRY,
  // @ts-expect-error A plain JavaScript plugin can pass any value.
  loadIn: INVALID_LOAD_IN,
};

function projectConfig(
  root: string,
  buildForEditor: boolean,
  warnings: string[] = [],
): InlineConfig {
  const customLogger = createLogger('silent');
  customLogger.warn = message => {
    if (message.includes('loadIn')) {
      warnings.push(message);
    }
  };
  return {
    configFile: false,
    root,
    customLogger,
    plugins: [
      canvasCommons({
        project: PROJECT_FILES.map(file => path.posix.join(root, file)),
        editor: path.resolve(root, 'editor/main.js'),
        buildForEditor,
      }),
      canvasCommonsPlugin(UNSET_PLUGIN, {entryPoint: UNSET_ENTRY}),
      canvasCommonsPlugin(INVALID_PLUGIN, INVALID_OPTIONS),
      canvasCommonsPlugin(EDITOR_PLUGIN, {
        entryPoint: EDITOR_ENTRY,
        loadIn: 'editor',
      }),
      canvasCommonsPlugin(PROJECT_PLUGIN, {
        entryPoint: PROJECT_ENTRY,
        loadIn: 'project',
      }),
    ],
  };
}

async function buildProjects(root: string, buildForEditor: boolean) {
  const warnings: string[] = [];
  const result = await build({
    ...projectConfig(root, buildForEditor, warnings),
    build: {
      write: false,
      minify: false,
      rollupOptions: {external: id => !id.includes('?project')},
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const code = outputs
    .flatMap(output => ('output' in output ? output.output : []))
    .map(chunk => (chunk.type === 'chunk' ? chunk.code : ''))
    .join('\n');
  return {code, warnings};
}

async function serveProject(root: string) {
  const warnings: string[] = [];
  const server = await createServer({
    ...projectConfig(root, false, warnings),
    server: {middlewareMode: true, ws: false},
  });
  try {
    const result = await server.pluginContainer.load(
      path.posix.join(root, PROJECT_FILES[0]) + '?project',
    );
    const code = typeof result === 'string' ? result : (result?.code ?? '');
    return {code, warnings};
  } finally {
    await server.close();
  }
}

function importedEntryPoints(code: string): string[] {
  return [...code.matchAll(/from\s*["']([^"']+)["']/g)]
    .map(match => match[1])
    .filter(specifier => ENTRY_POINTS.includes(specifier));
}

describe('project module', () => {
  // Project paths stay relative to the working directory, as in a user's Vite
  // config, because Rolldown rejects absolute chunk names.
  let root: string;

  beforeAll(() => {
    root = fs
      .mkdtempSync(path.join('node_modules', '.projects-test-'))
      .split(path.sep)
      .join(path.posix.sep);
    for (const file of PROJECT_FILES) {
      fs.writeFileSync(path.join(root, file), 'export default {};\n');
    }
    fs.mkdirSync(path.join(root, 'editor'));
    fs.writeFileSync(path.join(root, 'editor/main.js'), '');
    fs.writeFileSync(path.join(root, 'editor/editor.html'), '{{source}}');
  });

  afterAll(() => {
    fs.rmSync(root, {recursive: true, force: true});
  });

  it('loads every entry point in the dev server', async () => {
    const {code, warnings} = await serveProject(root);

    expect(importedEntryPoints(code)).toEqual(ENTRY_POINTS);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(INVALID_PLUGIN);
  });

  it('loads every entry point in a build for the editor', async () => {
    const {code, warnings} = await buildProjects(root, true);

    expect(new Set(importedEntryPoints(code))).toEqual(new Set(ENTRY_POINTS));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(INVALID_PLUGIN);
  });

  it('loads only project entry points in a production build', async () => {
    const {code, warnings} = await buildProjects(root, false);

    expect(new Set(importedEntryPoints(code))).toEqual(
      new Set([PROJECT_ENTRY]),
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(UNSET_PLUGIN);
    expect(warnings[1]).toContain(INVALID_PLUGIN);
    expect(warnings[1]).toContain(`'${INVALID_LOAD_IN}'`);
  });
});
