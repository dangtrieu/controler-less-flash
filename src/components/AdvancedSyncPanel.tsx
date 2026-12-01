import React from 'react';
import { AudioSpectrumData } from '../engine/audioScreenSync';
import { EffectType, RGBColor, rgbToHex } from '../hid/asiahorseProtocol';
import { temperatureToThermalColor } from '../engine/effectsEngine';
import { Cpu, Disc, Monitor, Thermometer } from 'lucide-react';

interface AdvancedSyncPanelProps {
  activeEffect: EffectType;
  onSelectEffect: (effect: EffectType) => void;
  audioData: AudioSpectrumData;
  liveAudioActive: boolean;
  onToggleLiveAudio: () => void;
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  screenZones: RGBColor[];
  liveScreenActive: boolean;
  onToggleLiveScreen: () => void;
  cpuTemp: number;
  gpuTemp: number;
  onChangeCpuTemp: (temp: number) => void;
  onChangeGpuTemp: (temp: number) => void;
  syncStatusMessage: string | null;
}

export const AdvancedSyncPanel: React.FC<AdvancedSyncPanelProps> = ({
  activeEffect,
  onSelectEffect,
  audioData,
  liveAudioActive,
  onToggleLiveAudio,
  bpm,
  onChangeBpm,
  screenZones,
  liveScreenActive,
  onToggleLiveScreen,
  cpuTemp,
  gpuTemp,
  onChangeCpuTemp,
  onChangeGpuTemp,
  syncStatusMessage,
}) => {
  const cpuColorHex = rgbToHex(temperatureToThermalColor(cpuTemp));
  const gpuColorHex = rgbToHex(temperatureToThermalColor(gpuTemp));

  return (
    <section
      aria-labelledby="advanced-sync-heading"
      className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800/80 pb-3.5">
        <div>
          <h2
            id="advanced-sync-heading"
            className="text-base font-semibold text-slate-100 font-display"
          >
            Đồng bộ Nâng cao: Âm thanh · Màn hình 30 FPS · Nhiệt độ CPU/GPU
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Tích hợp Web Audio API (AnalyserNode), Canvas Screen Sampler và cảm biến nhiệt độ thông
            minh
          </p>
        </div>

        {syncStatusMessage && (
          <span className="text-xs text-amber-300 font-medium">{syncStatusMessage}</span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Music Sync (Web Audio API AnalyserNode) */}
        <div className="border border-slate-800 bg-slate-950/60 rounded-lg p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm font-display">
                <Disc className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Music Sync (AnalyserNode)</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Nguồn: {liveAudioActive ? 'Microphone / Tab Audio' : `Bộ tạo xung nhịp ${bpm} BPM`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectEffect('MusicSync');
                onToggleLiveAudio();
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                liveAudioActive
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {liveAudioActive ? 'Ngắt Micro' : 'Thu âm Micro'}
            </button>
          </div>

          {/* 16-Bar Spectrum Visualizer */}
          <div
            className="h-20 bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 flex items-end justify-between gap-1"
            aria-label="Phổ tần số âm thanh 16 kênh"
          >
            {audioData.bins.map((val, idx) => (
              <div
                key={idx}
                className="flex-1 bg-amber-400 rounded-t-xs transition-transform duration-75 origin-bottom"
                style={{
                  height: '100%',
                  transform: `scaleY(${Math.max(0.08, val)})`,
                }}
              />
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
              <span>Bass: {Math.round(audioData.bass * 100)}%</span>
              <span>Mid: {Math.round(audioData.mid * 100)}%</span>
              <span>Treble: {Math.round(audioData.treble * 100)}%</span>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="bpm-synth-slider" className="text-xs text-slate-400 whitespace-nowrap">
                Nhịp BPM:
              </label>
              <input
                id="bpm-synth-slider"
                type="range"
                min={70}
                max={180}
                value={bpm}
                onChange={(e) => {
                  onChangeBpm(parseInt(e.target.value, 10));
                  onSelectEffect('MusicSync');
                }}
                className="flex-1 accent-amber-500 cursor-pointer"
              />
              <span className="text-xs font-mono text-slate-200 w-14 text-right tabular-nums">
                {bpm} BPM
              </span>
            </div>
          </div>
        </div>

        {/* 2. Screen Sync / Curtain Mode (30 FPS Canvas Sampling) */}
        <div className="border border-slate-800 bg-slate-950/60 rounded-lg p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm font-display">
                <Monitor className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Screen Sync (Curtain 30 FPS)</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Lấy mẫu điểm ảnh 8 vùng màn hình qua thẻ Canvas ẩn
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectEffect('ScreenSync');
                onToggleLiveScreen();
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                liveScreenActive
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {liveScreenActive ? 'Dừng Chia sẻ' : 'Chia sẻ Màn hình'}
            </button>
          </div>

          {/* 8-Zone Ambient Curtain Matrix Preview */}
          <div className="grid grid-cols-4 gap-2 h-20 p-2 bg-slate-900/90 border border-slate-800 rounded-lg">
            {screenZones.slice(0, 8).map((zone, idx) => {
              const hex = rgbToHex(zone);
              return (
                <div
                  key={idx}
                  className="rounded border border-white/10 flex items-end justify-end p-1"
                  style={{ backgroundColor: hex }}
                >
                  <span className="text-[10px] font-mono bg-slate-950/80 text-slate-200 px-1 rounded tabular-nums">
                    Z{idx + 1}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tần số đẩy HID: 30 FPS (33.3ms)</span>
            <button
              type="button"
              onClick={() => onSelectEffect('ScreenSync')}
              className={`font-semibold cursor-pointer ${
                activeEffect === 'ScreenSync'
                  ? 'text-amber-400'
                  : 'text-slate-300 hover:text-white underline'
              }`}
            >
              {activeEffect === 'ScreenSync' ? 'Đang kích hoạt Curtain' : 'Kích hoạt Curtain Mode'}
            </button>
          </div>
        </div>

        {/* 3. Smart Temp Control (CPU / GPU Thermal Gradient) */}
        <div className="border border-slate-800 bg-slate-950/60 rounded-lg p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm font-display">
                <Thermometer className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Smart Temp Control</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Dải màu nhiệt độ: Xanh (&lt;50°C) → Vàng (65°C) → Đỏ (&gt;80°C)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectEffect('TempSync')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeEffect === 'TempSync'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {activeEffect === 'TempSync' ? 'Đang chạy Temp' : 'Bật Theo Nhiệt độ'}
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {/* CPU Temp Slider (Port 01 - 05) */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-slate-400" />
                  <span>CPU Package (Port 01–05)</span>
                </span>
                <span className="font-mono font-semibold text-slate-100 tabular-nums flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm inline-block"
                    style={{ backgroundColor: cpuColorHex }}
                  />
                  {cpuTemp}°C
                </span>
              </div>
              <input
                aria-label="Nhiệt độ CPU mô phỏng"
                type="range"
                min={32}
                max={95}
                value={cpuTemp}
                onChange={(e) => {
                  onChangeCpuTemp(parseInt(e.target.value, 10));
                  onSelectEffect('TempSync');
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* GPU Temp Slider (Port 06 - 10) */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-slate-400" />
                  <span>GPU Core Hotspot (Port 06–10)</span>
                </span>
                <span className="font-mono font-semibold text-slate-100 tabular-nums flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm inline-block"
                    style={{ backgroundColor: gpuColorHex }}
                  />
                  {gpuTemp}°C
                </span>
              </div>
              <input
                aria-label="Nhiệt độ GPU mô phỏng"
                type="range"
                min={32}
                max={95}
                value={gpuTemp}
                onChange={(e) => {
                  onChangeGpuTemp(parseInt(e.target.value, 10));
                  onSelectEffect('TempSync');
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          <div className="text-xs text-slate-400 flex items-center justify-between font-mono tabular-nums">
            <span>Tauri sysinfo: Ready</span>
            <span>CPU {cpuColorHex} · GPU {gpuColorHex}</span>
          </div>
        </div>
      </div>
    </section>
  );
};
