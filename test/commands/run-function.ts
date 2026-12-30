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

// This file contains tests for the 'run-function' command.

import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';
import {expect} from 'chai';
import {afterEach, beforeEach, describe, it} from 'mocha';
import mockfs from 'mock-fs';
import nock from 'nock';
import {useChaiExtensions} from '../helpers.js';
import {mockOAuthRefreshRequest, mockRunFunction, resetMocks, setupMocks} from '../mocks.js';
import {runCommand} from './utils.js';

useChaiExtensions();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Run function command', function () {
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
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../fixtures/dot-clasp-no-settings.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../fixtures/dot-clasprc-authenticated.json'),
        ),
      });
    });

    describe('when the script throws', function () {
      const error = {
        code: 3,
        message: 'Script execution failed',
        details: [{errorMessage: 'Invalid input', scriptStackTraceElements: [{function: 'myFunction', lineNumber: 2}]}],
      };
      let previousExitCode: typeof process.exitCode;

      beforeEach(function () {
        previousExitCode = process.exitCode;
        process.exitCode = 0;
      });

      afterEach(function () {
        process.exitCode = previousExitCode;
      });

      it('should report the exception and exit unsuccessfully', async function () {
        nock('https://script.googleapis.com').post('/v1/scripts/mock-script-id:run').reply(200, {done: true, error});
        const out = await runCommand(['run-function', 'myFunction']);
        expect(out.stderr).to.contain('Invalid input');
        expect(process.exitCode).to.equal(1);
      });

      it('should preserve the JSON error and exit unsuccessfully', async function () {
        nock('https://script.googleapis.com').post('/v1/scripts/mock-script-id:run').reply(200, {done: true, error});
        const out = await runCommand(['run-function', 'myFunction', '--json']);
        expect(JSON.parse(out.stdout)).to.eql({error});
        expect(process.exitCode).to.equal(1);
      });

      it('should report the API message when there are no execution details', async function () {
        nock('https://script.googleapis.com')
          .post('/v1/scripts/mock-script-id:run')
          .reply(200, {done: true, error: {message: error.message}});
        const out = await runCommand(['run-function', 'myFunction']);
        expect(out.stderr).to.contain(error.message);
        expect(process.exitCode).to.equal(1);
      });
    });

    it('should run a function as json', async function () {
      mockRunFunction({
        scriptId: 'mock-script-id',
        functionName: 'myFunction',
      });
      const out = await runCommand(['run-function', 'myFunction', '--json']);
      const json = JSON.parse(out.stdout);
      expect(json.response).to.equal('mock result');
      expect(json.error).to.be.undefined;
    });

    it('should run a non-dev function from an API executable deployment', async function () {
      nock('https://script.googleapis.com')
        .get('/v1/projects/mock-script-id/deployments')
        .query(true)
        .reply(200, {
          deployments: [
            {
              deploymentId: 'api-deployment-id',
              deploymentConfig: {scriptId: 'mock-script-id', manifestFileName: 'appsscript', versionNumber: 1},
              entryPoints: [{entryPointType: 'EXECUTION_API'}],
            },
          ],
        });
      mockRunFunction({
        scriptId: 'api-deployment-id',
        functionName: 'myFunction',
      });
      const out = await runCommand(['run-function', 'myFunction', '--nondev', '--json']);
      const json = JSON.parse(out.stdout);
      expect(json.response).to.equal('mock result');
      expect(json.error).to.be.undefined;
    });

    it('should pass an explicit deployment ID', async function () {
      mockRunFunction({
        scriptId: 'explicit-deployment-id',
        functionName: 'myFunction',
      });
      const out = await runCommand([
        'run-function',
        'myFunction',
        '--nondev',
        '--deployment-id',
        'explicit-deployment-id',
        '--json',
      ]);
      const json = JSON.parse(out.stdout);
      expect(json.response).to.equal('mock result');
      expect(json.error).to.be.undefined;
    });
  });
});
