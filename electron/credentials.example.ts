// Copy this file to `credentials.ts` (gitignored) and fill in the Microsoft
// app registration's Application (client) ID. See docs/oauth-setup.md.
//
// credentials.ts is baked into packaged release builds so end users never
// need a .env file. In dev (`npm run electron:dev`) the server still reads
// .env, so this is only required when producing a distributable build.
//
// There is intentionally no Google entry: Gmail users either use an app
// password or paste their own Google Cloud client ID in the setup wizard.
// (GOOGLE_* keys here are ignored by electron/main.ts.)
export const bakedCredentials: Record<string, string> = {
  MICROSOFT_OAUTH_CLIENT_ID: "",
};
