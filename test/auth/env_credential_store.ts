// Copyright 2026 Google LLC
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

// Tests for reading clasp credentials from the CLASP_CREDENTIALS environment
// variable: the encoding round trip, rejection of bad values, that initAuth
// prefers the variable over the credentials file, and that refreshed tokens
// are never written to disk.

import fs from 'fs';
import os from 'os';
import path from 'path';
import {expect} from 'chai';
import {afterEach, beforeEach, describe, it} from 'mocha';

import {initAuth} from '../../src/auth/auth.js';
import {
  CREDENTIALS_ENV_VAR,
  EnvCredentialStore,
  decodeCredential,
  encodeCredential,
} from '../../src/auth/env_credential_store.js';
import {formatEnvCredentialInstructions} from '../../src/commands/login.js';

const credential = {
  type: 'authorized_user',
  client_id: 'client-id',
  client_secret: 'client-secret',
  refresh_token: 'refresh-token',
  access_token: 'short-lived-access-token',
  expiry_date: 1234,
};

describe('CLASP_CREDENTIALS encoding', function () {
  it('round-trips the durable fields and drops short-lived ones', function () {
    const decoded = decodeCredential(encodeCredential(credential));
    expect(decoded).to.deep.equal({
      type: 'authorized_user',
      client_id: 'client-id',
      client_secret: 'client-secret',
      refresh_token: 'refresh-token',
    });
  });

  it('is single-line base64', function () {
    expect(encodeCredential(credential)).to.match(/^[A-Za-z0-9+/]+=*$/);
  });

  it('tolerates surrounding whitespace, as from a password manager', function () {
    expect(decodeCredential(`  ${encodeCredential(credential)}\n`).refresh_token).to.equal('refresh-token');
  });

  it('rejects a value that is not an encoded credential', function () {
    expect(() => decodeCredential('not-a-credential')).to.throw(/not a valid clasp credential/);
  });

  it('rejects a credential without a refresh token', function () {
    const {refresh_token: _r, ...noRefresh} = credential;
    expect(() => decodeCredential(encodeCredential(noRefresh))).to.throw(/refresh token/);
  });
});

describe('EnvCredentialStore', function () {
  it('serves the credential for any user and keeps saves in memory', async function () {
    const store = new EnvCredentialStore(encodeCredential(credential));
    expect((await store.load('default'))?.refresh_token).to.equal('refresh-token');
    expect((await store.load('someone-else'))?.refresh_token).to.equal('refresh-token');
    await store.save('default', {...credential, access_token: 'new'});
    expect((await store.load('default'))?.access_token).to.equal('new');
    await store.delete('default');
    expect(await store.load('default')).to.equal(null);
  });
});

describe('initAuth with CLASP_CREDENTIALS', function () {
  let authFile: string;
  let saved: string | undefined;

  beforeEach(function () {
    saved = process.env[CREDENTIALS_ENV_VAR];
    authFile = path.join(os.tmpdir(), `clasprc-env-test-${process.pid}-${Date.now()}.json`);
  });

  afterEach(function () {
    if (saved === undefined) {
      delete process.env[CREDENTIALS_ENV_VAR];
    } else {
      process.env[CREDENTIALS_ENV_VAR] = saved;
    }
    fs.rmSync(authFile, {force: true});
  });

  it('uses the environment variable and never creates the credentials file', async function () {
    process.env[CREDENTIALS_ENV_VAR] = encodeCredential(credential);
    const auth = await initAuth({authFilePath: authFile});
    expect(auth.fromEnvironment).to.equal(true);
    expect(auth.credentials?.credentials.refresh_token).to.equal('refresh-token');

    // A token refresh must stay in memory.
    auth.credentials?.emit('tokens', {access_token: 'refreshed', expiry_date: 99});
    await new Promise(resolve => setImmediate(resolve));
    expect(fs.existsSync(authFile)).to.equal(false);
    expect((await auth.credentialStore?.load('default'))?.access_token).to.equal('refreshed');
  });

  it('prefers the environment variable over an existing credentials file', async function () {
    fs.writeFileSync(authFile, JSON.stringify({tokens: {default: {...credential, refresh_token: 'from-file'}}}));
    process.env[CREDENTIALS_ENV_VAR] = encodeCredential(credential);
    const auth = await initAuth({authFilePath: authFile});
    expect(auth.credentials?.credentials.refresh_token).to.equal('refresh-token');
  });

  it('falls back to the credentials file when the variable is unset', async function () {
    delete process.env[CREDENTIALS_ENV_VAR];
    fs.writeFileSync(authFile, JSON.stringify({tokens: {default: {...credential, refresh_token: 'from-file'}}}));
    const auth = await initAuth({authFilePath: authFile});
    expect(auth.fromEnvironment).to.equal(undefined);
    expect(auth.credentials?.credentials.refresh_token).to.equal('from-file');
  });
});

describe('formatEnvCredentialInstructions', function () {
  it('shows the export line and a 1Password command with the value', function () {
    const text = formatEnvCredentialInstructions('ENCODED', 'user@example.com');
    expect(text).to.contain('export CLASP_CREDENTIALS=ENCODED');
    expect(text).to.contain("op item create --category='API Credential'");
    expect(text).to.contain("'username=user@example.com'");
    expect(text).to.contain("'credential=ENCODED'");
    expect(text).to.contain("op read 'op://Private/clasp/credential'");
  });
});
