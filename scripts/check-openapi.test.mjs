import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertContract, contractText } from './check-openapi.mjs';

test('JSON command envelopes declare their fields and reject undeclared keys', () => {
  const contract = JSON.parse(
    readFileSync(new URL('../apps/api/openapi.json', import.meta.url), 'utf8')
  );
  for (const [path, operations] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      const json = operation.requestBody?.content?.['application/json'];
      if (!json) continue;
      for (const schema of json.schema.oneOf ?? json.schema.anyOf ?? [json.schema]) {
        const route = `${method.toUpperCase()} ${path}`;
        assert.equal(schema.type, 'object', route);
        assert.equal(schema.additionalProperties, false, route);
      }
    }
  }
});

test('contract drift catches removed endpoints and required request fields; key order is immaterial', () => {
  const schema = {
    type: 'object',
    properties: { previousOtp: { type: 'string' } },
    required: ['previousOtp'],
  };
  const document = {
    openapi: '3.0.0',
    paths: {
      '/api/auth/change-username': {
        post: { requestBody: { content: { 'application/json': { schema } } } },
      },
    },
  };
  assert.doesNotThrow(() =>
    assertContract(document, { paths: document.paths, openapi: document.openapi })
  );
  const changed = structuredClone(document);
  changed.paths['/api/auth/change-username'].post.requestBody.content[
    'application/json'
  ].schema.required = [];
  assert.throws(() => assertContract(changed, document), /OpenAPI drift/);
  assert.throws(
    () => assertContract({ openapi: '3.0.0', paths: { '/other': {} } }, document),
    /OpenAPI drift/
  );
  assert.throws(() => contractText({ openapi: '3.0.0', paths: {} }), /empty OpenAPI/);
});
