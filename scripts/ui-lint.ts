#!/usr/bin/env bun
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Token = { text: string; line: number };
type Finding = { line: number; rule: string; reason: string };
type Platform = "Shared" | "macOS" | "iOS";

const gradients = new Set(["LinearGradient", "RadialGradient", "AngularGradient", "MeshGradient"]);
const colors = new Set("black white gray brown red orange yellow green mint teal cyan blue indigo purple pink".split(" "));
const colorTypes = new Set(["Color", "NSColor", "UIColor"]);
const colorAPIs = new Set(["foregroundStyle", "foregroundColor", "background", "backgroundStyle",
  "fill", "stroke", "strokeBorder", "tint", "accentColor", "border"]);
const textAPIs = new Set(("Text Label Button Toggle Picker Menu Section TextField SecureField " +
  "NavigationLink LabeledContent ContentUnavailableView GroupBox Link Slider Stepper " +
  "navigationTitle alert confirmationDialog accessibilityLabel accessibilityHint help").split(" "));
const emoji = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;

function tokenize(source: string) {
  const tokens: Token[] = [];
  const allowed = new Map<number, string>();
  // Match literal delimiters before identifiers so raw strings and block comments stay opaque.
  const lexeme = /\s+|\/\/[^\n]*|\/\*|#*(?:"""|")|[\p{L}_][\p{L}\p{N}_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|./guy;
  let line = 1;
  let pos = 0;

  function skipBlockComment() {
    let depth = 1;
    while (depth && pos < source.length) {
      if (source.startsWith("/*", pos)) { depth++; pos += 2; }
      else if (source.startsWith("*/", pos)) { depth--; pos += 2; }
      else pos++;
    }
  }

  function skipInterpolation() {
    let depth = 1;
    while (depth && pos < source.length) {
      lexeme.lastIndex = pos;
      const text = lexeme.exec(source)![0];
      pos = lexeme.lastIndex;
      if (text === "(") depth++;
      else if (text === ")") depth--;
      else if (text === "/*") skipBlockComment();
      else if (/^#*"/.test(text)) skipString(text);
    }
  }

  function skipString(open: string) {
    const hashes = open.slice(0, open.indexOf('"'));
    const close = open.slice(hashes.length) + hashes;
    const escape = "\\" + hashes;
    while (pos < source.length && !source.startsWith(close, pos)) {
      if (source.startsWith(escape, pos)) {
        pos += escape.length;
        if (source[pos++] === "(") skipInterpolation();
      } else pos++;
    }
    pos = Math.min(source.length, pos + close.length);
  }

  while (pos < source.length) {
    lexeme.lastIndex = pos;
    const start = pos;
    const text = lexeme.exec(source)![0];
    pos = lexeme.lastIndex;
    if (text === "/*") {
      skipBlockComment();
    } else if (text.startsWith("//")) {
      const reason = /^\/\/\s*ui-lint-allow:\s*(\S.*)/.exec(text)?.[1];
      if (reason) allowed.set(line, reason);
    } else if (/^#*"/.test(text)) {
      skipString(text);
      tokens.push({ text: source.slice(start, pos), line });
    } else if (text.trim()) {
      if (text === "(" && tokens.at(-1)?.text === "init" && tokens.at(-2)?.text === ".") {
        const type = tokens.at(-3)?.text ?? "";
        if (gradients.has(type) || colorTypes.has(type) || textAPIs.has(type) || type === "String") {
          tokens.splice(-2);
        }
      }
      tokens.push({ text, line });
    }
    line += source.slice(start, pos).split("\n").length - 1;
  }
  return { tokens, allowed };
}

function delimiters(tokens: Token[]) {
  const stack: number[] = [];
  const pairs = new Map<number, number>();
  const parent: (number | undefined)[] = [];
  for (const [i, { text }] of tokens.entries()) {
    parent.push(stack.at(-1));
    if (["(", "{", "["].includes(text)) stack.push(i);
    if ([")", "}", "]"].includes(text)) {
      const open = stack.pop();
      if (open !== undefined) pairs.set(open, i);
    }
  }
  return { pairs, parent };
}

function excessiveRadius(radius: Token[]) {
  const isLargeLiteral = (arm: Token[]) => arm.length === 1 && Number(arm[0].text.replaceAll("_", "")) > 12;
  if (isLargeLiteral(radius)) return true;
  const question = radius.findIndex(t => t.text === "?");
  const colon = radius.findIndex((t, i) => i > question && t.text === ":");
  if (question < 0 || colon < 0) return false;
  return isLargeLiteral(radius.slice(question + 1, colon)) || isLargeLiteral(radius.slice(colon + 1));
}

export function lintSwift(source: string, platform: Platform = "Shared"): Finding[] {
  const { tokens, allowed } = tokenize(source);
  const { pairs, parent } = delimiters(tokens);
  const findings: Finding[] = [];
  const at = (i: number) => tokens[i]?.text;
  function isNamedColor(i: number) {
    if (at(i - 1) !== "." || !colors.has(at(i))) return false;
    if (colorTypes.has(at(i - 2))) return true;
    // A qualified member of an unrelated type can appear inside a color expression.
    if (!["(", ",", ":", "?", "=", "["].includes(at(i - 2))) return false;
    let open = parent[i];
    while (open !== undefined && at(open) === "(" && ["(", "?", ":", ","].includes(at(open - 1))) {
      open = parent[open];
    }
    if (open === undefined || at(open) !== "(") return false;
    let start = i - 1;
    while (start > open + 1 && !(at(start - 1) === "," && parent[start - 1] === open)) start--;
    if (at(start + 1) === ":") return at(start) === "color";
    return colorAPIs.has(at(open - 1));
  }

  const report = (line: number, rule: string, reason: string) => {
    const exception = allowed.get(line);
    if (exception) {
      const scope = /^\[([\w-]+)\]\s+(\S.*)/.exec(exception);
      if (!exception.startsWith("[") || scope?.[1] === rule) return;
    }
    findings.push({ line, rule, reason });
  };

  // Mark only later shadows reached via the same sequence of view modifiers.
  const repeatedShadows = new Set<number>();
  const hoverBlocks = new Set<number>();
  // Unknown build flags can be active on macOS. Only prune simple, provably exclusive OS branches.
  const conditions: { active: boolean; taken: boolean }[] = [];
  for (const [i, { text, line }] of tokens.entries()) {
    if (at(i - 1) === "#") {
      if (text === "endif") conditions.pop();
      if (text === "else" && conditions.length) conditions.at(-1)!.active = !conditions.at(-1)!.taken;
      if (text === "if" || text === "elseif") {
        const previous = text === "elseif" ? conditions.pop() : undefined;
        let j = i + 1;
        while (tokens[j]?.line === line) j++;
        const condition = tokens.slice(i + 1, j).map(t => t.text).join("");
        const excluded = condition === "os(iOS)" || condition === "!os(macOS)";
        const certain = condition === "os(macOS)" || condition === "!os(iOS)";
        conditions.push({ active: !previous?.taken && !excluded, taken: !!previous?.taken || certain });
      }
    }
    if (gradients.has(text) && at(i + 1) === "(") {
      report(line, "gradient", `${text} の使用には用途の明記が必要`);
    }
    const colorInit = colorTypes.has(text) && at(i + 1) === "(";
    const components = ["red", "white", "hue", "srgbRed", "calibratedRed", "displayP3Red"];
    const firstLabel = at(i + 2) === "." && at(i + 4) === "," ? i + 5 : i + 2;
    if (isNamedColor(i) ||
        (colorInit && components.includes(at(firstLabel)) && at(firstLabel + 1) === ":")) {
      report(line, "raw-color", `${text} は固定色。意味色を使うか色の用途を明記する`);
    }
    if (at(i - 1) === "." && text === "shadow" && at(i + 1) === "(") {
      if (repeatedShadows.has(i)) report(line, "shadow-stack", "同じビューに複数の影が指定されている");
      const end = pairs.get(i + 1);
      if (end !== undefined) {
        for (let j = i + 2; j < end; j++) {
          if (at(j) !== "radius" || at(j + 1) !== ":" || parent[j] !== i + 1) continue;
          let argEnd = j + 2;
          while (argEnd < end && !(parent[argEnd] === i + 1 && at(argEnd) === ",")) argEnd++;
          const radius = tokens.slice(j + 2, argEnd);
          // Literal radius or literal arms of a conditional. Ignore numbers inside calculations.
          if (excessiveRadius(radius)) {
            report(tokens[j].line, "shadow-radius", "影の半径が 12 pt を超えている");
          }
        }
        let j = end + 1;
        while (at(j) === ".") {
          if (at(j + 1) === "shadow") { repeatedShadows.add(j + 1); break; }
          j += 2;
          while (pairs.has(j)) j = pairs.get(j)! + 1;
        }
      }
    }
    if (/^#*"/.test(text)) {
      const open = parent[i];
      if (open !== undefined && at(open) === "(" && (textAPIs.has(at(open - 1)) || at(open - 1) === "String" && at(open + 1) === "localized")) {
        let start = i;
        while (start > open + 1 && !(at(start - 1) === "," && parent[start - 1] === open)) start--;
        const named = at(start + 1) === ":";
        if (named ? ["verbatim", "title", "prompt", "message", "localized"].includes(at(start)) : start === open + 1) {
          for (const [offset, part] of text.split("\n").entries()) {
            if (emoji.test(part)) report(line + offset, "decorative-emoji", "UI 文言に装飾用の絵文字がある");
          }
        }
      }
    }
    if (platform === "iOS" || conditions.some(c => !c.active)) continue;
    if (at(i - 1) === "." && text === "padding" && at(i + 1) === "(" && at(i + 2) === "." &&
        at(i + 3) === "horizontal" && at(i + 4) === "," && at(i + 5) === "-" &&
        Number(at(i + 6)?.replaceAll("_", "")) !== 0) {
      report(line, "negative-horizontal-padding", "負の水平余白は隣接ビューのヒット領域と重なる");
    }
    if (at(i - 1) === "." && text === "onHover") {
      const open = i + 1;
      if (at(open) === "{") hoverBlocks.add(open);
      if (at(open) === "(") {
        hoverBlocks.add(open);
        const next = (pairs.get(open) ?? open) + 1;
        if (at(next) === "{") hoverBlocks.add(next);
      }
    }
    if (text === "NSCursor") {
      let j = i;
      while (at(j + 1) === ".") {
        j += 2;
        if (["push", "pop"].includes(at(j)) && at(j + 1) === "(") {
          for (let p = parent[i]; p !== undefined; p = parent[p]) {
            if (hoverBlocks.has(p)) {
              report(tokens[j].line, "hover-cursor-stack", "onHover 内の NSCursor.push/pop はカーソル状態を競合させる");
              break;
            }
          }
        }
        if (at(j + 1) === "(") j = pairs.get(j + 1) ?? j;
      }
    }
  }
  return findings;
}

function* swiftFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* swiftFiles(path);
    else if (entry.isFile() && path.endsWith(".swift")) yield path;
  }
}

if (import.meta.main) {
  let count = 0;
  for (const platform of ["Shared", "macOS", "iOS"] as const) {
    for (const path of swiftFiles(resolve(import.meta.dir, "../App", platform))) {
      for (const finding of lintSwift(readFileSync(path, "utf8"), platform)) {
        console.log(`${path}:${finding.line}: ${finding.rule}: ${finding.reason}`);
        count++;
      }
    }
  }
  console.log(count ? `NG (${count}件)` : "OK");
  process.exitCode = count ? 1 : 0;
}
