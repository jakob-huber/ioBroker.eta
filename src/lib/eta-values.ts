import type { EtaReading, EtaValue, EtaVarInfo } from "./eta-types";

const UNAVAILABLE = new Set(["xxx", "---"]);

export function normalizeAddress(uri: string): string {
	const parts = uri
		.trim()
		.split("/")
		.filter(part => part.length > 0);
	const tail = parts.slice(-5);
	if (tail.length !== 5 || tail.some(part => !/^\d+$/.test(part))) {
		throw new Error(`Not an ETA variable address: ${uri}`);
	}
	return tail.join("/");
}

export function tryNormalizeAddress(uri: string): string | null {
	try {
		return normalizeAddress(uri);
	} catch {
		return null;
	}
}

export function stateIdForUri(uri: string): string {
	return normalizeAddress(uri).replaceAll("/", "_");
}

export function uriFromStateId(id: string): string | null {
	const parts = id.split("_");
	if (parts.length !== 5 || parts.some(part => !/^\d+$/.test(part))) {
		return null;
	}
	return parts.join("/");
}

export function toReading(value: EtaValue, info?: EtaVarInfo): EtaReading {
	const unit = value.unit || info?.unit || "";
	if (UNAVAILABLE.has(value.text.trim())) {
		return { uri: value.uri, value: null, text: value.text, unit };
	}
	const option = info?.options.find(item => item.raw === value.raw);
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

export function encodeWrite(info: EtaVarInfo, value: unknown): number {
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

export function roleFor(unit: string, writable: boolean, hasOptions: boolean): string {
	if (hasOptions) {
		return writable ? "state" : "text";
	}
	if (unit === "°C") {
		return writable ? "level.temperature" : "value.temperature";
	}
	return writable ? "level" : "value";
}

function encodeOption(info: EtaVarInfo, value: unknown): number {
	if (typeof value === "string") {
		const match = info.options.find(option => option.label === value);
		if (!match) {
			throw new Error(`${JSON.stringify(value)} is not a valid option for ${info.name}`);
		}
		return match.raw;
	}
	if (typeof value === "number" && info.options.some(option => option.raw === value)) {
		return value;
	}
	throw new Error(`${info.name} expects an option label or code`);
}

function coerceNumber(value: unknown): number {
	if (typeof value === "number") {
		return value;
	}
	if (typeof value === "string") {
		return Number(value.trim().replace(",", "."));
	}
	return Number.NaN;
}
