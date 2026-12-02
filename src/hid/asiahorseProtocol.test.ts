import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_EFFECT_TYPES,
  ASIAHORSE_PID,
  ASIAHORSE_PID_FALLBACK,
  ASIAHORSE_SUPPORTED_PIDS,
  ASIAHORSE_VID,
  applyBrightnessScale,
  buildCh55xHidPacket,
  buildUmbraDirectRgbPackets,
  buildUmbraNativePacket,
  CH55X_PAYLOAD_SIZE,
  computeAdditiveChecksum,
  EffectType,
  encodeColorChannels,
  estimateHubPowerWatts,
  hexToRgb,
  parseUmbraInfoReply,
  parseUmbraTopologyReply,
  rgbToHex,
  UMBRA_CMD_INFO,
  UMBRA_CMD_SOFTWARE_CONTROL,
  UMBRA_CMD_TOPOLOGY,
} from './asiahorseProtocol';
import {
  createDefaultPersistedState,
  createDefaultPorts,
  renderAllPortsFrame,
  reorderPortsById,
  sanitizePersistedState,
  selectPreferredPersistedState,
  sortPortsByPhysicalId,
  temperatureToThermalColor,
} from '../engine/effectsEngine';

test('CH55x protocol constants match verified Windows PnP ASIAHORSE UMBRA V2 (0x1A86:0xFE04 + 0xFE05 fallback)', () => {
  assert.equal(ASIAHORSE_VID, 0x1A86);
  assert.equal(ASIAHORSE_PID, 0xFE04);
  assert.equal(ASIAHORSE_PID_FALLBACK, 0xFE05);
  assert.deepEqual(ASIAHORSE_SUPPORTED_PIDS, [0xFE04, 0xFE05]);
  assert.equal(CH55X_PAYLOAD_SIZE, 64);
});

test('HEX and RGB conversions are accurate and symmetric', () => {
  const rgb = hexToRgb('#00F5D4');
  assert.deepEqual(rgb, { r: 0, g: 245, b: 212 });
  assert.equal(rgbToHex(rgb), '#00F5D4');
});

test('GRB vs RGB channel ordering encodes WS2812B byte sequence properly', () => {
  const sample = { r: 255, g: 128, b: 16 };
  assert.deepEqual(encodeColorChannels(sample, 'GRB'), [128, 255, 16]);
  assert.deepEqual(encodeColorChannels(sample, 'RGB'), [255, 128, 16]);
});

test('20W Power Cap enforces 70% brightness limit unless unlocked', () => {
  const fullWhite = { r: 255, g: 255, b: 255 };
  const capped = applyBrightnessScale(fullWhite, 95, false);
  // 70% of 255 is 179
  assert.equal(capped.r, 179);
  assert.equal(capped.g, 179);
  assert.equal(capped.b, 179);

  const unlocked = applyBrightnessScale(fullWhite, 100, true);
  assert.equal(unlocked.r, 255);
});

test('buildCh55xHidPacket creates strict 64-byte payload (65-byte report) with 1-based CH55x header', () => {
  const packet = buildCh55xHidPacket({
    reportId: 0x00,
    portId: 1,
    ledCount: 48,
    channelOrder: 'GRB',
    brightnessPercent: 70,
    unlockFullPower: false,
    ledColors: [{ r: 255, g: 0, b: 128 }],
  });

  assert.equal(packet.payload.byteLength, 64);
  assert.equal(packet.fullReportBytes.byteLength, 65);
  assert.equal(packet.safeHeaderValid, true);
  // Byte 1 in CH55x (payload[0]) is 0x55 safe magic header
  assert.equal(packet.payload[0], 0x55);
  assert.equal(packet.fullReportBytes[1], 0x55);
  // GRB check on first LED triple at payload[6..8]
  assert.equal(packet.payload[6], 0); // G
  assert.equal(packet.payload[7], 179); // R scaled at 70%
});

test('20W power estimation flags overload when 10 ports run high-brightness white', () => {
  const ports = createDefaultPorts().map((p) => ({
    ...p,
    enabled: true,
    ledCount: 24,
    customColor: '#FFFFFF',
  }));
  const whiteFrame: Record<number, { r: number; g: number; b: number }[]> = {};
  for (const p of ports) {
    whiteFrame[p.portId] = Array.from({ length: p.ledCount }, () => ({
      r: 255,
      g: 255,
      b: 255,
    }));
  }

  const lockedPower = estimateHubPowerWatts(ports, whiteFrame, 70, false);
  const unlockedPower = estimateHubPowerWatts(ports, whiteFrame, 100, true);

  assert.ok(unlockedPower.totalWatts > lockedPower.totalWatts);
  assert.equal(unlockedPower.isOverloadWarning, true);
});

test('Effects engine renders all 10 ports with accurate LED counts and thermal colors', () => {
  const ports = createDefaultPorts();
  const frame = renderAllPortsFrame(ports, {
    effect: 'Rainbow',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'GRB',
    timestampMs: 1000,
  });

  assert.equal(Object.keys(frame).length, 10);
  assert.equal(frame[1].length, 48); // Jonsbo ZA-360
  assert.equal(frame[4].length, 16); // Jonsbo ZA-120

  const coolColor = temperatureToThermalColor(40);
  const hotColor = temperatureToThermalColor(88);
  assert.ok(coolColor.g > coolColor.r);
  assert.ok(hotColor.r > hotColor.g);
});

test('Panic / Off packet zeroes out all LED channels while preserving 64-byte CH55x payload padding', () => {
  const panicPacket = buildCh55xHidPacket({
    reportId: 0x00,
    portId: 3,
    ledCount: 48,
    channelOrder: 'GRB',
    brightnessPercent: 0,
    unlockFullPower: false,
    ledColors: [{ r: 255, g: 255, b: 255 }],
    adapter: { magicByte1: 0x55, opcodeByte2: 0xa1, appendXorChecksum: false },
  });

  assert.equal(panicPacket.payload.byteLength, 64);
  assert.equal(panicPacket.fullReportBytes.byteLength, 65);
  assert.equal(panicPacket.payload[5], 0x00); // Brightness byte 0
  // All 19 LED triples (bytes 6..62) and tail byte 63 must be 0x00 padded
  for (let i = 6; i < 64; i++) {
    assert.equal(panicPacket.payload[i], 0x00);
  }
});

test('ROBOBLOQ / Umbra V2 native commands match hardware captures (0x00, 0x01 FF, 0xFD 01)', () => {
  const infoCmd = buildUmbraNativePacket(UMBRA_CMD_INFO);
  assert.deepEqual(Array.from(infoCmd.payload.slice(0, 6)), [0x52, 0x42, 0x06, 0x00, 0x00, 0x9a]);

  const topoCmd = buildUmbraNativePacket(UMBRA_CMD_TOPOLOGY);
  assert.deepEqual(Array.from(topoCmd.payload.slice(0, 7)), [0x52, 0x42, 0x07, 0x00, 0x01, 0xff, 0x9b]);

  const fdCmd = buildUmbraNativePacket(UMBRA_CMD_SOFTWARE_CONTROL);
  assert.deepEqual(Array.from(fdCmd.payload.slice(0, 7)), [0x52, 0x42, 0x07, 0x00, 0xfd, 0x01, 0x99]);
});

test('parseUmbraInfoReply and parseUmbraTopologyReply decode live hardware responses', () => {
  const infoReply = new Uint8Array([
    0x52, 0x42, 0x0e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0xcd, 0xab, 0x36, 0x09,
    0x3c, 0xbc, 0x3f, 0x71, 0x01, 0x02, 0x05, 0x00, 0x00, 0x00, 0xff, 0xff, 0x0c,
  ]);
  const info = parseUmbraInfoReply(infoReply);
  assert.deepEqual(info, {
    modelCode: 5,
    firmwareVersion: '1.2.5',
    fixedMode: false,
    selfCheckEnabled: true,
  });

  const topoReply = new Uint8Array([
    0x52, 0x42, 0x39, 0x00, 0x01, 0xff,
    0x20, 0x00, 0x01, 0x00, 0x00,
    0x20, 0x00, 0x01, 0x01, 0x00,
    0x00, 0x00, 0x01, 0x02, 0x00,
    0x44, 0x00, 0x01, 0x03, 0x00,
    0x00, 0x00, 0x01, 0x04, 0x00,
    0x00, 0x00, 0x01, 0x05, 0x00,
    0x00, 0x00, 0x01, 0x06, 0x00,
    0x00, 0x00, 0x01, 0x07, 0x00,
    0x60, 0x00, 0x01, 0x08, 0x00,
    0x20, 0x00, 0x01, 0x09, 0x00,
  ]);
  const topo = parseUmbraTopologyReply(topoReply);
  assert.ok(topo !== null);
  assert.deepEqual(topo.map((t) => t.ledCount), [32, 32, 0, 68, 0, 0, 0, 0, 96, 32]);
});

test('buildUmbraDirectRgbPackets builds 1-based 0x88 packets with additive checksum for 260 LEDs', () => {
  const counts = [32, 32, 0, 68, 0, 0, 0, 0, 96, 32];
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    ledCount: counts[idx],
    enabled: counts[idx] > 0,
  }));
  const portFrames: Record<number, { r: number; g: number; b: number }[]> = {};
  for (const p of ports) {
    portFrames[p.portId] = Array.from({ length: Math.max(1, p.ledCount) }, () => ({
      r: 0,
      g: 255,
      b: 128,
    }));
  }

  const packets = buildUmbraDirectRgbPackets({
    ports,
    portFrames,
    channelOrder: 'RGB',
    brightnessPercent: 70,
    unlockFullPower: false,
  });

  assert.equal(packets.length, 13);
  assert.equal(packets[0].payload[0], 0x88);
  assert.equal(packets[0].payload[1], 13);
  assert.equal(packets[0].payload[2], 1); // 1-based index
  assert.equal(packets[12].payload[2], 13);
  // First LED scaled at 70%: R=0, G=179, B=90
  assert.equal(packets[0].payload[3], 0);
  assert.equal(packets[0].payload[4], 179);
  assert.equal(packets[0].payload[5], 90);
});

test('All 12 lighting effects produce distinct, valid RGB frames and respond accurately to time and speed inputs', () => {
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx < 3,
    ledCount: 16,
  }));

  const signatures = new Set<string>();
  const newDynamicEffects: EffectType[] = [
    'Meteor',
    'TheaterChase',
    'Scanner',
    'Sparkle',
    'Fire',
  ];

  for (const effect of ALL_EFFECT_TYPES) {
    const frame = renderAllPortsFrame(ports, {
      effect,
      primaryColorHex: '#FF3366',
      secondaryColorHex: '#00AAFF',
      speed: 50,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 750,
    });

    assert.equal(frame[1].length, 16);
    assert.equal(frame[4].every((c) => c.r === 0 && c.g === 0 && c.b === 0), true);
    for (const c of frame[1]) {
      assert.ok(c.r >= 0 && c.r <= 255 && Number.isInteger(c.r));
      assert.ok(c.g >= 0 && c.g <= 255 && Number.isInteger(c.g));
      assert.ok(c.b >= 0 && c.b <= 255 && Number.isInteger(c.b));
    }

    const sig = frame[1].map((c) => `${c.r},${c.g},${c.b}`).join('|');
    assert.equal(signatures.has(sig), false, `Effect ${effect} duplicated another effect output`);
    signatures.add(sig);
  }

  // Verify time progression and exact speed-vs-time scaling invariance for all 5 new effects
  for (const effect of newDynamicEffects) {
    const fT0 = renderAllPortsFrame(ports, {
      effect,
      primaryColorHex: '#FF3366',
      secondaryColorHex: '#00AAFF',
      speed: 25,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 0,
    });
    const fT1000Slow = renderAllPortsFrame(ports, {
      effect,
      primaryColorHex: '#FF3366',
      secondaryColorHex: '#00AAFF',
      speed: 25,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 1000,
    });
    const fT500DoubleSpeed = renderAllPortsFrame(ports, {
      effect,
      primaryColorHex: '#FF3366',
      secondaryColorHex: '#00AAFF',
      speed: 50,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 500,
    });

    assert.notDeepEqual(fT0[1], fT1000Slow[1], `${effect} did not animate over timestampMs`);
    assert.deepEqual(
      fT500DoubleSpeed[1],
      fT1000Slow[1],
      `${effect} failed speed*time scaling invariance`
    );
  }
});

test('Async effectOverride, Merge continuity, and 0x88 Direct RGB packet output match expected bytes', () => {
  const ports = createDefaultPorts().map((p) => {
    if (p.portId === 1) {
      return { ...p, enabled: true, ledCount: 12, routingMode: 'Async' as const, effectOverride: 'TheaterChase' as const, customColor: '#FF0000' };
    }
    if (p.portId === 2) {
      return { ...p, enabled: true, ledCount: 12, routingMode: 'Merge' as const };
    }
    if (p.portId === 3) {
      return { ...p, enabled: true, ledCount: 12, routingMode: 'Merge' as const };
    }
    return { ...p, enabled: false, ledCount: 0 };
  });

  const frames = renderAllPortsFrame(ports, {
    effect: 'Scanner',
    primaryColorHex: '#00FF00',
    secondaryColorHex: '#000000',
    speed: 50,
    brightnessPercent: 100,
    unlockFullPower: true,
    channelOrder: 'RGB',
    timestampMs: 250,
  });

  // Port 1 uses Async TheaterChase (#FF0000) so lit pixels are pure red while unlit are black
  assert.ok(frames[1].some((c) => c.r === 255 && c.g === 0 && c.b === 0));
  assert.ok(frames[1].some((c) => c.r === 0 && c.g === 0 && c.b === 0));

  // Ports 2+3 (24 LEDs) merge under Scanner (#00FF00) with continuous beam
  const merged = [...frames[2], ...frames[3]];
  const peakIdx = merged.reduce((best, c, idx) => (c.g > merged[best].g ? idx : best), 0);
  assert.ok(merged[peakIdx].g > 150);

  const packets = buildUmbraDirectRgbPackets({
    ports,
    portFrames: frames,
    channelOrder: 'RGB',
    brightnessPercent: 50,
    unlockFullPower: true,
  });

  // 12 + 12 + 12 = 36 LEDs -> ceil(36 / 20) = 2 packets
  assert.equal(packets.length, 2);
  assert.equal(packets[0].payload[1], 2);
  assert.equal(packets[0].payload[2], 1);
  assert.equal(packets[1].payload[2], 2);
  assert.equal(packets[0].payload[63], computeAdditiveChecksum(packets[0].payload, 63));
  assert.equal(packets[1].payload[63], computeAdditiveChecksum(packets[1].payload, 63));
});

test('All chasing/running effects turn inactive LEDs strictly off (0,0,0) while running LEDs light up', () => {
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx === 0,
    ledCount: 32,
  }));

  const chasingEffects: EffectType[] = [
    'Meteor',
    'TheaterChase',
    'Scanner',
    'Sparkle',
  ];

  for (const effect of chasingEffects) {
    const frame = renderAllPortsFrame(ports, {
      effect,
      primaryColorHex: '#FF3366',
      secondaryColorHex: '#00AAFF',
      speed: 50,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 420,
    });

    const leds = frame[1];
    const offCount = leds.filter((c) => c.r === 0 && c.g === 0 && c.b === 0).length;
    const litCount = leds.length - offCount;
    assert.ok(litCount > 0, `${effect} should have lit running LEDs`);
    assert.ok(offCount > 0, `${effect} should turn non-running LEDs strictly off (0,0,0)`);
  }
});

test('reorderPortsById updates Merge Meteor order while preserving physical portIds and sortPortsByPhysicalId restores 1..10', () => {
  const initial = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx < 3,
    ledCount: 16,
    routingMode: 'Merge' as const,
  }));

  const reordered = reorderPortsById(initial, 3, 1);
  assert.deepEqual(
    reordered.map((p) => p.portId),
    [3, 1, 2, 4, 5, 6, 7, 8, 9, 10]
  );
  // Original array must remain immutable
  assert.deepEqual(
    initial.map((p) => p.portId),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );

  // At t=100ms, Meteor head is at the start of the merged chain -> Port 3 is lit first instead of Port 1
  const frame = renderAllPortsFrame(reordered, {
    effect: 'Meteor',
    primaryColorHex: '#FF00AA',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 100,
  });
  const isLit = (leds: { r: number; g: number; b: number }[]) =>
    leds.some((c) => c.r > 0 || c.g > 0 || c.b > 0);
  assert.equal(isLit(frame[3]), true);
  assert.equal(isLit(frame[1]), false);

  // Physical packet serializer still maps Port 01..Port 03 by physical portId (LEDs 0..15 for Port 01 are off)
  const pkts = buildUmbraDirectRgbPackets({
    ports: reordered,
    portFrames: frame,
    channelOrder: 'RGB',
    brightnessPercent: 100,
    unlockFullPower: true,
  });
  assert.ok(pkts.length >= 3);
  assert.equal(pkts[0].payload[3], 0);
  assert.equal(pkts[0].payload[4], 0);
  assert.equal(pkts[0].payload[5], 0);

  const restored = sortPortsByPhysicalId(reordered);
  assert.deepEqual(
    restored.map((p) => p.portId),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
});

test('sanitizePersistedState and selectPreferredPersistedState preserve custom port order and fallback removed effects', () => {
  const base = createDefaultPersistedState();
  const customPorts = reorderPortsById(base.ports, 4, 1).map((p) =>
    p.portId === 6 ? { ...p, enabled: false, ledCount: 30, routingMode: 'Merge' as const } : p
  );

  const serverSaved = sanitizePersistedState(
    {
      ports: customPorts,
      activeEffect: 'Meteor',
      primaryColorHex: '#FF00AA',
      speed: 75,
      brightnessPercent: 85,
      unlockFullPower: true,
      keepRunningOnClose: true,
      updatedAt: 2000,
    },
    base
  );

  assert.deepEqual(
    serverSaved.ports.map((p) => p.portId),
    [4, 1, 2, 3, 5, 6, 7, 8, 9, 10]
  );
  assert.equal(serverSaved.ports.find((p) => p.portId === 6)?.enabled, false);
  assert.equal(serverSaved.ports.find((p) => p.portId === 6)?.ledCount, 30);
  assert.equal(serverSaved.unlockFullPower, true);

  // Removed legacy effect names safely fall back to Rainbow
  const legacyFallback = sanitizePersistedState({ activeEffect: 'BaoDaiGia' }, base);
  assert.equal(legacyFallback.activeEffect, 'Rainbow');

  // If browser storage was cleared (null) after reboot, server state wins
  assert.equal(selectPreferredPersistedState(null, serverSaved, true), serverSaved);

  // If browser has an older timestamp, server state wins
  const olderLocal = sanitizePersistedState({ activeEffect: 'Rainbow', updatedAt: 1000 }, base);
  assert.equal(selectPreferredPersistedState(olderLocal, serverSaved, true), serverSaved);

  // If browser has a newer timestamp, local state wins
  const newerLocal = sanitizePersistedState({ activeEffect: 'TheaterChase', updatedAt: 3000 }, base);
  assert.equal(selectPreferredPersistedState(newerLocal, serverSaved, true), newerLocal);
});

test('renderAllPortsFrame returns empty array for 0-LED ports and normalizePortList allows up to 255 LEDs', () => {
  const base = createDefaultPersistedState();
  const ports = base.ports.map((p) => {
    if (p.portId === 3) return { ...p, ledCount: 0, enabled: true, routingMode: 'Merge' as const };
    if (p.portId === 9) return { ...p, ledCount: 200, enabled: true, routingMode: 'Merge' as const };
    return { ...p, enabled: false };
  });

  const normalized = sanitizePersistedState({ ports }, base);
  assert.equal(normalized.ports.find((p) => p.portId === 9)?.ledCount, 200);

  const frames = renderAllPortsFrame(normalized.ports, {
    effect: 'Static',
    primaryColorHex: '#112233',
    secondaryColorHex: '#445566',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 0,
  });
  assert.deepEqual(frames[3], []);
  assert.equal(frames[9].length, 200);
});

test('Meteor effect produces a crisp short meteor streak across 260 Merge LEDs with >=85% LEDs strictly off', () => {
  const counts = [32, 32, 0, 68, 0, 0, 0, 0, 96, 32];
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    ledCount: counts[idx],
    enabled: counts[idx] > 0,
    routingMode: 'Merge' as const,
  }));

  const frame = renderAllPortsFrame(ports, {
    effect: 'Meteor',
    primaryColorHex: '#CCB30F',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 420,
  });

  const allLeds = Object.values(frame).flat();
  const offCount = allLeds.filter((c) => c.r === 0 && c.g === 0 && c.b === 0).length;
  const litCount = allLeds.length - offCount;
  assert.equal(allLeds.length, 260);
  assert.ok(litCount >= 6 && litCount <= 30, `Expected tight decisive meteor streak (6..30 LEDs), got ${litCount}`);
  assert.ok(offCount >= 230, `Expected >=230/260 LEDs strictly off, got ${offCount}`);
});

test('reverseDirection and per-port reversed flip LED animation order cleanly across Sync and Merge', () => {
  const base = createDefaultPersistedState();
  const ports = base.ports.map((p, idx) => ({
    ...p,
    ledCount: 16,
    enabled: idx < 2,
    routingMode: 'Merge' as const,
  }));

  const forward = renderAllPortsFrame(ports, {
    effect: 'Meteor',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 420,
    reverseDirection: false,
  });

  const reversed = renderAllPortsFrame(ports, {
    effect: 'Meteor',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 420,
    reverseDirection: true,
  });

  const forwardMerged = [...forward[1], ...forward[2]];
  const reversedMerged = [...reversed[1], ...reversed[2]];
  assert.deepEqual(reversedMerged, [...forwardMerged].reverse());

  // Per-port reverse flips only Port 1 in Sync mode while leaving Port 2 forward
  const syncPorts = ports.map((p) => ({
    ...p,
    routingMode: 'Sync' as const,
    reversed: p.portId === 1,
  }));
  const syncForward = renderAllPortsFrame(
    ports.map((p) => ({ ...p, routingMode: 'Sync' as const })),
    {
      effect: 'Meteor',
      primaryColorHex: '#00F5D4',
      secondaryColorHex: '#38BDF8',
      speed: 50,
      brightnessPercent: 70,
      unlockFullPower: false,
      channelOrder: 'RGB',
      timestampMs: 420,
    }
  );
  const syncPort1Flipped = renderAllPortsFrame(syncPorts, {
    effect: 'Meteor',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 420,
  });

  assert.deepEqual(syncPort1Flipped[1], [...syncForward[1]].reverse());
  assert.deepEqual(syncPort1Flipped[2], syncForward[2]);

  const saved = sanitizePersistedState({ ports: syncPorts, reverseDirection: true }, base);
  assert.equal(saved.reverseDirection, true);
  assert.equal(saved.ports.find((p) => p.portId === 1)?.reversed, true);
  assert.equal(saved.ports.find((p) => p.portId === 2)?.reversed, false);
});

test('dualRingSync makes outer and inner LEDs of each fan run together across 32L, 68L, and 96L ports', () => {
  const counts = [32, 32, 0, 68, 0, 0, 0, 0, 96, 32];
  const base = createDefaultPersistedState();
  const ports = base.ports.map((p, idx) => ({
    ...p,
    ledCount: counts[idx],
    enabled: counts[idx] > 0,
    routingMode: 'Merge' as const,
  }));

  const frame = renderAllPortsFrame(ports, {
    effect: 'Rainbow',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 500,
    dualRingSync: true,
  });

  // 32-LED fan port: outer 0..15 and inner 16..31 match identically
  assert.deepEqual(frame[1].slice(0, 16), frame[1].slice(16, 32));
  assert.deepEqual(frame[2].slice(0, 16), frame[2].slice(16, 32));
  assert.deepEqual(frame[10].slice(0, 16), frame[10].slice(16, 32));

  // 68-LED port: halves 0..33 and 34..67 run together
  assert.deepEqual(frame[4].slice(0, 34), frame[4].slice(34, 68));

  // 96-LED port (3 x 32L fans): each fan's 16 outer and 16 inner LEDs run together
  assert.deepEqual(frame[9].slice(0, 16), frame[9].slice(16, 32));
  assert.deepEqual(frame[9].slice(32, 48), frame[9].slice(48, 64));
  assert.deepEqual(frame[9].slice(64, 80), frame[9].slice(80, 96));

  assert.equal(base.dualRingSync, true);
  const toggled = sanitizePersistedState({ dualRingSync: false }, base);
  assert.equal(toggled.dualRingSync, false);
});

test('Dense fan clusters (68L/96L) produce smooth multi-LED feathered ribbons across Meteor and TheaterChase', () => {
  const counts = [32, 32, 0, 68, 0, 0, 0, 0, 96, 32];
  const base = createDefaultPersistedState();
  const ports = base.ports.map((p, idx) => ({
    ...p,
    ledCount: counts[idx],
    enabled: counts[idx] > 0,
    routingMode: 'Merge' as const,
  }));

  const meteorFrame = renderAllPortsFrame(ports, {
    effect: 'Meteor',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 12,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 800,
    dualRingSync: true,
  });

  // 96L cluster (48 paired LEDs) + total 130 merged LEDs should have a wide smooth tail (~24+ logical LEDs lit)
  const allMerged = [
    ...meteorFrame[1].slice(0, 16),
    ...meteorFrame[2].slice(0, 16),
    ...meteorFrame[4].slice(0, 34),
    ...meteorFrame[9].slice(0, 16),
    ...meteorFrame[9].slice(32, 48),
    ...meteorFrame[9].slice(64, 80),
    ...meteorFrame[10].slice(0, 16),
  ];
  const litMeteor = allMerged.filter((c) => c.r > 0 || c.g > 0 || c.b > 0);
  const softFadeLeds = allMerged.filter((c) => c.g > 0 && c.g < 40);
  assert.ok(litMeteor.length >= 22, `Expected rich Meteor tail >= 22 logical LEDs, got ${litMeteor.length}`);
  assert.ok(softFadeLeds.length >= 4, `Expected gradual low-end feathering without abrupt snap-off`);

  // Dense TheaterChase on 96L should produce multi-LED smooth pulses (>1 lit LED per pulse, gradual edges)
  const chaseFrame = renderAllPortsFrame(ports, {
    effect: 'TheaterChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 400,
    dualRingSync: true,
  });
  const fanClusterOuter = chaseFrame[9].slice(0, 16);
  const midGlow = fanClusterOuter.filter((c) => c.g > 10 && c.g < 220);
  assert.ok(midGlow.length >= 2, 'Expected smooth intermediate brightness wings on dense TheaterChase');
});

