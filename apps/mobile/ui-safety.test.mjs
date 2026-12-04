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
  const build=source("android/app/build.gradle");
  assert.match(build,/tasks\.withType\(com\.facebook\.react\.tasks\.BundleHermesCTask\)\.configureEach/);
  assert.match(build,/inputs\.file\(rootProject\.file\("\.\.\/package\.json"\)\)\.withPropertyName\("zoomousePackageMetadata"\)/);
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
  runInNewContext(compiled.outputText, { module, exports: module.exports, setTimeout, clearTimeout, Date, require: name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (name === "react/jsx-runtime") return require(name);
    throw new Error(`Unexpected dependency ${name}`);
  } }, { filename: path });
  return module.exports;
}
const flatten = values => Object.assign({}, ...values.filter(value => value && typeof value === "object"));
function renderedNodes(node) {
  if (Array.isArray(node)) return node.flatMap(renderedNodes);
  if (!node || typeof node !== "object") return [];
  return [node, ...renderedNodes(node.props?.children)];
}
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
  const movement=evaluate("src/domain/mouse-movement.ts", {});
  const remote=evaluate("src/domain/remote-input.ts", {});
  const gestures=evaluate("src/domain/stream-gestures.ts", {"./mouse-movement":movement,"./remote-input":remote});
  const streamHook=evaluate("src/native/useStreamGestures.ts", {react,"react-native":native,"../domain/stream-gestures":gestures});
  const { LiveControlTab } = evaluate("src/screens/LiveControlTab.tsx", {
    react, "react-native": native, "../domain/live-lan": { viewportSize: () => ({ width: 360, height: 720 }) },
    "../domain/remote-input": evaluate("src/domain/remote-input.ts", {}), "../native/LiveViewport": { LiveViewport: "LiveViewport" },
    "../ui/theme": theme, "./RemoteKeyboard": { RemoteKeyboard: "RemoteKeyboard" },
    "../domain/mouse-movement": evaluate("src/domain/mouse-movement.ts", {}),
    "./MouseMovementSelector": { MouseMovementSelector: "MouseMovementSelector" },
    "./StreamGestureHelp": {StreamGestureHelp:"StreamGestureHelp"},
    "../native/useStreamGestures":streamHook,
  });
  LiveControlTab({ approved: true, frames: 1, error: null, direction: "inverted", send: command => sent.push(command), viewport: () => {}, disconnect: () => {} });
  const cleanups = effects.map(run => run()).filter(value => typeof value === "function");
  assert.deepEqual(JSON.parse(JSON.stringify(sent.shift())), { kind: "follow", enabled: true });
  const event = (timestamp, count, x=100, y=100) => ({ nativeEvent: { timestamp, touches: Array.from({ length: count }, () => ({pageX:x,pageY:y})),changedTouches:[{pageX:x,pageY:y}] } });
  handlers.onPanResponderGrant(event(1000, 1));
  handlers.onPanResponderStart(event(1010, 2));
  handlers.onPanResponderRelease(event(1100, 0), { dx: 0, dy: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.pop())), { kind: "click", button: "right" });
  handlers.onPanResponderGrant(event(2000, 1));
  handlers.onPanResponderMove(event(2050, 1,110,108));
  handlers.onPanResponderMove(event(2060, 1,114,109));
  handlers.onPanResponderRelease(event(2065, 0,115,110));
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ kind: "move", dx: -10, dy: -8 }, { kind: "move", dx: -5, dy: -2 }]);
  for (const cleanup of cleanups) cleanup();
  assert.equal(sent.at(-1).kind, "releaseAll");
});

test("compact mouse direction toggle stays outside the touchpad responder and preserves both directions", () => {
  const native={View:"View",Text:"Text",Pressable:"Pressable"};
  const theme=evaluate("src/ui/theme.ts",{"react-native":{StyleSheet:{create:value=>value}}});
  const {MouseMovementSelector}=evaluate("src/screens/MouseMovementSelector.tsx",{"react-native":native,"../ui/theme":theme});
  const choices=[];
  for(const direction of ["inverted","direct"]){
    const output=MouseMovementSelector({direction,onChange:value=>choices.push(value),error:null});
    assert.equal(output.props.style.position,"absolute");
    assert.equal(output.props.style.left,undefined);
    assert.equal(output.props.pointerEvents,"box-none");
    const buttons=renderedNodes(output).filter(node=>node.props?.accessibilityRole==="button");
    assert.equal(buttons.length,1);
    const button=buttons[0];
    assert(button.props.style.minHeight>=48);
    assert(button.props.style.minWidth>=48);
    assert.equal(button.props.accessibilityLabel,direction==="inverted"?"Mouse invertido":"Mouse directo");
    button.props.onPress();
  }
  assert.deepEqual(choices,["direct","inverted"]);
  assert.equal(theme.styles.nav.paddingTop,undefined);
  assert.equal(theme.styles.nav.paddingBottom,undefined);
  assert(theme.styles.navItem.minHeight>=48);
  const screen=tree("src/screens/LiveControlTab.tsx");
  const selector=nodes(screen,node=>ts.isJsxSelfClosingElement(node)&&node.tagName.getText()==="MouseMovementSelector")[0]; assert(selector);
  const surface=nodes(screen,jsxNamed("View")).find(node=>node.openingElement.getText().includes("{...responder.panHandlers}"));
  assert(surface);assert.equal(selector.parent,surface.parent);
});

function directionHook(native){
  let index=0, first=true;const states=[],refs=[],effects=[];
  const react={
    useState: initial=>{const key=index++;if(first)states[key]=initial;return [states[key],value=>{states[key]=value;}];},
    useRef: initial=>{const key=index++;if(first)refs[key]={current:initial};return refs[key];},
    useCallback: callback=>callback,useEffect: run=>{if(first)effects.push(run);},
  };
  const {useMouseDirection}=evaluate("src/native/useMouseDirection.ts",{react,"react-native":{NativeModules:{ZoomouseSecureLan:native}},"../domain/mouse-movement":evaluate("src/domain/mouse-movement.ts",{})});
  const render=()=>{index=0;const value=useMouseDirection();first=false;return value;};
  const initial=render(); const cleanups=effects.map(run=>run());
  return {initial,render,dispose:()=>cleanups.forEach(run=>run?.())};
}
const flushPromises=()=>new Promise(resolve=>setImmediate(resolve));

test("saved direction loads without overwriting a newer user selection",async()=>{
  let read;const writes=[];
  const hook=directionHook({getLiveMouseDirection:()=>new Promise(resolve=>{read=resolve;}),setLiveMouseDirection:async value=>{writes.push(value);}});
  assert.equal(hook.initial.direction,"inverted");
  hook.initial.selectDirection("direct"); read("inverted");await flushPromises();
  assert.equal(hook.render().direction,"direct"); assert.deepEqual(writes,["direct"]);hook.dispose();
  const saved=directionHook({getLiveMouseDirection:async()=>"direct",setLiveMouseDirection:async()=>{}});
  await flushPromises();assert.equal(saved.render().direction,"direct");saved.dispose();
});

test("rapid selections keep one storage write in flight and persist the latest value last",async()=>{
  const writes=[],complete=[];
  const hook=directionHook({getLiveMouseDirection:async()=>"inverted",setLiveMouseDirection:value=>{writes.push(value);return new Promise(resolve=>complete.push(resolve));}});
  await flushPromises();
  for(const value of ["direct","inverted","direct","inverted"])hook.initial.selectDirection(value);
  assert.deepEqual(writes,["direct"]);assert.equal(hook.render().direction,"inverted");
  complete.shift()();await flushPromises(); assert.deepEqual(writes,["direct","inverted"]);
  complete.shift()();await flushPromises(); assert.equal(hook.render().error,null);hook.dispose();
});

test("storage failure keeps movement usable and unmount suppresses stale reads",async()=>{
  const hook=directionHook({getLiveMouseDirection:async()=>"corrupt",setLiveMouseDirection:async()=>{throw new Error("disk");}});
  await flushPromises();assert.equal(hook.render().direction,"inverted");assert(hook.render().error);
  hook.initial.selectDirection("direct");await flushPromises();assert.equal(hook.render().direction,"direct");assert.match(hook.render().error,/no se pudo guardar/);hook.dispose();
  let read;const stale=directionHook({getLiveMouseDirection:()=>new Promise(resolve=>{read=resolve;}),setLiveMouseDirection:async()=>{}});
  stale.dispose();read("direct");await flushPromises();assert.equal(stale.render().direction,"inverted");
});

test("native gesture adapter rebases lifted fingers and cancels on background, termination and unmount",()=>{
  const effects=[],calls=[];let handlers,appState;
  class Controller {
    constructor(options){this.options=options;}
    start(points){calls.push(["start",points]);}change(points){calls.push(["change",points]);}
    move(points){calls.push(["move",points]);}end(points){calls.push(["end",points]);}cancel(){calls.push(["cancel"]);}
  }
  const react={useRef:current=>({current}),useState:initial=>[initial,()=>{}],useMemo:create=>create(),useEffect:run=>effects.push(run)};
  const native={AppState:{addEventListener:(_name,callback)=>{appState=callback;return {remove:()=>calls.push(["remove"])};}},PanResponder:{create:value=>{handlers=value;return {panHandlers:{}};}}};
  const {useStreamGestures}=evaluate("src/native/useStreamGestures.ts",{react,"react-native":native,"../domain/stream-gestures":{StreamGestures:Controller}});
  const options={enabled:true,mode:"mouse",width:300,height:600,direction:"inverted",speed:1,zoom:2,buttonHeld:false};
  useStreamGestures(options,{send:()=>{},zoom:()=>{},cancelInputs:()=>calls.push(["releaseAll"])});
  const cleanups=effects.map(run=>run()).filter(run=>typeof run==="function");calls.length=0;
  const event=(points,changed=points)=>({nativeEvent:{touches:points.map(([pageX,pageY])=>({pageX,pageY})),changedTouches:changed.map(([pageX,pageY])=>({pageX,pageY}))}});
  assert.equal(handlers.onStartShouldSetPanResponder(),true);
  handlers.onPanResponderGrant(event([[10,20],[30,40]]));
  handlers.onPanResponderEnd(event([[30,40]]));
  handlers.onPanResponderRelease(event([],[[35,45]]));
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[["start",[{x:10,y:20},{x:30,y:40}]],["change",[{x:30,y:40}]],["end",[{x:35,y:45}]]]);
  appState("background");assert.equal(calls.at(-1)[0],"cancel");
  handlers.onPanResponderTerminate();assert.equal(calls.at(-1)[0],"releaseAll");
  for(const cleanup of cleanups)cleanup();assert.equal(calls.at(-1)[0],"cancel");
  options.enabled=false;assert.equal(handlers.onMoveShouldSetPanResponder(),false);
});

test("gesture help uses native safe areas and an accessible close control",()=>{
  const native={Modal:"Modal",Pressable:"Pressable",ScrollView:"ScrollView",Text:"Text",View:"View"};
  const theme=evaluate("src/ui/theme.ts",{"react-native":{StyleSheet:{create:value=>value}}});let closed=0;
  const {StreamGestureHelp}=evaluate("src/screens/StreamGestureHelp.tsx",{"react-native":native,"react-native-safe-area-context":{SafeAreaView:"SafeAreaView"},"../ui/theme":theme});
  const output=StreamGestureHelp({visible:true,close:()=>closed++});
  assert.equal(output.props.visible,true);output.props.onRequestClose();
  const all=renderedNodes(output),boundary=all.find(node=>node.type==="SafeAreaView");assert(boundary);
  assert.deepEqual([...boundary.props.edges].sort(),["bottom","left","right","top"]);
  const close=all.find(node=>node.props?.accessibilityLabel==="Cerrar ayuda de gestos");assert(close);assert(close.props.style.minHeight>=48);close.props.onPress();assert.equal(closed,2);
});
