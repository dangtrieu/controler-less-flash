import React, { useEffect, useState } from 'react';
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

const formatHexByte = (val: number): string =>
  `0x${val.toString(16).padStart(2, '0').toUpperCase()}`;

interface HexByteInputProps {
  id: string;
  value: number;
  onCommit: (nextByte: number) => void;
  className: string;
}

const HexByteInput: React.FC<HexByteInputProps> = ({
  id,
  value,
  onCommit,
  className,
}) => {
  const [draft, setDraft] = useState<string>(() => formatHexByte(value));

  useEffect(() => {
    setDraft(formatHexByte(value));
  }, [value]);

  const parseSafeHex = (raw: string): number | null => {
    const cleaned = raw.replace(/^0x/i, '').trim();
    if (!/^[0-9A-Fa-f]{1,2}$/.test(cleaned)) return null;
    const parsed = parseInt(cleaned, 16);
    if (Number.isNaN(parsed)) return null;
    return Math.max(0, Math.min(254, parsed)); // Prevent 0xFF USB reset byte
  };

  const commitDraft = () => {
    const parsed = parseSafeHex(draft);
    if (parsed === null) {
      setDraft(formatHexByte(value));
      return;
    }
    onCommit(parsed);
    setDraft(formatHexByte(parsed));
  };

  return (
    <input
      id={id}
      type="text"
      value={draft}
      maxLength={4}
      onChange={(e) => {
        const raw = e.target.value.toUpperCase();
        setDraft(raw);
        const cleaned = raw.replace(/^0X/i, '').trim();
        if (/^[0-9A-F]{2}$/.test(cleaned)) {
          const parsed = parseInt(cleaned, 16);
          if (!Number.isNaN(parsed)) {
            onCommit(Math.max(0, Math.min(254, parsed)));
          }
        }
      }}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitDraft();
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

export const ProtocolInspector: React.FC<ProtocolInspectorProps> = ({
  packet,
  connectionInfo,
  adapterConfig,
  onChangeAdapterConfig,
  onSendManualTestPacket,
}) => {
  const bytes = Array.from(packet.fullReportBytes);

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
            <HexByteInput
              id="adapter-report-id"
              value={adapterConfig.reportId}
              onCommit={(nextByte) => onChangeAdapterConfig({ reportId: nextByte })}
              className="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-amber-300 text-center tabular-nums"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="adapter-magic-byte" className="text-slate-400">
              CH55x #1:
            </label>
            <HexByteInput
              id="adapter-magic-byte"
              value={adapterConfig.magicByte1}
              onCommit={(nextByte) => onChangeAdapterConfig({ magicByte1: nextByte })}
              className="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-emerald-300 text-center tabular-nums"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="adapter-opcode-byte" className="text-slate-400">
              CH55x #2:
            </label>
            <HexByteInput
              id="adapter-opcode-byte"
              value={adapterConfig.opcodeByte2}
              onCommit={(nextByte) => onChangeAdapterConfig({ opcodeByte2: nextByte })}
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

      {/* Packet Structure Legend (ROBOBLOQ / Umbra V2 Direct RGB 0x88 or Native 0x52 0x42) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs font-mono">
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">Byte 0 (Report ID)</div>
          <div className="text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
            0x{bytes[0].toString(16).padStart(2, '0').toUpperCase()}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">Payload #0 (Header)</div>
          <div className="text-sm font-bold text-emerald-400 mt-0.5 tabular-nums">
            0x{bytes[1].toString(16).padStart(2, '0').toUpperCase()} (
            {bytes[1] === 0x88 ? 'Direct RGB' : bytes[1] === 0x52 ? 'Native RB' : 'Custom'})
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">
            {bytes[1] === 0x88 ? 'Payload #1 (Tổng gói)' : 'Payload #1'}
          </div>
          <div className="text-sm font-bold text-sky-400 mt-0.5 tabular-nums">
            {bytes[1] === 0x88
              ? `${bytes[2]} packets`
              : `0x${bytes[2].toString(16).padStart(2, '0').toUpperCase()}`}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">
            {bytes[1] === 0x88 ? 'Payload #2 (Index 1..N)' : 'Payload #2 (Len)'}
          </div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            {bytes[1] === 0x88
              ? `#${bytes[3]} / ${bytes[2]}`
              : `${bytes[3]} bytes`}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">LED #1 ({packet.channelOrder})</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            {bytes[4].toString(16).padStart(2, '0').toUpperCase()}{' '}
            {bytes[5].toString(16).padStart(2, '0').toUpperCase()}{' '}
            {bytes[6].toString(16).padStart(2, '0').toUpperCase()}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">Kênh màu</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
            {packet.channelOrder} (20 LED/gói)
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-slate-400">Byte #64 (Sum8)</div>
          <div className="text-sm font-bold text-purple-400 mt-0.5 tabular-nums">
            0x{bytes[64].toString(16).padStart(2, '0').toUpperCase()}
          </div>
        </div>
      </div>

      {connectionInfo.lastReplyHex && (
        <div className="px-3 py-2 rounded-lg bg-slate-950 border border-emerald-800/60 text-xs font-mono text-emerald-300 truncate">
          Phản hồi từ Hub: {connectionInfo.lastReplyHex}
        </div>
      )}

      {/* 65-Byte Matrix Dump */}
      <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs overflow-x-auto">
        <div className="flex items-center justify-between text-slate-400 mb-2 pb-1.5 border-b border-slate-900">
          <span>
            ROBOBLOQ / Umbra V2: Byte[0] = ReportID · Byte[1..3] = 88 Count Index(1..N) · Byte[4..63] = 20x{' '}
            {packet.channelOrder} · Byte[64] = Sum8 Checksum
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
            } else if (idx >= 1 && idx <= 3) {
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
