import { AmiClient } from "./ami-client.mjs";
import { readAsteriskConfig } from "./config.mjs";
import { CdrCsvReader } from "./cdr-csv-reader.mjs";

let ami;
let cdr;

try {
  const config = readAsteriskConfig();
  ami = new AmiClient(config.ami);
  cdr = config.cdr.enabled ? new CdrCsvReader(config.cdr) : undefined;

  if (!cdr) console.log("CDR deshabilitado: falta CDR_CSV_PATH.");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function stop() {
  ami.stop();
  cdr?.stop();
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

await Promise.all([ami.start(), cdr?.start()]);
