// The retained Node suite discovers *.node-test.mjs. Build once for the dist assertions.
import { execFile } from "node:child_process";
import { before } from "node:test";
import { promisify } from "node:util";
import "./in-process-assembly.test.mjs";
import "./in-process-entry.test.mjs";
import "./in-process-restoration.test.mjs";

before(() =>
  promisify(execFile)(process.execPath, ["build.mjs"], {
    cwd: new URL("../", import.meta.url),
  }),
);
