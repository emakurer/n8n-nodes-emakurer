import test from "node:test";
import assert from "node:assert/strict";
import { EmaKurerApi } from "../src/credentials/EmaKurerApi.credentials";
import { DEFAULT_BASE_URL, normalizeApiV1BaseUrl } from "../src/helpers/url";

test("EmaKurerApi credential defines X-EMA-API-Key auth and GET /health test", () => {
  const cred = new EmaKurerApi();
  assert.equal(cred.name, "emaKurerApi");
  assert.equal(cred.displayName, "EMA Kurer API");

  const apiKeyProp = cred.properties.find((p) => p.name === "apiKey");
  const baseUrlProp = cred.properties.find((p) => p.name === "baseUrl");

  assert.ok(apiKeyProp);
  assert.equal(apiKeyProp.required, true);
  assert.equal(apiKeyProp.typeOptions?.password, true);

  assert.ok(baseUrlProp);
  assert.equal(baseUrlProp.default, "https://api.emakurer.dk/api/v1");

  assert.equal(cred.authenticate.type, "generic");
  assert.equal(cred.authenticate.properties.headers?.["X-EMA-API-Key"], "={{$credentials.apiKey}}");

  assert.equal(cred.test.request.method, "GET");
  assert.equal(cred.test.request.url, "/health");
});

test("normalizeApiV1BaseUrl handles root and /api/v1 URLs without duplication", () => {
  assert.equal(normalizeApiV1BaseUrl(), DEFAULT_BASE_URL);
  assert.equal(normalizeApiV1BaseUrl("https://api.emakurer.dk"), "https://api.emakurer.dk/api/v1");
  assert.equal(normalizeApiV1BaseUrl("https://api.emakurer.dk/"), "https://api.emakurer.dk/api/v1");
  assert.equal(normalizeApiV1BaseUrl("https://api.emakurer.dk/api/v1/"), "https://api.emakurer.dk/api/v1");
  assert.equal(normalizeApiV1BaseUrl("https://staging.emakurer.dk/api/v1"), "https://staging.emakurer.dk/api/v1");
});
