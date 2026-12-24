import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { DocumentTemplateController } from './document-template.controller.js';
import type { DocumentTemplateService } from './document-template.service.js';

const request = {
  session: { operatingContext: 'staff', isAdmin: true, userId: 'template-admin' },
  ip: '127.0.0.1',
} as unknown as AuthenticatedRequest;

it('rejects undeclared metadata and multipart fields before writing or reading stored files', () => {
  const service = { create: vi.fn(), update: vi.fn(), createVersion: vi.fn() };
  const controller = new DocumentTemplateController(service as unknown as DocumentTemplateService);
  const id = randomUUID();
  const metadata = { title: 'Invoice', category: 'invoice', ownerId: 'another-profile' };
  const version = { changeSummary: 'Copy', retainedFileIds: JSON.stringify([randomUUID()]) };
  for (const send of [
    () => controller.create(request, metadata),
    () => controller.update(request, id, metadata),
    () => controller.version(request, id, { ...version, storageKey: 'untrusted' }),
    () => controller.version(request, id, { ...version, files: 'untrusted' }),
    () => controller.version(request, id, { ...version, retainedFileIds: [{ id }] }),
  ]) {
    expect(send).toThrow(expect.objectContaining({ status: 400 }));
  }
  for (const operation of Object.values(service)) expect(operation).not.toHaveBeenCalled();

  controller.version(request, id, version);
  expect(service.createVersion).toHaveBeenCalledWith(
    id,
    {
      changeSummary: 'Copy',
      retainedFileIds: JSON.parse(version.retainedFileIds),
      files: [],
    },
    request.session,
    request.ip
  );
});
