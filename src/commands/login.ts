// Copyright 2019 Google LLC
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

// This file defines the 'login' command for the clasp CLI.

/**
 * Clasp command method bodies.
 */

import os from 'os';
import path from 'path';
import {Command, InvalidOptionArgumentError, Option} from 'commander';
import inquirer from 'inquirer';
import {AuthInfo, authorize, getUnauthorizedOuth2Client, getUserInfo} from '../auth/auth.js';
import {StoredCredential} from '../auth/credential_store.js';
import {CREDENTIALS_ENV_VAR, MemoryCredentialStore, encodeCredential} from '../auth/env_credential_store.js';
import {FileCredentialStore} from '../auth/file_credential_store.js';
import {Clasp} from '../core/clasp.js';
import {intl} from '../intl.js';
import {GlobalOptions, isInteractive} from './utils.js';
import {validateOptionInt} from './validate.js';

const DEFAULT_SCOPES = [
  // Default to clasp scopes
  'https://www.googleapis.com/auth/script.deployments', // Apps Script deployments
  'https://www.googleapis.com/auth/script.projects', // Apps Script management
  'https://www.googleapis.com/auth/script.webapp.deploy', // Apps Script Web Apps
  'https://www.googleapis.com/auth/drive.metadata.readonly', // Drive metadata
  'https://www.googleapis.com/auth/drive.file', // Create Drive files
  'https://www.googleapis.com/auth/service.management', // Cloud Project Service Management API
  'https://www.googleapis.com/auth/logging.read', // Cloud Logging logs
  'https://www.googleapis.com/auth/userinfo.email', // User email address
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/cloud-platform',
];

export const mergeScopes = (defaultScopes: readonly string[], projectScopes?: readonly string[]) => {
  const scopes = [...defaultScopes];
  if (projectScopes) {
    scopes.push(...projectScopes);
  }
  return [...new Set(scopes)];
};

export const parseExtraScopes = (value: string) => {
  const scopes = value.split(',').map(scope => scope.trim());
  if (scopes.length === 0 || scopes.some(scope => !scope)) {
    throw new InvalidOptionArgumentError('must be a comma-separated list of non-empty scopes.');
  }
  return scopes;
};

export const buildScopes = ({
  defaultScopes,
  manifestScopes,
  useProjectScopes,
  includeClaspScopes,
  extraScopes,
}: {
  readonly defaultScopes: readonly string[];
  readonly manifestScopes?: readonly string[];
  readonly useProjectScopes?: boolean;
  readonly includeClaspScopes?: boolean;
  readonly extraScopes?: readonly string[];
}) => {
  let scopes = [...defaultScopes];
  if (useProjectScopes) {
    scopes = manifestScopes ? [...manifestScopes] : scopes;
    if (includeClaspScopes) {
      scopes = mergeScopes(defaultScopes, scopes);
    }
  }
  if (extraScopes) {
    scopes = mergeScopes(scopes, extraScopes);
  }
  return scopes;
};

interface CommandOptions extends GlobalOptions {
  readonly localhost?: boolean;
  readonly creds?: string;
  readonly status?: boolean;
  readonly redirectPort?: number;
  readonly useProjectScopes?: boolean;
  readonly includeClaspScopes?: boolean;
  readonly extraScopes?: string[];
  readonly store?: CredentialDestination;
  readonly allowSymlinks?: boolean;
}

/** Where `clasp login` puts the credentials it obtains. */
export type CredentialDestination = 'file' | 'env';

/**
 * Builds the text shown when the user chooses to keep their credential in a
 * password manager: the environment variable to set, a 1Password `op` command
 * to store it, and how to read it back.
 * @param {string} encoded - The encoded credential.
 * @param {string | null} [email] - The signed-in user's email, if known.
 * @returns {string} Text to print.
 */
export function formatEnvCredentialInstructions(encoded: string, email?: string | null): string {
  const usernameField = email ? ` 'username=${email}'` : '';
  return [
    '',
    intl.formatMessage({
      defaultMessage: 'Your credentials were NOT saved to disk. To use them, set this environment variable:',
    }),
    '',
    `  export ${CREDENTIALS_ENV_VAR}=${encoded}`,
    '',
    intl.formatMessage({
      defaultMessage: 'To store them in 1Password with its command-line tool (op):',
    }),
    '',
    `  op item create --category='API Credential' --title='clasp' --vault='Private'${usernameField} 'credential=${encoded}'`,
    '',
    intl.formatMessage({
      defaultMessage: 'Then load them when needed, for example in a direnv .envrc file:',
    }),
    '',
    `  export ${CREDENTIALS_ENV_VAR}="$(op read 'op://Private/clasp/credential')"`,
    '',
    intl.formatMessage({
      defaultMessage:
        'This value is a long-lived login to your Google account. Treat it like a password: commands that contain it may be kept in your shell history.',
    }),
  ].join('\n');
}

async function chooseDestination(options: CommandOptions): Promise<CredentialDestination> {
  if (options.store) {
    return options.store;
  }
  if (options.json || !isInteractive()) {
    return 'file'; // Keep the long-standing behavior for scripts.
  }
  const answer = await inquirer.prompt([
    {
      type: 'list',
      name: 'destination',
      message: intl.formatMessage({
        defaultMessage: 'Where should clasp keep your credentials?',
      }),
      choices: [
        {
          name: intl.formatMessage({
            defaultMessage: 'Save them unencrypted in ~/.clasprc.json (anything running as you can read them)',
          }),
          value: 'file',
        },
        {
          name: intl.formatMessage(
            {
              defaultMessage: `Print them for a password manager, to be supplied in {envVar}`,
            },
            {envVar: CREDENTIALS_ENV_VAR},
          ),
          value: 'env',
        },
      ],
    },
  ]);
  return answer.destination;
}

export const command = new Command('login')
  .description('Log in to script.google.com')
  .option('--no-localhost', 'Do not run a local server, manually enter code instead')
  .option('--creds <file>', 'Relative path to OAuth client secret file (from GCP).')
  .option(
    '--use-project-scopes',
    'Use the scopes from the current project manifest. Used only when authorizing access for the run command.',
  )
  .option(
    '--include-clasp-scopes',
    'Include default clasp scopes in addition to project scopes. Can only be used with --use-project-scopes.',
  )
  .option('--extra-scopes <scopes>', 'Include additional OAuth scopes as a comma-separated list.', parseExtraScopes)
  .option('--redirect-port <port>', 'Specify a custom port for the redirect URL.', val =>
    validateOptionInt(val, 0, 65535),
  )
  .addOption(
    new Option(
      '--store <destination>',
      `Where to keep the credentials: "file" saves them in the credentials file (~/.clasprc.json by default); "env" prints them for a password manager, to be supplied in the ${CREDENTIALS_ENV_VAR} environment variable. Asks when omitted in an interactive terminal; otherwise "file".`,
    ).choices(['file', 'env']),
  )
  .action(async function (this: Command): Promise<void> {
    const options: CommandOptions = this.optsWithGlobals();
    const auth: AuthInfo = options.authInfo;
    const clasp: Clasp = options.clasp;

    if (!auth.credentialStore) {
      const msg = intl.formatMessage({
        defaultMessage: 'No credential store found, unable to login.',
      });
      this.error(msg);
    }

    if (auth.credentials) {
      if (!options.json) {
        const msg = intl.formatMessage({
          defaultMessage: 'Warning: You seem to already be logged in.',
        });
        console.error(msg);
      }
    }

    const useLocalhost = Boolean(options.localhost);

    const redirectPort = options.redirectPort;

    const oauth2Client = getUnauthorizedOuth2Client(options.creds);

    if (options.includeClaspScopes && !options.useProjectScopes) {
      const msg = intl.formatMessage({
        defaultMessage: '--include-clasp-scopes can only be used with --use-project-scopes.',
      });
      this.error(msg);
    }

    let manifestScopes: readonly string[] | undefined;
    if (options.useProjectScopes) {
      const manifest = await clasp.project.readManifest();
      manifestScopes = manifest.oauthScopes;
    }

    const scopes = buildScopes({
      defaultScopes: DEFAULT_SCOPES,
      manifestScopes,
      useProjectScopes: options.useProjectScopes,
      includeClaspScopes: options.includeClaspScopes,
      extraScopes: options.extraScopes,
    });

    if ((options.useProjectScopes || options.extraScopes) && !options.json) {
      const scopesLabel = intl.formatMessage({
        defaultMessage: 'Authorizing with the following scopes:',
      });
      console.log('');
      console.log(scopesLabel);
      for (const scope of scopes) {
        console.log(scope);
      }
    }

    // Hold the new credentials in memory until we know where they should go.
    const pending = new MemoryCredentialStore();
    const credentials = await authorize({
      store: pending,
      userKey: auth.user,
      oauth2Client,
      scopes,
      noLocalServer: !useLocalhost,
      redirectPort,
    });

    const user = await getUserInfo(credentials);
    const obtained = (await pending.load(auth.user)) as StoredCredential;
    const destination = await chooseDestination(options);

    let encoded: string | undefined;
    if (destination === 'env') {
      encoded = encodeCredential(obtained);
    } else {
      const filePath = auth.authFilePath ?? path.join(os.homedir(), '.clasprc.json');
      await new FileCredentialStore(filePath, options.allowSymlinks).save(auth.user, obtained);
      if (auth.fromEnvironment && !options.json) {
        const msg = intl.formatMessage(
          {
            defaultMessage: 'Note: {envVar} is set, so clasp will keep using it instead of {file} until you unset it.',
          },
          {envVar: CREDENTIALS_ENV_VAR, file: filePath},
        );
        console.error(msg);
      }
    }

    if (options.json) {
      const output = {
        email: user?.email,
        ...(encoded ? {credentials: encoded} : {}),
      };
      console.log(JSON.stringify(output, null, 2));
      return;
    }

    if (encoded) {
      console.log(formatEnvCredentialInstructions(encoded, user?.email));
      console.log('');
    }

    const msg = intl.formatMessage(
      {
        defaultMessage: `{email, select,
        undefined {You are logged in as an unknown user.}
        other {You are logged in as {email}.}}`,
      },
      {
        email: user?.email,
      },
    );
    console.log(msg);
  });
