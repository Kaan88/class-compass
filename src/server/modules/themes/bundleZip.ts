import { crc32 } from 'node:zlib';
import type { Readable } from 'node:stream';
import yauzl from 'yauzl';
import { BUNDLE_LIMITS } from '../../../shared/themePackage/bundle.ts';

const allowedName = /^(?:theme\.json|provenance\.json|assets\/[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*\.webp)$/u;

export async function readBundleZip(bytes: Buffer): Promise<Map<string, Buffer>> {
  if (bytes.length > BUNDLE_LIMITS.zip) throw new Error('Archive size');
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true }, (e, z) => e ? reject(e) : resolve(z));
  });
  const files = new Map<string, Buffer>();
  const names = new Set<string>();
  let inflated = 0;
  try {
    if (zip.entryCount > BUNDLE_LIMITS.entries) throw new Error('Archive entry count');
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry: yauzl.Entry) => {
        void (async () => {
          const { fileName, externalFileAttributes, uncompressedSize } = entry;
          const mode = (externalFileAttributes >>> 16) & 0xf000;
          const directory = fileName === 'assets/' && uncompressedSize === 0 && (mode === 0 || mode === 0x4000);
          const regular = allowedName.test(fileName) && (mode === 0 || mode === 0x8000) && (externalFileAttributes & 0x10) === 0;
          if ((!regular && !directory) || names.has(fileName) || entry.isEncrypted() ||
              names.size >= BUNDLE_LIMITS.entries || uncompressedSize > BUNDLE_LIMITS.inflated - inflated) throw new Error('Archive entry');
          names.add(fileName);
          const stream = await new Promise<Readable>((ok, fail) => {
            zip.openReadStream(entry, (error, data) => {
              if (error) return fail(error);
              data.on('error', fail);
              ok(data);
            });
          });
          const chunks: Buffer[] = [];
          for await (const chunk of stream as AsyncIterable<Buffer>) {
            inflated += chunk.length;
            if (inflated > BUNDLE_LIMITS.inflated) throw new Error('Inflated size');
            chunks.push(chunk);
          }
          const data = Buffer.concat(chunks);
          if (crc32(data) !== entry.crc32) throw new Error('Archive checksum');
          if (directory && data.length) throw new Error('Archive directory payload');
          if (!directory) files.set(fileName, data);
          zip.readEntry();
        })().catch(reject);
      });
      zip.readEntry();
    });
    return files;
  } finally {
    zip.close();
  }
}

/** Deterministic stored ZIP: WebP is already compressed, and all names here are internal ASCII. */
export function writeBundleZip(entries: ReadonlyMap<string, Buffer>): Buffer {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const [name, bytes] of entries) {
    if (!allowedName.test(name)) throw new Error('Invalid bundle entry name');
    const filename = Buffer.from(name, 'ascii');
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(33, 12); // DOS date: 1980-01-01
    entry.writeUInt32LE(crc32(bytes), 14);
    entry.writeUInt32LE(bytes.length, 18);
    entry.writeUInt32LE(bytes.length, 22);
    entry.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    entry.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    local.push(entry, filename, bytes);
    directory.push(central, filename);
    offset += entry.length + filename.length + bytes.length;
    directorySize += central.length + filename.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...directory, end]);
}
