import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {parseLanAccess} from "./src/lan-access.ts";

test("native firewall payload is typed and does not accept fabricated readiness",()=>{
  const payload={state:"required",program:"C:/Zoomouse/Zoomouse-server-0.2.5-alpha.exe",missing:["TCP 53337","UDP 53338"],message:"Configure"};
  assert.deepEqual(parseLanAccess(payload),payload);
  for(const invalid of [null,[],{...payload,state:"ready"},{...payload,missing:["TCP 80"]},{...payload,message:1}])assert.throws(()=>parseLanAccess(invalid));
});

test("the real access panel shows missing permissions and repairs only after a user action",async()=>{
  const states=[],refs=[],effects=[],calls=[];let index=0,first=true;
  const react={useState:initial=>{const key=index++;if(first)states[key]=initial;return [states[key],value=>{states[key]=value;}];},useRef:initial=>{const key=index++;if(first)refs[key]={current:initial};return refs[key];},useCallback:callback=>callback,useEffect:run=>{if(first)effects.push(run);}};
  const payload={state:"required",program:"C:/Zoomouse/Zoomouse-server-0.2.5-alpha.exe",missing:["TCP 53337","UDP 53338","UDP 5353"],message:"Current EXE missing"};
  const native={isTauri:()=>true,invoke:async name=>{calls.push(name);return name==="repair_lan_access"?{...payload,state:"configured",missing:[],message:"Configured"}:payload;}};
  const require=createRequire(import.meta.url),module={exports:{}};
  const compiled=ts.transpileModule(readFileSync(new URL("src/LanAccessPanel.tsx",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
  runInNewContext(compiled.outputText,{module,exports:module.exports,window:{setInterval:()=>1,clearInterval:()=>{}},require:name=>name==="react"?react:name==="@tauri-apps/api/core"?native:name==="./lan-access"?{parseLanAccess}:require(name)});
  const render=()=>{index=0;const result=module.exports.LanAccessPanel();first=false;return result;};
  const nodes=node=>Array.isArray(node)?node.flatMap(nodes):!node||typeof node!=="object"?[]:[node,...nodes(node.props?.children)];
  render();const cleanups=effects.map(run=>run());await new Promise(resolve=>setImmediate(resolve));
  let output=render();assert.deepEqual(calls,["check_lan_access"]);
  const repair=nodes(output).find(node=>node.type==="button"&&node.props.children==="Reparar acceso LAN");assert(repair);assert.equal(repair.props.disabled,false);
  repair.props.onClick();await new Promise(resolve=>setImmediate(resolve));output=render();
  assert.deepEqual(calls,["check_lan_access","repair_lan_access"]);
  assert(!nodes(output).some(node=>node.type==="button"&&node.props.children==="Reparar acceso LAN"));
  assert(nodes(output).some(node=>node.props?.children==="Permisos LAN configurados"));
  cleanups.forEach(run=>run?.());
});

test("effective firewall rules require the current EXE, all three ports and the active profile",{skip:process.platform!=="win32"},()=>{
  const script=String.raw`
    $ErrorActionPreference='Stop'
    . $env:ZOOMOUSE_RULE_TESTSCRIPT -Library
    $program='C:\Zoomouse\Zoomouse-server-0.2.5-alpha.exe'
    function Rules([string]$app,[int]$profile=2147483647) {
      foreach($pair in @(@(6,'53337'),@(17,'53338'),@(17,'5353'))){
        [pscustomobject]@{Enabled=$true;Direction=1;Profiles=$profile;ApplicationName=$app;Protocol=$pair[0];LocalPorts=$pair[1];RemoteAddresses='LocalSubnet';Action=1;ServiceName='';LocalAddresses='*'}
      }
    }
    $cases=@{}
    $cases.current=Test-ZoomouseLanPolicy (Rules $program) $program 4 7
    $cases.old=Test-ZoomouseLanPolicy (Rules 'C:\Zoomouse\Zoomouse-server-0.2.2-alpha.exe') $program 4 7
    $cases.wrongProfile=Test-ZoomouseLanPolicy (Rules $program 2) $program 4 7
    $cases.partial=Test-ZoomouseLanPolicy @((Rules $program)[0]) $program 4 7
    $rules=@(Rules $program);$rules[0].Enabled=$false
    $cases.disabled=Test-ZoomouseLanPolicy $rules $program 4 7
    $rules=@(Rules $program);$rules[0].RemoteAddresses='*'
    $cases.overbroad=Test-ZoomouseLanPolicy $rules $program 4 7
    $rules=@(Rules $program);$block=$rules[0].PSObject.Copy();$block.Action=0;$rules+=$block
    $cases.blocked=Test-ZoomouseLanPolicy $rules $program 4 7
    $block.ApplicationName='';$rules=@(Rules $program)+$block
    $cases.globalBlock=Test-ZoomouseLanPolicy $rules $program 4 7
    $cases.multipleProfiles=Test-ZoomouseLanPolicy (Rules $program 2) $program 6 7
    $cases.policy=Test-ZoomouseLanPolicy (Rules $program) $program 4 7 4
    $cases | ConvertTo-Json -Depth 5 -Compress
  `;
  const output=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{encoding:"utf8",windowsHide:true,timeout:15000,env:{...process.env,ZOOMOUSE_RULE_TESTSCRIPT:fileURLToPath(new URL("../../scripts/check-lan-access.ps1",import.meta.url))}});
  assert.equal(output.status,0,output.stderr||output.error?.message);
  const cases=JSON.parse(output.stdout);
  assert.equal(cases.current.state,"configured");
  for(const key of ["old","wrongProfile","partial","disabled","overbroad","multipleProfiles"])assert.equal(cases[key].state,"required",key);
  for(const key of ["blocked","globalBlock","policy"])assert.equal(cases[key].state,"blocked",key);
  assert.deepEqual(cases.old.missing,["TCP 53337","UDP 53338","UDP 5353"]);
  assert.deepEqual(cases.partial.missing,["UDP 53338","UDP 5353"]);
});
