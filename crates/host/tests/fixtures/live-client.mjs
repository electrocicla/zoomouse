// Independent OpenSSL peer for the real Rust serve path. No external packages.
import assert from "node:assert/strict";
import tls from "node:tls";
import { once } from "node:events";

const certificate = Buffer.from(process.env.ZOOMOUSE_TEST_CERT ?? "", "hex").toString("base64");
const ca = `-----BEGIN CERTIFICATE-----\n${certificate.match(/.{1,64}/g)?.join("\n")}\n-----END CERTIFICATE-----\n`;
const socket = tls.connect({ host: "127.0.0.1", port: Number(process.env.ZOOMOUSE_TEST_PORT), ca, rejectUnauthorized: true, minVersion: "TLSv1.3", maxVersion: "TLSv1.3" });
socket.setTimeout(5000, () => socket.destroy(new Error("Test IO timeout")));
const deadline = setTimeout(() => { socket.destroy(); process.exit(2); }, 12000);
let buffer = Buffer.alloc(0);
try {
  await once(socket, "secureConnect");
  assert.equal(socket.getProtocol(), "TLSv1.3");
  const exporter = socket.exportKeyingMaterial(32, "EXPORTER-ZOOMOUSE-PAIRING-V3");
  const code = exporter.subarray(0, 6).toString("hex").toUpperCase().match(/.{4}/g)?.join("-");
  const chunks = socket[Symbol.asyncIterator]();
  const read = async size => {
    assert(size >= 0 && size <= 524288);
    while (buffer.length < size) {
      const next = await chunks.next();
      if (next.done) throw new Error("EOF");
      buffer = Buffer.concat([buffer, next.value]);
      assert(buffer.length <= 526338);
    }
    const result = buffer.subarray(0, size); buffer = buffer.subarray(size); return result;
  };
  const write = value => {
    const body = Buffer.from(JSON.stringify(value)); assert(body.length <= 1024);
    const header = Buffer.alloc(2); header.writeUInt16BE(body.length); socket.write(Buffer.concat([header, body]));
  };
  let id;
  const reply = async phase => {
    const size = (await read(2)).readUInt16BE(); assert(size > 0 && size <= 1024);
    const value = JSON.parse((await read(size)).toString("utf8"));
    assert.equal(value.version, 4); assert.equal(value.phase, phase); assert.equal(value.code, code);
    assert.match(value.id, /^[0-9a-f]{32}$/); if (id) assert.equal(value.id, id);
    assert(Number.isInteger(value.frameLength) && value.frameLength >= 0 && value.frameLength <= 524288);
    const image = await read(value.frameLength);
    return { value, image };
  };
  const candidateLength = (await read(2)).readUInt16BE();
  const candidate = JSON.parse((await read(candidateLength)).toString("utf8"));
  assert.equal(candidate.version,4); assert.equal(candidate.phase,"candidate");
  write({ version: 4, name: "Native acceptance / OpenSSL", deviceId:"a".repeat(32) });
  const pending = await reply("pending"); id = pending.value.id;
  assert.equal(pending.image.length, 0);
  console.log(JSON.stringify({ phase: "compared", id, code }));
  if (process.env.ZOOMOUSE_TEST_MODE === "early") {
    write({ version: 4, sequence: 1, command: { kind: "viewport", width: 404, height: 720, zoom: 2, enabled: true } });
  } else {
    assert.equal((await reply("approved")).image.length, 0);
    write({ version: 4, sequence: 1, command: { kind: "viewport", width: 404, height: 720, zoom: 2, enabled: true } });
    const frame = await reply("approved");
    assert.equal(frame.value.width, 404); assert.equal(frame.value.height, 720);
    assert(frame.image.length > 100); assert.equal(frame.image.readUInt16BE(0), 0xffd8);
    assert.equal(frame.image.readUInt16BE(frame.image.length - 2), 0xffd9);
    // Read the actual JPEG SOF dimensions, independently of JSON metadata.
    let offset = 2; let found = false;
    while (offset + 9 < frame.image.length) {
      assert.equal(frame.image[offset], 0xff); const marker = frame.image[offset + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        assert.equal(frame.image.readUInt16BE(offset + 5), 720);
        assert.equal(frame.image.readUInt16BE(offset + 7), 404); found = true; break;
      }
      const size = frame.image.readUInt16BE(offset + 2); assert(size >= 2); offset += size + 2;
    }
    assert(found, "JPEG must contain a valid size marker");
    // Exercises real guarded Win32 SendInput without moving/clicking the cursor.
    write({ version: 4, sequence: 2, command: { kind: "move", dx: 0, dy: 0 } }); await reply("approved");
    write({ version: 4, sequence: 3, command: { kind: "follow", enabled: false } }); await reply("approved");
    write({ version: 4, sequence: 4, command: { kind: "panView", dx: 0.25, dy: -0.25 } }); await reply("approved");
    write({ version: 4, sequence: 5, command: { kind: "follow", enabled: true } }); await reply("approved");
    write({ version: 4, sequence: 6, command: { kind: "releaseAll" } }); await reply("approved");
    write({ version: 4, sequence: 7, command: { kind: "viewport", width: 404, height: 720, zoom: 2, enabled: false } });
    assert.equal((await reply("approved")).image.length, 0);
    write({ version: 4, sequence: 8, command: { kind: "ping" } }); assert.equal((await reply("approved")).image.length, 0);
    write({ version: 4, sequence: 8, command: { kind: "ping" } });
  }
  await assert.rejects(() => read(2), /EOF|reset|closed|aborted/i);
} finally { clearTimeout(deadline); socket.destroy(); }
