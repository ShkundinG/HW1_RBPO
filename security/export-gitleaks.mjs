import { readFileSync, writeFileSync } from "node:fs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  throw new Error("Usage: node security/export-gitleaks.mjs input.json output.json");
}

const report = JSON.parse(readFileSync(input, "utf8"));
// Store only the locations needed for triage. Never export Match or Secret.
const findings = report.map(({ RuleID, File, StartLine, EndLine, Commit }) => ({
  RuleID,
  File,
  StartLine,
  EndLine,
  Commit
}));
writeFileSync(output, `${JSON.stringify(findings, null, 2)}\n`);
