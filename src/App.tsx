/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ASIAHORSE_PID,
  ASIAHORSE_VID,
  buildUmbraDirectRgbPackets,
  buildUmbraNativePacket,
  Ch55xHeaderAdapterConfig,
  ChannelOrder,
  DEFAULT_CH55X_ADAPTER,
  DEVICE_STRING,
  EffectType,
  estimateHubPowerWatts,
  hexToRgb,
  PortConfig,
  PortRoutingMode,
  RGBColor,
  UMBRA_CMD_INFO,
  UMBRA_TARGET_WRITES_PER_SEC,
  UmbraTopologyRecord,
} from './hid/asiahorseProtocol';
import { HidConnectionInfo, WebHidManager } from './hid/webHidManager';
import {
  createDefaultPorts,
  renderAllPortsFrame,
} from './engine/effectsEngine';
import {
  AudioScreenSyncController,
  AudioSpectrumData,
} from './engine/audioScreenSync';
import { HeaderStatus } from './components/HeaderStatus';
import { ColorControl } from './components/ColorControl';
import { EffectSelector } from './components/EffectSelector';
import { PortGrid } from './components/PortGrid';
import { AdvancedSyncPanel } from './components/AdvancedSyncPanel';
import { ProtocolInspector } from './components/ProtocolInspector';
import { Download, Play, Pause, PowerOff, RefreshCw, RotateCcw, ScanSearch, Usb } from 'lucide-react';

const LOCAL_STORAGE_KEY = 'rgb_sync_studio_umbra_v2_config_v2';

interface PersistedStudioConfig {
  ports: PortConfig[];
  primaryColorHex: string;
  secondaryColorHex: string;
  channelOrder: ChannelOrder;
  brightnessPercent: number;
  activeEffect: EffectType;
  speed: number;
  adapterConfig?: Ch55xHeaderAdapterConfig;
}

function loadSavedStudioConfig(): Partial<PersistedStudioConfig> | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedStudioConfig>;
  } catch {
    return null;
  }
}

export default function App() {
  const hidManagerRef = useRef<WebHidManager>(new WebHidManager());
  const syncControllerRef = useRef<AudioScreenSyncController>(
    new AudioScreenSyncController()
  );

  const savedConfig = useMemo(() => loadSavedStudioConfig(), []);

  const [activeSection, setActiveSection] = useState<
    'workspace' | 'ports' | 'sync' | 'protocol'
  >('workspace');

  const [connectionInfo, setConnectionInfo] = useState<HidConnectionInfo>(() =>
    hidManagerRef.current.getStatus()
  );

  const [ports, setPorts] = useState<PortConfig[]>(() =>
    savedConfig?.ports && savedConfig.ports.length === 10
      ? savedConfig.ports
      : createDefaultPorts()
  );
  const [selectedPortId, setSelectedPortId] = useState<number>(1);
  const [primaryColorHex, setPrimaryColorHex] = useState<string>(
    () => savedConfig?.primaryColorHex || '#00F5D4'
  );
  const [secondaryColorHex, setSecondaryColorHex] = useState<string>(
    () => savedConfig?.secondaryColorHex || '#38BDF8'
  );
  const [channelOrder, setChannelOrder] = useState<ChannelOrder>(
    () => savedConfig?.channelOrder || 'RGB'
  );
  const [brightnessPercent, setBrightnessPercent] = useState<number>(
    () => savedConfig?.brightnessPercent ?? 70
  );
  const [unlockFullPower, setUnlockFullPower] = useState<boolean>(false);
  const [panicBlackoutActive, setPanicBlackoutActive] = useState<boolean>(false);

  const [activeEffect, setActiveEffect] = useState<EffectType>(
    () => savedConfig?.activeEffect || 'Rainbow'
  );
  const [speed, setSpeed] = useState<number>(() => savedConfig?.speed ?? 50);
  const [fpsTarget, setFpsTarget] = useState<30 | 60>(60);
  const [engineRunning, setEngineRunning] = useState<boolean>(true);

  const [adapterConfig, setAdapterConfig] = useState<Ch55xHeaderAdapterConfig>(
    () => savedConfig?.adapterConfig || DEFAULT_CH55X_ADAPTER
  );

  const [bpm, setBpm] = useState<number>(124);
  const [cpuTemp, setCpuTemp] = useState<number>(48);
  const [gpuTemp, setGpuTemp] = useState<number>(58);
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(
    null
  );
  const [liveAudioActive, setLiveAudioActive] = useState<boolean>(false);
  const [liveScreenActive, setLiveScreenActive] = useState<boolean>(false);

  const [timestampMs, setTimestampMs] = useState<number>(0);
  const [audioData, setAudioData] = useState<AudioSpectrumData>(() =>
    syncControllerRef.current.sampleAudioSpectrum(0, 124)
  );
  const [screenZones, setScreenZones] = useState<RGBColor[]>(() =>
    syncControllerRef.current.sampleScreenZones(0)
  );

  // Persist configuration to localStorage whenever ports, colors, or protocol adapter changes
  useEffect(() => {
    try {
      const toSave: PersistedStudioConfig = {
        ports,
        primaryColorHex,
        secondaryColorHex,
        channelOrder,
        brightnessPercent,
        activeEffect,
        speed,
        adapterConfig,
      };
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    ports,
    primaryColorHex,
    secondaryColorHex,
    channelOrder,
    brightnessPercent,
    activeEffect,
    speed,
    adapterConfig,
  ]);

  // Real-time 30/60 FPS rendering loop
  useEffect(() => {
    if (!engineRunning || panicBlackoutActive) return;

    const intervalMs = Math.round(1000 / fpsTarget);
    const startOrigin = performance.now();

    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startOrigin;
      setTimestampMs(elapsed);

      const sampledAudio = syncControllerRef.current.sampleAudioSpectrum(
        elapsed,
        bpm
      );
      setAudioData(sampledAudio);

      const sampledZones = syncControllerRef.current.sampleScreenZones(elapsed);
      setScreenZones(sampledZones);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [engineRunning, panicBlackoutActive, fpsTarget, bpm]);

  // Compute all 10 port LED frames
  const portFrames = useMemo(() => {
    if (panicBlackoutActive) {
      const blackedOut: Record<number, RGBColor[]> = {};
      for (const p of ports) {
        blackedOut[p.portId] = Array.from({ length: p.ledCount }, () => ({
          r: 0,
          g: 0,
          b: 0,
        }));
      }
      return blackedOut;
    }

    return renderAllPortsFrame(ports, {
      effect: activeEffect,
      primaryColorHex,
      secondaryColorHex,
      speed,
      brightnessPercent,
      unlockFullPower,
      channelOrder,
      timestampMs,
      audioLevels: {
        bass: audioData.bass,
        mid: audioData.mid,
        treble: audioData.treble,
      },
      screenZoneColors: screenZones,
      cpuTempCelsius: cpuTemp,
      gpuTempCelsius: gpuTemp,
    });
  }, [
    panicBlackoutActive,
    ports,
    activeEffect,
    primaryColorHex,
    secondaryColorHex,
    speed,
    brightnessPercent,
    unlockFullPower,
    channelOrder,
    timestampMs,
    audioData,
    screenZones,
    cpuTemp,
    gpuTemp,
  ]);

  // Compute 20W power draw across 10 ports
  const powerEstimate = useMemo(() => {
    return estimateHubPowerWatts(
      ports,
      portFrames,
      panicBlackoutActive ? 0 : brightnessPercent,
      unlockFullPower
    );
  }, [ports, portFrames, panicBlackoutActive, brightnessPercent, unlockFullPower]);

  // Build 0x88 Direct RGB streaming packets (1-based index, additive checksum)
  const activeFramePackets = useMemo(() => {
    return buildUmbraDirectRgbPackets({
      ports,
      portFrames,
      channelOrder,
      brightnessPercent: panicBlackoutActive ? 0 : brightnessPercent,
      unlockFullPower,
      reportId: adapterConfig.reportId,
      forceZeroAll: panicBlackoutActive,
    });
  }, [
    ports,
    panicBlackoutActive,
    portFrames,
    adapterConfig.reportId,
    channelOrder,
    brightnessPercent,
    unlockFullPower,
  ]);

  const activePacket = useMemo(() => {
    if (activeFramePackets.length > 0) {
      return activeFramePackets[0];
    }
    return buildUmbraNativePacket(
      UMBRA_CMD_INFO,
      adapterConfig.reportId,
      channelOrder
    );
  }, [activeFramePackets, adapterConfig.reportId, channelOrder]);

  const applyHubTopology = (topology: UmbraTopologyRecord[] | null) => {
    if (!topology || topology.length === 0) return;
    const totalDetected = topology.reduce((acc, r) => acc + r.ledCount, 0);
    if (totalDetected <= 0) return;

    setPorts((prev) =>
      prev.map((p) => {
        const match = topology.find((t) => t.portId === p.portId);
        if (!match) return p;
        return {
          ...p,
          ledCount: match.ledCount,
          enabled: match.ledCount > 0,
        };
      })
    );
  };

  // Attempt to reconnect previously authorized WebHID USBFAN hub on startup & clean up listeners/media on unmount
  useEffect(() => {
    hidManagerRef.current.tryReconnectPairedHub().then((status) => {
      setConnectionInfo({ ...status });
      applyHubTopology(status.detectedTopology);
    });

    const detachDisconnect = hidManagerRef.current.attachDisconnectListener(
      (status) => {
        setConnectionInfo({ ...status });
      }
    );

    syncControllerRef.current.setOnScreenEnded(() => {
      setLiveScreenActive(false);
      setSyncStatusMessage('Đã dừng chia sẻ màn hình từ trình duyệt.');
    });

    return () => {
      detachDisconnect();
      syncControllerRef.current.setOnScreenEnded(null);
      syncControllerRef.current.stopLiveAudio();
      syncControllerRef.current.stopLiveScreenCapture();
    };
  }, []);

  // Keep latest frame state accessible to the real-time HID streaming interval
  const streamStateRef = useRef({
    ports,
    portFrames,
    adapterConfig,
    channelOrder,
    brightnessPercent,
    unlockFullPower,
  });
  streamStateRef.current = {
    ports,
    portFrames,
    adapterConfig,
    channelOrder,
    brightnessPercent,
    unlockFullPower,
  };

  // Real-time 30/60 FPS USB HID streaming loop using verified 0x88 Direct RGB protocol
  useEffect(() => {
    if (!engineRunning || panicBlackoutActive) return;

    const baseIntervalMs = Math.round(1000 / fpsTarget);
    let cancelled = false;
    let inFlight = false;
    let lastStreamAt = 0;

    const streamTick = async () => {
      if (cancelled || inFlight) return;
      const snapshot = streamStateRef.current;
      const packets = buildUmbraDirectRgbPackets({
        ports: snapshot.ports,
        portFrames: snapshot.portFrames,
        channelOrder: snapshot.channelOrder,
        brightnessPercent: snapshot.brightnessPercent,
        unlockFullPower: snapshot.unlockFullPower,
        reportId: snapshot.adapterConfig.reportId,
      });
      if (packets.length === 0) return;

      const minHardwareIntervalMs =
        hidManagerRef.current.getStatus().mode === 'webhid'
          ? Math.ceil((packets.length * 1000) / UMBRA_TARGET_WRITES_PER_SEC)
          : baseIntervalMs;
      const now = performance.now();
      if (now - lastStreamAt < Math.max(baseIntervalMs, minHardwareIntervalMs) - 2) {
        return;
      }

      inFlight = true;
      lastStreamAt = now;
      try {
        await hidManagerRef.current.sendFramePackets(packets);
        if (!cancelled) {
          setConnectionInfo({ ...hidManagerRef.current.getStatus() });
        }
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(() => {
      void streamTick();
    }, baseIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [engineRunning, panicBlackoutActive, fpsTarget]);

  // Handler: Request WebHID Device (VID 0x1A86, PID 0xFE04 / 0xFE05)
  const handleConnectWebHid = async () => {
    const status = await hidManagerRef.current.requestRealHub();
    setConnectionInfo({ ...status });
    applyHubTopology(status.detectedTopology);
  };

  const handleDisconnectWebHid = async () => {
    const status = await hidManagerRef.current.disconnect();
    setConnectionInfo({ ...status });
  };

  const handleRefreshTopology = async () => {
    const topo = await hidManagerRef.current.queryTopology();
    applyHubTopology(topo);
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  const handleAutoDetectLeds = async () => {
    const topo = await hidManagerRef.current.autoDetectLeds();
    applyHubTopology(topo);
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  // Handler: Panic / Off (Emergency immediate blackout of all ports + 0x06 Lights Off)
  const handlePanicOff = async () => {
    const nextPanic = !panicBlackoutActive;
    setPanicBlackoutActive(nextPanic);

    if (nextPanic) {
      const zeroPackets = buildUmbraDirectRgbPackets({
        ports,
        portFrames,
        channelOrder,
        brightnessPercent: 0,
        unlockFullPower: false,
        reportId: adapterConfig.reportId,
        forceZeroAll: true,
      });
      await hidManagerRef.current.sendFramePackets(zeroPackets);
      await hidManagerRef.current.sendLightsOff();
      setConnectionInfo({ ...hidManagerRef.current.getStatus() });
    } else {
      await hidManagerRef.current.enableSoftwareControl();
      setConnectionInfo({ ...hidManagerRef.current.getStatus() });
    }
  };

  // Handler: Send immediate full Direct RGB frame to hub
  const handleSendManualTestPacket = async () => {
    if (activeFramePackets.length > 0) {
      await hidManagerRef.current.sendFramePackets(activeFramePackets);
    } else {
      await hidManagerRef.current.sendFrameReport(
        activePacket.reportId,
        activePacket.payload
      );
    }
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  // Handler: Update individual port configuration
  const handleUpdatePort = (portId: number, patch: Partial<PortConfig>) => {
    setPanicBlackoutActive(false);
    setPorts((prev) =>
      prev.map((p) => (p.portId === portId ? { ...p, ...patch } : p))
    );
  };

  // Handler: Apply current primary static color to all ports & stream Direct RGB packets
  const handleApplyStaticToAllPorts = async () => {
    setPanicBlackoutActive(false);
    setActiveEffect('Static');
    const updatedPorts = ports.map((p) => ({
      ...p,
      customColor: primaryColorHex,
      routingMode: 'Sync' as const,
    }));
    setPorts(updatedPorts);

    const staticColor = hexToRgb(primaryColorHex);
    const staticFrames: Record<number, RGBColor[]> = {};
    for (const port of updatedPorts) {
      staticFrames[port.portId] = Array.from(
        { length: Math.max(1, port.ledCount) },
        () => staticColor
      );
    }

    const packets = buildUmbraDirectRgbPackets({
      ports: updatedPorts,
      portFrames: staticFrames,
      channelOrder,
      brightnessPercent,
      unlockFullPower,
      reportId: adapterConfig.reportId,
    });
    await hidManagerRef.current.sendFramePackets(packets);
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  const handleSetAllRoutingMode = (mode: PortRoutingMode) => {
    setPanicBlackoutActive(false);
    setPorts((prev) => prev.map((p) => ({ ...p, routingMode: mode })));
  };

  const handleSetAllEnabled = (enabled: boolean) => {
    setPanicBlackoutActive(false);
    setPorts((prev) => prev.map((p) => ({ ...p, enabled })));
  };

  const handleToggleUnlockFullPower = (unlock: boolean) => {
    setUnlockFullPower(unlock);
    if (!unlock && brightnessPercent > 70) {
      setBrightnessPercent(70);
    }
  };

  const handleToggleLiveAudio = async () => {
    setPanicBlackoutActive(false);
    if (syncControllerRef.current.isLiveAudioActive()) {
      syncControllerRef.current.stopLiveAudio();
      setLiveAudioActive(false);
      setSyncStatusMessage('Đã chuyển sang bộ tạo nhịp Bass/Treble tự động.');
    } else {
      const res = await syncControllerRef.current.startLiveAudio();
      setLiveAudioActive(syncControllerRef.current.isLiveAudioActive());
      setSyncStatusMessage(res.message);
    }
  };

  const handleToggleLiveScreen = async () => {
    setPanicBlackoutActive(false);
    if (syncControllerRef.current.isLiveScreenActive()) {
      syncControllerRef.current.stopLiveScreenCapture();
      setLiveScreenActive(false);
      setSyncStatusMessage('Đã tắt chia sẻ màn hình trực tiếp.');
    } else {
      const res = await syncControllerRef.current.startLiveScreenCapture();
      setLiveScreenActive(syncControllerRef.current.isLiveScreenActive());
      setSyncStatusMessage(res.message);
    }
  };

  const handleExportProfileJson = () => {
    const configPayload = {
      device: {
        name: 'ASIAHORSE UMBRA ARGB & PWM HUB (UMBRA V2)',
        deviceString: DEVICE_STRING,
        vid: `0x${ASIAHORSE_VID.toString(16).toUpperCase()}`,
        pid: `0x${ASIAHORSE_PID.toString(16).toUpperCase()}`,
        mcu: 'QinHeng CH55x',
      },
      adapterConfig,
      settings: {
        activeEffect,
        primaryColorHex,
        secondaryColorHex,
        channelOrder,
        brightnessPercent,
        unlockFullPower,
        speed,
        fpsTarget,
      },
      ports,
    };

    const blob = new Blob([JSON.stringify(configPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'asiahorse-umbra-v2-profile.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleResetDefaults = () => {
    setPanicBlackoutActive(false);
    setSelectedPortId(1);
    setPorts(createDefaultPorts());
    setPrimaryColorHex('#00F5D4');
    setSecondaryColorHex('#38BDF8');
    setChannelOrder('RGB');
    setBrightnessPercent(70);
    setUnlockFullPower(false);
    setActiveEffect('Rainbow');
    setSpeed(50);
    setFpsTarget(60);
    setEngineRunning(true);
    setBpm(124);
    setCpuTemp(48);
    setGpuTemp(58);
    setSyncStatusMessage(null);
    syncControllerRef.current.stopLiveAudio();
    syncControllerRef.current.stopLiveScreenCapture();
    setLiveAudioActive(false);
    setLiveScreenActive(false);
    setAdapterConfig(DEFAULT_CH55X_ADAPTER);
    try {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const handleNavigate = (
    section: 'workspace' | 'ports' | 'sync' | 'protocol'
  ) => {
    setActiveSection(section);
    const el = document.getElementById(section);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar Contract (3 zones) */}
      <HeaderStatus
        activeSection={activeSection}
        onNavigate={handleNavigate}
        connectionInfo={connectionInfo}
        onConnectWebHid={handleConnectWebHid}
        onDisconnectWebHid={handleDisconnectWebHid}
      />

      <main className="max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6 flex-1">
        {/* Hardware Identity & Telemetry Strip */}
        <section
          id="workspace"
          aria-label="Thông số phần cứng ASIAHORSE UMBRA V2"
          className="border border-slate-800 bg-slate-900/80 rounded-xl p-5 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-400 font-mono tabular-nums">
                <span>ASIAHORSE UMBRA ARGB &amp; PWM HUB (UMBRA V2)</span>
                <span aria-hidden="true"> · </span>
                <span>MCU: QinHeng CH55x</span>
                <span aria-hidden="true"> · </span>
                <span>VID: 0x1A86</span>
                <span aria-hidden="true"> · </span>
                <span>PID: 0xFE04 / 0xFE05</span>
                <span aria-hidden="true"> · </span>
                <span>HID\VID_1A86&amp;PID_FE04</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-100 mt-1 font-display">
                Bảng Điều khiển Trực tiếp USB HID &amp; Đồng bộ 10 Kênh Jonsbo ZA
              </h1>
            </div>

            {/* Hardware Engine Toolbar including Emergency Panic / Off */}
            <div className="flex flex-wrap items-center gap-2">
              {connectionInfo.mode === 'webhid' && (
                <>
                  <button
                    type="button"
                    onClick={handleRefreshTopology}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-sky-300 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Đọc Topology (01 FF)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleAutoDetectLeds}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    <span>Dò LED Hub (0x07)</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handlePanicOff}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  panicBlackoutActive
                    ? 'bg-rose-600 text-white border-rose-500 hover:bg-rose-500'
                    : 'bg-rose-950/70 text-rose-200 border-rose-700/60 hover:bg-rose-900/70'
                }`}
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>{panicBlackoutActive ? 'Đã Tắt LED (Bật lại)' : 'Panic / Off (Tắt LED)'}</span>
              </button>

              <button
                type="button"
                onClick={() => setEngineRunning((r) => !r)}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {engineRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-400" />
                    <span>Tạm dừng ({fpsTarget} FPS)</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Tiếp tục Render</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExportProfileJson}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất JSON</span>
              </button>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Mặc định</span>
              </button>
            </div>
          </div>

          {/* 4-Column Hardware Spec Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80 text-xs">
            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800/90">
              <div className="text-slate-400">Trạng thái Giao tiếp HID</div>
              <div className="text-sm font-semibold text-slate-100 mt-0.5 flex items-center gap-1.5 font-mono">
                <Usb className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {connectionInfo.mode === 'webhid'
                    ? `USB Connected (1A86:${connectionInfo.productId.toString(16).toUpperCase()})`
                    : 'Virtual USBFAN Ready (0xFE04)'}
                </span>
              </div>
              <div className="text-slate-400 mt-0.5 font-mono">
                {connectionInfo.interfaceInfo}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800/90">
              <div className="text-slate-400">Độc quyền Endpoint (Exclusive Lock)</div>
              <div className="text-sm font-semibold text-emerald-400 mt-0.5 font-mono">
                {connectionInfo.exclusiveLockVerified
                  ? 'Sẵn sàng ghi sendReport()'
                  : 'Đang chờ cấp quyền'}
              </div>
              <div className="text-slate-400 mt-0.5">
                Yêu cầu đóng AsiaHorse Center &amp; SignalRGB
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800/90">
              <div className="text-slate-400">Tải Nguồn 5V ARGB (Max 20W)</div>
              <div className="text-sm font-semibold text-amber-400 mt-0.5 font-mono tabular-nums">
                {powerEstimate.totalWatts.toFixed(2)}W / 20.0W ({powerEstimate.currentAmps.toFixed(2)}
                A)
              </div>
              <div className="text-slate-400 mt-0.5">
                Trần độ sáng:{' '}
                {panicBlackoutActive
                  ? '0% (Panic Blackout)'
                  : unlockFullPower
                  ? '100% (Đã mở khóa)'
                  : '70% (Bảo vệ quá tải)'}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800/90">
              <div className="text-slate-400">Khung Gói tin Direct RGB 0x88</div>
              <div className="text-sm font-semibold text-slate-100 mt-0.5 font-mono tabular-nums">
                {activeFramePackets.length > 0
                  ? `${activeFramePackets.length} gói · ${activePacket.channelOrder} · Sum 0x${activePacket.payload[63]
                      .toString(16)
                      .padStart(2, '0')
                      .toUpperCase()}`
                  : `Native 0x52 0x42 · ${activePacket.channelOrder}`}
              </div>
              <div className="text-slate-400 mt-0.5 font-mono truncate">
                {activePacket.hexPreview}
              </div>
            </div>
          </div>

          {connectionInfo.lastError && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-lg bg-amber-950/50 border border-amber-700/60 text-xs text-amber-200"
            >
              {connectionInfo.lastError}
            </div>
          )}
        </section>

        {/* Color & 20W Power Control + Effect Engine */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-6 flex">
            <ColorControl
              primaryColorHex={primaryColorHex}
              secondaryColorHex={secondaryColorHex}
              onChangePrimaryColor={(hex) => {
                setPanicBlackoutActive(false);
                setPrimaryColorHex(hex);
              }}
              onChangeSecondaryColor={(hex) => {
                setPanicBlackoutActive(false);
                setSecondaryColorHex(hex);
              }}
              channelOrder={channelOrder}
              onChangeChannelOrder={setChannelOrder}
              brightnessPercent={brightnessPercent}
              onChangeBrightness={(val) => {
                setPanicBlackoutActive(false);
                setBrightnessPercent(val);
              }}
              unlockFullPower={unlockFullPower}
              onToggleUnlockFullPower={handleToggleUnlockFullPower}
              powerEstimate={powerEstimate}
              onApplyStaticToAllPorts={handleApplyStaticToAllPorts}
            />
          </div>

          <div className="xl:col-span-6 flex">
            <EffectSelector
              activeEffect={activeEffect}
              onSelectEffect={(eff) => {
                setPanicBlackoutActive(false);
                setActiveEffect(eff);
              }}
              speed={speed}
              onChangeSpeed={setSpeed}
              fpsTarget={fpsTarget}
              onChangeFpsTarget={setFpsTarget}
            />
          </div>
        </div>

        {/* 10 Independent ARGB Ports Grid (Jonsbo ZA-120 / ZA-360) */}
        <div id="ports">
          <PortGrid
            ports={ports}
            portFrames={portFrames}
            selectedPortId={selectedPortId}
            onSelectPort={setSelectedPortId}
            onUpdatePort={handleUpdatePort}
            onSetAllRoutingMode={handleSetAllRoutingMode}
            onSetAllEnabled={handleSetAllEnabled}
          />
        </div>

        {/* Advanced Sync: Music Sync, Screen Sync 30 FPS, Smart Temp Control */}
        <div id="sync">
          <AdvancedSyncPanel
            activeEffect={activeEffect}
            onSelectEffect={(eff) => {
              setPanicBlackoutActive(false);
              setActiveEffect(eff);
            }}
            audioData={audioData}
            liveAudioActive={liveAudioActive}
            onToggleLiveAudio={handleToggleLiveAudio}
            bpm={bpm}
            onChangeBpm={setBpm}
            screenZones={screenZones}
            liveScreenActive={liveScreenActive}
            onToggleLiveScreen={handleToggleLiveScreen}
            cpuTemp={cpuTemp}
            gpuTemp={gpuTemp}
            onChangeCpuTemp={setCpuTemp}
            onChangeGpuTemp={setGpuTemp}
            syncStatusMessage={syncStatusMessage}
          />
        </div>

        {/* Low-level CH55x 65-Byte USB HID Packet Inspector & Protocol Adapter */}
        <div id="protocol">
          <ProtocolInspector
            packet={activePacket}
            connectionInfo={connectionInfo}
            adapterConfig={adapterConfig}
            onChangeAdapterConfig={(patch) =>
              setAdapterConfig((prev) => ({ ...prev, ...patch }))
            }
            onSendManualTestPacket={handleSendManualTestPacket}
          />
        </div>
      </main>

      <footer className="border-t border-slate-900 px-6 py-4 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-4">
        <div>
          RGB Sync Studio · Giao thức trực tiếp USB HID cho ASIAHORSE UMBRA ARGB &amp; PWM HUB
          (145mm × 57mm × 14.5mm)
        </div>
        <div className="font-mono tabular-nums">
          Nhánh A: WebHID Chromium (Vercel HTTPS) · Nhánh B: Tauri v2 Desktop (Rust hidapi)
        </div>
      </footer>
    </div>
  );
}
