import React, { useEffect, useState } from 'react';
import {
  ChannelOrder,
  hexToRgb,
  MAX_HUB_POWER_WATTS,
  rgbToHex,
  SAFE_BRIGHTNESS_CAP,
} from '../hid/asiahorseProtocol';
import { AlertTriangle, Lock, ShieldCheck, Unlock } from 'lucide-react';

interface ColorControlProps {
  primaryColorHex: string;
  secondaryColorHex: string;
  onChangePrimaryColor: (hex: string) => void;
  onChangeSecondaryColor: (hex: string) => void;
  channelOrder: ChannelOrder;
  onChangeChannelOrder: (order: ChannelOrder) => void;
  brightnessPercent: number;
  onChangeBrightness: (percent: number) => void;
  unlockFullPower: boolean;
  onToggleUnlockFullPower: (unlock: boolean) => void;
  powerEstimate: {
    totalWatts: number;
    currentAmps: number;
    loadPercentage: number;
    isOverloadWarning: boolean;
    activeLeds: number;
  };
  onApplyStaticToAllPorts: () => void;
}

const CURATED_SWATCHES = [
  { label: 'Jonsbo Cyan', hex: '#00F5D4' },
  { label: 'Ice Blue', hex: '#38BDF8' },
  { label: 'Amber Gold', hex: '#F59E0B' },
  { label: 'Crimson Core', hex: '#F43F5E' },
  { label: 'Emerald Mint', hex: '#10B981' },
  { label: 'Royal Violet', hex: '#8B5CF6' },
  { label: 'Pure White (Max Draw)', hex: '#FFFFFF' },
];

export const ColorControl: React.FC<ColorControlProps> = ({
  primaryColorHex,
  secondaryColorHex,
  onChangePrimaryColor,
  onChangeSecondaryColor,
  channelOrder,
  onChangeChannelOrder,
  brightnessPercent,
  onChangeBrightness,
  unlockFullPower,
  onToggleUnlockFullPower,
  powerEstimate,
  onApplyStaticToAllPorts,
}) => {
  const rgb = hexToRgb(primaryColorHex);
  const maxSliderValue = unlockFullPower ? 100 : SAFE_BRIGHTNESS_CAP * 100;
  const [hexDraft, setHexDraft] = useState<string>(primaryColorHex);
  const [rgbDraft, setRgbDraft] = useState<Partial<Record<'r' | 'g' | 'b', string>>>({});

  useEffect(() => {
    setHexDraft(primaryColorHex);
    setRgbDraft({});
  }, [primaryColorHex]);

  const handleHexChange = (rawValue: string) => {
    const cleaned = rawValue.toUpperCase().replace(/[^#0-9A-F]/g, '');
    const withHash = cleaned.startsWith('#') ? cleaned : `#${cleaned.replace(/#/g, '')}`;
    const sliced = withHash.slice(0, 7);
    setHexDraft(sliced);
    if (/^#[0-9A-F]{6}$/.test(sliced)) {
      onChangePrimaryColor(sliced);
    }
  };

  const handleRgbChange = (channel: 'r' | 'g' | 'b', rawValue: string) => {
    if (rawValue === '') {
      setRgbDraft((prev) => ({ ...prev, [channel]: '' }));
      return;
    }
    const parsed = parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(0, Math.min(255, parsed));
    setRgbDraft((prev) => ({ ...prev, [channel]: String(clamped) }));
    const next = { ...rgb, [channel]: clamped };
    onChangePrimaryColor(rgbToHex(next));
  };

  return (
    <section
      aria-labelledby="color-power-heading"
      className="w-full border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
        <div className="min-w-0">
          <h2
            id="color-power-heading"
            className="text-base font-semibold text-slate-100 font-display"
          >
            Kiểm soát Màu sắc &amp; Bảo vệ Công suất 20W
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Chuẩn hóa thứ tự kênh WS2812B ({channelOrder}) · Điện áp định mức 5V ARGB + 12V PWM
          </p>
        </div>

        <button
          type="button"
          onClick={onApplyStaticToAllPorts}
          className="px-3.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Đồng bộ màu xuống 10 cổng
        </button>
      </div>

      {/* Color Pickers & Channel Order */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <label htmlFor="primary-hex-input" className="font-medium">
              Màu chủ đạo (HEX / RGB)
            </label>
            <span className="font-mono text-slate-400 tabular-nums">
              {rgb.r}, {rgb.g}, {rgb.b}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              id="primary-color-picker"
              aria-label="Chọn màu chủ đạo"
              type="color"
              value={primaryColorHex}
              onChange={(e) => onChangePrimaryColor(e.target.value.toUpperCase())}
              className="w-10 h-10 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer shrink-0"
            />
            <input
              id="primary-hex-input"
              type="text"
              value={hexDraft}
              maxLength={7}
              onChange={(e) => handleHexChange(e.target.value)}
              onBlur={() => setHexDraft(primaryColorHex)}
              className="w-24 px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-amber-400"
            />

            <div className="grid grid-cols-3 gap-1.5 flex-1 min-w-[165px]">
              {(['r', 'g', 'b'] as const).map((ch) => (
                <div
                  key={ch}
                  className="flex items-center bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 focus-within:border-amber-400"
                >
                  <label
                    htmlFor={`rgb-channel-${ch}`}
                    className="text-[11px] font-mono text-slate-400 uppercase mr-1 select-none"
                  >
                    {ch}
                  </label>
                  <input
                    id={`rgb-channel-${ch}`}
                    aria-label={`Kênh màu ${ch.toUpperCase()}`}
                    type="number"
                    min={0}
                    max={255}
                    value={rgbDraft[ch] ?? String(rgb[ch])}
                    onChange={(e) => handleRgbChange(ch, e.target.value)}
                    onBlur={() =>
                      setRgbDraft((prev) => {
                        const next = { ...prev };
                        delete next[ch];
                        return next;
                      })
                    }
                    className="w-full text-xs font-mono text-right bg-transparent text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Secondary Gradient Color & Swatches */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <label
                htmlFor="secondary-color-picker"
                className="text-xs text-slate-400 whitespace-nowrap"
              >
                Màu phụ (Wave/Sync):
              </label>
              <input
                id="secondary-color-picker"
                type="color"
                value={secondaryColorHex}
                onChange={(e) => onChangeSecondaryColor(e.target.value.toUpperCase())}
                className="w-7 h-7 rounded bg-slate-950 border border-slate-700 cursor-pointer"
              />
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {secondaryColorHex}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {CURATED_SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                onClick={() => onChangePrimaryColor(sw.hex)}
                title={`${sw.label} (${sw.hex})`}
                aria-label={`Chọn màu ${sw.label}`}
                className={`h-7 px-2.5 rounded-md text-xs font-mono flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  primaryColorHex.toUpperCase() === sw.hex
                    ? 'border-amber-400 bg-slate-800 text-slate-100'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                  style={{ backgroundColor: sw.hex }}
                />
                <span>{sw.hex}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Wire Channel Order (GRB vs RGB) & 20W Brightness Limiter */}
        <div className="flex flex-col justify-between gap-4 min-w-0 border-t md:border-t-0 md:border-l border-slate-800/80 pt-4 md:pt-0 md:pl-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
              <span className="text-xs font-medium text-slate-300">
                Thứ tự kênh byte (WS2812B)
              </span>
              <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
                Byte 5: {channelOrder === 'GRB' ? '0x01 (GRB)' : '0x02 (RGB)'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                title="Chuẩn GRB (Jonsbo WS2812B)"
                onClick={() => onChangeChannelOrder('GRB')}
                className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors truncate cursor-pointer ${
                  channelOrder === 'GRB'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Chuẩn GRB (WS2812B)
              </button>
              <button
                type="button"
                title="Chuẩn RGB (Direct 0x88)"
                onClick={() => onChangeChannelOrder('RGB')}
                className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors truncate cursor-pointer ${
                  channelOrder === 'RGB'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Chuẩn RGB
              </button>
            </div>
          </div>

          {/* Safe Brightness Slider (5% - 70% Cap with Unlock to 100%) */}
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="brightness-cap-slider" className="text-xs font-medium text-slate-300">
                Độ sáng ({unlockFullPower ? 'Mở khóa 100%' : 'Trần an toàn 70%'})
              </label>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-mono font-bold text-amber-400 tabular-nums">
                  {brightnessPercent}%
                </span>
                <button
                  type="button"
                  onClick={() => onToggleUnlockFullPower(!unlockFullPower)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    unlockFullPower
                      ? 'border-rose-500/60 bg-rose-950/50 text-rose-200 hover:bg-rose-900/60'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-slate-100'
                  }`}
                >
                  {unlockFullPower ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Khóa lại 70%</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Mở khóa 100%</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <input
              id="brightness-cap-slider"
              type="range"
              min={5}
              max={maxSliderValue}
              value={Math.min(brightnessPercent, maxSliderValue)}
              onChange={(e) => onChangeBrightness(parseInt(e.target.value, 10))}
              className="w-full accent-amber-500 cursor-pointer"
            />

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
              <span className="whitespace-nowrap">Min 5%</span>
              <span className="whitespace-nowrap">An toàn: 70%</span>
              <span className="whitespace-nowrap">Max 100% (20W)</span>
            </div>
          </div>
        </div>
      </div>

      {/* 20W Hardware Power Protection Bar */}
      <div className="border-t border-slate-800/80 pt-3.5 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            {powerEstimate.isOverloadWarning ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="font-medium">
              Công suất tiêu thụ ước tính trên 10 cổng ({powerEstimate.activeLeds} bóng LED):
            </span>
          </div>
          <div className="font-mono text-xs text-slate-200 tabular-nums">
            <span>{powerEstimate.totalWatts.toFixed(2)}W</span>
            <span className="text-slate-500 mx-1.5">/</span>
            <span>{MAX_HUB_POWER_WATTS.toFixed(1)}W Max</span>
            <span className="text-slate-500 mx-1.5">·</span>
            <span>{powerEstimate.currentAmps.toFixed(2)}A @ 5V</span>
            <span className="text-slate-500 mx-1.5">·</span>
            <span
              className={
                powerEstimate.isOverloadWarning ? 'text-amber-400 font-semibold' : 'text-emerald-400'
              }
            >
              {powerEstimate.loadPercentage}% tải
            </span>
          </div>
        </div>

        <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
          <div
            className={`h-full transition-transform duration-150 origin-left ${
              powerEstimate.totalWatts >= 18
                ? 'bg-rose-500'
                : powerEstimate.isOverloadWarning
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            style={{
              transform: `scaleX(${Math.min(1, powerEstimate.totalWatts / MAX_HUB_POWER_WATTS)})`,
            }}
          />
        </div>

        {powerEstimate.isOverloadWarning && (
          <p className="text-xs text-amber-300/90">
            Cảnh báo quá tải 20W: Khi bật màu trắng (#FFFFFF) hoặc độ sáng trên 70% trên tất cả 10
            cổng, mạch bảo vệ của ASIAHORSE UMBRA V2 có thể tự động hạ áp để chống sụt dòng.
          </p>
        )}
      </div>
    </section>
  );
};
