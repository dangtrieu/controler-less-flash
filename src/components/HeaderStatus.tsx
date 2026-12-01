import React from 'react';
import { HidConnectionInfo } from '../hid/webHidManager';
import { Moon } from 'lucide-react';

interface HeaderStatusProps {
  activeSection: 'workspace' | 'ports' | 'sync' | 'protocol';
  onNavigate: (section: 'workspace' | 'ports' | 'sync' | 'protocol') => void;
  connectionInfo: HidConnectionInfo;
  onConnectWebHid: () => void;
  onDisconnectWebHid: () => void;
  keepAliveOnSleep: boolean;
  onToggleKeepAliveOnSleep: () => void;
}

export const HeaderStatus: React.FC<HeaderStatusProps> = ({
  activeSection,
  onNavigate,
  connectionInfo,
  onConnectWebHid,
  onDisconnectWebHid,
  keepAliveOnSleep,
  onToggleKeepAliveOnSleep,
}) => {
  const navItems: Array<{
    id: 'workspace' | 'ports' | 'sync' | 'protocol';
    label: string;
  }> = [
    { id: 'workspace', label: 'Bảng điều khiển' },
    { id: 'ports', label: 'Ma trận 10 Cổng' },
    { id: 'sync', label: 'Đồng bộ Audio/Screen' },
    { id: 'protocol', label: 'Gói tin CH55x' },
  ];

  const isHardwareConnected =
    connectionInfo.mode === 'webhid' || connectionInfo.mode === 'native-bridge';
  const pidHex = connectionInfo.productId.toString(16).toUpperCase();

  return (
    <header className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-4 gap-y-2.5 px-4 sm:px-6 py-3 border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
      {/* Zone 1: Single text element wordmark */}
      <a
        href="#workspace"
        onClick={(e) => {
          e.preventDefault();
          onNavigate('workspace');
        }}
        className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 font-display"
      >
        RGB Sync Studio
      </a>

      {/* Zone 2: 4 concise single-line text navigation links */}
      <nav
        aria-label="Điều hướng chính"
        className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-400"
      >
        {navItems.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(item.id);
            }}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
              activeSection === item.id
                ? 'text-slate-100 border-amber-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* Zone 3: Keep-alive Sleep toggle + WebHID Connect/Disconnect */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleKeepAliveOnSleep}
          aria-pressed={keepAliveOnSleep}
          title="Bật/tắt chạy nền khi chuyển tab, chơi game và tự khôi phục sau khi máy Sleep"
          className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            keepAliveOnSleep
              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/70 hover:bg-emerald-900/80'
              : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
          }`}
        >
          <Moon className="w-3.5 h-3.5 shrink-0" />
          <span>{keepAliveOnSleep ? 'Sleep/Nền: BẬT' : 'Sleep/Nền: TẮT'}</span>
        </button>

        <button
          type="button"
          onClick={onConnectWebHid}
          className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isHardwareConnected
              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
              : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
          }`}
        >
          {connectionInfo.mode === 'native-bridge'
            ? `Native HID (1A86:${pidHex})`
            : isHardwareConnected
            ? `USB Connected (1A86:${pidHex})`
            : 'Connect Hub (WebHID)'}
        </button>
        {isHardwareConnected && (
          <button
            type="button"
            onClick={onDisconnectWebHid}
            className="px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ngắt USB
          </button>
        )}
      </div>
    </header>
  );
};
