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

import os from 'os';
import path from 'path';
import {expect} from 'chai';
import fs from 'fs/promises';
import {describe, it} from 'mocha';
import {initClaspInstance} from '../../src/core/clasp.js';
import {useChaiExtensions} from '../helpers.js';

useChaiExtensions();

async function withTempDir<T>(prefix: string, fn: (tempDir: string) => Promise<T>): Promise<T> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(tempDir);
  } finally {
    await fs.rm(tempDir, {recursive: true, force: true});
  }
}

async function inTempWorkingDir<T>(prefix: string, fn: (workingDir: string) => Promise<T>): Promise<T> {
  return withTempDir(prefix, async tempDir => {
    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      return await fn(process.cwd());
    } finally {
      process.chdir(originalCwd);
    }
  });
}

async function writeProject(dir: string, config: object, files: Record<string, string> = {}) {
  await fs.mkdir(dir, {recursive: true});
  await fs.writeFile(path.join(dir, '.clasp.json'), JSON.stringify(config));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content);
  }
}

describe('Clasp core real filesystem behavior', function () {
  it('should fail with a controlled error when --project path does not exist', async function () {
    await withTempDir('clasp-project-path-', async tempDir => {
      const invalidProjectPath = path.join(tempDir, 'missing', '.clasp.json');
      await expect(initClaspInstance({configFile: invalidProjectPath})).to.eventually.be.rejectedWith(
        `Invalid --project path: ${invalidProjectPath}. File or directory does not exist.`,
      );
    });
  });

  it('should accept a relative --project path when rootDir is "."', async function () {
    await inTempWorkingDir('clasp-relative-project-', async workingDir => {
      await writeProject('project', {scriptId: 'mock-script-id', rootDir: '.'});

      const clasp = await initClaspInstance({configFile: 'project'});

      expect(clasp.files.contentDir).to.equal(path.join(workingDir, 'project'));
    });
  });

  it('should accept a relative --project path when rootDir is empty', async function () {
    await inTempWorkingDir('clasp-relative-project-empty-root-dir-', async workingDir => {
      await writeProject('project', {scriptId: 'mock-script-id', rootDir: ''});

      const clasp = await initClaspInstance({configFile: 'project'});

      expect(clasp.files.contentDir).to.equal(path.join(workingDir, 'project'));
    });
  });

  it('should still reject a srcDir that escapes the project root when --project is relative', async function () {
    await inTempWorkingDir('clasp-relative-project-escape-', async () => {
      await writeProject('project', {scriptId: 'mock-script-id', rootDir: '..'});

      await expect(initClaspInstance({configFile: 'project'})).to.eventually.be.rejectedWith(
        'Security Error: srcDir ".." escapes project root.',
      );
    });
  });

  it('should let create and clone keep the project folder as content dir when --project is relative', async function () {
    await inTempWorkingDir('clasp-relative-project-content-dir-', async workingDir => {
      await writeProject('project', {scriptId: 'mock-script-id', rootDir: '.'});
      const clasp = await initClaspInstance({configFile: 'project'});

      clasp.withContentDir('.');

      expect(clasp.files.contentDir).to.equal(path.join(workingDir, 'project'));
    });
  });

  it('should still require --allow-symlinks when --project goes through a symbolic link', async function () {
    if (process.platform === 'win32') {
      return this.skip();
    }
    await inTempWorkingDir('clasp-linked-project-', async () => {
      await writeProject('real', {scriptId: 'mock-script-id', rootDir: '.'}, {'Code.js': ''});
      await fs.symlink(path.resolve('real'), 'linked', 'dir');

      const clasp = await initClaspInstance({configFile: 'linked'});

      await expect(clasp.files.collectLocalFiles()).to.eventually.be.rejectedWith(
        'Security Error: Content directory is a symlink.',
      );
    });
  });

  it('should open a config whose absolute rootDir goes through the same symbolic link as --project', async function () {
    if (process.platform === 'win32') {
      return this.skip();
    }
    await inTempWorkingDir('clasp-linked-absolute-root-dir-', async () => {
      await writeProject('real', {scriptId: 'mock-script-id', rootDir: path.resolve('linked', 'src')});
      await fs.mkdir(path.join('real', 'src'));
      await fs.writeFile(path.join('real', 'src', 'appsscript.json'), JSON.stringify({timeZone: 'Asia/Tokyo'}));
      await fs.symlink(path.resolve('real'), 'linked', 'dir');

      const clasp = await initClaspInstance({configFile: 'linked', allowSymlinks: true});

      expect(await clasp.project.readManifest()).to.deep.equal({timeZone: 'Asia/Tokyo'});
    });
  });

  it('should fail with a controlled error when --ignore path does not exist', async function () {
    await withTempDir('clasp-ignore-path-', async tempDir => {
      const invalidIgnorePath = path.join(tempDir, 'missing', '.claspignore');
      await expect(initClaspInstance({rootDir: tempDir, ignoreFile: invalidIgnorePath})).to.eventually.be.rejectedWith(
        `Invalid --ignore path: ${invalidIgnorePath}. File or directory does not exist.`,
      );
    });
  });

  it('should surface settings write failures from setProjectId', async function () {
    await withTempDir('clasp-set-project-id-', async tempDir => {
      const missingRootDir = path.join(tempDir, 'missing-root');
      const clasp = await initClaspInstance({rootDir: missingRootDir});
      clasp.withScriptId('mock-script-id');
      await expect(clasp.project.setProjectId('mock-project-id')).to.eventually.be.rejectedWith('ENOENT');
    });
  });
});
