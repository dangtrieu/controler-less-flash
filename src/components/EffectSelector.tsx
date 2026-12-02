import React from 'react';
import { ArrowLeftRight, Layers } from 'lucide-react';
import { EffectType } from '../hid/asiahorseProtocol';

interface EffectSelectorProps {
  activeEffect: EffectType;
  onSelectEffect: (effect: EffectType) => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  fpsTarget: 30 | 60;
  onChangeFpsTarget: (fps: 30 | 60) => void;
  reverseDirection: boolean;
  onToggleReverseDirection: () => void;
  dualRingSync: boolean;
  onToggleDualRingSync: () => void;
}

const EFFECTS_CATALOG: Array<{
  id: EffectType;
  name: string;
  category: string;
  description: string;
}> = [
  {
    id: 'Static',
    name: 'Static Color',
    category: 'Cơ bản',
    description: 'Xuất màu tĩnh chuẩn xác theo chuẩn GRB/RGB xuống toàn bộ bóng LED.',
  },
  {
    id: 'Rainbow',
    name: 'Rainbow Cycle',
    category: 'Động 60fps',
    description: 'Dải cầu vồng 360° xoay liên tục trên vành quạt Jonsbo ZA-120/ZA-360.',
  },
  {
    id: 'Wave',
    name: 'Dual-Tone Wave',
    category: 'Động 60fps',
    description: 'Sóng giao thoa mượt giữa màu chủ đạo và màu phụ theo pha cổng.',
  },
  {
    id: 'Breathing',
    name: 'Harmonic Breathing',
    category: 'Động 60fps',
    description: 'Nhịp thở điều hòa sin mượt mà, duy trì mức tiêu thụ điện thấp.',
  },
  {
    id: 'Meteor',
    name: 'Meteor Shower',
    category: 'Động 60fps',
    description: 'Vệt sao băng đầu sáng sắc nét, đuôi ngắt dứt khoát và toàn bộ LED khác tắt hẳn.',
  },
  {
    id: 'TheaterChase',
    name: 'Theater Chase',
    category: 'Động 60fps',
    description: 'Đuổi điểm 3 pha xoay tròn sắc nét, chỉ các điểm chạy sáng và LED khác tắt.',
  },
  {
    id: 'Scanner',
    name: 'Cylon Scanner',
    category: 'Động 60fps',
    description: 'Tia sáng Gaussian quét qua lại hai chiều, vùng ngoài tia tắt hoàn toàn.',
  },
  {
    id: 'Sparkle',
    name: 'Twinkle Sparkle',
    category: 'Động 60fps',
    description: 'Bùng sáng lấp lánh từng bóng ARGB theo nhịp tốc độ, các bóng khác tắt.',
  },
  {
    id: 'Fire',
    name: 'Thermal Ember',
    category: 'Động 60fps',
    description: 'Hiệu ứng lửa than hồng bập bùng đỏ → cam → vàng giữ công suất 5V ổn định.',
  },
  {
    id: 'MusicSync',
    name: 'Music Sync (Audio)',
    category: 'Đồng bộ',
    description: 'Phân tích dải tần Bass / Mid / Treble qua Web Audio AnalyserNode.',
  },
  {
    id: 'ScreenSync',
    name: 'Screen Sync (Curtain)',
    category: 'Đồng bộ',
    description: 'Lấy mẫu màu màn hình PC 30 FPS qua Canvas và ánh xạ vào không gian case.',
  },
  {
    id: 'TempSync',
    name: 'Smart Temp Control',
    category: 'Cảm biến',
    description: 'Đổi màu Xanh → Vàng → Đỏ theo ngưỡng nhiệt độ CPU (Port 1-5) & GPU (Port 6-10).',
  },
];

export const EffectSelector: React.FC<EffectSelectorProps> = ({
  activeEffect,
  onSelectEffect,
  speed,
  onChangeSpeed,
  fpsTarget,
  onChangeFpsTarget,
  reverseDirection,
  onToggleReverseDirection,
  dualRingSync,
  onToggleDualRingSync,
}) => {
  return (
    <section
      aria-labelledby="effect-engine-heading"
      className="w-full border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col justify-between gap-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800/80 pb-3.5">
        <div>
          <h2
            id="effect-engine-heading"
            className="text-base font-semibold text-slate-100 font-display"
          >
            Bộ máy Hiệu ứng Động (RGB Rendering Engine)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Vòng lặp tính toán khung hình {fpsTarget} FPS · Hỗ trợ gán hiệu ứng toàn cục hoặc độc lập
            từng cổng
          </p>
        </div>

        {/* Frame rate selector */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeFpsTarget(30)}
            className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              fpsTarget === 30
                ? 'bg-slate-800 text-amber-400 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            30 FPS
          </button>
          <button
            type="button"
            onClick={() => onChangeFpsTarget(60)}
            className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              fpsTarget === 60
                ? 'bg-slate-800 text-amber-400 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            60 FPS
          </button>
        </div>
      </div>

      {/* Effect Selection Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {EFFECTS_CATALOG.map((item) => {
          const isSelected = activeEffect === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectEffect(item.id)}
              className={`text-left p-3 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 cursor-pointer ${
                isSelected
                  ? 'border-amber-400 bg-slate-800/90 text-slate-100'
                  : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div>
                <div className="text-[11px] text-slate-400 truncate">
                  <span>{item.category}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{item.id}</span>
                </div>
                <div className="text-sm font-semibold text-slate-100 mt-0.5 font-display truncate">
                  {item.name}
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-snug line-clamp-2">{item.description}</p>
            </button>
          );
        })}
      </div>

      {/* Animation Speed & Direction Control */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-800/80">
        <div className="flex items-center gap-3 flex-1 min-w-[220px]">
          <label
            htmlFor="effect-speed-slider"
            className="text-xs font-medium text-slate-300 whitespace-nowrap"
          >
            Tốc độ chuyển động:
          </label>
          <input
            id="effect-speed-slider"
            type="range"
            min={5}
            max={100}
            value={speed}
            onChange={(e) => onChangeSpeed(parseInt(e.target.value, 10))}
            className="flex-1 accent-amber-500 cursor-pointer"
          />
          <span className="text-xs font-mono text-amber-400 w-10 text-right tabular-nums">
            {speed}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDualRingSync}
            aria-pressed={dualRingSync}
            title="Đồng bộ vòng LED ngoài và LED cánh bên trong của mỗi quạt để cả hai chạy cùng lúc thay vì chạy lần lượt"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              dualRingSync
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/70 hover:bg-emerald-900/80'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{dualRingSync ? 'Ngoài + Trong Fan: CÙNG NHAU' : 'Ngoài + Trong Fan: NỐI TIẾP'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleReverseDirection}
            aria-pressed={reverseDirection}
            title="Đảo ngược chiều chạy của hiệu ứng LED (Thuận / Ngược)"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              reverseDirection
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/50 hover:bg-amber-500/25'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>{reverseDirection ? 'Chiều chạy: Đảo ngược ↺' : 'Chiều chạy: Thuận ↻'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
