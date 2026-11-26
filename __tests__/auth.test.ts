import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveGitHubToken } from '../src/auth.ts';

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const originals = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    originals.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    fn();
  } finally {
    for (const [key, original] of originals) {
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    }
  }
}

describe('auth', () => {
  it('prefers GITHUB_TOKEN over GH_TOKEN and trims whitespace', () => {
    withEnv({ GITHUB_TOKEN: '  ghp_dummy_token_123  ', GH_TOKEN: 'ghp_dummy_gh_token_456' }, () => {
      assert.equal(resolveGitHubToken(), 'ghp_dummy_token_123');
    });
  });

  it('falls back to GH_TOKEN when GITHUB_TOKEN is unset or blank', () => {
    withEnv({ GITHUB_TOKEN: '   ', GH_TOKEN: 'ghp_dummy_gh_token_456' }, () => {
      assert.equal(resolveGitHubToken(), 'ghp_dummy_gh_token_456');
    });
  });
});
