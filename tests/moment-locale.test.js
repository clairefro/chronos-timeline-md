const assert = require("node:assert/strict");
const test = require("node:test");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// vis-timeline sets moment's global language to the browser's language when it
// loads. moment is shared with the app, so loading Chronos must leave the
// app's moment language as it was. Each case runs in a fresh Node process so the
// library loads from scratch.
const root = path.resolve(__dirname, "..");
const esmEntry = pathToFileURL(path.join(root, "dist/index.js")).href;

for (const [name, load] of [
  ["CommonJS", `require(${JSON.stringify(root)});`],
  ["ESM", `await import(${JSON.stringify(esmEntry)});`],
]) {
  test(`${name} build keeps the app's moment language`, () => {
    const script = `(async () => {
      Object.defineProperty(globalThis, "navigator", {
        value: { languages: ["de-DE", "de"] },
        configurable: true,
      });
      const moment = require("moment");
      moment.locale("en");
      ${load}
      console.log(moment.locale());
    })();`;
    const output = execFileSync(process.execPath, ["-e", script], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(output.trim(), "en");
  });
}
