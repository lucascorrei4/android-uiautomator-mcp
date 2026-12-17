import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  getScreenSize,
  inputText,
  listDevices,
  openApp,
  pressKey,
  pushFile,
  swipe,
  tap,
} from './device-controller';
import { isMirrorRunning, startMirror, stopMirror } from './mirror';
import {
  findCoordinatesByText,
  getInteractiveElementsSummary,
  takeScreenshotBase64,
} from './screen-reader';

export function createMcpServer() {
  const server = new Server(
    { name: 'android-uiautomator-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'android_list_devices',
        description: 'List all Android devices connected via USB or Wi-Fi (ADB) and their states.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'android_mirror_start',
        description:
          'Launch a low-latency scrcpy mirror window on the host desktop with optional recording.',
        inputSchema: {
          type: 'object',
          properties: {
            deviceId: { type: 'string', description: 'Device ID (optional when only one is attached).' },
            recordPath: { type: 'string', description: 'Relative .mp4/.mkv filename inside tmp/recordings/.' },
            stayAwake: { type: 'boolean', description: 'Keep device screen awake (default: true).' },
            fullscreen: { type: 'boolean', description: 'Open mirror in fullscreen mode (default: false).' },
          },
        },
      },
      {
        name: 'android_mirror_stop',
        description: 'Stop the active scrcpy mirror process.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'android_screenshot',
        description: 'Capture the current Android screen and return a base64 PNG image.',
        inputSchema: {
          type: 'object',
          properties: { deviceId: { type: 'string', description: 'Target device ID.' } },
        },
      },
      {
        name: 'android_get_ui_tree',
        description:
          'Dump the native UIAutomator accessibility XML hierarchy and return interactive elements with calculated center coordinates.',
        inputSchema: {
          type: 'object',
          properties: { deviceId: { type: 'string', description: 'Target device ID.' } },
        },
      },
      {
        name: 'android_tap',
        description: 'Tap on the Android screen at exact X, Y pixel coordinates.',
        inputSchema: {
          type: 'object',
          required: ['x', 'y'],
          properties: {
            x: { type: 'number', description: 'X coordinate in pixels.' },
            y: { type: 'number', description: 'Y coordinate in pixels.' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_tap_by_text',
        description:
          'Find a UI button or element by visible text or content-desc in the UIAutomator tree and tap its center.',
        inputSchema: {
          type: 'object',
          required: ['text'],
          properties: {
            text: { type: 'string', description: 'Exact or partial text/content-desc to tap.' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_swipe',
        description: 'Perform a swipe/scroll gesture between two screen coordinates.',
        inputSchema: {
          type: 'object',
          required: ['x1', 'y1', 'x2', 'y2'],
          properties: {
            x1: { type: 'number', description: 'Start X.' },
            y1: { type: 'number', description: 'Start Y.' },
            x2: { type: 'number', description: 'End X.' },
            y2: { type: 'number', description: 'End Y.' },
            durationMs: { type: 'number', description: 'Duration in ms (default: 300).' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_input_text',
        description: 'Type text into the currently focused Android input field (shell-escaped).',
        inputSchema: {
          type: 'object',
          required: ['text'],
          properties: {
            text: { type: 'string', description: 'Text to type.' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_press_key',
        description: 'Send a hardware/virtual keyevent (HOME, BACK, ENTER, APP_SWITCH, POWER, or numeric keycode).',
        inputSchema: {
          type: 'object',
          required: ['key'],
          properties: {
            key: { type: 'string', description: 'Key name or numeric keycode.' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_open_app',
        description: 'Launch an Android app by package name (and optional activity name).',
        inputSchema: {
          type: 'object',
          required: ['packageName'],
          properties: {
            packageName: { type: 'string', description: 'Android package name (e.g. com.android.settings).' },
            activityName: { type: 'string', description: 'Optional specific activity name.' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
      {
        name: 'android_push_file',
        description: 'Push a local file onto Android device storage.',
        inputSchema: {
          type: 'object',
          required: ['localPath', 'remotePath'],
          properties: {
            localPath: { type: 'string', description: 'Absolute local file path.' },
            remotePath: { type: 'string', description: 'Target path on Android (e.g. /sdcard/Pictures/img.jpg).' },
            deviceId: { type: 'string', description: 'Target device ID.' },
          },
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;

    try {
      switch (name) {
        case 'android_list_devices': {
          const devices = await listDevices();
          return {
            content: [{ type: 'text', text: JSON.stringify({ devices, count: devices.length }, null, 2) }],
          };
        }

        case 'android_mirror_start': {
          const res = await startMirror({
            deviceId: args.deviceId as string | undefined,
            recordPath: args.recordPath as string | undefined,
            stayAwake: args.stayAwake !== false,
            fullscreen: Boolean(args.fullscreen),
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_mirror_stop': {
          const stopped = await stopMirror();
          return {
            content: [{ type: 'text', text: JSON.stringify({ stopped, running: isMirrorRunning() }, null, 2) }],
          };
        }

        case 'android_screenshot': {
          const { base64, mimeType } = await takeScreenshotBase64(args.deviceId as string | undefined);
          return {
            content: [
              { type: 'image', data: base64, mimeType },
              { type: 'text', text: 'Screenshot captured.' },
            ],
          };
        }

        case 'android_get_ui_tree': {
          const elements = await getInteractiveElementsSummary(args.deviceId as string | undefined);
          const size = await getScreenSize(args.deviceId as string | undefined);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ screenSize: size, elementCount: elements.length, elements }, null, 2),
              },
            ],
          };
        }

        case 'android_tap': {
          const res = await tap({
            x: Number(args.x),
            y: Number(args.y),
            deviceId: args.deviceId as string | undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_tap_by_text': {
          const found = await findCoordinatesByText(
            args.text as string,
            args.deviceId as string | undefined,
          );
          if (!found) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Element matching "${args.text}" was not found on the current screen.`,
                },
              ],
            };
          }
          await tap({ x: found.x, y: found.y, deviceId: args.deviceId as string | undefined });
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  { success: true, clickedText: found.text, coordinates: { x: found.x, y: found.y } },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        case 'android_swipe': {
          const res = await swipe({
            x1: Number(args.x1),
            y1: Number(args.y1),
            x2: Number(args.x2),
            y2: Number(args.y2),
            durationMs: args.durationMs ? Number(args.durationMs) : 300,
            deviceId: args.deviceId as string | undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_input_text': {
          const res = await inputText({
            text: String(args.text),
            deviceId: args.deviceId as string | undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_press_key': {
          const res = await pressKey({
            key: args.key as string | number,
            deviceId: args.deviceId as string | undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_open_app': {
          const res = await openApp({
            packageName: String(args.packageName),
            activityName: args.activityName as string | undefined,
            deviceId: args.deviceId as string | undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        case 'android_push_file': {
          const res = await pushFile(
            String(args.localPath),
            String(args.remotePath),
            args.deviceId as string | undefined,
          );
          return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
        }

        default:
          return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
      }
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error executing ${name}: ${err.message}` }],
      };
    }
  });

  return server;
}

export async function runMcpServer() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[android-uiautomator-mcp] Connected via stdio.');
}
