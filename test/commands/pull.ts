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

// This file contains tests for the 'pull' command.

import fs from 'fs';
import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';
import {expect} from 'chai';
import inquirer from 'inquirer';
import {afterEach, beforeEach, describe, it} from 'mocha';
import mockfs from 'mock-fs';
import sinon from 'sinon';
import {Files} from '../../src/core/files.js';
import {runCommand} from '../../test/commands/utils.js';
import {useChaiExtensions} from '../../test/helpers.js';
import {
  forceInteractiveMode,
  mockOAuthRefreshRequest,
  mockScriptDownload,
  mockScriptDownloadError,
  resetMocks,
  setupMocks,
} from '../../test/mocks.js';

useChaiExtensions();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Pull command', function () {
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
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
    });

    it('should pull files', async function () {
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull']);
      expect('appsscript.json').to.be.a.realFile;
      expect('Code.js').to.be.a.realFile;
      expect(out.stdout).to.contain('Pulled 2 files');
    });

    it('should pull files into the rootDir', async function () {
      mockfs({
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-dist.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull']);
      expect('dist/appsscript.json').to.be.a.realFile;
      expect('dist/Code.js').to.be.a.realFile;
      expect(fs.existsSync('dist/dist')).to.be.false;
      expect(out.stdout).to.contain('Pulled 2 files');
    });

    it('should delete unused files in rootDir when deleteUnusedFiles and force are used', async function () {
      mockfs({
        dist: {
          'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
          'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
          'local-only.js': 'console.log("local only");',
        },
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-dist.json')),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);
      expect(out.stdout).to.contain(`Deleted ${path.normalize('dist/local-only.js')}`);
      expect(out.stdout).to.contain('Pulled 2 files');
      expect('dist/local-only.js').to.not.be.a.realFile;
      expect('dist/Code.js').to.be.a.realFile;
      expect(fs.existsSync('dist/dist')).to.be.false;
    });

    it('should pull a specific version', async function () {
      mockScriptDownload({
        scriptId: 'mock-script-id',
        version: 3,
      });
      const out = await runCommand(['pull', '--versionNumber', '3']);
      expect('appsscript.json').to.be.a.realFile;
      expect('Code.js').to.be.a.realFile;
      expect(out.stdout).to.contain('Pulled 2 files');
    });

    it('should handle script download error', async function () {
      mockScriptDownloadError({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull']);
      expect(out.stdout).to.not.contain('Pulled 2 files');
      expect(out.exitCode).to.not.equal(0);
    });

    it('should prompt to delete unused files and delete when confirmed', async function () {
      mockfs({
        'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
        'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        'local-only.js': 'console.log("local only");',
        'ignored.txt': 'ignored file',
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      forceInteractiveMode(true);
      const promptStub = sinon.stub(inquirer, 'prompt').resolves({deleteFile: true});
      const out = await runCommand(['pull', '--deleteUnusedFiles']);
      sinon.assert.called(promptStub);
      expect(out.stdout).to.contain('Deleted local-only.js');
      expect(out.stdout).to.contain('Pulled 2 files');
      expect('local-only.js').to.not.be.a.realFile;
      expect('ignored.txt').to.be.a.realFile;
    });

    it('should prompt to delete unused files and not delete when not confirmed', async function () {
      mockfs({
        'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
        'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        'local-only.js': 'console.log("local only");',
        'ignored.txt': 'ignored file',
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      forceInteractiveMode(true);
      const promptStub = sinon.stub(inquirer, 'prompt').resolves({deleteFile: false});
      const out = await runCommand(['pull', '--deleteUnusedFiles']);
      sinon.assert.called(promptStub);
      expect(out.stdout).to.not.contain('Deleted local-only.js');
      expect(out.stdout).to.contain('Pulled 2 files');
      expect('local-only.js').to.be.a.realFile;
      expect('ignored.txt').to.be.a.realFile;
    });

    it('should delete unused files without prompting when force flag is used', async function () {
      mockfs({
        'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
        'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        'local-only.js': 'console.log("local only");',
        'ignored.txt': 'ignored file',
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const promptStub = sinon.stub(inquirer, 'prompt').resolves({deleteFile: true});
      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);
      sinon.assert.notCalled(promptStub);
      expect(out.stdout).to.contain('Pulled 2 files');
      expect('local-only.js').to.not.be.a.realFile;
      expect('ignored.txt').to.be.a.realFile;
    });

    it('should skip deleting unused files that resolve outside the content directory', async function () {
      mockfs({
        'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
        'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
        '.clasp.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/dot-clasp-no-settings.json')),
        // Mock a file that attempts relative traversal path
        '../traversal.js': 'traversal file content',
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });

      mockScriptDownload({
        scriptId: 'mock-script-id',
      });

      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);

      // The traversal file should not be touched
      expect('../traversal.js').to.be.a.realFile();
      expect(out.stdout).to.not.contain(`Deleted ${path.normalize('../traversal.js')}`);
    });

    it('should skip deleting unused files that have a symbolic link in their parent path', async function () {
      mockfs({
        src: {
          'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
          'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
          subdir: mockfs.symlink({
            path: '../outside_dir',
          }),
        },
        '.clasp.json': JSON.stringify({
          scriptId: 'mock-script-id',
          rootDir: 'src',
        }),
        // outside_dir is outside src
        outside_dir: {
          'exploit.js': 'sensitive content',
        },
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });

      mockScriptDownload({
        scriptId: 'mock-script-id',
      });

      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);

      // The file inside the symlinked directory should not be deleted
      expect('outside_dir/exploit.js').to.be.a.realFile();
      expect(out.stdout).to.not.contain(`Deleted ${path.normalize('subdir/exploit.js')}`);
    });

    it('should skip deleting unused files that are symbolic links', async function () {
      mockfs({
        src: {
          'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
          'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
          'local-only.js': mockfs.symlink({
            path: '../outside_file.js',
          }),
        },
        '.clasp.json': JSON.stringify({
          scriptId: 'mock-script-id',
          rootDir: 'src',
        }),
        'outside_file.js': 'do not delete',
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });

      mockScriptDownload({
        scriptId: 'mock-script-id',
      });

      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);

      // The symlink/file itself might be skipped from deletion, or at least the target file is intact
      expect('outside_file.js').to.be.a.realFile();
      expect(fs.readFileSync('outside_file.js', 'utf8')).to.equal('do not delete');
      expect(out.stdout).to.not.contain('Deleted local-only.js');
    });

    it('should throw Security Error when attempting deletion of unsafe files', async function () {
      mockfs({
        src: {
          'appsscript.json': mockfs.load(path.resolve(__dirname, '../../test/fixtures/appsscript-no-services.json')),
          'Code.js': mockfs.load(path.resolve(__dirname, '../../test/fixtures/Code.js')),
        },
        '.clasp.json': JSON.stringify({
          scriptId: 'mock-script-id',
          rootDir: 'src',
        }),
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });

      mockScriptDownload({
        scriptId: 'mock-script-id',
      });

      const unsafePath = path.normalize('../outside_file.js');
      // Stub collectLocalFiles to return a traversal file
      sinon.stub(Files.prototype, 'collectLocalFiles').resolves({
        files: [
          {
            localPath: unsafePath,
          },
        ],
        skipped: [],
      });

      const out = await runCommand(['pull', '--deleteUnusedFiles', '--force']);
      expect(out.exitCode).to.equal(1);
      expect(out.stderr).to.contain(`Security Error: Attempted to delete unsafe file: ${unsafePath}`);
    });

    it('should pull files as json', async function () {
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull', '--json']);
      const json = JSON.parse(out.stdout);
      expect(json.pulledFiles).to.be.an('array');
      expect(json.pulledFiles.length).to.equal(2);
    });
  });

  // Uses real files, because mock-fs paths are case-sensitive on all platforms.
  describe('With project, current directory in a different case than on disk', function () {
    const originalCwd = process.cwd();
    let projectDir: string;

    beforeEach(function () {
      if (process.platform !== 'win32') {
        this.skip();
      }
      mockfs.restore();
      projectDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'Clasp-Pull-')));
      fs.writeFileSync(path.join(projectDir, '.clasp.json'), JSON.stringify({scriptId: 'mock-script-id'}));
      fs.copyFileSync(
        path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        path.join(projectDir, '.clasprc.json'),
      );
      fs.mkdirSync(path.join(projectDir, 'Lib'));
      fs.writeFileSync(path.join(projectDir, 'Lib', 'local-only.js'), 'console.log("local only");');
      process.chdir(projectDir.toLowerCase());
    });

    afterEach(function () {
      process.chdir(originalCwd);
      if (projectDir) {
        fs.rmSync(projectDir, {recursive: true, force: true});
      }
    });

    it('should pull files and delete unused files', async function () {
      mockScriptDownload({
        scriptId: 'mock-script-id',
      });
      const out = await runCommand(['pull', '--auth', '.clasprc.json', '--deleteUnusedFiles', '--force']);
      expect(out.stdout).to.contain(`Deleted ${path.normalize('Lib/local-only.js')}`);
      expect(out.stdout).to.contain('Pulled 2 files');
      expect(fs.existsSync(path.join(projectDir, 'Code.js'))).to.be.true;
      expect(fs.existsSync(path.join(projectDir, 'Lib', 'local-only.js'))).to.be.false;
    });
  });

  describe('Without project, authenticated', function () {
    beforeEach(function () {
      mockfs({
        [path.resolve(os.homedir(), '.clasprc.json')]: mockfs.load(
          path.resolve(__dirname, '../../test/fixtures/dot-clasprc-authenticated.json'),
        ),
      });
    });

    it('should reject missing project id', async function () {
      const out = await runCommand(['pull']);
      expect(out.stderr).to.contain('not found');
    });
  });
});
