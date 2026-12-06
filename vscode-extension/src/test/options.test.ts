import * as assert from 'node:assert/strict';
import { describe as suite, test } from 'node:test';
import {
    JAKARTA_VERSIONS,
    JAVA_VERSIONS,
    PROFILES,
    ProjectOptions,
    RUNTIMES,
    describe,
    dockerAvailability,
    javaAvailability,
    profileAvailability,
    runtimeAvailability,
    validate,
} from '../options';

const base: ProjectOptions = {
    jakartaVersion: '11',
    profile: 'full',
    javaVersion: '21',
    runtime: 'none',
    docker: false,
    groupId: 'org.eclipse',
    artifactId: 'jakartaee-hello-world',
};

suite('options', () => {
    test('offers the same choices as the archetype', () => {
        assert.deepEqual(JAKARTA_VERSIONS.map((choice) => choice.value).sort(), ['10', '11', '8', '9', '9.1']);
        assert.deepEqual(PROFILES.map((choice) => choice.value).sort(), ['core', 'full', 'web']);
        assert.deepEqual(JAVA_VERSIONS.map((choice) => choice.value).sort(), ['11', '17', '21', '8']);
        assert.deepEqual(RUNTIMES.map((choice) => choice.value).sort(), ['glassfish', 'none', 'open-liberty', 'payara', 'tomee', 'wildfly']);
    });

    test('the Core Profile requires Jakarta EE 10 or later', () => {
        assert.equal(profileAvailability('9.1', 'core').available, false);
        assert.equal(profileAvailability('10', 'core').available, true);
        assert.equal(profileAvailability('8', 'web').available, true);
    });

    test('Java SE versions follow the Jakarta EE version', () => {
        assert.equal(javaAvailability('10', '8').available, false);
        assert.equal(javaAvailability('9.1', '8').available, true);
        assert.equal(javaAvailability('11', '11').available, false);
        assert.equal(javaAvailability('10', '11').available, true);
        assert.equal(javaAvailability('11', '17').available, true);
    });

    test('runtime rules match the archetype validation', () => {
        const runtime = (options: Partial<ProjectOptions>) => runtimeAvailability({ ...base, ...options }, options.runtime ?? base.runtime);
        assert.equal(runtime({ runtime: 'glassfish', profile: 'core' }).available, false);
        assert.equal(runtime({ runtime: 'glassfish', jakartaVersion: '11', javaVersion: '17' }).available, false);
        assert.equal(runtime({ runtime: 'glassfish', jakartaVersion: '8', javaVersion: '11' }).available, false);
        assert.equal(runtime({ runtime: 'payara', jakartaVersion: '9.1', javaVersion: '17' }).available, false);
        assert.equal(runtime({ runtime: 'payara', jakartaVersion: '11', javaVersion: '17' }).available, false);
        assert.equal(runtime({ runtime: 'tomee', jakartaVersion: '9.1', profile: 'web', javaVersion: '17' }).available, true);
        assert.equal(runtime({ runtime: 'tomee', jakartaVersion: '9.1', profile: 'full', javaVersion: '17' }).available, false);
        assert.equal(runtime({ runtime: 'tomee', jakartaVersion: '10', profile: 'web', javaVersion: '17' }).available, false);
        assert.equal(runtime({ runtime: 'wildfly', jakartaVersion: '11' }).available, false);
        assert.equal(runtime({ runtime: 'wildfly', jakartaVersion: '10', javaVersion: '17' }).available, true);
        assert.equal(runtime({ runtime: 'open-liberty', jakartaVersion: '9', profile: 'web', javaVersion: '8' }).available, true);
    });

    test('Docker support needs a runtime that supports it', () => {
        const context = { jakartaVersion: '10', profile: 'web', javaVersion: '17' } as const;
        assert.equal(dockerAvailability(context, 'none').available, false);
        assert.equal(dockerAvailability(context, 'glassfish').available, false);
        assert.equal(dockerAvailability({ ...context, profile: 'full' }, 'glassfish').available, true);
        assert.equal(dockerAvailability({ jakartaVersion: '9.1', profile: 'web', javaVersion: '21' }, 'tomee').available, false);
        assert.equal(dockerAvailability(context, 'wildfly').available, true);
    });

    test('every unavailable choice explains why', () => {
        for (const jakartaVersion of JAKARTA_VERSIONS.map((choice) => choice.value)) {
            for (const profile of PROFILES.map((choice) => choice.value)) {
                assert.ok(profileAvailability(jakartaVersion, profile).available || profileAvailability(jakartaVersion, profile).reason);
                for (const javaVersion of JAVA_VERSIONS.map((choice) => choice.value)) {
                    for (const runtime of RUNTIMES.map((choice) => choice.value)) {
                        for (const docker of [false, true]) {
                            const availability = runtimeAvailability({ jakartaVersion, profile, javaVersion, docker }, runtime);
                            assert.ok(availability.available || availability.reason);
                        }
                    }
                }
            }
        }
    });

    test('validate reports invalid identifiers and combinations', () => {
        assert.deepEqual(validate(base), []);
        assert.equal(validate({ ...base, groupId: '1org' }).length, 1);
        assert.equal(validate({ ...base, artifactId: '-app' }).length, 1);
        assert.equal(validate({ ...base, javaVersion: '11' }).length, 1);
        assert.equal(validate({ ...base, docker: true }).length, 1);
    });

    test('describe summarizes the options', () => {
        assert.equal(describe(base), 'Jakarta EE 11 Platform, Java SE 21');
        assert.equal(describe({ ...base, runtime: 'glassfish', docker: true }), 'Jakarta EE 11 Platform, Java SE 21, GlassFish, Docker');
    });
});
