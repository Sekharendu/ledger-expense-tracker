/**
 * The new-version check for APKs installed from the landing page. Over-the-air updates cover code
 * changes; a native change needs a new APK, and without the Play Store nothing tells the phone. The
 * app reads a small version.json and offers the download when its own build is older.
 *
 * version.json: { "versionCode": 7, "url": "https://…/ledger.apk", "notes": "Optional one line" }
 */
export type ApkManifest = { versionCode: number; url: string; notes?: string };

export function parseManifest(value: unknown): ApkManifest | null {
  if (!value || typeof value !== 'object') return null;
  const { versionCode, url, notes } = value as Record<string, unknown>;
  if (!Number.isSafeInteger(versionCode) || (versionCode as number) < 1) return null;
  if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/.test(url)) return null;
  if (notes !== undefined && typeof notes !== 'string') return null;
  return { versionCode: versionCode as number, url, ...(notes ? { notes: notes.slice(0, 140) } : {}) };
}

/** The installed build's versionCode as Android reports it (a string), compared with the manifest. */
export function newerApk(installed: string | null | undefined, manifest: ApkManifest | null): ApkManifest | null {
  const current = Number(installed);
  if (!manifest || !Number.isSafeInteger(current) || current < 1) return null;
  return manifest.versionCode > current ? manifest : null;
}
