// Import this first: it points storage at a throwaway folder so tests can never
// touch the real data/ directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bobby-test-'));
process.env.BOBBY_DATA_DIR = dir;

process.on('exit', () => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database open */ }
});
