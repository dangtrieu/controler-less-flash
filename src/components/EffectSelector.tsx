import React from 'react';
import { EffectType } from '../hid/asiahorseProtocol';

interface EffectSelectorProps {
  activeEffect: EffectType;
  onSelectEffect: (effect: EffectType) => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  fpsTarget: 30 | 60;
  onChangeFpsTarget: (fps: 30 | 60) => void;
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
    description: 'Vệt sao băng quét vòng quạt với đuôi tàn dần mượt trên nền màu phụ.',
  },
  {
    id: 'TheaterChase',
    name: 'Theater Chase',
    category: 'Động 60fps',
    description: 'Đuổi điểm 3 pha xoay tròn sắc nét, tối ưu độ tương phản LED không gamma.',
  },
  {
    id: 'Scanner',
    name: 'Cylon Scanner',
    category: 'Động 60fps',
    description: 'Tia sáng Gaussian quét qua lại hai chiều, đồng bộ đẹp khi nối chuỗi Merge.',
  },
  {
    id: 'Sparkle',
    name: 'Twinkle Sparkle',
    category: 'Động 60fps',
    description: 'Bùng sáng lấp lánh từng bóng ARGB theo nhịp tốc độ và mờ dần tự nhiên.',
  },
  {
    id: 'Fire',
    name: 'Thermal Ember',
    category: 'Động 60fps',
    description: 'Hiệu ứng lửa than hồng bập bùng đỏ → cam → vàng giữ công suất 5V ổn định.',
  },
  {
    id: 'BaoDaiGia',
    name: 'Bảo Đại Gia',
    category: 'Mix Độc quyền',
    description: 'Mix tia chạy kết hợp chớp nháy gắt màu chính/phụ, toàn bộ các bóng LED còn lại tắt hẳn.',
  },
  {
    id: 'FanRingChase',
    name: 'Đuổi Từng Fan (Xoay Vòng)',
    category: 'Vành quạt',
    description: 'Mỗi vòng quạt (16 LED) chạy vệt đuổi xoay tròn đồng thời, đổi sắc từ màu chính sang màu phụ.',
  },
  {
    id: 'SequentialFanChase',
    name: 'Đuổi Tuần Tự Từng Fan',
    category: 'Vành quạt',
    description: 'Chạy vệt LED xoay vòng lần lượt từng quạt một (Fan 1 → Fan cuối) rồi quay lại từ đầu.',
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

      {/* Animation Speed Control */}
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
      </div>
    </section>
  );
};
