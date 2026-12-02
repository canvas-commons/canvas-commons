import type {LogPayload} from '../app/Logger';
import {LogLevel} from '../app/Logger';
import experimentalFeatures from './__logs__/experimental-features';

export function experimentalLog(message: string, remarks?: string): LogPayload {
  return {
    level: LogLevel.Error,
    message,
    remarks: (remarks ?? '') + experimentalFeatures,
  };
}
