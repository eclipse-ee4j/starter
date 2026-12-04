/**
 * The choices offered by the Starter for Jakarta EE and the rules that decide
 * which combinations are valid.
 *
 * The rules mirror ui/src/main/java/org/eclipse/starter/ui/Project.java and
 * archetype/src/main/resources/META-INF/archetype-post-generate.groovy. Keep
 * them in sync when either of those changes.
 */

export type JakartaVersion = '11' | '10' | '9.1' | '9' | '8';
export type Profile = 'full' | 'web' | 'core';
export type JavaVersion = '21' | '17' | '11' | '8';
export type Runtime = 'none' | 'glassfish' | 'open-liberty' | 'payara' | 'tomee' | 'wildfly';

export interface ProjectOptions {
    jakartaVersion: JakartaVersion;
    profile: Profile;
    javaVersion: JavaVersion;
    runtime: Runtime;
    docker: boolean;
    groupId: string;
    artifactId: string;
}

export interface Choice<T extends string> {
    value: T;
    label: string;
    detail?: string;
}

/** Whether a choice is available, and if not, why. */
export interface Availability {
    available: boolean;
    reason?: string;
}

export const JAKARTA_VERSIONS: Choice<JakartaVersion>[] = [
    { value: '11', label: 'Jakarta EE 11', detail: 'Requires Java SE 17 or later' },
    { value: '10', label: 'Jakarta EE 10', detail: 'Requires Java SE 11 or later' },
    { value: '9.1', label: 'Jakarta EE 9.1' },
    { value: '9', label: 'Jakarta EE 9' },
    { value: '8', label: 'Jakarta EE 8', detail: 'Uses the javax namespace' },
];

export const PROFILES: Choice<Profile>[] = [
    { value: 'full', label: 'Platform', detail: 'The full Jakarta EE Platform' },
    { value: 'web', label: 'Web Profile', detail: 'For typical web applications' },
    { value: 'core', label: 'Core Profile', detail: 'For microservices and cloud-native runtimes' },
];

export const JAVA_VERSIONS: Choice<JavaVersion>[] = [
    { value: '21', label: 'Java SE 21' },
    { value: '17', label: 'Java SE 17' },
    { value: '11', label: 'Java SE 11' },
    { value: '8', label: 'Java SE 8' },
];

export const RUNTIMES: Choice<Runtime>[] = [
    { value: 'none', label: 'None', detail: 'Plain Jakarta EE application without a runtime' },
    { value: 'glassfish', label: 'GlassFish' },
    { value: 'open-liberty', label: 'Open Liberty' },
    { value: 'payara', label: 'Payara' },
    { value: 'tomee', label: 'TomEE' },
    { value: 'wildfly', label: 'WildFly' },
];

/** groupId must satisfy Java package naming conventions (same rule as the web UI). */
export const GROUP_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)*$/;
/** artifactId must start with a letter (same rule as the web UI). */
export const ARTIFACT_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

export const DEFAULT_GROUP_ID = 'org.eclipse';
export const DEFAULT_ARTIFACT_ID = 'jakartaee-hello-world';

const OK: Availability = { available: true };
const no = (reason: string): Availability => ({ available: false, reason });

const ee = (version: JakartaVersion): number => Number(version);
const se = (version: JavaVersion): number => Number(version);

export function profileAvailability(jakartaVersion: JakartaVersion, profile: Profile): Availability {
    if (profile === 'core' && ee(jakartaVersion) < 10) {
        return no('The Core Profile requires Jakarta EE 10 or later');
    }
    return OK;
}

export function javaAvailability(jakartaVersion: JakartaVersion, javaVersion: JavaVersion): Availability {
    if (javaVersion === '8' && ee(jakartaVersion) >= 10) {
        return no('Java SE 8 requires Jakarta EE 9.1 or earlier');
    }
    if (javaVersion === '11' && ee(jakartaVersion) >= 11) {
        return no('Java SE 11 requires Jakarta EE 10 or earlier');
    }
    return OK;
}

type RuntimeContext = Pick<ProjectOptions, 'jakartaVersion' | 'profile' | 'javaVersion' | 'docker'>;

export function runtimeAvailability(context: RuntimeContext, runtime: Runtime): Availability {
    const { jakartaVersion, profile, javaVersion, docker } = context;
    const version = ee(jakartaVersion);
    const java = se(javaVersion);
    const ee9 = jakartaVersion === '9' || jakartaVersion === '9.1';

    switch (runtime) {
        case 'none':
            return docker ? no('Docker support requires a runtime') : OK;

        case 'glassfish':
            if (profile === 'core') {
                return no('GlassFish does not support the Core Profile');
            }
            if (jakartaVersion === '8' && java > 8) {
                return no('GlassFish 5 only supports Java SE 8');
            }
            if (ee9 && java === 21) {
                return no('GlassFish 6 does not support Java SE 21');
            }
            if (jakartaVersion === '11' && java < 21) {
                return no('GlassFish 8 requires Java SE 21 or later');
            }
            if (docker && !(profile === 'full' && ((jakartaVersion === '10' && java >= 17) || jakartaVersion === '11'))) {
                return no('GlassFish only supports Docker for the Platform with Jakarta EE 11, or Jakarta EE 10 on Java SE 17 or later');
            }
            return OK;

        case 'open-liberty':
            return OK;

        case 'payara':
            if (jakartaVersion === '8' && java === 21) {
                return no('Payara 5 does not support Java SE 21');
            }
            if (ee9) {
                return no('Payara does not offer a stable release for Jakarta EE 9 or 9.1');
            }
            if (jakartaVersion === '11' && java < 21) {
                return no('Payara 7 requires Java SE 21 or later');
            }
            return OK;

        case 'tomee':
            if (version > 9.1) {
                return no('TomEE does not yet support Jakarta EE 10 or later');
            }
            if (jakartaVersion === '9') {
                return no('TomEE is certified against Jakarta EE 9.1, but not Jakarta EE 9');
            }
            if (profile !== 'web') {
                return no('TomEE only supports the Web Profile');
            }
            if (jakartaVersion !== '8' && java === 8) {
                return no('TomEE 9 does not support Java SE 8');
            }
            if (docker && java === 21) {
                return no('TomEE does not support Docker for Java SE 21');
            }
            return OK;

        case 'wildfly':
            if (ee9) {
                return no('WildFly does not offer a stable release for Jakarta EE 9 or 9.1');
            }
            if (jakartaVersion === '11') {
                return no('WildFly does not support Jakarta EE 11 yet');
            }
            if (docker && jakartaVersion === '8' && java === 21) {
                return no('WildFly 26 does not support Docker for Java SE 21');
            }
            return OK;
    }
}

/** Docker support can be offered when the runtime is still available with Docker enabled. */
export function dockerAvailability(context: Omit<RuntimeContext, 'docker'>, runtime: Runtime): Availability {
    if (runtime === 'none') {
        return no('Docker support requires a runtime');
    }
    const withDocker = runtimeAvailability({ ...context, docker: true }, runtime);
    return withDocker.available ? OK : no(withDocker.reason ?? 'Docker is not supported for this combination');
}

/** Returns a list of problems with the given options; empty when they are valid. */
export function validate(options: ProjectOptions): string[] {
    const problems: string[] = [];
    const check = (availability: Availability) => {
        if (!availability.available && availability.reason) {
            problems.push(availability.reason);
        }
    };
    check(profileAvailability(options.jakartaVersion, options.profile));
    check(javaAvailability(options.jakartaVersion, options.javaVersion));
    check(runtimeAvailability(options, options.runtime));
    if (!GROUP_ID_PATTERN.test(options.groupId)) {
        problems.push('Group ID has to satisfy Java package naming conventions');
    }
    if (!ARTIFACT_ID_PATTERN.test(options.artifactId)) {
        problems.push('Artifact ID has to start with a letter and contain only letters, digits, underscores and hyphens');
    }
    return problems;
}

export function labelOf<T extends string>(choices: Choice<T>[], value: T): string {
    return choices.find((choice) => choice.value === value)?.label ?? value;
}

/** A one-line summary of the options, e.g. "Jakarta EE 11 Platform, Java SE 21, GlassFish, Docker". */
export function describe(options: ProjectOptions): string {
    const parts = [
        `${labelOf(JAKARTA_VERSIONS, options.jakartaVersion)} ${labelOf(PROFILES, options.profile)}`,
        labelOf(JAVA_VERSIONS, options.javaVersion),
    ];
    if (options.runtime !== 'none') {
        parts.push(labelOf(RUNTIMES, options.runtime));
    }
    if (options.docker) {
        parts.push('Docker');
    }
    return parts.join(', ');
}
