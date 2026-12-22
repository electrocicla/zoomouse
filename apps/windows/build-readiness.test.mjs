import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function appFile(path) {
  return readFileSync(new URL(`./${path}`, import.meta.url), "utf8");
}

test("Tauri native build contract is raw EXE only, not a Windows installer", () => {
  const config = JSON.parse(appFile("src-tauri/tauri.conf.json"));
  const scripts = JSON.parse(appFile("package.json")).scripts;
  assert.equal(config.$schema, "https://schema.tauri.app/config/2");
  assert.equal(config.bundle?.active, false);
  assert.equal(config.build.beforeBuildCommand, "pnpm build");
  assert.equal(config.build.frontendDist, "../dist");
  assert.equal(scripts.build, "tsc --noEmit && vite build");
  assert.equal(scripts.tauri, "tauri");
});

test("Cargo emits the named user-session Tauri executable", () => {
  const cargo = appFile("src-tauri/Cargo.toml");
  assert.match(cargo, /^name = "zoomouse-desktop"$/m);
  assert.match(
    cargo,
    /^\[\[bin\]\]\r?\nname = "zoomouse-desktop"\r?\npath = "src\/main.rs"$/m
  );
  assert.match(cargo, /^tauri = \{ version = "2", features = \["tray-icon"\] \}$/m);
  assert.match(cargo, /^default = \["custom-protocol"\]$/m);
  assert.match(cargo, /^custom-protocol = \["tauri\/custom-protocol"\]$/m);
  assert.match(appFile("src-tauri/src/main.rs"), /zoomouse_desktop::run\(\)/);
});

test("visible version follows package metadata and native executable metadata", () => {
  const version = JSON.parse(appFile("package.json")).version;
  const native = JSON.parse(appFile("src-tauri/tauri.conf.json"));
  assert.equal(native.version, version);
  assert.equal(native.app.windows[0].title, `Zoomouse ${version} · Windows Host`);
  const cargoPackage = appFile("src-tauri/Cargo.toml").split("[lib]")[0];
  assert.equal(/^version = "([^"]+)"$/m.exec(cargoPackage)?.[1], version);
  const renderer = appFile("src/App.tsx");
  assert.match(renderer, /import \{ version \} from "\.\.\/package\.json"/);
  assert.match(renderer, /ZOOMOUSE \/ WINDOWS · \{version\}/);
});

test("Tauri window capabilities remain local and minimal", () => {
  const config = JSON.parse(appFile("src-tauri/tauri.conf.json"));
  const capability = JSON.parse(appFile("src-tauri/capabilities/default.json"));
  assert.deepEqual(capability.windows, ["main"]);
  // core:default includes menu/tray mutation. Native consent must remain
  // owned by Rust, so the renderer receives no built-in plugin permissions.
  assert.deepEqual(capability.permissions, []);
  assert.deepEqual(config.app.windows.map((window) => window.label), ["main"]);
  assert.match(config.app.security.csp, /default-src 'self'/);
  assert.doesNotMatch(config.app.security.csp, /https?:\/\/(?:\*|0\.0\.0\.0)/);
});

test("renderer IPC cannot request native approval or activate remote input", () => {
  const rust = appFile("src-tauri/src/lib.rs");
  const handlers = /tauri::generate_handler!\[([^\]]*)\]/.exec(rust);
  assert.ok(handlers, "native command list must exist");
  assert.deepEqual(handlers[1].split(",").map(value => value.trim()).filter(Boolean), ["host_status", "emergency_stop", "lan_status", "check_lan_access", "repair_lan_access", "request_review", "forget_devices"]);
  assert.match(rust,/async fn repair_lan_access\(\)/);
  assert.match(rust,/async fn check_lan_access\(\)/);
  const review = rust.slice(rust.indexOf("fn request_review("), rust.indexOf("fn try_revoke("));
  assert.match(review, /\.display\(&app, &status, false\)/);
  assert.doesNotMatch(review, /approve_from_native_ui|LocalDecision::Approve/);
  assert.match(rust, /LocalHostState::new\(DisabledInput\)/);
  assert.match(rust, /const APPROVAL_GATE: &str = "missingVerifiedChannelAndNativeApproval"/);
});
