import fs from 'fs';
import path from 'path';
import {build, createServer, InlineConfig} from 'vite';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import canvasCommons from '../main';
import {Plugin, PLUGIN_OPTIONS, PluginOptions} from '../plugins';

const PROJECT_FILES = ['first.ts', 'second.ts'];

const UNSET_PLUGIN = 'unset-plugin';
const EDITOR_PLUGIN = 'editor-plugin';
const PROJECT_PLUGIN = 'project-plugin';

const UNSET_ENTRY = 'unset-entry';
const EDITOR_ENTRY = 'editor-entry';
const PROJECT_ENTRY = 'project-entry';
const ENTRY_POINTS = [UNSET_ENTRY, EDITOR_ENTRY, PROJECT_ENTRY];

function canvasCommonsPlugin(name: string, options: PluginOptions): Plugin {
  return {name, [PLUGIN_OPTIONS]: options};
}

function projectConfig(root: string, buildForEditor: boolean): InlineConfig {
  return {
    configFile: false,
    root,
    logLevel: 'silent',
    plugins: [
      canvasCommons({
        project: PROJECT_FILES.map(file => path.posix.join(root, file)),
        editor: path.resolve(root, 'editor/main.js'),
        buildForEditor,
      }),
      canvasCommonsPlugin(UNSET_PLUGIN, {entryPoint: UNSET_ENTRY}),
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

async function buildProjects(
  root: string,
  buildForEditor: boolean,
): Promise<string> {
  const result = await build({
    ...projectConfig(root, buildForEditor),
    build: {
      write: false,
      minify: false,
      rollupOptions: {external: id => !id.includes('?project')},
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap(output => ('output' in output ? output.output : []))
    .map(chunk => (chunk.type === 'chunk' ? chunk.code : ''))
    .join('\n');
}

async function serveProject(root: string) {
  const server = await createServer({
    ...projectConfig(root, false),
    server: {middlewareMode: true, ws: false},
  });
  try {
    const result = await server.pluginContainer.load(
      path.posix.join(root, PROJECT_FILES[0]) + '?project',
    );
    return typeof result === 'string' ? result : (result?.code ?? '');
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
  const root = fs
    .mkdtempSync(path.join('node_modules', '.projects-test-'))
    .split(path.sep)
    .join(path.posix.sep);

  beforeAll(() => {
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
    const code = await serveProject(root);

    expect(importedEntryPoints(code)).toEqual(ENTRY_POINTS);
  });

  it('loads every entry point in a build for the editor', async () => {
    const code = await buildProjects(root, true);

    expect(new Set(importedEntryPoints(code))).toEqual(new Set(ENTRY_POINTS));
  });

  it('loads only project entry points in a production build', async () => {
    const code = await buildProjects(root, false);

    expect(new Set(importedEntryPoints(code))).toEqual(
      new Set([PROJECT_ENTRY]),
    );
  });
});
