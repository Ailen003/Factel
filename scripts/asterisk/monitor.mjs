import { AmiClient } from "./ami-client.mjs";
import { readAsteriskConfig } from "./config.mjs";
import { CdrCsvReader } from "./cdr-csv-reader.mjs";
import { createLiveCallHandler, RedisJsonCache } from "./live-call-cache.mjs";

let ami;
let liveCdr;
let monthlyCdr;
let liveCache;

try {
  const config = readAsteriskConfig();
  liveCache = new RedisJsonCache();
  ami = new AmiClient(config.ami, console.log, createLiveCallHandler(liveCache));

  const activePath = config.cdr.path ?? config.cdr.pattern?.replace(/-\*$/, "") ?? undefined;
  const archivePath = config.cdr.pattern
    ? config.cdr.pattern.replace("*", `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, "0")}`)
    : undefined;

  if (activePath) {
    liveCdr = new CdrCsvReader({
      ...config.cdr,
      path: activePath,
      pattern: undefined,
      stateFile: `${config.cdr.stateFile}.active`,
    });
  }
  if (archivePath) {
    monthlyCdr = new CdrCsvReader({
      ...config.cdr,
      path: archivePath,
      pattern: undefined,
      stateFile: `${config.cdr.stateFile}.monthly`,
    });
  }

  if (!liveCdr && !monthlyCdr) console.log("CDR deshabilitado: falta CDR_CSV_PATH o CDR_CSV_PATTERN.");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function stop() {
  ami.stop();
  liveCdr?.stop();
  monthlyCdr?.stop();
  liveCache?.close();
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

await Promise.all([ami.start(), liveCdr?.start(), monthlyCdr?.start()]);
