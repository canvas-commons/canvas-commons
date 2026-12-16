import {DependencyContext} from './DependencyContext';
import {SignalWriter} from './SignalWriter';

export class EffectContext extends DependencyContext {
  public constructor(private readonly callback: () => void) {
    super();
    this.event.subscribe(this.update);
    this.markDirty();
  }

  private update = () => {
    this.clearDependencies();
    this.startCollecting();
    SignalWriter.detach(this.callback);
    this.finishCollecting();
    this.event.reset();
  };
}
