/**
 * A small zip extractor for the archives produced by the starter (stored and
 * deflated entries, no encryption, no zip64). It avoids a runtime dependency.
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { inflateRawSync } from 'zlib';

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_DIRECTORY_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;

export interface ZipEntry {
    name: string;
    directory: boolean;
    /** Unix permission bits, when the archive records them. */
    mode?: number;
    data: () => Buffer;
}

export function readZip(archive: Buffer): ZipEntry[] {
    const end = findEndOfCentralDirectory(archive);
    const count = archive.readUInt16LE(end + 10);
    let offset = archive.readUInt32LE(end + 16);
    const entries: ZipEntry[] = [];

    for (let index = 0; index < count; index++) {
        if (archive.readUInt32LE(offset) !== CENTRAL_DIRECTORY_HEADER) {
            throw new Error('Invalid zip archive: corrupt central directory');
        }
        const flags = archive.readUInt16LE(offset + 8);
        const method = archive.readUInt16LE(offset + 10);
        const compressedSize = archive.readUInt32LE(offset + 20);
        const size = archive.readUInt32LE(offset + 24);
        const nameLength = archive.readUInt16LE(offset + 28);
        const extraLength = archive.readUInt16LE(offset + 30);
        const commentLength = archive.readUInt16LE(offset + 32);
        const madeBy = archive.readUInt16LE(offset + 4) >> 8;
        const externalAttributes = archive.readUInt32LE(offset + 38);
        const localHeader = archive.readUInt32LE(offset + 42);
        const name = archive.toString((flags & 0x800) ? 'utf8' : 'latin1', offset + 46, offset + 46 + nameLength);
        offset += 46 + nameLength + extraLength + commentLength;

        if (flags & 0x1) {
            throw new Error(`Encrypted zip entries are not supported: ${name}`);
        }
        const unixMode = madeBy === 3 ? (externalAttributes >>> 16) & 0o777 : 0;

        entries.push({
            name,
            directory: name.endsWith('/'),
            mode: unixMode || undefined,
            data: () => {
                if (archive.readUInt32LE(localHeader) !== LOCAL_FILE_HEADER) {
                    throw new Error(`Invalid zip archive: corrupt entry ${name}`);
                }
                const start = localHeader + 30 + archive.readUInt16LE(localHeader + 26) + archive.readUInt16LE(localHeader + 28);
                const raw = archive.subarray(start, start + compressedSize);
                let data: Buffer;
                if (method === 0) {
                    data = Buffer.from(raw);
                } else if (method === 8) {
                    data = inflateRawSync(raw);
                } else {
                    throw new Error(`Unsupported zip compression method ${method} for ${name}`);
                }
                if (data.length !== size) {
                    throw new Error(`Invalid zip archive: size mismatch for ${name}`);
                }
                return data;
            },
        });
    }
    return entries;
}

function findEndOfCentralDirectory(archive: Buffer): number {
    // The record is 22 bytes plus a comment of at most 65535 bytes at the end of the archive.
    const lowest = Math.max(0, archive.length - 22 - 0xffff);
    for (let offset = archive.length - 22; offset >= lowest; offset--) {
        if (archive.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY) {
            return offset;
        }
    }
    throw new Error('Invalid zip archive: no end of central directory record');
}

/**
 * Extracts the archive into the destination directory. Entries that would
 * end up outside the destination are rejected.
 */
export async function extractZip(archive: Buffer, destination: string): Promise<string[]> {
    const root = path.resolve(destination);
    const written: string[] = [];
    for (const entry of readZip(archive)) {
        const target = path.resolve(root, entry.name);
        if (target !== root && !target.startsWith(root + path.sep)) {
            throw new Error(`Refusing to extract an entry outside the destination: ${entry.name}`);
        }
        if (entry.directory) {
            await fs.mkdir(target, { recursive: true });
            continue;
        }
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, entry.data(), entry.mode ? { mode: entry.mode } : undefined);
        written.push(target);
    }
    return written;
}
