import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .filter(source => source.trim().length > 0);

if (scripts.length === 0) {
  throw new Error("No inline JavaScript found in index.html");
}

scripts.forEach((source, index) => {
  new vm.Script(source, { filename: "index.html:inline-script-" + (index + 1) });
});

console.log("Validated " + scripts.length + " inline JavaScript blocks in index.html");
