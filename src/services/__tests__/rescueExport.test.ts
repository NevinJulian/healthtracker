jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///document/',
  cacheDirectory: 'file:///cache/',
  getInfoAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('../../db/database', () => ({ getDatabase: jest.fn() }));

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getDatabase } from '../../db/database';
import { clearRescueCopies, exportRawDatabase, hasRescueWal } from '../rescueExport';

const getInfo = FileSystem.getInfoAsync as jest.Mock;
const copy = FileSystem.copyAsync as jest.Mock;
const del = FileSystem.deleteAsync as jest.Mock;
const share = Sharing.shareAsync as jest.Mock;

const DB = 'file:///document/SQLite/healthtracker.db';
const WAL = `${DB}-wal`;
const openDb = getDatabase as jest.Mock;
const checkpoint = jest.fn();

function present(...uris: string[]) {
  getInfo.mockImplementation((uri: string) =>
    Promise.resolve({ exists: uris.includes(uri), isDirectory: false, size: 4096 }),
  );
}

function walOfSize(size: number) {
  getInfo.mockImplementation(() => Promise.resolve({ exists: true, isDirectory: false, size }));
}

beforeEach(() => {
  jest.clearAllMocks();
  copy.mockResolvedValue(undefined);
  share.mockResolvedValue(undefined);
  del.mockResolvedValue(undefined);
  checkpoint.mockReset().mockResolvedValue({ busy: 0, log: 0, checkpointed: 0 });
  openDb.mockReset().mockReturnValue({ getFirstAsync: checkpoint });
});

describe('exportRawDatabase', () => {
  it('shares the db then the wal when both exist', async () => {
    present(DB, WAL);
    await exportRawDatabase();
    expect(copy).toHaveBeenCalledWith({ from: DB, to: 'file:///cache/healthtracker.db' });
    expect(copy).toHaveBeenCalledWith({ from: WAL, to: 'file:///cache/healthtracker.db-wal' });
    expect(share).toHaveBeenCalledTimes(2);
    expect(share.mock.calls[0][0]).toBe('file:///cache/healthtracker.db');
    expect(share.mock.calls[1][0]).toBe('file:///cache/healthtracker.db-wal');
  });

  it('shares only the db when there is no wal', async () => {
    present(DB);
    await exportRawDatabase();
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0]).toBe('file:///cache/healthtracker.db');
  });

  it('rejects when the db file is missing', async () => {
    present();
    await expect(exportRawDatabase()).rejects.toThrow(/database file/i);
    expect(share).not.toHaveBeenCalled();
  });

  it('rejects when copying fails', async () => {
    present(DB);
    copy.mockRejectedValueOnce(new Error('disk full'));
    await expect(exportRawDatabase()).rejects.toThrow('disk full');
    expect(share).not.toHaveBeenCalled();
  });

  it('rejects when sharing fails', async () => {
    present(DB, WAL);
    share.mockRejectedValueOnce(new Error('no share target'));
    await expect(exportRawDatabase()).rejects.toThrow('no share target');
  });

  it('never deletes the cache copies', async () => {
    present(DB, WAL);
    await exportRawDatabase();
    expect(del).not.toHaveBeenCalled();
  });

  it('checkpoint ok shares only the db', async () => {
    walOfSize(0);
    const onTwoFiles = jest.fn();
    await exportRawDatabase(onTwoFiles);
    expect(checkpoint).toHaveBeenCalledWith('PRAGMA wal_checkpoint(TRUNCATE)');
    expect(share.mock.calls.map(([uri]) => uri)).toEqual(['file:///cache/healthtracker.db']);
    expect(onTwoFiles).not.toHaveBeenCalled();
  });

  it('shares only the db when the checkpoint removed the wal', async () => {
    present(DB);
    const onTwoFiles = jest.fn();
    await exportRawDatabase(onTwoFiles);
    expect(share).toHaveBeenCalledTimes(1);
    expect(onTwoFiles).not.toHaveBeenCalled();
  });

  it('runs the checkpoint before the first copy', async () => {
    walOfSize(0);
    await exportRawDatabase();
    expect(checkpoint.mock.invocationCallOrder[0]).toBeLessThan(copy.mock.invocationCallOrder[0]);
  });

  it.each([
    ['the checkpoint rejects', () => checkpoint.mockRejectedValue(new Error('malformed')), 0],
    ['the checkpoint throws', () => checkpoint.mockImplementation(() => { throw new Error('closed'); }), 0],
    ['the checkpoint is busy', () => checkpoint.mockResolvedValue({ busy: 1 }), 0],
    ['the checkpoint returns no row', () => checkpoint.mockResolvedValue(null), 0],
    ['no connection is open', () => openDb.mockImplementation(() => { throw new Error('not initialised'); }), 0],
    ['the wal still has data', () => {}, 4096],
  ])('shares both files when %s', async (_name, arrange, size) => {
    walOfSize(size);
    arrange();
    const onTwoFiles = jest.fn();
    await exportRawDatabase(onTwoFiles);
    expect(share.mock.calls.map(([uri]) => uri)).toEqual([
      'file:///cache/healthtracker.db',
      'file:///cache/healthtracker.db-wal',
    ]);
    expect(onTwoFiles).toHaveBeenCalledTimes(1);
  });

  it('copies both files and reports two files before the first share', async () => {
    present(DB, WAL);
    const onTwoFiles = jest.fn();
    await exportRawDatabase(onTwoFiles);
    const firstShare = share.mock.invocationCallOrder[0];
    expect(copy.mock.invocationCallOrder[1]).toBeLessThan(firstShare);
    expect(onTwoFiles.mock.invocationCallOrder[0]).toBeLessThan(firstShare);
  });

  it('rejected first share still shares the wal', async () => {
    present(DB, WAL);
    share.mockRejectedValueOnce(new Error('no share target'));
    await expect(exportRawDatabase()).rejects.toThrow('no share target');
    expect(share).toHaveBeenCalledTimes(2);
    expect(share.mock.calls[1][0]).toBe('file:///cache/healthtracker.db-wal');
  });

  it('rejects with the first error when both shares fail', async () => {
    present(DB, WAL);
    share.mockRejectedValueOnce(new Error('first')).mockRejectedValueOnce(new Error('second'));
    await expect(exportRawDatabase()).rejects.toThrow('first');
    expect(share).toHaveBeenCalledTimes(2);
  });

  it('still shares the db when copying the wal fails', async () => {
    present(DB, WAL);
    copy.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('disk full'));
    const onTwoFiles = jest.fn();
    await expect(exportRawDatabase(onTwoFiles)).rejects.toThrow('disk full');
    expect(share.mock.calls.map(([uri]) => uri)).toEqual(['file:///cache/healthtracker.db']);
    expect(onTwoFiles).not.toHaveBeenCalled();
  });
});

describe('clearRescueCopies', () => {
  it('deletes both cache copies idempotently', async () => {
    await clearRescueCopies();
    expect(del).toHaveBeenCalledTimes(2);
    expect(del).toHaveBeenCalledWith('file:///cache/healthtracker.db', { idempotent: true });
    expect(del).toHaveBeenCalledWith('file:///cache/healthtracker.db-wal', { idempotent: true });
  });
});

describe('hasRescueWal', () => {
  it('is true when the wal file exists', async () => {
    present(DB, WAL);
    expect(await hasRescueWal()).toBe(true);
  });

  it('is false when there is no wal file', async () => {
    present(DB);
    expect(await hasRescueWal()).toBe(false);
  });
});
