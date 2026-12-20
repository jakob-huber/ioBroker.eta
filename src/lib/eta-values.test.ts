import assert from "node:assert/strict";
import { encodeWrite, toReading } from "./eta-values";
import type { EtaValue, EtaVarInfo } from "./eta-types";

const temperature: EtaValue = {
	uri: "264/10241/0/11127/0",
	raw: 51,
	text: "5,1",
	unit: "°C",
	scale: 10,
	decPlaces: 1,
	textOffset: 0,
};

describe("ETA values", () => {
	it("scales a numeric reading and drops unavailable text", () => {
		assert.equal(toReading(temperature).value, 5.1);
		assert.equal(toReading({ ...temperature, text: "xxx", raw: 0 }).value, null);
	});

	it("writes the raw boiler value and rejects a read-only variable", () => {
		const info: EtaVarInfo = {
			uri: temperature.uri,
			name: "Außentemperaturfühler",
			type: "NUMERIC",
			unit: "°C",
			scale: 10,
			writable: true,
			min: 0,
			max: 1000,
			options: [],
		};
		assert.equal(encodeWrite(info, 5.1), 51);
		assert.throws(() => encodeWrite({ ...info, writable: false }, 5.1), /read-only/);
	});
});
