import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../../../config.ts';
import { SHA256 } from '../../../../shared/themePackage/bundle.ts';
import { hashThemeAsset } from '../../files/themePicture.ts';

const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
export const themeWorkDir = (config: Pick<Config, 'dbPath'>) => path.join(path.dirname(config.dbPath), 'theme-work');

export function buildDir(config: Config, id: string): string {
  if (!ID.test(id)) throw new Error('Invalid build id');
  return path.join(themeWorkDir(config), id);
}

function filePath(config: Config, id: string, file: string) {
  if (!ID.test(file)) throw new Error('Invalid picture file key');
  return path.join(buildDir(config, id), `${file}.webp`);
}

export function pictureExists(config: Config, id: string, file: string | null): boolean {
  return !!file && !!fs.statSync(filePath(config, id, file), { throwIfNoEntry: false })?.isFile();
}

export function readWorkPicture(config: Config, id: string, file: string): Buffer | null {
  try {
    return fs.readFileSync(filePath(config, id, file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function storedPicture(config: Config, id: string, row: { file: string | null; sha: string | null }): Buffer | null {
  if (!row.file || !row.sha || !SHA256.test(row.sha)) return null;
  const bytes = readWorkPicture(config, id, row.file);
  return bytes && hashThemeAsset(bytes) === row.sha ? bytes : null;
}

export function writePicture(config: Config, id: string, file: string, bytes: Buffer) {
  fs.mkdirSync(buildDir(config, id), { recursive: true });
  fs.writeFileSync(filePath(config, id, file), bytes, { flag: 'wx', flush: true });
}

export function removePicture(config: Config, id: string, file: string) {
  fs.rmSync(filePath(config, id, file), { force: true });
}

export function removeOrphanPictures(config: Config, id: string, liveFiles: Set<string>) {
  for (const file of fs.readdirSync(buildDir(config, id), { withFileTypes: true })) {
    const key = file.name.slice(0, -5);
    if (file.isFile() && file.name.endsWith('.webp') && ID.test(key) && !liveFiles.has(key)) removePicture(config, id, key);
  }
}

export function removeBuildDir(config: Config, id: string) {
  fs.rmSync(buildDir(config, id), { recursive: true, force: true });
}

/** Ignore files unrelated to this feature, even if present under theme-work. */
export function workDirs(config: Config) {
  try {
    return fs.readdirSync(themeWorkDir(config), { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => d.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
