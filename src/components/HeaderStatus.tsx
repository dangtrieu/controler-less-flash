import React from 'react';
import { HidConnectionInfo } from '../hid/webHidManager';

interface HeaderStatusProps {
  activeSection: 'workspace' | 'ports' | 'sync' | 'protocol';
  onNavigate: (section: 'workspace' | 'ports' | 'sync' | 'protocol') => void;
  connectionInfo: HidConnectionInfo;
  onConnectWebHid: () => void;
  onDisconnectWebHid: () => void;
}

export const HeaderStatus: React.FC<HeaderStatusProps> = ({
  activeSection,
  onNavigate,
  connectionInfo,
  onConnectWebHid,
  onDisconnectWebHid,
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

  const isHardwareConnected = connectionInfo.mode === 'webhid';

  return (
    <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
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
        className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400"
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

      {/* Zone 3: 1 primary action (+ disconnect when connected) */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onConnectWebHid}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isHardwareConnected
              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
              : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
          }`}
        >
          {isHardwareConnected
            ? `USB Connected (1A86:${connectionInfo.productId.toString(16).toUpperCase()})`
            : 'Connect Hub (WebHID)'}
        </button>
        {isHardwareConnected && (
          <button
            type="button"
            onClick={onDisconnectWebHid}
            className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ngắt USB
          </button>
        )}
      </div>
    </header>
  );
};
