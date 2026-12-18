export const DEFAULT_CDR_COLUMNS = [
  "accountcode",
  "src",
  "dst",
  "dcontext",
  "clid",
  "channel",
  "dstchannel",
  "lastapp",
  "lastdata",
  "start",
  "answer",
  "end",
  "duration",
  "billsec",
  "disposition",
  "amaflags",
  "uniqueid",
  "userfield",
];

function numberFromEnv(value, fallback) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? number : fallback;
}

function booleanFromEnv(value, fallback) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "si"].includes(value.toLowerCase());
}

function requireText(value, name) {
  if (!value) throw new Error(`Falta ${name} en las variables de entorno.`);
  return value;
}

export function readAmiConfig(env = process.env) {
  const amiPort = numberFromEnv(env.AMI_PORT, 5038);
  if (!Number.isInteger(amiPort) || amiPort < 1 || amiPort > 65535) {
    throw new Error("AMI_PORT debe ser un puerto TCP válido.");
  }

  return {
    host: requireText(env.AMI_HOST, "AMI_HOST"),
    port: amiPort,
    username: requireText(env.AMI_USERNAME, "AMI_USERNAME"),
    secret: requireText(env.AMI_SECRET ?? env.AMI_PASSWORD, "AMI_SECRET"),
    reconnectMaxMs: numberFromEnv(env.AMI_RECONNECT_MAX_MS, 30000),
    connectTimeoutMs: numberFromEnv(env.AMI_CONNECT_TIMEOUT_MS, 10000),
    listIntervalMs: numberFromEnv(env.AMI_LIST_INTERVAL_MS, 0),
  };
}

function createCdrConfig(env = process.env, required = false) {
  if (required && !env.CDR_CSV_PATH && !env.CDR_CSV_PATTERN) {
    throw new Error("Falta CDR_CSV_PATH o CDR_CSV_PATTERN en las variables de entorno.");
  }

  const cdrColumns = (env.CDR_COLUMNS ?? DEFAULT_CDR_COLUMNS.join(","))
    .split(",")
    .map((column) => column.trim())
    .filter(Boolean);

  return {
    enabled: Boolean(env.CDR_CSV_PATH ?? env.CDR_CSV_PATTERN),
    path: env.CDR_CSV_PATH,
    pattern: env.CDR_CSV_PATTERN,
    columns: cdrColumns,
    hasHeader: booleanFromEnv(env.CDR_HAS_HEADER, false),
    separator: env.CDR_SEPARATOR ?? ",",
    quote: env.CDR_QUOTE ?? '"',
    pollIntervalMs: numberFromEnv(env.CDR_POLL_INTERVAL_MS, 1000),
    stateFile: env.CDR_STATE_FILE ?? ".asterisk/cdr-cursor.json",
  };
}

export function readCdrConfig(env = process.env, options = {}) {
  return createCdrConfig(env, options.required === true);
}

export function readAsteriskConfig(env = process.env) {
  return {
    ami: readAmiConfig(env),
    cdr: createCdrConfig(env),
  };
}
