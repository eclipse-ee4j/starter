/**
 * Generates projects with the hosted Starter for Jakarta EE (https://start.jakarta.ee).
 *
 * The hosted starter is a Jakarta Faces (PrimeFaces) application without a REST
 * API. This client does what a browser does: it loads the form, replays the
 * cascading ajax selections (each selection enables the next field and resets
 * the ones after it), and finally submits the form to download the zip.
 *
 * Fields are located by their aria-label rather than their generated ids, so
 * the client keeps working when the page layout changes.
 */

import { JakartaVersion, ProjectOptions } from '../options';

export interface StarterServiceOptions {
    baseUrl: string;
    userAgent: string;
    /** Called with progress messages. */
    log?: (message: string) => void;
    /** Aborts all requests when signalled. */
    signal?: AbortSignal;
}

export class StarterServiceError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'StarterServiceError';
    }
}

export interface SelectOption {
    value: string;
    label: string;
    disabled: boolean;
}

export interface SelectField {
    /** The component client id; the submitted parameter is `${id}_input`. */
    id: string;
    disabled: boolean;
    options: SelectOption[];
}

export interface StarterForm {
    formId: string;
    action: string;
    viewState: string;
    jakartaVersion?: SelectField;
    profile?: SelectField;
    javaVersion?: SelectField;
    runtime?: SelectField;
    /** Name of the Docker radio group. */
    docker?: string;
    dockerDisabled: boolean;
    groupId?: string;
    artifactId?: string;
    /** Name of the "Generate Project" button. */
    generate?: string;
    generateDisabled: boolean;
}

const LABELS = {
    jakartaVersion: 'Jakarta EE version',
    profile: 'Jakarta EE Profile',
    javaVersion: 'Java SE version',
    runtime: 'Runtime',
};

/** Values as the hosted starter expects them (it binds the Jakarta EE version to a double). */
export function serviceJakartaVersion(version: JakartaVersion): string {
    return version.includes('.') ? version : `${version}.0`;
}

export function decodeEntities(text: string): string {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, '\'')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
        .replace(/&amp;/g, '&');
}

/** Parses the attributes of a single start tag such as `<input id="a" disabled="disabled" />`. */
export function parseAttributes(tag: string): Map<string, string> {
    const attributes = new Map<string, string>();
    const body = tag.replace(/^<[\w:-]+/, '').replace(/\/?>$/, '');
    for (const match of body.matchAll(/([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
        attributes.set(match[1].toLowerCase(), decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
    }
    return attributes;
}

function parseSelects(html: string): Map<string, SelectField> {
    const fields = new Map<string, SelectField>();
    for (const match of html.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
        const attributes = parseAttributes(match[1]);
        const label = attributes.get('aria-label');
        const name = attributes.get('name');
        if (!label || !name) {
            continue;
        }
        const options: SelectOption[] = [];
        for (const option of match[2].matchAll(/(<option\b[^>]*>)([\s\S]*?)<\/option>/g)) {
            const optionAttributes = parseAttributes(option[1]);
            options.push({
                value: optionAttributes.get('value') ?? '',
                label: decodeEntities(option[2].trim()),
                disabled: optionAttributes.has('disabled'),
            });
        }
        fields.set(label, {
            id: name.replace(/_input$/, ''),
            disabled: attributes.has('disabled'),
            options,
        });
    }
    return fields;
}

/** Extracts the starter form from a full page or from an ajax update of the form. */
export function parseForm(html: string, previous?: Pick<StarterForm, 'formId' | 'action' | 'viewState'>): StarterForm {
    let formId = previous?.formId;
    let action = previous?.action;
    for (const match of html.matchAll(/<form\b[^>]*>/g)) {
        const attributes = parseAttributes(match[0]);
        // The starter form is the one that posts back to the Faces view.
        if (attributes.get('action')?.includes('.xhtml')) {
            formId = attributes.get('id');
            action = attributes.get('action');
            break;
        }
    }

    let viewState = previous?.viewState;
    for (const match of html.matchAll(/<input\b[^>]*>/g)) {
        const attributes = parseAttributes(match[0]);
        if (attributes.get('name') === 'jakarta.faces.ViewState') {
            viewState = attributes.get('value');
        }
    }

    if (!formId || !action || !viewState) {
        throw new StarterServiceError('Could not find the project form on the starter page');
    }

    const selects = parseSelects(html);
    const form: StarterForm = {
        formId,
        action,
        viewState,
        jakartaVersion: selects.get(LABELS.jakartaVersion),
        profile: selects.get(LABELS.profile),
        javaVersion: selects.get(LABELS.javaVersion),
        runtime: selects.get(LABELS.runtime),
        dockerDisabled: true,
        generateDisabled: true,
    };

    for (const match of html.matchAll(/<input\b[^>]*>/g)) {
        const attributes = parseAttributes(match[0]);
        const name = attributes.get('name') ?? '';
        const id = attributes.get('id') ?? '';
        if (attributes.get('type') === 'radio' && ['true', 'false'].includes(attributes.get('value') ?? '')) {
            // The Docker support radio group (Yes/No) is the only boolean radio on the page.
            form.docker = name;
            form.dockerDisabled = attributes.has('disabled');
        } else if (id.endsWith(':groupIdInput')) {
            form.groupId = name;
        } else if (id.endsWith(':artifactIdInput')) {
            form.artifactId = name;
        }
    }

    for (const match of html.matchAll(/<button\b[^>]*>/g)) {
        const attributes = parseAttributes(match[0]);
        if (attributes.get('type') === 'submit' && attributes.get('name')?.startsWith(`${formId}:`)) {
            form.generate = attributes.get('name');
            form.generateDisabled = attributes.has('disabled');
        }
    }

    return form;
}

/** Extracts the updates from a Faces partial response. */
export function parsePartialResponse(xml: string): { updates: Map<string, string>; error?: string; redirect?: string } {
    const updates = new Map<string, string>();
    for (const match of xml.matchAll(/<update id="([^"]+)"><!\[CDATA\[([\s\S]*?)\]\]><\/update>/g)) {
        updates.set(match[1], match[2]);
    }
    const errorMessage = /<error>[\s\S]*?<error-message><!\[CDATA\[([\s\S]*?)\]\]><\/error-message>/.exec(xml);
    const redirect = /<redirect url="([^"]+)"/.exec(xml);
    return {
        updates,
        error: errorMessage?.[1],
        redirect: redirect ? decodeEntities(redirect[1]) : undefined,
    };
}

/** A minimal cookie jar: the hosted starter tracks the Faces view in the HTTP session. */
class CookieJar {
    private readonly cookies = new Map<string, { value: string; domain?: string }>();

    store(response: Response): void {
        const headers = response.headers as Headers & { getSetCookie?: () => string[] };
        const setCookies = headers.getSetCookie?.() ?? [];
        for (const setCookie of setCookies) {
            const [pair, ...attributes] = setCookie.split(';');
            const separator = pair.indexOf('=');
            if (separator <= 0) {
                continue;
            }
            const domain = attributes
                .map((attribute) => attribute.trim().split('='))
                .find(([key]) => key.toLowerCase() === 'domain')?.[1];
            this.cookies.set(pair.slice(0, separator).trim(), {
                value: pair.slice(separator + 1).trim(),
                domain: domain?.replace(/^\./, '').toLowerCase(),
            });
        }
    }

    header(url: URL): string {
        const host = url.hostname.toLowerCase();
        return [...this.cookies]
            .filter(([, cookie]) => !cookie.domain || host === cookie.domain || host.endsWith(`.${cookie.domain}`))
            .map(([name, cookie]) => `${name}=${cookie.value}`)
            .join('; ');
    }
}

export class StarterServiceClient {
    private readonly baseUrl: URL;
    private readonly cookies = new CookieJar();

    constructor(private readonly options: StarterServiceOptions) {
        this.baseUrl = new URL(options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`);
    }

    /** Generates a project and returns the zip archive produced by the starter. */
    async generate(project: ProjectOptions): Promise<Buffer> {
        let form = await this.load();

        form = await this.select(form, 'jakartaVersion', serviceJakartaVersion(project.jakartaVersion));
        form = await this.select(form, 'profile', project.profile);
        form = await this.select(form, 'javaVersion', project.javaVersion);
        // Changing Docker support resets the runtime, so it is selected first, as in the web UI.
        form = await this.selectDocker(form, project.docker);
        form = await this.select(form, 'runtime', project.runtime);

        if (form.generateDisabled || !form.generate || !form.groupId || !form.artifactId) {
            throw new StarterServiceError('The starter did not enable project generation for this combination');
        }

        this.log('Generating the project');
        const parameters: Record<string, string> = {
            [form.formId]: form.formId,
            [`${form.jakartaVersion!.id}_input`]: serviceJakartaVersion(project.jakartaVersion),
            [`${form.profile!.id}_input`]: project.profile,
            [`${form.javaVersion!.id}_input`]: project.javaVersion,
            [`${form.runtime!.id}_input`]: project.runtime,
            [form.docker!]: String(project.docker),
            [form.groupId]: project.groupId,
            [form.artifactId]: project.artifactId,
            [form.generate]: '',
            'jakarta.faces.ViewState': form.viewState,
        };
        const response = await this.post(form.action, parameters, false);
        const contentType = response.headers.get('content-type') ?? '';
        if (!response.ok || !contentType.includes('zip')) {
            throw new StarterServiceError(`The starter did not return a project archive (HTTP ${response.status}, ${contentType || 'no content type'})`);
        }
        return Buffer.from(await response.arrayBuffer());
    }

    protected async load(): Promise<StarterForm> {
        this.log(`Connecting to ${this.baseUrl.href}`);
        const response = await this.fetch(this.baseUrl, { method: 'GET' });
        if (!response.ok) {
            throw new StarterServiceError(`The starter responded with HTTP ${response.status}`);
        }
        return parseForm(await response.text());
    }

    private async select(form: StarterForm, field: keyof typeof LABELS, value: string): Promise<StarterForm> {
        const select = form[field];
        if (!select) {
            throw new StarterServiceError(`Could not find the "${LABELS[field]}" field on the starter page`);
        }
        const option = select.options.find((candidate) => candidate.value === value);
        if (select.disabled || !option || option.disabled) {
            throw new StarterServiceError(`The starter does not offer "${option?.label ?? value}" for "${LABELS[field]}" with the selected options`);
        }
        this.log(`Selecting ${LABELS[field]}: ${option.label}`);
        return this.change(form, select.id, `${select.id}_input`, value);
    }

    private async selectDocker(form: StarterForm, docker: boolean): Promise<StarterForm> {
        if (!form.docker) {
            throw new StarterServiceError('Could not find the "Docker support" field on the starter page');
        }
        if (!docker) {
            // "No" is the default; nothing to change.
            return form;
        }
        if (form.dockerDisabled) {
            throw new StarterServiceError('The starter does not offer Docker support with the selected options');
        }
        this.log('Selecting Docker support: Yes');
        return this.change(form, form.docker, form.docker, 'true');
    }

    /** Sends the ajax request PrimeFaces sends when a field changes, and returns the re-rendered form. */
    protected async change(form: StarterForm, source: string, parameter: string, value: string): Promise<StarterForm> {
        const response = await this.post(form.action, {
            'jakarta.faces.partial.ajax': 'true',
            'jakarta.faces.source': source,
            'jakarta.faces.partial.execute': source,
            'jakarta.faces.partial.render': form.formId,
            'jakarta.faces.behavior.event': 'change',
            'jakarta.faces.partial.event': 'change',
            [form.formId]: form.formId,
            [parameter]: value,
            'jakarta.faces.ViewState': form.viewState,
        }, true);
        if (!response.ok) {
            throw new StarterServiceError(`The starter responded with HTTP ${response.status}`);
        }
        const partial = parsePartialResponse(await response.text());
        if (partial.error) {
            throw new StarterServiceError(`The starter reported an error: ${partial.error}`);
        }
        if (partial.redirect) {
            throw new StarterServiceError('The starter session expired; please try again');
        }
        const markup = partial.updates.get(form.formId);
        if (!markup) {
            throw new StarterServiceError('The starter returned an unexpected response');
        }
        const viewState = [...partial.updates].find(([id]) => id.includes('jakarta.faces.ViewState'))?.[1] ?? form.viewState;
        return parseForm(markup, { formId: form.formId, action: form.action, viewState });
    }

    private post(action: string, parameters: Record<string, string>, ajax: boolean): Promise<Response> {
        const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        };
        if (ajax) {
            headers['Faces-Request'] = 'partial/ajax';
            headers['X-Requested-With'] = 'XMLHttpRequest';
        }
        return this.fetch(new URL(action, this.baseUrl), {
            method: 'POST',
            headers,
            body: new URLSearchParams(parameters).toString(),
        });
    }

    private async fetch(url: URL, init: RequestInit): Promise<Response> {
        const headers = new Headers(init.headers);
        headers.set('User-Agent', this.options.userAgent);
        const cookie = this.cookies.header(url);
        if (cookie) {
            headers.set('Cookie', cookie);
        }
        let response: Response;
        try {
            response = await fetch(url, { ...init, headers, signal: this.options.signal });
        } catch (error) {
            if (this.options.signal?.aborted) {
                throw error;
            }
            const cause = (error as { cause?: { message?: string } }).cause?.message;
            throw new StarterServiceError(`Could not reach ${this.baseUrl.host}${cause ? `: ${cause}` : ''}`);
        }
        this.cookies.store(response);
        return response;
    }

    private log(message: string): void {
        this.options.log?.(message);
    }
}
