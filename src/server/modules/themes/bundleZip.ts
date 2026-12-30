import { crc32 } from 'node:zlib';
import type { Readable } from 'node:stream';
import yauzl from 'yauzl';
import { BUNDLE_LIMITS } from '../../../shared/themePackage/bundle.ts';
import { BundleFault } from './bundleReport.ts';

const allowedName = /^(?:theme\.json|provenance\.json|assets\/[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*\.webp)$/u;

export async function readBundleZip(bytes: Buffer): Promise<Map<string, Buffer>> {
  if (bytes.length > BUNDLE_LIMITS.zip) throw new BundleFault('compressedSize');
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: false }, (e, z) => e ? reject(e) : resolve(z));
  });
  const files = new Map<string, Buffer>();
  const names = new Set<string>();
  let inflated = 0;
  try {
    if (zip.entryCount > BUNDLE_LIMITS.entries) throw new BundleFault('entryCount');
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry: yauzl.Entry) => {
        void (async () => {
          const { externalFileAttributes, uncompressedSize } = entry;
          // The format only has fixed ASCII names. Check the original bytes, without ZIP name aliases.
          const fileName = Buffer.isBuffer(entry.fileName) ? entry.fileName.toString('latin1') : entry.fileName;
          const mode = (externalFileAttributes >>> 16) & 0xf000;
          const directory = fileName === 'assets/' && uncompressedSize === 0 && (mode === 0 || mode === 0x4000);
          if (!directory && !allowedName.test(fileName)) throw new BundleFault('entryPath');
          if (!directory && ((mode !== 0 && mode !== 0x8000) || (externalFileAttributes & 0x10) !== 0)) throw new BundleFault('entryType');
          if (names.has(fileName)) throw new BundleFault('duplicate');
          if (entry.isEncrypted()) throw new BundleFault('encrypted');
          if (names.size >= BUNDLE_LIMITS.entries) throw new BundleFault('entryCount');
          if (uncompressedSize > BUNDLE_LIMITS.inflated - inflated) throw new BundleFault('inflatedSize');
          names.add(fileName);
          const stream = await new Promise<Readable>((ok, fail) => {
            zip.openReadStream(entry, (error, data) => {
              if (error) return fail(error);
              data.on('error', fail);
              ok(data);
            });
          });
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of stream as AsyncIterable<Buffer>) {
            inflated += chunk.length;
            size += chunk.length;
            if (inflated > BUNDLE_LIMITS.inflated) throw new BundleFault('inflatedSize');
            if (size > uncompressedSize) throw new BundleFault('entrySize');
            chunks.push(chunk);
          }
          if (size !== uncompressedSize) throw new BundleFault('entrySize');
          const data = Buffer.concat(chunks, size);
          if (crc32(data) !== entry.crc32) throw new BundleFault('checksum');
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
