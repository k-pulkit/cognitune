// A tiny language server for tests: echoes what the session sent in `initialize`, asks for settings
// after `initialized` and reports the answer, and stops on shutdown/exit like a real one.
let buf = Buffer.alloc(0);
let nextId = 1;
const send = (msg) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
  process.stdout.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]));
};
const handle = (m) => {
  if (m.method === "initialize") return send({ id: m.id, result: { capabilities: {}, echo: m.params } });
  if (m.method === "initialized") {
    return send({ id: `cfg${nextId++}`, method: "workspace/configuration", params: { items: [{ section: "python", scopeUri: m.params?.scope ?? null }, { section: "python.analysis" }] } });
  }
  if (typeof m.id === "string" && m.id.startsWith("cfg")) return send({ method: "test/configAnswer", params: m.result });
  if (m.method === "test/crash") process.exit(3);
  if (m.method === "shutdown") return send({ id: m.id, result: null });
  if (m.method === "exit") process.exit(0);
};
process.stdin.on("data", (d) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    const end = buf.indexOf("\r\n\r\n");
    if (end < 0) return;
    const len = Number(/Content-Length: (\d+)/.exec(buf.subarray(0, end).toString())[1]);
    if (buf.length < end + 4 + len) return;
    handle(JSON.parse(buf.subarray(end + 4, end + 4 + len).toString()));
    buf = buf.subarray(end + 4 + len);
  }
});
