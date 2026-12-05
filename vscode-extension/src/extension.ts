import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { GeneratorKind, GeneratorSettings, ProjectExistsError, generateProject } from './generators/generate';
import { MavenError } from './generators/maven';
import { StarterServiceError } from './generators/starterService';
import { DEFAULT_ARTIFACT_ID, DEFAULT_GROUP_ID, ProjectOptions, describe } from './options';
import { askForProjectOptions } from './wizard';

const CONFIGURATION = 'starterForJakartaEE';
const LAST_OPTIONS = 'lastProjectOptions';
const LAST_FOLDER = 'lastTargetFolder';

type OpenBehavior = 'ask' | 'openInCurrentWindow' | 'openInNewWindow' | 'addToWorkspace' | 'none';

let output: vscode.OutputChannel;

export function activate(context: vscode.ExtensionContext): void {
    output = vscode.window.createOutputChannel('Starter for Jakarta EE');
    context.subscriptions.push(
        output,
        vscode.commands.registerCommand('starterForJakartaEE.createProject', (target?: vscode.Uri) => createProject(context, target)),
        vscode.commands.registerCommand('starterForJakartaEE.openWebsite', () => {
            const url = settings(context).serviceUrl;
            return vscode.env.openExternal(vscode.Uri.parse(url));
        }),
    );
}

export function deactivate(): void {
    // Nothing to clean up; subscriptions are disposed by VS Code.
}

function settings(context: vscode.ExtensionContext, override?: GeneratorKind): GeneratorSettings {
    const configuration = vscode.workspace.getConfiguration(CONFIGURATION);
    const version = (context.extension.packageJSON as { version?: string }).version ?? '0.0.0';
    return {
        generator: override ?? configuration.get<GeneratorKind>('generator', 'start.jakarta.ee'),
        serviceUrl: configuration.get<string>('serviceUrl', 'https://start.jakarta.ee'),
        userAgent: `StarterForJakartaEE-VSCode/${version} (VS Code ${vscode.version})`,
        mavenExecutable: configuration.get<string>('maven.executable', '') || 'mvn',
        mavenJavaHome: configuration.get<string>('maven.javaHome', '') || undefined,
        archetypeVersion: configuration.get<string>('maven.archetypeVersion', '2.9.0'),
    };
}

async function createProject(context: vscode.ExtensionContext, target?: vscode.Uri): Promise<void> {
    const configuration = vscode.workspace.getConfiguration(CONFIGURATION);
    const last = context.globalState.get<Partial<ProjectOptions>>(LAST_OPTIONS, {});
    const project = await askForProjectOptions({
        ...last,
        groupId: last.groupId ?? configuration.get<string>('defaultGroupId', DEFAULT_GROUP_ID),
        artifactId: configuration.get<string>('defaultArtifactId', DEFAULT_ARTIFACT_ID),
    });
    if (!project) {
        return;
    }
    await context.globalState.update(LAST_OPTIONS, project);

    let parent = target?.scheme === 'file' ? target.fsPath : await askForParentFolder(context);
    let generator = settings(context).generator;

    while (parent) {
        try {
            const directory = await runGeneration(context, project, parent, generator);
            await context.globalState.update(LAST_FOLDER, parent);
            await openProject(directory, configuration.get<OpenBehavior>('openProjectAfterGeneration', 'ask'));
            return;
        } catch (error) {
            if (error instanceof vscode.CancellationError) {
                return;
            }
            if (error instanceof ProjectExistsError) {
                const choice = await vscode.window.showErrorMessage(
                    `The folder ${error.directory} already exists. Choose another location, or change the artifact ID.`,
                    'Choose Another Folder',
                );
                parent = choice ? await askForParentFolder(context) : undefined;
                continue;
            }

            output.appendLine(`ERROR: ${errorMessage(error)}`);
            const actions: string[] = ['Show Log'];
            if (error instanceof StarterServiceError && generator !== 'maven') {
                actions.unshift('Generate with Local Maven');
            }
            if (error instanceof MavenError) {
                actions.unshift('Use start.jakarta.ee');
            }
            const choice = await vscode.window.showErrorMessage(`Could not create the Jakarta EE project: ${errorMessage(error)}`, ...actions);
            if (choice === 'Generate with Local Maven') {
                generator = 'maven';
            } else if (choice === 'Use start.jakarta.ee') {
                generator = 'start.jakarta.ee';
            } else {
                if (choice === 'Show Log') {
                    output.show();
                }
                return;
            }
        }
    }
}

async function askForParentFolder(context: vscode.ExtensionContext): Promise<string | undefined> {
    const last = context.globalState.get<string>(LAST_FOLDER);
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri;
    const defaultUri = last
        ? vscode.Uri.file(last)
        : workspaceFolder ? vscode.Uri.joinPath(workspaceFolder, '..') : vscode.Uri.file(os.homedir());
    const selection = await vscode.window.showOpenDialog({
        title: 'Select the folder to create the project in',
        openLabel: 'Generate Project Here',
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri,
    });
    return selection?.[0]?.fsPath;
}

function runGeneration(context: vscode.ExtensionContext, project: ProjectOptions, parent: string, generator: GeneratorKind): Promise<string> {
    const current = settings(context, generator);
    const source = generator === 'maven'
        ? `Maven Archetype ${current.archetypeVersion}`
        : new URL(current.serviceUrl).host;
    output.appendLine('');
    output.appendLine(`Creating ${project.groupId}:${project.artifactId} (${describe(project)}) with ${source}`);

    return Promise.resolve(vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Creating ${project.artifactId} with ${source}`,
            cancellable: true,
        },
        async (progress, token) => {
            const controller = new AbortController();
            const subscription = token.onCancellationRequested(() => controller.abort());
            try {
                return await generateProject(project, parent, current, (message) => {
                    output.appendLine(message);
                    if (!message.startsWith('[') && !message.startsWith('>')) {
                        progress.report({ message });
                    }
                }, controller.signal);
            } catch (error) {
                if (controller.signal.aborted) {
                    throw new vscode.CancellationError();
                }
                throw error;
            } finally {
                subscription.dispose();
            }
        },
    ));
}

async function openProject(directory: string, behavior: OpenBehavior): Promise<void> {
    const uri = vscode.Uri.file(directory);
    const hasWorkspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
    const name = path.basename(directory);

    let action = behavior;
    if (behavior === 'ask') {
        const OPEN = 'Open';
        const NEW_WINDOW = 'Open in New Window';
        const ADD = 'Add to Workspace';
        const choices = hasWorkspace ? [OPEN, NEW_WINDOW, ADD] : [OPEN, NEW_WINDOW];
        const choice = await vscode.window.showInformationMessage(`Created the Jakarta EE project ${name}.`, ...choices);
        action = choice === OPEN ? 'openInCurrentWindow'
            : choice === NEW_WINDOW ? 'openInNewWindow'
                : choice === ADD ? 'addToWorkspace'
                    : 'none';
    }

    switch (action) {
        case 'openInCurrentWindow':
            await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: false });
            break;
        case 'openInNewWindow':
            await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
            break;
        case 'addToWorkspace':
            if (hasWorkspace) {
                vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders!.length, 0, { uri });
            } else {
                await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: false });
            }
            break;
        default:
            if (behavior !== 'ask') {
                vscode.window.showInformationMessage(`Created the Jakarta EE project ${name}.`);
            }
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
