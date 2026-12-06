import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
    JakartaVersion,
    JavaVersion,
    Profile,
    ProjectOptions,
    RUNTIMES,
    Runtime,
    javaAvailability,
    profileAvailability,
    runtimeAvailability,
} from '../options';
import { StarterServiceClient, StarterServiceError, parseForm, parsePartialResponse, serviceJakartaVersion } from '../generators/starterService';

const fixture = (name: string) => readFileSync(path.join(__dirname, '..', '..', 'src', 'test', 'fixtures', name), 'utf8');

describe('parseForm', () => {
    test('finds the fields of the live start.jakarta.ee form', () => {
        const form = parseForm(fixture('start-page-form.html'));
        assert.equal(form.formId, 'j_idt11');
        assert.equal(form.action, '/index.xhtml');
        assert.equal(form.viewState, 'fixture-view-state');
        assert.equal(form.jakartaVersion?.id, 'j_idt11:j_idt15');
        assert.equal(form.jakartaVersion?.disabled, false);
        assert.deepEqual(form.jakartaVersion?.options.map((option) => option.value), ['0.0', '11.0', '10.0', '9.1', '9.0', '8.0']);
        assert.equal(form.profile?.disabled, true);
        assert.deepEqual(form.profile?.options.map((option) => option.value), ['', 'full', 'web', 'core']);
        assert.equal(form.javaVersion?.disabled, true);
        assert.equal(form.runtime?.disabled, true);
        assert.deepEqual(
            form.runtime?.options.map((option) => option.value).filter((value) => value).sort(),
            RUNTIMES.map((runtime) => runtime.value).sort(),
        );
        assert.ok(form.docker);
        assert.equal(form.dockerDisabled, true);
        assert.equal(form.groupId, 'j_idt11:groupIdInput');
        assert.equal(form.artifactId, 'j_idt11:artifactIdInput');
        assert.ok(form.generate);
        assert.equal(form.generateDisabled, true);
    });

    test('rejects a page without the form', () => {
        assert.throws(() => parseForm('<html><body>Maintenance</body></html>'), StarterServiceError);
    });

    test('maps Jakarta EE versions to the values the service binds', () => {
        assert.equal(serviceJakartaVersion('11'), '11.0');
        assert.equal(serviceJakartaVersion('9.1'), '9.1');
        assert.equal(serviceJakartaVersion('8'), '8.0');
    });
});

describe('parsePartialResponse', () => {
    test('extracts updates, errors and redirects', () => {
        const partial = parsePartialResponse('<?xml version=\'1.0\'?><partial-response><changes>'
            + '<update id="f"><![CDATA[<form id="f"></form>]]></update>'
            + '<update id="j_id1:jakarta.faces.ViewState:0"><![CDATA[abc==]]></update>'
            + '</changes></partial-response>');
        assert.equal(partial.updates.get('f'), '<form id="f"></form>');
        assert.equal(partial.updates.get('j_id1:jakarta.faces.ViewState:0'), 'abc==');

        const error = parsePartialResponse('<partial-response><error><error-name>x</error-name><error-message><![CDATA[boom]]></error-message></error></partial-response>');
        assert.equal(error.error, 'boom');

        const redirect = parsePartialResponse('<partial-response><redirect url="/index.xhtml?a=1&amp;b=2"></redirect></partial-response>');
        assert.equal(redirect.redirect, '/index.xhtml?a=1&b=2');
    });
});

/** The state of the fake starter's view, carried in the view state like client-side state saving does. */
interface ViewState {
    jakartaVersion?: string;
    profile?: string;
    javaVersion?: string;
    docker: boolean;
    runtime?: string;
}

/**
 * A fake of the hosted starter's Faces form, following Project.java: each
 * change resets the fields after it, and disabled fields are ignored.
 */
class FakeStarter {
    readonly server = http.createServer((request, response) => this.handle(request, response));
    readonly requests: { ajax: boolean; userAgent?: string; parameters: URLSearchParams }[] = [];
    zip = Buffer.from('PK fake zip');

    get url(): string {
        return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    }

    private encode(state: ViewState): string {
        return Buffer.from(JSON.stringify(state)).toString('base64');
    }

    private render(state: ViewState): string {
        // The service binds the version to a double ("10.0"); the rules use the archetype's values ("10").
        const ee = state.jakartaVersion?.replace(/\.0$/, '') as JakartaVersion | undefined;
        const option = (value: string, label: string, disabled = false) =>
            `<option value="${value}"${disabled ? ' disabled="disabled"' : ''}>${label}</option>`;
        const select = (id: string, label: string, disabled: boolean, options: string) =>
            `<label>${label}</label><select id="f:${id}_input" name="f:${id}_input" tabindex="-1" aria-hidden="true" aria-label="${label}"${disabled ? ' disabled="disabled"' : ''} onchange="PrimeFaces.ab({s:&quot;f:${id}&quot;})">${options}</select>`;
        const versions = ['11.0', '10.0', '9.1', '9.0', '8.0'].map((value) => option(value, `Jakarta EE ${value}`)).join('');
        const profiles = (['full', 'web', 'core'] as Profile[])
            .map((profile) => option(profile, profile, !ee || !profileAvailability(ee, profile).available)).join('');
        const javas = (['21', '17', '11', '8'] as JavaVersion[])
            .map((java) => option(java, `Java SE ${java}`, !ee || !javaAvailability(ee, java).available)).join('');
        const runtimes = RUNTIMES.map((runtime) => option(runtime.value, runtime.label, !state.javaVersion || !runtimeAvailability({
            jakartaVersion: ee!,
            profile: state.profile as Profile,
            javaVersion: state.javaVersion as JavaVersion,
            docker: state.docker,
        }, runtime.value).available)).join('');
        const dockerDisabled = state.javaVersion ? '' : ' disabled="disabled"';
        const generateDisabled = state.runtime ? '' : ' disabled="disabled"';
        return '<form id="f" name="f" method="post" action="/index.xhtml" enctype="application/x-www-form-urlencoded">'
            + '<input type="hidden" name="f" value="f" />'
            + select('v', 'Jakarta EE version', false, option('0.0', '-- Select --', true) + versions)
            + select('p', 'Jakarta EE Profile', !state.jakartaVersion, option('', '-- Select --', true) + profiles)
            + select('j', 'Java SE version', !state.profile, option('0', '-- Select --', true) + javas)
            + select('r', 'Runtime', !state.javaVersion, option('', '-- Select --', true) + runtimes)
            + `<input id="f:d:0" name="f:d" type="radio" value="false"${state.docker ? '' : ' checked="checked"'}${dockerDisabled} />`
            + `<input id="f:d:1" name="f:d" type="radio" value="true"${state.docker ? ' checked="checked"' : ''}${dockerDisabled} />`
            + '<input id="f:groupIdInput" name="f:groupIdInput" type="text" value="org.eclipse" />'
            + '<input id="f:artifactIdInput" name="f:artifactIdInput" type="text" value="jakartaee-hello-world" />'
            + `<button id="f:gen" name="f:gen" class="ui-button" onclick="" type="submit"${generateDisabled}><span>Generate Project</span></button>`
            + `<input type="hidden" name="jakarta.faces.ViewState" id="j_id1:jakarta.faces.ViewState:0" value="${this.encode(state)}" autocomplete="off" />`
            + '</form>';
    }

    private handle(request: http.IncomingMessage, response: http.ServerResponse): void {
        let body = '';
        request.on('data', (chunk: Buffer) => {
            body += chunk.toString();
        });
        request.on('end', () => {
            if (request.method === 'GET') {
                response.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'JSESSIONID=session-1; path=/' });
                response.end(`<html><body><form id="newsletter" action="https://example.com/subscribe"></form>${this.render({ docker: false })}</body></html>`);
                return;
            }
            if (request.headers.cookie !== 'JSESSIONID=session-1') {
                response.writeHead(403).end('no session');
                return;
            }

            const parameters = new URLSearchParams(body);
            const ajax = request.headers['faces-request'] === 'partial/ajax';
            this.requests.push({ ajax, userAgent: request.headers['user-agent'], parameters });
            const state = JSON.parse(Buffer.from(parameters.get('jakarta.faces.ViewState') ?? '', 'base64').toString()) as ViewState;

            if (ajax) {
                const source = parameters.get('jakarta.faces.source');
                if (source === 'f:v') {
                    Object.assign(state, { jakartaVersion: parameters.get('f:v_input'), profile: undefined, javaVersion: undefined, docker: false, runtime: undefined });
                } else if (source === 'f:p' && state.jakartaVersion) {
                    Object.assign(state, { profile: parameters.get('f:p_input'), javaVersion: undefined, docker: false, runtime: undefined });
                } else if (source === 'f:j' && state.profile) {
                    Object.assign(state, { javaVersion: parameters.get('f:j_input'), docker: false, runtime: undefined });
                } else if (source === 'f:d' && state.javaVersion) {
                    Object.assign(state, { docker: parameters.get('f:d') === 'true', runtime: undefined });
                } else if (source === 'f:r' && state.javaVersion) {
                    state.runtime = parameters.get('f:r_input') ?? undefined;
                }
                response.writeHead(200, { 'Content-Type': 'text/xml' });
                response.end('<?xml version=\'1.0\' encoding=\'UTF-8\'?>\n<partial-response><changes>'
                    + `<update id="f"><![CDATA[\n${this.render(state)}]]></update>`
                    + `<update id="j_id1:jakarta.faces.ViewState:0"><![CDATA[${this.encode(state)}]]></update>`
                    + '</changes></partial-response>');
                return;
            }

            if (!state.runtime || !parameters.has('f:gen')) {
                response.writeHead(200, { 'Content-Type': 'text/html' }).end(this.render(state));
                return;
            }
            const artifactId = parameters.get('f:artifactIdInput');
            response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${artifactId}.zip"` });
            response.end(this.zip);
        });
    }
}

describe('StarterServiceClient', () => {
    const fake = new FakeStarter();
    before(() => new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve)));
    after(() => new Promise<void>((resolve) => fake.server.close(() => resolve())));

    const project: ProjectOptions = {
        jakartaVersion: '10',
        profile: 'full',
        javaVersion: '17',
        runtime: 'glassfish' as Runtime,
        docker: true,
        groupId: 'com.example',
        artifactId: 'demo',
    };

    test('replays the selections and downloads the project', async () => {
        fake.requests.length = 0;
        const messages: string[] = [];
        const client = new StarterServiceClient({ baseUrl: fake.url, userAgent: 'test-agent', log: (message) => messages.push(message) });
        const zip = await client.generate(project);

        assert.deepEqual(zip, fake.zip);
        assert.deepEqual(fake.requests.map((request) => request.parameters.get('jakarta.faces.source') ?? 'submit'),
            ['f:v', 'f:p', 'f:j', 'f:d', 'f:r', 'submit']);
        assert.ok(fake.requests.every((request) => request.userAgent === 'test-agent'));
        const submit = fake.requests.at(-1)!.parameters;
        assert.equal(submit.get('f:v_input'), '10.0');
        assert.equal(submit.get('f:d'), 'true');
        assert.equal(submit.get('f:groupIdInput'), 'com.example');
        assert.equal(submit.get('f:artifactIdInput'), 'demo');
        assert.ok(messages.includes('Selecting Runtime: GlassFish'));
    });

    test('skips the Docker request when Docker is not wanted', async () => {
        fake.requests.length = 0;
        const client = new StarterServiceClient({ baseUrl: fake.url, userAgent: 'test-agent' });
        await client.generate({ ...project, runtime: 'payara', docker: false });
        assert.deepEqual(fake.requests.map((request) => request.parameters.get('jakarta.faces.source') ?? 'submit'),
            ['f:v', 'f:p', 'f:j', 'f:r', 'submit']);
    });

    test('fails clearly when the service does not offer a choice', async () => {
        const client = new StarterServiceClient({ baseUrl: fake.url, userAgent: 'test-agent' });
        await assert.rejects(
            client.generate({ ...project, jakartaVersion: '11', javaVersion: '17', runtime: 'glassfish', docker: false }),
            /does not offer "GlassFish" for "Runtime"/,
        );
    });

    test('reports an unreachable service', async () => {
        const client = new StarterServiceClient({ baseUrl: 'http://127.0.0.1:9', userAgent: 'test-agent' });
        await assert.rejects(client.generate(project), (error: Error) =>
            error instanceof StarterServiceError && /Could not reach 127\.0\.0\.1:9/.test(error.message));
    });
});
