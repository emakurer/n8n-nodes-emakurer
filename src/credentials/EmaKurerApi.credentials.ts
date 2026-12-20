import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from "n8n-workflow";
import { DEFAULT_BASE_URL } from "../helpers/url";

export class EmaKurerApi implements ICredentialType {
  name = "emaKurerApi";
  displayName = "EMA Kurer API";
  documentationUrl = "https://emakurer.dk/integrationer/";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      placeholder: "ema_live_... or ema_test_...",
      description:
        "Your EMA Kurer Customer API v1 key (sent as the X-EMA-API-Key header). Test keys start with ema_test_ and live keys start with ema_live_.",
    },
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: DEFAULT_BASE_URL,
      required: true,
      description:
        "EMA Kurer Customer API v1 base URL. Defaults to https://api.emakurer.dk/api/v1.",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: {
      headers: {
        "X-EMA-API-Key": "={{$credentials.apiKey}}",
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: "={{$credentials.baseUrl.replace(/\/+$/, '')}}",
      url: "/health",
      method: "GET",
    },
  };
}
