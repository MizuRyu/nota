import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintSwift } from "./ui-lint";

const rules = (source: string) => lintSwift(source).map(f => f.rule);

test("four SwiftUI gradients, including module and explicit initializer syntax", () => {
  for (const name of ["LinearGradient", "RadialGradient", "AngularGradient", "MeshGradient"]) {
    expect(rules(`SwiftUI.${name}.init(\n colors: [])`)).toEqual(["gradient"]);
    expect(rules(`${name}(colors: [])`)).toEqual(["gradient"]);
  }
});

test("shadow radius is inclusive at 12, including multiline and conditional radii", () => {
  expect(rules("v.shadow(color: .primary.opacity(0.1), radius: 12, y: 22)")).toEqual([]);
  expect(rules("v.shadow(\n radius: hovered ? 4 : 12.1, y: 0)")).toEqual(["shadow-radius"]);
  expect(rules("v.shadow(radius: 13)")).toEqual(["shadow-radius"]);
  expect(rules("v.shadow(radius: 24 / 2)")).toEqual([]);
});

test("repeated shadows belong to a single modifier chain", () => {
  const source = [
    "VStack {", "  a.shadow(radius: 2)", "  b.shadow(radius: 4)",
    "    .overlay { c.shadow(radius: 3) }", "    .shadow(radius: 5)", "}",
  ].join("\n");
  expect(lintSwift(source).map(f => [f.line, f.rule])).toEqual([[5, "shadow-stack"]]);
});

test("decorations in control titles, localized text and multiline literals", () => {
  for (const value of ["✨", "🚀", "🎉", "🔥", "💡"]) {
    expect(rules(`Button("追加${value}") {}`)).toEqual(["decorative-emoji"]);
  }
  expect(rules('Text(verbatim: #"更新 🚀"#)')).toEqual(["decorative-emoji"]);
  expect(rules('String(localized: "保存✨")')).toEqual(["decorative-emoji"]);
  expect(lintSwift('Text("""\n保存\n完了🎉\n""")')[0].line).toBe(3);
  expect(rules('Text("こんにちは \\(name ?? "ゲスト") 🎉")')).toEqual(["decorative-emoji"]);
});

test("fixture data, icon arguments, source examples and comments remain usable", () => {
  expect(rules(`let sample = "🚀"
    Image(systemName: "✨")
    Label("更新", systemImage: "🔥")
    Text(sample)
    Text(#"LinearGradient() // ui-lint-allow:sample"#)
    /* .shadow(radius: 24) /* Color.purple */ NSCursor.pop() */
    // Text("🔥")`)).toEqual([]);
});

test("fixed palette and component literals require a reason on the same line", () => {
  for (const color of ["purple", "pink", "cyan", "indigo", "mint", "teal", "gray"]) {
    expect(rules(`Text("保存").foregroundStyle(.${color})`)).toEqual(["raw-color"]);
  }
  expect(rules("Color(red: 0.1, green: 0, blue: 1)")).toEqual(["raw-color"]);
  expect(rules("Color.notaAmber\nview.foregroundStyle(.secondary)")).toEqual([]);
  expect(rules("Color.purple // ui-lint-allow:ラベルの色見本")).toEqual([]);
  expect(rules('Text("// ui-lint-allow:見本").tint(.pink)')).toEqual(["raw-color"]);
  expect(rules("// ui-lint-allow:色見本\nColor.pink // ui-lint-allow:  ")).toEqual(["raw-color"]);
  expect(rules("v.shadow(color: .black, radius: 16) // ui-lint-allow:[raw-color] 影色")).toEqual(["shadow-radius"]);
});

test("implicit palette members require a color argument", () => {
  expect(rules('Text("見出し").fontWeight(.black)')).toEqual([]);
  expect(rules('view.background(Text("見出し").fontWeight(.black))')).toEqual([]);
  expect(rules("view.foregroundStyle(palette.black)")).toEqual([]);
  for (const modifier of ["foregroundStyle", "foregroundColor", "background", "fill", "stroke", "tint", "accentColor"]) {
    expect(rules(`view.${modifier}(.black)`)).toEqual(["raw-color"]);
  }
  expect(rules("v.fill(selected ? .white : .red)")).toEqual(["raw-color", "raw-color"]);
  expect(rules("v.shadow(color: .black.opacity(0.2), radius: 2)")).toEqual(["raw-color"]);
});

test("explicit initializers retain color and UI string rules and diagnostic lines", () => {
  expect(rules("SwiftUI.Color.init(red: 1, green: 0, blue: 0)")).toEqual(["raw-color"]);
  expect(rules("NSColor.init(white: 1, alpha: 1)")).toEqual(["raw-color"]);
  expect(lintSwift('Text.init(\n"完了🚀")').map(f => [f.line, f.rule])).toEqual([[2, "decorative-emoji"]]);
  expect(rules('String.init(localized: "完了🚀")')).toEqual(["decorative-emoji"]);
  expect(rules('Label.init("完了", systemImage: "🚀")')).toEqual([]);
});

test("negative horizontal padding targets macOS and macOS-visible shared branches", () => {
  const negative = "v.padding(\n .horizontal, -spacing)";
  expect(rules(negative)).toEqual(["negative-horizontal-padding"]);
  expect(lintSwift(negative, "iOS")).toEqual([]);
  expect(rules("v.padding(.horizontal, 8).padding(.vertical, -2)")).toEqual([]);
  expect(rules(`#if os(iOS)\n${negative}\n#else\n${negative}\n#endif`)).toEqual(["negative-horizontal-padding"]);
});

test("only NSCursor push/pop in the hover callback, including nested closures", () => {
  const source = `v.onHover { inside in
    if inside { NSCursor.pointingHand.push() } else { NSCursor.pop() }
  }
  .onHover(perform: { _ in NSCursor.resizeLeftRight.push() })
  NSCursor.pop()
  v.onTapGesture { NSCursor.pointingHand.push() }
  v.onHover { _ in queue.pop() }`;
  expect(rules(source)).toEqual(Array(3).fill("hover-cursor-stack"));
  expect(lintSwift(source, "iOS")).toEqual([]);
});

test("CLI scans its three app roots recursively and reports status independently of cwd", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "nota-ui-lint-")));
  try {
    for (const dir of ["scripts", "App/Shared/Views", "App/macOS", "App/iOS", "App/Tests"]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    const script = join(root, "scripts/ui-lint.ts");
    copyFileSync(join(import.meta.dir, "ui-lint.ts"), script);
    writeFileSync(join(root, "App/Tests/Samples.swift"), 'Text("🎉")');
    const run = () => Bun.spawnSync([process.execPath, script], { cwd: tmpdir() });
    const clean = run();
    expect([clean.exitCode, clean.stdout.toString()]).toEqual([0, "OK\n"]);
    const path = join(root, "App/Shared/Views/Broken.swift");
    writeFileSync(path, 'Text("保存✨")\n.tint(.pink)');
    const dirty = run();
    expect(dirty.exitCode).toBe(1);
    const lines = dirty.stdout.toString().trimEnd().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toStartWith(`${path}:1: decorative-emoji: `);
    expect(lines[1]).toStartWith(`${path}:2: raw-color: `);
    expect(lines[2]).toBe("NG (2件)");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
