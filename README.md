# android-uiautomator-mcp

![CI](https://img.shields.io/github/actions/workflow/status/lucascorrei4/android-uiautomator-mcp/ci.yml?branch=main&label=CI)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6.svg)
![MCP](https://img.shields.io/badge/MCP-1.24-6E56CF.svg)

**Deterministic Android automation via Model Context Protocol (MCP), localhost REST API + Web Console, and CLI.**

Instead of burning vision tokens on pixel-guessing screenshots at every step, `android-uiautomator-mcp` dumps the native **Android UIAutomator accessibility XML hierarchy**, resolves exact interactive bounds and center coordinates, and executes shell-sanitized ADB / `scrcpy` actions.

## Why Deterministic UIAutomator Beats Pixel-Guessing

- **Zero Coordinate Drift**: Taps target the live `bounds="[x1,y1][x2,y2]"` center computed from `uiautomator dump`.
- **10x Lower Token Overhead**: Agents inspect compact `{ text, contentDesc, resourceId, clickable, center }` JSON instead of parsing full-resolution PNGs on every turn (screenshots remain available via `android_screenshot` when visual verification is needed).
- **Security Hardening Built In**: Strict regex validation for ADB device IDs and Android package/activity names, shell-escaped `input text`, path-traversal protection for `scrcpy` recordings, localhost-only binding (`127.0.0.1`), and constant-time `x-mirror-secret` auth on the REST API.

## Architecture

```mermaid
flowchart LR
  A["AI Agent (Claude / Cursor)"] -->|stdio MCP| B["android-uiautomator-mcp"]
  C["Browser Web Console / Scripts"] -->|HTTP + x-mirror-secret| B
  B -->|uiautomator dump XML| D["Android Device (USB / Wi-Fi ADB)"]
  B -->|input tap / swipe / text / am start| D
  B -->|live mirror & recording| E["scrcpy"]
```

## Quickstart

### Prerequisites
- Node.js >= 20
- Android SDK `adb` (and `scrcpy` for live desktop mirroring) on `PATH` or installed via WinGet
- USB Debugging enabled on your Android device

### Install & Build

```bash
npm install
npm run build
```

### Run as an MCP Server (Claude Desktop / Cursor)

```json
{
  "mcpServers": {
    "android-uiautomator": {
      "command": "node",
      "args": ["/ABS/PATH/TO/android-uiautomator-mcp/dist/index.js", "--mcp"]
    }
  }
}
```

### CLI & Local Web Console

```bash
# List connected ADB devices
node dist/index.js --devices

# Dump interactive UIAutomator elements
node dist/index.js --ui

# Tap by exact coordinates or type shell-escaped text
node dist/index.js --tap=540,1860
node dist/index.js --type="Hello Android"

# Start localhost REST API + interactive Web Console (http://127.0.0.1:2026)
node dist/index.js --rest --port=2026
```

## MCP Tool Reference

| Tool | Description |
| --- | --- |
| `android_list_devices` | List connected ADB devices and states. |
| `android_get_ui_tree` | Dump UIAutomator XML and return compact interactive elements + center coordinates. |
| `android_tap_by_text` | Locate an element by visible text or `content-desc` and tap its center. |
| `android_tap` | Tap exact `x, y` pixel coordinates. |
| `android_swipe` | Perform a swipe/scroll gesture between coordinates. |
| `android_input_text` | Type text into the focused input field (shell-escaped). |
| `android_press_key` | Send `HOME`, `BACK`, `ENTER`, `APP_SWITCH`, `POWER`, or numeric keycodes. |
| `android_open_app` | Launch an app by `packageName` (and optional `activityName`). |
| `android_screenshot` | Capture screen as base64 PNG. |
| `android_push_file` | Transfer a local file onto Android storage via `adb push`. |
| `android_mirror_start` / `stop` | Start or stop `scrcpy` window mirroring and optional MP4 recording. |

## Testing

```bash
npm run typecheck
npm test
npm run build
```

## License

MIT License. Copyright (c) 2026 Lucas Correia.
