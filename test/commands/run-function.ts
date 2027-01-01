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

    for (const params of ['', 'null', '{}', '1', '"hello"', '[']) {
      it(`should reject --params ${JSON.stringify(params)} before running the function`, async function () {
        const execution = nock('https://script.googleapis.com').post('/v1/scripts/mock-script-id:run').reply(200, {});
        const out = await runCommand(['run-function', 'myFunction', '--params', params], false);
        expect(out.exitCode).to.equal(1);
        expect(out.stderr).to.include('--params must be a JSON array');
        expect(execution.isDone()).to.be.false;
      });
    }

    it('should preserve mixed values in a JSON parameter array', async function () {
      const params = ['hello', 42, {key: 'value'}, false, null];
      const execution = nock('https://script.googleapis.com')
        .post('/v1/scripts/mock-script-id:run', {function: 'myFunction', parameters: params, devMode: true})
        .reply(200, {done: true, response: {result: 'ok'}});
      const out = await runCommand(['run-function', 'myFunction', '-p', JSON.stringify(params)], false);
      expect(out.exitCode).to.equal(0);
      expect(execution.isDone()).to.be.true;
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
