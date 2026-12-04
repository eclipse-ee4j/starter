import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ProjectOptions, validate } from '../options';
import { extractZip } from '../zip';
import { generateWithMaven } from './maven';
import { StarterServiceClient } from './starterService';

export type GeneratorKind = 'start.jakarta.ee' | 'maven';

export interface GeneratorSettings {
    generator: GeneratorKind;
    serviceUrl: string;
    userAgent: string;
    mavenExecutable: string;
    mavenJavaHome?: string;
    archetypeVersion: string;
}

export class ProjectExistsError extends Error {
    constructor(readonly directory: string) {
        super(`${directory} already exists`);
        this.name = 'ProjectExistsError';
    }
}

/** The directory a project will be generated into. */
export function projectDirectory(parent: string, project: ProjectOptions): string {
    return path.join(parent, project.artifactId);
}

async function exists(file: string): Promise<boolean> {
    try {
        await fs.access(file);
        return true;
    } catch {
        return false;
    }
}

async function move(source: string, destination: string): Promise<void> {
    try {
        await fs.rename(source, destination);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EXDEV') {
            throw error;
        }
        // The temporary directory is on another device.
        await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false });
    }
}

/**
 * Generates the project into `parent/<artifactId>` and returns that directory.
 * The project is generated in a temporary directory first, so a failed run
 * leaves nothing behind.
 */
export async function generateProject(
    project: ProjectOptions,
    parent: string,
    settings: GeneratorSettings,
    log: (message: string) => void,
    signal?: AbortSignal,
): Promise<string> {
    const problems = validate(project);
    if (problems.length > 0) {
        throw new Error(problems.join('; '));
    }

    const destination = projectDirectory(parent, project);
    if (await exists(destination)) {
        throw new ProjectExistsError(destination);
    }

    const workDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'jakarta-starter-'));
    try {
        if (settings.generator === 'maven') {
            await generateWithMaven(project, {
                executable: settings.mavenExecutable,
                archetypeVersion: settings.archetypeVersion,
                javaHome: settings.mavenJavaHome,
                outputDirectory: workDirectory,
                log,
                signal,
            });
        } else {
            const client = new StarterServiceClient({
                baseUrl: settings.serviceUrl,
                userAgent: settings.userAgent,
                log,
                signal,
            });
            const archive = await client.generate(project);
            log(`Extracting ${archive.length} bytes`);
            await extractZip(archive, workDirectory);
        }

        const generated = path.join(workDirectory, project.artifactId);
        if (!(await exists(path.join(generated, 'pom.xml')))) {
            throw new Error('The generated project does not contain a pom.xml');
        }

        // The hosted starter's zip does not record file permissions.
        const wrapper = path.join(generated, 'mvnw');
        if (process.platform !== 'win32' && (await exists(wrapper))) {
            await fs.chmod(wrapper, 0o755);
        }

        await fs.mkdir(parent, { recursive: true });
        await move(generated, destination);
        log(`Created ${destination}`);
        return destination;
    } finally {
        await fs.rm(workDirectory, { recursive: true, force: true });
    }
}
