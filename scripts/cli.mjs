#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EGO_SCRIPT = path.join(__dirname, "extract.ego.js");
const CONFIG_PATH = path.join(os.tmpdir(), "mastergo-reader-config.json");

function printHelp() {
  console.log(`Usage: cli.mjs [options]

Options:
  --url <url>             MasterGo file URL (supports ?page_id= and ?layer_id=)
  --file <id>             MasterGo file ID (alternative to --url)
  --page <id>             Page ID override (e.g. 0:2)
  --layer <id>            Target layer/frame ID (e.g. 40:23406)
  --search <keyword>      Find frame/node by name substring on target page
  --out <dir>             Output directory (default: /tmp/mastergo-reader-out/<id>)
  --scale <num>           Preview PNG export scale (default: 1)
  --asset-scale <num>     Raster image slice export scale (default: 2)
  --design-scale <num>    Divide CSS px values by this factor (default: 1; use 2 for 750->375)
  --max-depth <num>       Max tree depth (default: 12)
  --no-icons              Do not auto-export small vector icon groups as SVG/PNG
  --no-preview            Skip exporting full-frame preview.png
  --list-frames           List pages and top-level frames, then exit
  --export-id <id>        Export a single node slice and exit
  --format <fmt>          Slice format: png | svg | jpg | pdf (default: png)
  --close                 Finish and close the ego-browser task space
  -h, --help              Show this help
`);
}

function parseArgs(argv) {
  const cfg = {
    url: null,
    fileId: null,
    pageId: null,
    layerId: null,
    search: null,
    outDir: null,
    previewScale: 1,
    assetScale: 2,
    designScale: 1,
    maxDepth: 12,
    exportIcons: true,
    exportPreview: true,
    listFrames: false,
    exportId: null,
    exportFormat: "png",
    close: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (arg === "--url") cfg.url = next();
    else if (arg === "--file") cfg.fileId = next();
    else if (arg === "--page") cfg.pageId = next();
    else if (arg === "--layer") cfg.layerId = next();
    else if (arg === "--search") cfg.search = next();
    else if (arg === "--out") cfg.outDir = path.resolve(next());
    else if (arg === "--scale") cfg.previewScale = Number(next());
    else if (arg === "--asset-scale") cfg.assetScale = Number(next());
    else if (arg === "--design-scale") cfg.designScale = Number(next());
    else if (arg === "--max-depth") cfg.maxDepth = Number(next());
    else if (arg === "--no-icons") cfg.exportIcons = false;
    else if (arg === "--no-preview") cfg.exportPreview = false;
    else if (arg === "--list-frames") cfg.listFrames = true;
    else if (arg === "--export-id") cfg.exportId = next();
    else if (arg === "--format") cfg.exportFormat = next().toLowerCase();
    else if (arg === "--close") cfg.close = true;
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (cfg.url) {
    // Allow pasting full MasterGo share text containing a URL
    const urlMatch = cfg.url.match(/https?:\/\/[^\s]+/);
    if (urlMatch) cfg.url = urlMatch[0];
    const u = new URL(cfg.url);
    const m = u.pathname.match(/\/file\/(\d+)/);
    if (m && !cfg.fileId) cfg.fileId = m[1];
    if (!cfg.fileId && u.searchParams.get("file")) {
      cfg.fileId = u.searchParams.get("file");
    }
    if (!cfg.pageId && u.searchParams.get("page_id")) {
      cfg.pageId = u.searchParams.get("page_id");
    }
    if (!cfg.layerId && u.searchParams.get("layer_id")) {
      cfg.layerId = u.searchParams.get("layer_id");
    }
    // Normalize /goto/... share links to direct /file/<id> URLs when fileId is present
    if (u.pathname.startsWith("/goto/") && cfg.fileId) {
      const params = new URLSearchParams({ fileOpenFrom: "project" });
      if (cfg.pageId) params.set("page_id", cfg.pageId);
      if (cfg.layerId) params.set("layer_id", cfg.layerId);
      cfg.url = `https://mastergo.com/file/${cfg.fileId}?${params.toString()}`;
    }
  } else if (cfg.fileId) {
    const params = new URLSearchParams({ fileOpenFrom: "project" });
    if (cfg.pageId) params.set("page_id", cfg.pageId);
    if (cfg.layerId) params.set("layer_id", cfg.layerId);
    cfg.url = `https://mastergo.com/file/${cfg.fileId}?${params.toString()}`;
  }

  if (!cfg.close && !cfg.fileId) {
    throw new Error("Provide --url <mastergo-url> or --file <fileId> (or --close)");
  }

  const validFormats = new Set(["png", "svg", "jpg", "jpeg", "pdf"]);
  if (!validFormats.has(cfg.exportFormat)) {
    throw new Error(`Invalid --format: ${cfg.exportFormat}`);
  }
  if (cfg.exportFormat === "jpeg") cfg.exportFormat = "jpg";

  if (!cfg.outDir && !cfg.close) {
    const slug = (cfg.exportId || cfg.layerId || cfg.fileId || "export").replace(/[^a-zA-Z0-9_-]/g, "-");
    cfg.outDir = path.join(os.tmpdir(), "mastergo-reader-out", slug);
  }

  if (!Number.isFinite(cfg.previewScale) || cfg.previewScale <= 0) {
    throw new Error(`Invalid --scale: ${cfg.previewScale}`);
  }
  if (!Number.isFinite(cfg.assetScale) || cfg.assetScale <= 0) {
    throw new Error(`Invalid --asset-scale: ${cfg.assetScale}`);
  }
  if (!Number.isFinite(cfg.designScale) || cfg.designScale <= 0) {
    throw new Error(`Invalid --design-scale: ${cfg.designScale}`);
  }

  return cfg;
}

try {
  const cfg = parseArgs(process.argv.slice(2));
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8");

  const egoCode = fs.readFileSync(EGO_SCRIPT, "utf8");
  const res = spawnSync("ego-browser", ["nodejs"], {
    input: egoCode,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.error) throw res.error;
  process.exit(res.status ?? 0);
} catch (err) {
  console.error(`[mastergo-reader] Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
