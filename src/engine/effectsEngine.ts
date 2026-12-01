import {
  ChannelOrder,
  EffectType,
  FanModelPreset,
  FAN_MODEL_LED_COUNTS,
  hexToRgb,
  PortConfig,
  RGBColor,
} from '../hid/asiahorseProtocol';

export interface EngineStateParams {
  effect: EffectType;
  primaryColorHex: string;
  secondaryColorHex: string;
  speed: number; // 1 to 100
  brightnessPercent: number; // 5 to 100
  unlockFullPower: boolean;
  channelOrder: ChannelOrder;
  timestampMs: number;
  audioLevels?: { bass: number; mid: number; treble: number };
  screenZoneColors?: RGBColor[];
  cpuTempCelsius?: number;
  gpuTempCelsius?: number;
}

/**
 * Generates the initial 10 ARGB ports matching typical Jonsbo ZA-120 & ZA-360 chassis builds
 * connected to ASIAHORSE UMBRA ARGB & PWM HUB (Port 01 to Port 10).
 */
export function createDefaultPorts(): PortConfig[] {
  const presets: Array<{
    name: string;
    model: FanModelPreset;
    enabled: boolean;
    color: string;
  }> = [
    { name: 'Bottom Intake Trio', model: 'Jonsbo ZA-360', enabled: true, color: '#00F5D4' },
    { name: 'Top Radiator AIO', model: 'Jonsbo ZA-360', enabled: true, color: '#38BDF8' },
    { name: 'Side Intake Trio', model: 'Jonsbo ZA-360', enabled: true, color: '#818CF8' },
    { name: 'Rear Exhaust Fan', model: 'Jonsbo ZA-120', enabled: true, color: '#F43F5E' },
    { name: 'CPU Block Halo', model: 'Jonsbo ZA-120', enabled: true, color: '#F59E0B' },
    { name: 'GPU Support Bracket', model: 'ARGB Strip', enabled: true, color: '#10B981' },
    { name: 'Front Chassis Diffuser', model: 'ARGB Strip', enabled: false, color: '#06B6D4' },
    { name: 'PSU Shroud Accent', model: 'Jonsbo ZA-120', enabled: false, color: '#A855F7' },
    { name: 'Motherboard Backplate', model: 'ARGB Strip', enabled: false, color: '#EC4899' },
    { name: 'Auxiliary Extension', model: 'Jonsbo ZA-120', enabled: false, color: '#3B82F6' },
  ];

  return presets.map((p, idx) => ({
    portId: idx + 1,
    name: p.name,
    model: p.model,
    ledCount: FAN_MODEL_LED_COUNTS[p.model],
    enabled: p.enabled,
    routingMode: 'Sync',
    customColor: p.color,
  }));
}

/**
 * Converts HSL (h: 0-360, s: 0-100, l: 0-100) to RGBColor (0-255).
 */
export function hslToRgb(h: number, s: number, l: number): RGBColor {
  const normH = ((h % 360) + 360) % 360;
  const normS = Math.max(0, Math.min(100, s)) / 100;
  const normL = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * normL - 1)) * normS;
  const x = c * (1 - Math.abs(((normH / 60) % 2) - 1));
  const m = normL - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (normH < 60) {
    rPrime = c;
    gPrime = x;
  } else if (normH < 120) {
    rPrime = x;
    gPrime = c;
  } else if (normH < 180) {
    gPrime = c;
    bPrime = x;
  } else if (normH < 240) {
    gPrime = x;
    bPrime = c;
  } else if (normH < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }

  return {
    r: Math.round((rPrime + m) * 255),
    g: Math.round((gPrime + m) * 255),
    b: Math.round((bPrime + m) * 255),
  };
}

/**
 * Linearly interpolates between two RGB colors (t in 0..1).
 */
export function lerpColor(a: RGBColor, b: RGBColor, t: number): RGBColor {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    r: Math.round(a.r + (b.r - a.r) * clamped),
    g: Math.round(a.g + (b.g - a.g) * clamped),
    b: Math.round(a.b + (b.b - a.b) * clamped),
  };
}

/**
 * Maps CPU/GPU temperature in Celsius (30°C - 95°C) to a thermal color gradient:
 * - < 50°C: Cool Emerald / Cyan (#10B981 -> #06B6D4)
 * - 50°C - 75°C: Warm Amber / Gold (#F59E0B)
 * - > 75°C: Critical Crimson Alert (#EF4444)
 */
export function temperatureToThermalColor(tempCelsius: number): RGBColor {
  const cool: RGBColor = { r: 16, g: 185, b: 129 }; // #10B981
  const warm: RGBColor = { r: 245, g: 158, b: 11 }; // #F59E0B
  const hot: RGBColor = { r: 239, g: 68, b: 68 };   // #EF4444

  if (tempCelsius <= 45) return cool;
  if (tempCelsius <= 70) {
    const t = (tempCelsius - 45) / 25;
    return lerpColor(cool, warm, t);
  }
  const t = Math.min(1, (tempCelsius - 70) / 20);
  return lerpColor(warm, hot, t);
}

/**
 * Computes per-LED colors for all 10 ports at a given animation timestamp.
 * Supports Sync (all follow global effect), Async (independent phase/override per port),
 * and Merge (treats all enabled ports as one continuous daisy-chained LED canvas).
 */
export function renderAllPortsFrame(
  ports: PortConfig[],
  params: EngineStateParams
): Record<number, RGBColor[]> {
  const result: Record<number, RGBColor[]> = {};
  const primaryRgb = hexToRgb(params.primaryColorHex);
  const secondaryRgb = hexToRgb(params.secondaryColorHex);
  const speedFactor = Math.max(0.15, params.speed / 25);
  const timeSec = (params.timestampMs / 1000) * speedFactor;

  // Calculate total merged LED length for ports in 'Merge' mode
  const mergePorts = ports.filter((p) => p.enabled && p.routingMode === 'Merge');
  const totalMergedLeds = mergePorts.reduce((acc, p) => acc + p.ledCount, 0) || 1;
  let mergedOffset = 0;

  for (const port of ports) {
    const count = Math.max(1, port.ledCount);
    if (!port.enabled) {
      result[port.portId] = Array.from({ length: count }, () => ({ r: 0, g: 0, b: 0 }));
      continue;
    }

    const activeEffect: EffectType =
      port.routingMode === 'Async' && port.effectOverride
        ? port.effectOverride
        : params.effect;

    const baseColor =
      port.routingMode === 'Async' ? hexToRgb(port.customColor) : primaryRgb;

    const portPhaseShift = port.routingMode === 'Async' ? port.portId * 0.65 : 0;
    const leds: RGBColor[] = [];

    for (let i = 0; i < count; i++) {
      const normalizedPos =
        port.routingMode === 'Merge'
          ? (mergedOffset + i) / totalMergedLeds
          : i / count;

      let pixel: RGBColor = baseColor;

      switch (activeEffect) {
        case 'Static': {
          pixel = baseColor;
          break;
        }
        case 'Rainbow': {
          const hue = (normalizedPos * 360 + timeSec * 120 + portPhaseShift * 60) % 360;
          pixel = hslToRgb(hue, 95, 55);
          break;
        }
        case 'Wave': {
          const wave =
            0.5 +
            0.5 * Math.sin(normalizedPos * Math.PI * 2 * 1.5 - timeSec * 3.2 + portPhaseShift);
          pixel = lerpColor(baseColor, secondaryRgb, wave);
          break;
        }
        case 'Breathing': {
          const pulse = 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(timeSec * 2.4 + portPhaseShift));
          pixel = {
            r: Math.round(baseColor.r * pulse),
            g: Math.round(baseColor.g * pulse),
            b: Math.round(baseColor.b * pulse),
          };
          break;
        }
        case 'MusicSync': {
          const audio = params.audioLevels ?? {
            bass: 0.5 + 0.45 * Math.abs(Math.sin(timeSec * 4.2)),
            mid: 0.4 + 0.4 * Math.abs(Math.cos(timeSec * 3.1)),
            treble: 0.3 + 0.5 * Math.abs(Math.sin(timeSec * 6.5)),
          };
          // VU meter bar mapping across LED ring
          const energy =
            normalizedPos < 0.4
              ? audio.bass
              : normalizedPos < 0.75
              ? audio.mid
              : audio.treble;
          const threshold = (i % 16) / 16;
          if (energy >= threshold) {
            pixel = lerpColor(baseColor, secondaryRgb, normalizedPos);
          } else {
            pixel = {
              r: Math.round(baseColor.r * 0.12),
              g: Math.round(baseColor.g * 0.12),
              b: Math.round(baseColor.b * 0.12),
            };
          }
          break;
        }
        case 'ScreenSync': {
          const zones = params.screenZoneColors;
          if (zones && zones.length > 0) {
            const zoneIndex = Math.min(
              zones.length - 1,
              Math.floor(normalizedPos * zones.length)
            );
            pixel = zones[zoneIndex];
          } else {
            // Ambient curtain fallback sweep
            const curtainT = 0.5 + 0.5 * Math.cos(normalizedPos * Math.PI + timeSec * 1.5);
            pixel = lerpColor(primaryRgb, secondaryRgb, curtainT);
          }
          break;
        }
        case 'TempSync': {
          const cpuTemp = params.cpuTempCelsius ?? 52;
          const gpuTemp = params.gpuTempCelsius ?? 61;
          // Port 1..5 reflect CPU thermal zone, Port 6..10 reflect GPU thermal zone
          const targetTemp = port.portId <= 5 ? cpuTemp : gpuTemp;
          const thermalBase = temperatureToThermalColor(targetTemp);
          const ripple = 0.8 + 0.2 * Math.sin(normalizedPos * Math.PI * 2 - timeSec * 2.5);
          pixel = {
            r: Math.round(thermalBase.r * ripple),
            g: Math.round(thermalBase.g * ripple),
            b: Math.round(thermalBase.b * ripple),
          };
          break;
        }
      }

      leds.push(pixel);
    }

    if (port.routingMode === 'Merge') {
      mergedOffset += count;
    }

    result[port.portId] = leds;
  }

  return result;
}
