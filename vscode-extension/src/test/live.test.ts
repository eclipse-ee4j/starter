/**
 * Checks against the real https://start.jakarta.ee. These tests are skipped
 * unless STARTER_LIVE_TESTS is set (npm run test:live), so the regular build
 * does not depend on, or load, the hosted service.
 *
 * - The compatibility rules in options.ts must offer exactly what the hosted
 *   starter offers. The test walks the starter's form like the web UI does.
 * - A real project can be generated and extracted.
 */

import * as assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    JAKARTA_VERSIONS,
    JAVA_VERSIONS,
    JakartaVersion,
    JavaVersion,
    PROFILES,
    Profile,
    RUNTIMES,
    Runtime,
    javaAvailability,
    profileAvailability,
    runtimeAvailability,
} from '../options';
import { StarterServiceClient, StarterForm, serviceJakartaVersion } from '../generators/starterService';
import { readZip } from '../zip';

const live = Boolean(process.env.STARTER_LIVE_TESTS);
const baseUrl = process.env.STARTER_SERVICE_URL ?? 'https://start.jakarta.ee';
const userAgent = 'StarterForJakartaEE-VSCode/test';

/** Exposes the client's form steps to walk the option tree. */
class Walker extends StarterServiceClient {
    open(): Promise<StarterForm> {
        return this.load();
    }

    step(form: StarterForm, source: string, parameter: string, value: string): Promise<StarterForm> {
        return this.change(form, source, parameter, value);
    }
}

const enabled = (field: StarterForm['profile']) =>
    (field?.options ?? []).filter((option) => !option.disabled && option.value !== '' && option.value !== '0' && option.value !== '0.0')
        .map((option) => option.value).sort();

describe('start.jakarta.ee', { skip: !live && 'set STARTER_LIVE_TESTS=1 to run' }, () => {
    test('offers exactly the combinations the extension offers', { timeout: 600_000 }, async () => {
        const walker = new Walker({ baseUrl, userAgent });
        const start = await walker.open();
        const mismatches: string[] = [];
        const expect = (where: string, actual: string[], expected: string[]) => {
            if (JSON.stringify(actual) !== JSON.stringify([...expected].sort())) {
                mismatches.push(`${where}: service offers [${actual}], extension offers [${[...expected].sort()}]`);
            }
        };

        // Faces keeps the view state on the client, so every branch can continue from a saved form.
        for (const { value: ee } of JAKARTA_VERSIONS) {
            const afterVersion = await walker.step(start, start.jakartaVersion!.id, `${start.jakartaVersion!.id}_input`, serviceJakartaVersion(ee));
            expect(`EE ${ee}`, enabled(afterVersion.profile),
                PROFILES.map((p) => p.value).filter((p) => profileAvailability(ee, p).available));

            for (const profile of enabled(afterVersion.profile) as Profile[]) {
                const afterProfile = await walker.step(afterVersion, afterVersion.profile!.id, `${afterVersion.profile!.id}_input`, profile);
                expect(`EE ${ee} ${profile}`, enabled(afterProfile.javaVersion),
                    JAVA_VERSIONS.map((j) => j.value).filter((j) => javaAvailability(ee, j).available));

                for (const java of enabled(afterProfile.javaVersion) as JavaVersion[]) {
                    const afterJava = await walker.step(afterProfile, afterProfile.javaVersion!.id, `${afterProfile.javaVersion!.id}_input`, java);
                    const expectedRuntimes = (docker: boolean) => RUNTIMES.map((r) => r.value)
                        .filter((r) => runtimeAvailability({ jakartaVersion: ee as JakartaVersion, profile, javaVersion: java, docker }, r as Runtime).available);
                    expect(`EE ${ee} ${profile} SE ${java}`, enabled(afterJava.runtime), expectedRuntimes(false));

                    const withDocker = await walker.step(afterJava, afterJava.docker!, afterJava.docker!, 'true');
                    expect(`EE ${ee} ${profile} SE ${java} Docker`, enabled(withDocker.runtime), expectedRuntimes(true));
                }
            }
        }
        assert.deepEqual(mismatches, []);
    });

    test('generates a project', { timeout: 120_000 }, async () => {
        const client = new StarterServiceClient({ baseUrl, userAgent });
        const archive = await client.generate({
            jakartaVersion: '11',
            profile: 'web',
            javaVersion: '21',
            runtime: 'open-liberty',
            docker: true,
            groupId: 'com.example',
            artifactId: 'live-test',
        });
        const names = readZip(archive).map((entry) => entry.name);
        for (const expected of ['live-test/pom.xml', 'live-test/mvnw', 'live-test/Dockerfile', 'live-test/src/main/liberty/config/server.xml']) {
            assert.ok(names.includes(expected), `missing ${expected} in ${names.join(', ')}`);
        }
    });
});
