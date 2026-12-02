import {
  ALL_EFFECT_TYPES,
  Ch55xHeaderAdapterConfig,
  ChannelOrder,
  DEFAULT_CH55X_ADAPTER,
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
  reverseDirection?: boolean;
  dualRingSync?: boolean;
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

export interface PersistedStudioState {
  ports: PortConfig[];
  activeEffect: EffectType;
  primaryColorHex: string;
  secondaryColorHex: string;
  speed: number;
  brightnessPercent: number;
  unlockFullPower: boolean;
  channelOrder: ChannelOrder;
  fpsTarget: 30 | 60;
  engineRunning: boolean;
  panicBlackoutActive: boolean;
  keepAliveOnSleep: boolean;
  keepRunningOnClose: boolean;
  reverseDirection: boolean;
  dualRingSync: boolean;
  bpm: number;
  cpuTemp: number;
  gpuTemp: number;
  adapterConfig: Ch55xHeaderAdapterConfig;
  updatedAt: number;
}

export function createDefaultPersistedState(): PersistedStudioState {
  return {
    ports: createDefaultPorts(),
    activeEffect: 'Rainbow',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    fpsTarget: 60,
    engineRunning: true,
    panicBlackoutActive: false,
    keepAliveOnSleep: true,
    keepRunningOnClose: true,
    reverseDirection: false,
    dualRingSync: true,
    bpm: 124,
    cpuTemp: 48,
    gpuTemp: 58,
    adapterConfig: { ...DEFAULT_CH55X_ADAPTER },
    updatedAt: 0,
  };
}

/**
 * Validates and preserves custom port ordering from saved JSON while filling missing fields safely.
 */
export function normalizePortList(
  rawPorts: unknown,
  fallbackPorts: PortConfig[] = createDefaultPorts()
): PortConfig[] {
  if (!Array.isArray(rawPorts) || rawPorts.length !== 10) {
    return fallbackPorts;
  }
  const seenIds = new Set<number>();
  const normalized: PortConfig[] = [];
  for (const item of rawPorts) {
    if (!item || typeof item !== 'object') return fallbackPorts;
    const raw = item as Partial<PortConfig>;
    const portId = Number(raw.portId);
    if (!Number.isInteger(portId) || portId < 1 || portId > 10 || seenIds.has(portId)) {
      return fallbackPorts;
    }
    seenIds.add(portId);
    const fb = fallbackPorts.find((p) => p.portId === portId) || createDefaultPorts()[portId - 1];
    normalized.push({
      portId,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : fb.name,
      model:
        raw.model === 'Jonsbo ZA-120' ||
        raw.model === 'Jonsbo ZA-360' ||
        raw.model === 'ARGB Strip' ||
        raw.model === 'Custom'
          ? raw.model
          : fb.model,
      ledCount:
        typeof raw.ledCount === 'number' && Number.isFinite(raw.ledCount)
          ? Math.max(0, Math.min(255, Math.round(raw.ledCount)))
          : fb.ledCount,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fb.enabled,
      routingMode:
        raw.routingMode === 'Sync' || raw.routingMode === 'Async' || raw.routingMode === 'Merge'
          ? raw.routingMode
          : fb.routingMode,
      effectOverride:
        raw.effectOverride && (ALL_EFFECT_TYPES as readonly string[]).includes(raw.effectOverride)
          ? raw.effectOverride
          : undefined,
      customColor: typeof raw.customColor === 'string' ? raw.customColor : fb.customColor,
      reversed: typeof raw.reversed === 'boolean' ? raw.reversed : Boolean(fb.reversed),
    });
  }
  return normalized;
}

/**
 * Merges a partial untrusted JSON payload into a valid PersistedStudioState without losing fields.
 */
export function sanitizePersistedState(
  raw: unknown,
  base: PersistedStudioState = createDefaultPersistedState()
): PersistedStudioState {
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<PersistedStudioState>;
  const adapterRaw =
    r.adapterConfig && typeof r.adapterConfig === 'object' ? r.adapterConfig : undefined;

  return {
    ports: normalizePortList(r.ports, base.ports),
    activeEffect:
      r.activeEffect && (ALL_EFFECT_TYPES as readonly string[]).includes(r.activeEffect)
        ? r.activeEffect
        : base.activeEffect,
    primaryColorHex: typeof r.primaryColorHex === 'string' ? r.primaryColorHex : base.primaryColorHex,
    secondaryColorHex:
      typeof r.secondaryColorHex === 'string' ? r.secondaryColorHex : base.secondaryColorHex,
    speed:
      typeof r.speed === 'number' && Number.isFinite(r.speed)
        ? Math.max(1, Math.min(100, Math.round(r.speed)))
        : base.speed,
    brightnessPercent:
      typeof r.brightnessPercent === 'number' && Number.isFinite(r.brightnessPercent)
        ? Math.max(5, Math.min(100, Math.round(r.brightnessPercent)))
        : base.brightnessPercent,
    unlockFullPower:
      typeof r.unlockFullPower === 'boolean' ? r.unlockFullPower : base.unlockFullPower,
    channelOrder:
      r.channelOrder === 'GRB' || r.channelOrder === 'RGB' ? r.channelOrder : base.channelOrder,
    fpsTarget: r.fpsTarget === 30 || r.fpsTarget === 60 ? r.fpsTarget : base.fpsTarget,
    engineRunning: typeof r.engineRunning === 'boolean' ? r.engineRunning : base.engineRunning,
    panicBlackoutActive:
      typeof r.panicBlackoutActive === 'boolean'
        ? r.panicBlackoutActive
        : base.panicBlackoutActive,
    keepAliveOnSleep:
      typeof r.keepAliveOnSleep === 'boolean' ? r.keepAliveOnSleep : base.keepAliveOnSleep,
    keepRunningOnClose:
      typeof r.keepRunningOnClose === 'boolean'
        ? r.keepRunningOnClose
        : base.keepRunningOnClose,
    reverseDirection:
      typeof r.reverseDirection === 'boolean'
        ? r.reverseDirection
        : base.reverseDirection,
    dualRingSync:
      typeof r.dualRingSync === 'boolean' ? r.dualRingSync : base.dualRingSync,
    bpm:
      typeof r.bpm === 'number' && Number.isFinite(r.bpm)
        ? Math.max(60, Math.min(200, Math.round(r.bpm)))
        : base.bpm,
    cpuTemp:
      typeof r.cpuTemp === 'number' && Number.isFinite(r.cpuTemp)
        ? Math.round(r.cpuTemp)
        : base.cpuTemp,
    gpuTemp:
      typeof r.gpuTemp === 'number' && Number.isFinite(r.gpuTemp)
        ? Math.round(r.gpuTemp)
        : base.gpuTemp,
    adapterConfig: adapterRaw
      ? {
          reportId:
            typeof adapterRaw.reportId === 'number' ? adapterRaw.reportId & 0xff : base.adapterConfig.reportId,
          magicByte1:
            typeof adapterRaw.magicByte1 === 'number' ? adapterRaw.magicByte1 & 0xff : base.adapterConfig.magicByte1,
          opcodeByte2:
            typeof adapterRaw.opcodeByte2 === 'number' ? adapterRaw.opcodeByte2 & 0xff : base.adapterConfig.opcodeByte2,
          padByte:
            typeof adapterRaw.padByte === 'number' ? adapterRaw.padByte & 0xff : base.adapterConfig.padByte,
          appendXorChecksum:
            typeof adapterRaw.appendXorChecksum === 'boolean'
              ? adapterRaw.appendXorChecksum
              : base.adapterConfig.appendXorChecksum,
        }
      : base.adapterConfig,
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : base.updatedAt,
  };
}

/**
 * Resolves which state wins on reconnect after reboot or browser restart.
 * Disk-persisted server state takes precedence when browser storage is missing or older.
 */
export function selectPreferredPersistedState(
  localState: PersistedStudioState | null,
  serverState: PersistedStudioState | null,
  serverHasPersisted: boolean
): PersistedStudioState | null {
  if (!serverHasPersisted || !serverState) return localState;
  if (!localState) return serverState;
  return serverState.updatedAt >= localState.updatedAt ? serverState : localState;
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
  ledIndex: number;
  globalLedIndex: number;
  chainLedCount: number;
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
    ledIndex,
    globalLedIndex,
    chainLedCount,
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
      // Sub-pixel feathered bow wave + perceptual tail & density-normalized velocity for large fan clusters
      const chainLen = Math.max(16, chainLedCount);
      const tailLen = Math.min(0.40, Math.max(0.09, 22 / chainLen));
      const headCoreLen = Math.min(tailLen * 0.24, Math.max(0.015, 2.0 / chainLen));
      const leadFeatherLen = Math.min(tailLen * 0.25, 2.5 / chainLen);
      const densityRate = chainLen > 24 ? Math.pow(24 / chainLen, 0.45) : 1;
      const headPos = (((timeSec * 0.95 * densityRate + portPhaseShift * 0.25) % 1) + 1) % 1;
      const dist = (((headPos - normalizedPos) % 1) + 1) % 1;
      const distAhead = (((normalizedPos - headPos) % 1) + 1) % 1;

      if (distAhead > 0 && distAhead <= leadFeatherLen) {
        const edge = 0.5 - 0.5 * Math.cos((1 - distAhead / leadFeatherLen) * Math.PI);
        const intensity = edge * edge;
        return intensity >= 0.004 ? scaleColor(baseColor, intensity) : { r: 0, g: 0, b: 0 };
      }
      if (dist <= headCoreLen) {
        return baseColor;
      }
      if (dist <= tailLen) {
        const tailProgress = (dist - headCoreLen) / (tailLen - headCoreLen);
        const intensity = Math.pow(1 - tailProgress, 2.2);
        if (intensity < 0.004) {
          return { r: 0, g: 0, b: 0 };
        }
        return scaleColor(lerpColor(secondaryRgb, baseColor, intensity), intensity);
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'TheaterChase': {
      // Density-adaptive continuous sub-pixel runner with cosine-squared soft edges
      const period = chainLedCount >= 40 ? 6 : chainLedCount >= 24 ? 4.5 : 3;
      const wing = period === 3 ? 0.25 : period * 0.25;
      const plateauEnd = period === 3 ? 0.75 : period * 0.35;
      const activeEnd = period === 3 ? 1.0 : period * 0.60;
      const phasePos =
        (((globalLedIndex - timeSec * 2.5 * period - portPhaseShift * period) % period) + period) %
        period;

      if (phasePos >= wing && phasePos <= plateauEnd) {
        return baseColor;
      }
      if (phasePos < wing) {
        const s = Math.sin((phasePos / wing) * (Math.PI / 2));
        const edge = period === 3 ? s : s * s;
        return edge >= 0.004 ? scaleColor(baseColor, edge) : { r: 0, g: 0, b: 0 };
      }
      if (phasePos < activeEnd) {
        const s = Math.sin(((activeEnd - phasePos) / wing) * (Math.PI / 2));
        const edge = period === 3 ? s : s * s;
        return edge >= 0.004 ? scaleColor(baseColor, edge) : { r: 0, g: 0, b: 0 };
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'Scanner': {
      const cycle = (((timeSec * 0.9 + portPhaseShift * 0.4) % 2) + 2) % 2;
      const beamPos = cycle <= 1 ? cycle : 2 - cycle;
      const dist = Math.abs(normalizedPos - beamPos);
      const sigma = Math.max(0.085, 2.8 / Math.max(16, chainLedCount));
      const rawGlow = Math.exp(-(dist * dist) / (2 * sigma * sigma));
      const glow = Math.pow(rawGlow, 1.35);
      if (glow < 0.004) {
        return { r: 0, g: 0, b: 0 };
      }
      return scaleColor(lerpColor(secondaryRgb, baseColor, glow), glow);
    }

    case 'Sparkle': {
      // Staggered asynchronous twinkle envelope per LED instead of global discrete stepping
      const pixelSeed = deterministicHash01(portId * 131 + ledIndex * 37);
      const cycle = timeSec * 1.45 + pixelSeed * 17.0;
      const slot = Math.floor(cycle);
      const phase = cycle - slot;
      const active = deterministicHash01(portId * 197 + ledIndex * 53 + slot * 911);
      if (active > 0.72) {
        const env = Math.sin(phase * Math.PI);
        const intensity = env * env;
        return intensity >= 0.005 ? scaleColor(baseColor, intensity) : { r: 0, g: 0, b: 0 };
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
      const barHeight = Math.max(0, Math.min(1, energy)) * 16;
      const ledPos = ledIndex % 16;
      const fill = Math.max(0, Math.min(1, barHeight - ledPos));
      if (fill >= 0.005) {
        return scaleColor(lerpColor(baseColor, secondaryRgb, normalizedPos), fill * fill);
      }
      return { r: 0, g: 0, b: 0 };
    }

    case 'ScreenSync': {
      const zones = params.screenZoneColors;
      if (zones && zones.length > 0) {
        if (zones.length === 1) return zones[0];
        const fIdx = Math.max(0, Math.min(zones.length - 1, normalizedPos * (zones.length - 1)));
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(zones.length - 1, i0 + 1);
        return lerpColor(zones[i0], zones[i1], fIdx - i0);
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

export function resolveDualRingLogicalCount(
  portLedCount: number,
  dualRingSync: boolean
): number {
  const count = Math.max(0, Math.round(portLedCount));
  if (!dualRingSync || count < 16) return count;
  if (count % 32 === 0) return count / 2;
  return Math.floor(count / 2);
}

export function mapDualRingLocalIndex(
  localIdx: number,
  portLedCount: number,
  dualRingSync: boolean
): number {
  if (!dualRingSync || portLedCount < 16) return localIdx;
  if (portLedCount % 32 === 0) {
    const fanBlock = Math.floor(localIdx / 32);
    const inFan = localIdx % 32;
    const pairedInFan = inFan < 16 ? inFan : inFan - 16;
    return fanBlock * 16 + pairedInFan;
  }
  const half = Math.floor(portLedCount / 2);
  return localIdx < half ? localIdx : (localIdx - half) % half;
}

/**
 * Computes per-LED colors for all 10 ports at a given animation timestamp.
 * Supports Sync (all follow global effect), Async (independent phase/override per port),
 * Merge (continuous daisy-chained LED canvas), and dualRingSync (outer + inner fan rings move together).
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
  const dualRingSync = Boolean(params.dualRingSync);

  const mergePorts = ports.filter(
    (p) => p.enabled && p.routingMode === 'Merge' && p.ledCount > 0
  );
  const totalMergedLeds =
    mergePorts.reduce(
      (acc, p) => acc + resolveDualRingLogicalCount(p.ledCount, dualRingSync),
      0
    ) || 1;
  let mergedOffset = 0;

  for (const port of ports) {
    const count = Math.max(0, Math.round(port.ledCount));
    if (count === 0) {
      result[port.portId] = [];
      continue;
    }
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
    const isMerged = port.routingMode === 'Merge';
    const portPhaseShift = isAsync ? port.portId * 0.65 : 0;
    const globalReversed = Boolean(params.reverseDirection);
    const portReversed = Boolean(port.reversed);
    const logicalCount = resolveDualRingLogicalCount(count, dualRingSync);
    const leds: RGBColor[] = [];

    for (let i = 0; i < count; i++) {
      const localIdx = portReversed ? count - 1 - i : i;
      const pairedIdx = mapDualRingLocalIndex(localIdx, count, dualRingSync);
      const mergedLinearIdx = mergedOffset + pairedIdx;
      const effectiveGlobalIdx = isMerged
        ? globalReversed
          ? totalMergedLeds - 1 - mergedLinearIdx
          : mergedLinearIdx
        : globalReversed
        ? logicalCount - 1 - pairedIdx
        : pairedIdx;
      const normalizedPos = isMerged
        ? effectiveGlobalIdx / totalMergedLeds
        : effectiveGlobalIdx / logicalCount;

      leds.push(
        renderEffectPixel({
          effect: activeEffect,
          portId: port.portId,
          ledIndex: pairedIdx,
          globalLedIndex: effectiveGlobalIdx,
          chainLedCount: isMerged ? totalMergedLeds : logicalCount,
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
      mergedOffset += logicalCount;
    }

    result[port.portId] = leds;
  }

  return result;
}
