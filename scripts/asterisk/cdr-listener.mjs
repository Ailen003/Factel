import { CdrCsvReader } from "./cdr-csv-reader.mjs";
import { readCdrConfig } from "./config.mjs";

let reader;

try {
  reader = new CdrCsvReader(readCdrConfig(process.env, { required: true }));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function stop() {
  reader.stop();
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

await reader.start();
