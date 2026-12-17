import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getScrcpyPath, validateDeviceId } from './device-controller';
import type { MirrorOptions } from './schema';

let activeMirrorProcess: ChildProcess | null = null;

const ALLOWED_RECORD_EXTENSIONS = new Set(['.mp4', '.mkv']);

export function resolveSafeRecordPath(recordPath: string, baseDir?: string): string {
  if (typeof recordPath !== 'string' || !recordPath.trim() || recordPath.includes('\0')) {
    throw new Error('Invalid recording path');
  }
  const allowedBase = path.resolve(baseDir || path.join(process.cwd(), 'tmp', 'recordings'));
  const ext = path.extname(recordPath.trim()).toLowerCase();
  if (!ALLOWED_RECORD_EXTENSIONS.has(ext)) {
    throw new Error('Invalid recording file extension (allowed: .mp4, .mkv)');
  }
  const resolved = path.resolve(allowedBase, recordPath.trim());
  const rel = path.relative(allowedBase, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Invalid recording path: traversal outside recordings directory is blocked');
  }
  return resolved;
}

export async function startMirror(
  options: Partial<MirrorOptions> = {},
): Promise<{ pid?: number; running: boolean; message: string }> {
  if (activeMirrorProcess && !activeMirrorProcess.killed) {
    return {
      pid: activeMirrorProcess.pid,
      running: true,
      message: 'scrcpy mirror session is already running.',
    };
  }

  const scrcpyBin = await getScrcpyPath();
  const args: string[] = [];

  if (options.deviceId) {
    const safeDeviceId = validateDeviceId(options.deviceId);
    if (safeDeviceId) args.push('-s', safeDeviceId);
  }

  if (options.stayAwake !== false) {
    args.push('--stay-awake');
  }

  if (options.fullscreen) {
    args.push('--fullscreen');
  }

  if (options.windowTitle) {
    const safeTitle = String(options.windowTitle)
      .replace(/[\x00-\x1f\x7f]/g, '')
      .slice(0, 100)
      .trim();
    args.push(`--window-title=${safeTitle || 'Android UIAutomator Mirror'}`);
  } else {
    args.push('--window-title=Android UIAutomator Mirror');
  }

  if (options.bitRate) {
    const cleanBitRate = String(options.bitRate).trim();
    if (!/^\d+[KMG]?$/i.test(cleanBitRate)) {
      throw new Error('Invalid video bitRate');
    }
    args.push(`--video-bit-rate=${cleanBitRate}`);
  }

  if (options.maxFps !== undefined) {
    const fps = Number(options.maxFps);
    if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
      throw new Error('Invalid maxFps (must be integer 1..120)');
    }
    args.push(`--max-fps=${fps}`);
  }

  if (options.recordPath) {
    const safeRecordPath = resolveSafeRecordPath(options.recordPath);
    const recordDir = path.dirname(safeRecordPath);
    if (!fs.existsSync(recordDir)) {
      fs.mkdirSync(recordDir, { recursive: true });
    }
    args.push(`--record=${safeRecordPath}`);
  }

  try {
    const child = spawn(scrcpyBin, args, {
      detached: true,
      stdio: 'ignore',
    });

    child.unref();
    activeMirrorProcess = child;

    child.on('exit', () => {
      activeMirrorProcess = null;
    });

    child.on('error', (err) => {
      activeMirrorProcess = null;
      console.error('[scrcpy] Process error:', err.message);
    });

    return {
      pid: child.pid,
      running: true,
      message: 'Mirror window started successfully.',
    };
  } catch (err: any) {
    throw new Error(`Failed to start scrcpy (${scrcpyBin}): ${err.message}`);
  }
}

export async function stopMirror(): Promise<boolean> {
  if (activeMirrorProcess && !activeMirrorProcess.killed) {
    try {
      activeMirrorProcess.kill('SIGTERM');
      activeMirrorProcess = null;
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function isMirrorRunning(): boolean {
  return Boolean(activeMirrorProcess && !activeMirrorProcess.killed);
}
