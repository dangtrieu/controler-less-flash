/**
 * ASIAHORSE UMBRA ARGB & PWM HUB (UMBRA V2) - QinHeng CH55x USB HID Protocol
 * Verified Windows PnP Hardware IDs:
 * - USB\VID_1A86&PID_FE04\125 (USB Input Device)
 * - HID\VID_1A86&PID_FE04\9&24D97089&0&0000 (HID-compliant vendor-defined device)
 * VID: 0x1A86 | Primary PID: 0xFE04 | Fallback PID: 0xFE05 | Device String: USBFAN
 */

export const ASIAHORSE_VID = 0x1A86;
export const ASIAHORSE_PID = 0xFE04;
export const ASIAHORSE_PID_FALLBACK = 0xFE05;
export const ASIAHORSE_SUPPORTED_PIDS = [ASIAHORSE_PID, ASIAHORSE_PID_FALLBACK] as const;
export const DEVICE_STRING = 'USBFAN';
export const CH55X_PAYLOAD_SIZE = 64; // 64 bytes payload (65 bytes total with Report ID at byte 0)
export const MAX_HUB_POWER_WATTS = 20.0;
export const SAFE_BRIGHTNESS_CAP = 0.70;

export type ChannelOrder = 'GRB' | 'RGB';
export type PortRoutingMode = 'Sync' | 'Async' | 'Merge';
export type EffectType =
  | 'Static'
  | 'Rainbow'
  | 'Wave'
  | 'Breathing'
  | 'MusicSync'
  | 'ScreenSync'
  | 'TempSync';

export type FanModelPreset = 'Jonsbo ZA-120' | 'Jonsbo ZA-360' | 'ARGB Strip' | 'Custom';

export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface PortConfig {
  portId: number; // 1 to 10
  name: string;
  model: FanModelPreset;
  ledCount: number;
  enabled: boolean;
  routingMode: PortRoutingMode;
  effectOverride?: EffectType;
  customColor: string; // HEX
}

/**
 * Protocol Adapter Configuration allowing exact customization of CH55x header bytes
 * (e.g., from SignalRGB plugin reference or USB packet capture) without rewriting the engine.
 */
export interface Ch55xHeaderAdapterConfig {
  reportId: number;       // Index 0: Report ID (default 0x00)
  magicByte1: number;     // CH55x Index 1: Magic Header byte (default 0x55)
  opcodeByte2: number;    // CH55x Index 2: Command Opcode byte (default 0xA1, Panic/Off 0xA0)
  padByte: number;        // Zero-padding byte for unused tail (0x00)
  appendXorChecksum: boolean; // Whether CH55x Index 64 holds XOR checksum of bytes 1..63
}

export const DEFAULT_CH55X_ADAPTER: Ch55xHeaderAdapterConfig = {
  reportId: 0x00,
  magicByte1: 0x55,
  opcodeByte2: 0xA1,
  padByte: 0x00,
  appendXorChecksum: true,
};

export interface PacketDiagnostic {
  reportId: number;
  portId: number;
  channelOrder: ChannelOrder;
  payload: Uint8Array<ArrayBuffer>; // Strictly 64 bytes (index 0..63 -> CH55x index 1..64)
  fullReportBytes: Uint8Array<ArrayBuffer>; // Strictly 65 bytes (index 0 = Report ID, 1..64 = Payload)
  hexPreview: string;
  safeHeaderValid: boolean;
}

export const FAN_MODEL_LED_COUNTS: Record<FanModelPreset, number> = {
  'Jonsbo ZA-120': 16,
  'Jonsbo ZA-360': 48,
  'ARGB Strip': 24,
  'Custom': 20,
};

/**
 * Converts a 6-character HEX color string (#RRGGBB) to RGB values (0-255).
 */
export function hexToRgb(hex: string): RGBColor {
  const cleaned = hex.replace(/^#/, '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return { r: 255, g: 255, b: 255 };
  }
  const num = parseInt(cleaned, 16);
  return {
    r: (num >> 16) & 0xff,
    g: (num >> 8) & 0xff,
    b: num & 0xff,
  };
}

/**
 * Converts RGB values (0-255) to #RRGGBB uppercase hex string.
 */
export function rgbToHex({ r, g, b }: RGBColor): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Applies brightness scaling (0.00 to 1.00) and enforces the 70% cap unless unlocked.
 */
export function applyBrightnessScale(
  color: RGBColor,
  brightnessPercent: number,
  unlockFullPower: boolean
): RGBColor {
  if (brightnessPercent <= 0) {
    return { r: 0, g: 0, b: 0 };
  }
  const maxAllowedPercent = unlockFullPower ? 100 : SAFE_BRIGHTNESS_CAP * 100;
  const effectivePercent = Math.max(5, Math.min(maxAllowedPercent, brightnessPercent));
  const factor = effectivePercent / 100;
  return {
    r: Math.round(color.r * factor),
    g: Math.round(color.g * factor),
    b: Math.round(color.b * factor),
  };
}

/**
 * Orders a color triple into wire byte order: RGB or WS2812B GRB.
 */
export function encodeColorChannels(color: RGBColor, order: ChannelOrder): [number, number, number] {
  const r = Math.max(0, Math.min(255, Math.round(color.r)));
  const g = Math.max(0, Math.min(255, Math.round(color.g)));
  const b = Math.max(0, Math.min(255, Math.round(color.b)));
  if (order === 'GRB') {
    return [g, r, b];
  }
  return [r, g, b];
}

/**
 * Estimates power draw in Watts for the ASIAHORSE UMBRA V2 10-port ARGB hub (5V rail).
 */
export function estimateHubPowerWatts(
  ports: PortConfig[],
  portColors: Record<number, RGBColor[]>,
  brightnessPercent: number,
  unlockFullPower: boolean
): {
  totalWatts: number;
  currentAmps: number;
  loadPercentage: number;
  isOverloadWarning: boolean;
  activeLeds: number;
} {
  if (brightnessPercent <= 0) {
    return {
      totalWatts: 0.45,
      currentAmps: 0.09,
      loadPercentage: 2,
      isOverloadWarning: false,
      activeLeds: 0,
    };
  }

  const maxAllowedPercent = unlockFullPower ? 100 : SAFE_BRIGHTNESS_CAP * 100;
  const effectiveScale = Math.max(5, Math.min(maxAllowedPercent, brightnessPercent)) / 100;

  let totalWatts = 0.45;
  let activeLeds = 0;
  const wattsPerLedFullWhite = 0.088;

  for (const port of ports) {
    if (!port.enabled || port.ledCount <= 0) continue;
    activeLeds += port.ledCount;
    const leds = portColors[port.portId] || [];
    if (leds.length === 0) {
      const rgb = hexToRgb(port.customColor);
      const intensity = (rgb.r + rgb.g + rgb.b) / (255 * 3);
      totalWatts += port.ledCount * wattsPerLedFullWhite * intensity * effectiveScale;
    } else {
      let portSum = 0;
      for (let i = 0; i < port.ledCount; i++) {
        const c = leds[i % leds.length];
        const intensity = (c.r + c.g + c.b) / (255 * 3);
        portSum += wattsPerLedFullWhite * intensity * effectiveScale;
      }
      totalWatts += portSum;
    }
  }

  const roundedWatts = Math.round(totalWatts * 100) / 100;
  const currentAmps = Math.round((roundedWatts / 5.0) * 100) / 100;
  const loadPercentage = Math.min(100, Math.round((roundedWatts / MAX_HUB_POWER_WATTS) * 100));

  return {
    totalWatts: roundedWatts,
    currentAmps,
    loadPercentage,
    isOverloadWarning: roundedWatts >= 16.5 || (unlockFullPower && brightnessPercent > 70),
    activeLeds,
  };
}

/**
 * Builds a strict 64-byte USB HID payload (65 bytes with Report ID at byte 0) for the QinHeng CH55x MCU.
 * Ensures 0x00 padding for any unused bytes so CH55x never receives a truncated packet.
 */
export function buildCh55xHidPacket(params: {
  reportId?: number;
  portId: number;
  ledCount: number;
  channelOrder: ChannelOrder;
  brightnessPercent: number;
  unlockFullPower: boolean;
  ledColors: RGBColor[];
  adapter?: Partial<Ch55xHeaderAdapterConfig>;
}): PacketDiagnostic {
  const adapter: Ch55xHeaderAdapterConfig = {
    ...DEFAULT_CH55X_ADAPTER,
    ...params.adapter,
  };
  const reportId = params.reportId ?? adapter.reportId;
  const payload = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE));
  payload.fill(adapter.padByte & 0xff);

  const isBlackout = params.brightnessPercent <= 0;
  const maxAllowedPercent = params.unlockFullPower ? 100 : SAFE_BRIGHTNESS_CAP * 100;
  const effectivePercent = isBlackout
    ? 0
    : Math.max(5, Math.min(maxAllowedPercent, params.brightnessPercent));
  const brightnessByte = Math.round((effectivePercent / 100) * 255);

  // CH55x 1-based indexing mapped into 0-based Uint8Array payload:
  payload[0] = adapter.magicByte1 & 0xff; // CH55x Byte 1: Safe Frame Header
  payload[1] = adapter.opcodeByte2 & 0xff; // CH55x Byte 2: ARGB Stream Opcode
  payload[2] = Math.max(1, Math.min(10, params.portId)); // CH55x Byte 3: Port 01 - 10
  payload[3] = Math.max(1, Math.min(120, params.ledCount)); // CH55x Byte 4: LED count
  payload[4] = params.channelOrder === 'GRB' ? 0x01 : 0x02; // CH55x Byte 5: GRB vs RGB flag
  payload[5] = brightnessByte; // CH55x Byte 6: Hardware brightness register

  const maxLedsInFrame = 19;
  const sourceColors =
    params.ledColors.length > 0 ? params.ledColors : [{ r: 0, g: 0, b: 0 }];

  for (let i = 0; i < maxLedsInFrame; i++) {
    const rawColor = isBlackout
      ? { r: 0, g: 0, b: 0 }
      : sourceColors[i % sourceColors.length];
    const scaled = isBlackout
      ? { r: 0, g: 0, b: 0 }
      : applyBrightnessScale(rawColor, effectivePercent, params.unlockFullPower);
    const [c0, c1, c2] = encodeColorChannels(scaled, params.channelOrder);
    const offset = 6 + i * 3;
    payload[offset] = c0;
    payload[offset + 1] = c1;
    payload[offset + 2] = c2;
  }

  // CH55x Byte 64 (payload[63]): XOR Checksum or 0x00 pad
  if (adapter.appendXorChecksum) {
    let xorChecksum = 0;
    for (let i = 0; i < 63; i++) {
      xorChecksum ^= payload[i];
    }
    payload[63] = xorChecksum & 0xff;
  } else {
    payload[63] = adapter.padByte & 0xff;
  }

  const fullReportBytes = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE + 1));
  fullReportBytes[0] = reportId & 0xff;
  fullReportBytes.set(payload, 1);

  const hexPreview = Array.from(fullReportBytes.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');

  const safeHeaderValid =
    payload.byteLength === CH55X_PAYLOAD_SIZE &&
    fullReportBytes.byteLength === 65 &&
    payload[0] !== 0xff &&
    payload[0] !== 0xfe;

  return {
    reportId,
    portId: params.portId,
    channelOrder: params.channelOrder,
    payload,
    fullReportBytes,
    hexPreview,
    safeHeaderValid,
  };
}

/**
 * Builds an immediate Panic / Blackout 64-byte payload that zeroes out all LED channels
 * on the specified port while maintaining valid 64-byte padding so USB does not reset.
 */
export function buildCh55xPanicOffPacket(params: {
  reportId?: number;
  portId: number;
  ledCount: number;
  channelOrder: ChannelOrder;
  adapter?: Partial<Ch55xHeaderAdapterConfig>;
}): PacketDiagnostic {
  return buildCh55xHidPacket({
    reportId: params.reportId,
    portId: params.portId,
    ledCount: params.ledCount,
    channelOrder: params.channelOrder,
    brightnessPercent: 0,
    unlockFullPower: false,
    ledColors: [{ r: 0, g: 0, b: 0 }],
    adapter: params.adapter,
  });
}
