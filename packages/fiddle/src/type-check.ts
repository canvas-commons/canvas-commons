import {buildFiddleTypePack} from './build-vendor';
import {
  createTypePackEnvironment,
  fileDiagnostics,
  type FetchedTypePack,
} from './ts-environment';
import type {TsDiagnostic} from './ts-protocol';

const CHECKED_FILE = '/fiddles/check/index.tsx';

/**
 * Create a checker that reports the diagnostics the fiddle editor shows. The
 * type pack takes seconds to build, so reuse one checker.
 */
export function createFiddleTypeChecker(
  pack: FetchedTypePack = buildFiddleTypePack(),
): (source: string) => TsDiagnostic[] {
  const environment = createTypePackEnvironment(pack);
  return source => {
    if (source === '') return [];
    if (environment.getSourceFile(CHECKED_FILE)) {
      environment.updateFile(CHECKED_FILE, source);
    } else {
      environment.createFile(CHECKED_FILE, source);
    }
    return fileDiagnostics(environment, CHECKED_FILE);
  };
}
