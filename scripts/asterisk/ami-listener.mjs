import { AmiClient } from "./ami-client.mjs";
import { readAmiConfig } from "./config.mjs";

let client;

try {
  client = new AmiClient(readAmiConfig());
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function stop() {
  client.stop();
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

await client.start();
