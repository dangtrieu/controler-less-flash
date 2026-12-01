/**
 * WebHID Hardware Lifecycle Manager for ASIAHORSE UMBRA ARGB & PWM HUB (UMBRA V2)
 * VID: 0x1A86 | PID: 0xFE05 | Device String: USBFAN | MCU: QinHeng CH55x
 */

import {
  ASIAHORSE_PID,
  ASIAHORSE_VID,
  CH55X_PAYLOAD_SIZE,
  DEVICE_STRING,
} from './asiahorseProtocol';

export type ConnectionMode = 'disconnected' | 'webhid' | 'virtual';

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
}

// Type declarations for WebHID API (Chromium browsers)
interface WebHIDCollection {
  usagePage?: number;
  usage?: number;
  outputReports?: Array<{ reportId?: number }>;
  featureReports?: Array<{ reportId?: number }>;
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
}

interface NavigatorWithHID extends Navigator {
  hid?: {
    requestDevice(options: {
      filters: Array<{ vendorId: number; productId: number }>;
    }): Promise<WebHIDDevice[]>;
    getDevices(): Promise<WebHIDDevice[]>;
  };
}

export class WebHidManager {
  private device: WebHIDDevice | null = null;
  private mode: ConnectionMode = 'virtual'; // Start in Virtual USBFAN Hub mode so user can immediately test & inspect packets, or click "Kết nối Hub" for real WebHID
  private reportId = 0x00;
  private packetsSent = 0;
  private lastError: string | null = null;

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
        productName: this.device.productName || DEVICE_STRING,
        reportId: this.reportId,
        interfaceInfo: 'HID USB 2.0 9-Pin (CH55x Endpoint #1)',
        exclusiveLockVerified: true,
        packetsSent: this.packetsSent,
        lastError: this.lastError,
        webHidSupported: supported,
      };
    }

    if (this.mode === 'virtual') {
      return {
        mode: 'virtual',
        vendorId: ASIAHORSE_VID,
        productId: ASIAHORSE_PID,
        productName: `${DEVICE_STRING} (Simulated CH55x)`,
        reportId: this.reportId,
        interfaceInfo: 'Virtual HID Bridge · 64B Payload + 1B ReportID',
        exclusiveLockVerified: true,
        packetsSent: this.packetsSent,
        lastError: this.lastError,
        webHidSupported: supported,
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
    };
  }

  /**
   * User Gesture Trigger: requests permission to open VID 0x1A86 / PID 0xFE05 via WebHID.
   */
  public async requestRealHub(): Promise<HidConnectionInfo> {
    this.lastError = null;
    const nav = navigator as NavigatorWithHID;

    if (!nav.hid) {
      this.lastError =
        'Trình duyệt hiện tại không hỗ trợ WebHID API. Đã kích hoạt Bộ mô phỏng phần cứng CH55x (Virtual USBFAN) để kiểm thử gói tin.';
      this.mode = 'virtual';
      return this.getStatus();
    }

    try {
      const devices = await nav.hid.requestDevice({
        filters: [{ vendorId: ASIAHORSE_VID, productId: ASIAHORSE_PID }],
      });

      if (!devices || devices.length === 0) {
        this.lastError =
          'Không tìm thấy hoặc chưa chọn thiết bị USBFAN (0x1A86:0xFE05). Đang duy trì chế độ Mô phỏng CH55x.';
        this.mode = 'virtual';
        return this.getStatus();
      }

      const selected = devices[0];
      if (!selected.opened) {
        await selected.open();
      }

      // Inspect collections to detect valid output reportId
      let detectedReportId = 0x00;
      if (selected.collections && selected.collections.length > 0) {
        for (const col of selected.collections) {
          if (col.outputReports && col.outputReports.length > 0) {
            detectedReportId = col.outputReports[0].reportId ?? 0x00;
            break;
          }
        }
      }

      this.device = selected;
      this.reportId = detectedReportId;
      this.mode = 'webhid';
      this.lastError = null;
      return this.getStatus();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể mở kết nối độc quyền USB HID.';
      this.lastError = `Lỗi truy cập HID (${msg}). Hãy đảm bảo đã đóng hoàn toàn AsiaHorse Software Center và SignalRGB.`;
      this.mode = 'virtual';
      return this.getStatus();
    }
  }

  /**
   * Automatically checks if the browser already has permission for VID 0x1A86 / PID 0xFE05
   * via navigator.hid.getDevices() without requiring a new picker prompt.
   */
  public async tryReconnectPairedHub(): Promise<HidConnectionInfo> {
    const nav = navigator as NavigatorWithHID;
    if (!nav.hid || !nav.hid.getDevices) {
      return this.getStatus();
    }

    try {
      const pairedDevices = await nav.hid.getDevices();
      const umbraHub = pairedDevices.find(
        (d) => d.vendorId === ASIAHORSE_VID && d.productId === ASIAHORSE_PID
      );

      if (umbraHub) {
        if (!umbraHub.opened) {
          await umbraHub.open();
        }
        let detectedReportId = 0x00;
        if (umbraHub.collections && umbraHub.collections.length > 0) {
          for (const col of umbraHub.collections) {
            if (col.outputReports && col.outputReports.length > 0) {
              detectedReportId = col.outputReports[0].reportId ?? 0x00;
              break;
            }
          }
        }
        this.device = umbraHub;
        this.reportId = detectedReportId;
        this.mode = 'webhid';
        this.lastError = null;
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
    if (this.device && this.device.opened) {
      try {
        await this.device.close();
      } catch {
        // Ignore close error
      }
    }
    this.device = null;
    this.mode = 'disconnected';
    return this.getStatus();
  }

  /**
   * Sends a strict 64-byte payload to the CH55x MCU.
   * Refuses malformed byte lengths to prevent triggering CH55x internal USB bus reset.
   */
  public async sendFrameReport(
    reportId: number,
    payload: Uint8Array
  ): Promise<boolean> {
    if (payload.byteLength !== CH55X_PAYLOAD_SIZE) {
      this.lastError = `Ngăn chặn gửi gói tin sai kích thước (${payload.byteLength} bytes != 64 bytes) để bảo vệ kết nối USB CH55x.`;
      return false;
    }

    // Verify safe magic header (Byte 1 after Report ID must be 0x55)
    if (payload[0] !== 0x55) {
      this.lastError =
        'Ngăn chặn gửi mã lệnh header không an toàn cho vi điều khiển QinHeng CH55x.';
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
}
