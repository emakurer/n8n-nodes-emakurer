import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestOptions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from "n8n-workflow";
import { NodeConnectionTypes, NodeOperationError } from "n8n-workflow";
import { evaluateCoverage } from "../../helpers/coverage";
import { MAX_WEIGHT_KG, validateDryParcel, validateWeightKg } from "../../helpers/goods";
import { DEFAULT_BASE_URL, normalizeApiV1BaseUrl, redactSecret } from "../../helpers/url";

export type EmaOperation =
  | "createShipment"
  | "trackShipment"
  | "getLabel"
  | "cancelShipment"
  | "getPod"
  | "checkCoverage";

const SERVICE_TYPE_OPTIONS = [
  { name: "Same-Day Evening (SAME_DAY_EVENING)", value: "SAME_DAY_EVENING" },
  { name: "Evening (EVENING)", value: "EVENING" },
  { name: "Aftenlevering (AFTENLEVERING)", value: "AFTENLEVERING" },
  { name: "Express (EXPRESS)", value: "EXPRESS" },
  { name: "Next Day (NEXT_DAY)", value: "NEXT_DAY" },
  { name: "Within 2 Days (WITHIN_2_DAYS)", value: "WITHIN_2_DAYS" },
  { name: "Standard (STANDARD)", value: "STANDARD" },
];

export class EmaKurer implements INodeType {
  description: INodeTypeDescription = {
    displayName: "EMA Kurer",
    name: "emaKurer",
    icon: "file:emakurer.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description:
      "Create, track, label, cancel and verify parcels with EMA Kurer ApS Customer API v1 (evening delivery on Sjælland)",
    defaults: {
      name: "EMA Kurer",
    },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: "emaKurerApi",
        required: true,
        displayOptions: {
          hide: {
            operation: ["checkCoverage"],
          },
        },
      },
    ],
    properties: [
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        options: [
          {
            name: "Create Shipment",
            value: "createShipment",
            description: "Create a new parcel via POST /parcels (Sjælland, dry parcels, max 11 kg)",
            action: "Create a shipment",
          },
          {
            name: "Track Shipment",
            value: "trackShipment",
            description: "Fetch parcel status and timeline via GET /parcels/{trackingNumber}",
            action: "Track a shipment",
          },
          {
            name: "Get Label",
            value: "getLabel",
            description: "Download shipping label as PDF or ZPL via GET /parcels/{trackingNumber}/label.{format}",
            action: "Get a shipping label",
          },
          {
            name: "Cancel Shipment",
            value: "cancelShipment",
            description: "Cancel an unpicked parcel via POST /parcels/{trackingNumber}/cancel",
            action: "Cancel a shipment",
          },
          {
            name: "Get Proof of Delivery (POD)",
            value: "getPod",
            description: "Fetch proof of delivery via GET /parcels/{trackingNumber}/pod",
            action: "Get proof of delivery",
          },
          {
            name: "Check Coverage",
            value: "checkCoverage",
            description: "Check Sjælland postal coverage, Danish cut-off and dry-parcel/weight eligibility locally",
            action: "Check Sjælland coverage",
          },
        ],
        default: "createShipment",
      },

      // --- createShipment ---
      {
        displayName: "Order Reference",
        name: "orderReference",
        type: "string",
        required: true,
        default: "",
        placeholder: "ORD-10042",
        description: "Unique webshop or ERP order reference (used for idempotency)",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Recipient Name",
        name: "recipientName",
        type: "string",
        required: true,
        default: "",
        placeholder: "Mette Jensen",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Delivery Address",
        name: "deliveryAddress",
        type: "string",
        required: true,
        default: "",
        placeholder: "Bredgade 45, 2. th",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Delivery Postal Code",
        name: "deliveryPostal",
        type: "string",
        required: true,
        default: "",
        placeholder: "2630",
        description: "Danish Sjælland postal code (1000-3699 or 4000-4799, excluding non-bridged ferry islands)",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Delivery City",
        name: "deliveryCity",
        type: "string",
        default: "",
        placeholder: "Taastrup",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Country",
        name: "country",
        type: "string",
        default: "DK",
        description: "Destination country code (must be DK for Sjælland delivery)",
        displayOptions: { show: { operation: ["createShipment", "checkCoverage"] } },
      },
      {
        displayName: "Service Type",
        name: "serviceType",
        type: "options",
        options: SERVICE_TYPE_OPTIONS,
        default: "SAME_DAY_EVENING",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Weight (kg)",
        name: "weightKg",
        type: "number",
        typeOptions: { minValue: 0.01, maxValue: MAX_WEIGHT_KG, numberPrecision: 3 },
        default: 1,
        description: "Parcel weight in kg (maximum " + MAX_WEIGHT_KG + " kg)",
        displayOptions: { show: { operation: ["createShipment"] } },
      },
      {
        displayName: "Goods Description",
        name: "goodsDescription",
        type: "string",
        default: "",
        placeholder: "Dry parcel / electronics / clothing",
        description:
          "Optional product description checked locally to prevent chilled/frozen goods (EMA Kurer delivers dry parcels only)",
        displayOptions: { show: { operation: ["createShipment", "checkCoverage"] } },
      },
      {
        displayName: "Additional Fields",
        name: "additionalFields",
        type: "collection",
        placeholder: "Add Field",
        default: {},
        displayOptions: { show: { operation: ["createShipment"] } },
        options: [
          {
            displayName: "Recipient Phone",
            name: "recipientPhone",
            type: "string",
            default: "",
            placeholder: "+45 12345678",
          },
          {
            displayName: "Recipient Email",
            name: "recipientEmail",
            type: "string",
            default: "",
            placeholder: "kunde@example.dk",
          },
          {
            displayName: "Delivery Address Line 2",
            name: "deliveryAddress2",
            type: "string",
            default: "",
          },
          {
            displayName: "Care Of (c/o)",
            name: "careOf",
            type: "string",
            default: "",
          },
          {
            displayName: "Recipient Company",
            name: "recipientCompany",
            type: "string",
            default: "",
          },
          {
            displayName: "COD Amount (DKK)",
            name: "codAmountDkk",
            type: "number",
            default: 0,
          },
          {
            displayName: "Source",
            name: "source",
            type: "options",
            options: [
              { name: "API v1", value: "api_v1" },
              { name: "Shopify", value: "shopify" },
              { name: "WooCommerce", value: "woocommerce" },
            ],
            default: "api_v1",
          },
          {
            displayName: "Validate Sjælland Coverage Locally",
            name: "validateCoverage",
            type: "boolean",
            default: true,
          },
          {
            displayName: "Validate Dry Parcel Locally",
            name: "validateDryParcel",
            type: "boolean",
            default: true,
          },
        ],
      },

      // --- trackShipment / getLabel / cancelShipment / getPod ---
      {
        displayName: "Tracking Number",
        name: "trackingNumber",
        type: "string",
        required: true,
        default: "",
        placeholder: "EMA-2026-000123",
        displayOptions: {
          show: {
            operation: ["trackShipment", "getLabel", "cancelShipment", "getPod"],
          },
        },
      },

      // --- getLabel ---
      {
        displayName: "Label Format",
        name: "format",
        type: "options",
        options: [
          { name: "PDF", value: "pdf" },
          { name: "ZPL (Thermal Printer)", value: "zpl" },
        ],
        default: "pdf",
        displayOptions: { show: { operation: ["getLabel"] } },
      },
      {
        displayName: "Binary Property Name",
        name: "binaryPropertyName",
        type: "string",
        default: "data",
        required: true,
        description: "Name of the binary property where the downloaded label file will be stored",
        displayOptions: { show: { operation: ["getLabel"] } },
      },

      // --- checkCoverage ---
      {
        displayName: "Postal Code",
        name: "postalCode",
        type: "string",
        required: true,
        default: "",
        placeholder: "2630",
        displayOptions: { show: { operation: ["checkCoverage"] } },
      },
      {
        displayName: "Cut-Off Time (Europe/Copenhagen)",
        name: "cutoff",
        type: "string",
        default: "16:00",
        placeholder: "16:00",
        description: "Same-day evening delivery cut-off in HH:MM format (Europe/Copenhagen)",
        displayOptions: { show: { operation: ["checkCoverage"] } },
      },
      {
        displayName: "Reference Time (ISO 8601)",
        name: "referenceTime",
        type: "string",
        default: "",
        placeholder: "2026-12-21T13:30:00Z",
        description: "Optional ISO timestamp for testing cut-off logic; defaults to current time",
        displayOptions: { show: { operation: ["checkCoverage"] } },
      },
      {
        displayName: "Weight (kg)",
        name: "checkWeightKg",
        type: "number",
        default: 0,
        description: "Optional parcel weight in kg to validate against the " + MAX_WEIGHT_KG + " kg limit (0 = skip)",
        displayOptions: { show: { operation: ["checkCoverage"] } },
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const returnData: INodeExecutionData[] = [];

    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
      try {
        const operation = this.getNodeParameter("operation", itemIndex) as EmaOperation;

        if (operation === "checkCoverage") {
          const postalCode = this.getNodeParameter("postalCode", itemIndex) as string;
          const country = (this.getNodeParameter("country", itemIndex, "DK") as string) || "DK";
          const cutoff = (this.getNodeParameter("cutoff", itemIndex, "16:00") as string) || "16:00";
          const referenceTime = (this.getNodeParameter("referenceTime", itemIndex, "") as string).trim();
          const checkWeightKg = this.getNodeParameter("checkWeightKg", itemIndex, 0) as number;
          const goodsDescription = this.getNodeParameter("goodsDescription", itemIndex, "") as string;

          let now = new Date();
          if (referenceTime) {
            const parsed = new Date(referenceTime);
            if (Number.isNaN(parsed.getTime())) {
              throw new NodeOperationError(
                this.getNode(),
                "Invalid referenceTime ISO timestamp: '" + referenceTime + "'",
                { itemIndex },
              );
            }
            now = parsed;
          }

          const result = evaluateCoverage({
            postalCode,
            country,
            cutoff,
            now,
            weightKg: checkWeightKg > 0 ? checkWeightKg : null,
            goodsDescription,
          });

          returnData.push({
            json: result as unknown as IDataObject,
            pairedItem: { item: itemIndex },
          });
          continue;
        }

        const credentials = (await this.getCredentials("emaKurerApi", itemIndex)) as {
          apiKey?: string;
          baseUrl?: string;
        };
        const apiKey = String(credentials?.apiKey ?? "").trim();
        if (!apiKey) {
          throw new NodeOperationError(this.getNode(), "EMA Kurer API key is missing.", { itemIndex });
        }
        const baseUrl = normalizeApiV1BaseUrl(credentials?.baseUrl ?? DEFAULT_BASE_URL);

        const requestJson = async (
          method: "GET" | "POST",
          path: string,
          body?: IDataObject,
        ): Promise<IDataObject> => {
          const options: IHttpRequestOptions = {
            method,
            url: baseUrl + path,
            headers: {
              "X-EMA-API-Key": apiKey,
              Accept: "application/json",
              "User-Agent": "n8n-nodes-emakurer/0.1.0",
            },
            json: true,
          };
          if (body !== undefined) {
            options.body = body;
          }
          try {
            return (await this.helpers.httpRequest(options)) as IDataObject;
          } catch (error) {
            const rawMsg = error instanceof Error ? error.message : String(error);
            throw new NodeOperationError(this.getNode(), redactSecret(rawMsg, apiKey), {
              itemIndex,
            });
          }
        };

        if (operation === "createShipment") {
          const orderReference = (this.getNodeParameter("orderReference", itemIndex) as string).trim();
          const recipientName = (this.getNodeParameter("recipientName", itemIndex) as string).trim();
          const deliveryAddress = (this.getNodeParameter("deliveryAddress", itemIndex) as string).trim();
          const deliveryPostal = (this.getNodeParameter("deliveryPostal", itemIndex) as string).trim();
          const deliveryCity = (this.getNodeParameter("deliveryCity", itemIndex, "") as string).trim();
          const country = (this.getNodeParameter("country", itemIndex, "DK") as string).trim() || "DK";
          const serviceType = this.getNodeParameter("serviceType", itemIndex, "SAME_DAY_EVENING") as string;
          const weightKg = this.getNodeParameter("weightKg", itemIndex, 0) as number;
          const goodsDescription = (this.getNodeParameter("goodsDescription", itemIndex, "") as string).trim();
          const additionalFields = this.getNodeParameter("additionalFields", itemIndex, {}) as IDataObject;

          if (!orderReference || !recipientName || !deliveryAddress || !deliveryPostal) {
            throw new NodeOperationError(
              this.getNode(),
              "orderReference, recipientName, deliveryAddress, and deliveryPostal are required.",
              { itemIndex },
            );
          }

          const shouldValidateCoverage = additionalFields.validateCoverage !== false;
          const shouldValidateDry = additionalFields.validateDryParcel !== false;

          let normalizedPostal = deliveryPostal;
          if (shouldValidateCoverage) {
            const cov = evaluateCoverage({ postalCode: deliveryPostal, country });
            if (!cov.postalEligible || !cov.normalizedPostal) {
              throw new NodeOperationError(this.getNode(), cov.reason, { itemIndex });
            }
            normalizedPostal = cov.normalizedPostal;
          }

          if (shouldValidateDry) {
            const dry = validateDryParcel(goodsDescription);
            if (!dry.allowed) {
              throw new NodeOperationError(this.getNode(), dry.reason, { itemIndex });
            }
          }

          const weightValidation = validateWeightKg(weightKg);
          if (!weightValidation.allowed) {
            throw new NodeOperationError(this.getNode(), weightValidation.reason, { itemIndex });
          }

          const payload: IDataObject = {
            orderReference,
            recipientName,
            deliveryAddress,
            deliveryPostal: normalizedPostal,
            serviceType,
            source: (additionalFields.source as string) || "api_v1",
          };
          if (deliveryCity) payload.deliveryCity = deliveryCity;
          if (weightValidation.normalizedWeightKg !== null) {
            payload.weightKg = weightValidation.normalizedWeightKg;
          }
          if (typeof additionalFields.recipientPhone === "string" && additionalFields.recipientPhone.trim()) {
            payload.recipientPhone = additionalFields.recipientPhone.trim();
          }
          if (typeof additionalFields.recipientEmail === "string" && additionalFields.recipientEmail.trim()) {
            payload.recipientEmail = additionalFields.recipientEmail.trim();
          }
          if (typeof additionalFields.deliveryAddress2 === "string" && additionalFields.deliveryAddress2.trim()) {
            payload.deliveryAddress2 = additionalFields.deliveryAddress2.trim();
          }
          if (typeof additionalFields.careOf === "string" && additionalFields.careOf.trim()) {
            payload.careOf = additionalFields.careOf.trim();
          }
          if (typeof additionalFields.recipientCompany === "string" && additionalFields.recipientCompany.trim()) {
            payload.recipientCompany = additionalFields.recipientCompany.trim();
          }
          if (typeof additionalFields.codAmountDkk === "number" && additionalFields.codAmountDkk > 0) {
            payload.codAmountDkk = additionalFields.codAmountDkk;
          }

          const response = await requestJson("POST", "/parcels", payload);
          returnData.push({ json: response, pairedItem: { item: itemIndex } });
        } else if (operation === "trackShipment") {
          const trackingNumber = (this.getNodeParameter("trackingNumber", itemIndex) as string).trim();
          if (!trackingNumber) {
            throw new NodeOperationError(this.getNode(), "trackingNumber is required.", { itemIndex });
          }
          const response = await requestJson("GET", "/parcels/" + encodeURIComponent(trackingNumber));
          returnData.push({ json: response, pairedItem: { item: itemIndex } });
        } else if (operation === "cancelShipment") {
          const trackingNumber = (this.getNodeParameter("trackingNumber", itemIndex) as string).trim();
          if (!trackingNumber) {
            throw new NodeOperationError(this.getNode(), "trackingNumber is required.", { itemIndex });
          }
          const response = await requestJson(
            "POST",
            "/parcels/" + encodeURIComponent(trackingNumber) + "/cancel",
          );
          returnData.push({ json: response, pairedItem: { item: itemIndex } });
        } else if (operation === "getPod") {
          const trackingNumber = (this.getNodeParameter("trackingNumber", itemIndex) as string).trim();
          if (!trackingNumber) {
            throw new NodeOperationError(this.getNode(), "trackingNumber is required.", { itemIndex });
          }
          const response = await requestJson(
            "GET",
            "/parcels/" + encodeURIComponent(trackingNumber) + "/pod",
          );
          returnData.push({ json: response, pairedItem: { item: itemIndex } });
        } else if (operation === "getLabel") {
          const trackingNumber = (this.getNodeParameter("trackingNumber", itemIndex) as string).trim();
          if (!trackingNumber) {
            throw new NodeOperationError(this.getNode(), "trackingNumber is required.", { itemIndex });
          }
          const format = (this.getNodeParameter("format", itemIndex, "pdf") as "pdf" | "zpl") || "pdf";
          const binaryPropertyName =
            (this.getNodeParameter("binaryPropertyName", itemIndex, "data") as string).trim() || "data";

          const contentType = format === "pdf" ? "application/pdf" : "text/plain";
          const fileName = "ema-label-" + trackingNumber + "." + format;

          let rawBody: Buffer;
          try {
            const resp = await this.helpers.httpRequest({
              method: "GET",
              url: baseUrl + "/parcels/" + encodeURIComponent(trackingNumber) + "/label." + format,
              headers: {
                "X-EMA-API-Key": apiKey,
                Accept: contentType,
                "User-Agent": "n8n-nodes-emakurer/0.1.0",
              },
              encoding: "arraybuffer",
            });
            rawBody = Buffer.isBuffer(resp)
              ? resp
              : resp instanceof ArrayBuffer
                ? Buffer.from(resp)
                : typeof resp === "string"
                  ? Buffer.from(resp, "utf8")
                  : Buffer.from(resp as Uint8Array);
          } catch (error) {
            const rawMsg = error instanceof Error ? error.message : String(error);
            throw new NodeOperationError(this.getNode(), redactSecret(rawMsg, apiKey), {
              itemIndex,
            });
          }

          const binaryData = await this.helpers.prepareBinaryData(rawBody, fileName, contentType);
          returnData.push({
            json: {
              trackingNumber,
              format,
              fileName,
              contentType,
              sizeBytes: rawBody.length,
              binaryPropertyName,
            },
            binary: {
              [binaryPropertyName]: binaryData,
            },
            pairedItem: { item: itemIndex },
          });
        }
      } catch (error) {
        if (this.continueOnFail()) {
          returnData.push({
            json: {
              error: error instanceof Error ? error.message : String(error),
            },
            pairedItem: { item: itemIndex },
          });
          continue;
        }
        throw error;
      }
    }

    return [returnData];
  }
}
