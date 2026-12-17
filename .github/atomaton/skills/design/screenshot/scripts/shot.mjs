// Render an HTML file to a PNG at a fixed size using playwright-core and a
// system Chrome. Usage:
//   bun run scripts/shot.mjs <input.html> <output.png> [--width N] [--height N]
//                          [--full-page] [--wait-ms N]
// If playwright-core or Chrome is missing, the doctor message below says
// what to install. Package and browser lookup is shared with the
// explainer-video skill's deps.mjs, which searches the work tree's
// node_modules and the machinery's install root, and tries the Chrome
// channels and the usual Linux executables (including chromium-browser).
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser, loadPackage, resolvePackage } from "../../explainer-video/scripts/deps.mjs";
const USAGE = "usage: bun run scripts/shot.mjs <input.html> <output.png> [--width N] [--height N] [--full-page] [--wait-ms N]";
/** A file:// URL for a path, escaped (a `#`, `?` or `%` in the path is part of the name). */
export function inputUrl(input, cwd = process.cwd()) {
    return pathToFileURL(resolve(cwd, input)).href;
}
function parseArgs(argv) {
    let input = null;
    let output = null;
    let width = 1200;
    let height = 630;
    let fullPage = false;
    let waitMs = 100;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i] ?? "";
        switch (a) {
            case "--width": {
                const n = argv[i + 1];
                width = typeof n === "string" ? Number(n) : NaN;
                if (!Number.isFinite(width) || width <= 0) {
                    console.error("--width must be a positive number");
                    return null;
                }
                i++;
                break;
            }
            case "--height": {
                const n = argv[i + 1];
                height = typeof n === "string" ? Number(n) : NaN;
                if (!Number.isFinite(height) || height <= 0) {
                    console.error("--height must be a positive number");
                    return null;
                }
                i++;
                break;
            }
            case "--full-page":
                fullPage = true;
                break;
            case "--wait-ms": {
                const n = argv[i + 1];
                waitMs = typeof n === "string" ? Number(n) : NaN;
                if (!Number.isFinite(waitMs) || waitMs < 0) {
                    console.error("--wait-ms must be a non-negative number");
                    return null;
                }
                i++;
                break;
            }
            case "-h":
            case "--help":
                console.log(USAGE);
                return { help: true };
            default:
                if (input === null)
                    input = a;
                else if (output === null)
                    output = a;
                else {
                    console.error(`unexpected argument "${a}"`);
                    return null;
                }
        }
    }
    if (input === null || output === null) {
        console.error(USAGE);
        return null;
    }
    return { input, output, width, height, fullPage, waitMs };
}
function doctor(why) {
    console.error(`cannot launch a browser: ${why}`);
    console.error("");
    console.error("The screenshot skill renders HTML with playwright-core plus a system Chrome.");
    console.error("To fix this:");
    console.error("  1. bun add playwright-core        # install the library (npm package)");
    console.error("  2. install Chrome if it is not present, e.g.:");
    console.error("       - Ubuntu/Debian: sudo apt-get install chromium-browser (or download google-chrome-stable)");
    console.error("       - macOS: brew install --cask google-chrome");
    console.error("  3. re-run this script");
    process.exit(1);
}
/**
 * Characters the page draws as an empty box, because no font it can reach
 * covers them. This runs in the page, so it sees @font-face too.
 *
 * Widths cannot decide it: a full-width CJK font measures a missing glyph and a
 * real one at the same 1em. Comparing rendered pixels against a private-use code
 * point that nothing covers can -- a glyph that draws identically to that one is
 * not drawn at all.
 */
function findMissingGlyphs() {
    // An SVG document's createElement makes SVG elements, which have no 2d
    // context; the canvas has to be created in the XHTML namespace, where the
    // name selects HTMLCanvasElement.
    const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return null;
    const root = document.body ?? document.documentElement;
    if (!root)
        return null;
    const signature = (family, ch) => {
        ctx.clearRect(0, 0, 64, 64);
        ctx.fillStyle = "#000";
        ctx.font = `48px ${family}`;
        ctx.fillText(ch, 4, 50);
        const data = ctx.getImageData(0, 0, 64, 64).data;
        let hash = 2166136261;
        for (let i = 3; i < data.length; i += 4) {
            if (data[i]) {
                hash ^= data[i];
                hash = Math.imul(hash, 16777619);
            }
        }
        return hash >>> 0;
    };
    // Each character is judged in the family of the element that draws it, not
    // in the first family the page happens to use.
    const missingSignatures = new Map();
    const missing = [];
    const seen = new Set();
    let budget = 4000;
    for (const el of [root, ...root.querySelectorAll("*")]) {
        if (budget <= 0 || seen.size >= 64)
            break;
        if (/^(script|style)$/i.test(el.localName))
            continue;
        let own = "";
        for (const node of el.childNodes)
            if (node.nodeType === 3)
                own += node.data;
        if (!own.trim())
            continue;
        const family = getComputedStyle(el).fontFamily || "sans-serif";
        if (family === "inherit")
            continue;
        if (!missingSignatures.has(family))
            missingSignatures.set(family, signature(family, "\uE000"));
        for (const ch of own.slice(0, budget)) {
            const key = `${family}\u0000${ch}`;
            if (seen.has(key) || !/[\u3040-\u30ff\u3400-\u9fff]/.test(ch))
                continue;
            seen.add(key);
            if (signature(family, ch) === missingSignatures.get(family) && !missing.includes(ch))
                missing.push(ch);
            if (seen.size >= 64)
                break;
        }
        budget -= own.length;
    }
    return missing;
}
async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!args)
        process.exit(1);
    if (args.help)
        process.exit(0);
    const packageDir = resolvePackage("playwright-core");
    if (!packageDir)
        doctor("playwright-core is not installed where this script can find it");
    let browser;
    try {
        ({ browser } = await launchBrowser(loadPackage(packageDir).chromium));
    }
    catch (e) {
        doctor(e.message.split("\n")[0] ?? "no chromium launch succeeded");
    }
    const active = browser;
    try {
        const page = (await active.newPage());
        await page.setViewportSize({ width: args.width, height: args.height });
        await page.goto(inputUrl(args.input), { waitUntil: "load", timeout: 30000 });
        await page.waitForLoadState("load");
        if (args.waitMs > 0)
            await new Promise((r) => setTimeout(r, args.waitMs));
        const missing = (await page.evaluate(findMissingGlyphs)) ?? null;
        const png = await page.screenshot({ path: args.output, fullPage: args.fullPage });
        console.log(`wrote ${args.output} (${png.length} bytes)`);
        if (missing === null) {
            // Fail closed: a page whose glyphs could not be scanned is one the
            // tofu check promised to guard, so it stops rather than passing.
            console.error("");
            console.error("warning: the page's glyphs could not be scanned (no 2d context or no text); the tofu check did not run.");
            console.error("Do not deliver the PNG until you have confirmed the characters render -- look at it.");
            process.exitCode = 1;
        }
        else if (missing.length) {
            console.error("");
            console.error(`warning: no font draws ${missing.slice(0, 8).join("")} — ${args.output} shows them as empty boxes.`);
            console.error("Install a font that covers them, or embed one with @font-face in the HTML:");
            console.error("  Debian/Ubuntu: sudo apt-get install -y fonts-noto-cjk");
            console.error("  macOS:         brew install --cask font-noto-sans-cjk");
            console.error("Do not deliver the PNG until those characters render.");
            process.exitCode = 1;
        }
    }
    finally {
        await active.close();
    }
}
// Importing this file (a test does) must not start a render.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main().catch((e) => {
        console.error(e.message);
        process.exit(1);
    });
}
