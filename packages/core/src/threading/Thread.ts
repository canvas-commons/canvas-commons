import {EventDispatcher} from '../events/EventDispatcher';
import {noop} from '../flow/noop';
import {createSignal} from '../signals/createSignal';
import type {SignalWriter} from '../signals/SignalWriter';
import {useLogger} from '../utils/useScene';
import {endThread, isThreadRunning, startThread} from '../utils/useThread';
import reusedGenerator from './__logs__/reused-generator';
import {getTaskName, setTaskName} from './names';
import type {ThreadGenerator} from './ThreadGenerator';
import {isThreadGenerator} from './ThreadGenerator';

/**
 * A class representing an individual thread.
 *
 * @remarks
 * Thread is a wrapper for a generator that can be executed concurrently.
 *
 * Aside from the main thread, all threads need to have a parent.
 * If a parent finishes execution, all of its child threads are terminated.
 */
export class Thread {
  public get onDeferred() {
    return this.deferred.subscribable;
  }
  private deferred = new EventDispatcher<void>();

  public children: Thread[] = [];
  /**
   * The next value to be passed to the wrapped generator.
   */
  public value: unknown;

  /**
   * The current time of this thread.
   *
   * @remarks
   * Used by {@link flow.waitFor} and other time-based functions to properly
   * support durations shorter than one frame.
   */
  public readonly time = createSignal(0);

  /**
   * The fixed time of this thread.
   *
   * @remarks
   * Fixed time is a multiple of the frame duration. It can be used to account
   * for the difference between this thread's {@link time} and the time of the
   * current animation frame.
   */
  public get fixed() {
    return this.fixedTime;
  }

  /**
   * Check if this thread or any of its ancestors has been canceled.
   */
  public get canceled(): boolean {
    return this.isCanceled || (this.parent?.canceled ?? false);
  }

  public get paused(): boolean {
    return this.isPaused || (this.parent?.paused ?? false);
  }

  public get root(): Thread {
    return this.parent?.root ?? this;
  }

  public parent: Thread | null = null;
  /** @internal */
  public writer: SignalWriter | null = null;
  private isCanceled = false;
  private isPaused = false;
  private fixedTime = 0;
  private queue: ThreadGenerator[] = [];

  public constructor(
    /**
     * The generator wrapped by this thread.
     */
    public readonly runner: ThreadGenerator & {task?: Thread},
  ) {
    if (this.runner.task) {
      useLogger().error({
        message: `The generator "${getTaskName(
          this.runner,
        )}" is already being executed by another thread.`,
        remarks: reusedGenerator,
      });
      this.runner = noop();
    }
    this.runner.task = this;
  }

  /**
   * Progress the wrapped generator once.
   */
  public next() {
    if (this.paused) {
      return {
        value: null,
        done: false,
      };
    }

    startThread(this);
    const result = this.runner.next(this.value);
    endThread(this);
    this.value = null;
    return result;
  }

  /**
   * Prepare the thread for the next update cycle.
   *
   * @param dt - The delta time of the next cycle.
   */
  public update(dt: number) {
    if (!this.paused) {
      this.time(this.time() + dt);
      this.fixedTime += dt;
    }
    this.children = this.children.filter(child => !child.canceled);
  }

  public spawn(
    child: ThreadGenerator | (() => ThreadGenerator),
  ): ThreadGenerator {
    if (!isThreadGenerator(child)) {
      child = child();
    }
    this.queue.push(child);
    return child;
  }

  public add(child: Thread) {
    child.parent = this;
    child.isCanceled = false;
    child.time(this.time());
    child.fixedTime = this.fixedTime;
    this.children.push(child);

    setTaskName(child.runner, `unknown ${this.children.length}`);
  }

  public unspawn(task: ThreadGenerator): Thread | undefined {
    const index = this.queue.indexOf(task);
    if (index < 0) {
      return undefined;
    }
    this.queue.splice(index, 1);
    const thread = new Thread(task);
    thread.cancel();
    return thread;
  }

  public drain(callback: (task: ThreadGenerator) => void) {
    this.queue.forEach(callback);
    this.queue = [];
  }

  public cancel() {
    this.deferred.clear();
    for (const child of this.children) {
      child.cancel();
    }
    this.children = [];
    if (!isThreadRunning(this)) {
      this.close();
    }
    this.isCanceled = true;
    this.parent = null;
    this.drain(task => task.return());
  }

  private close() {
    startThread(this);
    try {
      let result = this.runner.return();
      if (!result.done) {
        useLogger().warn(
          `The task "${getTaskName(this.runner)}" yielded inside a finally block ` +
            'while being canceled. Cleanup after a cancel must be synchronous.',
        );
      }
      while (!result.done) {
        result = this.runner.return();
      }
    } finally {
      endThread(this);
    }
  }

  public pause(value: boolean) {
    this.isPaused = value;
  }

  public runDeferred() {
    startThread(this);
    try {
      this.deferred.dispatch();
    } finally {
      endThread(this);
    }
    if (this.isCanceled) {
      this.cancel();
    }
  }
}

export function findThread(task: ThreadGenerator): Thread | undefined {
  return 'task' in task && task.task instanceof Thread ? task.task : undefined;
}
