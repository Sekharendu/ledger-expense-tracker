import assert from 'node:assert/strict';
import test from 'node:test';
import { newerApk, parseManifest } from './apkVersion.ts';

test('a valid manifest is accepted and its notes are kept short', () => {
  assert.deepEqual(parseManifest({ versionCode: 3, url: 'https://example.com/ledger.apk' }), { versionCode: 3, url: 'https://example.com/ledger.apk' });
  assert.equal(parseManifest({ versionCode: 3, url: 'https://example.com/a.apk', notes: 'x'.repeat(500) })?.notes?.length, 140);
});

test('a manifest with a bad version or a non-https link is ignored', () => {
  for (const value of [null, 'text', {}, { versionCode: '3', url: 'https://e.com/a.apk' }, { versionCode: 0, url: 'https://e.com/a.apk' },
    { versionCode: 1.5, url: 'https://e.com/a.apk' }, { versionCode: 3, url: 'http://e.com/a.apk' }, { versionCode: 3, url: 'javascript:alert(1)' },
    { versionCode: 3, url: 'https://e.com/a.apk', notes: 5 }]) assert.equal(parseManifest(value), null);
});

test('the download is offered only when the manifest is newer than the installed build', () => {
  const manifest = { versionCode: 5, url: 'https://e.com/a.apk' };
  assert.equal(newerApk('4', manifest), manifest);
  assert.equal(newerApk('5', manifest), null);
  assert.equal(newerApk('6', manifest), null);
  assert.equal(newerApk(null, manifest), null);
  assert.equal(newerApk('abc', manifest), null);
  assert.equal(newerApk('4', null), null);
});
