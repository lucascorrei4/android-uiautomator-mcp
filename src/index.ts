#!/usr/bin/env node
import path from 'node:path';
import {
  inputText,
  listDevices,
  openApp,
  pressKey,
  swipe,
  tap,
} from './device-controller';
import { startMirror, stopMirror } from './mirror';
import { getInteractiveElementsSummary, saveScreenshot } from './screen-reader';

export * from './schema';
export * from './device-controller';
export * from './mirror';
export * from './screen-reader';
export * from './mcp-server';
export * from './rest-server';
export * from './security';

function printHelp() {
  console.log(`
Android UIAutomator MCP & Automation CLI

Usage:
  android-uiautomator-mcp [options]

Commands & Flags:
  --devices              List connected Android devices and states
  --mirror               Launch desktop scrcpy mirror window
  --stop-mirror          Stop active scrcpy mirror window
  --screenshot           Capture current screen to tmp/screenshots/
  --ui                   Dump native UIAutomator hierarchy and print interactive elements
  --tap=X,Y              Tap coordinates X,Y
  --swipe=X1,Y1,X2,Y2    Swipe between coordinates (optional ,durationMs)
  --type="text"          Type text into focused field
  --key=KEY              Send keyevent (HOME, BACK, ENTER, APP_SWITCH, POWER)
  --open=PKG             Launch Android app by package name
  --record=FILE.mp4      Record scrcpy session into tmp/recordings/FILE.mp4
  --mcp                  Start Model Context Protocol (MCP) stdio server
  --rest                 Start localhost REST API & web console (default port 2026)
  --port=NUM             Set REST server port (default: 2026)
  --device=ID            Target specific ADB device serial
  --help                 Show this help message
  `);
}

function getArgValue(prefix: string): string | null {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  if (!arg) return null;
  const parts = arg.split('=');
  return parts.slice(1).join('=');
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  const deviceId = getArgValue('--device') || undefined;

  if (args.includes('--mcp')) {
    const { runMcpServer } = await import('./mcp-server');
    await runMcpServer();
    return;
  }

  if (args.includes('--rest') || args.includes('--web')) {
    const portStr = getArgValue('--port');
    const port = portStr ? parseInt(portStr, 10) : 2026;
    const { startRestServer } = await import('./rest-server');
    startRestServer(port);
    return;
  }

  if (args.includes('--devices')) {
    const devices = await listDevices();
    if (devices.length === 0) {
      console.log('No devices found. Ensure USB debugging is enabled.');
    } else {
      console.table(devices);
    }
    return;
  }

  if (args.includes('--stop-mirror')) {
    const stopped = await stopMirror();
    console.log(stopped ? 'Mirror stopped.' : 'No active mirror running.');
    return;
  }

  if (args.includes('--mirror')) {
    const recordPath = getArgValue('--record') || undefined;
    const result = await startMirror({ deviceId, recordPath });
    console.log(result.message);
    return;
  }

  if (args.includes('--screenshot')) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(process.cwd(), 'tmp', 'screenshots', `screenshot-${timestamp}.png`);
    await saveScreenshot(dest, deviceId);
    console.log(`Screenshot saved to: ${dest}`);
    return;
  }

  if (args.includes('--ui')) {
    const elements = await getInteractiveElementsSummary(deviceId);
    console.log(`Found ${elements.length} interactive UI elements:`);
    console.table(
      elements.map((el) => ({
        Text: el.text || el.contentDesc || '-',
        Clickable: el.clickable,
        Center: `(${el.center.x}, ${el.center.y})`,
        ResourceId: el.resourceId || '-',
      })),
    );
    return;
  }

  const tapVal = getArgValue('--tap');
  if (tapVal) {
    const [xStr, yStr] = tapVal.split(',');
    const x = parseInt(xStr, 10);
    const y = parseInt(yStr, 10);
    if (isNaN(x) || isNaN(y)) {
      console.error('Invalid coordinates. Use --tap=X,Y');
      process.exitCode = 1;
      return;
    }
    await tap({ x, y, deviceId });
    console.log(`Tapped (${x}, ${y}).`);
    return;
  }

  const swipeVal = getArgValue('--swipe');
  if (swipeVal) {
    const parts = swipeVal.split(',').map((p) => parseInt(p, 10));
    if (parts.length < 4 || parts.slice(0, 4).some(isNaN)) {
      console.error('Invalid format. Use --swipe=X1,Y1,X2,Y2[,durationMs]');
      process.exitCode = 1;
      return;
    }
    const [x1, y1, x2, y2, durationMs] = parts;
    await swipe({ x1, y1, x2, y2, durationMs: durationMs || 300, deviceId });
    console.log(`Swiped (${x1},${y1}) -> (${x2},${y2}).`);
    return;
  }

  const textVal = getArgValue('--type');
  if (textVal !== null) {
    await inputText({ text: textVal, deviceId });
    console.log('Text sent.');
    return;
  }

  const keyVal = getArgValue('--key');
  if (keyVal) {
    const res = await pressKey({ key: keyVal, deviceId });
    console.log(`Key sent (KeyCode: ${res.keyCode}).`);
    return;
  }

  const openVal = getArgValue('--open');
  if (openVal) {
    const res = await openApp({ packageName: openVal, deviceId });
    console.log('App launched:', res.output || 'OK');
    return;
  }

  printHelp();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[android-uiautomator-mcp] Fatal error:', err.message);
    process.exitCode = 1;
  });
}
