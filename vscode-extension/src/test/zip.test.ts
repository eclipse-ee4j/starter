import * as assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { extractZip, readZip } from '../zip';

interface Entry {
    name: string;
    data?: string;
    deflate?: boolean;
    mode?: number;
}

/** Writes a minimal zip archive, the way java.util.zip.ZipOutputStream does. */
function createZip(entries: Entry[]): Buffer {
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const entry of entries) {
        const name = Buffer.from(entry.name, 'utf8');
        const data = Buffer.from(entry.data ?? '', 'utf8');
        const stored = entry.deflate ? deflateRawSync(data) : data;

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x800, 6);
        local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
        local.writeUInt32LE(stored.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        locals.push(local, name, stored);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(entry.mode ? (3 << 8) | 20 : 20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x800, 8);
        central.writeUInt16LE(entry.deflate ? 8 : 0, 10);
        central.writeUInt32LE(stored.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(entry.mode ? (entry.mode << 16) >>> 0 : 0, 38);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, name);

        offset += local.length + name.length + stored.length;
    }
    const centralDirectory = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralDirectory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, centralDirectory, end]);
}

describe('zip', () => {
    test('reads stored and deflated entries', () => {
        const pom = '<project>'.repeat(100);
        const entries = readZip(createZip([
            { name: 'app/' },
            { name: 'app/pom.xml', data: pom, deflate: true },
            { name: 'app/README.md', data: '# Hello' },
        ]));
        assert.deepEqual(entries.map((entry) => entry.name), ['app/', 'app/pom.xml', 'app/README.md']);
        assert.equal(entries[0].directory, true);
        assert.equal(entries[1].data().toString(), pom);
        assert.equal(entries[2].data().toString(), '# Hello');
    });

    test('extracts into the destination and keeps unix permissions', async () => {
        const destination = await fs.mkdtemp(path.join(os.tmpdir(), 'zip-test-'));
        try {
            await extractZip(createZip([
                { name: 'app/' },
                { name: 'app/src/main/java/Hello.java', data: 'class Hello {}', deflate: true },
                { name: 'app/mvnw', data: '#!/bin/sh', mode: 0o755 },
            ]), destination);
            assert.equal(await fs.readFile(path.join(destination, 'app/src/main/java/Hello.java'), 'utf8'), 'class Hello {}');
            if (process.platform !== 'win32') {
                const { mode } = await fs.stat(path.join(destination, 'app/mvnw'));
                assert.equal(mode & 0o111, 0o111);
            }
        } finally {
            await fs.rm(destination, { recursive: true, force: true });
        }
    });

    test('rejects entries outside the destination', async () => {
        const destination = await fs.mkdtemp(path.join(os.tmpdir(), 'zip-test-'));
        try {
            await assert.rejects(
                extractZip(createZip([{ name: '../evil.txt', data: 'x' }]), destination),
                /outside the destination/,
            );
            await assert.rejects(fs.access(path.join(destination, '..', 'evil.txt')));
        } finally {
            await fs.rm(destination, { recursive: true, force: true });
        }
    });

    test('rejects data that is not a zip archive', () => {
        assert.throws(() => readZip(Buffer.from('<html>Service unavailable</html>'.padEnd(64))), /Invalid zip archive/);
    });
});
