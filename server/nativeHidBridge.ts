/// <reference types="node" />
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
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
import { createDefaultPorts, renderAllPortsFrame } from '../src/engine/effectsEngine';

export interface BridgeEngineState {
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
  isTabVisible: boolean;
  bpm: number;
  cpuTemp: number;
  gpuTemp: number;
  reportId: number;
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

class NativeHidService {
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
  private streamInFlight = false;
  private lastStreamAt = 0;
  private lastReconnectAt = 0;
  private startTimeMs = Date.now();
  private userDisconnected = false;

  private status: BridgeStatusPayload = {
    available: true,
    connected: false,
    productId: 0xfe04,
    firmwareVersion: null,
    modelCode: null,
    detectedTopology: null,
    packetsSent: 0,
    lastError: null,
  };

  private state: BridgeEngineState = {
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
    isTabVisible: true,
    bpm: 124,
    cpuTemp: 48,
    gpuTemp: 58,
    reportId: 0x00,
  };

  constructor(private readonly scriptPath: string) {}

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
    if (this.status.connected && active) {
      try {
        const zeroPackets = buildUmbraDirectRgbPackets({
          ports: this.state.ports,
          portFrames: {},
          channelOrder: this.state.channelOrder,
          brightnessPercent: 0,
          unlockFullPower: false,
          reportId: this.state.reportId,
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

  public updateState(patch: Partial<BridgeEngineState>): void {
    this.state = { ...this.state, ...patch };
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
    return { ...this.status };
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
    res.write(`data: ${JSON.stringify(this.status)}\n\n`);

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
    if (this.clients.size > 0) return;
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
    }
    // Wait 3s so an F5 reload keeps LEDs seamless, but closing browser shuts down LEDs completely
    this.shutdownTimer = setTimeout(() => {
      this.shutdownTimer = null;
      if (this.clients.size === 0) {
        void this.disconnect(true);
      }
    }, 3000);
  }

  private broadcastStatus(): void {
    if (this.clients.size === 0) return;
    const msg = `data: ${JSON.stringify(this.status)}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(msg);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  private ensureStreamLoop(): void {
    if (this.streamTimer) return;
    let lastStatusPush = 0;

    this.streamTimer = setInterval(() => {
      if (this.streamInFlight) return;
      if (!this.status.connected) return;
      if (!this.state.engineRunning || this.state.panicBlackoutActive) return;
      if (!this.state.keepAliveOnSleep && !this.state.isTabVisible) return;

      const elapsedMs = Date.now() - this.startTimeMs;
      const audioLevels =
        this.state.isTabVisible && this.state.audioLevels
          ? this.state.audioLevels
          : sampleSyntheticAudio(elapsedMs, this.state.bpm);
      const screenZoneColors =
        this.state.isTabVisible && this.state.screenZoneColors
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
        reportId: this.state.reportId,
      });
      if (packets.length === 0) return;

      const baseMs = Math.round(1000 / this.state.fpsTarget);
      const safeHwMs = Math.ceil((packets.length * 1000) / UMBRA_TARGET_WRITES_PER_SEC);
      const now = Date.now();
      if (now - this.lastStreamAt < Math.max(baseMs, safeHwMs) - 2) {
        return;
      }

      this.streamInFlight = true;
      this.lastStreamAt = now;
      const b64List = packets
        .map((p) => Buffer.from(p.fullReportBytes).toString('base64'))
        .join(',');

      void this.sendWorkerCommand(`FRAME:${b64List}`)
        .then((resLine) => {
          if (resLine.startsWith('OK:FRAME:')) {
            this.status.packetsSent += packets.length;
            this.status.lastError = null;
          } else {
            this.status.connected = false;
            if (this.state.keepAliveOnSleep && !this.userDisconnected && now - this.lastReconnectAt > 2000) {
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
        });
    }, 16);
  }

  private stopStreamLoop(): void {
    if (this.streamTimer) {
      clearInterval(this.streamTimer);
      this.streamTimer = null;
    }
  }

  public dispose(): void {
    this.stopStreamLoop();
    if (this.shutdownTimer) {
      clearTimeout(this.shutdownTimer);
      this.shutdownTimer = null;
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

export function nativeHidBridgePlugin(): Plugin {
  let service: NativeHidService | null = null;

  return {
    name: 'umbra-native-hid-bridge',
    apply: 'serve',
    configureServer(server) {
      const scriptPath = path.resolve(__dirname, 'winHidWorker.ps1');
      service = new NativeHidService(scriptPath);

      server.httpServer?.on('close', () => {
        service?.dispose();
      });

      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0];
        if (!url || !url.startsWith('/api/hid/')) {
          return next();
        }

        if (url === '/api/hid/events' && req.method === 'GET') {
          service?.registerSseClient(res);
          return;
        }

        if (url === '/api/hid/status' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(service?.getStatus()));
          return;
        }

        if (url === '/api/hid/state' && req.method === 'POST') {
          const body = await readJsonBody(req);
          service?.updateState(body as Partial<BridgeEngineState>);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, status: service?.getStatus() }));
          return;
        }

        if (url === '/api/hid/stop' && req.method === 'POST') {
          service?.notifyBeaconStop();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        if (url === '/api/hid/action' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const action = String(body.action || '');
          let result: BridgeStatusPayload | undefined;
          if (action === 'connect') {
            result = await service?.connect();
          } else if (action === 'disconnect') {
            result = await service?.disconnect(true);
          } else if (action === 'queryTopology') {
            result = await service?.queryTopology();
          } else if (action === 'autoDetectLeds') {
            result = await service?.autoDetectLeds();
          } else if (action === 'panicOff') {
            result = await service?.sendPanicOff(Boolean(body.active));
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, status: result ?? service?.getStatus() }));
          return;
        }

        next();
      });
    },
  };
}
