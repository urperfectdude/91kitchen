// Things that happened, for the notifications to act on. Emitted after the database change is committed.
import { EventEmitter } from 'node:events';
export const events = new EventEmitter();
// From inside a transaction: runs once it has committed, since transactions here are synchronous.
export const after = (name, ...args) => setImmediate(() => events.emit(name, ...args));
