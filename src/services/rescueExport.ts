import {
  cacheDirectory,
  copyAsync,
  deleteAsync,
  documentDirectory,
  getInfoAsync,
} from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getDatabase } from '../db/database';

const DB_FILE = 'healthtracker.db';
const WAL_FILE = `${DB_FILE}-wal`;
const MIME_TYPE = 'application/octet-stream';

async function copyToCache(name: string): Promise<void> {
  await copyAsync({ from: `${documentDirectory}SQLite/${name}`, to: `${cacheDirectory}${name}` });
}

async function shareCopy(name: string): Promise<void> {
  await Sharing.shareAsync(`${cacheDirectory}${name}`, {
    mimeType: MIME_TYPE,
    dialogTitle: `Save ${name}`,
  });
}

export async function hasRescueWal(): Promise<boolean> {
  const wal = await getInfoAsync(`${documentDirectory}SQLite/${WAL_FILE}`);
  return wal.exists;
}

export async function clearRescueCopies(): Promise<void> {
  await Promise.all(
    [DB_FILE, WAL_FILE].map((name) =>
      deleteAsync(`${cacheDirectory}${name}`, { idempotent: true }),
    ),
  );
}

// The database may be closed or broken here, so a failure only means "share both files".
async function checkpointWal(): Promise<boolean> {
  try {
    const row = await getDatabase().getFirstAsync<{ busy: number }>(
      'PRAGMA wal_checkpoint(TRUNCATE)',
    );
    return row?.busy === 0;
  } catch {
    return false;
  }
}

export async function exportRawDatabase(onTwoFiles?: () => void): Promise<void> {
  const db = await getInfoAsync(`${documentDirectory}SQLite/${DB_FILE}`);
  if (!db.exists) {
    throw new Error('The database file was not found on this device.');
  }
  const checkpointed = await checkpointWal();
  const wal = await getInfoAsync(`${documentDirectory}SQLite/${WAL_FILE}`);
  const twoFiles = wal.exists && !(checkpointed && wal.size === 0);

  // Both copies are taken before the first share sheet, so nothing runs between them.
  await copyToCache(DB_FILE);
  if (!twoFiles) return shareCopy(DB_FILE);
  try {
    await copyToCache(WAL_FILE);
  } catch (err) {
    await shareCopy(DB_FILE).catch(() => {});
    throw err;
  }

  onTwoFiles?.();
  try {
    await shareCopy(DB_FILE);
  } catch (err) {
    await shareCopy(WAL_FILE).catch(() => {});
    throw err;
  }
  await shareCopy(WAL_FILE);
}
