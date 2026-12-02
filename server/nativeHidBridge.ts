/// <reference types="node" />
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import {
  buildUmbraDirectRgbPackets,
  ChannelOrder,
  EffectType,
  parseUmbraInfoReply,
  parseUmbraTopologyReply,
  PortConfig,
  RGBColor,
  UMBRA_TARGET_WRITES_PER_SEC,
  UmbraTopologyRecord,
} from '../src/hid/asiahorseProtocol';
import {
  createDefaultPersistedState,
  PersistedStudioState,
  renderAllPortsFrame,
  sanitizePersistedState,
} from '../src/engine/effectsEngine';

export interface BridgeEngineState extends PersistedStudioState {
  isTabVisible: boolean;
  audioLevels?: { bass: number; mid: number; treble: number };
  screenZoneColors?: RGBColor[];
}

export interface BridgeStatusPayload {
  available: boolean;
  connected: boolean;
  productId: number;
  firmwareVersion: string | null;
  modelCode: number | null;
  detectedTopology: UmbraTopologyRecord[] | null;
  packetsSent: number;
  lastError: string | null;
  hasPersistedState: boolean;
  startupEnabled: boolean;
  stateFilePath: string;
}

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(THIS_DIR, '..');

export function getStateStoragePath(): string {
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'UmbraRgbStudio', 'state.json');
}

export function getStartupVbsPath(): string {
  const appData =
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(
    appData,
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    'UmbraRgbStudio.vbs'
  );
}

function sampleSyntheticAudio(timestampMs: number, bpm: number) {
  const beatPeriodSec = 60 / Math.max(60, Math.min(200, bpm));
  const t = timestampMs / 1000;
  const beatPhase = (t % beatPeriodSec) / beatPeriodSec;
  const kick = Math.pow(Math.max(0, 1 - beatPhase * 2.4), 2);
  return {
    bass: Math.min(1, 0.25 + 0.75 * kick),
    mid: Math.min(1, 0.2 + 0.65 * Math.abs(Math.sin(t * Math.PI * 2.2))),
    treble: Math.min(1, 0.15 + 0.75 * Math.abs(Math.sin(t * Math.PI * 5.5 + 1.1))),
  };
}

function sampleSyntheticScreenZones(timestampMs: number): RGBColor[] {
  const t = timestampMs / 1000;
  const zones: RGBColor[] = [];
  for (let z = 0; z < 8; z++) {
    const phase = t * 1.4 + z * 0.7;
    zones.push({
      r: Math.round(70 + 160 * (0.5 + 0.5 * Math.sin(phase))),
      g: Math.round(90 + 150 * (0.5 + 0.5 * Math.cos(phase * 0.8))),
      b: Math.round(140 + 110 * (0.5 + 0.5 * Math.sin(phase * 1.2 + 1.5))),
    });
  }
  return zones;
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const txt = Buffer.concat(chunks).toString('utf8');
        resolve(txt ? (JSON.parse(txt) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function extractPersistedSlice(state: BridgeEngineState): PersistedStudioState {
  return {
    ports: state.ports,
    activeEffect: state.activeEffect,
    primaryColorHex: state.primaryColorHex,
    secondaryColorHex: state.secondaryColorHex,
    speed: state.speed,
    brightnessPercent: state.brightnessPercent,
    unlockFullPower: state.unlockFullPower,
    channelOrder: state.channelOrder,
    fpsTarget: state.fpsTarget,
    engineRunning: state.engineRunning,
    panicBlackoutActive: state.panicBlackoutActive,
    keepAliveOnSleep: state.keepAliveOnSleep,
    keepRunningOnClose: state.keepRunningOnClose,
    reverseDirection: state.reverseDirection,
    dualRingSync: state.dualRingSync,
    bpm: state.bpm,
    cpuTemp: state.cpuTemp,
    gpuTemp: state.gpuTemp,
    adapterConfig: state.adapterConfig,
    updatedAt: state.updatedAt,
  };
}

export class NativeHidService {
  private worker: ChildProcessWithoutNullStreams | null = null;
  private workerReady = false;
  private lineBuffer = '';
  private cmdQueue: Array<{
    resolve: (line: string) => void;
    reject: (err: Error) => void;
  }> = [];
  private clients = new Set<ServerResponse>();
  private shutdownTimer: NodeJS.Timeout | null = null;
  private streamTimer: NodeJS.Timeout | null = null;
  private streamImmediate: NodeJS.Immediate | null = null;
  private autoReconnectTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private streamInFlight = false;
  private lastStreamAt = 0;
  private lastReconnectAt = 0;
  private startTimeMs = Date.now();
  private userDisconnected = false;
  private hasPersistedState = false;
  private readonly statePath = getStateStoragePath();
  private readonly startupVbsPath = getStartupVbsPath();

  private status: BridgeStatusPayload;
  private state: BridgeEngineState;

  constructor(private readonly scriptPath: string) {
    const loaded = this.loadStateFromDisk();
    this.state = {
      ...loaded.state,
      isTabVisible: true,
    };
    this.hasPersistedState = loaded.hasPersistedState;
    this.status = {
      available: true,
      connected: false,
      productId: 0xfe04,
      firmwareVersion: null,
      modelCode: null,
      detectedTopology: null,
      packetsSent: 0,
      lastError: null,
      hasPersistedState: this.hasPersistedState,
      startupEnabled: this.checkStartupEnabled(),
      stateFilePath: this.statePath,
    };

    if (this.state.keepRunningOnClose) {
      void this.connect();
      this.ensureStreamLoop();
    }
    this.startAutoReconnectLoop();
  }

  private loadStateFromDisk(): {
    state: PersistedStudioState;
    hasPersistedState: boolean;
  } {
    try {
      if (fs.existsSync(this.statePath)) {
        const rawText = fs.readFileSync(this.statePath, 'utf8');
        if (rawText.trim()) {
          const parsed = JSON.parse(rawText) as unknown;
          return {
            state: sanitizePersistedState(parsed, createDefaultPersistedState()),
            hasPersistedState: true,
          };
        }
      }
    } catch {
      // Ignore corrupt/unreadable state file and fall back to defaults
    }
    return {
      state: createDefaultPersistedState(),
      hasPersistedState: false,
    };
  }

  private writeStateToDiskNow(): void {
    try {
      const dir = path.dirname(this.statePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.statePath}.tmp`;
      const payload = JSON.stringify(extractPersistedSlice(this.state), null, 2);
      fs.writeFileSync(tmpPath, payload, 'utf8');
      fs.renameSync(tmpPath, this.statePath);
    } catch {
      // Ignore disk write errors inside restricted test environments
    }
  }

  private schedulePersistState(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeStateToDiskNow();
    }, 150);
  }

  private checkStartupEnabled(): boolean {
    try {
      return fs.existsSync(this.startupVbsPath);
    } catch {
      return false;
    }
  }

  public setStartupEnabled(enabled: boolean): BridgeStatusPayload {
    try {
      if (enabled) {
        const startupDir = path.dirname(this.startupVbsPath);
        fs.mkdirSync(startupDir, { recursive: true });
        const nodeExe = process.execPath;
        const tsxCli = path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
        const serverEntry = path.join(THIS_DIR, 'standaloneServer.ts');
        const cmdLine = `""${nodeExe}"" ""${tsxCli}"" ""${serverEntry}""`;
        const vbsContent = [
          'Set WshShell = CreateObject("WScript.Shell")',
          `WshShell.CurrentDirectory = "${PROJECT_ROOT}"`,
          `WshShell.Run "${cmdLine}", 0, False`,
          '',
        ].join('\r\n');
        fs.writeFileSync(this.startupVbsPath, vbsContent, 'utf8');
      } else if (fs.existsSync(this.startupVbsPath)) {
        fs.unlinkSync(this.startupVbsPath);
      }
    } catch (err) {
      this.status.lastError =
        err instanceof Error ? err.message : 'Không thể cập nhật thư mục Startup Windows';
    }
    this.status.startupEnabled = this.checkStartupEnabled();
    this.broadcastStatus();
    return this.getStatus();
  }

  private startAutoReconnectLoop(): void {
    if (this.autoReconnectTimer) return;
    this.autoReconnectTimer = setInterval(() => {
      if (this.status.connected || this.userDisconnected) return;
      if (this.clients.size === 0 && !this.state.keepRunningOnClose) return;
      const now = Date.now();
      if (now - this.lastReconnectAt < 4500) return;
      this.lastReconnectAt = now;
      void this.connect();
    }, 2500);
  }

  private ensureWorker(): Promise<void> {
    if (this.worker && this.workerReady) {
      return Promise.resolve();
    }
    if (this.worker && !this.workerReady) {
      return new Promise((resolve) => {
        const check = setInterval(() => {
          if (this.workerReady || !this.worker) {
            clearInterval(check);
            resolve();
          }
        }, 50);
      });
    }

    return new Promise((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
      this.worker = child;
      this.workerReady = false;
      this.lineBuffer = '';

      const onData = (chunk: Buffer) => {
        this.lineBuffer += chunk.toString('utf8');
        let idx: number;
        while ((idx = this.lineBuffer.indexOf('\n')) >= 0) {
          const line = this.lineBuffer.slice(0, idx).replace(/\r$/, '').trim();
          this.lineBuffer = this.lineBuffer.slice(idx + 1);
          if (!line) continue;
          if (!this.workerReady && line === 'READY') {
            this.workerReady = true;
            resolve();
            continue;
          }
          const pending = this.cmdQueue.shift();
          if (pending) {
            pending.resolve(line);
          }
        }
      };

      child.stdout.on('data', onData);
      child.stderr.on('data', (d: Buffer) => {
        const msg = d.toString('utf8').trim();
        if (msg) {
          this.status.lastError = msg;
        }
      });
      child.on('exit', () => {
        this.worker = null;
        this.workerReady = false;
        this.status.connected = false;
        while (this.cmdQueue.length > 0) {
          this.cmdQueue.shift()?.reject(new Error('HID worker exited'));
        }
      });
      child.on('error', (err) => {
        this.worker = null;
        this.workerReady = false;
        reject(err);
      });
    });
  }

  private sendWorkerCommand(cmd: string): Promise<string> {
    return this.ensureWorker().then(
      () =>
        new Promise<string>((resolve, reject) => {
          if (!this.worker || !this.worker.stdin.writable) {
            reject(new Error('HID worker stdin unavailable'));
            return;
          }
          this.cmdQueue.push({ resolve, reject });
          this.worker.stdin.write(`${cmd}\n`);
        })
    );
  }

  private parseConnectedLine(line: string): boolean {
    if (!line.startsWith('OK:CONNECTED:')) {
      this.status.connected = false;
      this.status.lastError =
        line === 'ERR:NO_DEVICE'
          ? 'Chưa tìm thấy hub VID_1A86 (0xFE04/0xFE05) trên cổng USB.'
          : line;
      return false;
    }

    const parts = line.split(':');
    const pidHex = parts[2] || 'FE04';
    const infoB64 = parts[3] || '';
    const topoB64 = parts[4] || '';

    this.status.connected = true;
    this.status.productId = parseInt(pidHex, 16) || 0xfe04;
    this.status.lastError = null;

    if (infoB64) {
      const infoBytes = new Uint8Array(Buffer.from(infoB64, 'base64'));
      const info = parseUmbraInfoReply(infoBytes);
      if (info) {
        this.status.firmwareVersion = info.firmwareVersion;
        this.status.modelCode = info.modelCode;
      }
    }

    if (topoB64) {
      const topoBytes = new Uint8Array(Buffer.from(topoB64, 'base64'));
      const topo = parseUmbraTopologyReply(topoBytes);
      if (topo) {
        this.status.detectedTopology = topo;
      }
    }

    return true;
  }

  public async connect(): Promise<BridgeStatusPayload> {
    this.userDisconnected = false;
    try {
      const line = await this.sendWorkerCommand('INIT');
      this.parseConnectedLine(line);
      this.ensureStreamLoop();
    } catch (err) {
      this.status.connected = false;
      this.status.lastError = err instanceof Error ? err.message : 'Bridge connect error';
    }
    this.broadcastStatus();
    return this.getStatus();
  }

  public async disconnect(turnOffLeds = true): Promise<BridgeStatusPayload> {
    this.userDisconnected = true;
    this.stopStreamLoop();
    if (this.worker && this.workerReady) {
      try {
        await this.sendWorkerCommand(turnOffLeds ? 'CLOSE' : 'QUIT');
      } catch {
        // Ignore close errors
      }
    }
    this.status.connected = false;
    this.broadcastStatus();
    return this.getStatus();
  }

  public async queryTopology(): Promise<BridgeStatusPayload> {
    try {
      const line = await this.sendWorkerCommand('TOPO');
      if (line.startsWith('OK:TOPO:')) {
        const b64 = line.slice('OK:TOPO:'.length);
        if (b64) {
          const topo = parseUmbraTopologyReply(new Uint8Array(Buffer.from(b64, 'base64')));
          if (topo) {
            this.status.detectedTopology = topo;
            this.status.lastError = null;
          }
        }
      }
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'Topology error';
    }
    this.broadcastStatus();
    return this.getStatus();
  }

  public async autoDetectLeds(): Promise<BridgeStatusPayload> {
    try {
      const line = await this.sendWorkerCommand('AUTODETECT');
      this.parseConnectedLine(line);
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'Auto-detect error';
    }
    this.broadcastStatus();
    return this.getStatus();
  }

  public async sendPanicOff(active: boolean): Promise<BridgeStatusPayload> {
    this.state.panicBlackoutActive = active;
    this.state.updatedAt = Date.now();
    this.hasPersistedState = true;
    this.status.hasPersistedState = true;
    this.schedulePersistState();
    if (this.status.connected && active) {
      try {
        const zeroPackets = buildUmbraDirectRgbPackets({
          ports: this.state.ports,
          portFrames: {},
          channelOrder: this.state.channelOrder,
          brightnessPercent: 0,
          unlockFullPower: false,
          reportId: this.state.adapterConfig.reportId,
          forceZeroAll: true,
        });
        if (zeroPackets.length > 0) {
          const payloadArg = zeroPackets
            .map((p) => Buffer.from(p.fullReportBytes).toString('base64'))
            .join(',');
          await this.sendWorkerCommand(`FRAME:${payloadArg}`);
        }
        await this.sendWorkerCommand('OFF');
      } catch {
        // Ignore
      }
    } else if (this.status.connected && !active) {
      await this.connect();
    }
    this.broadcastStatus();
    return this.getStatus();
  }

  public getPersistedStateSnapshot(): {
    hasPersistedState: boolean;
    state: PersistedStudioState;
  } {
    return {
      hasPersistedState: this.hasPersistedState,
      state: extractPersistedSlice(this.state),
    };
  }

  public resetSavedState(): {
    hasPersistedState: boolean;
    state: PersistedStudioState;
    status: BridgeStatusPayload;
  } {
    const defaults = createDefaultPersistedState();
    this.state = {
      ...defaults,
      isTabVisible: this.state.isTabVisible,
    };
    this.hasPersistedState = false;
    this.status.hasPersistedState = false;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      if (fs.existsSync(this.statePath)) {
        fs.unlinkSync(this.statePath);
      }
    } catch {
      // Ignore delete error
    }
    this.broadcastStatus();
    return {
      hasPersistedState: false,
      state: defaults,
      status: this.getStatus(),
    };
  }

  public updateState(patch: Record<string, unknown>): void {
    const hasConfigChange =
      patch.ports !== undefined ||
      patch.activeEffect !== undefined ||
      patch.primaryColorHex !== undefined ||
      patch.secondaryColorHex !== undefined ||
      patch.speed !== undefined ||
      patch.brightnessPercent !== undefined ||
      patch.unlockFullPower !== undefined ||
      patch.channelOrder !== undefined ||
      patch.fpsTarget !== undefined ||
      patch.engineRunning !== undefined ||
      patch.panicBlackoutActive !== undefined ||
      patch.keepAliveOnSleep !== undefined ||
      patch.keepRunningOnClose !== undefined ||
      patch.reverseDirection !== undefined ||
      patch.dualRingSync !== undefined ||
      patch.bpm !== undefined ||
      patch.cpuTemp !== undefined ||
      patch.gpuTemp !== undefined ||
      patch.adapterConfig !== undefined ||
      patch.reportId !== undefined;

    if (hasConfigChange) {
      const normalizedPatch: Record<string, unknown> = { ...patch };
      if (typeof patch.reportId === 'number' && !patch.adapterConfig) {
        normalizedPatch.adapterConfig = {
          ...this.state.adapterConfig,
          reportId: patch.reportId & 0xff,
        };
      }
      const nextPersisted = sanitizePersistedState(
        {
          ...normalizedPatch,
          updatedAt:
            typeof patch.updatedAt === 'number' && patch.updatedAt > 0
              ? patch.updatedAt
              : Date.now(),
        },
        extractPersistedSlice(this.state)
      );
      this.state = {
        ...this.state,
        ...nextPersisted,
      };
      this.hasPersistedState = true;
      this.status.hasPersistedState = true;
      this.schedulePersistState();
    }

    if (typeof patch.isTabVisible === 'boolean') {
      this.state.isTabVisible = patch.isTabVisible;
    }
    if (patch.audioLevels && typeof patch.audioLevels === 'object') {
      this.state.audioLevels = patch.audioLevels as BridgeEngineState['audioLevels'];
    }
    if (Array.isArray(patch.screenZoneColors)) {
      this.state.screenZoneColors = patch.screenZoneColors as RGBColor[];
    }

    if (!this.status.connected && !this.userDisconnected && this.clients.size > 0) {
      const now = Date.now();
      if (now - this.lastReconnectAt > 3000) {
        this.lastReconnectAt = now;
        void this.connect();
      }
    }
    this.ensureStreamLoop();
  }

  public getStatus(): BridgeStatusPayload {
    return {
      ...this.status,
      startupEnabled: this.checkStartupEnabled(),
    };
  }

  public registerSseClient(res: ServerResponse): void {
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
      this.shutdownTimer = null;
    }
    this.clients.add(res);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(this.getStatus())}\n\n`);

    if (!this.status.connected && !this.userDisconnected) {
      void this.connect();
    }

    res.on('close', () => {
      this.clients.delete(res);
      this.scheduleShutdownIfNoClients();
    });
  }

  public notifyBeaconStop(): void {
    this.scheduleShutdownIfNoClients();
  }

  private scheduleShutdownIfNoClients(): void {
    if (this.clients.size > 0 || this.state.keepRunningOnClose) return;
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
    }
    // Wait 3s so an F5 reload keeps LEDs seamless, but closing browser shuts down LEDs when keepRunningOnClose is OFF
    this.shutdownTimer = setTimeout(() => {
      this.shutdownTimer = null;
      if (this.clients.size === 0 && !this.state.keepRunningOnClose) {
        void this.disconnect(true);
      }
    }, 3000);
  }

  private broadcastStatus(): void {
    if (this.clients.size === 0) return;
    const msg = `data: ${JSON.stringify(this.getStatus())}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(msg);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  private ensureStreamLoop(): void {
    if (this.streamTimer || this.streamImmediate) return;
    let lastStatusPush = 0;

    const scheduleTick = (delayMs: number) => {
      if (this.streamTimer) {
        clearTimeout(this.streamTimer);
        this.streamTimer = null;
      }
      if (this.streamImmediate) {
        clearImmediate(this.streamImmediate);
        this.streamImmediate = null;
      }
      if (delayMs <= 1) {
        this.streamImmediate = setImmediate(runTick);
      } else {
        this.streamTimer = setTimeout(runTick, delayMs);
      }
    };

    const runTick = () => {
      this.streamTimer = null;
      this.streamImmediate = null;
      if (this.streamInFlight) {
        scheduleTick(8);
        return;
      }
      if (!this.status.connected) {
        scheduleTick(250);
        return;
      }
      if (!this.state.engineRunning || this.state.panicBlackoutActive) {
        scheduleTick(50);
        return;
      }

      const effectiveVisible =
        this.clients.size === 0 ? true : this.state.isTabVisible;
      if (!this.state.keepAliveOnSleep && !effectiveVisible) {
        scheduleTick(60);
        return;
      }

      const elapsedMs = Date.now() - this.startTimeMs;
      const audioLevels =
        effectiveVisible && this.state.audioLevels
          ? this.state.audioLevels
          : sampleSyntheticAudio(elapsedMs, this.state.bpm);
      const screenZoneColors =
        effectiveVisible && this.state.screenZoneColors
          ? this.state.screenZoneColors
          : sampleSyntheticScreenZones(elapsedMs);

      const frames = renderAllPortsFrame(this.state.ports, {
        effect: this.state.activeEffect,
        primaryColorHex: this.state.primaryColorHex,
        secondaryColorHex: this.state.secondaryColorHex,
        speed: this.state.speed,
        brightnessPercent: this.state.brightnessPercent,
        unlockFullPower: this.state.unlockFullPower,
        channelOrder: this.state.channelOrder,
        timestampMs: elapsedMs,
        reverseDirection: this.state.reverseDirection,
        dualRingSync: this.state.dualRingSync,
        audioLevels,
        screenZoneColors,
        cpuTempCelsius: this.state.cpuTemp,
        gpuTempCelsius: this.state.gpuTemp,
      });

      const packets = buildUmbraDirectRgbPackets({
        ports: this.state.ports,
        portFrames: frames,
        channelOrder: this.state.channelOrder,
        brightnessPercent: this.state.brightnessPercent,
        unlockFullPower: this.state.unlockFullPower,
        reportId: this.state.adapterConfig.reportId,
      });
      if (packets.length === 0) {
        scheduleTick(40);
        return;
      }

      const baseMs = Math.round(1000 / this.state.fpsTarget);
      const safeHwMs = Math.ceil((packets.length * 1000) / UMBRA_TARGET_WRITES_PER_SEC);
      const targetIntervalMs = Math.max(baseMs, safeHwMs);
      const now = Date.now();
      const elapsedSinceLast = now - this.lastStreamAt;
      if (elapsedSinceLast < targetIntervalMs - 2) {
        scheduleTick(targetIntervalMs - elapsedSinceLast);
        return;
      }

      this.streamInFlight = true;
      this.lastStreamAt = now;
      const packedB64 = Buffer.concat(
        packets.map((p) => p.fullReportBytes)
      ).toString('base64');

      void this.sendWorkerCommand(`FRAMEBATCH:${targetIntervalMs}:${packedB64}`)
        .then((resLine) => {
          if (resLine.startsWith('OK:FRAME:')) {
            this.status.packetsSent += packets.length;
            this.status.lastError = null;
          } else {
            this.status.connected = false;
            if (
              (this.state.keepAliveOnSleep || this.state.keepRunningOnClose) &&
              !this.userDisconnected &&
              now - this.lastReconnectAt > 2000
            ) {
              this.lastReconnectAt = now;
              void this.connect();
            }
          }
          if (now - lastStatusPush > 250) {
            lastStatusPush = now;
            this.broadcastStatus();
          }
        })
        .catch(() => {
          this.status.connected = false;
        })
        .finally(() => {
          this.streamInFlight = false;
          const remaining = targetIntervalMs - (Date.now() - now);
          scheduleTick(remaining <= 1 ? 0 : remaining);
        });
    };

    scheduleTick(4);
  }

  private stopStreamLoop(): void {
    if (this.streamTimer) {
      clearTimeout(this.streamTimer);
      this.streamTimer = null;
    }
    if (this.streamImmediate) {
      clearImmediate(this.streamImmediate);
      this.streamImmediate = null;
    }
  }

  public dispose(): void {
    this.stopStreamLoop();
    if (this.autoReconnectTimer) {
      clearInterval(this.autoReconnectTimer);
      this.autoReconnectTimer = null;
    }
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
      this.shutdownTimer = null;
    }
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.writeStateToDiskNow();
    }
    if (this.worker) {
      try {
        this.worker.stdin.write('CLOSE\nQUIT\n');
        this.worker.kill();
      } catch {
        // Ignore
      }
      this.worker = null;
    }
  }
}

export function createNativeHidMiddleware(service: NativeHidService) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ): Promise<void> => {
    const url = req.url?.split('?')[0];
    if (!url || !url.startsWith('/api/hid/')) {
      next();
      return;
    }

    if (url === '/api/hid/events' && req.method === 'GET') {
      service.registerSseClient(res);
      return;
    }

    if (url === '/api/hid/status' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(service.getStatus()));
      return;
    }

    if (url === '/api/hid/state' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(service.getPersistedStateSnapshot()));
      return;
    }

    if (url === '/api/hid/state' && req.method === 'POST') {
      const body = await readJsonBody(req);
      service.updateState(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          status: service.getStatus(),
          state: service.getPersistedStateSnapshot().state,
        })
      );
      return;
    }

    if (url === '/api/hid/stop' && req.method === 'POST') {
      service.notifyBeaconStop();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/hid/action' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const action = String(body.action || '');
      let result: BridgeStatusPayload | undefined;
      if (action === 'connect') {
        result = await service.connect();
      } else if (action === 'disconnect') {
        result = await service.disconnect(true);
      } else if (action === 'queryTopology') {
        result = await service.queryTopology();
      } else if (action === 'autoDetectLeds') {
        result = await service.autoDetectLeds();
      } else if (action === 'panicOff') {
        result = await service.sendPanicOff(Boolean(body.active));
      } else if (action === 'setStartup') {
        result = service.setStartupEnabled(Boolean(body.enabled));
      } else if (action === 'resetSavedState') {
        result = service.resetSavedState().status;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, status: result ?? service.getStatus() }));
      return;
    }

    next();
  };
}

export function createDefaultNativeHidService(): NativeHidService {
  const scriptPath = path.resolve(THIS_DIR, 'winHidWorker.ps1');
  return new NativeHidService(scriptPath);
}

export function nativeHidBridgePlugin(): Plugin {
  let service: NativeHidService | null = null;

  return {
    name: 'umbra-native-hid-bridge',
    apply: 'serve',
    configureServer(server) {
      service = createDefaultNativeHidService();

      server.httpServer?.on('close', () => {
        service?.dispose();
      });

      const middleware = createNativeHidMiddleware(service);
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
  };
}
