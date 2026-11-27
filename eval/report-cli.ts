import { parseArgs } from "node:util";
import { gitSha } from "./common";
import { writeReport } from "./report";

const { values } = parseArgs({ options: { sha: { type: "string" } } });
writeReport(values.sha ?? gitSha());
