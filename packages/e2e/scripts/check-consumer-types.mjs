#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const e2eDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = resolve(e2eDir, '..');
const tsc = resolve(packagesDir, '../node_modules/typescript/bin/tsc');
// pnpm and npm are .cmd files on Windows, which Node starts only through a shell.
const exec = (command, args, options) =>
  execFileSync(command, args, {
    ...options,
    shell: process.platform === 'win32',
  });

const publishedPackages = readdirSync(packagesDir)
  .map(name => join(packagesDir, name))
  .filter(dir => existsSync(join(dir, 'package.json')))
  .filter(dir => {
    const manifest = JSON.parse(
      readFileSync(join(dir, 'package.json'), 'utf8'),
    );
    return !manifest.private && manifest.types;
  });

const work = mkdtempSync(join(tmpdir(), 'consumer-types-'));
try {
  // The workspace hoists dev dependencies, so only a project outside it sees
  // the dependencies a user gets.
  const tarballs = Object.fromEntries(
    publishedPackages.map(dir => {
      const {name, filename} = JSON.parse(
        exec('pnpm', ['pack', '--json', '--pack-destination', work], {
          cwd: dir,
        }),
      );
      return [name, pathToFileURL(filename).href];
    }),
  );

  const project = join(work, 'project');
  cpSync(join(e2eDir, 'consumer-types'), project, {recursive: true});
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: tarballs,
      overrides: tarballs,
    }),
  );
  const run = (command, args) =>
    exec(command, args, {cwd: project, stdio: 'inherit'});
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts']);
  run('node', [tsc, '-p', project]);
} finally {
  rmSync(work, {recursive: true, force: true});
}
