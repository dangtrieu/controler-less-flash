import React, { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import {
  ALL_EFFECT_TYPES,
  EffectType,
  FanModelPreset,
  FAN_MODEL_LED_COUNTS,
  PortConfig,
  PortRoutingMode,
  RGBColor,
  rgbToHex,
} from '../hid/asiahorseProtocol';

interface PortGridProps {
  ports: PortConfig[];
  portFrames: Record<number, RGBColor[]>;
  selectedPortId: number;
  onSelectPort: (portId: number) => void;
  onUpdatePort: (portId: number, patch: Partial<PortConfig>) => void;
  onReorderPorts: (sourcePortId: number, targetPortId: number) => void;
  onResetPortOrder: () => void;
  onSetAllRoutingMode: (mode: PortRoutingMode) => void;
  onSetAllEnabled: (enabled: boolean) => void;
}

const FAN_MODELS: FanModelPreset[] = [
  'Jonsbo ZA-120',
  'Jonsbo ZA-360',
  'ARGB Strip',
  'Custom',
];

const ROUTING_MODES: PortRoutingMode[] = ['Sync', 'Async', 'Merge'];

const EFFECT_OPTIONS = ALL_EFFECT_TYPES;

export const PortGrid: React.FC<PortGridProps> = ({
  ports,
  portFrames,
  selectedPortId,
  onSelectPort,
  onUpdatePort,
  onReorderPorts,
  onResetPortOrder,
  onSetAllRoutingMode,
  onSetAllEnabled,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'ENABLED' | PortRoutingMode>('ALL');
  const [ledDrafts, setLedDrafts] = useState<Record<number, string>>({});
  const [draggedPortId, setDraggedPortId] = useState<number | null>(null);
  const [dropTargetPortId, setDropTargetPortId] = useState<number | null>(null);

  const filteredPorts = ports.filter((p) => {
    if (filterMode === 'ALL') return true;
    if (filterMode === 'ENABLED') return p.enabled;
    return p.routingMode === filterMode;
  });

  const isCustomOrder = ports.some((p, idx) => p.portId !== idx + 1);
  const orderIndexMap = new Map<number, number>(
    ports.map((p, idx) => [p.portId, idx + 1])
  );

  const handleDragStart = (e: React.DragEvent, portId: number) => {
    setDraggedPortId(portId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(portId));
  };

  const handleDragOver = (e: React.DragEvent, targetPortId: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedPortId !== null && draggedPortId !== targetPortId) {
      setDropTargetPortId(targetPortId);
    }
  };

  const handleDrop = (e: React.DragEvent, targetPortId: number) => {
    e.preventDefault();
    const rawId = Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
    const sourcePortId = Number.isNaN(rawId) ? draggedPortId : rawId;
    if (sourcePortId !== null && sourcePortId !== targetPortId) {
      onReorderPorts(sourcePortId, targetPortId);
    }
    setDraggedPortId(null);
    setDropTargetPortId(null);
  };

  const handleDragEnd = () => {
    setDraggedPortId(null);
    setDropTargetPortId(null);
  };

  const totalActiveLeds = ports
    .filter((p) => p.enabled)
    .reduce((acc, p) => acc + p.ledCount, 0);

  return (
    <section
      aria-labelledby="port-grid-heading"
      className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div>
          <h2
            id="port-grid-heading"
            className="text-base font-semibold text-slate-100 font-display"
          >
            Sơ đồ 10 Cổng ARGB Độc lập (Port 01 – Port 10)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Thiết bị đầu cuối: Jonsbo ZA-120 (16 LED) / ZA-360 (48 LED) · ARGB 3-Pin (5V-D-G) · Tổng{' '}
            <span className="font-mono text-slate-200 tabular-nums">{totalActiveLeds}</span> bóng đang
            bật · Kéo thả hoặc bấm ↑/↓ để sắp xếp thứ tự chạy{' '}
            <span className="text-slate-300">Merge / Tuần tự quạt</span>
          </p>
        </div>

        {/* Batch Routing & Filter Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
            {(['ALL', 'ENABLED', 'Sync', 'Async', 'Merge'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilterMode(f)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === f
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f === 'ALL'
                  ? 'Tất cả (10)'
                  : f === 'ENABLED'
                  ? 'Đang bật'
                  : `Chế độ ${f}`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSetAllRoutingMode('Sync')}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Gộp Sync tất cả
            </button>
            <button
              type="button"
              onClick={() => onSetAllRoutingMode('Merge')}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Nối chuỗi Merge
            </button>
            <button
              type="button"
              onClick={() => onSetAllEnabled(true)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Bật cả 10 cổng
            </button>
            <button
              type="button"
              onClick={onResetPortOrder}
              disabled={!isCustomOrder}
              title="Đặt lại thứ tự hiển thị và chạy chuỗi về Port 01 – Port 10"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                isCustomOrder
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 cursor-pointer'
                  : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Thứ tự 01–10
            </button>
          </div>
        </div>
      </div>

      {/* Visual Chassis & Jonsbo Fan Ring Preview Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2.5">
        {ports.map((port, idx) => {
          const leds = portFrames[port.portId] || [];
          const sampleRing = Array.from({ length: 12 }, (_, ledIdx) => {
            if (!port.enabled || leds.length === 0) return '#1E293B';
            const c = leds[Math.floor((ledIdx / 12) * leds.length) % leds.length];
            return rgbToHex(c);
          });
          const isSelected = selectedPortId === port.portId;
          const isDragging = draggedPortId === port.portId;
          const isDropTarget = dropTargetPortId === port.portId;
          const portCode = `Port ${String(port.portId).padStart(2, '0')}`;

          return (
            <div
              key={port.portId}
              role="button"
              tabIndex={0}
              draggable
              onClick={() => onSelectPort(port.portId)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPort(port.portId);
                }
              }}
              onDragStart={(e) => handleDragStart(e, port.portId)}
              onDragOver={(e) => handleDragOver(e, port.portId)}
              onDrop={(e) => handleDrop(e, port.portId)}
              onDragEnd={handleDragEnd}
              aria-label={`Chọn ${portCode} - ${port.name} (vị trí #${idx + 1})`}
              title="Kéo thả để thay đổi thứ tự kênh Port"
              className={`p-2.5 rounded-lg border text-left transition-colors flex flex-col items-center gap-2 cursor-grab active:cursor-grabbing select-none ${
                isDropTarget
                  ? 'border-cyan-400 ring-2 ring-cyan-400/50 bg-slate-800'
                  : isSelected
                  ? 'border-amber-400 bg-slate-800/80'
                  : port.enabled
                  ? 'border-slate-800 bg-slate-950/80 hover:border-slate-700'
                  : 'border-slate-900 bg-slate-950/30 opacity-60 hover:opacity-90'
              } ${isDragging ? 'opacity-45' : ''}`}
            >
              <div className="w-full flex items-center justify-between text-xs font-mono tabular-nums">
                <span className={isSelected ? 'text-amber-400 font-semibold' : 'text-slate-300'}>
                  P{String(port.portId).padStart(2, '0')}
                </span>
                <span className="text-slate-500 text-[11px]">#{idx + 1}</span>
                <span className="text-slate-400">{port.ledCount}L</span>
              </div>

              {/* SVG Jonsbo Infinity Mirror ARGB Fan Ring */}
              <svg
                viewBox="0 0 64 64"
                className="w-14 h-14 overflow-visible"
                aria-hidden="true"
              >
                <circle
                  cx="32"
                  cy="32"
                  r="27"
                  fill="#090D16"
                  stroke="#1E293B"
                  strokeWidth="2"
                />
                {sampleRing.map((hexColor, i) => {
                  const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
                  const x = 32 + Math.cos(angle) * 21;
                  const y = 32 + Math.sin(angle) * 21;
                  return (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r="3.2"
                      fill={hexColor}
                    />
                  );
                })}
                <circle
                  cx="32"
                  cy="32"
                  r="10"
                  fill="#0F172A"
                  stroke={port.enabled ? sampleRing[0] : '#334155'}
                  strokeWidth="1.75"
                />
              </svg>

              <div className="w-full text-center">
                <div className="text-xs font-medium text-slate-200 truncate">
                  {port.model === 'Jonsbo ZA-360'
                    ? 'ZA-360'
                    : port.model === 'Jonsbo ZA-120'
                    ? 'ZA-120'
                    : 'Strip'}
                </div>
                <div className="text-xs text-slate-400 font-mono">
                  {port.enabled ? port.routingMode : 'OFF'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* High-Density 10-Port Configuration Table */}
      <div className="overflow-x-auto border border-slate-800 rounded-lg">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/90 text-xs font-medium text-slate-400">
              <th className="py-2.5 px-3">Thứ tự</th>
              <th className="py-2.5 px-3">Kênh</th>
              <th className="py-2.5 px-3">Trạng thái</th>
              <th className="py-2.5 px-3">Vị trí / Tên cụm quạt</th>
              <th className="py-2.5 px-3">Model Thiết bị</th>
              <th className="py-2.5 px-3 text-right">Số bóng LED</th>
              <th className="py-2.5 px-3">Chế độ Kênh</th>
              <th className="py-2.5 px-3">Màu / Hiệu ứng riêng (Async)</th>
              <th className="py-2.5 px-3">Dải LED Thời gian thực</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {filteredPorts.map((port, filteredIdx) => {
              const leds = portFrames[port.portId] || [];
              const portLabel = `Port ${String(port.portId).padStart(2, '0')}`;
              const isSelected = selectedPortId === port.portId;
              const isDragging = draggedPortId === port.portId;
              const isDropTarget = dropTargetPortId === port.portId;
              const orderNumber = orderIndexMap.get(port.portId) ?? filteredIdx + 1;
              const prevPort = filteredIdx > 0 ? filteredPorts[filteredIdx - 1] : null;
              const nextPort =
                filteredIdx < filteredPorts.length - 1 ? filteredPorts[filteredIdx + 1] : null;

              return (
                <tr
                  key={port.portId}
                  draggable
                  onClick={() => onSelectPort(port.portId)}
                  onDragStart={(e) => handleDragStart(e, port.portId)}
                  onDragOver={(e) => handleDragOver(e, port.portId)}
                  onDrop={(e) => handleDrop(e, port.portId)}
                  onDragEnd={handleDragEnd}
                  className={`transition-colors ${
                    isDropTarget
                      ? 'bg-cyan-950/40 ring-1 ring-inset ring-cyan-400'
                      : isSelected
                      ? 'bg-slate-800/60'
                      : 'bg-slate-900/40 hover:bg-slate-800/30'
                  } ${isDragging ? 'opacity-50' : ''}`}
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <span
                        title="Kéo thả hàng để sắp xếp"
                        className="text-slate-500 hover:text-slate-300 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <span className="w-6 text-center font-mono text-[11px] text-slate-400 tabular-nums">
                        #{orderNumber}
                      </span>
                      <button
                        type="button"
                        disabled={!prevPort}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (prevPort) onReorderPorts(port.portId, prevPort.portId);
                        }}
                        aria-label={`Đưa ${portLabel} lên trên`}
                        title="Đưa lên"
                        className={`p-1 rounded border transition-colors ${
                          prevPort
                            ? 'border-slate-700 bg-slate-950 text-slate-300 hover:border-amber-400 hover:text-amber-300 cursor-pointer'
                            : 'border-slate-900 bg-slate-950/40 text-slate-700 cursor-not-allowed'
                        }`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={!nextPort}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (nextPort) onReorderPorts(port.portId, nextPort.portId);
                        }}
                        aria-label={`Đưa ${portLabel} xuống dưới`}
                        title="Đưa xuống"
                        className={`p-1 rounded border transition-colors ${
                          nextPort
                            ? 'border-slate-700 bg-slate-950 text-slate-300 hover:border-amber-400 hover:text-amber-300 cursor-pointer'
                            : 'border-slate-900 bg-slate-950/40 text-slate-700 cursor-not-allowed'
                        }`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </td>

                  <td className="py-2.5 px-3 font-mono font-semibold text-slate-200 whitespace-nowrap tabular-nums">
                    {portLabel}
                  </td>

                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdatePort(port.portId, { enabled: !port.enabled });
                      }}
                      aria-label={`Bật tắt ${portLabel}`}
                      className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        port.enabled
                          ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/60'
                          : 'bg-slate-950 text-slate-400 border border-slate-800'
                      }`}
                    >
                      {port.enabled ? 'ACTIVE' : 'MUTED'}
                    </button>
                  </td>

                  <td className="py-2.5 px-3">
                    <input
                      type="text"
                      aria-label={`Tên ${portLabel}`}
                      value={port.name}
                      onChange={(e) =>
                        onUpdatePort(port.portId, { name: e.target.value })
                      }
                      className="w-40 px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs focus:outline-none focus:border-amber-400"
                    />
                  </td>

                  <td className="py-2.5 px-3">
                    <select
                      aria-label={`Model quạt cho ${portLabel}`}
                      value={port.model}
                      onChange={(e) => {
                        const model = e.target.value as FanModelPreset;
                        setLedDrafts((prev) => {
                          const next = { ...prev };
                          delete next[port.portId];
                          return next;
                        });
                        onUpdatePort(port.portId, {
                          model,
                          ledCount: FAN_MODEL_LED_COUNTS[model],
                        });
                      }}
                      className="px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs focus:outline-none focus:border-amber-400 cursor-pointer"
                    >
                      {FAN_MODELS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      aria-label={`Số lượng LED ${portLabel}`}
                      min={0}
                      max={120}
                      value={ledDrafts[port.portId] ?? String(port.ledCount)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setLedDrafts((prev) => ({ ...prev, [port.portId]: raw }));
                        if (raw === '') return;
                        const parsed = parseInt(raw, 10);
                        if (Number.isNaN(parsed)) return;
                        const val = Math.max(0, Math.min(120, parsed));
                        onUpdatePort(port.portId, {
                          ledCount: val,
                          enabled: val > 0 ? port.enabled : false,
                          model: 'Custom',
                        });
                      }}
                      onBlur={() =>
                        setLedDrafts((prev) => {
                          const next = { ...prev };
                          delete next[port.portId];
                          return next;
                        })
                      }
                      className="w-16 px-2 py-1 text-right font-mono tabular-nums bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs focus:outline-none focus:border-amber-400"
                    />
                  </td>

                  <td className="py-2.5 px-3">
                    <div className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded">
                      {ROUTING_MODES.map((rm) => (
                        <button
                          key={rm}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdatePort(port.portId, { routingMode: rm });
                          }}
                          className={`px-2 py-0.5 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            port.routingMode === rm
                              ? 'bg-amber-500 text-slate-950 font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {rm}
                        </button>
                      ))}
                    </div>
                  </td>

                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={`Màu riêng ${portLabel}`}
                        value={port.customColor}
                        onChange={(e) =>
                          onUpdatePort(port.portId, {
                            customColor: e.target.value.toUpperCase(),
                            routingMode: 'Async',
                          })
                        }
                        className="w-6 h-6 rounded bg-slate-950 border border-slate-700 cursor-pointer shrink-0"
                      />
                      <select
                        aria-label={`Hiệu ứng riêng ${portLabel}`}
                        value={
                          port.routingMode === 'Async'
                            ? port.effectOverride || 'Static'
                            : port.effectOverride ?? ''
                        }
                        onChange={(e) => {
                          if (!e.target.value) return;
                          onUpdatePort(port.portId, {
                            effectOverride: e.target.value as EffectType,
                            routingMode: 'Async',
                          });
                        }}
                        className="px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-300 text-xs focus:outline-none focus:border-amber-400"
                      >
                        {port.routingMode !== 'Async' && !port.effectOverride && (
                          <option value="" disabled>
                            Theo Global
                          </option>
                        )}
                        {EFFECT_OPTIONS.map((ef) => (
                          <option key={ef} value={ef}>
                            {ef}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>

                  <td className="py-2.5 px-3">
                    <div
                      className="flex items-center gap-0.5 min-w-[128px]"
                      aria-label={`Trạng thái LED trên ${portLabel}`}
                    >
                      {Array.from({ length: 16 }, (_, idx) => {
                        if (!port.enabled || leds.length === 0) {
                          return (
                            <span
                              key={idx}
                              className="w-2 h-3.5 rounded-xs bg-slate-950 border border-slate-800/80"
                            />
                          );
                        }
                        const sample =
                          leds[Math.floor((idx / 16) * leds.length) % leds.length];
                        return (
                          <span
                            key={idx}
                            className="w-2 h-3.5 rounded-xs"
                            style={{
                              backgroundColor: rgbToHex(sample),
                            }}
                          />
                        );
                      })}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
