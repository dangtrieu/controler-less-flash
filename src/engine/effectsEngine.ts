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
 * Reorders ports by moving the port matching sourcePortId to the index of targetPortId.
 * Physical hardware portId (1..10) is preserved while visual & sequential/Merge order updates.
 */
export function reorderPortsById(
  ports: PortConfig[],
  sourcePortId: number,
  targetPortId: number
): PortConfig[] {
  if (sourcePortId === targetPortId) return ports;
  const fromIdx = ports.findIndex((p) => p.portId === sourcePortId);
  const toIdx = ports.findIndex((p) => p.portId === targetPortId);
  if (fromIdx < 0 || toIdx < 0) return ports;

  const next = [...ports];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Restores canonical physical port order (Port 01 -> Port 10) without losing port settings.
 */
export function sortPortsByPhysicalId(ports: PortConfig[]): PortConfig[] {
  return [...ports].sort((a, b) => a.portId - b.portId);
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

export function scaleColor(color: RGBColor, factor: number): RGBColor {
  const clamped = Math.max(0, Math.min(1, factor));
  return {
    r: Math.round(color.r * clamped),
    g: Math.round(color.g * clamped),
    b: Math.round(color.b * clamped),
  };
}

function deterministicHash01(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

interface EffectPixelInput {
  effect: EffectType;
  portId: number;
  portLedCount: number;
  ledIndex: number;
  globalLedIndex: number;
  isMerged: boolean;
  fanIndex: number;
  totalSequentialFans: number;
  normalizedPos: number;
  timeSec: number;
  portPhaseShift: number;
  baseColor: RGBColor;
  primaryRgb: RGBColor;
  secondaryRgb: RGBColor;
  params: EngineStateParams;
}

function renderEffectPixel(input: EffectPixelInput): RGBColor {
  const {
    effect,
    portId,
    portLedCount,
    ledIndex,
    globalLedIndex,
    isMerged,
    fanIndex,
    totalSequentialFans,
    normalizedPos,
    timeSec,
    portPhaseShift,
    baseColor,
    primaryRgb,
    secondaryRgb,
    params,
  } = input;

  switch (effect) {
    case 'Static':
      return baseColor;

    case 'Rainbow': {
      const hue = (normalizedPos * 360 + timeSec * 120 + portPhaseShift * 60) % 360;
      return hslToRgb(hue, 95, 55);
    }

    case 'Wave': {
      const wave =
        0.5 +
        0.5 * Math.sin(normalizedPos * Math.PI * 2 * 1.5 - timeSec * 3.2 + portPhaseShift);
      return lerpColor(baseColor, secondaryRgb, wave);
    }

    case 'Breathing': {
      const pulse = 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(timeSec * 2.4 + portPhaseShift));
      return scaleColor(baseColor, pulse);
    }

    case 'Meteor': {
      const tailLen = 0.35;
      const headPos = (((timeSec * 0.65 + portPhaseShift * 0.25) % 1) + 1) % 1;
      const dist = (((headPos - normalizedPos) % 1) + 1) % 1;
      if (dist <= tailLen) {
        const intensity = Math.pow(1 - dist / tailLen, 2.2);
        return scaleColor(lerpColor(secondaryRgb, baseColor, intensity), intensity);
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'TheaterChase': {
      const step = Math.floor(timeSec * 8 + portPhaseShift * 3);
      const phase = (((globalLedIndex - step) % 3) + 3) % 3;
      return phase === 0 ? baseColor : { r: 0, g: 0, b: 0 };
    }

    case 'Scanner': {
      const cycle = (((timeSec * 0.9 + portPhaseShift * 0.4) % 2) + 2) % 2;
      const beamPos = cycle <= 1 ? cycle : 2 - cycle;
      const dist = Math.abs(normalizedPos - beamPos);
      const sigma = 0.085;
      const glow = Math.exp(-(dist * dist) / (2 * sigma * sigma));
      if (glow < 0.05) {
        return { r: 0, g: 0, b: 0 };
      }
      return scaleColor(lerpColor(secondaryRgb, baseColor, glow), glow);
    }

    case 'Sparkle': {
      const tickRate = timeSec * 6;
      const slot = Math.floor(tickRate);
      const decay = 1 - (tickRate - slot) * 0.85;
      const h = deterministicHash01(portId * 131 + ledIndex * 37 + slot * 911);
      if (h > 0.78) {
        return scaleColor(baseColor, decay);
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'Fire': {
      const deepEmber: RGBColor = { r: 110, g: 12, b: 0 };
      const flameOrange: RGBColor = { r: 255, g: 78, b: 0 };
      const brightGold: RGBColor = { r: 255, g: 200, b: 45 };
      const flicker =
        0.5 +
        0.3 * Math.sin(timeSec * 11.3 + normalizedPos * 9.0 + portId * 1.7) +
        0.2 * Math.cos(timeSec * 17.7 - normalizedPos * 14.0 + ledIndex * 0.9);
      const heat = Math.max(
        0.05,
        Math.min(1, (1 - normalizedPos * 0.45) * flicker + 0.25)
      );
      if (heat < 0.55) {
        return lerpColor(deepEmber, flameOrange, heat / 0.55);
      }
      return lerpColor(flameOrange, brightGold, (heat - 0.55) / 0.45);
    }

    case 'BaoDaiGia': {
      // Mix of fast flashing runner + crisp strobe pops; all other LEDs strictly OFF (0,0,0)
      const headPos = (((timeSec * 0.85 + portPhaseShift * 0.3) % 1) + 1) % 1;
      const dist = (((headPos - normalizedPos) % 1) + 1) % 1;
      if (dist <= 0.14) {
        const flashGate = Math.sin(timeSec * 18 + portPhaseShift) > -0.25 ? 1 : 0.25;
        const tailFade = (1 - dist / 0.14) * flashGate;
        return scaleColor(baseColor, Math.max(0.2, tailFade));
      }

      const tickRate = timeSec * 7;
      const slot = Math.floor(tickRate);
      const flashPhase = tickRate - slot;
      if (flashPhase < 0.45) {
        const h = deterministicHash01(portId * 193 + ledIndex * 53 + slot * 733);
        if (h > 0.86) {
          return scaleColor(secondaryRgb, 1 - flashPhase / 0.45);
        }
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'FanRingChase': {
      // Per-fan circular chasing arc (16 LEDs per Jonsbo ZA fan ring)
      const ringSize = !isMerged && portLedCount < 16 ? portLedCount : 16;
      const idxInRing = isMerged ? globalLedIndex % ringSize : ledIndex % ringSize;
      const ringPos = idxInRing / ringSize;
      const headPos = (((timeSec * 1.15 + portPhaseShift * 0.25) % 1) + 1) % 1;
      const dist = (((headPos - ringPos) % 1) + 1) % 1;
      const arcLen = 0.375; // ~6 LEDs chasing arc per 16-LED fan ring
      if (dist <= arcLen) {
        const t = dist / arcLen;
        const arcColor = lerpColor(baseColor, secondaryRgb, t);
        return scaleColor(arcColor, Math.pow(1 - t * 0.85, 1.4));
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'SequentialFanChase': {
      // Runs chasing arc sequentially one fan after another across all fans, then loops back to fan #1
      const totalFans = Math.max(1, totalSequentialFans);
      const progress = (((timeSec * 0.9 + portPhaseShift * 0.5) % totalFans) + totalFans) % totalFans;
      const activeFan = Math.floor(progress);
      if (fanIndex !== activeFan) {
        return { r: 0, g: 0, b: 0 };
      }

      const fanStartLed = Math.floor(ledIndex / 16) * 16;
      const fanRingSize = Math.max(1, Math.min(16, portLedCount - fanStartLed));
      const ringPos = (ledIndex - fanStartLed) / fanRingSize;
      const headPos = progress - activeFan; // 0..1 revolution within the active fan
      const dist = (((headPos - ringPos) % 1) + 1) % 1;
      const arcLen = 0.4;
      if (dist <= arcLen) {
        const t = dist / arcLen;
        const arcColor = lerpColor(baseColor, secondaryRgb, t);
        return scaleColor(arcColor, Math.pow(1 - t * 0.85, 1.3));
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'MusicSync': {
      const audio = params.audioLevels ?? {
        bass: 0.5 + 0.45 * Math.abs(Math.sin(timeSec * 4.2)),
        mid: 0.4 + 0.4 * Math.abs(Math.cos(timeSec * 3.1)),
        treble: 0.3 + 0.5 * Math.abs(Math.sin(timeSec * 6.5)),
      };
      const energy =
        normalizedPos < 0.4
          ? audio.bass
          : normalizedPos < 0.75
          ? audio.mid
          : audio.treble;
      const threshold = (ledIndex % 16) / 16;
      if (energy >= threshold) {
        return lerpColor(baseColor, secondaryRgb, normalizedPos);
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'ScreenSync': {
      const zones = params.screenZoneColors;
      if (zones && zones.length > 0) {
        const zoneIndex = Math.min(
          zones.length - 1,
          Math.floor(normalizedPos * zones.length)
        );
        return zones[zoneIndex];
      }
      const curtainT = 0.5 + 0.5 * Math.cos(normalizedPos * Math.PI + timeSec * 1.5);
      return lerpColor(primaryRgb, secondaryRgb, curtainT);
    }

    case 'TempSync': {
      const cpuTemp = params.cpuTempCelsius ?? 52;
      const gpuTemp = params.gpuTempCelsius ?? 61;
      const targetTemp = portId <= 5 ? cpuTemp : gpuTemp;
      const thermalBase = temperatureToThermalColor(targetTemp);
      const ripple = 0.8 + 0.2 * Math.sin(normalizedPos * Math.PI * 2 - timeSec * 2.5);
      return scaleColor(thermalBase, ripple);
    }
  }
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

  const mergePorts = ports.filter((p) => p.enabled && p.routingMode === 'Merge');
  const totalMergedLeds = mergePorts.reduce((acc, p) => acc + p.ledCount, 0) || 1;
  let mergedOffset = 0;

  const sharedSeqPorts = ports.filter((p) => p.enabled && p.routingMode !== 'Async');
  const totalSharedFans =
    sharedSeqPorts.reduce(
      (acc, p) => acc + Math.max(1, Math.ceil(Math.max(1, p.ledCount) / 16)),
      0
    ) || 1;
  let sharedFanOffset = 0;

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

    const isAsync = port.routingMode === 'Async';
    const portPhaseShift = isAsync ? port.portId * 0.65 : 0;
    const fansInPort = Math.max(1, Math.ceil(count / 16));
    const leds: RGBColor[] = [];

    for (let i = 0; i < count; i++) {
      const isMerged = port.routingMode === 'Merge';
      const normalizedPos = isMerged
        ? (mergedOffset + i) / totalMergedLeds
        : i / count;

      leds.push(
        renderEffectPixel({
          effect: activeEffect,
          portId: port.portId,
          portLedCount: count,
          ledIndex: i,
          globalLedIndex: isMerged ? mergedOffset + i : i,
          isMerged,
          fanIndex: isAsync
            ? Math.floor(i / 16)
            : sharedFanOffset + Math.floor(i / 16),
          totalSequentialFans: isAsync ? fansInPort : totalSharedFans,
          normalizedPos,
          timeSec,
          portPhaseShift,
          baseColor,
          primaryRgb,
          secondaryRgb,
          params,
        })
      );
    }

    if (port.routingMode === 'Merge') {
      mergedOffset += count;
    }
    if (!isAsync) {
      sharedFanOffset += fansInPort;
    }

    result[port.portId] = leds;
  }

  return result;
}
