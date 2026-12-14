import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GymDatabase } from '../../src/db/client';
import { seedSystemData } from '../../src/db/seed';

export interface TestDatabaseHandle {
  db: GymDatabase;
  dir: string;
  cleanup: () => void;
}

const migrationsDir = path.resolve(process.cwd(), 'migrations');

export function createTestDatabase(options: { seed?: boolean; inMemory?: boolean } = {}): TestDatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-isolated-test-'));
  if (process.env['GYM_DATA_DIR'] && dir.startsWith(path.resolve(process.env['GYM_DATA_DIR']))) {
    throw new Error('Refusing to create test DB inside configured user data directory.');
  }
  const dbPath = options.inMemory ? ':memory:' : path.join(dir, 'test.sqlite');
  const db = new GymDatabase({ dbPath, migrationsDir, autoMigrate: true, appVersion: '1.0.0-test' });
  if (options.seed !== false) db.tx((tx) => seedSystemData(tx));
  return {
    db,
    dir,
    cleanup: () => {
      try {
        db.close();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
