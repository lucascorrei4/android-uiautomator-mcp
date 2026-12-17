import fs from 'node:fs';
import path from 'node:path';
import { execAdb, execAdbBuffer } from './device-controller';
import type { UiNode } from './schema';

export async function takeScreenshot(deviceId?: string): Promise<Buffer> {
  return execAdbBuffer(['exec-out', 'screencap', '-p'], deviceId);
}

export async function saveScreenshot(destPath: string, deviceId?: string): Promise<string> {
  const dir = path.dirname(destPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const buffer = await takeScreenshot(deviceId);
  fs.writeFileSync(destPath, buffer);
  return destPath;
}

export async function takeScreenshotBase64(
  deviceId?: string,
): Promise<{ mimeType: string; base64: string }> {
  const buffer = await takeScreenshot(deviceId);
  return {
    mimeType: 'image/png',
    base64: buffer.toString('base64'),
  };
}

export async function getRawUiDump(deviceId?: string): Promise<string> {
  await execAdb(['shell', 'uiautomator', 'dump', '/sdcard/uiautomator_window_dump.xml'], deviceId);
  const { stdout } = await execAdb(['shell', 'cat', '/sdcard/uiautomator_window_dump.xml'], deviceId);
  return stdout;
}

function parseBounds(boundsStr?: string): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  centerX: number;
  centerY: number;
} {
  if (!boundsStr) {
    return { x1: 0, y1: 0, x2: 0, y2: 0, centerX: 0, centerY: 0 };
  }
  const match = boundsStr.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  if (!match) {
    return { x1: 0, y1: 0, x2: 0, y2: 0, centerX: 0, centerY: 0 };
  }
  const x1 = parseInt(match[1], 10);
  const y1 = parseInt(match[2], 10);
  const x2 = parseInt(match[3], 10);
  const y2 = parseInt(match[4], 10);
  return {
    x1,
    y1,
    x2,
    y2,
    centerX: Math.round((x1 + x2) / 2),
    centerY: Math.round((y1 + y2) / 2),
  };
}

export async function getUiTree(deviceId?: string): Promise<UiNode[]> {
  const rawXml = await getRawUiDump(deviceId);
  return parseUiHierarchyXml(rawXml);
}

export function parseUiHierarchyXml(xml: string): UiNode[] {
  const nodeRegex = /<node\s+([^>]+?)(\/?>)/g;
  const nodes: UiNode[] = [];
  let match: RegExpExecArray | null;

  while ((match = nodeRegex.exec(xml)) !== null) {
    const attrString = match[1];
    const attrs: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;

    while ((attrMatch = attrRegex.exec(attrString)) !== null) {
      attrs[attrMatch[1]] = attrMatch[2];
    }

    const bounds = parseBounds(attrs.bounds);

    nodes.push({
      tag: 'node',
      text: attrs.text || undefined,
      resourceId: attrs['resource-id'] || undefined,
      contentDesc: attrs['content-desc'] || undefined,
      className: attrs.class || undefined,
      packageName: attrs.package || undefined,
      checkable: attrs.checkable === 'true',
      checked: attrs.checked === 'true',
      clickable: attrs.clickable === 'true',
      enabled: attrs.enabled === 'true',
      focusable: attrs.focusable === 'true',
      focused: attrs.focused === 'true',
      scrollable: attrs.scrollable === 'true',
      longClickable: attrs['long-clickable'] === 'true',
      password: attrs.password === 'true',
      selected: attrs.selected === 'true',
      bounds,
      children: [],
    });
  }

  return nodes;
}

export async function getInteractiveElementsSummary(deviceId?: string): Promise<
  Array<{
    text?: string;
    contentDesc?: string;
    resourceId?: string;
    clickable: boolean;
    center: { x: number; y: number };
    bounds: string;
  }>
> {
  const allNodes = await getUiTree(deviceId);
  const result: Array<{
    text?: string;
    contentDesc?: string;
    resourceId?: string;
    clickable: boolean;
    center: { x: number; y: number };
    bounds: string;
  }> = [];

  for (const node of allNodes) {
    const hasText = Boolean(node.text && node.text.trim().length > 0);
    const hasDesc = Boolean(node.contentDesc && node.contentDesc.trim().length > 0);
    const isActionable = node.clickable || node.checkable || node.scrollable;
    const hasArea = node.bounds.x2 > node.bounds.x1 && node.bounds.y2 > node.bounds.y1;

    if (hasArea && (hasText || hasDesc || isActionable)) {
      result.push({
        text: node.text,
        contentDesc: node.contentDesc,
        resourceId: node.resourceId ? node.resourceId.split('/').pop() : undefined,
        clickable: Boolean(node.clickable),
        center: { x: node.bounds.centerX, y: node.bounds.centerY },
        bounds: `[${node.bounds.x1},${node.bounds.y1}][${node.bounds.x2},${node.bounds.y2}]`,
      });
    }
  }

  return result;
}

export async function findCoordinatesByText(
  searchText: string,
  deviceId?: string,
): Promise<{ x: number; y: number; text: string } | null> {
  const elements = await getInteractiveElementsSummary(deviceId);
  const lower = searchText.toLowerCase();

  const found = elements.find(
    (el) =>
      (el.text && el.text.toLowerCase().includes(lower)) ||
      (el.contentDesc && el.contentDesc.toLowerCase().includes(lower)),
  );

  if (found) {
    return {
      x: found.center.x,
      y: found.center.y,
      text: found.text || found.contentDesc || searchText,
    };
  }
  return null;
}
