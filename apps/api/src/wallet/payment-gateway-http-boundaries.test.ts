import { promises as dns, type LookupAddress } from 'node:dns';
import { expect, it, vi } from 'vitest';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import {
  createHttpPaymentGateway,
  createZarinpalPaymentGateway,
  isPaymentGatewayRejectedError,
  type PaymentGatewayFetch,
} from './payment-gateway.js';

const start = {
  amountIrR: 250_000n,
  merchantOrderId: 'order-1',
  idempotencyKey: 'order-1',
  callbackUrl: 'https://app.example.test/callback?orderId=order-1',
  description: 'Wallet top-up',
};
const verify = {
  amountIrR: start.amountIrR,
  merchantOrderId: start.merchantOrderId,
  idempotencyKey: start.idempotencyKey,
  authority: 'provider-authority',
};
function fixture(body: unknown, status = 200) {
  const json = vi.fn().mockResolvedValue(body);
  const fetch = vi
    .fn<PaymentGatewayFetch>()
    .mockResolvedValue({ ok: status >= 200 && status < 300, status, json });
  const gateway = createHttpPaymentGateway({
    requestUrl: 'https://psp.example.test/request',
    inquiryUrl: 'https://psp.example.test/inquiry?tenant=one',
    verifyUrl: 'https://psp.example.test/verify',
    apiKey: 'local-fixture-key',
    fetchImpl: fetch,
  });
  return { gateway, fetch, json };
}

it.each([
  { body: { paid: true, refId: 'ref-1' }, reference: 'ref-1' },
  { body: { status: 'paid', ref_id: 'ref-2' }, reference: 'ref-2' },
  { body: { status: 'OK', providerRefId: 'ref-3' }, reference: 'ref-3' },
  { body: { paid: true }, reference: verify.authority },
  { body: { paid: true, refId: '' }, reference: verify.authority },
])(
  'binds verification to the server amount, order and authority for $body',
  async ({ body, reference }) => {
    const { gateway, fetch } = fixture(body);
    await expect(gateway.verifyPayment(verify)).resolves.toEqual({
      paid: true,
      providerRefId: reference,
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://psp.example.test/verify');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer local-fixture-key',
      'X-API-KEY': 'local-fixture-key',
      'Idempotency-Key': start.idempotencyKey,
    });
    expect(JSON.parse(init!.body!)).toEqual({
      authority: verify.authority,
      amount: 250000,
      orderId: start.merchantOrderId,
      idempotencyKey: start.idempotencyKey,
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  }
);

it.each([
  { body: null },
  { body: [] },
  { body: 'paid' },
  { body: { paid: 'true' } },
  { body: { paid: 1 } },
  { body: { status: 'OKAY' } },
  { body: { paid: false, refId: 'not-proof' } },
])('does not credit malformed or unsuccessful provider response $body', async ({ body }) => {
  const { gateway } = fixture(body);
  await expect(gateway.verifyPayment(verify)).resolves.toEqual({
    paid: false,
    providerRefId: null,
  });
});

it.each([0n, -1n, BigInt(Number.MAX_SAFE_INTEGER) + 1n])(
  'rejects unsafe amount %s before starting or verifying',
  async (amountIrR) => {
    const { gateway, fetch } = fixture({ paid: true });
    await expect(gateway.startPayment({ ...start, amountIrR })).rejects.toThrow(
      'safe positive integer'
    );
    await expect(gateway.verifyPayment({ ...verify, amountIrR })).rejects.toThrow(
      'safe positive integer'
    );
    expect(fetch).not.toHaveBeenCalled();
  }
);

it.each([400, 401, 403, 404, 422, 408, 429, 500, 503])(
  'distinguishes definite rejection from an uncertain HTTP %i outcome',
  async (status) => {
    const { gateway } = fixture({ error: 'provider error' }, status);
    const error: unknown = await gateway.startPayment(start).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(isPaymentGatewayRejectedError(error)).toBe([400, 401, 403, 404, 422].includes(status));
  }
);

it.each(['startPayment', 'recoverPayment', 'verifyPayment'] as const)(
  'treats invalid JSON in %s as an uncertain failure',
  async (operation) => {
    const { gateway, json } = fixture(null);
    json.mockRejectedValue(new SyntaxError('truncated response'));
    const error: unknown = await gateway[operation]({ ...start, ...verify }).catch(
      (error: unknown) => error
    );
    expect(error).toMatchObject({ message: expect.stringContaining('invalid JSON') });
    expect(isPaymentGatewayRejectedError(error)).toBe(false);
  }
);

it.each(['recoverPayment', 'verifyPayment'] as const)(
  'does not accept an HTTP error body claiming success in %s',
  async (operation) => {
    const { gateway } = fixture(
      { paid: true, authority: 'authority', redirectUrl: 'https://psp.example.test/pay' },
      503
    );
    await expect(gateway[operation]({ ...start, ...verify })).rejects.toThrow('HTTP 503');
  }
);

it.each([404, 204])('treats inquiry HTTP %i as absent without parsing a body', async (status) => {
  const { gateway, json } = fixture(null, status);
  await expect(gateway.recoverPayment(start)).resolves.toBeNull();
  expect(json).not.toHaveBeenCalled();
});

it.each([false, true])(
  'releases the native response stream when recovery reports an absent payment (circuit %s)',
  async (withCircuit) => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }), { status: 404 });
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);
    try {
      const gateway = createHttpPaymentGateway({
        requestUrl: 'https://psp.example.test/request',
        inquiryUrl: 'https://psp.example.test/inquiry',
        apiKey: 'local-fixture-key',
        ...(withCircuit
          ? { circuit: { failureThreshold: 5, resetTimeoutMs: 1_000, halfOpenMaxProbes: 1 } }
          : {}),
      });
      await expect(gateway.recoverPayment(start)).resolves.toBeNull();
      expect(cancel).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  }
);

it.each([{ body: null }, { body: [] }, { body: { authority: 42 } }, { body: { authority: '  ' } }])(
  'requires a real authority when recovering $body',
  async ({ body }) => {
    const { gateway } = fixture(body);
    await expect(gateway.recoverPayment(start)).resolves.toBeNull();
    await expect(gateway.startPayment(start)).rejects.toThrow('provider authority');
  }
);

it('recovers a provider session using the merchant identity and reuses it without a second payment request', async () => {
  const session = {
    authority: 'authority-1',
    redirectUrl: 'https://psp.example.test/pay/authority-1',
  };
  const { gateway, fetch } = fixture(session);
  await expect(gateway.recoverPayment(start)).resolves.toEqual(session);
  const inquiry = new URL(fetch.mock.calls[0]![0]);
  expect(inquiry.pathname).toBe('/inquiry');
  expect(Object.fromEntries(inquiry.searchParams)).toEqual({
    tenant: 'one',
    orderId: 'order-1',
    idempotencyKey: 'order-1',
  });
  await expect(gateway.startPayment(start)).resolves.toEqual(session);
  await expect(gateway.recoverPayment(start)).resolves.toEqual(session);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('fails closed without verification configuration or a usable payment redirect', async () => {
  const fetch = vi
    .fn<PaymentGatewayFetch>()
    .mockResolvedValue({ ok: true, status: 200, json: async () => ({ authority: 'one' }) });
  const gateway = createHttpPaymentGateway({
    requestUrl: 'https://psp.example.test/request',
    apiKey: 'fixture',
    fetchImpl: fetch,
  });
  await expect(gateway.verifyPayment(verify)).rejects.toThrow('VERIFY_URL is required');
  expect(fetch).not.toHaveBeenCalled();
  await expect(gateway.startPayment(start)).rejects.toThrow('did not include redirectUrl');
});

it.each(['inquiryUrl', 'verifyUrl'] as const)('rejects insecure %s configuration', (key) => {
  expect(() =>
    createHttpPaymentGateway({
      requestUrl: 'https://psp.example.test/request',
      apiKey: 'fixture',
      [key]: 'http://psp.example.test/endpoint',
    })
  ).toThrow('https URL');
});

function defaultHttpGateway() {
  return createHttpPaymentGateway({
    requestUrl: 'https://psp.example.test/request',
    inquiryUrl: 'https://psp.example.test/inquiry',
    verifyUrl: 'https://psp.example.test/verify',
    apiKey: 'fixture-key',
  });
}

it('refuses mixed DNS answers on all payment operations without recording a definitive rejection', async () => {
  const resolver: {
    lookup(host: string, options: { all: true; verbatim: true }): Promise<LookupAddress[]>;
  } = dns;
  const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ]);
  try {
    const bank = createZarinpalPaymentGateway({ merchantId: 'fixture-merchant' });
    for (const gateway of [defaultHttpGateway(), bank]) {
      for (const operation of ['startPayment', 'recoverPayment', 'verifyPayment'] as const) {
        const error: unknown = await gateway[operation]({ ...start, ...verify }).catch(
          (error: unknown) => error
        );
        expect(error).toMatchObject({ cause: { message: 'Destination host is not allowed' } });
        expect(isPaymentGatewayRejectedError(error)).toBe(false);
      }
    }
    expect(lookup).toHaveBeenCalledTimes(6);
  } finally {
    lookup.mockRestore();
  }
});

it('never follows provider redirects from either adapter or any operation', async () => {
  const received: string[] = [];
  const redirected: string[] = [];
  const destination = createServer((request, response) => {
    redirected.push(request.url ?? '');
    response.writeHead(200).end('{}');
  });
  const origin = createServer((request, response) => {
    received.push(request.url?.split('?')[0] ?? '');
    response.writeHead(307, { location: `${address(destination)}/other` }).end();
  });
  const servers = [destination, origin];
  for (const server of servers) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  const fetchOnWire = globalThis.fetch;
  const routeToFixture = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const endpoint = new URL(String(input));
    return fetchOnWire(`${address(origin)}${endpoint.pathname}${endpoint.search}`, init);
  });

  function address(server: Server) {
    const binding = server.address();
    if (!binding || typeof binding === 'string') throw new Error('Missing fixture port');
    return `http://127.0.0.1:${binding.port}`;
  }

  try {
    const zarinpal = createZarinpalPaymentGateway({ merchantId: 'fixture-merchant' });
    for (const gateway of [defaultHttpGateway(), zarinpal]) {
      for (const operation of ['startPayment', 'recoverPayment', 'verifyPayment'] as const) {
        const error: unknown = await gateway[operation]({ ...start, ...verify }).catch(
          (error: unknown) => error
        );
        expect(error).toBeInstanceOf(TypeError);
        expect(isPaymentGatewayRejectedError(error)).toBe(false);
      }
    }
    expect(received).toEqual([
      '/request',
      '/inquiry',
      '/verify',
      '/pg/v4/payment/request.json',
      '/pg/v4/payment/unVerified.json',
      '/pg/v4/payment/verify.json',
    ]);
    expect(redirected).toEqual([]);
  } finally {
    routeToFixture.mockRestore();
    await Promise.all(
      servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
    );
  }
});

it('requires a bounded receipt before accepting a paid status or classifying a refusal', async () => {
  const paid = { paid: true, refId: 'ref-on-wire' };
  const padding = 'x'.repeat(10 * 1024 * 1024);
  const transport = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...paid, padding }))
    .mockResolvedValueOnce(Response.json({ error: 'rejected', padding }, { status: 400 }))
    .mockResolvedValueOnce(Response.json(paid));
  try {
    const gateway = defaultHttpGateway();
    await expect(gateway.verifyPayment(verify)).rejects.toThrow('invalid JSON (HTTP 200)');
    const error: unknown = await gateway.startPayment(start).catch((error: unknown) => error);
    expect(error).toMatchObject({ message: expect.stringContaining('invalid JSON (HTTP 400)') });
    expect(isPaymentGatewayRejectedError(error)).toBe(false);
    await expect(gateway.verifyPayment(verify)).resolves.toEqual({
      paid: true,
      providerRefId: paid.refId,
    });
    expect(transport).toHaveBeenCalledTimes(3);
  } finally {
    transport.mockRestore();
  }
});
