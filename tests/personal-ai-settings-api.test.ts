import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), fetch: vi.fn<typeof fetch>() }));
vi.mock('@/lib/auth', () => ({ requireAuth: () => ({ workspaceId: 'workspace-fixture', email: 'reader@example.test' }) }));
vi.mock('@/server/app-config/app-config.service', () => ({
  appConfigService: { getUserAIAccess: () => ({ canManageOwnAiSettings: true }) },
}));
vi.mock('@/lib/prisma', () => ({ prisma: {
  aIProviderConfig: { findFirst: mocks.find, findUnique: mocks.find, update: mocks.update },
} }));
vi.mock('@/lib/crypto', () => ({
  encrypt: (key: string) => 'encrypted:' + key,
  decrypt: (ciphertext: string) => ciphertext.slice('encrypted:'.length),
  maskApiKey: () => 'sk-****fixture',
}));

import { PUT } from '@/app/api/settings/ai/route';
import { POST } from '@/app/api/settings/ai/test/route';

const saved = {
  id: 'settings-fixture', providerKey: 'deepseek',
  baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-flash', timeoutMs: 2000,
  encryptedApiKey: 'encrypted:sk-fixture-saved', maskedApiKeyPreview: 'sk-****fixture',
  createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
  lastTestedAt: null,
};
const request = (method: 'POST' | 'PUT', draft: unknown) => new Request('http://localhost/api/settings/ai', {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
});
const ok = () => Response.json({ model: 'deepseek-v4-flash', choices: [{ message: { content: 'connected' } }] });

beforeEach(() => {
  mocks.find.mockReset().mockResolvedValue(saved);
  mocks.update.mockReset().mockImplementation(async ({ data }) => ({ ...saved, ...data }));
  mocks.fetch.mockReset().mockImplementation(async () => ok());
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => vi.unstubAllGlobals());

it('tests the edited model and endpoint path with a retained key, not the old saved settings', async () => {
  mocks.fetch.mockImplementation(async (url) => String(url).includes('/v1/')
    ? new Response('model not found', { status: 404 }) : ok());
  const result = await POST(request('POST', {
    baseUrl: 'https://api.deepseek.com/v1', model: 'draft-model', timeoutMs: 500,
  }));
  expect(result.status).toBe(400);
  expect(await result.json()).toMatchObject({ success: false });
  expect(mocks.fetch).toHaveBeenCalledWith('https://api.deepseek.com/v1/chat/completions', expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer sk-fixture-saved' }),
  }));
  expect(JSON.parse(String(mocks.fetch.mock.calls[0][1]?.body)).model).toBe('draft-model');
  expect(mocks.update).not.toHaveBeenCalled();
});

it('does not attach a draft credential test to the saved record', async () => {
  const result = await POST(request('POST', { apiKey: 'sk-fixture-draft', model: 'draft-model' }));
  expect(result.status).toBe(200);
  expect(mocks.update).not.toHaveBeenCalled();
});

it('requires a new credential when testing or saving a different origin', async () => {
  const draft = { providerKey: 'deepseek', baseUrl: 'https://other.example.test', model: 'draft-model' };
  expect((await POST(request('POST', draft))).status).toBe(400);
  expect((await PUT(request('PUT', draft))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
});

it('rejects malformed draft timeouts instead of silently testing saved settings', async () => {
  const result = await POST(request('POST', { timeoutMs: 'not-a-timeout' }));
  expect(result.status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('still tests and records results for the unchanged saved configuration', async () => {
  const result = await POST(request('POST', {}));
  expect(result.status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: saved.id }, data: expect.objectContaining({ lastTestStatus: 'SUCCESS' }),
  }));
});

it('does not save a timeout that the connection test would reject', async () => {
  const result = await PUT(request('PUT', {
    providerKey: 'deepseek', baseUrl: saved.baseUrl, model: saved.model, timeoutMs: -1,
  }));
  expect(result.status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});

it('keeps saved endpoint and model defaults when replacing only the key', async () => {
  mocks.find.mockResolvedValue({ ...saved, baseUrl: 'https://api.deepseek.com/v1', model: 'existing-model' });
  const draft = { providerKey: 'deepseek', apiKey: '  sk-fixture-replacement  ' };
  expect((await POST(request('POST', draft))).status).toBe(200);
  const [url, options] = mocks.fetch.mock.calls[0];
  expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
  expect(options?.headers).toMatchObject({ Authorization: 'Bearer sk-fixture-replacement' });
  expect(JSON.parse(String(options?.body)).model).toBe('existing-model');
  const result = await PUT(request('PUT', draft));
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ baseUrl: url.toString().replace('/chat/completions', ''), model: 'existing-model' });
});
