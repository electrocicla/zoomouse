import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const REPO_ROOT = new URL("../../", import.meta.url);

function repoFile(relativePath) {
  return readFileSync(new URL(relativePath, REPO_ROOT), "utf8");
}

function repoPathExists(relativePath) {
  return existsSync(new URL(relativePath, REPO_ROOT));
}

test("AppxManifest.xml exists and declares required Microsoft Store namespaces", () => {
  assert.equal(repoPathExists("apps/windows/msix/AppxManifest.xml"), true);
  const xml = repoFile("apps/windows/msix/AppxManifest.xml");
  assert.match(xml, /^<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(
    xml,
    /xmlns="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/foundation\/windows10"/
  );
  assert.match(
    xml,
    /xmlns:uap="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/uap\/windows10"/
  );
  assert.match(
    xml,
    /xmlns:uap5="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/uap\/windows10\/5"/
  );
  assert.match(
    xml,
    /xmlns:rescap="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/foundation\/windows10\/restrictedcapabilities"/
  );
  assert.match(
    xml,
    /xmlns:desktop="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/desktop\/windows10"/
  );
  assert.match(xml, /<\/Package>\s*$/);
});

test("AppxManifest.xml identity and 4-part version stay synchronized with package.json and tauri.conf.json", () => {
  const pkgVersion = JSON.parse(repoFile("apps/windows/package.json")).version;
  const tauriVersion = JSON.parse(
    repoFile("apps/windows/src-tauri/tauri.conf.json")
  ).version;
  assert.equal(tauriVersion, pkgVersion);

  const xml = repoFile("apps/windows/msix/AppxManifest.xml");
  assert.match(xml, /Name="Electrocicla\.Zoomouse"/);
  assert.match(xml, /Publisher="CN=Electrocicla"/);
  assert.match(xml, /ProcessorArchitecture="x64"/);
  assert.match(
    xml,
    new RegExp(`Version="${pkgVersion.replace(/\./g, "\\.")}\\.0"`)
  );
  assert.match(
    xml,
    /<DisplayName>Zoomouse<\/DisplayName>/
  );
  assert.match(
    xml,
    /<PublisherDisplayName>Luis Camilo Salgado Reyes \(Electrocicla\)<\/PublisherDisplayName>/
  );
});

test("AppxManifest.xml Executable matches the exact Cargo.toml binary name", () => {
  const cargo = repoFile("apps/windows/src-tauri/Cargo.toml");
  const binMatch = /\[\[bin\]\]\r?\nname = "([^"]+)"/.exec(cargo);
  assert.ok(binMatch, "Cargo.toml must declare a [[bin]] name");
  const expectedExe = `${binMatch[1]}.exe`;

  const xml = repoFile("apps/windows/msix/AppxManifest.xml");
  assert.match(
    xml,
    new RegExp(`Executable="${expectedExe.replace(/\./g, "\\.")}"`)
  );
  assert.match(xml, /EntryPoint="Windows\.FullTrustApplication"/);
});

test("AppxManifest.xml declares mandatory Store capabilities, TargetDeviceFamily, and disabled-by-default startupTask", () => {
  const xml = repoFile("apps/windows/msix/AppxManifest.xml");
  assert.match(
    xml,
    /TargetDeviceFamily[\s\S]*Name="Windows\.Desktop"[\s\S]*MinVersion="10\.0\.19041\.0"[\s\S]*MaxVersionTested="10\.0\.26100\.0"/
  );
  assert.match(xml, /<Capability Name="internetClient"\s*\/>/);
  assert.match(xml, /<Capability Name="privateNetworkClientServer"\s*\/>/);
  assert.match(xml, /<rescap:Capability Name="runFullTrust"\s*\/>/);
  assert.match(xml, /Category="windows\.startupTask"/);
  assert.match(
    xml,
    /<desktop:StartupTask[\s\S]*TaskId="ZoomouseStartup"[\s\S]*Enabled="false"/
  );
});

test("AppxManifest.xml visual elements reference all mandatory Store PNG tiles and source icon exists", () => {
  const xml = repoFile("apps/windows/msix/AppxManifest.xml");
  assert.match(xml, /BackgroundColor="#09131C"/);
  assert.match(xml, /<Logo>Assets\\StoreLogo\.png<\/Logo>/);
  assert.match(xml, /Square44x44Logo="Assets\\Square44x44Logo\.png"/);
  assert.match(xml, /Square71x71Logo="Assets\\Square71x71Logo\.png"/);
  assert.match(xml, /Square150x150Logo="Assets\\Square150x150Logo\.png"/);
  assert.match(xml, /Wide310x150Logo="Assets\\Wide310x150Logo\.png"/);
  assert.match(xml, /Square310x310Logo="Assets\\Square310x310Logo\.png"/);
  assert.equal(repoPathExists("apps/windows/src-tauri/icons/icon.png"), true);
});

test("Windows direct-download and Microsoft Store packaging scripts and checklist exist with required pipeline contracts", () => {
  assert.equal(repoPathExists("scripts/package-windows-msix.ps1"), true);
  assert.equal(repoPathExists("scripts/package-windows-direct.ps1"), true);
  assert.equal(repoPathExists("docs/MICROSOFT-STORE-CHECKLIST.md"), true);

  const msixScript = repoFile("scripts/package-windows-msix.ps1");
  assert.match(msixScript, /makeappx\.exe/);
  assert.match(msixScript, /Square44x44Logo\.targetsize-44_altform-unplated\.png/);
  assert.match(msixScript, /Wide310x150Logo\.png/);
  assert.match(msixScript, /SHA256SUMS\.txt/);

  const directScript = repoFile("scripts/package-windows-direct.ps1");
  assert.match(directScript, /zoomouse-assets/);
  assert.match(directScript, /Habilitar-LAN\.cmd/);
  assert.match(directScript, /enable-lan-access\.ps1/);
  assert.match(directScript, /SHA256SUMS\.txt/);
  assert.match(directScript, /release-manifest\.json/);
});
