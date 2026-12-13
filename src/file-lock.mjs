import fs from 'node:fs';

// Local, synchronous transactions only. Never steal a lock from a slow writer.
// Nested operations (e.g. first read during a transaction) reuse the same lock.
const owned = new Set();
const sleeper = new Int32Array(new SharedArrayBuffer(4));
export function withFileLock(file, run) {
  const lock = file + '.lock';
  if (owned.has(lock)) return run();
  const deadline = Date.now() + 3000;
  let fd;
  for (;;) {
    try {
      fd = fs.openSync(lock, 'wx', 0o600);
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) throw Error('Storage busy. Check owner before removing stale lock: ' + lock);
      Atomics.wait(sleeper, 0, 0, 15);
    }
  }
  try {
    fs.writeFileSync(fd, String(process.pid));
    owned.add(lock);
    return run();
  } finally {
    owned.delete(lock);
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}
