// Reads app.json and adjusts it for the preview build, so "Ledger Preview" can sit beside the real
// app on one phone. Android refuses two apps with the same package name.
// APP_VARIANT is set by the preview profile in eas.json, and by scripts/ota.mjs for preview updates.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'preview') return config;
  return {
    ...config,
    name: 'Ledger Preview',
    android: { ...config.android, package: `${config.android.package}.preview` },
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.preview` },
  };
};
