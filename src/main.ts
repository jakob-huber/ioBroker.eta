import * as utils from "@iobroker/adapter-core";
import { EtaClient } from "./lib/eta-client";
import type { EtaMenuEntry, EtaVarInfo } from "./lib/eta-types";
import { encodeWrite, roleFor, stateIdForUri, toReading, uriFromStateId } from "./lib/eta-values";

class Eta extends utils.Adapter {
	private client: EtaClient | null = null;
	private timer: ioBroker.Timeout | undefined;
	private stopped = false;
	private polling = false;
	private menu: EtaMenuEntry[] = [];
	private readonly infos = new Map<string, EtaVarInfo>();
	private readonly lastValues = new Map<string, ioBroker.StateValue>();

	public constructor(options: Partial<utils.AdapterOptions> = {}) {
		super({
			...options,
			name: "eta",
		});
		this.on("ready", this.onReady.bind(this));
		this.on("stateChange", this.onStateChange.bind(this));
		this.on("unload", this.onUnload.bind(this));
	}

	private async onReady(): Promise<void> {
		await this.setState("info.connection", false, true);
		const host = String(this.config.host || "").trim();
		const port = Number(this.config.port) || 8080;
		if (!host) {
			this.log.error("ETA host is not configured");
			return;
		}
		this.client = new EtaClient({ host, port, timeoutMs: 10_000 });
		this.subscribeStates("*");
		await this.refresh(true);
	}

	private async refresh(discover: boolean): Promise<void> {
		if (this.stopped || !this.client || this.polling) {
			return;
		}
		this.polling = true;
		try {
			if (discover || this.menu.length === 0) {
				this.menu = await this.client.menu();
				await this.ensureObjects(this.menu);
				this.log.info(`ETA menu contains ${this.menu.length} datapoints`);
			}
			const values = await this.client.read(this.menu.map(entry => entry.uri));
			for (const entry of this.menu) {
				const value = values.get(entry.uri);
				if (!value) {
					continue;
				}
				const reading = toReading(value, this.infos.get(entry.uri));
				const id = stateIdForUri(entry.uri);
				this.lastValues.set(id, reading.value);
				await this.setState(id, { val: reading.value, ack: true });
			}
			await this.publishErrors();
			await this.setState("info.connection", true, true);
			if (discover) {
				void this.loadVarInfos();
			}
		} catch (error) {
			await this.setState("info.connection", false, true);
			this.log.error(`ETA poll failed: ${error instanceof Error ? error.message : String(error)}`);
		} finally {
			this.polling = false;
			this.scheduleNext();
		}
	}

	private scheduleNext(): void {
		if (this.stopped) {
			return;
		}
		const seconds = Math.max(10, Number(this.config.pollInterval) || 30);
		this.timer = this.setTimeout(() => {
			void this.refresh(false);
		}, seconds * 1000);
	}

	private async ensureObjects(entries: EtaMenuEntry[]): Promise<void> {
		for (const entry of entries) {
			const id = stateIdForUri(entry.uri);
			await this.extendObject(id, {
				type: "state",
				common: {
					name: entry.name,
					type: "mixed",
					role: "value",
					read: true,
					write: false,
				},
				native: {
					uri: entry.uri,
					path: entry.path,
				},
			});
		}
		await this.setObjectNotExistsAsync("errors", {
			type: "channel",
			common: { name: "Errors" },
			native: {},
		});
		await this.setObjectNotExistsAsync("errors.count", {
			type: "state",
			common: {
				name: "Active faults",
				type: "number",
				role: "value",
				read: true,
				write: false,
				def: 0,
			},
			native: {},
		});
		await this.setObjectNotExistsAsync("errors.text", {
			type: "state",
			common: {
				name: "Active fault messages",
				type: "string",
				role: "text",
				read: true,
				write: false,
				def: "",
			},
			native: {},
		});
	}

	private async loadVarInfos(): Promise<void> {
		if (!this.client) {
			return;
		}
		let loaded = 0;
		for (const entry of this.menu) {
			if (this.stopped) {
				return;
			}
			try {
				const info = await this.client.varInfo(entry.uri);
				this.infos.set(entry.uri, info);
				await this.applyInfo(entry, info);
				loaded += 1;
			} catch (error) {
				this.log.debug(
					`No variable info for ${entry.uri}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
		this.log.info(`Loaded variable info for ${loaded} ETA datapoints`);
	}

	private async applyInfo(entry: EtaMenuEntry, info: EtaVarInfo): Promise<void> {
		const id = stateIdForUri(entry.uri);
		const unit = info.unit || undefined;
		const scale = info.scale || 1;
		const states =
			info.options.length > 0
				? Object.fromEntries(info.options.map(option => [option.label, option.label]))
				: undefined;
		const type = info.options.length > 0 || info.type === "TEXT" ? "string" : "number";
		await this.extendObject(id, {
			type: "state",
			common: {
				name: entry.name,
				type,
				role: roleFor(info.unit, info.writable, info.options.length > 0),
				read: true,
				write: info.writable,
				...(unit ? { unit } : {}),
				...(info.min != null ? { min: info.min / scale } : {}),
				...(info.max != null ? { max: info.max / scale } : {}),
				...(states ? { states } : {}),
			},
			native: {
				uri: entry.uri,
				path: entry.path,
				writable: info.writable,
			},
		});
	}

	private async publishErrors(): Promise<void> {
		if (!this.client) {
			return;
		}
		const faults = await this.client.errors();
		const text = faults
			.map(fault => [fault.source, fault.message, fault.description].filter(part => part.length > 0).join(": "))
			.join(" | ");
		await this.setState("errors.count", { val: faults.length, ack: true });
		await this.setState("errors.text", { val: text, ack: true });
	}

	private onStateChange(id: string, state: ioBroker.State | null | undefined): void {
		if (!state || state.ack) {
			return;
		}
		const shortId = id.startsWith(`${this.namespace}.`) ? id.slice(this.namespace.length + 1) : id;
		const uri = uriFromStateId(shortId);
		if (!uri) {
			return;
		}
		void this.handleWrite(shortId, uri, state.val);
	}

	private async handleWrite(id: string, uri: string, value: ioBroker.StateValue): Promise<void> {
		const info = this.infos.get(uri);
		const previous = this.lastValues.get(id) ?? null;
		if (!this.client || !info) {
			this.log.warn(`Ignoring write to ${uri} until ETA variable info is loaded`);
			await this.setState(id, { val: previous, ack: true });
			return;
		}
		if (!info.writable) {
			this.log.warn(`Ignoring write to read-only ETA datapoint ${uri}`);
			await this.setState(id, { val: previous, ack: true });
			return;
		}
		try {
			const raw = encodeWrite(info, value);
			const written = await this.client.write(uri, raw);
			const reading = toReading(written, info);
			this.lastValues.set(id, reading.value);
			await this.setState(id, { val: reading.value, ack: true });
		} catch (error) {
			this.log.error(`ETA write ${uri} failed: ${error instanceof Error ? error.message : String(error)}`);
			await this.setState(id, { val: previous, ack: true });
		}
	}

	private onUnload(callback: () => void): void {
		this.stopped = true;
		if (this.timer) {
			this.clearTimeout(this.timer);
			this.timer = undefined;
		}
		const client = this.client;
		this.client = null;
		if (!client) {
			callback();
			return;
		}
		void client
			.releaseSets()
			.catch(error => {
				this.log.warn(
					`Could not remove ETA variable sets: ${error instanceof Error ? error.message : String(error)}`,
				);
			})
			.finally(() => {
				client.close();
				callback();
			});
	}
}

if (require.main !== module) {
	module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new Eta(options);
} else {
	(() => new Eta())();
}
