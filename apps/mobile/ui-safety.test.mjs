import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = path => readFileSync(new URL(path, import.meta.url), "utf8");
const tree = path => ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function nodes(root, predicate) {
  const result = [];
  const visit = node => { if (predicate(node)) result.push(node); ts.forEachChild(node, visit); };
  visit(root); return result;
}
const jsxNamed = name => node => ts.isJsxElement(node) && node.openingElement.tagName.getText() === name;

test("visible Android version follows the installable package metadata", () => {
  const version = JSON.parse(source("package.json")).version;
  assert.equal(/versionName "([^"]+)"/.exec(source("android/app/build.gradle"))?.[1], version);
  const screen = source("src/screens/LiveControlScreen.tsx");
  assert.match(screen, /import \{ version \} from "\.\.\/\.\.\/package\.json"/);
  assert.match(screen, /Zoomouse \{version\} · LAN 3/);
});

test("all connection/control/tab content lives inside the native safe-area provider and four-edge boundary", () => {
  const app = tree("App.tsx");
  const provider = nodes(app, jsxNamed("SafeAreaProvider"));
  assert.equal(provider.length, 1);
  assert.match(provider[0].getText(), /<LiveControlScreen\s*\/>/);
  const screen = tree("src/screens/LiveControlScreen.tsx");
  const nativeImport = nodes(screen, node => ts.isImportDeclaration(node) && node.moduleSpecifier.text === "react-native")[0];
  assert(!nativeImport.getText().includes("SafeAreaView"), "The deprecated RN component does not protect Android navigation bars");
  const boundary = nodes(screen, jsxNamed("SafeAreaView")); assert.equal(boundary.length, 1);
  const edge = boundary[0].openingElement.attributes.properties.find(value => ts.isJsxAttribute(value) && value.name.getText() === "edges");
  assert(edge && ts.isJsxExpression(edge.initializer) && ts.isArrayLiteralExpression(edge.initializer.expression));
  assert.deepEqual(edge.initializer.expression.elements.map(value => value.text).sort(), ["bottom", "left", "right", "top"]);
  assert.match(boundary[0].getText(), /accessibilityRole="tablist"/);
  assert.match(boundary[0].getText(), /<LiveControlTab\s/);
  const keyboard = nodes(boundary[0], jsxNamed("KeyboardAvoidingView")); assert.equal(keyboard.length, 1);
  assert.match(keyboard[0].getText(), /keyboardVerticalOffset=\{insets.top\}/);
});

function evaluate(path, dependencies) {
  const module = { exports: {} };
  const compiled = ts.transpileModule(source(path), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(compiled.outputText, { module, exports: module.exports, require: name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (name === "react/jsx-runtime") return require(name);
    throw new Error(`Unexpected dependency ${name}`);
  } }, { filename: path });
  return module.exports;
}
const flatten = values => Object.assign({}, ...values.filter(value => value && typeof value === "object"));
function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const parts = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return parts[0] * 0.2126 + parts[1] * 0.7152 + parts[2] * 0.0722;
}
test("actual Action output keeps disabled labels readable and uses reachable touch targets", () => {
  const native = { StyleSheet: { create: styles => styles }, Pressable: "Pressable", View: "View", Text: "Text" };
  const theme = evaluate("src/ui/theme.ts", { "react-native": native });
  const { Action } = evaluate("src/ui/Elements.tsx", { "react-native": native, "./theme": theme });
  for (const disabled of [false, true]) {
    const button = Action({ label: "Conectar", disabled, onPress: () => {} });
    assert.equal(button.props.disabled, disabled);
    assert.equal(button.props.accessibilityState.disabled, disabled);
    const background = flatten(button.props.style);
    const label = flatten(button.props.children.props.style);
    const a = luminance(background.backgroundColor); const b = luminance(label.color);
    assert((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, "Button text must retain readable contrast");
    assert(background.minHeight >= 48);
  }
  assert(theme.styles.navItem.minHeight >= 48);
});
