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

// This file lets clasp take its login from an environment variable instead of
// ~/.clasprc.json, so the login can live in a password manager (for example,
// `export CLASP_CREDENTIALS=$(op read op://Private/clasp/credential)`) and
// never be written to disk in plain text.
//
// The variable holds a credential encoded by `encodeCredential`: the JSON of a
// StoredCredential, gzip-compressed, then base64-encoded. `EnvCredentialStore`
// serves that one credential for every user key and keeps refreshed access
// tokens in memory only. `MemoryCredentialStore` holds credentials during
// `clasp login` until the user chooses where they should go.

import {gunzipSync, gzipSync} from 'zlib';
import {CredentialStore, StoredCredential} from './credential_store.js';

/** Name of the environment variable that holds an encoded credential. */
export const CREDENTIALS_ENV_VAR = 'CLASP_CREDENTIALS';

/**
 * Encodes a credential for CLASP_CREDENTIALS. Short-lived fields (access
 * token, expiry, ID token) are dropped: clasp gets a fresh access token from
 * the refresh token when it needs one.
 * @param {StoredCredential} credential - The credential to encode.
 * @returns {string} base64 of the gzip-compressed JSON.
 */
export function encodeCredential(credential: StoredCredential): string {
  const {access_token: _a, expiry_date: _e, id_token: _i, ...durable} = credential;
  return gzipSync(Buffer.from(JSON.stringify(durable), 'utf8')).toString('base64');
}

/**
 * Decodes a credential produced by `encodeCredential`.
 * @param {string} encoded - base64 of the gzip-compressed JSON.
 * @returns {StoredCredential} The credential.
 * @throws {Error} If the value is not a valid encoded credential.
 */
export function decodeCredential(encoded: string): StoredCredential {
  let credential: unknown;
  try {
    credential = JSON.parse(gunzipSync(Buffer.from(encoded.trim(), 'base64')).toString('utf8'));
  } catch (_err) {
    throw new Error(
      `${CREDENTIALS_ENV_VAR} is set but is not a valid clasp credential. ` +
        `Run "clasp login" and choose to print the credential to get a new value.`,
    );
  }
  if (!credential || typeof credential !== 'object' || !(credential as StoredCredential).refresh_token) {
    throw new Error(`${CREDENTIALS_ENV_VAR} does not contain a refresh token. Run "clasp login" again.`);
  }
  return credential as StoredCredential;
}

/**
 * A credential store backed by the CLASP_CREDENTIALS environment variable.
 * It never writes to disk: refreshed tokens are kept in memory for the life
 * of the process, and delete only forgets the credential in memory.
 */
export class EnvCredentialStore implements CredentialStore {
  private credential: StoredCredential | null;

  constructor(encoded: string) {
    this.credential = decodeCredential(encoded);
  }

  async save(_user: string, credentials: StoredCredential) {
    this.credential = credentials;
  }

  async delete(_user: string) {
    this.credential = null;
  }

  async deleteAll() {
    this.credential = null;
  }

  async load(_user: string): Promise<StoredCredential | null> {
    return this.credential;
  }
}

/** An in-memory credential store, keyed by user. Nothing is persisted. */
export class MemoryCredentialStore implements CredentialStore {
  private tokens = new Map<string, StoredCredential>();

  async save(user: string, credentials: StoredCredential) {
    this.tokens.set(user, credentials);
  }

  async delete(user: string) {
    this.tokens.delete(user);
  }

  async deleteAll() {
    this.tokens.clear();
  }

  async load(user: string): Promise<StoredCredential | null> {
    return this.tokens.get(user) ?? null;
  }
}
