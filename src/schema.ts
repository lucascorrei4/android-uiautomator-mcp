import { z } from 'zod';

export const DeviceInfoSchema = z.object({
  id: z.string(),
  state: z.enum(['device', 'offline', 'unauthorized', 'recovery', 'no-device', 'unknown']),
  model: z.string().optional(),
  product: z.string().optional(),
  device: z.string().optional(),
});
export type DeviceInfo = z.infer<typeof DeviceInfoSchema>;

export const TapInputSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  deviceId: z.string().optional(),
});
export type TapInput = z.infer<typeof TapInputSchema>;

export const SwipeInputSchema = z.object({
  x1: z.number().int().nonnegative(),
  y1: z.number().int().nonnegative(),
  x2: z.number().int().nonnegative(),
  y2: z.number().int().nonnegative(),
  durationMs: z.number().int().positive().default(300),
  deviceId: z.string().optional(),
});
export type SwipeInput = z.infer<typeof SwipeInputSchema>;

export const TextInputSchema = z.object({
  text: z.string(),
  deviceId: z.string().optional(),
});
export type TextInput = z.infer<typeof TextInputSchema>;

export const KeyInputSchema = z.object({
  key: z.union([z.number().int(), z.string()]),
  deviceId: z.string().optional(),
});
export type KeyInput = z.infer<typeof KeyInputSchema>;

export const AppInputSchema = z.object({
  packageName: z.string(),
  activityName: z.string().optional(),
  deviceId: z.string().optional(),
});
export type AppInput = z.infer<typeof AppInputSchema>;

export const MirrorOptionsSchema = z.object({
  deviceId: z.string().optional(),
  stayAwake: z.boolean().default(true),
  fullscreen: z.boolean().default(false),
  recordPath: z.string().optional(),
  bitRate: z.string().default('8M'),
  maxFps: z.number().int().positive().default(60),
  windowTitle: z.string().default('Android UIAutomator Mirror'),
});
export type MirrorOptions = z.infer<typeof MirrorOptionsSchema>;

export interface UiNode {
  tag: string;
  text?: string;
  resourceId?: string;
  contentDesc?: string;
  className?: string;
  packageName?: string;
  checkable?: boolean;
  checked?: boolean;
  clickable?: boolean;
  enabled?: boolean;
  focusable?: boolean;
  focused?: boolean;
  scrollable?: boolean;
  longClickable?: boolean;
  password?: boolean;
  selected?: boolean;
  bounds: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    centerX: number;
    centerY: number;
  };
  children: UiNode[];
}
