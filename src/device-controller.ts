import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AppInput, DeviceInfo, KeyInput, SwipeInput, TapInput, TextInput } from './schema';

const execFileAsync = promisify(execFile);

let cachedAdbPath: string | null = null;
let cachedScrcpyPath: string | null = null;

/**
 * Dynamically locates the adb executable on the host system.
 */
export async function getAdbPath(): Promise<string> {
  if (cachedAdbPath && fs.existsSync(cachedAdbPath)) return cachedAdbPath;

  const localAppData = process.env.LOCALAPPDATA || '';
  const wingetPackages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetPackages)) {
    try {
      const dirs = fs.readdirSync(wingetPackages);
      const scrcpyDir = dirs.find((d) => d.startsWith('Genymobile.scrcpy'));
      if (scrcpyDir) {
        const fullDir = path.join(wingetPackages, scrcpyDir);
        const subDirs = fs.readdirSync(fullDir);
        const scrcpySub = subDirs.find((s) => s.startsWith('scrcpy-win64'));
        if (scrcpySub) {
          const candidate = path.join(fullDir, scrcpySub, 'adb.exe');
          if (fs.existsSync(candidate)) {
            cachedAdbPath = candidate;
            return candidate;
          }
        }
      }
    } catch {
      // Ignore and try fallback
    }
  }

  const androidSdkAdb = path.join(localAppData, 'Android', 'Sdk', 'platform-tools', 'adb.exe');
  if (fs.existsSync(androidSdkAdb)) {
    cachedAdbPath = androidSdkAdb;
    return androidSdkAdb;
  }

  cachedAdbPath = 'adb';
  return 'adb';
}

/**
 * Dynamically locates the scrcpy executable on the host system.
 */
export async function getScrcpyPath(): Promise<string> {
  if (cachedScrcpyPath && fs.existsSync(cachedScrcpyPath)) return cachedScrcpyPath;

  const localAppData = process.env.LOCALAPPDATA || '';
  const wingetPackages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetPackages)) {
    try {
      const dirs = fs.readdirSync(wingetPackages);
      const scrcpyDir = dirs.find((d) => d.startsWith('Genymobile.scrcpy'));
      if (scrcpyDir) {
        const fullDir = path.join(wingetPackages, scrcpyDir);
        const subDirs = fs.readdirSync(fullDir);
        const scrcpySub = subDirs.find((s) => s.startsWith('scrcpy-win64'));
        if (scrcpySub) {
          const candidate = path.join(fullDir, scrcpySub, 'scrcpy.exe');
          if (fs.existsSync(candidate)) {
            cachedScrcpyPath = candidate;
            return candidate;
          }
        }
      }
    } catch {
      // Ignore and try fallback
    }
  }

  cachedScrcpyPath = 'scrcpy';
  return 'scrcpy';
}

const ANDROID_DEVICE_ID_REGEX = /^[a-zA-Z0-9._:-]{1,128}$/;
const ANDROID_PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const ANDROID_ACTIVITY_REGEX = /^[a-zA-Z0-9._$]{1,200}$/;

export function validateDeviceId(deviceId?: string): string | undefined {
  if (deviceId === undefined || deviceId === '') return undefined;
  const clean = String(deviceId).trim();
  if (!ANDROID_DEVICE_ID_REGEX.test(clean) || clean.startsWith('-')) {
    throw new Error('Invalid Android deviceId');
  }
  return clean;
}

export function escapeAdbShellText(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('Invalid input text');
  }
  if (/[\x00-\x1f\x7f]/.test(raw)) {
    throw new Error('Invalid control or newline characters in ADB input text');
  }
  const withSpaces = raw.replace(/ /g, '%s');
  return `'${withSpaces.replace(/'/g, "'\\''")}'`;
}

export function validateAndroidIdentifier(
  value: string,
  label: 'packageName' | 'activityName',
): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  const regex = label === 'packageName' ? ANDROID_PACKAGE_REGEX : ANDROID_ACTIVITY_REGEX;
  if (!clean || clean.startsWith('-') || !regex.test(clean)) {
    throw new Error(`Invalid Android ${label}`);
  }
  return clean;
}

export async function execAdb(
  args: string[],
  deviceId?: string,
): Promise<{ stdout: string; stderr: string }> {
  const adb = await getAdbPath();
  const safeDeviceId = validateDeviceId(deviceId);
  const finalArgs = safeDeviceId ? ['-s', safeDeviceId, ...args] : args;
  try {
    const res = await execFileAsync(adb, finalArgs, {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    return res;
  } catch (err: any) {
    throw new Error(`ADB error (${finalArgs.join(' ')}): ${err.stderr || err.message}`);
  }
}

export async function execAdbBuffer(args: string[], deviceId?: string): Promise<Buffer> {
  const adb = await getAdbPath();
  const safeDeviceId = validateDeviceId(deviceId);
  const finalArgs = safeDeviceId ? ['-s', safeDeviceId, ...args] : args;

  return new Promise((resolve, reject) => {
    const child = spawn(adb, finalArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    child.stdout.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    child.stderr.on('data', (chunk) => errChunks.push(Buffer.from(chunk)));

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        const stderrStr = Buffer.concat(errChunks).toString('utf8');
        reject(new Error(`ADB command failed (${finalArgs.join(' ')}): ${stderrStr}`));
      }
    });
  });
}

export async function listDevices(): Promise<DeviceInfo[]> {
  const { stdout } = await execAdb(['devices', '-l']);
  const lines = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const devices: DeviceInfo[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('*')) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 2) {
      const id = parts[0];
      const state = parts[1] as DeviceInfo['state'];
      const details: Record<string, string> = {};

      for (let j = 2; j < parts.length; j++) {
        const [k, v] = parts[j].split(':');
        if (k && v) details[k] = v;
      }

      devices.push({
        id,
        state,
        model: details.model,
        product: details.product,
        device: details.device,
      });
    }
  }

  return devices;
}

export async function getDefaultDevice(): Promise<DeviceInfo | null> {
  const devices = await listDevices();
  return devices.find((d) => d.state === 'device') || null;
}

export async function getScreenSize(deviceId?: string): Promise<{ width: number; height: number }> {
  const { stdout } = await execAdb(['shell', 'wm', 'size'], deviceId);
  const match =
    stdout.match(/Physical size:\s*(\d+)x(\d+)/i) || stdout.match(/Override size:\s*(\d+)x(\d+)/i);
  if (match) {
    return { width: parseInt(match[1], 10), height: parseInt(match[2], 10) };
  }
  return { width: 1080, height: 1920 };
}

function assertSafeCoordinate(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000) {
    throw new Error(`Invalid coordinate ${label}`);
  }
  return Math.round(value);
}

function assertSafeDuration(value: unknown): number {
  if (value === undefined) return 300;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 30000) {
    throw new Error('Invalid swipe durationMs');
  }
  return Math.round(value);
}

export async function tap(input: TapInput): Promise<{ success: boolean; x: number; y: number }> {
  const x = assertSafeCoordinate(input.x, 'x');
  const y = assertSafeCoordinate(input.y, 'y');
  await execAdb(['shell', 'input', 'tap', String(x), String(y)], input.deviceId);
  return { success: true, x, y };
}

export async function swipe(input: SwipeInput): Promise<{ success: boolean }> {
  const x1 = assertSafeCoordinate(input.x1, 'x1');
  const y1 = assertSafeCoordinate(input.y1, 'y1');
  const x2 = assertSafeCoordinate(input.x2, 'x2');
  const y2 = assertSafeCoordinate(input.y2, 'y2');
  const duration = assertSafeDuration(input.durationMs);
  await execAdb(
    ['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(duration)],
    input.deviceId,
  );
  return { success: true };
}

export async function inputText(input: TextInput): Promise<{ success: boolean }> {
  const sanitized = escapeAdbShellText(input.text);
  await execAdb(['shell', 'input', 'text', sanitized], input.deviceId);
  return { success: true };
}

const KEY_MAP: Record<string, number> = {
  HOME: 3,
  BACK: 4,
  ENTER: 66,
  DEL: 67,
  BACKSPACE: 67,
  TAB: 61,
  SPACE: 62,
  APP_SWITCH: 187,
  RECENT_APPS: 187,
  POWER: 26,
  VOLUME_UP: 24,
  VOLUME_DOWN: 25,
};

export async function pressKey(input: KeyInput): Promise<{ success: boolean; keyCode: number }> {
  let code: number;
  if (typeof input.key === 'number') {
    code = input.key;
  } else {
    const upper = input.key.toUpperCase();
    code = KEY_MAP[upper] ?? parseInt(input.key, 10);
    if (isNaN(code)) throw new Error(`Unknown key: ${input.key}`);
  }

  await execAdb(['shell', 'input', 'keyevent', code.toString()], input.deviceId);
  return { success: true, keyCode: code };
}

export async function openApp(input: AppInput): Promise<{ success: boolean; output: string }> {
  const safePackage = validateAndroidIdentifier(input.packageName, 'packageName');
  if (input.activityName) {
    const safeActivity = validateAndroidIdentifier(input.activityName, 'activityName');
    const component = `${safePackage}/${safeActivity}`;
    const { stdout } = await execAdb(['shell', 'am', 'start', '-n', component], input.deviceId);
    return { success: true, output: stdout.trim() };
  }
  const { stdout } = await execAdb(
    ['shell', 'monkey', '-p', safePackage, '-c', 'android.intent.category.LAUNCHER', '1'],
    input.deviceId,
  );
  return { success: true, output: stdout.trim() };
}

export async function pushFile(
  localPath: string,
  remotePath: string,
  deviceId?: string,
): Promise<{ success: boolean }> {
  await execAdb(['push', localPath, remotePath], deviceId);
  return { success: true };
}

export async function pullFile(
  remotePath: string,
  localPath: string,
  deviceId?: string,
): Promise<{ success: boolean }> {
  await execAdb(['pull', remotePath, localPath], deviceId);
  return { success: true };
}
