import type {LogPayload} from '../app/Logger';

export function errorToLog(error: any): LogPayload {
  return {
    message: error.message,
    stack: error.stack,
    remarks: error.remarks,
  };
}
