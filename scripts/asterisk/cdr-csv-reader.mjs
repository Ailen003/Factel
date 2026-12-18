import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { basename, dirname, join } from "node:path";

export function parseCsvRow(text, separator = ",", quote = '"') {
  const values = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (character === quote) {
      if (quoted && text[index + 1] === quote) {
        value += quote;
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (character === separator && !quoted) {
      values.push(value);
      value = "";
      continue;
    }

    value += character;
  }

  values.push(value);
  return values;
}

export function takeCompleteCsvRecords(text, quote = '"') {
  const records = [];
  let quoted = false;
  let start = 0;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (character === quote) {
      if (quoted && text[index + 1] === quote) {
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (character === "\n" && !quoted) {
      records.push(text.slice(start, index + 1));
      start = index + 1;
    }
  }

  return { records, remaining: text.slice(start) };
}

function removeLineEnding(record) {
  return record.replace(/\r?\n$/, "");
}

function fileIdentity(fileStats) {
  return `${fileStats.dev ?? ""}:${fileStats.ino ?? ""}`;
}

function sameFileIdentity(left, right) {
  return left && right && left !== ":" && left === right;
}

function wildcardToRegExp(pattern) {
  return new RegExp(
    `^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
  );
}

export async function selectLatestMatchingFile(pattern) {
  const directory = dirname(pattern);
  const filePattern = basename(pattern);
  const matcher = wildcardToRegExp(filePattern);
  const entries = await readdir(directory, { withFileTypes: true });
  const matches = entries
    .filter((entry) => entry.isFile() && matcher.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  return matches.length > 0 ? join(directory, matches.at(-1)) : undefined;
}

export class CdrCsvReader {
  constructor(config, log = console.log, onRecord = undefined) {
    this.config = config;
    this.log = log;
    this.onRecord = onRecord ?? ((record) => this.printRecord(record));
    this.offset = 0;
    this.fileId = undefined;
    this.activePath = undefined;
    this.pending = "";
    this.stopping = false;
    this.started = false;
    this.headerSkipped = false;
    this.lastMissingFileLog = 0;
  }

  timestamped(message, details) {
    const timestamp = new Date().toISOString();
    const output = `[${timestamp}] ${message}`;
    if (details === undefined) this.log(output);
    else this.log(output, details);
  }

  async loadState() {
    try {
      const state = JSON.parse(await readFile(this.config.stateFile, "utf8"));
      this.offset = Number.isInteger(state.offset) && state.offset >= 0 ? state.offset : 0;
      this.fileId = state.fileId;
      this.activePath = state.path;
    } catch (error) {
      if (error.code !== "ENOENT") {
        this.timestamped(`No se pudo leer el cursor CDR: ${error.message}. Se empieza desde 0.`);
      }
    }
  }

  async saveState() {
    const directory = dirname(this.config.stateFile);
    await mkdir(directory, { recursive: true });
    const temporaryPath = `${this.config.stateFile}.tmp`;
    await writeFile(
      temporaryPath,
      `${JSON.stringify({ path: this.activePath, fileId: this.fileId, offset: this.offset })}\n`,
      "utf8",
    );
    await rename(temporaryPath, this.config.stateFile);
  }

  resetCursor(reason) {
    this.offset = 0;
    this.pending = "";
    this.headerSkipped = false;
    this.timestamped(`Cursor CDR reiniciado: ${reason}.`);
  }

  async readNewText(fileSize) {
    const pendingBytes = Buffer.byteLength(this.pending, "utf8");
    const readOffset = this.offset + pendingBytes;
    if (fileSize <= readOffset) return "";

    const chunks = [];
    const stream = createReadStream(this.activePath, {
      start: readOffset,
      end: fileSize - 1,
      encoding: "utf8",
    });

    for await (const chunk of stream) chunks.push(chunk);
    return chunks.join("");
  }

  async poll() {
    let nextPath = this.config.path;

    if (this.config.pattern) {
      try {
        nextPath = await selectLatestMatchingFile(this.config.pattern);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        nextPath = undefined;
      }
    }

    if (!nextPath) {
      if (Date.now() - this.lastMissingFileLog > 30000) {
        this.timestamped(`Esperando archivo CDR: ${this.config.pattern ?? this.config.path}`);
        this.lastMissingFileLog = Date.now();
      }
      return;
    }

    if (this.activePath && this.activePath !== nextPath) {
      this.resetCursor("apareció un nuevo archivo mensual");
    }
    this.activePath = nextPath;

    let fileStats;

    try {
      fileStats = await stat(this.activePath);
    } catch (error) {
      if (error.code === "ENOENT") {
        if (Date.now() - this.lastMissingFileLog > 30000) {
          this.timestamped(`Esperando archivo CDR: ${this.activePath}`);
          this.lastMissingFileLog = Date.now();
        }
        return;
      }
      throw error;
    }

    const currentFileId = fileIdentity(fileStats);
    if (
      (this.fileId && currentFileId && !sameFileIdentity(this.fileId, currentFileId)) ||
      fileStats.size < this.offset
    ) {
      this.resetCursor("el archivo fue rotado o truncado");
    }

    this.fileId = currentFileId;
    const newText = await this.readNewText(fileStats.size);
    if (!newText) return;

    this.pending += newText;
    const result = takeCompleteCsvRecords(this.pending, this.config.quote);
    this.pending = result.remaining;

    for (const rawRecord of result.records) {
      this.offset += Buffer.byteLength(rawRecord, "utf8");
      const line = removeLineEnding(rawRecord);
      if (!line.trim()) continue;

      if (this.config.hasHeader && !this.headerSkipped) {
        this.headerSkipped = true;
        this.timestamped("Cabecera CDR omitida.");
        continue;
      }

      const values = parseCsvRow(line, this.config.separator, this.config.quote);
      const fields = Object.fromEntries(
        this.config.columns.map((column, index) => [column, values[index] ?? ""]),
      );

      await this.onRecord({ fields, values, raw: line });
    }

    await this.saveState();
  }

  printRecord(record) {
    const fields = record.fields;
    const nonAnsweredWithBillsec =
      fields.disposition !== "ANSWERED" && Number(fields.billsec) > 0;
    this.timestamped(
      `[CDR] ${fields.start || "fecha desconocida"} | ${fields.src || "?"} -> ${fields.dst || "?"} | disposition=${fields.disposition || "?"} | duración=${fields.duration || "0"}s | billsec_asterisk=${fields.billsec || "0"}s | answer=${fields.answer || "vacío"} | canal=${fields.channel || "?"} -> ${fields.dstchannel || "?"} | uniqueid=${fields.uniqueid || "?"}${nonAnsweredWithBillsec ? " | revisar: NO ANSWER con billsec > 0" : ""}`,
    );
  }

  async start() {
    if (this.started) return;
    this.started = true;
    await this.loadState();
    this.timestamped(`Iniciando lector CDR: ${this.config.pattern ?? this.config.path}`);

    while (!this.stopping) {
      try {
        await this.poll();
      } catch (error) {
        this.timestamped(`Error leyendo CDR: ${error.message}`);
      }

      await new Promise((resolve) => setTimeout(resolve, this.config.pollIntervalMs));
    }
  }

  stop() {
    this.stopping = true;
  }
}
