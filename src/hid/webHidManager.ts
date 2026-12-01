/**
 * WebHID Hardware Lifecycle Manager for ASIAHORSE UMBRA ARGB & PWM HUB (UMBRA V2)
 * Verified Windows Hardware Instances:
 * - USB\VID_1A86&PID_FE04\125 (USB Input Device)
 * - HID\VID_1A86&PID_FE04\9&24D97089&0&0000 (HID-compliant vendor-defined device)
 * VID: 0x1A86 | Primary PID: 0xFE04 (Fallback: 0xFE05) | Device String: USBFAN | MCU: QinHeng CH55x
 */

import {
  ASIAHORSE_PID,
  ASIAHORSE_PID_FALLBACK,
  ASIAHORSE_SUPPORTED_PIDS,
  ASIAHORSE_VID,
  buildUmbraNativePacket,
  CH55X_PAYLOAD_SIZE,
  DEVICE_STRING,
  PacketDiagnostic,
  parseUmbraInfoReply,
  parseUmbraTopologyReply,
  UMBRA_CMD_AUTO_DETECT_LEDS,
  UMBRA_CMD_INFO,
  UMBRA_CMD_LIGHTS_OFF,
  UMBRA_CMD_PASSTHROUGH_OFF,
  UMBRA_CMD_PASSTHROUGH_ON,
  UMBRA_CMD_SOFTWARE_CONTROL,
  UMBRA_CMD_TOPOLOGY,
  UMBRA_DIRECT_RGB_HEADER,
  UmbraHubInfo,
  UmbraTopologyRecord,
} from './asiahorseProtocol';

export type ConnectionMode = 'disconnected' | 'webhid' | 'native-bridge' | 'virtual';

export interface HidConnectionInfo {
  mode: ConnectionMode;
  vendorId: number;
  productId: number;
  productName: string;
  reportId: number;
  interfaceInfo: string;
  exclusiveLockVerified: boolean;
  packetsSent: number;
  lastError: string | null;
  webHidSupported: boolean;
  firmwareVersion: string | null;
  modelCode: number | null;
  softwareControlEnabled: boolean;
  detectedTopology: UmbraTopologyRecord[] | null;
  lastReplyHex: string | null;
}

// Type declarations for WebHID API (Chromium browsers)
interface WebHIDCollection {
  usagePage?: number;
  usage?: number;
  outputReports?: Array<{ reportId?: number }>;
  featureReports?: Array<{ reportId?: number }>;
}

interface WebHIDInputReportEvent {
  reportId: number;
  data: DataView;
}

interface WebHIDDevice {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  collections?: WebHIDCollection[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener?(
    type: 'inputreport',
    listener: (event: WebHIDInputReportEvent) => void
  ): void;
  removeEventListener?(
    type: 'inputreport',
    listener: (event: WebHIDInputReportEvent) => void
  ): void;
}

interface NavigatorWithHID extends Navigator {
  hid?: {
    requestDevice(options: {
      filters: Array<{
        vendorId: number;
        productId: number;
        usagePage?: number;
        usage?: number;
      }>;
    }): Promise<WebHIDDevice[]>;
    getDevices(): Promise<WebHIDDevice[]>;
    addEventListener?(
      type: 'connect' | 'disconnect',
      listener: (event: { device: WebHIDDevice }) => void
    ): void;
    removeEventListener?(
      type: 'connect' | 'disconnect',
      listener: (event: { device: WebHIDDevice }) => void
    ): void;
  };
}

export const ASIAHORSE_WEBHID_FILTERS = [
  { vendorId: ASIAHORSE_VID, productId: ASIAHORSE_PID, usagePage: 0xff00, usage: 0x0001 },
  { vendorId: ASIAHORSE_VID, productId: ASIAHORSE_PID_FALLBACK, usagePage: 0xff00, usage: 0x0001 },
  { vendorId: ASIAHORSE_VID, productId: ASIAHORSE_PID },
  { vendorId: ASIAHORSE_VID, productId: ASIAHORSE_PID_FALLBACK },
];

export class WebHidManager {
  private device: WebHIDDevice | null = null;
  private mode: ConnectionMode = 'virtual';
  private reportId = 0x00;
  private packetsSent = 0;
  private lastError: string | null = null;
  private hubInfo: UmbraHubInfo | null = null;
  private detectedTopology: UmbraTopologyRecord[] | null = null;
  private softwareControlEnabled = false;
  private lastReplyHex: string | null = null;
  private replyWaiters: Array<(bytes: Uint8Array) => void> = [];
  private boundInputListener: ((event: WebHIDInputReportEvent) => void) | null = null;
  private hadHardwareSession = false;
  private lastRecoveryAt = 0;

  public isWebHidSupported(): boolean {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  public getStatus(): HidConnectionInfo {
    const supported = this.isWebHidSupported();
    if (this.mode === 'webhid' && this.device) {
      return {
        mode: 'webhid',
        vendorId: this.device.vendorId || ASIAHORSE_VID,
        productId: this.device.productId || ASIAHORSE_PID,
        productName:
          this.device.productName ||
          'ROBOBLOQ ARGB2 (AsiaHorse Umbra V2)',
        reportId: this.reportId,
        interfaceInfo: `HID\\VID_1A86&PID_${(this.device.productId || ASIAHORSE_PID)
          .toString(16)
          .toUpperCase()} · UsagePage 0xFF00${
          this.hubInfo ? ` · FW ${this.hubInfo.firmwareVersion}` : ''
        }`,
        exclusiveLockVerified: true,
        packetsSent: this.packetsSent,
        lastError: this.lastError,
        webHidSupported: supported,
        firmwareVersion: this.hubInfo?.firmwareVersion ?? null,
        modelCode: this.hubInfo?.modelCode ?? null,
        softwareControlEnabled: this.softwareControlEnabled,
        detectedTopology: this.detectedTopology,
        lastReplyHex: this.lastReplyHex,
      };
    }

    if (this.mode === 'virtual') {
      return {
        mode: 'virtual',
        vendorId: ASIAHORSE_VID,
        productId: ASIAHORSE_PID,
        productName: `${DEVICE_STRING} (Simulated ROBOBLOQ ARGB2 0xFE04)`,
        reportId: this.reportId,
        interfaceInfo: 'Virtual HID Bridge · 64B Payload (0x52 0x42 / 0x88) + 1B ReportID',
        exclusiveLockVerified: true,
        packetsSent: this.packetsSent,
        lastError: this.lastError,
        webHidSupported: supported,
        firmwareVersion: null,
        modelCode: null,
        softwareControlEnabled: true,
        detectedTopology: null,
        lastReplyHex: this.lastReplyHex,
      };
    }

    return {
      mode: 'disconnected',
      vendorId: ASIAHORSE_VID,
      productId: ASIAHORSE_PID,
      productName: DEVICE_STRING,
      reportId: 0x00,
      interfaceInfo: 'Chưa mở cổng HID',
      exclusiveLockVerified: false,
      packetsSent: this.packetsSent,
      lastError: this.lastError,
      webHidSupported: supported,
      firmwareVersion: null,
      modelCode: null,
      softwareControlEnabled: false,
      detectedTopology: null,
      lastReplyHex: this.lastReplyHex,
    };
  }

  private detectOutputReportId(device: WebHIDDevice): number {
    if (!device.collections || device.collections.length === 0) {
      return 0x00;
    }
    const vendorCol = device.collections.find(
      (c) => c.usagePage === 0xff00 && c.outputReports && c.outputReports.length > 0
    );
    if (vendorCol?.outputReports?.[0]) {
      return vendorCol.outputReports[0].reportId ?? 0x00;
    }
    for (const col of device.collections) {
      if (col.outputReports && col.outputReports.length > 0) {
        return col.outputReports[0].reportId ?? 0x00;
      }
    }
    return 0x00;
  }

  private attachInputListener(device: WebHIDDevice): void {
    this.detachInputListener();
    if (!device.addEventListener) return;
    this.boundInputListener = (event: WebHIDInputReportEvent) => {
      const bytes = new Uint8Array(
        event.data.buffer,
        event.data.byteOffset,
        event.data.byteLength
      );
      const copy = new Uint8Array(bytes);
      this.lastReplyHex = Array.from(copy.slice(0, 26))
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ');
      const waiters = [...this.replyWaiters];
      for (const w of waiters) {
        w(copy);
      }
    };
    device.addEventListener('inputreport', this.boundInputListener);
  }

  private detachInputListener(): void {
    if (this.device && this.boundInputListener && this.device.removeEventListener) {
      this.device.removeEventListener('inputreport', this.boundInputListener);
    }
    this.boundInputListener = null;
    this.replyWaiters = [];
  }

  private async sendNativeAndWaitReply<T>(
    body: readonly number[],
    parser: (data: Uint8Array) => T | null,
    timeoutMs = 450
  ): Promise<T | null> {
    const pkt = buildUmbraNativePacket(body, this.reportId);
    return new Promise<T | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.replyWaiters = this.replyWaiters.filter((w) => w !== onReport);
        resolve(null);
      }, timeoutMs);

      const onReport = (bytes: Uint8Array) => {
        if (settled) return;
        const parsed = parser(bytes);
        if (parsed !== null) {
          settled = true;
          window.clearTimeout(timer);
          this.replyWaiters = this.replyWaiters.filter((w) => w !== onReport);
          resolve(parsed);
        }
      };

      this.replyWaiters.push(onReport);
      void this.sendFrameReport(pkt.reportId, pkt.payload).then((ok) => {
        if (!ok && !settled) {
          settled = true;
          window.clearTimeout(timer);
          this.replyWaiters = this.replyWaiters.filter((w) => w !== onReport);
          resolve(null);
        }
      });
    });
  }

  private async initializeConnectedHub(device: WebHIDDevice): Promise<void> {
    this.device = device;
    this.reportId = this.detectOutputReportId(device);
    this.mode = 'webhid';
    this.hadHardwareSession = true;
    this.lastError = null;
    this.attachInputListener(device);

    const info = await this.sendNativeAndWaitReply(UMBRA_CMD_INFO, parseUmbraInfoReply);
    if (info) {
      this.hubInfo = info;
    }

    const topo = await this.sendNativeAndWaitReply(
      UMBRA_CMD_TOPOLOGY,
      parseUmbraTopologyReply
    );
    if (topo) {
      this.detectedTopology = topo;
    }

    const fdPkt = buildUmbraNativePacket(UMBRA_CMD_SOFTWARE_CONTROL, this.reportId);
    this.softwareControlEnabled = await this.sendFrameReport(fdPkt.reportId, fdPkt.payload);
  }

  public async queryTopology(): Promise<UmbraTopologyRecord[] | null> {
    if (this.mode !== 'webhid' || !this.device?.opened) {
      return null;
    }
    const topo = await this.sendNativeAndWaitReply(
      UMBRA_CMD_TOPOLOGY,
      parseUmbraTopologyReply
    );
    if (topo) {
      this.detectedTopology = topo;
    }
    return topo;
  }

  public async enableSoftwareControl(): Promise<boolean> {
    if (this.mode !== 'webhid' || !this.device?.opened) {
      return false;
    }
    const fdPkt = buildUmbraNativePacket(UMBRA_CMD_SOFTWARE_CONTROL, this.reportId);
    const ok = await this.sendFrameReport(fdPkt.reportId, fdPkt.payload);
    this.softwareControlEnabled = ok;
    return ok;
  }

  public async sendLightsOff(): Promise<boolean> {
    const offPkt = buildUmbraNativePacket(UMBRA_CMD_LIGHTS_OFF, this.reportId);
    return this.sendFrameReport(offPkt.reportId, offPkt.payload);
  }

  public async setPassthrough(enabled: boolean): Promise<boolean> {
    const cmd = enabled ? UMBRA_CMD_PASSTHROUGH_ON : UMBRA_CMD_PASSTHROUGH_OFF;
    const pkt = buildUmbraNativePacket(cmd, this.reportId);
    return this.sendFrameReport(pkt.reportId, pkt.payload);
  }

  public async autoDetectLeds(): Promise<UmbraTopologyRecord[] | null> {
    if (this.mode !== 'webhid' || !this.device?.opened) {
      return null;
    }
    const pkt = buildUmbraNativePacket(UMBRA_CMD_AUTO_DETECT_LEDS, this.reportId);
    await this.sendFrameReport(pkt.reportId, pkt.payload);
    await new Promise((r) => window.setTimeout(r, 1800));

    if (!this.device || !this.device.opened) {
      await this.tryReconnectPairedHub();
    } else {
      await this.queryTopology();
      await this.enableSoftwareControl();
    }
    return this.detectedTopology;
  }

  /**
   * Registers WebHID connect & disconnect listeners so unplugging or OS Sleep/Wake
   * cleanly recovers or reverts to Virtual mode without manual page reload.
   */
  public attachConnectionListeners(
    onChange: (info: HidConnectionInfo) => void
  ): () => void {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithHID) : null;
    if (!nav?.hid?.addEventListener) {
      return () => {};
    }

    const handleDisconnect = (event: { device: WebHIDDevice }) => {
      if (this.device && event.device === this.device) {
        this.detachInputListener();
        this.device = null;
        this.hubInfo = null;
        this.detectedTopology = null;
        this.softwareControlEnabled = false;
        this.mode = 'virtual';
        this.lastError =
          'Thiết bị USB HID (CH55x) tạm ngắt kết nối (có thể do Sleep). Đang chuyển sang Virtual và tự kết nối lại khi sẵn sàng.';
        onChange(this.getStatus());
      }
    };

    const handleConnect = (event: { device: WebHIDDevice }) => {
      const d = event.device;
      const isMatchingHub =
        d.vendorId === ASIAHORSE_VID &&
        (ASIAHORSE_SUPPORTED_PIDS as readonly number[]).includes(d.productId);
      if (!isMatchingHub || !this.hadHardwareSession) return;

      const hasVendorCol = d.collections?.some(
        (c) => c.usagePage === 0xff00 && c.outputReports?.length
      );
      if (!hasVendorCol && this.device && this.device.opened) return;

      void (async () => {
        try {
          if (!d.opened) {
            await d.open();
          }
          await this.initializeConnectedHub(d);
          onChange(this.getStatus());
        } catch {
          // Will retry on next wake recovery pass
        }
      })();
    };

    nav.hid.addEventListener('disconnect', handleDisconnect);
    nav.hid.addEventListener('connect', handleConnect);
    return () => {
      nav.hid?.removeEventListener?.('disconnect', handleDisconnect);
      nav.hid?.removeEventListener?.('connect', handleConnect);
    };
  }

  /**
   * Recovers WebHID connection & re-arms 0xFD 0x01 software control after OS Sleep/Wake
   * or transient USB power drop. Rate-limited so it never floods the bus.
   */
  public async recoverAfterWake(): Promise<HidConnectionInfo> {
    const now = Date.now();
    if (now - this.lastRecoveryAt < 1500) {
      return this.getStatus();
    }
    this.lastRecoveryAt = now;

    if (!this.hadHardwareSession) {
      return this.getStatus();
    }

    try {
      if (this.mode === 'webhid' && this.device) {
        if (!this.device.opened) {
          await this.device.open();
          await this.initializeConnectedHub(this.device);
          return this.getStatus();
        }
        const ok = await this.enableSoftwareControl();
        if (ok) {
          this.lastError = null;
          return this.getStatus();
        }
      }
    } catch {
      // Fall through to full paired-device reopen
    }

    await this.tryReconnectPairedHub();
    return this.getStatus();
  }

  /**
   * User Gesture Trigger: requests permission to open VID 0x1A86 / PID 0xFE04 (or fallback 0xFE05) via WebHID.
   */
  public async requestRealHub(): Promise<HidConnectionInfo> {
    this.lastError = null;
    const nav = navigator as NavigatorWithHID;

    if (!nav.hid) {
      this.lastError =
        'Trình duyệt hiện tại không hỗ trợ WebHID API. Đã kích hoạt Bộ mô phỏng phần cứng CH55x (Virtual USBFAN 0xFE04) để kiểm thử gói tin.';
      this.mode = 'virtual';
      return this.getStatus();
    }

    try {
      const devices = await nav.hid.requestDevice({
        filters: ASIAHORSE_WEBHID_FILTERS,
      });

      if (!devices || devices.length === 0) {
        this.lastError =
          'Chưa chọn thiết bị HID\\VID_1A86&PID_FE04 (HID-compliant vendor-defined device). Đang duy trì chế độ Mô phỏng CH55x.';
        this.mode = 'virtual';
        return this.getStatus();
      }

      const selected =
        devices.find((d) =>
          d.collections?.some((c) => c.usagePage === 0xff00 && c.outputReports?.length)
        ) || devices[0];

      if (!selected.opened) {
        await selected.open();
      }

      await this.initializeConnectedHub(selected);
      return this.getStatus();
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : '';
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể mở kết nối độc quyền USB HID.';

      if (errName === 'AbortError' || errName === 'NotFoundError') {
        this.lastError =
          'Đã hủy hộp thoại chọn thiết bị WebHID. Đang duy trì chế độ Mô phỏng CH55x.';
      } else {
        this.lastError = `Lỗi truy cập HID (${msg}). Hãy đảm bảo đã đóng hoàn toàn AsiaHorse Software Center và SignalRGB trước khi kết nối.`;
      }
      this.mode = 'virtual';
      return this.getStatus();
    }
  }

  /**
   * Automatically checks if the browser already has permission for VID 0x1A86 / PID 0xFE04 (or 0xFE05)
   * via navigator.hid.getDevices() without requiring a new picker prompt.
   */
  public async tryReconnectPairedHub(): Promise<HidConnectionInfo> {
    const nav = navigator as NavigatorWithHID;
    if (!nav.hid || !nav.hid.getDevices) {
      return this.getStatus();
    }

    try {
      const pairedDevices = await nav.hid.getDevices();
      const umbraHub =
        pairedDevices.find(
          (d) =>
            d.vendorId === ASIAHORSE_VID &&
            (ASIAHORSE_SUPPORTED_PIDS as readonly number[]).includes(d.productId) &&
            d.collections?.some((c) => c.usagePage === 0xff00 && c.outputReports?.length)
        ) ||
        pairedDevices.find(
          (d) =>
            d.vendorId === ASIAHORSE_VID &&
            (ASIAHORSE_SUPPORTED_PIDS as readonly number[]).includes(d.productId)
        );

      if (umbraHub) {
        if (!umbraHub.opened) {
          await umbraHub.open();
        }
        await this.initializeConnectedHub(umbraHub);
      }
    } catch {
      // Fall back to virtual mode if exclusive access is locked
    }

    return this.getStatus();
  }

  public enableVirtualHub(): HidConnectionInfo {
    this.mode = 'virtual';
    this.lastError = null;
    return this.getStatus();
  }

  public async disconnect(): Promise<HidConnectionInfo> {
    this.hadHardwareSession = false;
    this.detachInputListener();
    if (this.device && this.device.opened) {
      try {
        await this.device.close();
      } catch {
        // Ignore close error
      }
    }
    this.device = null;
    this.hubInfo = null;
    this.detectedTopology = null;
    this.softwareControlEnabled = false;
    this.reportId = 0x00;
    this.lastError = null;
    this.mode = 'virtual';
    return this.getStatus();
  }

  /**
   * Sends a strict 64-byte payload to the CH55x MCU.
   * Refuses malformed byte lengths or 0-indexed 0x88 packets to protect the CH55x USB bus.
   */
  public async sendFrameReport(
    reportId: number,
    payload: Uint8Array
  ): Promise<boolean> {
    if (payload.byteLength !== CH55X_PAYLOAD_SIZE) {
      this.lastError = `Ngăn chặn gửi gói tin sai kích thước (${payload.byteLength} bytes != 64 bytes) để bảo vệ kết nối USB CH55x.`;
      return false;
    }

    // Prevent sending 0xFE / 0xFF internal reset opcodes on byte 0
    if (payload[0] === 0xff || payload[0] === 0xfe) {
      this.lastError =
        'Ngăn chặn gửi mã lệnh reset USB cho vi điều khiển QinHeng CH55x.';
      return false;
    }

    // Prevent 0-based 0x88 Direct RGB packet index which drops CH55x off the USB bus
    if (payload[0] === UMBRA_DIRECT_RGB_HEADER && payload[2] === 0) {
      this.lastError =
        'Ngăn chặn gửi gói Direct RGB 0x88 có chỉ số packet = 0 (bắt buộc 1-based).';
      return false;
    }

    if (this.mode === 'webhid' && this.device && this.device.opened) {
      try {
        const reportBuffer = new Uint8Array(new ArrayBuffer(payload.byteLength));
        reportBuffer.set(payload);
        await this.device.sendReport(reportId, reportBuffer);
        this.packetsSent += 1;
        return true;
      } catch (err: unknown) {
        this.lastError =
          err instanceof Error
            ? `Lỗi ghi HID: ${err.message}`
            : 'Lỗi truyền gói tin USB HID';
        return false;
      }
    }

    if (this.mode === 'virtual') {
      this.packetsSent += 1;
      return true;
    }

    return false;
  }

  public async sendFramePackets(packets: PacketDiagnostic[]): Promise<boolean> {
    let allOk = true;
    for (const pkt of packets) {
      const ok = await this.sendFrameReport(pkt.reportId, pkt.payload);
      if (!ok) {
        allOk = false;
        break;
      }
    }
    return allOk;
  }
}
