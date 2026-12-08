import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const manifestPath = resolve(rootDir, "dist/manifest.json");

if (!existsSync(manifestPath)) {
  console.error("ERROR: dist/manifest.json not found. Run npm run build first.");
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
const errors = [];

if (manifest.manifest_version !== 3) errors.push("manifest_version must be 3");
if (!manifest.name || !manifest.version) errors.push("name and version are required");
if (!manifest.background?.service_worker) errors.push("background.service_worker required");
if (!manifest.side_panel?.default_path) errors.push("side_panel.default_path required");

// Security check: no <all_urls> or *://*/*
const hosts = manifest.host_permissions || [];
for (const h of hosts) {
  if (h === "<all_urls>" || h === "*://*/*" || h === "https://*/*" || h === "http://*/*") {
    errors.push(`Overly broad host_permission detected: ${h}`);
  }
}

// Verify referenced files exist in dist
const filesToCheck = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  ...(manifest.content_scripts?.flatMap((c) => c.js || []) || []),
  ...Object.values(manifest.icons || {}),
];

for (const rel of filesToCheck) {
  if (rel && !existsSync(resolve(rootDir, "dist", rel))) {
    errors.push(`Referenced asset missing in dist/: ${rel}`);
  }
}

if (errors.length > 0) {
  console.error("Manifest validation FAILED:");
  for (const e of errors) console.error(" -", e);
  process.exit(1);
}

console.log("Manifest validation PASSED:", manifest.name, manifest.version);
