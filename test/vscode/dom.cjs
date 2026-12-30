// What the comment boxes look like in the window: read from its page, over the debugging port run.mjs opens.
const read = `JSON.stringify([...document.querySelectorAll(".review-title .filename")].map((t) => {
  const head = t.closest(".head"), box = head.parentElement.closest(".review-widget") ?? head.parentElement;
  return {
    title: t.textContent,
    forms: box.querySelectorAll(".comment-form-container").length,
    submit: [...box.querySelectorAll(".form-actions .monaco-button, .form-actions .action-label")].map((a) => a.textContent || a.className),
    asks: box.querySelectorAll(".review-thread-reply-button").length,
    actions: [...head.querySelectorAll(".review-actions .action-label")].map((a) => a.className.match(/codicon-(?!modifier)[a-z-]+/)?.[0] ?? a.textContent),
  };
}))`;
exports.boxesOnScreen = async () => {
  const pages = (await (await fetch(`http://127.0.0.1:${process.env.TEST_CDP}/json`)).json()).filter((p) => p.type === "page");
  const all = await Promise.all(pages.map((p) => new Promise((done, fail) => {
    const ws = new WebSocket(p.webSocketDebuggerUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: read, returnByValue: true } }));
    ws.onmessage = (m) => { ws.close(); done(JSON.parse(JSON.parse(m.data).result.result.value ?? "[]")); };
    ws.onerror = () => fail(new Error("no page to read"));
  })));
  return all.flat();
};
