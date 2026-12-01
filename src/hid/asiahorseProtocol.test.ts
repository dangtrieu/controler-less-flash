import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASIAHORSE_PID,
  ASIAHORSE_PID_FALLBACK,
  ASIAHORSE_SUPPORTED_PIDS,
  ASIAHORSE_VID,
  applyBrightnessScale,
  buildCh55xHidPacket,
  CH55X_PAYLOAD_SIZE,
  encodeColorChannels,
  estimateHubPowerWatts,
  hexToRgb,
  rgbToHex,
} from './asiahorseProtocol';
import {
  createDefaultPorts,
  renderAllPortsFrame,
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

