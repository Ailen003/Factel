import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  CdrCsvReader,
  parseCsvRow,
  selectLatestMatchingFile,
  takeCompleteCsvRecords,
} from "./cdr-csv-reader.mjs";

test("parses quoted CSV fields and escaped quotes", () => {
  assert.deepEqual(parseCsvRow('"Alice, Inc.","He said ""hola""",ANSWERED'), [
    "Alice, Inc.",
    'He said "hola"',
    "ANSWERED",
  ]);
});

test("keeps a partial record until Asterisk writes its line ending", () => {
  const result = takeCompleteCsvRecords('"1000",2000\n"1001",');

  assert.deepEqual(result.records, ['"1000",2000\n']);
  assert.equal(result.remaining, '"1001",');
});

test("does not split a quoted field containing a newline", () => {
  const result = takeCompleteCsvRecords('"1000","linea\ncontinua"\n');

  assert.deepEqual(result.records, ['"1000","linea\ncontinua"\n']);
  assert.equal(result.remaining, "");
});

test("selects the most recent monthly Master.csv file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factel-cdr-months-"));

  try {
    await writeFile(join(directory, "Master.csv-202605"), "", "utf8");
    await writeFile(join(directory, "Master.csv-202607"), "", "utf8");

    assert.equal(
      await selectLatestMatchingFile(join(directory, "Master.csv-*")),
      join(directory, "Master.csv-202607"),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("reads a record once when Asterisk finishes a previously partial line", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factel-cdr-"));
  const csvPath = join(directory, "Master.csv");
  const statePath = join(directory, "cursor.json");
  const records = [];

  try {
    await writeFile(csvPath, "1000,2000,AN", "utf8");
    const reader = new CdrCsvReader(
      {
        path: csvPath,
        columns: ["src", "dst", "disposition"],
        hasHeader: false,
        separator: ",",
        quote: '"',
        pollIntervalMs: 1,
        stateFile: statePath,
      },
      () => {},
      (record) => records.push(record.fields),
    );

    await reader.poll();
    assert.deepEqual(records, []);

    await appendFile(csvPath, "SWERED\n");
    await reader.poll();
    await reader.poll();

    assert.deepEqual(records, [
      { src: "1000", dst: "2000", disposition: "ANSWERED" },
    ]);
    assert.match(await readFile(statePath, "utf8"), /"offset":/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
