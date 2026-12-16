import {useThread} from '../utils/useThread';
import {DependencyContext} from './DependencyContext';
import {SignalWriter} from './SignalWriter';

export class DeferredEffectContext extends DependencyContext {
  private readonly unsubscribe;
  public constructor(private readonly callback: () => void) {
    super();
    this.unsubscribe = useThread().onDeferred.subscribe(this.update);
    this.markDirty();
  }

  private update = () => {
    if (this.event.isRaised()) {
      this.clearDependencies();
      this.startCollecting();
      SignalWriter.detach(this.callback);
      this.finishCollecting();
      this.event.reset();
    }
  };

  public dispose() {
    super.dispose();
    this.unsubscribe();
  }
}
