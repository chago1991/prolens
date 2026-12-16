/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Notarizes the signed macOS app with notarytool and staples the ticket, so
// that Gatekeeper accepts it offline. Runs after electron-builder signed the
// app (afterSign), before the DMG and ZIP are made.
//
// Credentials, from the environment, in order of preference:
// - App Store Connect API key: APPLE_API_KEY (path of the .p8 file),
//   APPLE_API_KEY_ID, APPLE_API_ISSUER;
// - Apple ID: APPLEID, APPLEIDPASS (an app-specific password), APPLETEAMID.
// Without either, notarization is skipped.

/** The notarytool credentials found in the environment, or undefined. */
function credentials(env = process.env) {
  if (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) {
    return {
      appleApiKey: env.APPLE_API_KEY,
      appleApiKeyId: env.APPLE_API_KEY_ID,
      appleApiIssuer: env.APPLE_API_ISSUER,
    };
  }

  if (env.APPLEID && env.APPLEIDPASS && env.APPLETEAMID) {
    return {
      appleId: env.APPLEID,
      appleIdPassword: env.APPLEIDPASS,
      teamId: env.APPLETEAMID,
    };
  }

  return undefined;
}

exports.credentials = credentials;

exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir } = context;

  if (electronPlatformName !== "darwin") {
    return;
  }

  const found = credentials();

  if (!found) {
    console.log("  • skipped notarization: no App Store Connect API key or Apple ID in the environment");

    return;
  }

  const { notarize } = await import("@electron/notarize");
  const appPath = `${appOutDir}/${context.packager.appInfo.productFilename}.app`;

  console.log(`  • notarizing ${appPath} with notarytool`);

  // @electron/notarize submits with notarytool, waits for the verdict and
  // staples the ticket to the app.
  await notarize({ appPath, ...found });
};
