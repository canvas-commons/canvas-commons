import {
  createSystem,
  createVirtualTypeScriptEnvironment,
} from '@typescript/vfs';
import ts from 'typescript';
import type {TsDiagnostic} from './ts-protocol';

/**
 * The part of a type pack a language service reads.
 */
export interface FetchedTypePack {
  tsVersion: string;
  compilerOptions: ts.CompilerOptions;
  files: {path: string; text: string}[];
  rootPaths: string[];
  ambientPaths: string[];
}

export type TypePackEnvironment = ReturnType<
  typeof createVirtualTypeScriptEnvironment
>;

/** Stand a language service up on a type pack. */
export function createTypePackEnvironment(
  pack: FetchedTypePack,
): TypePackEnvironment {
  if (pack.tsVersion !== ts.version) {
    throw new Error(
      `Type pack was built with typescript@${pack.tsVersion}, ` +
        `but this runtime bundles typescript@${ts.version}.`,
    );
  }

  const fsMap = new Map<string, string>();
  for (const file of pack.files) fsMap.set(file.path, file.text);

  const environment = createVirtualTypeScriptEnvironment(
    createSystem(fsMap),
    [],
    ts,
    pack.compilerOptions,
  );
  for (const path of [...pack.rootPaths, ...pack.ambientPaths]) {
    const text = fsMap.get(path);
    if (text !== undefined) environment.createFile(path, text);
  }
  return environment;
}

/** Collect the syntactic and semantic diagnostics the editor shows for a file. */
export function fileDiagnostics(
  environment: TypePackEnvironment,
  fileName: string,
): TsDiagnostic[] {
  const service = environment.languageService;
  return [
    ...service.getSyntacticDiagnostics(fileName),
    ...service.getSemanticDiagnostics(fileName),
  ].map(diagnostic => ({
    from: diagnostic.start ?? 0,
    to: (diagnostic.start ?? 0) + (diagnostic.length ?? 0),
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    code: diagnostic.code,
  }));
}
