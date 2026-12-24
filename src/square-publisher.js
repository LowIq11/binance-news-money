// BNM uses its own Cloudflare secret name, not the CLI environment name.
export function prepareSquarePost(env, text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("Empty post");
  return {
    mode: "shadow",
    submitted: false,
    credentialConfigured: typeof env.BINANCE_SQUARE_API_KEY === "string" && !!env.BINANCE_SQUARE_API_KEY.trim(),
    draft: text.trim()
  };
}
// No network submission is implemented in this stage.
export function squarePublisherStatus(env) {
  const {mode, submitted, credentialConfigured} = prepareSquarePost(env, "BNM dry run");
  return {mode, submitted, credentialConfigured};
}
