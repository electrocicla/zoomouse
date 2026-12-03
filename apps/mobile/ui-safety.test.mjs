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
  assert.match(screen, /Zoomouse \{version\} · LAN 4/);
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

test("the real text editor accepts long drafts and clears only after native acknowledgement", async () => {
  const states = []; let index = 0; let resolveDelivery;
  const draft = "á🙂 texto\n".repeat(1000);
  const native = { KeyboardAvoidingView:"KeyboardAvoidingView", Modal:"Modal", Pressable:"Pressable", ScrollView:"ScrollView", Text:"Text", TextInput:"TextInput", View:"View" };
  const react = {useState: initial => { const key=index++; states[key]=key===1?draft:initial; return [states[key],value=>{states[key]=value;}]; }};
  const theme=evaluate("src/ui/theme.ts",{"react-native":{StyleSheet:{create:value=>value}}});
  const {RemoteKeyboard}=evaluate("src/screens/RemoteKeyboard.tsx",{react,"react-native":native,"react-native-safe-area-context":{useSafeAreaInsets:()=>({top:0,bottom:34,left:0,right:0})},"../domain/remote-input":evaluate("src/domain/remote-input.ts",{}),"../ui/theme":theme});
  const output=RemoteKeyboard({visible:true,close:()=>{},held:[],toggle:()=>{},release:()=>{},send:()=>{},sendText:text=>{assert.equal(text,draft);return new Promise(resolve=>{resolveDelivery=resolve;});},cancelText:()=>{},textSent:0,textTotal:0});
  const visit=node=>{if(!node||typeof node!=="object")return [];const children=Array.isArray(node.props?.children)?node.props.children:[node.props?.children];return [node,...children.flatMap(visit)];};
  const all=visit(output);const editor=all.find(node=>node.type==="TextInput");
  assert(editor);assert.equal(editor.props.maxLength,undefined);assert.equal(editor.props.value,draft);
  const submit=all.find(node=>node.props?.label==="Enviar texto");assert(submit);submit.props.action();
  assert.equal(states[1],draft,"Do not clear queued or in-flight text");resolveDelivery();await new Promise(resolve=>setImmediate(resolve));assert.equal(states[1],"");
});

test("connected-device service is private and distinct from activity visibility", () => {
  const manifest=source("android/app/src/main/AndroidManifest.xml");
  assert.match(manifest,/android:name="\.LiveConnectionService"[^>]*android:exported="false"[^>]*android:foregroundServiceType="connectedDevice"/);
  assert.match(manifest,/android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE/);assert.match(manifest,/android.permission.WAKE_LOCK/);
  const lifecycle=source("android/app/src/main/java/com/zoomouse/mobile/LiveLanClient.kt");
  const pause=lifecycle.slice(lifecycle.indexOf("fun pause()"),lifecycle.indexOf("fun destroy()"));assert.doesNotMatch(pause,/disconnect\(/);
});

test("touchpad handles a second finger without movement, flushes final motion and releases on unmount", () => {
  const effects = []; const sent = []; let handlers;
  const native = {
    View: "View", Text: "Text", ScrollView: "ScrollView", Pressable: "Pressable",
    AppState: { addEventListener: () => ({ remove: () => {} }) },
    StyleSheet: { absoluteFill: {} }, PanResponder: { create: value => { handlers = value; return { panHandlers: {} }; } },
  };
  const react = {
    useState: initial => [typeof initial === "object" && initial !== null && "width" in initial ? { width: 300, height: 600 } : initial, () => {}],
    useRef: current => ({ current }), useMemo: create => create(), useEffect: run => { effects.push(run); },
  };
  const theme = evaluate("src/ui/theme.ts", { "react-native": { StyleSheet: { create: value => value } } });
  const { LiveControlTab } = evaluate("src/screens/LiveControlTab.tsx", {
    react, "react-native": native, "../domain/live-lan": { viewportSize: () => ({ width: 360, height: 720 }) },
    "../domain/remote-input": evaluate("src/domain/remote-input.ts", {}), "../native/LiveViewport": { LiveViewport: "LiveViewport" },
    "../ui/theme": theme, "./RemoteKeyboard": { RemoteKeyboard: "RemoteKeyboard" },
  });
  LiveControlTab({ approved: true, frames: 1, error: null, send: command => sent.push(command), viewport: () => {}, disconnect: () => {} });
  const cleanups = effects.map(run => run()).filter(value => typeof value === "function");
  assert.deepEqual(JSON.parse(JSON.stringify(sent.shift())), { kind: "follow", enabled: true });
  const event = (timestamp, count) => ({ nativeEvent: { timestamp, touches: Array.from({ length: count }, () => ({})) } });
  handlers.onPanResponderGrant(event(1000, 1));
  handlers.onPanResponderStart(event(1010, 2));
  handlers.onPanResponderRelease(event(1100, 0), { dx: 0, dy: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.pop())), { kind: "click", button: "right" });
  handlers.onPanResponderGrant(event(2000, 1));
  handlers.onPanResponderMove(event(2050, 1), { dx: 10, dy: 8, numberActiveTouches: 1 });
  handlers.onPanResponderMove(event(2060, 1), { dx: 14, dy: 9, numberActiveTouches: 1 });
  handlers.onPanResponderRelease(event(2065, 0), { dx: 15, dy: 10 });
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ kind: "move", dx: 10, dy: 8 }, { kind: "move", dx: 5, dy: 2 }]);
  for (const cleanup of cleanups) cleanup();
  assert.equal(sent.at(-1).kind, "releaseAll");
});
