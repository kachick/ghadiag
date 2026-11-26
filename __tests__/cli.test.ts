import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import packageJson from '../package.json' with { type: 'json' };

const CLI_PATH = resolve(process.cwd(), 'src/cli.ts');
const VALID_FIXTURE = resolve(process.cwd(), '__tests__/fixtures/valid.yml');
const INVALID_FIXTURE = resolve(process.cwd(), '__tests__/fixtures/invalid.yml');
const ACTION_FIXTURE = resolve(process.cwd(), '__tests__/fixtures/action.yml');

function runCli(args: string[], options: { cwd?: string; stdio?: ('ignore' | 'pipe')[] } = {}) {
  return execFileSync('pnpm', ['exec', 'tsx', CLI_PATH, ...args], {
    encoding: 'utf8',
    cwd: options.cwd,
    stdio: options.stdio ?? 'pipe',
  });
}

describe('CLI executable', () => {
  it('exits with 0 on valid workflow and action fixtures', () => {
    const stdout = runCli(['--offline', VALID_FIXTURE, ACTION_FIXTURE]);
    assert.equal(stdout.trim(), 'Validated 2 file(s): 0 error(s), 0 warning(s)');
  });

  it('discovers default workflow files with relative paths when no arguments are passed', () => {
    const stdout = runCli(['--offline', '--format=json']);
    const parsed = JSON.parse(stdout) as { filePath: string; isValid: boolean }[];
    assert.ok(parsed.some((r) => r.filePath === '.github/workflows/ci.yml' && r.isValid));
  });

  it('outputs empty JSON array when no default files exist with --format=json', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'ghadiag-empty-'));
    try {
      const stdout = runCli(['--offline', '--format=json'], { cwd: emptyDir });
      assert.deepEqual(JSON.parse(stdout), []);
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('exits with 1 on invalid workflow', () => {
    assert.throws(
      () => {
        runCli(['--offline', INVALID_FIXTURE], { stdio: ['ignore', 'pipe', 'pipe'] });
      },
      (err: unknown) => {
        const error = err as { status: number; stderr: string };
        assert.equal(error.status, 1);
        assert.ok(error.stderr.includes("Unrecognized named-value: 'secrets'"));
        return true;
      },
    );
  });

  it('rejects unsupported format and unknown flags with exit status 1', () => {
    assert.throws(
      () => {
        runCli(['--offline', '--format=gha', VALID_FIXTURE], { stdio: ['ignore', 'pipe', 'pipe'] });
      },
      (err: unknown) => {
        const error = err as { status: number; stderr: string };
        assert.equal(error.status, 1);
        assert.ok(error.stderr.includes('Invalid format: gha. Allowed values: human, json'));
        return true;
      },
    );

    assert.throws(
      () => {
        runCli(['--unknown-flag'], { stdio: ['ignore', 'pipe', 'pipe'] });
      },
      (err: unknown) => {
        const error = err as { status: number; stderr: string };
        assert.equal(error.status, 1);
        assert.ok(error.stderr.includes('Error:'));
        assert.ok(!error.stderr.includes('Unexpected error:'));
        return true;
      },
    );
  });

  it('prints help and version', () => {
    assert.ok(runCli(['--help']).includes('Usage:'));
    assert.equal(runCli(['--version']).trim(), packageJson.version);
  });

  it('outputs JSON format with --format=json', () => {
    assert.throws(
      () => {
        runCli(['--offline', '--format=json', INVALID_FIXTURE], { stdio: ['ignore', 'pipe', 'pipe'] });
      },
      (err: unknown) => {
        const error = err as { status: number; stdout: string };
        assert.equal(error.status, 1);
        const parsed = JSON.parse(error.stdout);
        assert.equal(Array.isArray(parsed), true);
        assert.equal(parsed[0].isValid, false);
        assert.ok(parsed[0].diagnostics.length > 0);
        return true;
      },
    );
  });
});
