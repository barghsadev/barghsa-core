import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertContract, contractText } from './check-openapi.mjs';

const contract = JSON.parse(
  readFileSync(new URL('../apps/api/openapi.json', import.meta.url), 'utf8')
);

test('mutations declare their input except external callbacks and redacted telemetry', () => {
  const external = new Map([
    ['/api/csp-report', 'CspReportController_report'],
    ['/api/telegram/webhook', 'TelegramWebhookController_receive'],
    ['/api/user/analytics/events', 'AnalyticsController_recordEvent'],
    ['/api/wallet/top-ups/callback', 'OnlineTopUpCallbackController_receive'],
    ['/api/wallet/top-ups/chargeback', 'ChargebackDetectionController_receive'],
    ['/api/webhooks/email/resend', 'EmailWebhookController_receive'],
  ]);
  for (const [path, operations] of Object.entries(contract.paths)) {
    for (const [method, op] of Object.entries(operations)) {
      if (!['delete', 'patch', 'post', 'put'].includes(method)) continue;
      const route = `${method.toUpperCase()} ${path}`;
      if (method === 'post' && external.has(path)) {
        assert.equal(op.operationId, external.get(path), route);
        continue;
      }
      const content = op.requestBody?.content;
      if (method === 'post' && path === '/api/upload/preview') {
        assert.equal(content?.['application/pdf']?.schema.format, 'binary', route);
      } else if (method === 'post' && path === '/api/admin/document-templates/{id}/versions') {
        const schema = content?.['multipart/form-data']?.schema;
        assert.equal(schema?.additionalProperties, false, route);
        assert.equal(schema.properties.files.maxItems, 5);
      } else {
        assert.ok(content?.['application/json'], route);
      }
    }
  }
});

test('JSON command envelopes declare their fields and reject undeclared keys', () => {
  // These fields are data dictionaries. Their keys are supplied by templates,
  // contract authors or adapters. The surrounding command always stays closed.
  const maps = new Set([
    'POST /api/admin/approval-requests.details',
    'POST /api/admin/contracts.content',
    'PATCH /api/admin/contracts/{id}.content',
    'POST /api/admin/contracts/{id}/amendments.content',
    'POST /api/admin/notifications/templates/preview.sampleData',
    'POST /api/admin/sms-providers.config.template_mappings[].variables',
    'PUT /api/admin/sms-providers/{id}.config.template_mappings[].variables',
    'PUT /api/admin/verification/providers/{providerId}/config.settings',
    'POST /api/admin/verification/verify.input',
  ]);
  function check(schema, field) {
    if (schema.type === 'object' || schema.properties) {
      if (maps.has(field)) {
        assert.equal(schema.properties, undefined, field);
      } else {
        assert.equal(schema.additionalProperties, false, field);
      }
    }
    for (const [key, child] of Object.entries(schema.properties ?? {}))
      check(child, field + '.' + key);
    if (schema.items) check(schema.items, field + '[]');
    if (schema.additionalProperties && typeof schema.additionalProperties === 'object')
      check(schema.additionalProperties, field + '.*');
    for (const keyword of ['allOf', 'anyOf', 'oneOf'])
      for (const variant of schema[keyword] ?? []) check(variant, field);
  }
  for (const [path, operations] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      const json = operation.requestBody?.content?.['application/json'];
      if (!json) continue;
      const route = `${method.toUpperCase()} ${path}`;
      for (const schema of json.schema.oneOf ?? json.schema.anyOf ?? [json.schema]) {
        assert.equal(schema.type, 'object', route);
        assert.equal(schema.additionalProperties, false, route);
      }
      check(json.schema, route);
    }
  }
});

test('command text, numbers and lists declare constraints, including nested and alternative payloads', () => {
  function check(schema, field, parentLength) {
    // Zod emits password complexity as several allOf patterns that constrain
    // the same bounded value. Children of an object need their own bounds.
    const maxLength = schema.maxLength ?? parentLength;
    if (schema.type === 'string') {
      assert.ok(
        (Number.isSafeInteger(maxLength) && maxLength >= (schema.minLength ?? 0)) ||
          schema.enum?.length ||
          ['uuid', 'date', 'date-time'].includes(schema.format) ||
          (schema.pattern?.startsWith('^') && schema.pattern.endsWith('$')),
        field
      );
    }
    if (schema.type === 'integer' || schema.type === 'number') {
      const validBound = schema.type === 'integer' ? Number.isSafeInteger : Number.isFinite;
      if (schema.enum) {
        assert.ok(schema.enum.length > 0 && schema.enum.every(validBound), field);
      } else {
        assert.ok(validBound(schema.minimum) && validBound(schema.maximum), field);
        assert.ok(schema.maximum >= schema.minimum, field);
      }
    }
    if (schema.type === 'array') {
      assert.ok(Number.isSafeInteger(schema.maxItems) && schema.maxItems > 0, field);
      assert.ok(schema.maxItems >= (schema.minItems ?? 0), field);
      assert.ok(schema.items, field);
      check(schema.items, field + '[]');
    }
    for (const [name, value] of Object.entries(schema.properties ?? {}))
      check(value, field + '.' + name);
    for (const key of ['oneOf', 'anyOf', 'allOf'])
      for (const option of schema[key] ?? []) check(option, field, maxLength);
    if (typeof schema.additionalProperties === 'object' && schema.additionalProperties)
      check(schema.additionalProperties, field + '.*');
  }
  for (const [path, operations] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      const schema = operation.requestBody?.content?.['application/json']?.schema;
      if (schema) check(schema, method.toUpperCase() + ' ' + path);
    }
  }
});

test('provider commands keep transport credentials separate and lifecycle requests empty', () => {
  function body(path, method) {
    return contract.paths['/api/admin/' + path][method].requestBody.content['application/json']
      .schema;
  }
  const drafts = body('email-providers', 'post').oneOf;
  assert.equal(drafts.length, 2);
  const configs = Object.fromEntries(
    drafts.map(({ properties }) => [properties.transport.enum[0], properties.config])
  );
  assert.equal(configs.smtp.additionalProperties, false);
  assert.equal(configs.resend.additionalProperties, false);
  assert.ok(configs.smtp.properties.password && !configs.smtp.properties.api_key);
  assert.ok(configs.resend.properties.api_key && !configs.resend.properties.password);
  const patches = body('email-providers/{id}', 'put').properties.config.anyOf;
  assert.equal(patches.length, 2);
  for (const patch of patches) {
    assert.equal(patch.additionalProperties, false);
    assert.equal(patch.properties.reply_to.nullable, true);
    assert.equal(patch.required?.length ?? 0, 0);
  }
  for (const family of ['email', 'sms']) {
    for (const action of ['activate', 'disable', 'rollback']) {
      const schema = body(`${family}-providers/{id}/${action}`, 'post');
      assert.deepEqual(Object.keys(schema.properties ?? {}), []);
      assert.equal(schema.additionalProperties, false);
    }
  }
});

test('policy edits describe only closed rule variants, including rules-only changes', () => {
  for (const operation of [
    contract.paths['/api/admin/policies'].post,
    contract.paths['/api/admin/policies/{id}'].put,
  ]) {
    const schema = operation.requestBody.content['application/json'].schema;
    const variants = schema.properties.rules.anyOf;
    assert.ok(variants.length > 0);
    for (const rule of variants) {
      assert.equal(rule.type, 'object');
      assert.equal(rule.additionalProperties, false);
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
