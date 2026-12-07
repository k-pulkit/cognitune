/**
 * LSP over stdio frames each JSON message with a `Content-Length` header (in bytes). The browser side
 * speaks bare JSON messages, so the session converts between the two with these helpers.
 */

export function frame(message: string): Buffer {
  const body = Buffer.from(message, "utf8");
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
}

/** Feed it stdout chunks; it calls `onMessage` once per complete message, however the chunks split. */
export class FrameReader {
  private buf = Buffer.alloc(0);

  constructor(private readonly onMessage: (message: string) => void) {}

  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const end = this.buf.indexOf("\r\n\r\n");
      if (end < 0) return;
      const header = this.buf.subarray(0, end).toString("ascii");
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        // Not LSP framing (a stray log line): drop it and resync on the next header.
        this.buf = this.buf.subarray(end + 4);
        continue;
      }
      const start = end + 4;
      const len = Number(m[1]);
      if (this.buf.length < start + len) return;
      const body = this.buf.subarray(start, start + len).toString("utf8");
      this.buf = this.buf.subarray(start + len);
      this.onMessage(body);
    }
  }
}
