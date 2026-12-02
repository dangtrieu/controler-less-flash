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

// Verified ROBOBLOQ / AsiaHorse Umbra V2 (1A86:FE04 / 1A86:FE05) HID Protocol Constants
export const UMBRA_NATIVE_HEADER_0 = 0x52;
export const UMBRA_NATIVE_HEADER_1 = 0x42;
export const UMBRA_DIRECT_RGB_HEADER = 0x88;
export const UMBRA_LEDS_PER_PACKET = 20;
export const UMBRA_TARGET_WRITES_PER_SEC = 330;

export const UMBRA_CMD_INFO = [0x00] as const;
export const UMBRA_CMD_TOPOLOGY = [0x01, 0xFF] as const;
export const UMBRA_CMD_LIGHTS_OFF = [0x06] as const;
export const UMBRA_CMD_AUTO_DETECT_LEDS = [0x07] as const;
export const UMBRA_CMD_PASSTHROUGH_ON = [0x08, 0x00] as const;
export const UMBRA_CMD_PASSTHROUGH_OFF = [0x08, 0x01] as const;
export const UMBRA_CMD_SOFTWARE_CONTROL = [0xFD, 0x01] as const;

export interface UmbraHubInfo {
  modelCode: number;
  firmwareVersion: string;
  fixedMode: boolean;
  selfCheckEnabled: boolean;
}

export interface UmbraTopologyRecord {
  portId: number; // 1..10
  ledCount: number;
  field1: number;
  field2: number;
  field4: number;
}

export type ChannelOrder = 'GRB' | 'RGB';
export type PortRoutingMode = 'Sync' | 'Async' | 'Merge';
export const ALL_EFFECT_TYPES = [
  'Static',
  'Rainbow',
  'Wave',
  'Breathing',
  'Meteor',
  'TheaterChase',
  'Scanner',
  'Sparkle',
  'Fire',
  'MusicSync',
  'ScreenSync',
  'TempSync',
] as const;

export type EffectType = (typeof ALL_EFFECT_TYPES)[number];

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
  reversed?: boolean; // Flip LED animation direction on this port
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
  payload: Uint8Array<ArrayBuffer>; // Strictly 64 bytes (index 0..63)
  fullReportBytes: Uint8Array<ArrayBuffer>; // Strictly 65 bytes (index 0 = Report ID, 1..64 = Payload)
  hexPreview: string;
  safeHeaderValid: boolean;
  packetIndex?: number; // 1-based index for 0x88 Direct RGB packets
  packetCount?: number; // Total packets in Direct RGB frame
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

/**
 * 8-bit additive checksum used by ROBOBLOQ / AsiaHorse Umbra V2 (52 42 native & 0x88 Direct RGB).
 */
export function computeAdditiveChecksum(bytes: ArrayLike<number>, length = bytes.length): number {
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum = (sum + (bytes[i] & 0xff)) & 0xff;
  }
  return sum;
}

/**
 * Builds a 64-byte ROBOBLOQ / AsiaHorse Umbra native command payload:
 *   52 42 [len] 00 [body...] [additive checksum] [0x00 padding...]
 */
export function buildUmbraNativePacket(
  body: readonly number[],
  reportId = 0x00,
  channelOrder: ChannelOrder = 'RGB'
): PacketDiagnostic {
  const payload = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE));
  payload[0] = UMBRA_NATIVE_HEADER_0;
  payload[1] = UMBRA_NATIVE_HEADER_1;
  payload[2] = (body.length + 5) & 0xff;
  payload[3] = 0x00;
  for (let i = 0; i < body.length && 4 + i < CH55X_PAYLOAD_SIZE - 1; i++) {
    payload[4 + i] = body[i] & 0xff;
  }
  const sumPos = Math.min(CH55X_PAYLOAD_SIZE - 1, 4 + body.length);
  payload[sumPos] = computeAdditiveChecksum(payload, sumPos);

  const fullReportBytes = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE + 1));
  fullReportBytes[0] = reportId & 0xff;
  fullReportBytes.set(payload, 1);

  const hexPreview = Array.from(fullReportBytes.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');

  return {
    reportId,
    portId: 0,
    channelOrder,
    payload,
    fullReportBytes,
    hexPreview,
    safeHeaderValid: payload.byteLength === CH55X_PAYLOAD_SIZE && fullReportBytes.byteLength === 65,
  };
}

function findUmbraResponseOffset(data: Uint8Array, cmdPrefix: readonly number[]): number {
  for (let start = 0; start + 4 + cmdPrefix.length <= data.length; start++) {
    if (data[start] !== UMBRA_NATIVE_HEADER_0 || data[start + 1] !== UMBRA_NATIVE_HEADER_1) {
      continue;
    }
    let match = true;
    for (let i = 0; i < cmdPrefix.length; i++) {
      if ((data[start + 4 + i] & 0xff) !== (cmdPrefix[i] & 0xff)) {
        match = false;
        break;
      }
    }
    if (match) return start;
  }
  return -1;
}

/**
 * Parses a ROBOBLOQ / AsiaHorse Umbra V2 Status (0x00) reply frame.
 */
export function parseUmbraInfoReply(data: Uint8Array): UmbraHubInfo | null {
  const start = findUmbraResponseOffset(data, UMBRA_CMD_INFO);
  if (start < 0 || start + 26 > data.length) {
    return null;
  }

  const checksumOffset = start + 25;
  const expectedSum = computeAdditiveChecksum(data.subarray(start, checksumOffset));
  if (expectedSum !== (data[checksumOffset] & 0xff)) {
    return null;
  }

  const modelCode =
    ((data[start + 5] & 0xff) << 24) |
    ((data[start + 6] & 0xff) << 16) |
    ((data[start + 7] & 0xff) << 8) |
    (data[start + 8] & 0xff);
  const firmwareVersion = `${data[start + 17]}.${data[start + 18]}.${data[start + 19]}`;
  const fixedMode = data[start + 23] === 0x01;
  const selfCheckEnabled = data[start + 24] === 0xff;

  return {
    modelCode: modelCode >>> 0,
    firmwareVersion,
    fixedMode,
    selfCheckEnabled,
  };
}

/**
 * Parses a ROBOBLOQ / AsiaHorse Umbra V2 Port Topology (0x01 0xFF) reply frame (10 records x 5 bytes).
 */
export function parseUmbraTopologyReply(data: Uint8Array): UmbraTopologyRecord[] | null {
  const start = findUmbraResponseOffset(data, UMBRA_CMD_TOPOLOGY);
  const recordsStart = start + 6;
  const recordsEnd = recordsStart + 10 * 5;
  if (start < 0 || recordsEnd > data.length) {
    return null;
  }

  const records = new Array<UmbraTopologyRecord | null>(10).fill(null);
  for (let i = 0; i < 10; i++) {
    const off = recordsStart + i * 5;
    const ledCount = data[off] & 0xff;
    const field1 = data[off + 1] & 0xff;
    const field2 = data[off + 2] & 0xff;
    const index = data[off + 3] & 0xff;
    const field4 = data[off + 4] & 0xff;
    if (index >= 10 || records[index] !== null) {
      return null;
    }
    records[index] = {
      portId: index + 1,
      ledCount,
      field1,
      field2,
      field4,
    };
  }

  return records.every((r) => r !== null) ? (records as UmbraTopologyRecord[]) : null;
}

/**
 * Builds the 1-based 0x88 Direct RGB streaming packets for ROBOBLOQ / AsiaHorse Umbra V2:
 *   88 [packetCount] [packetIndex 1..N] [20 x (c0, c1, c2)] [additive checksum]
 * Every active/populated port reserves its ledCount slots in Port 01 -> Port 10 order.
 */
export function buildUmbraDirectRgbPackets(params: {
  ports: PortConfig[];
  portFrames: Record<number, RGBColor[]>;
  channelOrder: ChannelOrder;
  brightnessPercent: number;
  unlockFullPower: boolean;
  reportId?: number;
  forceZeroAll?: boolean;
}): PacketDiagnostic[] {
  const reportId = params.reportId ?? 0x00;
  const orderedPorts = [...params.ports].sort((a, b) => a.portId - b.portId);

  const flatColors: RGBColor[] = [];
  for (const port of orderedPorts) {
    if (port.ledCount <= 0) continue;
    const frameColors = params.portFrames[port.portId] || [];
    for (let i = 0; i < port.ledCount; i++) {
      if (params.forceZeroAll || !port.enabled || params.brightnessPercent <= 0) {
        flatColors.push({ r: 0, g: 0, b: 0 });
      } else {
        const raw = frameColors.length > 0 ? frameColors[i % frameColors.length] : { r: 0, g: 0, b: 0 };
        flatColors.push(
          applyBrightnessScale(raw, params.brightnessPercent, params.unlockFullPower)
        );
      }
    }
  }

  if (flatColors.length === 0) {
    return [];
  }

  const packetCount = Math.ceil(flatColors.length / UMBRA_LEDS_PER_PACKET);
  const packets: PacketDiagnostic[] = [];

  for (let p = 0; p < packetCount; p++) {
    const packetIndex = p + 1; // Strictly 1-based; index 0 drops CH55x off USB bus
    const payload = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE));
    payload[0] = UMBRA_DIRECT_RGB_HEADER;
    payload[1] = packetCount & 0xff;
    payload[2] = packetIndex & 0xff;

    for (let ledIdx = 0; ledIdx < UMBRA_LEDS_PER_PACKET; ledIdx++) {
      const color = flatColors[p * UMBRA_LEDS_PER_PACKET + ledIdx] ?? { r: 0, g: 0, b: 0 };
      const [c0, c1, c2] = encodeColorChannels(color, params.channelOrder);
      const off = 3 + ledIdx * 3;
      payload[off] = c0;
      payload[off + 1] = c1;
      payload[off + 2] = c2;
    }

    payload[63] = computeAdditiveChecksum(payload, 63);

    const fullReportBytes = new Uint8Array(new ArrayBuffer(CH55X_PAYLOAD_SIZE + 1));
    fullReportBytes[0] = reportId & 0xff;
    fullReportBytes.set(payload, 1);

    const hexPreview = Array.from(fullReportBytes.slice(0, 16))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');

    packets.push({
      reportId,
      portId: 1,
      channelOrder: params.channelOrder,
      payload,
      fullReportBytes,
      hexPreview,
      safeHeaderValid: payload.byteLength === CH55X_PAYLOAD_SIZE && fullReportBytes.byteLength === 65,
      packetIndex,
      packetCount,
    });
  }

  return packets;
}
