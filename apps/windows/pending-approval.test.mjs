import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
test("pending review displays phone, code and reachable review/cancel actions before setup instructions", () => {
  const path = new URL("src/PendingApproval.tsx", import.meta.url);
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
  });
  const module = { exports: {} };
  runInNewContext(compiled.outputText, { module, exports: module.exports, require });
  let reviews = 0; let cancellations = 0;
  const props = { phone: "Android SM-G991B", code: "AB12-CD34-EF56", onReview: () => { reviews++; }, onReject: () => { cancellations++; } };
  const output = renderToStaticMarkup(React.createElement(module.exports.PendingApproval, props));
  assert.match(output, /Android SM-G991B/); assert.match(output, /AB12-CD34-EF56/);
  assert.match(output, /Revisar y aprobar/); assert.match(output, /Cancelar solicitud/);
  assert.match(output, /todas las pantallas conectadas/); assert.match(output, /180 segundos/); assert.match(output,/teclado/);
  assert.equal(reviews, 0); assert.equal(cancellations, 0);
  const component = module.exports.PendingApproval(props);
  const buttons = component.props.children.filter(child => child?.type === "button");
  assert.equal(buttons.length, 2);
  buttons[0].props.onClick(); assert.equal(reviews, 1); assert.equal(cancellations, 0);
  buttons[1].props.onClick(); assert.equal(cancellations, 1);
  const app = readFileSync(new URL("src/App.tsx", import.meta.url), "utf8");
  assert(app.indexOf("<PendingApproval") < app.indexOf("Servidor LAN"), "Consent must appear before the long setup content");
});
