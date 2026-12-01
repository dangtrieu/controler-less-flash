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
  createDefaultPorts,
  renderAllPortsFrame,
  reorderPortsById,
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
    'BaoDaiGia',
    'FanRingChase',
    'SequentialFanChase',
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

test('BaoDaiGia effect keeps non-chasing/non-flashing LEDs strictly off (0,0,0) while active LEDs light up', () => {
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx === 0,
    ledCount: 48,
  }));

  const frame = renderAllPortsFrame(ports, {
    effect: 'BaoDaiGia',
    primaryColorHex: '#FFAA00',
    secondaryColorHex: '#00F5D4',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 320,
  });

  const leds = frame[1];
  const offCount = leds.filter((c) => c.r === 0 && c.g === 0 && c.b === 0).length;
  const litCount = leds.length - offCount;
  assert.ok(litCount > 0 && litCount < 20, `Expected sparse lit chase/flash LEDs, got ${litCount}`);
  assert.ok(offCount > 28, `Expected majority of other LEDs strictly off, got ${offCount}`);
});

test('FanRingChase rotates an identical 16-LED circular chasing arc on each fan of a 48-LED port', () => {
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx === 0,
    ledCount: 48, // 3 x 16-LED fans (Jonsbo ZA-360)
  }));

  const frameA = renderAllPortsFrame(ports, {
    effect: 'FanRingChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 50,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 200,
  });

  const leds = frameA[1];
  // Fan 1 (0..15), Fan 2 (16..31), Fan 3 (32..47) each rotate identically
  assert.deepEqual(leds.slice(0, 16), leds.slice(16, 32));
  assert.deepEqual(leds.slice(0, 16), leds.slice(32, 48));

  const litPerFan = leds.slice(0, 16).filter((c) => c.r > 0 || c.g > 0 || c.b > 0).length;
  assert.ok(litPerFan > 0 && litPerFan <= 7, `Expected 1..7 chasing arc LEDs per 16-LED fan, got ${litPerFan}`);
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
    'BaoDaiGia',
    'FanRingChase',
    'SequentialFanChase',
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

test('SequentialFanChase runs one fan at a time in sequence and loops back to the first fan', () => {
  // 2 ports x 16 LEDs + 1 port x 16 LEDs = 3 sequential fans
  const ports = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx < 3,
    ledCount: 16,
  }));

  const isLit = (leds: { r: number; g: number; b: number }[]) =>
    leds.some((c) => c.r > 0 || c.g > 0 || c.b > 0);

  // At speed=25 (speedFactor=1.0), rate is 0.9 fans/sec:
  // t=200ms -> progress=0.18 -> Fan 1 (Port 1) active
  const f1 = renderAllPortsFrame(ports, {
    effect: 'SequentialFanChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 200,
  });
  assert.equal(isLit(f1[1]), true);
  assert.equal(isLit(f1[2]), false);
  assert.equal(isLit(f1[3]), false);

  // t=1300ms -> progress=1.17 -> Fan 2 (Port 2) active
  const f2 = renderAllPortsFrame(ports, {
    effect: 'SequentialFanChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 1300,
  });
  assert.equal(isLit(f2[1]), false);
  assert.equal(isLit(f2[2]), true);
  assert.equal(isLit(f2[3]), false);

  // t=2400ms -> progress=2.16 -> Fan 3 (Port 3) active
  const f3 = renderAllPortsFrame(ports, {
    effect: 'SequentialFanChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 2400,
  });
  assert.equal(isLit(f3[1]), false);
  assert.equal(isLit(f3[2]), false);
  assert.equal(isLit(f3[3]), true);

  // t=3600ms -> progress=3.24 -> wraps mod 3 to 0.24 -> back to Fan 1 (Port 1)
  const fLoop = renderAllPortsFrame(ports, {
    effect: 'SequentialFanChase',
    primaryColorHex: '#00F5D4',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 3600,
  });
  assert.equal(isLit(fLoop[1]), true);
  assert.equal(isLit(fLoop[2]), false);
  assert.equal(isLit(fLoop[3]), false);
});

test('reorderPortsById updates SequentialFanChase order while preserving physical portIds and sortPortsByPhysicalId restores 1..10', () => {
  const initial = createDefaultPorts().map((p, idx) => ({
    ...p,
    enabled: idx < 3,
    ledCount: 16,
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

  // At t=200ms, the first fan in reordered sequence is Port 3 instead of Port 1
  const frame = renderAllPortsFrame(reordered, {
    effect: 'SequentialFanChase',
    primaryColorHex: '#FF00AA',
    secondaryColorHex: '#38BDF8',
    speed: 25,
    brightnessPercent: 70,
    unlockFullPower: false,
    channelOrder: 'RGB',
    timestampMs: 200,
  });
  const isLit = (leds: { r: number; g: number; b: number }[]) =>
    leds.some((c) => c.r > 0 || c.g > 0 || c.b > 0);
  assert.equal(isLit(frame[3]), true);
  assert.equal(isLit(frame[1]), false);
  assert.equal(isLit(frame[2]), false);

  // Physical packet serializer still maps Port 01..Port 03 by physical portId (LEDs 32..47 hold Port 03)
  const pkts = buildUmbraDirectRgbPackets({
    ports: reordered,
    portFrames: frame,
    channelOrder: 'RGB',
    brightnessPercent: 100,
    unlockFullPower: true,
  });
  assert.ok(pkts.length >= 3);
  // Packet 1 (LEDs 0..19 -> Port 01 [0..15] off) must have zeros for first 16 LEDs
  assert.equal(pkts[0].payload[3], 0);
  assert.equal(pkts[0].payload[4], 0);
  assert.equal(pkts[0].payload[5], 0);

  const restored = sortPortsByPhysicalId(reordered);
  assert.deepEqual(
    restored.map((p) => p.portId),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
});

