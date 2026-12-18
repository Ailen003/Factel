import net from "node:net";
import tls from "node:tls";

function encodeCommand(parts) {
  const values = parts.map(String);
  return `*${values.length}\r\n${values.map((value) => `$${Buffer.byteLength(value)}\r\n${value}\r\n`).join("")}`;
}

function parseReply(buffer) {
  const lineEnd = buffer.indexOf("\r\n");
  if (lineEnd < 0) return undefined;
  const marker = buffer[0];
  if (marker === "+" || marker === "-" || marker === ":") {
    return { value: marker === "-" ? new Error(buffer.slice(1, lineEnd)) : buffer.slice(1, lineEnd), rest: buffer.slice(lineEnd + 2) };
  }
  if (marker === "$") {
    const length = Number(buffer.slice(1, lineEnd));
    if (length === -1) return { value: null, rest: buffer.slice(lineEnd + 2) };
    const end = lineEnd + 2 + length;
    if (buffer.length < end + 2) return undefined;
    return { value: buffer.slice(lineEnd + 2, end), rest: buffer.slice(end + 2) };
  }
  throw new Error(`Respuesta Redis no soportada: ${marker}`);
}

export class RedisJsonCache {
  constructor(url = process.env.REDIS_URL, { prefix = "factel:live:", ttlSeconds = 900 } = {}) {
    this.url = url;
    this.prefix = prefix;
    this.ttlSeconds = ttlSeconds;
    this.socket = undefined;
    this.buffer = "";
    this.pending = undefined;
    this.ready = undefined;
    this.operation = Promise.resolve();
    this.initialized = undefined;
  }

  enabled() {
    return Boolean(this.url);
  }

  async connect() {
    if (!this.enabled()) return false;
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const parsed = new URL(this.url);
      const secure = parsed.protocol === "rediss:";
      const options = { host: parsed.hostname, port: Number(parsed.port || 6379) };
      const socket = (secure ? tls : net).connect(options);
      this.socket = socket;
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => this.receive(chunk));
      socket.once("error", (error) => {
        this.ready = undefined;
        this.rejectPending(error);
        reject(error);
      });
      socket.once("connect", () => resolve(true));
    });
    return this.ready;
  }

  receive(chunk) {
    this.buffer += chunk;
    const reply = parseReply(this.buffer);
    if (!reply) return;
    this.buffer = reply.rest;
    const pending = this.pending;
    this.pending = undefined;
    if (!pending) return;
    if (reply.value instanceof Error) pending.reject(reply.value);
    else pending.resolve(reply.value);
  }

  rejectPending(error) {
    this.pending?.reject(error);
    this.pending = undefined;
  }

  async rawCommand(parts) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.socket.write(encodeCommand(parts));
    });
  }

  async command(parts) {
    await this.connect();
    if (!this.initialized) {
      const parsed = new URL(this.url);
      this.initialized = (async () => {
        if (parsed.password) await this.rawCommand(["AUTH", parsed.username || "default", parsed.password]);
        if (parsed.pathname.length > 1) await this.rawCommand(["SELECT", parsed.pathname.slice(1)]);
      })();
    }
    await this.initialized;
    return this.rawCommand(parts);
  }

  key(uniqueid) {
    return `${this.prefix}${uniqueid}`;
  }

  async setLiveCall(uniqueid, state) {
    if (!this.enabled()) return;
    await this.enqueue(() => this.command(["SET", this.key(uniqueid), JSON.stringify(state), "EX", this.ttlSeconds]));
  }

  async deleteLiveCall(uniqueid) {
    if (!this.enabled()) return;
    await this.enqueue(() => this.command(["DEL", this.key(uniqueid)]));
  }

  enqueue(operation) {
    const result = this.operation.then(operation, operation);
    this.operation = result.catch(() => {});
    return result;
  }

  async close() {
    this.socket?.end();
    this.socket = undefined;
    this.ready = undefined;
    this.initialized = undefined;
  }
}

export function createLiveCallHandler(cache, log = console.log) {
  return async (message) => {
    const uniqueid = message.Uniqueid ?? message.Linkedid;
    if (!uniqueid) return;
    const terminal = message.Event === "Hangup";
    const state = {
      uniqueid,
      event: message.Event,
      status: terminal ? "FINISHED" : "LIVE",
      channel: message.Channel ?? null,
      destination: message.DestChannel ?? message.Exten ?? null,
      dialStatus: message.DialStatus ?? null,
      cause: message.Cause ?? null,
      observedAt: new Date().toISOString(),
    };
    try {
      if (terminal) await cache.deleteLiveCall(uniqueid);
      else await cache.setLiveCall(uniqueid, state);
    } catch (error) {
      log(`[Redis] no se pudo actualizar ${uniqueid}: ${error.message}`);
    }
  };
}
