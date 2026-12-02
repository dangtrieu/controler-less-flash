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
  createDefaultPersistedState,
  createDefaultPorts,
  PersistedStudioState,
  renderAllPortsFrame,
  reorderPortsById,
  sanitizePersistedState,
  selectPreferredPersistedState,
  sortPortsByPhysicalId,
} from './engine/effectsEngine';
import {
  AudioScreenSyncController,
  AudioSpectrumData,
} from './engine/audioScreenSync';
import { startBackgroundFrameTicker } from './engine/frameTicker';
import { HeaderStatus } from './components/HeaderStatus';
import { ColorControl } from './components/ColorControl';
import { EffectSelector } from './components/EffectSelector';
import { PortGrid } from './components/PortGrid';
import { AdvancedSyncPanel } from './components/AdvancedSyncPanel';
import { ProtocolInspector } from './components/ProtocolInspector';
import { Cpu, Download, Play, Pause, PowerOff, RefreshCw, RotateCcw, ScanSearch, Usb } from 'lucide-react';

const LOCAL_STORAGE_KEY = 'rgb_sync_studio_umbra_v2_config_v2';

interface NativeBridgeStatus {
  available: boolean;
  connected: boolean;
  productId: number;
  firmwareVersion: string | null;
  modelCode: number | null;
  detectedTopology: UmbraTopologyRecord[] | null;
  packetsSent: number;
  lastError: string | null;
  hasPersistedState?: boolean;
  startupEnabled?: boolean;
  stateFilePath?: string;
}

function loadSavedStudioConfig(): PersistedStudioState | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return sanitizePersistedState(parsed, createDefaultPersistedState());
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
  const hasSavedConfigRef = useRef<boolean>(Boolean(savedConfig));
  const bridgeHydratedRef = useRef<boolean>(false);
  const bridgeAvailableRef = useRef<boolean>(false);
  const isHydratingFromBridgeRef = useRef<boolean>(false);
  const stateUpdatedAtRef = useRef<number>(savedConfig?.updatedAt ?? 0);

  const [activeSection, setActiveSection] = useState<
    'workspace' | 'ports' | 'sync' | 'protocol'
  >('workspace');

  const [connectionInfo, setConnectionInfo] = useState<HidConnectionInfo>(() =>
    hidManagerRef.current.getStatus()
  );
  const [bridgeStatus, setBridgeStatus] = useState<NativeBridgeStatus | null>(null);
  const bridgeTopologyAppliedRef = useRef<boolean>(false);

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
  const [unlockFullPower, setUnlockFullPower] = useState<boolean>(
    () => savedConfig?.unlockFullPower ?? false
  );
  const [panicBlackoutActive, setPanicBlackoutActive] = useState<boolean>(
    () => savedConfig?.panicBlackoutActive ?? false
  );

  const [activeEffect, setActiveEffect] = useState<EffectType>(
    () => savedConfig?.activeEffect || 'Rainbow'
  );
  const [speed, setSpeed] = useState<number>(() => savedConfig?.speed ?? 50);
  const [fpsTarget, setFpsTarget] = useState<30 | 60>(
    () => savedConfig?.fpsTarget ?? 60
  );
  const [engineRunning, setEngineRunning] = useState<boolean>(
    () => savedConfig?.engineRunning ?? true
  );

  const [adapterConfig, setAdapterConfig] = useState<Ch55xHeaderAdapterConfig>(
    () => savedConfig?.adapterConfig || DEFAULT_CH55X_ADAPTER
  );

  const [bpm, setBpm] = useState<number>(() => savedConfig?.bpm ?? 124);
  const [cpuTemp, setCpuTemp] = useState<number>(() => savedConfig?.cpuTemp ?? 48);
  const [gpuTemp, setGpuTemp] = useState<number>(() => savedConfig?.gpuTemp ?? 58);
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(
    null
  );
  const [liveAudioActive, setLiveAudioActive] = useState<boolean>(false);
  const [liveScreenActive, setLiveScreenActive] = useState<boolean>(false);

  const [timestampMs, setTimestampMs] = useState<number>(0);
  const [keepAliveOnSleep, setKeepAliveOnSleep] = useState<boolean>(
    () => savedConfig?.keepAliveOnSleep ?? true
  );
  const [keepRunningOnClose, setKeepRunningOnClose] = useState<boolean>(
    () => savedConfig?.keepRunningOnClose ?? true
  );
  const [reverseDirection, setReverseDirection] = useState<boolean>(
    () => savedConfig?.reverseDirection ?? false
  );
  const [dualRingSync, setDualRingSync] = useState<boolean>(
    () => savedConfig?.dualRingSync ?? true
  );
  const [backgroundWorkerActive, setBackgroundWorkerActive] = useState<boolean>(false);
  const [audioData, setAudioData] = useState<AudioSpectrumData>(() =>
    syncControllerRef.current.sampleAudioSpectrum(0, 124)
  );
  const [screenZones, setScreenZones] = useState<RGBColor[]>(() =>
    syncControllerRef.current.sampleScreenZones(0)
  );

  // Persist configuration to localStorage whenever ports, colors, or protocol adapter changes
  useEffect(() => {
    if (!isHydratingFromBridgeRef.current) {
      stateUpdatedAtRef.current = Date.now();
    }
    try {
      const toSave: PersistedStudioState = {
        ports,
        primaryColorHex,
        secondaryColorHex,
        channelOrder,
        brightnessPercent,
        unlockFullPower,
        activeEffect,
        speed,
        fpsTarget,
        engineRunning,
        panicBlackoutActive,
        adapterConfig,
        keepAliveOnSleep,
        keepRunningOnClose,
        reverseDirection,
        dualRingSync,
        bpm,
        cpuTemp,
        gpuTemp,
        updatedAt: stateUpdatedAtRef.current,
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
    unlockFullPower,
    activeEffect,
    speed,
    fpsTarget,
    engineRunning,
    panicBlackoutActive,
    adapterConfig,
    keepAliveOnSleep,
    keepRunningOnClose,
    reverseDirection,
    dualRingSync,
    bpm,
    cpuTemp,
    gpuTemp,
  ]);

  // Compute all 10 port LED frames for UI preview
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
      reverseDirection,
      dualRingSync,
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
    reverseDirection,
    dualRingSync,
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

  // Keep latest engine config accessible to the background Web Worker streaming loop
  const engineStateRef = useRef({
    ports,
    activeEffect,
    primaryColorHex,
    secondaryColorHex,
    speed,
    brightnessPercent,
    unlockFullPower,
    channelOrder,
    adapterConfig,
    bpm,
    cpuTemp,
    gpuTemp,
    keepAliveOnSleep,
    keepRunningOnClose,
    reverseDirection,
    dualRingSync,
  });
  engineStateRef.current = {
    ports,
    activeEffect,
    primaryColorHex,
    secondaryColorHex,
    speed,
    brightnessPercent,
    unlockFullPower,
    channelOrder,
    adapterConfig,
    bpm,
    cpuTemp,
    gpuTemp,
    keepAliveOnSleep,
    keepRunningOnClose,
    reverseDirection,
    dualRingSync,
  };

  const applyPersistedStateToUi = (nextState: PersistedStudioState) => {
    isHydratingFromBridgeRef.current = true;
    stateUpdatedAtRef.current = nextState.updatedAt;
    hasSavedConfigRef.current = true;
    setPorts(nextState.ports);
    setActiveEffect(nextState.activeEffect);
    setPrimaryColorHex(nextState.primaryColorHex);
    setSecondaryColorHex(nextState.secondaryColorHex);
    setSpeed(nextState.speed);
    setBrightnessPercent(nextState.brightnessPercent);
    setUnlockFullPower(nextState.unlockFullPower);
    setChannelOrder(nextState.channelOrder);
    setFpsTarget(nextState.fpsTarget);
    setEngineRunning(nextState.engineRunning);
    setPanicBlackoutActive(nextState.panicBlackoutActive);
    setKeepAliveOnSleep(nextState.keepAliveOnSleep);
    setKeepRunningOnClose(nextState.keepRunningOnClose);
    setReverseDirection(nextState.reverseDirection);
    setDualRingSync(nextState.dualRingSync);
    setBpm(nextState.bpm);
    setCpuTemp(nextState.cpuTemp);
    setGpuTemp(nextState.gpuTemp);
    setAdapterConfig(nextState.adapterConfig);
    window.setTimeout(() => {
      isHydratingFromBridgeRef.current = false;
    }, 0);
  };

  const effectiveConnectionInfo: HidConnectionInfo = useMemo(() => {
    if (bridgeStatus?.available && bridgeStatus.connected) {
      return {
        mode: 'native-bridge',
        vendorId: ASIAHORSE_VID,
        productId: bridgeStatus.productId || ASIAHORSE_PID,
        productName: 'ROBOBLOQ ARGB2 (Native OS HID Bridge)',
        reportId: adapterConfig.reportId,
        interfaceInfo: `Native HID Bridge · HID\\VID_1A86&PID_${(bridgeStatus.productId || ASIAHORSE_PID)
          .toString(16)
          .toUpperCase()}${
          bridgeStatus.firmwareVersion ? ` · FW ${bridgeStatus.firmwareVersion}` : ''
        }`,
        exclusiveLockVerified: true,
        packetsSent: bridgeStatus.packetsSent,
        lastError: bridgeStatus.lastError,
        webHidSupported: connectionInfo.webHidSupported,
        firmwareVersion: bridgeStatus.firmwareVersion,
        modelCode: bridgeStatus.modelCode,
        softwareControlEnabled: true,
        detectedTopology: bridgeStatus.detectedTopology,
        lastReplyHex: connectionInfo.lastReplyHex,
      };
    }
    return connectionInfo;
  }, [bridgeStatus, connectionInfo, adapterConfig.reportId]);

  const sendBridgeState = (visibleOverride?: boolean) => {
    const s = engineStateRef.current;
    const isTabVisible =
      visibleOverride ??
      (typeof document === 'undefined' || document.visibilityState === 'visible');
    void fetch('/api/hid/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ports: s.ports,
        activeEffect: s.activeEffect,
        primaryColorHex: s.primaryColorHex,
        secondaryColorHex: s.secondaryColorHex,
        speed: s.speed,
        brightnessPercent: s.brightnessPercent,
        unlockFullPower: s.unlockFullPower,
        channelOrder: s.channelOrder,
        fpsTarget,
        engineRunning,
        panicBlackoutActive,
        keepAliveOnSleep: s.keepAliveOnSleep,
        keepRunningOnClose: s.keepRunningOnClose,
        reverseDirection: s.reverseDirection,
        dualRingSync: s.dualRingSync,
        isTabVisible,
        bpm: s.bpm,
        cpuTemp: s.cpuTemp,
        gpuTemp: s.gpuTemp,
        adapterConfig: s.adapterConfig,
        reportId: s.adapterConfig.reportId,
        updatedAt: stateUpdatedAtRef.current,
      }),
    }).catch(() => {});
  };

  // Connect to local Native OS HID Bridge & sync disk-persisted config without overwriting saved ports on reconnect
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let needsResyncAfterReconnect = false;
    let disposed = false;

    void fetch('/api/hid/state')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            hasPersistedState?: boolean;
            state?: PersistedStudioState;
          } | null
        ) => {
          if (disposed) return;
          if (json?.state) {
            bridgeAvailableRef.current = true;
            const sanitizedServer = sanitizePersistedState(
              json.state,
              createDefaultPersistedState()
            );
            const preferred = selectPreferredPersistedState(
              savedConfig,
              sanitizedServer,
              Boolean(json.hasPersistedState)
            );
            if (preferred === sanitizedServer && json.hasPersistedState) {
              applyPersistedStateToUi(sanitizedServer);
            } else if (savedConfig) {
              hasSavedConfigRef.current = true;
            }
          }
          bridgeHydratedRef.current = true;
          sendBridgeState();
        }
      )
      .catch(() => {
        bridgeHydratedRef.current = true;
      });

    const connectSse = () => {
      if (disposed) return;
      try {
        es = new EventSource('/api/hid/events');
        es.onopen = () => {
          if (disposed) return;
          bridgeAvailableRef.current = true;
          if (needsResyncAfterReconnect && bridgeHydratedRef.current) {
            needsResyncAfterReconnect = false;
            sendBridgeState();
          }
        };
        es.onmessage = (event) => {
          if (disposed) return;
          try {
            const payload = JSON.parse(event.data) as NativeBridgeStatus;
            bridgeAvailableRef.current = Boolean(payload.available);
            setBridgeStatus(payload);
            if (payload.connected) {
              void hidManagerRef.current.disconnect();
              // Never overwrite user's saved port order/LEDs/enabled state on boot or reconnect
              if (
                !bridgeTopologyAppliedRef.current &&
                payload.detectedTopology &&
                !hasSavedConfigRef.current &&
                !payload.hasPersistedState
              ) {
                bridgeTopologyAppliedRef.current = true;
                applyHubTopology(payload.detectedTopology);
              }
            }
          } catch {
            // Ignore malformed SSE event
          }
        };
        es.onerror = () => {
          if (disposed) return;
          es?.close();
          es = null;
          needsResyncAfterReconnect = true;
          setBridgeStatus(null);
          if (reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connectSse();
            }, 2000);
          }
          void hidManagerRef.current.tryReconnectPairedHub().then((status) => {
            setConnectionInfo({ ...status });
            if (!hasSavedConfigRef.current) {
              applyHubTopology(status.detectedTopology);
            }
          });
        };
      } catch {
        void hidManagerRef.current.tryReconnectPairedHub().then((status) => {
          setConnectionInfo({ ...status });
          if (!hasSavedConfigRef.current) {
            applyHubTopology(status.detectedTopology);
          }
        });
      }
    };

    connectSse();

    const detachListeners = hidManagerRef.current.attachConnectionListeners(
      (status) => {
        if (!engineStateRef.current.keepAliveOnSleep && status.mode === 'webhid') {
          return;
        }
        setConnectionInfo({ ...status });
        if (!hasSavedConfigRef.current) {
          applyHubTopology(status.detectedTopology);
        }
      }
    );

    const handleVisibilityOrFocus = () => {
      const visible = document.visibilityState === 'visible';
      sendBridgeState(visible);
      if (visible && engineStateRef.current.keepAliveOnSleep) {
        void hidManagerRef.current.recoverAfterWake().then((status) => {
          setConnectionInfo({ ...status });
        });
      }
    };

    const handlePageUnload = () => {
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon('/api/hid/stop', '{}');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('beforeunload', handlePageUnload);
    window.addEventListener('pagehide', handlePageUnload);

    syncControllerRef.current.setOnScreenEnded(() => {
      setLiveScreenActive(false);
      setSyncStatusMessage('Đã dừng chia sẻ màn hình từ trình duyệt.');
    });

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      es?.close();
      detachListeners();
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('beforeunload', handlePageUnload);
      window.removeEventListener('pagehide', handlePageUnload);
      syncControllerRef.current.setOnScreenEnded(null);
      syncControllerRef.current.stopLiveAudio();
      syncControllerRef.current.stopLiveScreenCapture();
    };
  }, []);

  // Push config updates immediately to Native OS HID Bridge whenever user changes any setting
  useEffect(() => {
    if ((!bridgeStatus?.available && !bridgeAvailableRef.current) || !bridgeHydratedRef.current) {
      return;
    }
    hasSavedConfigRef.current = true;
    sendBridgeState();
  }, [
    bridgeStatus?.available,
    ports,
    activeEffect,
    primaryColorHex,
    secondaryColorHex,
    speed,
    brightnessPercent,
    unlockFullPower,
    channelOrder,
    fpsTarget,
    engineRunning,
    panicBlackoutActive,
    keepAliveOnSleep,
    keepRunningOnClose,
    reverseDirection,
    dualRingSync,
    bpm,
    cpuTemp,
    gpuTemp,
    adapterConfig,
  ]);

  // Hold a Web Lock while streaming & keepAliveOnSleep is ON so Chromium does not freeze or discard this tab
  useEffect(() => {
    if (!engineRunning || panicBlackoutActive || !keepAliveOnSleep) return;
    if (typeof navigator === 'undefined' || !navigator.locks?.request) return;

    let releaseLock: (() => void) | null = null;
    let released = false;

    void navigator.locks
      .request('rgb-sync-studio-background-keepalive', () => {
        return new Promise<void>((resolve) => {
          if (released) {
            resolve();
          } else {
            releaseLock = resolve;
          }
        });
      })
      .catch(() => {
        // Ignore lock errors on restricted contexts
      });

    return () => {
      released = true;
      releaseLock?.();
    };
  }, [engineRunning, panicBlackoutActive, keepAliveOnSleep]);

  // Background-resilient 30/60 FPS Web Worker loop: streams 0x88 packets even when tab is hidden / gaming (if keepAliveOnSleep is ON)
  useEffect(() => {
    if (!engineRunning || panicBlackoutActive) {
      setBackgroundWorkerActive(false);
      return;
    }

    const baseIntervalMs = Math.round(1000 / fpsTarget);
    let cancelled = false;
    let inFlight = false;
    let lastStreamAt = 0;
    let lastStatusSyncAt = 0;

    const ticker = startBackgroundFrameTicker(fpsTarget, ({ elapsedMs, wokeFromSleep }) => {
      if (cancelled) return;

      const snapshot = engineStateRef.current;
      const isVisible =
        typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!isVisible && !snapshot.keepAliveOnSleep) {
        return;
      }

      const sampledAudio = syncControllerRef.current.sampleAudioSpectrum(
        elapsedMs,
        snapshot.bpm
      );
      const sampledZones = syncControllerRef.current.sampleScreenZones(elapsedMs);

      if (isVisible) {
        setTimestampMs(elapsedMs);
        setAudioData(sampledAudio);
        setScreenZones(sampledZones);
      }

      if (bridgeStatus?.available && bridgeStatus.connected) {
        if (isVisible && (liveAudioActive || liveScreenActive)) {
          const nowSync = performance.now();
          if (nowSync - lastStreamAt >= 45) {
            lastStreamAt = nowSync;
            void fetch('/api/hid/state', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioLevels: {
                  bass: sampledAudio.bass,
                  mid: sampledAudio.mid,
                  treble: sampledAudio.treble,
                },
                screenZoneColors: sampledZones,
              }),
            }).catch(() => {});
          }
        }
        return;
      }

      if (inFlight) return;

      const computedFrames = renderAllPortsFrame(snapshot.ports, {
        effect: snapshot.activeEffect,
        primaryColorHex: snapshot.primaryColorHex,
        secondaryColorHex: snapshot.secondaryColorHex,
        speed: snapshot.speed,
        brightnessPercent: snapshot.brightnessPercent,
        unlockFullPower: snapshot.unlockFullPower,
        channelOrder: snapshot.channelOrder,
        timestampMs: elapsedMs,
        reverseDirection: snapshot.reverseDirection,
        dualRingSync: snapshot.dualRingSync,
        audioLevels: {
          bass: sampledAudio.bass,
          mid: sampledAudio.mid,
          treble: sampledAudio.treble,
        },
        screenZoneColors: sampledZones,
        cpuTempCelsius: snapshot.cpuTemp,
        gpuTempCelsius: snapshot.gpuTemp,
      });

      const packets = buildUmbraDirectRgbPackets({
        ports: snapshot.ports,
        portFrames: computedFrames,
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
      if (!wokeFromSleep && now - lastStreamAt < Math.max(baseIntervalMs, minHardwareIntervalMs) - 2) {
        return;
      }

      inFlight = true;
      lastStreamAt = now;
      void (async () => {
        try {
          if (wokeFromSleep && snapshot.keepAliveOnSleep) {
            await hidManagerRef.current.recoverAfterWake();
          }
          const ok = await hidManagerRef.current.sendFramePackets(packets);
          if (!ok && snapshot.keepAliveOnSleep && hidManagerRef.current.getStatus().mode === 'webhid') {
            await hidManagerRef.current.recoverAfterWake();
          }
          const syncInterval = isVisible ? 100 : 1000;
          if (!cancelled && now - lastStatusSyncAt >= syncInterval) {
            lastStatusSyncAt = now;
            setConnectionInfo({ ...hidManagerRef.current.getStatus() });
          }
        } finally {
          inFlight = false;
        }
      })();
    });

    setBackgroundWorkerActive(keepAliveOnSleep && ticker.isUsingWorker());

    return () => {
      cancelled = true;
      ticker.stop();
      setBackgroundWorkerActive(false);
    };
  }, [
    engineRunning,
    panicBlackoutActive,
    fpsTarget,
    keepAliveOnSleep,
    bridgeStatus?.available,
    bridgeStatus?.connected,
    liveAudioActive,
    liveScreenActive,
  ]);

  const callBridgeAction = async (
    action: string,
    extra: Record<string, unknown> = {}
  ): Promise<NativeBridgeStatus | null> => {
    try {
      const res = await fetch('/api/hid/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = (await res.json()) as { status?: NativeBridgeStatus };
      if (json.status) {
        setBridgeStatus(json.status);
        return json.status;
      }
    } catch {
      // Ignore bridge error
    }
    return null;
  };

  // Handler: Connect Native OS HID Bridge (local) or WebHID Device (HTTPS fallback)
  const handleConnectWebHid = async () => {
    if (bridgeStatus?.available) {
      await hidManagerRef.current.disconnect();
      const st = await callBridgeAction('connect');
      if (st?.detectedTopology && !hasSavedConfigRef.current && !st.hasPersistedState) {
        applyHubTopology(st.detectedTopology);
      }
      return;
    }
    const status = await hidManagerRef.current.requestRealHub();
    setConnectionInfo({ ...status });
    if (!hasSavedConfigRef.current) {
      applyHubTopology(status.detectedTopology);
    }
  };

  const handleDisconnectWebHid = async () => {
    if (bridgeStatus?.available && bridgeStatus.connected) {
      await callBridgeAction('disconnect');
      return;
    }
    const status = await hidManagerRef.current.disconnect();
    setConnectionInfo({ ...status });
  };

  const handleRefreshTopology = async () => {
    if (bridgeStatus?.available && bridgeStatus.connected) {
      const st = await callBridgeAction('queryTopology');
      if (st?.detectedTopology) {
        applyHubTopology(st.detectedTopology);
      }
      return;
    }
    const topo = await hidManagerRef.current.queryTopology();
    applyHubTopology(topo);
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  const handleAutoDetectLeds = async () => {
    if (bridgeStatus?.available && bridgeStatus.connected) {
      const st = await callBridgeAction('autoDetectLeds');
      if (st?.detectedTopology) {
        applyHubTopology(st.detectedTopology);
      }
      return;
    }
    const topo = await hidManagerRef.current.autoDetectLeds();
    applyHubTopology(topo);
    setConnectionInfo({ ...hidManagerRef.current.getStatus() });
  };

  // Handler: Panic / Off (Emergency immediate blackout of all ports + 0x06 Lights Off)
  const handlePanicOff = async () => {
    const nextPanic = !panicBlackoutActive;
    setPanicBlackoutActive(nextPanic);

    if (bridgeStatus?.available && bridgeStatus.connected) {
      await callBridgeAction('panicOff', { active: nextPanic });
      return;
    }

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
    if (bridgeStatus?.available && bridgeStatus.connected) {
      sendBridgeState();
      return;
    }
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

  // Handler: Reorder ports visually and for Merge sequence order
  const handleReorderPorts = (sourcePortId: number, targetPortId: number) => {
    setPorts((prev) => reorderPortsById(prev, sourcePortId, targetPortId));
  };

  // Handler: Restore physical Port 01 -> Port 10 order while preserving settings
  const handleResetPortOrder = () => {
    setPorts((prev) => sortPortsByPhysicalId(prev));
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
      staticFrames[port.portId] =
        port.ledCount > 0
          ? Array.from({ length: port.ledCount }, () => staticColor)
          : [];
    }

    const packets = buildUmbraDirectRgbPackets({
      ports: updatedPorts,
      portFrames: staticFrames,
      channelOrder,
      brightnessPercent,
      unlockFullPower,
      reportId: adapterConfig.reportId,
    });
    if (!(bridgeStatus?.available && bridgeStatus.connected)) {
      await hidManagerRef.current.sendFramePackets(packets);
      setConnectionInfo({ ...hidManagerRef.current.getStatus() });
    }
  };

  const handleSetAllRoutingMode = (mode: PortRoutingMode) => {
    setPanicBlackoutActive(false);
    setPorts((prev) => prev.map((p) => ({ ...p, routingMode: mode })));
  };

  const handleSetAllEnabled = (enabled: boolean) => {
    setPanicBlackoutActive(false);
    setPorts((prev) => prev.map((p) => ({ ...p, enabled })));
  };

  const handleSetAllReversed = (reversed: boolean) => {
    setPanicBlackoutActive(false);
    setPorts((prev) => prev.map((p) => ({ ...p, reversed })));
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
        reverseDirection,
        dualRingSync,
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
    hasSavedConfigRef.current = false;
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
    setKeepAliveOnSleep(true);
    setKeepRunningOnClose(true);
    setReverseDirection(false);
    setDualRingSync(true);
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
    if (bridgeStatus?.available) {
      void callBridgeAction('resetSavedState');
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
        connectionInfo={effectiveConnectionInfo}
        onConnectWebHid={handleConnectWebHid}
        onDisconnectWebHid={handleDisconnectWebHid}
        keepAliveOnSleep={keepAliveOnSleep}
        onToggleKeepAliveOnSleep={() => setKeepAliveOnSleep((prev) => !prev)}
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
              {(effectiveConnectionInfo.mode === 'webhid' ||
                effectiveConnectionInfo.mode === 'native-bridge') && (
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

              {bridgeStatus?.available && (
                <>
                  <button
                    type="button"
                    onClick={() => setKeepRunningOnClose((prev) => !prev)}
                    aria-pressed={keepRunningOnClose}
                    title="Khi BẬT: đóng trình duyệt vẫn giữ service Windows chạy LED liên tục. Khi TẮT: đóng trình duyệt sau 3 giây sẽ tắt LED."
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      keepRunningOnClose
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60 hover:bg-emerald-900/80'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <span>{keepRunningOnClose ? 'Đóng Web vẫn chạy: BẬT' : 'Đóng Web vẫn chạy: TẮT'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void callBridgeAction('setStartup', {
                        enabled: !bridgeStatus.startupEnabled,
                      })
                    }
                    aria-pressed={Boolean(bridgeStatus.startupEnabled)}
                    title="Đăng ký tự chạy ngầm service ngay khi mở máy Windows để đèn tự chạy đúng cấu hình cũ trước cả khi mở trình duyệt"
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      bridgeStatus.startupEnabled
                        ? 'bg-sky-950/80 text-sky-300 border-sky-700/60 hover:bg-sky-900/80'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{bridgeStatus.startupEnabled ? 'Tự chạy mở máy: BẬT' : 'Tự chạy mở máy: TẮT'}</span>
                  </button>
                </>
              )}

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
                  {effectiveConnectionInfo.mode === 'native-bridge'
                    ? `Native HID Connected (1A86:${effectiveConnectionInfo.productId.toString(16).toUpperCase()})`
                    : effectiveConnectionInfo.mode === 'webhid'
                    ? `USB Connected (1A86:${effectiveConnectionInfo.productId.toString(16).toUpperCase()})`
                    : 'Virtual USBFAN Ready (0xFE04)'}
                </span>
              </div>
              <div className="text-slate-400 mt-0.5 font-mono">
                {effectiveConnectionInfo.interfaceInfo}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800/90">
              <div className="text-slate-400">Chạy nền &amp; Độc quyền Endpoint</div>
              <div
                className={`text-sm font-semibold mt-0.5 font-mono ${
                  keepAliveOnSleep && (effectiveConnectionInfo.mode === 'native-bridge' || backgroundWorkerActive)
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {effectiveConnectionInfo.mode === 'native-bridge' && keepAliveOnSleep
                  ? 'Native OS Bridge ON'
                  : keepAliveOnSleep && backgroundWorkerActive
                  ? 'Web Worker Keep-Alive ON'
                  : 'Tạm ngưng khi ẩn tab / Sleep'}
              </div>
              <div className="text-slate-400 mt-0.5">
                {effectiveConnectionInfo.mode === 'native-bridge' && keepAliveOnSleep
                  ? keepRunningOnClose
                    ? 'Lưu cấu hình trên đĩa Windows · Chạy nền cả khi đóng Web · Mở máy tự đồng bộ lại'
                    : 'Toàn quyền Windows HID khi chơi game · Tự tắt khi đóng trình duyệt'
                  : keepAliveOnSleep
                  ? 'Giữ stream khi chuyển tab/game · Tự nối lại sau Sleep'
                  : 'Chỉ stream khi tab đang mở (đã tắt chạy nền)'}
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

          {bridgeStatus?.available && (
            <div className="px-3.5 py-2.5 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                Cấu hình (10 Port, thứ tự kênh, màu, hiệu ứng) tự động lưu trên đĩa Windows. Khi tắt
                nguồn PC (Shutdown), nguồn SATA cấp đèn ngắt nên LED tắt và chip CH55x không lưu
                hiệu ứng phần mềm; hãy bật{' '}
                <strong className="text-sky-300">Tự chạy mở máy</strong> để vừa khởi động Windows
                là tự kết nối &amp; chạy đúng cấu hình cũ ngay cả khi chưa mở trình duyệt.
              </span>
              {bridgeStatus.stateFilePath && (
                <span className="font-mono text-[11px] text-slate-500 truncate max-w-full">
                  {bridgeStatus.stateFilePath}
                </span>
              )}
            </div>
          )}

          {effectiveConnectionInfo.lastError && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-lg bg-amber-950/50 border border-amber-700/60 text-xs text-amber-200"
            >
              {effectiveConnectionInfo.lastError}
            </div>
          )}
        </section>

        {/* Color & 20W Power Control + Effect Engine */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-6 flex min-w-0">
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

          <div className="xl:col-span-6 flex min-w-0">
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
              reverseDirection={reverseDirection}
              onToggleReverseDirection={() => setReverseDirection((prev) => !prev)}
              dualRingSync={dualRingSync}
              onToggleDualRingSync={() => setDualRingSync((prev) => !prev)}
            />
          </div>
        </div>

        {/* 10 Independent ARGB Ports Grid (Jonsbo ZA-120 / ZA-360) */}
        <div id="ports">
          <PortGrid
            ports={ports}
            portFrames={portFrames}
            detectedTopology={effectiveConnectionInfo.detectedTopology}
            selectedPortId={selectedPortId}
            onSelectPort={setSelectedPortId}
            onUpdatePort={handleUpdatePort}
            onSyncPortsWithTopology={() =>
              applyHubTopology(effectiveConnectionInfo.detectedTopology)
            }
            onReorderPorts={handleReorderPorts}
            onResetPortOrder={handleResetPortOrder}
            onSetAllRoutingMode={handleSetAllRoutingMode}
            onSetAllEnabled={handleSetAllEnabled}
            onSetAllReversed={handleSetAllReversed}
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
            connectionInfo={effectiveConnectionInfo}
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
