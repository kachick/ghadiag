import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createFileProvider } from '../src/metadata.ts';
import { validatePermissions } from '../src/permissions.ts';

describe('permissions', () => {
  it('detects when a reusable workflow requests higher permissions than the caller job allows', async () => {
    const reusableYaml = `
name: Reusable Cleanup
on:
  workflow_call:
permissions:
  contents: read
jobs:
  cleanup:
    runs-on: ubuntu-latest
    permissions:
      packages: write
    steps:
      - run: echo "cleanup"
`;

    const callerYaml = `
name: Caller
on: [push]
permissions:
  contents: read
jobs:
  remove-old-images:
    permissions:
      packages: write
    uses: some-owner/some-repo/.github/workflows/reusable-cleanup.yml@main
`;

    const diagnostics = await validatePermissions('.github/workflows/caller.yml', callerYaml, {
      async getFileContent() {
        return {
          name: 'reusable-cleanup.yml',
          content: reusableYaml,
        };
      },
    });

    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0]?.code, 'reusable-workflow-permissions');
    assert.ok(
      diagnostics[0]?.message.includes(
        "The workflow is requesting 'contents: read', but is only allowed 'contents: none'.",
      ),
    );
  });

  it('detects read-all/write-all escalation and allows sufficient caller permissions', async () => {
    const reusableYaml = `
name: Reusable
on:
  workflow_call:
permissions: write-all
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: echo "ok"
`;

    const insufficientCaller = `
name: Caller
on: [push]
permissions: read-all
jobs:
  call:
    uses: some-owner/some-repo/.github/workflows/reusable.yml@main
`;

    const sufficientCaller = `
name: Caller
on: [push]
permissions: write-all
jobs:
  call:
    uses: some-owner/some-repo/.github/workflows/reusable.yml@main
`;

    const fileProvider = {
      async getFileContent() {
        return { name: 'reusable.yml', content: reusableYaml };
      },
    };

    const bad = await validatePermissions('.github/workflows/caller.yml', insufficientCaller, fileProvider);
    assert.equal(bad.length, 1);
    assert.ok(bad[0]?.message.includes("'write-all'"));

    const ok = await validatePermissions('.github/workflows/caller.yml', sufficientCaller, fileProvider);
    assert.equal(ok.length, 0);
  });

  it('checks local reusable workflow permissions even in offline mode', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'ghadiag-perms-'));
    try {
      const workflowsDir = join(tempDir, '.github', 'workflows');
      mkdirSync(workflowsDir, { recursive: true });
      writeFileSync(
        join(workflowsDir, 'reusable.yml'),
        `
name: Local Reusable
on:
  workflow_call:
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - run: echo "deploy"
`,
      );

      const callerYaml = `
name: Caller
on: [push]
permissions:
  contents: read
jobs:
  call-local:
    uses: ./.github/workflows/reusable.yml
`;

      const diagnostics = await validatePermissions(
        '.github/workflows/caller.yml',
        callerYaml,
        createFileProvider({ cwd: tempDir, offline: true }),
      );

      assert.equal(diagnostics.length, 1);
      assert.ok(
        diagnostics[0]?.message.includes(
          "The workflow is requesting 'contents: write', but is only allowed 'contents: read'.",
        ),
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('detects actions/checkout when job-level or top-level permissions restrict contents to none', async () => {
    const jobOverrideYaml = `
name: Job Override
on: [pull_request]
permissions:
  contents: read
jobs:
  minimize:
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write
    steps:
      - uses: Actions/Checkout@v7
`;

    const topLevelOnlyYaml = `
name: Top Level Restrict
on: [pull_request]
permissions: {}
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
`;

    const jobResult = await validatePermissions('.github/workflows/job.yml', jobOverrideYaml);
    assert.equal(jobResult.length, 1);
    assert.equal(jobResult[0]?.code, 'insufficient-job-permissions');

    const topResult = await validatePermissions('.github/workflows/top.yml', topLevelOnlyYaml);
    assert.equal(topResult.length, 1);
    assert.equal(topResult[0]?.code, 'insufficient-job-permissions');
  });

  it('allows actions/checkout with custom token or sufficient contents permission', async () => {
    const customTokenYaml = `
name: Custom Token
on: [push]
permissions: {}
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          token: \${{ secrets.PAT }}
`;

    const readContentsYaml = `
name: Read Contents
on: [push]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
`;

    assert.equal((await validatePermissions('.github/workflows/a.yml', customTokenYaml)).length, 0);
    assert.equal((await validatePermissions('.github/workflows/b.yml', readContentsYaml)).length, 0);
  });
});
