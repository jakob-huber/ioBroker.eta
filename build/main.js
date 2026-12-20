"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var utils = __toESM(require("@iobroker/adapter-core"));
var import_eta_client = require("./lib/eta-client");
var import_eta_values = require("./lib/eta-values");
class Eta extends utils.Adapter {
  client = null;
  timer;
  stopped = false;
  polling = false;
  menu = [];
  infos = /* @__PURE__ */ new Map();
  lastValues = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    super({
      ...options,
      name: "eta"
    });
    this.on("ready", this.onReady.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  async onReady() {
    await this.setState("info.connection", false, true);
    const host = String(this.config.host || "").trim();
    const port = Number(this.config.port) || 8080;
    if (!host) {
      this.log.error("ETA host is not configured");
      return;
    }
    this.client = new import_eta_client.EtaClient({ host, port, timeoutMs: 1e4 });
    this.subscribeStates("*");
    await this.refresh(true);
  }
  async refresh(discover) {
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
      const values = await this.client.read(this.menu.map((entry) => entry.uri));
      for (const entry of this.menu) {
        const value = values.get(entry.uri);
        if (!value) {
          continue;
        }
        const reading = (0, import_eta_values.toReading)(value, this.infos.get(entry.uri));
        const id = (0, import_eta_values.stateIdForUri)(entry.uri);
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
  scheduleNext() {
    if (this.stopped) {
      return;
    }
    const seconds = Math.max(10, Number(this.config.pollInterval) || 30);
    this.timer = this.setTimeout(() => {
      void this.refresh(false);
    }, seconds * 1e3);
  }
  async ensureObjects(entries) {
    for (const entry of entries) {
      const id = (0, import_eta_values.stateIdForUri)(entry.uri);
      await this.extendObject(id, {
        type: "state",
        common: {
          name: entry.name,
          type: "mixed",
          role: "value",
          read: true,
          write: false
        },
        native: {
          uri: entry.uri,
          path: entry.path
        }
      });
    }
    await this.setObjectNotExistsAsync("errors", {
      type: "channel",
      common: { name: "Errors" },
      native: {}
    });
    await this.setObjectNotExistsAsync("errors.count", {
      type: "state",
      common: {
        name: "Active faults",
        type: "number",
        role: "value",
        read: true,
        write: false,
        def: 0
      },
      native: {}
    });
    await this.setObjectNotExistsAsync("errors.text", {
      type: "state",
      common: {
        name: "Active fault messages",
        type: "string",
        role: "text",
        read: true,
        write: false,
        def: ""
      },
      native: {}
    });
  }
  async loadVarInfos() {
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
          `No variable info for ${entry.uri}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    this.log.info(`Loaded variable info for ${loaded} ETA datapoints`);
  }
  async applyInfo(entry, info) {
    const id = (0, import_eta_values.stateIdForUri)(entry.uri);
    const unit = info.unit || void 0;
    const scale = info.scale || 1;
    const states = info.options.length > 0 ? Object.fromEntries(info.options.map((option) => [option.label, option.label])) : void 0;
    const type = info.options.length > 0 || info.type === "TEXT" ? "string" : "number";
    await this.extendObject(id, {
      type: "state",
      common: {
        name: entry.name,
        type,
        role: (0, import_eta_values.roleFor)(info.unit, info.writable, info.options.length > 0),
        read: true,
        write: info.writable,
        ...unit ? { unit } : {},
        ...info.min != null ? { min: info.min / scale } : {},
        ...info.max != null ? { max: info.max / scale } : {},
        ...states ? { states } : {}
      },
      native: {
        uri: entry.uri,
        path: entry.path,
        writable: info.writable
      }
    });
  }
  async publishErrors() {
    if (!this.client) {
      return;
    }
    const faults = await this.client.errors();
    const text = faults.map((fault) => [fault.source, fault.message, fault.description].filter((part) => part.length > 0).join(": ")).join(" | ");
    await this.setState("errors.count", { val: faults.length, ack: true });
    await this.setState("errors.text", { val: text, ack: true });
  }
  onStateChange(id, state) {
    if (!state || state.ack) {
      return;
    }
    const shortId = id.startsWith(`${this.namespace}.`) ? id.slice(this.namespace.length + 1) : id;
    const uri = (0, import_eta_values.uriFromStateId)(shortId);
    if (!uri) {
      return;
    }
    void this.handleWrite(shortId, uri, state.val);
  }
  async handleWrite(id, uri, value) {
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
      const raw = (0, import_eta_values.encodeWrite)(info, value);
      const written = await this.client.write(uri, raw);
      const reading = (0, import_eta_values.toReading)(written, info);
      this.lastValues.set(id, reading.value);
      await this.setState(id, { val: reading.value, ack: true });
    } catch (error) {
      this.log.error(`ETA write ${uri} failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.setState(id, { val: previous, ack: true });
    }
  }
  onUnload(callback) {
    this.stopped = true;
    if (this.timer) {
      this.clearTimeout(this.timer);
      this.timer = void 0;
    }
    const client = this.client;
    this.client = null;
    if (!client) {
      callback();
      return;
    }
    void client.releaseSets().catch((error) => {
      this.log.warn(
        `Could not remove ETA variable sets: ${error instanceof Error ? error.message : String(error)}`
      );
    }).finally(() => {
      client.close();
      callback();
    });
  }
}
if (require.main !== module) {
  module.exports = (options) => new Eta(options);
} else {
  (() => new Eta())();
}
//# sourceMappingURL=main.js.map
