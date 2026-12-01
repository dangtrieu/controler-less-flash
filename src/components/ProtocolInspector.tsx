import React from 'react';
import {
  ASIAHORSE_PID,
  ASIAHORSE_VID,
  Ch55xHeaderAdapterConfig,
  DEVICE_STRING,
  PacketDiagnostic,
} from '../hid/asiahorseProtocol';
import { HidConnectionInfo } from '../hid/webHidManager';

interface ProtocolInspectorProps {
  packet: PacketDiagnostic;
  connectionInfo: HidConnectionInfo;
  adapterConfig: Ch55xHeaderAdapterConfig;
  onChangeAdapterConfig: (patch: Partial<Ch55xHeaderAdapterConfig>) => void;
  onSendManualTestPacket: () => void;
}

export const ProtocolInspector: React.FC<ProtocolInspectorProps> = ({
  packet,
  connectionInfo,
  adapterConfig,
  onChangeAdapterConfig,
  onSendManualTestPacket,
}) => {
  const bytes = Array.from(packet.fullReportBytes);

  const parseHexByte = (val: string, fallback: number): number => {
    const cleaned = val.replace(/^0x/i, '').trim();
    const parsed = parseInt(cleaned, 16);
    if (Number.isNaN(parsed)) return fallback;
    return Math.max(0, Math.min(254, parsed)); // Prevent 0xFF USB reset byte
  };

  return (
    <section
      aria-labelledby="protocol-inspector-heading"
      className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
        <div>
          <h2
            id="protocol-inspector-heading"
            className="text-base font-semibold text-slate-100 font-display"
          >
            Protocol Adapter &amp; Trình Giám sát Gói tin 65-Byte (QinHeng CH55x)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
            Thiết bị: {DEVICE_STRING} · VID: 0x{ASIAHORSE_VID.toString(16).toUpperCase()} · PID: 0x
            {ASIAHORSE_PID.toString(16).toUpperCase()} · 1 Byte Report ID (Index 0) + 64 Bytes
            Payload (CH55x Index 1..64)
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-slate-300 tabular-nums">
            Đã truyền: {connectionInfo.packetsSent.toLocaleString('en-US')} gói
          </span>
          <button
            type="button"
            onClick={onSendManualTestPacket}
            className="px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Phát xung gói tin 65-Byte
          </button>
        </div>
      </div>

      {/* Configurable CH55x Header Adapter Bar */}
      <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div>
          <div className="font-semibold text-slate-200">
            Cấu hình Header Gói tin (CH55x Protocol Adapter)
          </div>
          <div className="text-slate-400 mt-0.5">
            Tùy chỉnh nhanh byte lệnh đầu nếu dùng mã plugin SignalRGB hoặc Wireshark USBPcap riêng
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono">
          <div className="flex items-center gap-1.5">
            <label htmlFor="adapter-report-id" className="text-slate-400">
              Report ID [0]:
            </label>
            <input
              id="adapter-report-id"
              type="text"
              value={`0x${adapterConfig.reportId.toString(16).padStart(2, '0').toUpperCase()}`}
              onChange={(e) =>
                onChangeAdapterConfig({
                  reportId: parseHexByte(e.target.value, adapterConfig.reportId),
                })
              }
              className="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-amber-300 text-center tabular-nums"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="adapter-magic-byte" className="text-slate-400">
              CH55x #1:
            </label>
            <input
              id="adapter-magic-byte"
              type="text"
              value={`0x${adapterConfig.magicByte1.toString(16).padStart(2, '0').toUpperCase()}`}
              onChange={(e) =>
                onChangeAdapterConfig({
                  magicByte1: parseHexByte(e.target.value, adapterConfig.magicByte1),
                })
              }
              className="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-emerald-300 text-center tabular-nums"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="adapter-opcode-byte" className="text-slate-400">
              CH55x #2:
            </label>
            <input
              id="adapter-opcode-byte"
              type="text"
              value={`0x${adapterConfig.opcodeByte2.toString(16).padStart(2, '0').toUpperCase()}`}
              onChange={(e) =>
                onChangeAdapterConfig({
                  opcodeByte2: parseHexByte(e.target.value, adapterConfig.opcodeByte2),
                })
              }
              className="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-sky-300 text-center tabular-nums"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              onChangeAdapterConfig({
                appendXorChecksum: !adapterConfig.appendXorChecksum,
              })
            }
            className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            Byte #64: {adapterConfig.appendXorChecksum ? 'XOR Checksum' : 'Pad 0x00'}
          </button>
        </div>
      </div>

      {/* Packet Structure Legend (CH55x 1-Based Indexing Rule) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs font-mono">
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">Byte 0 (Report ID)</div>
          <div className="text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
            0x{bytes[0].toString(16).padStart(2, '0').toUpperCase()}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #1 (Header)</div>
          <div className="text-sm font-bold text-emerald-400 mt-0.5 tabular-nums">
            0x{bytes[1].toString(16).padStart(2, '0').toUpperCase()} (Safe)
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #2 (Opcode)</div>
          <div className="text-sm font-bold text-sky-400 mt-0.5 tabular-nums">
            0x{bytes[2].toString(16).padStart(2, '0').toUpperCase()} (Stream)
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #3 (Cổng)</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            Port {String(bytes[3]).padStart(2, '0')}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #4 (Số LED)</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            {bytes[4]} LEDs
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #5 (Kênh)</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            {bytes[5] === 0x01 ? '0x01 (GRB)' : '0x02 (RGB)'}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">CH55x #64 (Tail)</div>
          <div className="text-sm font-bold text-purple-400 mt-0.5 tabular-nums">
            0x{bytes[64].toString(16).padStart(2, '0').toUpperCase()}
          </div>
        </div>
      </div>

      {/* 65-Byte Matrix Dump */}
      <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs overflow-x-auto">
        <div className="flex items-center justify-between text-slate-400 mb-2 pb-1.5 border-b border-slate-900">
          <span>
            Chỉ số gói tin CH55x: Byte[0] = ReportID · Byte[1..6] = Header · Byte[7..63] = 19x{' '}
            {packet.channelOrder} LED Data (0x00 padded) · Byte[64] = Tail
          </span>
          <span className="text-emerald-400">
            {packet.safeHeaderValid ? 'An toàn chống ngắt USB (65/65 Bytes)' : 'Lỗi khung'}
          </span>
        </div>

        <div className="grid grid-cols-13 sm:grid-cols-17 gap-1.5 tabular-nums">
          {bytes.map((b, idx) => {
            const hex = b.toString(16).padStart(2, '0').toUpperCase();
            let styleClass = 'bg-slate-900/90 text-slate-300 border-slate-800';
            if (idx === 0) {
              styleClass = 'bg-amber-950/70 text-amber-300 border-amber-700/60 font-bold';
            } else if (idx >= 1 && idx <= 6) {
              styleClass = 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60 font-semibold';
            } else if (idx === 64) {
              styleClass = 'bg-purple-950/60 text-purple-300 border-purple-800/60 font-semibold';
            }

            return (
              <div
                key={idx}
                title={`Byte Index ${idx} (CH55x Index ${idx}): 0x${hex}`}
                className={`px-1.5 py-1 rounded border text-center flex flex-col ${styleClass}`}
              >
                <span className="text-[9px] text-slate-400">#{idx}</span>
                <span>{hex}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
