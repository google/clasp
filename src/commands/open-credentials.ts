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

// This file defines the 'open-credentials-setup' command for the clasp CLI.

import {Command} from 'commander';
import {Clasp} from '../core/clasp.js';
import {INCLUDE_USER_HINT_IN_URL} from '../experiments.js';
import {GlobalOptions, assertGcpProjectConfigured, maybePromptForProjectId, openUrl} from './utils.js';

export const command = new Command('open-credentials-setup')
  .description("Open credentials page for the script's GCP project")
  .action(async function (this: Command): Promise<void> {
    const options: GlobalOptions = this.optsWithGlobals();
    const clasp: Clasp = options.clasp;
    const json = options.json;

    const projectId = await maybePromptForProjectId(clasp);
    assertGcpProjectConfigured(clasp);

    const url = new URL('https://console.developers.google.com/apis/credentials');
    url.searchParams.set('project', projectId ?? '');
    if (INCLUDE_USER_HINT_IN_URL) {
      const userHint = await clasp.authorizedUser();
      url.searchParams.set('authUser', userHint ?? '');
    }
    if (json) {
      console.log(JSON.stringify({url: url.toString()}, null, 2));
    }
    await openUrl(url.toString(), json);
  });
