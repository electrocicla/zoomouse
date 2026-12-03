import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { GRADLE_BIN_SHA256, inspectAndroidReadiness } from "./android-readiness.mjs";

const temporary = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const mobileDir = mkdtempSync(path.join(os.tmpdir(), "zoomouse-android-preflight-"));
  temporary.push(mobileDir);
  const put = (name, contents) => {
    const destination = path.join(mobileDir, name);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, contents);
  };

  put("android/gradle/wrapper/gradle-wrapper.properties",
    "distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip\n" +
    `distributionSha256Sum=${GRADLE_BIN_SHA256}\n`);
  put("android/gradlew", "official generated script placeholder for fixture");
  put("android/gradlew.bat", "official generated bat placeholder for fixture");
  put("android/gradle/wrapper/gradle-wrapper.jar", "not an official wrapper jar");
  put("jdk/release", 'JAVA_VERSION="21.0.6"\n');
  put("jdk/bin/java", "fixture");
  put("jdk/bin/javac", "fixture");
  put("sdk/platforms/android-37/android.jar", "fixture");
  put("sdk/platforms/android-37/source.properties", "AndroidVersion.ApiLevel=37\n");
  for (const tool of ["aapt2", "d8", "zipalign", "apksigner"]) {
    put(`sdk/build-tools/37.0.0/${tool}`, "fixture");
  }
  put("sdk/build-tools/37.0.0/source.properties", "Pkg.Revision = 37.0.0\n");
  put("sdk/ndk/28.2.13676358/source.properties", "Pkg.Revision = 28.2.13676358\n");
  put("node_modules/@react-native/gradle-plugin/package.json", "{}");
  put("node_modules/react-native/package.json", "{}");
  put("node_modules/hermes-compiler/package.json", "{}");
  const compilerPlatform = { win32: "win64-bin", darwin: "osx-bin", linux: "linux64-bin" }[process.platform];
  const compilerFile = `node_modules/hermes-compiler/hermesc/${compilerPlatform}/${process.platform === "win32" ? "hermesc.exe" : "hermesc"}`;
  put(compilerFile, "fixture");
  return {
    mobileDir,
    env: {
      JAVA_HOME: path.join(mobileDir, "jdk"),
      ANDROID_HOME: path.join(mobileDir, "sdk"),
    },
    nodeVersion: "22.13.0",
    put,
    compilerFile,
  };
}

function byId(result, id) {
  return result.checks.find((check) => check.id === id)?.ok;
}

test("missing wrapper, JDK, SDK and plugin block preflight without side effects", () => {
  const mobileDir = mkdtempSync(path.join(os.tmpdir(), "zoomouse-empty-preflight-"));
  temporary.push(mobileDir);
  const result = inspectAndroidReadiness({ mobileDir, env: {}, nodeVersion: "22.13.0" });
  assert.equal(result.readyForBuildAttempt, false);
  assert.equal(byId(result, "official-wrapper-jar"), false);
  assert.equal(byId(result, "sdk-platform-37"), false);
  assert.equal(byId(result, "jdk-release"), false);
  assert.equal(byId(result, "rn-gradle-plugin"), false);
});

test("all synthetic prerequisites except unverified wrapper JAR are detected", () => {
  const { mobileDir, env, nodeVersion } = fixture();
  const result = inspectAndroidReadiness({ mobileDir, env, nodeVersion });
  assert.equal(result.readyForBuildAttempt, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), ["official-wrapper-jar"]);
});

test("official API 37.0 directory is accepted only with matching platform metadata", () => {
  const { mobileDir, env, nodeVersion, put } = fixture();
  put("sdk/platforms/android-37/android.jar", "");
  put("sdk/platforms/android-37.0/android.jar", "fixture");
  put("sdk/platforms/android-37.0/source.properties", "AndroidVersion.ApiLevel=37.0\n");
  assert.equal(byId(inspectAndroidReadiness({ mobileDir, env, nodeVersion }), "sdk-platform-37"), true);
  put("sdk/platforms/android-37.0/source.properties", "AndroidVersion.ApiLevel=36\n");
  assert.equal(byId(inspectAndroidReadiness({ mobileDir, env, nodeVersion }), "sdk-platform-37"), false);
});

test("untrusted distribution, incorrect checksum and mismatched SDK roots fail closed", () => {
  const { mobileDir, env, nodeVersion, put } = fixture();
  put("android/gradle/wrapper/gradle-wrapper.properties",
    "distributionUrl=http\\://insecure.example/gradle.zip\ndistributionSha256Sum=invalid\n");
  const result = inspectAndroidReadiness({
    mobileDir,
    env: { ...env, ANDROID_SDK_ROOT: path.join(mobileDir, "other-sdk") },
    nodeVersion,
  });
  for (const id of ["wrapper-distribution", "wrapper-distribution-sha", "sdk-root", "sdk-platform-37", "ndk-28"]) {
    assert.equal(byId(result, id), false, `${id} must not be accepted`);
  }
  assert.equal(result.readyForBuildAttempt, false);
});

test("partial or misversioned SDK Build-Tools 37 cannot pass preflight", () => {
  const { mobileDir, env, nodeVersion, put } = fixture();
  put("sdk/build-tools/37.0.0/d8", "");
  assert.equal(byId(inspectAndroidReadiness({ mobileDir, env, nodeVersion }), "sdk-build-tools-37"), false);
  put("sdk/build-tools/37.0.0/d8", "fixture");
  put("sdk/build-tools/37.0.0/source.properties", "Pkg.Revision = 36.0.0\n");
  assert.equal(byId(inspectAndroidReadiness({ mobileDir, env, nodeVersion }), "sdk-build-tools-37"), false);
});

test("unsupported Node and JDK versions are rejected", () => {
  const { mobileDir, env, put } = fixture();
  put("jdk/release", 'JAVA_VERSION="1.8.0_412"\n');
  const result = inspectAndroidReadiness({ mobileDir, env, nodeVersion: "22.12.9" });
  assert.equal(byId(result, "node"), false);
  assert.equal(byId(result, "jdk-release"), false);
});

test("missing Hermes compiler is rejected before native compilation", () => {
  const { mobileDir, env, nodeVersion, put, compilerFile } = fixture();
  put(compilerFile, "");
  assert.equal(byId(inspectAndroidReadiness({ mobileDir, env, nodeVersion }), "hermes-compiler"), false);
});
