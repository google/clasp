// Copyright 2025 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// This file contains tests for the main program setup, ensuring all commands
// are correctly registered.

import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';
import {expect} from 'chai';
import {afterEach, beforeEach, describe, it} from 'mocha';
import mockfs from 'mock-fs';

import {makeProgram} from '../../src/commands/program.js';
import {mockOAuthRefreshRequest, resetMocks, setupMocks} from '../mocks.js';
import {runCommand} from './utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Consistency between imported and registered commands', () => {
  const expectedCommands = [
    'add-library',
    'clone-script',
    'create-deployment',
    'create-script',
    'create-version',
    'delete-script',
    'delete-deployment',
    'disable-api',
    'enable-api',
    'list-apis',
    'list-deployments',
    'list-scripts',
    'list-versions',
    'login',
    'logout',
    'open-api-console',
    'open-container',
    'open-credentials-setup',
    'open-logs',
    'open-script',
    'open-web-app',
    'pull',
    'push',
    'run-function',
    'setup-logs',
    'show-authorized-user',
    'show-file-status',
    'start-mcp-server',
    'tail-logs',
    'update-deployment',
  ];

  it('should register all imported commands', () => {
    const program = makeProgram();

    const registeredCommands = program.commands.map(cmd => cmd.name());
    for (const cmdName of expectedCommands) {
      expect(registeredCommands).to.contain(cmdName);
    }
  });

  it('should have the same number of registered commands as imports', () => {
    const program = makeProgram();
    expect(program.commands).to.length(expectedCommands.length);
  });
});

describe('Unknown commands', () => {
  it('should print help when an unknown command is provided', async () => {
    const result = await runCommand(['nonexistentcommand'], false);

    expect(result.stderr).to.contain('Unknown command "clasp nonexistentcommand"');
    expect(result.stdout).to.contain('Usage: clasp <command> [options]');

    // Also the global process.exitCode should be set to 1 by our patch
    expect(process.exitCode).to.equal(1);
    process.exitCode = 0; // reset for subsequent tests
  });
});

describe('Default OAuth client ID deprecation warning', () => {
  const expectedWarning =
    'The default OAuth client for Clasp will be disabled on March 1st, 2027. Reauthorize clasp using your own project and Client ID. See https://github.com/google/clasp#bring-your-own-projectcredentials';

  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.CLASP_SKIP_CLIENT_ID_WARNING;
    delete process.env.CLASP_SKIP_CLIENT_ID_WARNING;
    setupMocks();
    mockOAuthRefreshRequest();
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.CLASP_SKIP_CLIENT_ID_WARNING;
    } else {
      process.env.CLASP_SKIP_CLIENT_ID_WARNING = originalEnv;
    }
    resetMocks();
  });

  it('should warn on stderr when authorized with the default client ID', async () => {
    mockfs({
      '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
      [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
        path.resolve(__dirname, '../fixtures/dot-clasprc-authenticated.json'),
      ),
    });

    const result = await runCommand(['show-authorized-user', '--json'], false);
    expect(result.stderr).to.contain(expectedWarning);
  });

  it('should suppress the warning when --skip-client-id-warning is passed', async () => {
    mockfs({
      '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
      [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
        path.resolve(__dirname, '../fixtures/dot-clasprc-authenticated.json'),
      ),
    });

    const result = await runCommand(['show-authorized-user', '--json', '--skip-client-id-warning'], false);
    expect(result.stderr).to.not.contain(expectedWarning);
  });

  it('should suppress the warning when CLASP_SKIP_CLIENT_ID_WARNING is set', async () => {
    process.env.CLASP_SKIP_CLIENT_ID_WARNING = '1';
    mockfs({
      '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
      [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
        path.resolve(__dirname, '../fixtures/dot-clasprc-authenticated.json'),
      ),
    });

    const result = await runCommand(['show-authorized-user', '--json'], false);
    expect(result.stderr).to.not.contain(expectedWarning);
  });

  it('should not warn when authorized with a user-provided client ID', async () => {
    mockfs({
      '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
      [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
        path.resolve(__dirname, '../fixtures/dot-clasprc-authenticated-custom-client.json'),
      ),
    });

    const result = await runCommand(['show-authorized-user', '--json'], false);
    expect(result.stderr).to.not.contain(expectedWarning);
  });

  it('should not warn when not logged in', async () => {
    mockfs({
      '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
    });

    const result = await runCommand(['show-authorized-user', '--json'], false);
    expect(result.stderr).to.not.contain(expectedWarning);
  });
});
