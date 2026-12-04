/**
 * Generates projects locally by running the Starter for Jakarta EE Maven
 * Archetype (org.eclipse.starter:jakarta-starter), which is what the hosted
 * starter runs as well.
 */

import { spawn } from 'child_process';
import { ProjectOptions } from '../options';

export const ARCHETYPE_GROUP_ID = 'org.eclipse.starter';
export const ARCHETYPE_ARTIFACT_ID = 'jakarta-starter';

export interface MavenOptions {
    /** The Maven executable, e.g. `mvn` or an absolute path. */
    executable: string;
    archetypeVersion: string;
    /** The JDK to run Maven with (sets JAVA_HOME); Maven's default when empty. */
    javaHome?: string;
    /** The directory the project directory is created in. */
    outputDirectory: string;
    log?: (line: string) => void;
    signal?: AbortSignal;
}

export class MavenError extends Error {
    constructor(message: string, readonly notFound = false) {
        super(message);
        this.name = 'MavenError';
    }
}

export function archetypeArguments(project: ProjectOptions, options: Pick<MavenOptions, 'archetypeVersion' | 'outputDirectory'>): string[] {
    const properties: Record<string, string> = {
        interactiveMode: 'false',
        askForDefaultPropertyValues: 'false',
        archetypeGroupId: ARCHETYPE_GROUP_ID,
        archetypeArtifactId: ARCHETYPE_ARTIFACT_ID,
        archetypeVersion: options.archetypeVersion,
        groupId: project.groupId,
        artifactId: project.artifactId,
        // The web UI uses the groupId as the package as well.
        package: project.groupId,
        jakartaVersion: project.jakartaVersion,
        profile: project.profile,
        javaVersion: project.javaVersion,
        runtime: project.runtime,
        docker: project.docker ? 'yes' : 'no',
        outputDirectory: options.outputDirectory,
    };
    return [
        '--batch-mode',
        '--no-transfer-progress',
        'archetype:generate',
        ...Object.entries(properties).map(([key, value]) => `-D${key}=${value}`),
    ];
}

/** Picks the most useful explanation of a failed Maven run from its output. */
export function summarizeFailure(lines: string[], code: number | null): string {
    const unsupported = lines.map((line) => /Unsupported class file major version (\d+)/.exec(line)).find(Boolean);
    if (unsupported) {
        const java = Number(unsupported[1]) - 44;
        return `The Maven Archetype plugin cannot run on Java ${java}. `
            + 'Set starterForJakartaEE.maven.javaHome to an older JDK (for example Java 21), or generate with start.jakarta.ee';
    }
    const error = lines.find((line) => /^\[ERROR\]\s*\S/.test(line));
    if (error) {
        return error.replace(/^\[ERROR\]\s*/, '');
    }
    const exception = lines.find((line) => line.startsWith('Exception in thread'));
    return exception ?? `Maven exited with code ${code}`;
}

/** Quotes an argument for cmd.exe, which Maven's mvn.cmd needs on Windows. */
function quoteForWindows(argument: string): string {
    return /[\s"&|<>^()]/.test(argument) ? `"${argument.replace(/"/g, '""')}"` : argument;
}

export function generateWithMaven(project: ProjectOptions, options: MavenOptions): Promise<void> {
    const windows = process.platform === 'win32';
    const args = archetypeArguments(project, options);

    return new Promise((resolve, reject) => {
        options.log?.(`> ${options.executable} ${args.join(' ')}`);
        const child = spawn(
            windows ? quoteForWindows(options.executable) : options.executable,
            windows ? args.map(quoteForWindows) : args,
            {
                // Run outside any existing Maven project so the archetype does not
                // try to register the new project as a module of a parent pom.
                cwd: options.outputDirectory,
                shell: windows,
                signal: options.signal,
                env: options.javaHome ? { ...process.env, JAVA_HOME: options.javaHome } : process.env,
            },
        );

        const lines: string[] = [];
        const forward = (chunk: Buffer) => {
            for (const line of chunk.toString().split(/\r?\n/)) {
                if (!line) {
                    continue;
                }
                options.log?.(line);
                lines.push(line);
            }
        };
        child.stdout.on('data', forward);
        child.stderr.on('data', forward);

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
                reject(new MavenError(`Maven was not found ("${options.executable}"). Install Maven or set starterForJakartaEE.maven.executable`, true));
            } else {
                reject(error);
            }
        });
        child.on('close', (code) => {
            if (code === 0) {
                resolve();
            } else if (windows && code === 9009) {
                // cmd.exe reports a missing command with exit code 9009.
                reject(new MavenError(`Maven was not found ("${options.executable}"). Install Maven or set starterForJakartaEE.maven.executable`, true));
            } else {
                reject(new MavenError(summarizeFailure(lines, code)));
            }
        });
    });
}
