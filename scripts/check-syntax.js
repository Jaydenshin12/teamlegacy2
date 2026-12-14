#!/usr/bin/env node
/*
 * Fails (exit code 1) if any of the site's JavaScript has a syntax error.
 * Vercel runs this as the build step, so a broken push is rejected and the
 * last working deploy stays live instead of the site silently falling back
 * to the demo login. Uses only Node built-ins; nothing to install.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const jsFiles = ["supabase-config.js", "supabase-backend.js", "tutorial.js"];
let failures = 0;

function check(label, code) {
  try {
    new vm.Script(code, { filename: label }); // compiles only, never runs
    console.log("ok   " + label);
  } catch (error) {
    failures++;
    console.error("FAIL " + label + "\n" + (error.stack || error.message));
  }
}

for (const file of jsFiles) check(file, fs.readFileSync(path.join(root, file), "utf8"));

// Inline <script> blocks in index.html (external ones are skipped).
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
// JSON blocks (type="application/ld+json", for search engines) are parsed as JSON.
const inline = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi;
let match, count = 0;
while ((match = inline.exec(html))) {
  count++;
  const line = html.slice(0, match.index).split("\n").length;
  const label = "index.html inline script #" + count + " (line " + line + ")";
  if (/\btype\s*=\s*["']?application\/(ld\+)?json/i.test(match[1])) {
    try { JSON.parse(match[2]); console.log("ok   " + label + " (JSON)"); }
    catch (error) { failures++; console.error("FAIL " + label + " (JSON)\n" + error.message); }
  } else {
    check(label, match[2]);
  }
}

// The backend must still announce that it finished loading; the page relies on it.
if (!/window\.thankyounextBackendReady\s*=\s*true/.test(fs.readFileSync(path.join(root, "supabase-backend.js"), "utf8"))) {
  failures++;
  console.error("FAIL supabase-backend.js no longer sets window.thankyounextBackendReady = true");
}

if (failures) {
  console.error("\n" + failures + " problem(s) found. Fix them before deploying.");
  process.exit(1);
}
console.log("\nAll scripts parse.");
