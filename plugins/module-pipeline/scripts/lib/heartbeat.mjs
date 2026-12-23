// Worker thread of withLock (state.mjs): touches the lock file while its holder
// is busy in synchronous git calls, and only as long as the lock is still its own.
import fs from 'node:fs';
import { workerData } from 'node:worker_threads';

const { lockPath, holderId, beatMs } = workerData;

setInterval(() => {
  try {
    if (JSON.parse(fs.readFileSync(lockPath, 'utf8')).holderId === holderId) {
      const now = new Date();
      fs.utimesSync(lockPath, now, now);
    }
  } catch {
    // The lock is being written or is gone; the next beat looks again.
  }
}, beatMs);
