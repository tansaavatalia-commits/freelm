// The web build embedded by scripts/deploy-worker.mjs.
declare module './.gen/files.json' {
  const files: Record<string, [contentType: string, base64: string]>;
  export default files;
}
