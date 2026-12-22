const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

const CONFIG_PATH = path.join(os.tmpdir(), "mastergo-reader-config.json");
const SPACE_NAME = "mastergo-reader";

const cfg = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));

async function getSpace() {
  const entry = (await listTaskSpaces()).find((s) => s.name === SPACE_NAME);
  if (!entry) return null;
  if (entry.ownership === "user") return await claimTaskSpace(SPACE_NAME);
  if (entry.ownership === "agentDelegatedToUser") return await takeOverTaskSpace(SPACE_NAME);
  return await useTaskSpace(SPACE_NAME);
}

if (cfg.close) {
  const existing = await getSpace();
  if (existing) {
    await existing.finish({ keep: [] });
    console.log(JSON.stringify({ closed: true, space: SPACE_NAME }));
  } else {
    console.log(JSON.stringify({ closed: false, reason: "not open" }));
  }
} else {
  const task = (await getSpace()) || (await createTaskSpace(SPACE_NAME));
  const page = task.page("p1");

  const currentUrl = await page.url().catch(() => "");
  const sameFile = currentUrl.includes(`/file/${cfg.fileId}`);

  if (!sameFile) {
    await page.goto(cfg.url);
    await page.waitForFunction(
      () =>
        Boolean(
          window.mg &&
            typeof window.mg.getNodeById === "function" &&
            window.mg.document &&
            Array.isArray(window.mg.document.children) &&
            window.mg.document.children.length > 0
        ) || /登录|立即登录/.test(document.body?.innerText?.slice(0, 800) || ""),
      undefined,
      { timeout: 30000 }
    );
  }

  const readiness = await page.evaluate(() => ({
    hasMg: Boolean(window.mg && typeof window.mg.getNodeById === "function"),
    title: document.title,
    url: location.href,
    needsLogin:
      !window.mg &&
      /登录|立即登录|扫码登录/.test(document.body?.innerText?.slice(0, 800) || ""),
  }));

  if (!readiness.hasMg) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          error: readiness.needsLogin
            ? "LOGIN_REQUIRED: Please sign in to MasterGo in ego lite and retry."
            : "MG_UNAVAILABLE: window.mg not found after waiting.",
          title: readiness.title,
          url: readiness.url,
        },
        null,
        2
      )
    );
    throw new Error("MasterGo editor not ready");
  }

  const outDir = cfg.outDir;
  const assetsDir = path.join(outDir, "assets");
  await fs.mkdir(assetsDir, { recursive: true });

  const sanitize = (str) =>
    String(str || "node")
      .replace(/[\\/:*?"<>|\r\n\t]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 40) || "node";

  const makeAssetName = (nodeId, name, ext) =>
    `${String(nodeId).replace(/[^a-zA-Z0-9_-]/g, "-")}_${sanitize(name)}.${ext}`;

  async function writeBase64(filePath, b64) {
    await fs.writeFile(filePath, Buffer.from(b64, "base64"));
  }

  // Direct single-node slice export mode
  if (cfg.exportId) {
    const exp = await page.evaluate(
      async ({ nodeId, format, scale }) => {
        const node = window.mg.getNodeById(nodeId);
        if (!node) return { ok: false, error: `Node not found: ${nodeId}` };
        const fmt = format.toUpperCase();
        const opts =
          fmt === "SVG" || fmt === "PDF"
            ? { format: fmt }
            : { format: fmt, constraint: { type: "SCALE", value: scale } };
        const raw = await node.exportAsync(opts);
        if (typeof raw === "string") {
          const enc = new TextEncoder().encode(raw);
          let bin = "";
          for (let i = 0; i < enc.length; i += 8192) {
            bin += String.fromCharCode(...enc.subarray(i, i + 8192));
          }
          return {
            ok: true,
            id: node.id,
            name: node.name,
            type: node.type,
            width: node.width,
            height: node.height,
            bytes: enc.length,
            b64: btoa(bin),
          };
        }
        let bin = "";
        const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        for (let i = 0; i < u8.length; i += 8192) {
          bin += String.fromCharCode(...u8.subarray(i, i + 8192));
        }
        return {
          ok: true,
          id: node.id,
          name: node.name,
          type: node.type,
          width: node.width,
          height: node.height,
          bytes: u8.length,
          b64: btoa(bin),
        };
      },
      { nodeId: cfg.exportId, format: cfg.exportFormat, scale: cfg.previewScale }
    );

    if (!exp.ok) {
      console.log(JSON.stringify(exp, null, 2));
      throw new Error(exp.error);
    }

    const fileName = makeAssetName(exp.id, exp.name, cfg.exportFormat);
    const outPath = path.join(assetsDir, fileName);
    await writeBase64(outPath, exp.b64);
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "export-slice",
          id: exp.id,
          name: exp.name,
          type: exp.type,
          size: `${Math.round(exp.width)}x${Math.round(exp.height)}`,
          format: cfg.exportFormat,
          scale: cfg.exportFormat === "svg" || cfg.exportFormat === "pdf" ? 1 : cfg.previewScale,
          bytes: exp.bytes,
          path: outPath,
        },
        null,
        2
      )
    );
  } else if (cfg.listFrames || (!cfg.layerId && !cfg.search)) {
    // List pages & top-level frames
    const listing = await page.evaluate(({ pageId }) => {
      const pages = window.mg.document.children.map((p) => ({
        id: p.id,
        name: p.name,
        childCount: Array.isArray(p.children) ? p.children.length : 0,
      }));
      const targetPage =
        (pageId && window.mg.document.children.find((p) => p.id === pageId)) ||
        window.mg.document.currentPage ||
        window.mg.document.children[0];
      const frames = (targetPage?.children || [])
        .filter((n) => n && n.isVisible !== false)
        .slice(0, 120)
        .map((n) => ({
          id: n.id,
          name: n.name,
          type: n.type,
          w: Math.round(n.width || 0),
          h: Math.round(n.height || 0),
        }));
      return {
        fileId: String(window.mg.documentId || ""),
        title: document.title,
        pageId: targetPage?.id,
        pageName: targetPage?.name,
        totalTopLevel: targetPage?.children?.length || 0,
        pages,
        frames,
      };
    }, { pageId: cfg.pageId });

    console.log(JSON.stringify({ ok: true, mode: "list-frames", ...listing }, null, 2));
  } else {
    // Resolve target node (by layerId or --search)
    const resolveInfo = await page.evaluate(
      ({ pageId, layerId, search }) => {
        if (layerId) {
          const n = window.mg.getNodeById(layerId);
          if (!n) return { ok: false, error: `Layer not found: ${layerId}` };
          return { ok: true, id: n.id, name: n.name, type: n.type };
        }
        const targetPage =
          (pageId && window.mg.document.children.find((p) => p.id === pageId)) ||
          window.mg.document.currentPage ||
          window.mg.document.children[0];
        const kw = String(search || "").toLowerCase();
        const matches = [];
        for (const n of targetPage?.children || []) {
          if (n && n.isVisible !== false && String(n.name || "").toLowerCase().includes(kw)) {
            matches.push({
              id: n.id,
              name: n.name,
              type: n.type,
              w: Math.round(n.width || 0),
              h: Math.round(n.height || 0),
            });
          }
        }
        if (matches.length === 1) {
          return { ok: true, id: matches[0].id, name: matches[0].name, type: matches[0].type };
        }
        const exact = matches.filter((m) => m.name === search);
        if (exact.length === 1) {
          return { ok: true, id: exact[0].id, name: exact[0].name, type: exact[0].type };
        }
        return {
          ok: false,
          ambiguous: true,
          matches: matches.slice(0, 30),
          totalMatches: matches.length,
        };
      },
      { pageId: cfg.pageId, layerId: cfg.layerId, search: cfg.search }
    );

    if (!resolveInfo.ok) {
      console.log(JSON.stringify(resolveInfo, null, 2));
      if (!resolveInfo.ambiguous) throw new Error(resolveInfo.error);
    } else {
      const targetId = resolveInfo.id;

      // Full compact extraction inside the MasterGo page (single evaluate round!)
      const extracted = await page.evaluate(
        async ({ targetId, designScale, maxDepth, exportIcons, exportPreview, previewScale, assetScale }) => {
          const ds = designScale || 1;
          const fmtNum = (v) => {
            if (typeof v !== "number" || !Number.isFinite(v)) return null;
            const n = Math.round((v / ds) * 100) / 100;
            return n === 0 ? 0 : n;
          };
          const fmtPx = (v) => {
            const n = fmtNum(v);
            return n === null ? null : `${n}px`;
          };
          const toColor = (c, alphaMul = 1) => {
            if (!c) return null;
            const r = Math.round((c.r ?? 0) * 255);
            const g = Math.round((c.g ?? 0) * 255);
            const b = Math.round((c.b ?? 0) * 255);
            const a = Math.round(((c.a ?? 1) * (alphaMul ?? 1)) * 1000) / 1000;
            if (a >= 0.999) {
              return (
                "#" +
                [r, g, b].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, "0")).join("")
              );
            }
            return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
          };
          const safeVal = (v) => {
            if (typeof v === "symbol" || v === undefined) return null;
            return v;
          };
          const toB64 = (raw) => {
            const u8 =
              typeof raw === "string"
                ? new TextEncoder().encode(raw)
                : raw instanceof Uint8Array
                  ? raw
                  : new Uint8Array(raw);
            let bin = "";
            for (let i = 0; i < u8.length; i += 8192) {
              bin += String.fromCharCode(...u8.subarray(i, i + 8192));
            }
            return { b64: btoa(bin), len: u8.length };
          };
          const sanitizeLocal = (str) =>
            String(str || "node")
              .replace(/[\\/:*?"<>|\r\n\t]+/g, "_")
              .replace(/\s+/g, "_")
              .slice(0, 40) || "node";
          const assetKey = (id, name, ext) =>
            `${String(id).replace(/[^a-zA-Z0-9_-]/g, "-")}_${sanitizeLocal(name)}.${ext}`;

          const formatFillCss = (f) => {
            if (!f || f.isVisible === false) return null;
            const op = typeof f.alpha === "number" ? f.alpha : 1;
            if (f.type === "SOLID") return toColor(f.color, op);
            if (f.type === "GRADIENT_LINEAR" && Array.isArray(f.gradientStops)) {
              let deg = 180;
              if (Array.isArray(f.gradientHandlePositions) && f.gradientHandlePositions.length >= 2) {
                const [p0, p1] = f.gradientHandlePositions;
                deg = Math.round(((Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI + 90) * 10) / 10;
              }
              const stops = f.gradientStops
                .map((s) => `${toColor(s.color, op)} ${Math.round((s.position ?? 0) * 1000) / 10}%`)
                .join(", ");
              return `linear-gradient(${deg}deg, ${stops})`;
            }
            if (f.type === "GRADIENT_RADIAL" && Array.isArray(f.gradientStops)) {
              const stops = f.gradientStops
                .map((s) => `${toColor(s.color, op)} ${Math.round((s.position ?? 0) * 1000) / 10}%`)
                .join(", ");
              return `radial-gradient(${stops})`;
            }
            return null;
          };

          const buildRadiusCss = (node) => {
            const cr = safeVal(node.cornerRadius);
            if (typeof cr === "number" && cr > 0) return fmtPx(cr);
            const tl = safeVal(node.topLeftRadius) || 0;
            const tr = safeVal(node.topRightRadius) || 0;
            const br = safeVal(node.bottomRightRadius) || 0;
            const bl = safeVal(node.bottomLeftRadius) || 0;
            if (tl || tr || br || bl) {
              return `${fmtPx(tl)} ${fmtPx(tr)} ${fmtPx(br)} ${fmtPx(bl)}`;
            }
            return null;
          };

          const buildShadowCss = (node) => {
            if (!Array.isArray(node.effects)) return null;
            const parts = [];
            for (const e of node.effects) {
              if (!e || e.isVisible === false || e.isEffectShow === false) continue;
              if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
                const inset = e.type === "INNER_SHADOW" ? "inset " : "";
                const ox = fmtPx(e.offset?.x || 0);
                const oy = fmtPx(e.offset?.y || 0);
                const r = fmtPx(e.radius || 0);
                const sp = e.spread ? ` ${fmtPx(e.spread)}` : "";
                parts.push(`${inset}${ox} ${oy} ${r}${sp} ${toColor(e.color, 1)}`);
              }
            }
            return parts.length ? parts.join(", ") : null;
          };

          const buildAutoLayoutCss = (node) => {
            if (node.flexMode !== "HORIZONTAL" && node.flexMode !== "VERTICAL") return null;
            const mapAlign = {
              FLEX_START: "flex-start",
              FLEX_END: "flex-end",
              CENTER: "center",
              SPACING_BETWEEN: "space-between",
              SPACE_BETWEEN: "space-between",
            };
            const css = {
              display: "flex",
              "flex-direction": node.flexMode === "HORIZONTAL" ? "row" : "column",
            };
            if (node.itemSpacing) css.gap = fmtPx(node.itemSpacing);
            const pt = node.paddingTop || 0;
            const pr = node.paddingRight || 0;
            const pb = node.paddingBottom || 0;
            const pl = node.paddingLeft || 0;
            if (pt || pr || pb || pl) {
              css.padding =
                pt === pr && pr === pb && pb === pl
                  ? fmtPx(pt)
                  : `${fmtPx(pt)} ${fmtPx(pr)} ${fmtPx(pb)} ${fmtPx(pl)}`;
            }
            if (node.mainAxisAlignItems && mapAlign[node.mainAxisAlignItems]) {
              css["justify-content"] = mapAlign[node.mainAxisAlignItems];
            }
            if (node.crossAxisAlignItems && mapAlign[node.crossAxisAlignItems]) {
              css["align-items"] = mapAlign[node.crossAxisAlignItems];
            }
            return css;
          };

          const isMaskFrame = (node) => {
            if (!node || !Array.isArray(node.children)) return false;
            return node.children.some((c) => c && (c.isMask || /蒙版|mask/i.test(c.name || "")));
          };

          const hasImageDeep = (node) => {
            if (!node || node.isVisible === false) return false;
            if (Array.isArray(node.fills) && node.fills.some((f) => f && f.isVisible !== false && f.type === "IMAGE")) {
              return true;
            }
            if (Array.isArray(node.children)) return node.children.some((c) => hasImageDeep(c));
            return false;
          };

          const hasTextDeep = (node) => {
            if (!node || node.isVisible === false) return false;
            if (node.type === "TEXT") return true;
            if (Array.isArray(node.children)) return node.children.some((c) => hasTextDeep(c));
            return false;
          };

          const countDescendants = (node) => {
            if (!node || !Array.isArray(node.children)) return 0;
            let count = 0;
            for (const c of node.children) {
              if (!c || c.isVisible === false) continue;
              count += 1 + countDescendants(c);
            }
            return count;
          };

          const isPureVectorGroup = (node) => {
            if (!node || node.isVisible === false) return false;
            if (node.type === "TEXT" || node.type === "IMAGE") return false;
            if (hasTextDeep(node) || hasImageDeep(node)) return false;
            const w = node.width || 0;
            const h = node.height || 0;
            if (w === 0 || h === 0 || w > 120 || h > 120) return false;
            const hasChildren = Array.isArray(node.children) && node.children.length > 0;
            if (!hasChildren) return false;
            const stack = [node];
            let vectorLeafCount = 0;
            while (stack.length) {
              const cur = stack.pop();
              if (!cur || cur.isVisible === false) continue;
              if (["PEN", "BOOLEAN_OPERATION", "LINE", "ELLIPSE", "POLYGON", "STAR", "RECTANGLE"].includes(cur.type)) {
                vectorLeafCount++;
              }
              if (Array.isArray(cur.children)) stack.push(...cur.children);
            }
            return vectorLeafCount >= 2;
          };

          const exports = [];
          const exportedIds = new Set();

          async function tryExport(node, ext, scale) {
            if (!node || typeof node.exportAsync !== "function" || exportedIds.has(node.id)) return null;
            try {
              const fmt = ext.toUpperCase();
              const opts =
                fmt === "SVG"
                  ? { format: "SVG" }
                  : { format: "PNG", constraint: { type: "SCALE", value: scale } };
              const bytes = await node.exportAsync(opts);
              if (!bytes || (typeof bytes === "string" ? bytes.length === 0 : !bytes.byteLength && !bytes.length)) return null;
              const { b64, len } = toB64(bytes);
              if (!len) return null;
              const fileName = assetKey(node.id, node.name, ext);
              exportedIds.add(node.id);
              exports.push({ id: node.id, name: node.name, fileName, ext, bytes: len, b64 });
              return `./assets/${fileName}`;
            } catch {
              return null;
            }
          }

          async function collectNode(node, depth, isRoot) {
            if (!node || node.isVisible === false || depth > maxDepth) return null;
            const w = fmtPx(node.width);
            const h = fmtPx(node.height);
            const css = {};
            if (w) css.width = w;
            if (h) css.height = h;
            if (!isRoot) {
              const x = fmtPx(node.x);
              const y = fmtPx(node.y);
              if (x !== null) css.left = x;
              if (y !== null) css.top = y;
            }
            if (typeof node.opacity === "number" && node.opacity < 0.999) {
              css.opacity = Math.round(node.opacity * 1000) / 1000;
            }
            if (typeof node.rotation === "number" && Math.abs(node.rotation) > 0.01) {
              css.transform = `rotate(${Math.round(node.rotation * 100) / 100}deg)`;
            }
            if (node.clipsContent) css.overflow = "hidden";

            const radius = buildRadiusCss(node);
            if (radius) css["border-radius"] = radius;

            const al = buildAutoLayoutCss(node);
            if (al) Object.assign(css, al);

            // Visible fills
            const imageRefs = [];
            if (Array.isArray(node.fills)) {
              const visFills = node.fills.filter((f) => f && f.isVisible !== false);
              const bgLayers = [];
              for (const f of visFills) {
                if (f.type === "IMAGE" && f.imageRef) {
                  imageRefs.push({
                    imageRef: f.imageRef,
                    cdnUrl: `https://image-resource.mastergo.com/${f.imageRef}`,
                  });
                } else {
                  const s = formatFillCss(f);
                  if (s && node.type !== "TEXT") bgLayers.push(s);
                }
              }
              if (bgLayers.length === 1) {
                css.background = bgLayers[0];
              } else if (bgLayers.length > 1) {
                css.background = bgLayers.reverse().join(", ");
              }
            }

            // Visible strokes
            if (Array.isArray(node.strokes)) {
              const visStrokes = node.strokes.filter((s) => s && s.isVisible !== false);
              if (visStrokes.length && node.strokeWeight) {
                const sc = formatFillCss(visStrokes[0]);
                if (sc) {
                  css.border = `${fmtPx(node.strokeWeight)} solid ${sc}`;
                }
              }
            }

            const shadow = buildShadowCss(node);
            if (shadow) css["box-shadow"] = shadow;

            // Blur effects
            if (Array.isArray(node.effects)) {
              for (const e of node.effects) {
                if (!e || e.isVisible === false || e.isEffectShow === false) continue;
                if (e.type === "LAYER_BLUR" && e.radius) css.filter = `blur(${fmtPx(e.radius)})`;
                if (e.type === "BACKGROUND_BLUR" && e.radius) {
                  css["backdrop-filter"] = `blur(${fmtPx(e.radius)})`;
                }
              }
            }

            const out = {
              id: node.id,
              name: node.name,
              type: node.type,
              css,
            };

            // Typography for TEXT nodes (real characters!)
            if (node.type === "TEXT") {
              out.text = node.characters ?? node.name;
              const ts = Array.isArray(node.textStyles) ? node.textStyles : [];
              if (ts.length > 0 && ts[0].textStyle) {
                const st = ts[0].textStyle;
                if (st.fontName?.family) {
                  const loc = st.localizedFontName?.family;
                  const fam = st.fontName.family;
                  css["font-family"] =
                    loc && loc !== fam
                      ? `"${loc}", "${fam}", sans-serif`
                      : `"${fam}", sans-serif`;
                }
                if (typeof st.fontSize === "number") css["font-size"] = fmtPx(st.fontSize);
                if (typeof st.fontWeight === "number") css["font-weight"] = st.fontWeight;
                if (typeof st.lineHeightByPx === "number") {
                  css["line-height"] = fmtPx(st.lineHeightByPx);
                } else if (st.lineHeight?.unit === "PIXELS" && typeof st.lineHeight.value === "number") {
                  css["line-height"] = fmtPx(st.lineHeight.value);
                } else if (st.lineHeight?.unit === "PERCENT" && typeof st.lineHeight.value === "number") {
                  css["line-height"] = `${Math.round(st.lineHeight.value)}%`;
                }
                if (st.letterSpacing?.value) {
                  css["letter-spacing"] =
                    st.letterSpacing.unit === "PERCENT"
                      ? `${st.letterSpacing.value / 100}em`
                      : fmtPx(st.letterSpacing.value);
                }
                if (st.textDecoration === "UNDERLINE") css["text-decoration"] = "underline";
                if (st.textDecoration === "STRIKETHROUGH") css["text-decoration"] = "line-through";
                const textFill = (ts[0].fills || node.fills || []).find((f) => f && f.isVisible !== false && f.type === "SOLID");
                if (textFill) css.color = toColor(textFill.color, textFill.alpha ?? 1);
              }
              if (node.textAlignHorizontal && node.textAlignHorizontal !== "LEFT") {
                css["text-align"] = node.textAlignHorizontal.toLowerCase();
              }
              if (ts.length > 1) {
                out.mixedTextRuns = ts.map((r) => ({
                  text: (node.characters || "").slice(r.start, r.end),
                  fontSize: fmtPx(r.textStyle?.fontSize),
                  fontWeight: r.textStyle?.fontWeight,
                  color: r.fills?.[0]?.type === "SOLID" ? toColor(r.fills[0].color, r.fills[0].alpha ?? 1) : null,
                }));
              }
              // Attach official MasterGo CSS snippet if available for quick cross-check
              if (typeof window.mg.getWebStyleCodeById === "function") {
                try {
                  const sc = await window.mg.getWebStyleCodeById(node.id);
                  if (sc?.data?.typography) out.mgCss = sc.data.typography.replace(/\n/g, " ");
                } catch {}
              }
              return out;
            }

            if (imageRefs.length) {
              out.images = imageRefs;
              out.asset = await tryExport(node, "png", assetScale);
              return out;
            }

            // Masked image container (export whole masked container cleanly & skip raw mask children)
            if (!isRoot && isMaskFrame(node) && hasImageDeep(node)) {
              out.maskedAsset = true;
              out.asset = await tryExport(node, "png", assetScale);
              // Collect CDN imageRefs for reference without dumping mask internals
              const refs = [];
              const stack = [node];
              while (stack.length) {
                const cur = stack.pop();
                if (!cur || cur.isVisible === false) continue;
                if (Array.isArray(cur.fills)) {
                  for (const f of cur.fills) {
                    if (f?.isVisible !== false && f.type === "IMAGE" && f.imageRef) {
                      refs.push(`https://image-resource.mastergo.com/${f.imageRef}`);
                    }
                  }
                }
                if (Array.isArray(cur.children)) stack.push(...cur.children);
              }
              if (refs.length) out.sourceImageUrls = [...new Set(refs)];
              return out;
            }

            // Collapse pure vector icon groups (saves massive token count!)
            if (!isRoot && isPureVectorGroup(node) && countDescendants(node) >= 2) {
              out.collapsed = "vector-icon";
              if (exportIcons) {
                out.asset = (await tryExport(node, "svg", 1)) || (await tryExport(node, "png", assetScale));
              }
              return out;
            }

            if (Array.isArray(node.children) && node.children.length > 0) {
              const kids = [];
              for (const c of node.children) {
                const child = await collectNode(c, depth + 1, false);
                if (child) kids.push(child);
              }
              if (kids.length) out.children = kids;
            }
            return out;
          }

          const root = window.mg.getNodeById(targetId);
          if (!root) return { ok: false, error: `Node disappeared: ${targetId}` };

          const tree = await collectNode(root, 0, true);

          let preview = null;
          if (exportPreview && typeof root.exportAsync === "function") {
            try {
              const bytes = await root.exportAsync({
                format: "PNG",
                constraint: { type: "SCALE", value: previewScale },
              });
              preview = toB64(bytes);
            } catch (e) {
              preview = { error: String(e) };
            }
          }

          return {
            ok: true,
            meta: {
              fileId: String(window.mg.documentId || ""),
              title: document.title,
              nodeId: root.id,
              nodeName: root.name,
              rawSize: `${Math.round(root.width || 0)}x${Math.round(root.height || 0)}`,
              designScale: ds,
              hint:
                ds === 1 && Math.round(root.width || 0) === 750
                  ? "750px 2x mobile draft — rerun with --design-scale 2 for 375px CSS px"
                  : undefined,
            },
            tree,
            exports,
            preview,
          };
        },
        {
          targetId,
          designScale: cfg.designScale,
          maxDepth: cfg.maxDepth,
          exportIcons: cfg.exportIcons,
          exportPreview: cfg.exportPreview,
          previewScale: cfg.previewScale,
          assetScale: cfg.assetScale,
        }
      );

      if (!extracted.ok) {
        console.log(JSON.stringify(extracted, null, 2));
        throw new Error(extracted.error);
      }

      // Write preview.png
      let previewPath = null;
      if (extracted.preview?.b64) {
        previewPath = path.join(outDir, "preview.png");
        await writeBase64(previewPath, extracted.preview.b64);
      }

      // Write all assets
      const savedAssets = [];
      for (const a of extracted.exports || []) {
        const p = path.join(assetsDir, a.fileName);
        await writeBase64(p, a.b64);
        savedAssets.push({
          id: a.id,
          name: a.name,
          file: `./assets/${a.fileName}`,
          ext: a.ext,
          bytes: a.bytes,
        });
      }

      // Generate ready-to-use styles.css
      const cssBlocks = [];
      const walkCss = (node, prefix = "") => {
        if (!node) return;
        const cls = `mg-${String(node.id).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        const lines = Object.entries(node.css || {}).map(([k, v]) => `  ${k}: ${v};`);
        const label = node.name ? ` /* ${node.type}: ${String(node.name).replace(/\*\//g, "")} */` : "";
        if (lines.length) {
          cssBlocks.push(`.${cls} {${label}\n${lines.join("\n")}\n}`);
        }
        if (Array.isArray(node.children)) {
          for (const c of node.children) walkCss(c, prefix);
        }
      };
      walkCss(extracted.tree);
      const cssPath = path.join(outDir, "styles.css");
      await fs.writeFile(cssPath, cssBlocks.join("\n\n") + "\n", "utf8");

      // Write compact summary.json
      const summary = {
        meta: extracted.meta,
        preview: previewPath ? "./preview.png" : null,
        assets: savedAssets,
        tree: extracted.tree,
      };
      const summaryPath = path.join(outDir, "summary.json");
      const summaryText = JSON.stringify(summary, null, 2);
      await fs.writeFile(summaryPath, summaryText, "utf8");

      console.log(
        JSON.stringify(
          {
            ok: true,
            outDir,
            summaryPath,
            summaryLines: summaryText.split("\n").length,
            summaryBytes: Buffer.byteLength(summaryText, "utf8"),
            cssPath,
            previewPath,
            exportedAssetCount: savedAssets.length,
            assets: savedAssets,
            hint: extracted.meta.hint,
          },
          null,
          2
        )
      );
    }
  }
}
