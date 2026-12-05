import * as assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { GeneratorSettings, ProjectExistsError, generateProject } from '../generators/generate';
import { MavenError, archetypeArguments, summarizeFailure } from '../generators/maven';
import { ProjectOptions } from '../options';

const project: ProjectOptions = {
    jakartaVersion: '9.1',
    profile: 'web',
    javaVersion: '11',
    runtime: 'tomee',
    docker: true,
    groupId: 'com.example',
    artifactId: 'demo',
};

describe('archetypeArguments', () => {
    test('passes every option to the archetype in batch mode', () => {
        const args = archetypeArguments(project, { archetypeVersion: '2.9.0', outputDirectory: '/tmp/out' });
        assert.ok(args.includes('--batch-mode'));
        assert.ok(args.includes('archetype:generate'));
        for (const expected of [
            '-DarchetypeGroupId=org.eclipse.starter',
            '-DarchetypeArtifactId=jakarta-starter',
            '-DarchetypeVersion=2.9.0',
            '-DinteractiveMode=false',
            '-DjakartaVersion=9.1',
            '-Dprofile=web',
            '-DjavaVersion=11',
            '-Druntime=tomee',
            '-Ddocker=yes',
            '-DgroupId=com.example',
            '-Dpackage=com.example',
            '-DartifactId=demo',
            '-DoutputDirectory=/tmp/out',
        ]) {
            assert.ok(args.includes(expected), `missing ${expected}`);
        }
    });
});

describe('summarizeFailure', () => {
    test('explains an archetype plugin that cannot run on the JDK', () => {
        const summary = summarizeFailure([
            '[INFO] BUILD FAILURE',
            'Exception in thread "main" BUG! exception in phase \'semantic analysis\' in source unit \'Script1.groovy\' Unsupported class file major version 71',
        ], 1);
        assert.match(summary, /cannot run on Java 27/);
        assert.match(summary, /starterForJakartaEE\.maven\.javaHome/);
    });

    test('prefers the first Maven error', () => {
        assert.equal(summarizeFailure(['[INFO] x', '[ERROR] ', '[ERROR] Failed, WildFly does not support Jakarta EE 11', '[ERROR] more'], 1),
            'Failed, WildFly does not support Jakarta EE 11');
        assert.equal(summarizeFailure(['[INFO] x'], 3), 'Maven exited with code 3');
    });
});

describe('generateProject with Maven', { skip: process.platform === 'win32' && 'uses a shell script as Maven' }, () => {
    let directory: string;
    let fakeMaven: string;
    let failingMaven: string;

    before(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'generate-test-'));
        // Stands in for mvn: creates the project in -DoutputDirectory, like the archetype.
        fakeMaven = path.join(directory, 'fake-mvn');
        await fs.writeFile(fakeMaven, [
            '#!/bin/sh',
            'for arg in "$@"; do',
            '  case "$arg" in',
            '    -DoutputDirectory=*) out="${arg#-DoutputDirectory=}" ;;',
            '    -DartifactId=*) artifact="${arg#-DartifactId=}" ;;',
            '  esac',
            'done',
            'echo "[INFO] Generating $artifact"',
            'mkdir -p "$out/$artifact"',
            'echo "<project/>" > "$out/$artifact/pom.xml"',
            'echo "#!/bin/sh" > "$out/$artifact/mvnw"',
            'chmod 644 "$out/$artifact/mvnw"',
            '',
        ].join('\n'), { mode: 0o755 });
        failingMaven = path.join(directory, 'failing-mvn');
        await fs.writeFile(failingMaven, '#!/bin/sh\necho "[ERROR] Failed, TomEE only supports the Web Profile"\nexit 1\n', { mode: 0o755 });
    });
    after(() => fs.rm(directory, { recursive: true, force: true }));

    const settings = (executable: string): GeneratorSettings => ({
        generator: 'maven',
        serviceUrl: 'https://start.jakarta.ee',
        userAgent: 'test',
        mavenExecutable: executable,
        archetypeVersion: '2.9.0',
    });

    test('creates the project in the parent folder and makes mvnw executable', async () => {
        const parent = path.join(directory, 'projects');
        const log: string[] = [];
        const created = await generateProject(project, parent, settings(fakeMaven), (line) => log.push(line));
        assert.equal(created, path.join(parent, 'demo'));
        assert.equal(await fs.readFile(path.join(created, 'pom.xml'), 'utf8'), '<project/>\n');
        assert.equal((await fs.stat(path.join(created, 'mvnw'))).mode & 0o111, 0o111);
        assert.ok(log.includes('[INFO] Generating demo'));
    });

    test('refuses to overwrite an existing project', async () => {
        const parent = path.join(directory, 'projects');
        await assert.rejects(generateProject(project, parent, settings(fakeMaven), () => undefined), ProjectExistsError);
    });

    test('reports Maven errors and leaves nothing behind', async () => {
        const parent = path.join(directory, 'failing');
        await assert.rejects(
            generateProject(project, parent, settings(failingMaven), () => undefined),
            (error: Error) => error instanceof MavenError && error.message === 'Failed, TomEE only supports the Web Profile',
        );
        await assert.rejects(fs.access(path.join(parent, 'demo')));
    });

    test('reports a missing Maven installation', async () => {
        await assert.rejects(
            generateProject(project, path.join(directory, 'missing'), settings(path.join(directory, 'no-such-mvn')), () => undefined),
            (error: Error) => error instanceof MavenError && error.notFound,
        );
    });

    test('rejects invalid combinations before running anything', async () => {
        await assert.rejects(
            generateProject({ ...project, profile: 'full' }, directory, settings(failingMaven), () => undefined),
            /TomEE only supports the Web Profile/,
        );
    });
});
