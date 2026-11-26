import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createActionsMetadataProvider, createFileProvider } from '../src/metadata.ts';

describe('metadata', () => {
  it('fetches and parses action metadata via custom fetch', async () => {
    const yamlContent = `
name: Sample Action
description: A sample action for testing
inputs:
  sample_input:
    description: Sample input description
    required: true
`;

    const customFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      assert.equal(
        url,
        'https://api.github.com/repos/sample-owner/sample-repo/contents/sub%20dir/action.yml?ref=v1%2Fbeta',
      );
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['Authorization'], 'Bearer test-token');
      assert.equal(headers['Accept'], 'application/vnd.github.raw+json');
      return new Response(yamlContent, {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.github.raw+json' },
      });
    };

    const provider = createActionsMetadataProvider({
      token: 'test-token',
      customFetch,
    });

    const metadata = await provider.fetchActionMetadata({
      owner: 'sample-owner',
      name: 'sample-repo',
      path: 'sub dir',
      ref: 'v1/beta',
    });

    assert.ok(metadata);
    assert.equal(metadata.name, 'Sample Action');
    assert.equal(metadata.description, 'A sample action for testing');
    assert.equal(metadata.inputs?.['sample_input']?.required, true);
  });

  it('falls back to action.yaml when action.yml is 404', async () => {
    const yamlContent = `
name: YAML Action
description: Action defined with action.yaml
`;

    let callCount = 0;
    const customFetch: typeof fetch = async (input) => {
      callCount++;
      const url = String(input);
      if (url.includes('action.yml')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('action.yaml')) {
        return new Response(yamlContent, { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const provider = createActionsMetadataProvider({ customFetch });
    const metadata = await provider.fetchActionMetadata({
      owner: 'sample-owner',
      name: 'sample-repo',
      ref: 'v2',
    });

    assert.ok(metadata);
    assert.equal(metadata.name, 'YAML Action');
    assert.equal(callCount, 2);
  });

  it('caches identical action metadata across repeated calls', async () => {
    let callCount = 0;
    const customFetch: typeof fetch = async () => {
      callCount++;
      return new Response('name: Cached Action', { status: 200 });
    };

    const provider = createActionsMetadataProvider({ customFetch });
    const ref = {
      owner: 'sample-owner',
      name: 'sample-repo',
      ref: 'v3',
    };

    const first = await provider.fetchActionMetadata(ref);
    const second = await provider.fetchActionMetadata(ref);

    assert.equal(first?.name, 'Cached Action');
    assert.equal(second?.name, 'Cached Action');
    assert.equal(callCount, 1);
  });

  it('fetches and caches remote reusable workflow via createFileProvider', async () => {
    const workflowYaml = `
name: Reusable
on:
  workflow_call:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
`;

    let callCount = 0;
    const customFetch: typeof fetch = async (input, init) => {
      callCount++;
      const url = String(input);
      assert.equal(
        url,
        'https://api.github.com/repos/sample-owner/sample-repo/contents/.github/workflows/reusable.yml?ref=main',
      );
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['Authorization'], 'Bearer test-token');
      return new Response(workflowYaml, { status: 200 });
    };

    const fileProvider = createFileProvider({
      token: 'test-token',
      customFetch,
    });

    const ref = {
      owner: 'sample-owner',
      repository: 'sample-repo',
      path: '.github/workflows/reusable.yml',
      version: 'main',
    };

    const first = await fileProvider.getFileContent(ref);
    const second = await fileProvider.getFileContent(ref);

    assert.equal(first.content, workflowYaml);
    assert.equal(second.content, workflowYaml);
    assert.equal(callCount, 1);
  });

  it('resolves local file references from disk via createFileProvider', async () => {
    const fileProvider = createFileProvider({ offline: true });
    const file = await fileProvider.getFileContent({ path: '__tests__/fixtures/valid.yml' });
    assert.equal(file.name, '__tests__/fixtures/valid.yml');
    assert.ok(file.content.includes('jobs:'));

    await assert.rejects(
      fileProvider.getFileContent({
        owner: 'sample-owner',
        repository: 'sample-repo',
        path: '.github/workflows/reusable.yml',
        version: 'main',
      }),
      /offline mode/,
    );
  });
});
