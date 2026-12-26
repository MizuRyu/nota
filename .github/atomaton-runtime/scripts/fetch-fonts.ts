#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/fetch-fonts.ts
import { parseArgs } from "util";

// src/domain/machinery/agent-fonts.ts
var CJK = "https://raw.githubusercontent.com/notofonts/noto-cjk/523d033d6cb47f4a80c58a35753646f5c3608a78/Sans/OTC";
var NOTO = "https://raw.githubusercontent.com/notofonts/notofonts.github.io/fd17544827d0f0b9bb0c4c062f157bc2b324eea2/fonts";
var AGENT_FONTS = [
  {
    name: "NotoSansCJK-Regular.ttc",
    url: `${CJK}/NotoSansCJK-Regular.ttc`,
    sha256: "b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a"
  },
  {
    name: "NotoSansCJK-Bold.ttc",
    url: `${CJK}/NotoSansCJK-Bold.ttc`,
    sha256: "faa5f3656a78b2e2d450d27fe8382c778bc2b6bb5ea29c986664a6a435056ceb"
  },
  {
    name: "NotoSansArabic-Regular.ttf",
    url: `${NOTO}/NotoSansArabic/hinted/ttf/NotoSansArabic-Regular.ttf`,
    sha256: "bdff3e5659d67e67def05b33f749683b9376ae819d65d3dd62ac4640b3aaef48"
  },
  {
    name: "NotoSansArabic-Bold.ttf",
    url: `${NOTO}/NotoSansArabic/hinted/ttf/NotoSansArabic-Bold.ttf`,
    sha256: "4e5462d2e8be880317b9f49b5b2da109ddb6a3563d91cc604b67f3535832a555"
  },
  {
    name: "NotoSansHebrew-Regular.ttf",
    url: `${NOTO}/NotoSansHebrew/hinted/ttf/NotoSansHebrew-Regular.ttf`,
    sha256: "cdefaf8efd47045f6820928eba84db5bed7557539328952b5f828315485e02ee"
  },
  {
    name: "NotoSansHebrew-Bold.ttf",
    url: `${NOTO}/NotoSansHebrew/hinted/ttf/NotoSansHebrew-Bold.ttf`,
    sha256: "da9226e886c245a7e11673c24dec82bded64d8574c1e1f03983bf89297d2aaa8"
  },
  {
    name: "NotoSansThai-Regular.ttf",
    url: `${NOTO}/NotoSansThai/hinted/ttf/NotoSansThai-Regular.ttf`,
    sha256: "61cf814eec46b294d6ea4401ac295d0cecd5207bd2331dcc5a15e7301d30ee44"
  },
  {
    name: "NotoSansThai-Bold.ttf",
    url: `${NOTO}/NotoSansThai/hinted/ttf/NotoSansThai-Bold.ttf`,
    sha256: "2ac6c6e8a478e23b15f76e4894af1fa2210f8f350e4e6e54aad530bec03efbfb"
  },
  {
    name: "NotoSansDevanagari-Regular.ttf",
    url: `${NOTO}/NotoSansDevanagari/hinted/ttf/NotoSansDevanagari-Regular.ttf`,
    sha256: "4e3c66638958c3e2ab5d37f47a8deb89fffeb7be9985c665a519bbc7ba762313"
  },
  {
    name: "NotoSansDevanagari-Bold.ttf",
    url: `${NOTO}/NotoSansDevanagari/hinted/ttf/NotoSansDevanagari-Bold.ttf`,
    sha256: "6a09c8d797cfc803d32cdc731e809424d74cbaff59f503de34ade421a08e5bc2"
  },
  {
    name: "NotoSansBengali-Regular.ttf",
    url: `${NOTO}/NotoSansBengali/hinted/ttf/NotoSansBengali-Regular.ttf`,
    sha256: "b55c62ee531e3214da6c0701daecea89a52ba42db7d8206b92e6b51f397a3193"
  },
  {
    name: "NotoSansBengali-Bold.ttf",
    url: `${NOTO}/NotoSansBengali/hinted/ttf/NotoSansBengali-Bold.ttf`,
    sha256: "923c6a4c2eb618a57ed83f4bca855b4f5287b87906a4d9df40a2ffa8ebd8c2e8"
  },
  {
    name: "NotoSansTamil-Regular.ttf",
    url: `${NOTO}/NotoSansTamil/hinted/ttf/NotoSansTamil-Regular.ttf`,
    sha256: "3c0a186feb3c63c7f6d63e1511dcdc144e745ae09b98e217c83f3e317974f6f9"
  },
  {
    name: "NotoSansTamil-Bold.ttf",
    url: `${NOTO}/NotoSansTamil/hinted/ttf/NotoSansTamil-Bold.ttf`,
    sha256: "683682d585698b8b44da066d4903762d8aaa471bdffb919ac869753689ba3950"
  },
  {
    name: "NotoSansTelugu-Regular.ttf",
    url: `${NOTO}/NotoSansTelugu/hinted/ttf/NotoSansTelugu-Regular.ttf`,
    sha256: "b274780b69d1d23fe84b55e809a152cb2ac5306d33864b1f87622f6971871aae"
  },
  {
    name: "NotoSansTelugu-Bold.ttf",
    url: `${NOTO}/NotoSansTelugu/hinted/ttf/NotoSansTelugu-Bold.ttf`,
    sha256: "ec98c4f82abfe52ebe00be298d39c469deb86cf027929987759ba1eab361fbb4"
  }
];

// src/entrypoints/machinery/lib/font-files.ts
import { createHash } from "crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
var sha256Of = (bytes) => createHash("sha256").update(bytes).digest("hex");
function isVerified(path, sha256) {
  try {
    return sha256Of(readFileSync(path)) === sha256;
  } catch {
    return false;
  }
}
async function fetchFonts(fonts, dir, download) {
  mkdirSync(dir, { recursive: true });
  const missing = await Promise.all(fonts.map(async (font) => {
    const path = join(dir, font.name);
    if (isVerified(path, font.sha256))
      return;
    rmSync(path, { force: true });
    try {
      const bytes = await download(font.url);
      if (sha256Of(bytes) !== font.sha256)
        throw new Error("sha256 does not match");
      writeFileSync(`${path}.part`, bytes);
      renameSync(`${path}.part`, path);
      return;
    } catch (error) {
      console.log(`::warning::${font.name}: ${error instanceof Error ? error.message : String(error)}`);
      return font;
    }
  }));
  return missing.filter((font) => font !== undefined);
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
var MODELS_FILE = `${USER_ROOT}/models.yaml`;
var AGENT_DEFINITIONS_DIR = `${USER_ROOT}/agent-definitions`;
var PROMPT_TEMPLATE = `${USER_ROOT}/prompt-template.md`;
var SKILLS_DIR = `${USER_ROOT}/skills`;
var USER_README = `${USER_ROOT}/README.md`;
var TOOLS_DIR = `${RUNTIME_ROOT}/tools`;
var DEFAULTS_FILE = `${RUNTIME_ROOT}/defaults.yaml`;
var DELEGATES_DIR = `${USER_ROOT}/delegates`;
var DELEGATES_FILE = `${DELEGATES_DIR}/delegates.yaml`;
var TOOL_HOOKS_DIR = `${TOOLS_DIR}/hooks`;
var TOOL_PACKAGES_FILE = `${TOOLS_DIR}/packages.json`;
var RULESETS_DIR = `${USER_ROOT}/rulesets`;
var SCRIPTS_DIR = `${RUNTIME_ROOT}/scripts`;
var LOCAL_SCRIPTS_DIR = `${RUNTIME_ROOT}/local-scripts`;
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/lib/step-output.ts
import { appendFileSync } from "fs";
function stepOutputPath() {
  return process.env.GITHUB_OUTPUT;
}
function writeStepOutput(outputs, options = {}) {
  let text = "";
  for (const [name, value] of Object.entries(outputs)) {
    text += typeof value === "object" ? block(name, value.multiline) : `${name}=${value}
`;
  }
  const path = stepOutputPath();
  if (path)
    appendFileSync(path, text);
  else if (options.stdout)
    process.stdout.write(text);
}
function block(name, value) {
  const delimiter = Array.from(crypto.getRandomValues(new Uint8Array(15))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const body = value === "" || value.endsWith(`
`) ? value : `${value}
`;
  return `${name}<<${delimiter}
${body}${delimiter}
`;
}

// src/entrypoints/machinery/fetch-fonts.ts
var ref = defineScript(import.meta.url);
async function download(url) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
async function main() {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: { dir: { type: "string" } } });
  if (!values.dir) {
    console.error("usage: fetch-fonts.ts --dir DIR");
    process.exit(2);
  }
  const missing = await fetchFonts(AGENT_FONTS, values.dir, download);
  console.log(`fetch-fonts: ${AGENT_FONTS.length - missing.length} of ${AGENT_FONTS.length} files verified`);
  writeStepOutput({ complete: missing.length === 0 });
}
if (import.meta.main)
  await main();
export {
  ref
};
