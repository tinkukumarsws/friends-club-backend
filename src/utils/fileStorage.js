import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

/**
 * Uploaded files on the server's disk, under UPLOAD_DIR. The database keeps each file's path
 * relative to that folder ("bills/2026/12/70705-HD-1765790000000.jpg"), so the folder can move
 * (change UPLOAD_DIR) without touching the data.
 */
export const uploadRoot = path.resolve(env.UPLOAD_DIR);

/** Absolute path of a stored file. Refuses a path that would leave UPLOAD_DIR. */
export function storedPath(relPath) {
  const abs = path.resolve(uploadRoot, relPath);
  if (abs !== uploadRoot && !abs.startsWith(uploadRoot + path.sep)) throw new Error(`Bad upload path: ${relPath}`);
  return abs;
}

/** Write a file (its folders are made as needed). `relPath` uses "/" whatever the OS. */
export async function saveFile(relPath, data) {
  const abs = storedPath(relPath);
  await mkdir(path.dirname(abs), { recursive: true });
  // 'wx': never overwrite an existing file.
  await writeFile(abs, data, { flag: 'wx' });
  return abs;
}

/** Delete a stored file; a file that's already gone is fine. */
export async function removeFile(relPath) {
  if (!relPath) return;
  await rm(storedPath(relPath), { force: true });
}

/** Whether a stored file is on disk. */
export async function fileExists(relPath) {
  try {
    return (await stat(storedPath(relPath))).isFile();
  } catch {
    return false;
  }
}
