import * as vscode from 'vscode';
import {
    ARTIFACT_ID_PATTERN,
    Availability,
    Choice,
    GROUP_ID_PATTERN,
    JAKARTA_VERSIONS,
    JAVA_VERSIONS,
    JakartaVersion,
    JavaVersion,
    PROFILES,
    Profile,
    ProjectOptions,
    RUNTIMES,
    Runtime,
    dockerAvailability,
    javaAvailability,
    profileAvailability,
    runtimeAvailability,
} from './options';

const TITLE = 'Create Jakarta EE Project';
const TOTAL_STEPS = 7;

/** Thrown inside a step when the user presses the back button. */
class Back extends Error {}

interface PickItem<T> extends vscode.QuickPickItem {
    value?: T;
    unavailable?: string;
}

interface PickOptions<T extends string> {
    step: number;
    placeholder: string;
    choices: Choice<T>[];
    availability: (value: T) => Availability;
    active?: T;
}

function pick<T extends string>(options: PickOptions<T>): Promise<T> {
    const available: PickItem<T>[] = [];
    const unavailable: PickItem<T>[] = [];
    for (const choice of options.choices) {
        const availability = options.availability(choice.value);
        if (availability.available) {
            available.push({ label: choice.label, detail: choice.detail, value: choice.value });
        } else {
            unavailable.push({
                label: `$(circle-slash) ${choice.label}`,
                detail: availability.reason,
                unavailable: availability.reason ?? 'Not available with the selected options',
            });
        }
    }
    const items: PickItem<T>[] = [...available];
    if (unavailable.length > 0) {
        items.push({ label: 'Not available with the selected options', kind: vscode.QuickPickItemKind.Separator });
        items.push(...unavailable);
    }

    return new Promise<T>((resolve, reject) => {
        const quickPick = vscode.window.createQuickPick<PickItem<T>>();
        quickPick.title = TITLE;
        quickPick.step = options.step;
        quickPick.totalSteps = TOTAL_STEPS;
        quickPick.placeholder = options.placeholder;
        quickPick.ignoreFocusOut = true;
        quickPick.matchOnDetail = true;
        quickPick.items = items;
        quickPick.buttons = options.step > 1 ? [vscode.QuickInputButtons.Back] : [];
        const active = available.find((item) => item.value === options.active) ?? available[0];
        if (active) {
            quickPick.activeItems = [active];
        }

        let settled = false;
        const finish = (action: () => void) => {
            settled = true;
            action();
            quickPick.dispose();
        };
        quickPick.onDidTriggerButton((button) => {
            if (button === vscode.QuickInputButtons.Back) {
                finish(() => reject(new Back()));
            }
        });
        quickPick.onDidAccept(() => {
            const [selected] = quickPick.selectedItems;
            if (!selected) {
                return;
            }
            if (selected.unavailable !== undefined || selected.value === undefined) {
                // Keep the picker open and explain why the choice cannot be made.
                quickPick.placeholder = `${selected.label.replace('$(circle-slash) ', '')} is not available: ${selected.unavailable}`;
                return;
            }
            finish(() => resolve(selected.value as T));
        });
        quickPick.onDidHide(() => {
            if (!settled) {
                settled = true;
                reject(new vscode.CancellationError());
                quickPick.dispose();
            }
        });
        quickPick.show();
    });
}

interface InputOptions {
    step: number;
    prompt: string;
    value: string;
    validate: (value: string) => string | undefined;
}

function input(options: InputOptions): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const inputBox = vscode.window.createInputBox();
        inputBox.title = TITLE;
        inputBox.step = options.step;
        inputBox.totalSteps = TOTAL_STEPS;
        inputBox.prompt = options.prompt;
        inputBox.value = options.value;
        inputBox.ignoreFocusOut = true;
        inputBox.buttons = [vscode.QuickInputButtons.Back];
        inputBox.validationMessage = options.validate(options.value);

        let settled = false;
        const finish = (action: () => void) => {
            settled = true;
            action();
            inputBox.dispose();
        };
        inputBox.onDidChangeValue((value) => {
            inputBox.validationMessage = options.validate(value.trim());
        });
        inputBox.onDidTriggerButton((button) => {
            if (button === vscode.QuickInputButtons.Back) {
                finish(() => reject(new Back()));
            }
        });
        inputBox.onDidAccept(() => {
            const value = inputBox.value.trim();
            const problem = options.validate(value);
            if (problem) {
                inputBox.validationMessage = problem;
                return;
            }
            finish(() => resolve(value));
        });
        inputBox.onDidHide(() => {
            if (!settled) {
                settled = true;
                reject(new vscode.CancellationError());
                inputBox.dispose();
            }
        });
        inputBox.show();
    });
}

/**
 * Asks for the project options, step by step, offering only valid
 * combinations. Returns undefined when the user cancels.
 */
export async function askForProjectOptions(defaults: Partial<ProjectOptions>): Promise<ProjectOptions | undefined> {
    const state: Partial<ProjectOptions> = { ...defaults };

    const steps: Array<() => Promise<void>> = [
        async () => {
            state.jakartaVersion = await pick<JakartaVersion>({
                step: 1,
                placeholder: 'Select the Jakarta EE version',
                choices: JAKARTA_VERSIONS,
                availability: () => ({ available: true }),
                active: state.jakartaVersion,
            });
        },
        async () => {
            state.profile = await pick<Profile>({
                step: 2,
                placeholder: 'Select the Jakarta EE profile',
                choices: PROFILES,
                availability: (profile) => profileAvailability(state.jakartaVersion!, profile),
                active: state.profile,
            });
        },
        async () => {
            state.javaVersion = await pick<JavaVersion>({
                step: 3,
                placeholder: 'Select the Java SE version',
                choices: JAVA_VERSIONS,
                availability: (java) => javaAvailability(state.jakartaVersion!, java),
                active: state.javaVersion,
            });
        },
        async () => {
            state.runtime = await pick<Runtime>({
                step: 4,
                placeholder: 'Select the runtime',
                choices: RUNTIMES,
                availability: (runtime) => runtimeAvailability({
                    jakartaVersion: state.jakartaVersion!,
                    profile: state.profile!,
                    javaVersion: state.javaVersion!,
                    docker: false,
                }, runtime),
                active: state.runtime,
            });
        },
        async () => {
            const docker = dockerAvailability({
                jakartaVersion: state.jakartaVersion!,
                profile: state.profile!,
                javaVersion: state.javaVersion!,
            }, state.runtime!);
            const answer = await pick<'yes' | 'no'>({
                step: 5,
                placeholder: 'Add Docker support?',
                choices: [
                    { value: 'no', label: 'No' },
                    { value: 'yes', label: 'Yes', detail: 'Adds a Dockerfile for the selected runtime' },
                ],
                availability: (value) => (value === 'yes' ? docker : { available: true }),
                active: state.docker ? 'yes' : 'no',
            });
            state.docker = answer === 'yes';
        },
        async () => {
            state.groupId = await input({
                step: 6,
                prompt: 'Group ID (also used as the Java package)',
                value: state.groupId ?? '',
                validate: (value) => (GROUP_ID_PATTERN.test(value)
                    ? undefined
                    : 'Group ID has to satisfy Java package naming conventions, e.g. com.example'),
            });
        },
        async () => {
            state.artifactId = await input({
                step: 7,
                prompt: 'Artifact ID (also used as the project directory name)',
                value: state.artifactId ?? '',
                validate: (value) => (ARTIFACT_ID_PATTERN.test(value)
                    ? undefined
                    : 'Artifact ID has to start with a letter and contain only letters, digits, underscores and hyphens'),
            });
        },
    ];

    let index = 0;
    while (index < steps.length) {
        try {
            await steps[index]();
            index++;
        } catch (error) {
            if (error instanceof Back) {
                index = Math.max(0, index - 1);
            } else if (error instanceof vscode.CancellationError) {
                return undefined;
            } else {
                throw error;
            }
        }
    }
    return state as ProjectOptions;
}
