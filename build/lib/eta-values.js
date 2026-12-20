"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var eta_values_exports = {};
__export(eta_values_exports, {
  encodeWrite: () => encodeWrite,
  normalizeAddress: () => normalizeAddress,
  roleFor: () => roleFor,
  stateIdForUri: () => stateIdForUri,
  toReading: () => toReading,
  tryNormalizeAddress: () => tryNormalizeAddress,
  uriFromStateId: () => uriFromStateId
});
module.exports = __toCommonJS(eta_values_exports);
const UNAVAILABLE = /* @__PURE__ */ new Set(["xxx", "---"]);
function normalizeAddress(uri) {
  const parts = uri.trim().split("/").filter((part) => part.length > 0);
  const tail = parts.slice(-5);
  if (tail.length !== 5 || tail.some((part) => !/^\d+$/.test(part))) {
    throw new Error(`Not an ETA variable address: ${uri}`);
  }
  return tail.join("/");
}
function tryNormalizeAddress(uri) {
  try {
    return normalizeAddress(uri);
  } catch {
    return null;
  }
}
function stateIdForUri(uri) {
  return normalizeAddress(uri).replaceAll("/", "_");
}
function uriFromStateId(id) {
  const parts = id.split("_");
  if (parts.length !== 5 || parts.some((part) => !/^\d+$/.test(part))) {
    return null;
  }
  return parts.join("/");
}
function toReading(value, info) {
  const unit = value.unit || info?.unit || "";
  if (UNAVAILABLE.has(value.text.trim())) {
    return { uri: value.uri, value: null, text: value.text, unit };
  }
  const option = info?.options.find((item) => item.raw === value.raw);
  if (option) {
    return { uri: value.uri, value: option.label, text: option.label, unit };
  }
  if (value.textOffset || info?.type === "TEXT") {
    return { uri: value.uri, value: value.text, text: value.text, unit };
  }
  const scaled = value.raw / (value.scale || 1);
  const factor = 10 ** value.decPlaces;
  const numeric = Math.round(scaled * factor) / factor;
  return { uri: value.uri, value: numeric, text: value.text, unit };
}
function encodeWrite(info, value) {
  if (!info.writable) {
    throw new Error(`${info.name} is read-only`);
  }
  if (info.type.toUpperCase().includes("TIME")) {
    throw new Error(`${info.name} uses a time interval and cannot be written as a single value`);
  }
  if (info.options.length > 0) {
    return encodeOption(info, value);
  }
  const numeric = coerceNumber(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`${info.name} expects a number`);
  }
  const raw = Math.round(numeric * (info.scale || 1));
  if (info.min != null && raw < info.min) {
    throw new Error(`${numeric} is below the minimum for ${info.name}`);
  }
  if (info.max != null && raw > info.max) {
    throw new Error(`${numeric} is above the maximum for ${info.name}`);
  }
  return raw;
}
function roleFor(unit, writable, hasOptions) {
  if (hasOptions) {
    return writable ? "state" : "text";
  }
  if (unit === "\xB0C") {
    return writable ? "level.temperature" : "value.temperature";
  }
  return writable ? "level" : "value";
}
function encodeOption(info, value) {
  if (typeof value === "string") {
    const match = info.options.find((option) => option.label === value);
    if (!match) {
      throw new Error(`${JSON.stringify(value)} is not a valid option for ${info.name}`);
    }
    return match.raw;
  }
  if (typeof value === "number" && info.options.some((option) => option.raw === value)) {
    return value;
  }
  throw new Error(`${info.name} expects an option label or code`);
}
function coerceNumber(value) {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return Number(value.trim().replace(",", "."));
  }
  return Number.NaN;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  encodeWrite,
  normalizeAddress,
  roleFor,
  stateIdForUri,
  toReading,
  tryNormalizeAddress,
  uriFromStateId
});
//# sourceMappingURL=eta-values.js.map
