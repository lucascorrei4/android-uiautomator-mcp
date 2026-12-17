import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import {
  escapeAdbShellText,
  parseUiHierarchyXml,
  resolveSafeRecordPath,
  timingSafeStringEqual,
  validateAndroidIdentifier,
  validateDeviceId,
} from '../src/index';

test('parseUiHierarchyXml parses UIAutomator XML nodes and computes center coordinates', () => {
  const xml = `
    <hierarchy rotation="0">
      <node index="0" text="Continue" resource-id="com.app:id/btn_continue" class="android.widget.Button" package="com.app" content-desc="Continue checkout" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,1800][980,1920]" />
      <node index="1" text="" resource-id="com.app:id/bg" class="android.view.View" clickable="false" bounds="[0,0][1080,2400]" />
    </hierarchy>
  `;
  const nodes = parseUiHierarchyXml(xml);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].text, 'Continue');
  assert.equal(nodes[0].clickable, true);
  assert.equal(nodes[0].bounds.centerX, 540);
  assert.equal(nodes[0].bounds.centerY, 1860);
});

test('escapeAdbShellText encodes spaces, escapes single quotes, and rejects control characters', () => {
  assert.equal(escapeAdbShellText("hello 'world'"), "'hello%s'\\''world'\\'''");
  assert.throws(() => escapeAdbShellText('bad\nline'), /control or newline/i);
  assert.throws(() => escapeAdbShellText('bad\x00null'), /control or newline/i);
});

test('validateDeviceId and validateAndroidIdentifier reject injection patterns', () => {
  assert.equal(validateDeviceId('emulator-5554'), 'emulator-5554');
  assert.equal(validateDeviceId('192.168.1.40:5555'), '192.168.1.40:5555');
  assert.throws(() => validateDeviceId('-bad'), /Invalid Android deviceId/);
  assert.throws(() => validateDeviceId('id; rm -rf /'), /Invalid Android deviceId/);

  assert.equal(validateAndroidIdentifier('com.instagram.android', 'packageName'), 'com.instagram.android');
  assert.throws(() => validateAndroidIdentifier('bad;cmd', 'packageName'), /Invalid Android packageName/);
});

test('resolveSafeRecordPath blocks directory traversal and unsupported extensions', () => {
  const base = path.resolve('tmp-recordings-test');
  const safe = resolveSafeRecordPath('session-01.mp4', base);
  assert.equal(safe, path.join(base, 'session-01.mp4'));

  assert.throws(() => resolveSafeRecordPath('../escape.mp4', base), /traversal/i);
  assert.throws(() => resolveSafeRecordPath('evil.sh', base), /extension/i);
});

test('timingSafeStringEqual validates fixed-length string equality safely', () => {
  assert.equal(timingSafeStringEqual('secret-token', 'secret-token'), true);
  assert.equal(timingSafeStringEqual('secret-token', 'wrong-token!'), false);
  assert.equal(timingSafeStringEqual('', ''), false);
  assert.equal(timingSafeStringEqual('abc', 'abcd'), false);
});
