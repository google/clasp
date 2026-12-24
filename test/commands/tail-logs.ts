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

// This file contains tests for the 'tail-logs' command.

import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';
import {expect} from 'chai';
import inquirer from 'inquirer';
import {afterEach, beforeEach, describe, it} from 'mocha';
import mockfs from 'mock-fs';
import sinon from 'sinon';
import {runCommand} from '../../test/commands/utils.js';
import {mockListLogEntries, mockOAuthRefreshRequest, resetMocks, setupMocks} from '../../test/mocks.js';
import {forceInteractiveMode} from '../../test/mocks.js';
import {useChaiExtensions} from '../helpers.js';

useChaiExtensions();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Tail logs command', function () {
  beforeEach(function () {
    setupMocks();
    mockOAuthRefreshRequest();
  });

  afterEach(function () {
    resetMocks();
  });

  describe('With project, authenticated', function () {
    beforeEach(function () {
      mockfs({
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-gcp-project.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
    });

    it('should print logs', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const out = await runCommand(['tail-logs']);
      expect(out.stdout).to.contain('INFO');
      expect(out.stdout).to.contain('myFunction');
      expect(out.stdout).to.contain('test log');
    });

    it('should print logs as valid JSON', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const out = await runCommand(['tail-logs', '--json']);
      expect(out.stdout).to.not.contain('PAST');
      const lines = out.stdout.trim().split('\n');
      expect(lines).to.have.length(1);
      const entry = JSON.parse(lines[0]);
      expect(entry.severity).to.equal('INFO');
      expect(entry.resource.labels.function_name).to.equal('myFunction');
      expect(entry.textPayload).to.equal('test log');
    });

    it('should print one JSON object per log entry', async function () {
      const entries = ['first log', 'second log'].map((textPayload, index) => ({
        timestamp: `2023-10-27T10:00:0${index}Z`,
        logName: 'projects/mock-gcp-project/logs/stdout',
        severity: 'INFO',
        insertId: `test-insert-id-${index}`,
        resource: {
          type: 'app_script_function',
          labels: {project_id: 'mock-gcp-project', function_name: 'myFunction'},
        },
        textPayload,
      }));
      mockListLogEntries({projectId: 'mock-gcp-project', entries});
      const out = await runCommand(['tail-logs', '--json']);
      const lines = out.stdout.trim().split('\n');
      expect(lines).to.have.length(2);
      expect(lines.map(line => JSON.parse(line).textPayload)).to.have.members(['first log', 'second log']);
    });

    it('should print logs without timestamps', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const out = await runCommand(['tail-logs', '--simplified']);
      expect(out.stdout).to.contain('INFO');
      expect(out.stdout).to.contain('myFunction');
      expect(out.stdout).to.contain('test log');
      expect(out.stdout).to.not.contain('GMT');
    });

    it('should prompt for project id', async function () {
      mockfs({
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      forceInteractiveMode(true);
      sinon.stub(inquirer, 'prompt').resolves({projectId: 'mock-gcp-project'});
      const out = await runCommand(['tail-logs']);
      expect(out.stdout).to.contain('INFO');
    });

    it('should use alias', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const out = await runCommand(['logs']);
      expect(out.stdout).to.contain('INFO');
    });

    it('should exit gracefully on SIGINT when watching', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const realSetTimeout = globalThis.setTimeout;
      const initialSigintCount = process.listenerCount('SIGINT');
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      });
      try {
        const commandPromise = runCommand(['tail-logs', '--watch']);
        while (process.listenerCount('SIGINT') === initialSigintCount) {
          await new Promise(resolve => realSetTimeout(resolve, 10));
        }
        process.emit('SIGINT', 'SIGINT');
        const out = await commandPromise;
        expect(out.stdout).to.contain('INFO');
        expect(clock.countTimers()).to.equal(0);
      } finally {
        clock.restore();
      }
    });

    it('should log transient polling errors and continue watching until SIGTERM', async function () {
      mockListLogEntries({
        projectId: 'mock-gcp-project',
      });
      const realSetTimeout = globalThis.setTimeout;
      const initialSigtermCount = process.listenerCount('SIGTERM');
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      });
      try {
        const commandPromise = runCommand(['tail-logs', '--watch']);
        while (process.listenerCount('SIGTERM') === initialSigtermCount) {
          await new Promise(resolve => realSetTimeout(resolve, 10));
        }
        // Advance to trigger the first poll without a mocked response so it rejects.
        await clock.tickAsync(6000);
        process.emit('SIGTERM', 'SIGTERM');
        const out = await commandPromise;
        expect(out.stdout).to.contain('INFO');
        expect(out.stderr).to.not.equal('');
        expect(clock.countTimers()).to.equal(0);
      } finally {
        clock.restore();
      }
    });
  });
  describe('Without project, authenticated', function () {
    beforeEach(function () {
      mockfs({
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
    });

    it('should reject missing project id', async function () {
      forceInteractiveMode(false);
      const out = await runCommand(['tail-logs']);
      expect(out.stderr).to.contain('not set');
    });
  });
});
