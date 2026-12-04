import type {Thread} from './Thread';

export interface Promisable<T> {
  toPromise(): Promise<T>;
}

export function isPromisable(value: any): value is Promisable<any> {
  return (
    value &&
    (typeof value === 'object' || typeof value === 'function') &&
    'toPromise' in value
  );
}

/**
 * The main generator type produced by all generator functions in Canvas Commons.
 *
 * @example
 * Yielded values can be used to control the flow of animation:
 *
 * Progress to the next frame:
 * ```ts
 * yield;
 * ```
 *
 * Run another generator synchronously:
 * ```ts
 * yield* generatorFunction();
 * ```
 *
 * Run another generator concurrently:
 * ```ts
 * const task = yield generatorFunction();
 * ```
 *
 * Await a Promise:
 * ```ts
 * const result = yield asyncFunction();
 * ```
 */
export type ThreadGenerator<TReturn = void> = Generator<
  ThreadGenerator | Promise<any> | Promisable<any> | void,
  TReturn,
  Thread | any
>;

/**
 * Check if the given value is a {@link ThreadGenerator}.
 *
 * @param value - A possible thread {@link ThreadGenerator}.
 */
export function isThreadGenerator(value: unknown): value is ThreadGenerator {
  return (
    value !== null &&
    typeof value === 'object' &&
    Symbol.iterator in value &&
    'next' in value
  );
}
