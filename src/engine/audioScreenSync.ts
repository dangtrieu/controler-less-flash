/**
 * Web Audio API (AnalyserNode) & Screen Capture Canvas Sampler (30 FPS)
 * Supports live browser microphone/display media with deterministic synthetic fallback
 * so Music Sync and Screen Sync work seamlessly even without hardware permissions.
 */

import { RGBColor } from '../hid/asiahorseProtocol';

export interface AudioSpectrumData {
  bass: number;   // 0..1
  mid: number;    // 0..1
  treble: number; // 0..1
  bins: number[]; // 16 frequency bars (0..1)
  source: 'live-mic' | 'synthetic-beat';
}

export class AudioScreenSyncController {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;
  private liveAudioActive = false;

  private screenStream: MediaStream | null = null;
  private screenVideo: HTMLVideoElement | null = null;
  private screenCanvas: HTMLCanvasElement | null = null;
  private screenCtx: CanvasRenderingContext2D | null = null;
  private liveScreenActive = false;
  private onScreenEndedCallback: (() => void) | null = null;

  public setOnScreenEnded(cb: (() => void) | null): void {
    this.onScreenEndedCallback = cb;
  }

  public isLiveAudioActive(): boolean {
    return this.liveAudioActive;
  }

  public isLiveScreenActive(): boolean {
    return this.liveScreenActive;
  }

  /**
   * Starts real-time microphone/system audio frequency analysis via Web Audio API.
   */
  public async startLiveAudio(): Promise<{ ok: boolean; message: string }> {
    this.stopLiveAudio();
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return {
          ok: false,
          message: 'Trình duyệt không hỗ trợ getUserMedia. Đang dùng bộ tạo nhịp Bass/Treble mô phỏng.',
        };
      }
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      this.audioCtx = new AudioContext();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      const source = this.audioCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.75;
      source.connect(this.analyser);
      this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.liveAudioActive = true;
      return { ok: true, message: 'Đã kết nối Web Audio AnalyserNode trực tiếp.' };
    } catch {
      this.stopLiveAudio();
      return {
        ok: false,
        message: 'Không cấp quyền Micro hoặc thiết bị không khả dụng. Đang chạy bộ tổng hợp xung nhạc tự động.',
      };
    }
  }

  public stopLiveAudio(): void {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.liveAudioActive = false;
  }

  /**
   * Samples current audio frequency spectrum (Bass / Mid / Treble + 16 visual bars).
   */
  public sampleAudioSpectrum(timestampMs: number, bpm = 124): AudioSpectrumData {
    if (this.liveAudioActive && this.analyser && this.freqBuffer) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      this.analyser.getByteFrequencyData(this.freqBuffer);
      const bins: number[] = [];
      for (let i = 0; i < 16; i++) {
        bins.push(Math.min(1, (this.freqBuffer[i] || 0) / 255));
      }
      const bass = (bins[0] + bins[1] + bins[2] + bins[3]) / 4;
      const mid = (bins[4] + bins[5] + bins[6] + bins[7] + bins[8] + bins[9]) / 6;
      const treble = (bins[10] + bins[11] + bins[12] + bins[13] + bins[14] + bins[15]) / 6;
      return { bass, mid, treble, bins, source: 'live-mic' };
    }

    // Synthetic EDM/Synthwave beat generator synchronized to BPM
    const beatPeriodSec = 60 / Math.max(60, Math.min(200, bpm));
    const t = timestampMs / 1000;
    const beatPhase = (t % beatPeriodSec) / beatPeriodSec;
    const kickEnvelope = Math.pow(Math.max(0, 1 - beatPhase * 2.4), 2);
    const bass = Math.min(1, 0.25 + 0.75 * kickEnvelope);
    const mid = Math.min(1, 0.2 + 0.65 * Math.abs(Math.sin(t * Math.PI * 2.2)));
    const treble = Math.min(1, 0.15 + 0.75 * Math.abs(Math.sin(t * Math.PI * 5.5 + 1.1)));

    const bins: number[] = [];
    for (let i = 0; i < 16; i++) {
      const freqRatio = i / 15;
      const wave =
        freqRatio < 0.3
          ? bass * (1 - freqRatio * 0.4)
          : freqRatio < 0.7
          ? mid * (0.7 + 0.3 * Math.sin(t * 6 + i))
          : treble * (0.6 + 0.4 * Math.cos(t * 9 + i));
      bins.push(Math.max(0.08, Math.min(1, wave)));
    }

    return { bass, mid, treble, bins, source: 'synthetic-beat' };
  }

  /**
   * Starts 30 FPS Screen Capture sampling via getDisplayMedia and offscreen <canvas>.
   */
  public async startLiveScreenCapture(): Promise<{ ok: boolean; message: string }> {
    this.stopLiveScreenCapture();
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        return {
          ok: false,
          message: 'Trình duyệt không hỗ trợ getDisplayMedia. Đang dùng bộ mô phỏng khung hình Ambilight.',
        };
      }
      this.screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });

      this.screenVideo = document.createElement('video');
      this.screenVideo.srcObject = this.screenStream;
      this.screenVideo.muted = true;
      this.screenVideo.playsInline = true;
      await this.screenVideo.play();

      this.screenCanvas = document.createElement('canvas');
      this.screenCanvas.width = 32;
      this.screenCanvas.height = 18;
      this.screenCtx = this.screenCanvas.getContext('2d', { willReadFrequently: true });
      this.liveScreenActive = true;

      this.screenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.stopLiveScreenCapture();
        this.onScreenEndedCallback?.();
      });

      return { ok: true, message: 'Đã kích hoạt lấy mẫu màn hình 30 FPS (Curtain Mode).' };
    } catch {
      this.stopLiveScreenCapture();
      return {
        ok: false,
        message: 'Đã hủy chia sẻ màn hình hoặc môi trường hạn chế quyền. Đang chạy Curtain Mode mô phỏng.',
      };
    }
  }

  public stopLiveScreenCapture(): void {
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    if (this.screenVideo) {
      this.screenVideo.pause();
      this.screenVideo.srcObject = null;
      this.screenVideo = null;
    }
    this.liveScreenActive = false;
  }

  /**
   * Samples 8 regional screen zones (Top-Left, Top-Mid, Top-Right, Right, Bottom-Right, Bottom-Mid, Bottom-Left, Left)
   * to map PC monitor colors onto the 10 case ARGB ports in Curtain Mode.
   */
  public sampleScreenZones(timestampMs: number): RGBColor[] {
    if (
      this.liveScreenActive &&
      this.screenVideo &&
      this.screenCanvas &&
      this.screenCtx &&
      this.screenVideo.readyState >= 2
    ) {
      this.screenCtx.drawImage(this.screenVideo, 0, 0, 32, 18);
      const frame = this.screenCtx.getImageData(0, 0, 32, 18).data;
      const samplePoint = (x: number, y: number): RGBColor => {
        const idx = (y * 32 + x) * 4;
        return {
          r: frame[idx] || 0,
          g: frame[idx + 1] || 0,
          b: frame[idx + 2] || 0,
        };
      };

      return [
        samplePoint(4, 2),
        samplePoint(16, 2),
        samplePoint(27, 2),
        samplePoint(28, 9),
        samplePoint(27, 15),
        samplePoint(16, 15),
        samplePoint(4, 15),
        samplePoint(3, 9),
      ];
    }

    // Dynamic ambient screen zones when live capture is off
    const t = timestampMs / 1000;
    const zones: RGBColor[] = [];
    for (let z = 0; z < 8; z++) {
      const phase = t * 1.4 + z * 0.7;
      zones.push({
        r: Math.round(70 + 160 * (0.5 + 0.5 * Math.sin(phase))),
        g: Math.round(90 + 150 * (0.5 + 0.5 * Math.cos(phase * 0.8))),
        b: Math.round(140 + 110 * (0.5 + 0.5 * Math.sin(phase * 1.2 + 1.5))),
      });
    }
    return zones;
  }
}
