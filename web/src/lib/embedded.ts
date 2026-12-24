/**
 * True when the app runs inside the VS Code extension: its panel is a webview that holds this
 * app in an iframe, so the parent window is the panel, not this one.
 */
export const embedded = typeof window !== "undefined" && window.parent !== window;
