import test from "node:test";
import assert from "node:assert/strict";
import type { IBinaryData, IExecuteFunctions, IHttpRequestOptions, INode } from "n8n-workflow";
import { EmaKurer } from "../src/nodes/EmaKurer/EmaKurer.node";

interface MockContextOptions {
  params: Record<string, unknown>;
  credentials?: { apiKey?: string; baseUrl?: string };
  httpMock?: (opts: IHttpRequestOptions) => Promise<unknown>;
  continueOnFail?: boolean;
}

function createMockExecuteFunctions(opts: MockContextOptions): {
  ctx: IExecuteFunctions;
  requests: IHttpRequestOptions[];
} {
  const requests: IHttpRequestOptions[] = [];
  const node: INode = {
    id: "test-node-1",
    name: "EMA Kurer",
    type: "n8n-nodes-emakurer.emaKurer",
    typeVersion: 1,
    position: [0, 0],
    parameters: {},
  };

  const ctx = {
    getInputData: () => [{ json: {} }],
    getNode: () => node,
    continueOnFail: () => opts.continueOnFail === true,
    getNodeParameter: (name: string, _index: number, fallback?: unknown) =>
      name in opts.params ? opts.params[name] : fallback,
    getCredentials: async (credName: string) => {
      assert.equal(credName, "emaKurerApi");
      return opts.credentials ?? { apiKey: "ema_test_secret123", baseUrl: "https://api.emakurer.dk/api/v1" };
    },
    helpers: {
      httpRequest: async (reqOpts: IHttpRequestOptions) => {
        requests.push(reqOpts);
        if (!opts.httpMock) {
          throw new Error("Unexpected HTTP request in test: " + reqOpts.url);
        }
        return opts.httpMock(reqOpts);
      },
      prepareBinaryData: async (
        data: Buffer,
        fileName?: string,
        mimeType?: string,
      ): Promise<IBinaryData> => ({
        data: data.toString("base64"),
        mimeType: mimeType ?? "application/octet-stream",
        fileName: fileName ?? "file",
      }),
    },
  } as unknown as IExecuteFunctions;

  return { ctx, requests };
}

test("createShipment sends POST /parcels with X-EMA-API-Key and validated payload", async () => {
  const node = new EmaKurer();
  const { ctx, requests } = createMockExecuteFunctions({
    params: {
      operation: "createShipment",
      orderReference: "ORD-5001",
      recipientName: "Mette Jensen",
      deliveryAddress: "Bredgade 45",
      deliveryPostal: "DK-2630",
      deliveryCity: "Taastrup",
      country: "DK",
      serviceType: "SAME_DAY_EVENING",
      weightKg: 2.5,
      goodsDescription: "Tøj og sko",
      additionalFields: {
        recipientPhone: "+45 12345678",
        recipientEmail: "mette@example.dk",
        source: "api_v1",
      },
    },
    httpMock: async () => ({
      duplicate: false,
      parcel: {
        id: "pcl_123",
        trackingNumber: "EMA-2026-000501",
        status: "CREATED",
        trackingUrl: "https://emakurer.dk/track/EMA-2026-000501",
        test: true,
      },
      warning: null,
    }),
  });

  const [out] = await node.execute.call(ctx);
  assert.equal(out.length, 1);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].url, "https://api.emakurer.dk/api/v1/parcels");
  assert.equal(requests[0].headers?.["X-EMA-API-Key"], "ema_test_secret123");

  const body = requests[0].body as Record<string, unknown>;
  assert.equal(body.orderReference, "ORD-5001");
  assert.equal(body.deliveryPostal, "2630");
  assert.equal(body.weightKg, 2.5);
  assert.equal(body.serviceType, "SAME_DAY_EVENING");
  assert.equal(body.source, "api_v1");
  assert.equal((out[0].json.parcel as Record<string, unknown>).trackingNumber, "EMA-2026-000501");
});

test("createShipment rejects non-Sjælland, frozen goods, and >11kg before hitting upstream HTTP", async () => {
  const node = new EmaKurer();

  // Non-Sjælland (Aarhus 8000)
  const aarhus = createMockExecuteFunctions({
    params: {
      operation: "createShipment",
      orderReference: "ORD-5002",
      recipientName: "Anders",
      deliveryAddress: "Søndergade 1",
      deliveryPostal: "8000",
      country: "DK",
      weightKg: 1,
    },
  });
  await assert.rejects(() => node.execute.call(aarhus.ctx), /Sjælland coverage/i);
  assert.equal(aarhus.requests.length, 0);

  // Frozen goods
  const frozen = createMockExecuteFunctions({
    params: {
      operation: "createShipment",
      orderReference: "ORD-5003",
      recipientName: "Anders",
      deliveryAddress: "Bredgade 1",
      deliveryPostal: "2630",
      country: "DK",
      weightKg: 1,
      goodsDescription: "Frostvarer",
    },
  });
  await assert.rejects(() => node.execute.call(frozen.ctx), /tørpakker/i);
  assert.equal(frozen.requests.length, 0);

  // Overweight > 11 kg with continueOnFail
  const heavy = createMockExecuteFunctions({
    params: {
      operation: "createShipment",
      orderReference: "ORD-5004",
      recipientName: "Anders",
      deliveryAddress: "Bredgade 1",
      deliveryPostal: "2630",
      country: "DK",
      weightKg: 12.5,
    },
    continueOnFail: true,
  });
  const [out] = await node.execute.call(heavy.ctx);
  assert.equal(heavy.requests.length, 0);
  assert.match(String(out[0].json.error), /maximum of 11 kg/i);
});

test("trackShipment, cancelShipment, and getPod call exact EMA API v1 routes", async () => {
  const node = new EmaKurer();

  const track = createMockExecuteFunctions({
    params: { operation: "trackShipment", trackingNumber: "EMA-2026-000501" },
    httpMock: async () => ({
      trackingNumber: "EMA-2026-000501",
      status: "OUT_FOR_DELIVERY",
      timeline: [{ status: "OUT_FOR_DELIVERY", at: "2026-12-21T17:45:00Z" }],
    }),
  });
  const [trackOut] = await node.execute.call(track.ctx);
  assert.equal(track.requests[0].method, "GET");
  assert.equal(track.requests[0].url, "https://api.emakurer.dk/api/v1/parcels/EMA-2026-000501");
  assert.equal(trackOut[0].json.status, "OUT_FOR_DELIVERY");

  const cancel = createMockExecuteFunctions({
    params: { operation: "cancelShipment", trackingNumber: "EMA-2026-000501" },
    httpMock: async () => ({ cancelled: true, alreadyCancelled: false }),
  });
  const [cancelOut] = await node.execute.call(cancel.ctx);
  assert.equal(cancel.requests[0].method, "POST");
  assert.equal(cancel.requests[0].url, "https://api.emakurer.dk/api/v1/parcels/EMA-2026-000501/cancel");
  assert.equal(cancelOut[0].json.cancelled, true);

  const pod = createMockExecuteFunctions({
    params: { operation: "getPod", trackingNumber: "EMA-2026-000501" },
    httpMock: async () => ({
      trackingNumber: "EMA-2026-000501",
      deliveredAt: "2026-12-21T19:12:00Z",
      photoUrl: "https://api.emakurer.dk/pod/photo.jpg",
    }),
  });
  const [podOut] = await node.execute.call(pod.ctx);
  assert.equal(pod.requests[0].method, "GET");
  assert.equal(pod.requests[0].url, "https://api.emakurer.dk/api/v1/parcels/EMA-2026-000501/pod");
  assert.equal(podOut[0].json.deliveredAt, "2026-12-21T19:12:00Z");
});

test("getLabel downloads PDF and ZPL as n8n binary data", async () => {
  const node = new EmaKurer();

  const pdfMock = createMockExecuteFunctions({
    params: {
      operation: "getLabel",
      trackingNumber: "EMA-2026-000501",
      format: "pdf",
      binaryPropertyName: "labelFile",
    },
    httpMock: async () => Buffer.from("%PDF-1.4 mock-label"),
  });
  const [pdfOut] = await node.execute.call(pdfMock.ctx);
  assert.equal(pdfMock.requests[0].url, "https://api.emakurer.dk/api/v1/parcels/EMA-2026-000501/label.pdf");
  assert.equal(pdfOut[0].json.fileName, "ema-label-EMA-2026-000501.pdf");
  assert.equal(pdfOut[0].json.contentType, "application/pdf");
  assert.equal(pdfOut[0].binary?.labelFile?.mimeType, "application/pdf");

  const zplMock = createMockExecuteFunctions({
    params: {
      operation: "getLabel",
      trackingNumber: "EMA-2026-000501",
      format: "zpl",
      binaryPropertyName: "data",
    },
    httpMock: async () => Buffer.from("^XA^FO50,50^FDEMA^FS^XZ"),
  });
  const [zplOut] = await node.execute.call(zplMock.ctx);
  assert.equal(zplMock.requests[0].url, "https://api.emakurer.dk/api/v1/parcels/EMA-2026-000501/label.zpl");
  assert.equal(zplOut[0].json.contentType, "text/plain");
  assert.equal(zplOut[0].binary?.data?.fileName, "ema-label-EMA-2026-000501.zpl");
});

test("checkCoverage runs locally without HTTP calls", async () => {
  const node = new EmaKurer();
  const { ctx, requests } = createMockExecuteFunctions({
    params: {
      operation: "checkCoverage",
      postalCode: "4000",
      country: "DK",
      cutoff: "16:00",
      referenceTime: "2026-12-21T12:00:00Z",
      checkWeightKg: 5,
      goodsDescription: "Bøger",
    },
  });
  const [out] = await node.execute.call(ctx);
  assert.equal(requests.length, 0);
  assert.equal(out[0].json.eligible, true);
  assert.equal(out[0].json.normalizedPostal, "4000");
  assert.equal(out[0].json.sameDayEligible, true);
});

test("API errors redact the API key from thrown messages", async () => {
  const node = new EmaKurer();
  const { ctx } = createMockExecuteFunctions({
    params: { operation: "trackShipment", trackingNumber: "EMA-MISSING" },
    credentials: { apiKey: "ema_live_FAKE_TEST_KEY" },
    httpMock: async () => {
      throw new Error("401 Unauthorized for key ema_live_FAKE_TEST_KEY");
    },
  });
  await assert.rejects(
    () => node.execute.call(ctx),
    (err: Error) => {
      assert.ok(!err.message.includes("ema_live_FAKE_TEST_KEY"));
      assert.ok(err.message.includes("***"));
      return true;
    },
  );
});
