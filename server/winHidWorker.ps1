$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public class UmbraNativeHid {
  [StructLayout(LayoutKind.Sequential)]
  public struct OVERLAPPED {
    public IntPtr Internal;
    public IntPtr InternalHigh;
    public int Offset;
    public int OffsetHigh;
    public IntPtr hEvent;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct SP_DEVICE_INTERFACE_DATA {
    public int cbSize;
    public Guid InterfaceClassGuid;
    public int Flags;
    public IntPtr Reserved;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct HIDD_ATTRIBUTES {
    public int Size;
    public ushort VendorID;
    public ushort ProductID;
    public ushort VersionNumber;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct HIDP_CAPS {
    public ushort Usage;
    public ushort UsagePage;
    public ushort InputReportByteLength;
    public ushort OutputReportByteLength;
    public ushort FeatureReportByteLength;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)]
    public ushort[] Reserved;
    public ushort NumberLinkCollectionNodes;
    public ushort NumberInputButtonCaps;
    public ushort NumberInputValueCaps;
    public ushort NumberInputDataIndices;
    public ushort NumberOutputButtonCaps;
    public ushort NumberOutputValueCaps;
    public ushort NumberOutputDataIndices;
    public ushort NumberFeatureButtonCaps;
    public ushort NumberFeatureValueCaps;
    public ushort NumberFeatureDataIndices;
  }

  [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid hidGuid);
  [DllImport("hid.dll")] static extern bool HidD_GetAttributes(IntPtr h, ref HIDD_ATTRIBUTES a);
  [DllImport("hid.dll")] static extern bool HidD_GetPreparsedData(IntPtr h, out IntPtr p);
  [DllImport("hid.dll")] static extern bool HidD_FreePreparsedData(IntPtr p);
  [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr p, out HIDP_CAPS c);
  [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr SetupDiGetClassDevs(ref Guid ClassGuid, IntPtr Enumerator, IntPtr hwndParent, uint Flags);
  [DllImport("setupapi.dll", SetLastError = true)]
  static extern bool SetupDiEnumDeviceInterfaces(IntPtr DeviceInfoSet, IntPtr DeviceInfoData, ref Guid InterfaceClassGuid, uint MemberIndex, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData);
  [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr DeviceInfoSet, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData, IntPtr DeviceInterfaceDetailData, uint DeviceInterfaceDetailDataSize, out uint RequiredSize, IntPtr DeviceInfoData);
  [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr DeviceInfoSet);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr CreateFile(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, ref OVERLAPPED lpOverlapped);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool ReadFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, ref OVERLAPPED lpOverlapped);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetOverlappedResult(IntPtr hFile, ref OVERLAPPED lpOverlapped, out uint lpNumberOfBytesTransferred, bool bWait);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CancelIo(IntPtr hFile);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr CreateEvent(IntPtr lpEventAttributes, bool bManualReset, bool bInitialState, string lpName);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool ResetEvent(IntPtr hEvent);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);
  [DllImport("winmm.dll")]
  static extern uint timeBeginPeriod(uint uPeriod);
  [DllImport("winmm.dll")]
  static extern uint timeEndPeriod(uint uPeriod);

  private static IntPtr _handle = new IntPtr(-1);
  private static IntPtr _writeEvent = CreateEvent(IntPtr.Zero, true, false, null);
  private static string _devicePath = null;
  private static ushort _vendorId = 0x1A86;
  private static ushort _productId = 0xFE04;
  private static bool _timerBoostActive = false;

  public static void SetTimerResolution(bool enable) {
    if (enable && !_timerBoostActive) {
      timeBeginPeriod(1);
      _timerBoostActive = true;
    } else if (!enable && _timerBoostActive) {
      timeEndPeriod(1);
      _timerBoostActive = false;
    }
  }

  public static string FindDevicePath() {
    Guid hidGuid;
    HidD_GetHidGuid(out hidGuid);
    IntPtr set = SetupDiGetClassDevs(ref hidGuid, IntPtr.Zero, IntPtr.Zero, 0x12);
    if (set == new IntPtr(-1)) return null;
    try {
      SP_DEVICE_INTERFACE_DATA ifData = new SP_DEVICE_INTERFACE_DATA();
      ifData.cbSize = Marshal.SizeOf(ifData);
      string fallback = null;
      for (uint i = 0; SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref hidGuid, i, ref ifData); i++) {
        uint req = 0;
        SetupDiGetDeviceInterfaceDetail(set, ref ifData, IntPtr.Zero, 0, out req, IntPtr.Zero);
        if (req == 0) continue;
        IntPtr detail = Marshal.AllocHGlobal((int)req);
        try {
          Marshal.WriteInt32(detail, IntPtr.Size == 8 ? 8 : 6);
          if (SetupDiGetDeviceInterfaceDetail(set, ref ifData, detail, req, out req, IntPtr.Zero)) {
            string path = Marshal.PtrToStringUni(IntPtr.Add(detail, 4));
            IntPtr h = CreateFile(path, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
            if (h != new IntPtr(-1)) {
              try {
                HIDD_ATTRIBUTES attr = new HIDD_ATTRIBUTES { Size = Marshal.SizeOf(typeof(HIDD_ATTRIBUTES)) };
                if (HidD_GetAttributes(h, ref attr) && attr.VendorID == 0x1A86 && (attr.ProductID == 0xFE04 || attr.ProductID == 0xFE05)) {
                  IntPtr pp;
                  if (HidD_GetPreparsedData(h, out pp)) {
                    HIDP_CAPS caps;
                    HidP_GetCaps(pp, out caps);
                    HidD_FreePreparsedData(pp);
                    if (caps.UsagePage == 0xFF00 && caps.OutputReportByteLength == 65) {
                      _vendorId = attr.VendorID;
                      _productId = attr.ProductID;
                      return path;
                    }
                    if (caps.OutputReportByteLength == 65 && fallback == null) {
                      _vendorId = attr.VendorID;
                      _productId = attr.ProductID;
                      fallback = path;
                    }
                  }
                }
              } finally { CloseHandle(h); }
            }
          }
        } finally { Marshal.FreeHGlobal(detail); }
      }
      return fallback;
    } finally { SetupDiDestroyDeviceInfoList(set); }
  }

  public static bool OpenDevice() {
    CloseDevice();
    string path = FindDevicePath();
    if (path == null) return false;
    IntPtr h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    if (h == new IntPtr(-1)) return false;
    _handle = h;
    _devicePath = path;
    return true;
  }

  public static void CloseDevice() {
    if (_handle != new IntPtr(-1)) {
      CloseHandle(_handle);
      _handle = new IntPtr(-1);
    }
    _devicePath = null;
  }

  public static bool IsOpen() { return _handle != new IntPtr(-1); }
  public static ushort GetProductId() { return _productId; }
  public static string GetDevicePath() { return _devicePath ?? ""; }

  public static bool WriteReport65(byte[] report65) {
    if (_handle == new IntPtr(-1)) return false;
    ResetEvent(_writeEvent);
    OVERLAPPED ovW = new OVERLAPPED { hEvent = _writeEvent };
    uint written = 0;
    bool ok = WriteFile(_handle, report65, 65, out written, ref ovW);
    if (!ok) {
      int err = Marshal.GetLastWin32Error();
      if (err == 997) {
        if (WaitForSingleObject(_writeEvent, 800) == 0) {
          ok = GetOverlappedResult(_handle, ref ovW, out written, false);
        } else {
          CancelIo(_handle);
          ok = false;
        }
      }
    }
    if (!ok || written != 65) {
      CloseDevice();
      return false;
    }
    return true;
  }

  public static int WriteFrameBatchBase64(string packedB64, int minFrameMs) {
    if (_handle == new IntPtr(-1) || string.IsNullOrEmpty(packedB64)) return -1;
    Stopwatch sw = minFrameMs > 0 ? Stopwatch.StartNew() : null;
    byte[] all = Convert.FromBase64String(packedB64);
    int count = all.Length / 65;
    byte[] packet = new byte[65];
    for (int i = 0; i < count; i++) {
      Buffer.BlockCopy(all, i * 65, packet, 0, 65);
      if (!WriteReport65(packet)) {
        return -1;
      }
    }
    if (sw != null) {
      int rem = minFrameMs - (int)sw.ElapsedMilliseconds;
      if (rem > 1) {
        Thread.Sleep(rem - 1);
      }
    }
    return count;
  }

  public static byte[] ReadReport65(uint timeoutMs) {
    if (_handle == new IntPtr(-1)) return null;
    IntPtr evR = CreateEvent(IntPtr.Zero, true, false, null);
    OVERLAPPED ovR = new OVERLAPPED { hEvent = evR };
    byte[] inBuf = new byte[65];
    uint read = 0;
    bool ok = ReadFile(_handle, inBuf, 65, out read, ref ovR);
    if (!ok) {
      int err = Marshal.GetLastWin32Error();
      if (err == 997) {
        if (WaitForSingleObject(evR, timeoutMs) == 0) {
          ok = GetOverlappedResult(_handle, ref ovR, out read, false);
        } else {
          CancelIo(_handle);
          ok = false;
        }
      }
    }
    CloseHandle(evR);
    if (!ok || read == 0) return null;
    byte[] trimmed = new byte[read];
    Array.Copy(inBuf, trimmed, (int)read);
    return trimmed;
  }
}
"@

function Send-NativeBytes([byte[]]$body) {
  $buf = New-Object byte[] 65
  $buf[0] = 0x00
  $buf[1] = 0x52
  $buf[2] = 0x42
  $buf[3] = [byte](($body.Length + 5) -band 0xFF)
  $buf[4] = 0x00
  [int]$sum = 0x52 + 0x42 + $buf[3]
  for ($i = 0; $i -lt $body.Length; $i++) {
    $buf[5 + $i] = $body[$i]
    $sum += $body[$i]
  }
  $buf[5 + $body.Length] = [byte]($sum -band 0xFF)
  return [UmbraNativeHid]::WriteReport65($buf)
}

function Initialize-UmbraHub {
  if (-not [UmbraNativeHid]::OpenDevice()) {
    Write-Output "ERR:NO_DEVICE"
    return
  }
  $null = Send-NativeBytes @(0x00)
  Start-Sleep -Milliseconds 15
  $infoBytes = [UmbraNativeHid]::ReadReport65(350)
  $infoB64 = if ($infoBytes) { [Convert]::ToBase64String($infoBytes) } else { "" }

  $null = Send-NativeBytes @(0x01, 0xFF)
  Start-Sleep -Milliseconds 15
  $topoBytes = [UmbraNativeHid]::ReadReport65(350)
  $topoB64 = if ($topoBytes) { [Convert]::ToBase64String($topoBytes) } else { "" }

  # Take full software authority (FD 01) and disable motherboard passthrough (08 01)
  $null = Send-NativeBytes @(0xFD, 0x01)
  Start-Sleep -Milliseconds 10
  $null = Send-NativeBytes @(0x08, 0x01)

  $pidHex = [UmbraNativeHid]::GetProductId().ToString("X4")
  Write-Output "OK:CONNECTED:$pidHex`:$infoB64`:$topoB64"
}

[UmbraNativeHid]::SetTimerResolution($true)
Write-Output "READY"
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line -eq "INIT") {
    Initialize-UmbraHub
  } elseif ($line -eq "TOPO") {
    if (-not [UmbraNativeHid]::IsOpen()) { $null = [UmbraNativeHid]::OpenDevice() }
    if ([UmbraNativeHid]::IsOpen()) {
      $null = Send-NativeBytes @(0x01, 0xFF)
      Start-Sleep -Milliseconds 15
      $topoBytes = [UmbraNativeHid]::ReadReport65(350)
      $topoB64 = if ($topoBytes) { [Convert]::ToBase64String($topoBytes) } else { "" }
      Write-Output "OK:TOPO:$topoB64"
    } else {
      Write-Output "ERR:NO_DEVICE"
    }
  } elseif ($line -eq "AUTODETECT") {
    if (-not [UmbraNativeHid]::IsOpen()) { $null = [UmbraNativeHid]::OpenDevice() }
    if ([UmbraNativeHid]::IsOpen()) {
      $null = Send-NativeBytes @(0x07)
      Start-Sleep -Milliseconds 1800
      Initialize-UmbraHub
    } else {
      Write-Output "ERR:NO_DEVICE"
    }
  } elseif ($line -eq "OFF") {
    if ([UmbraNativeHid]::IsOpen()) {
      $null = Send-NativeBytes @(0x06)
    }
    Write-Output "OK:OFF"
  } elseif ($line -eq "CLOSE") {
    if ([UmbraNativeHid]::IsOpen()) {
      $null = Send-NativeBytes @(0x06)
      [UmbraNativeHid]::CloseDevice()
    }
    Write-Output "OK:CLOSED"
  } elseif ($line.StartsWith("FRAMEBATCH:")) {
    if (-not [UmbraNativeHid]::IsOpen()) {
      Write-Output "ERR:NOT_OPEN"
      continue
    }
    $arg = $line.Substring(11)
    $colonIdx = $arg.IndexOf(':')
    [int]$minFrameMs = 0
    $b64 = $arg
    if ($colonIdx -gt 0) {
      [void][int]::TryParse($arg.Substring(0, $colonIdx), [ref]$minFrameMs)
      $b64 = $arg.Substring($colonIdx + 1)
    }
    $sentCount = [UmbraNativeHid]::WriteFrameBatchBase64($b64, $minFrameMs)
    if ($sentCount -ge 0) {
      Write-Output "OK:FRAME:$sentCount"
    } else {
      Write-Output "ERR:WRITE_FAIL"
    }
  } elseif ($line.StartsWith("FRAME:")) {
    if (-not [UmbraNativeHid]::IsOpen()) {
      Write-Output "ERR:NOT_OPEN"
      continue
    }
    $parts = $line.Substring(6).Split(",")
    $okAll = $true
    foreach ($b64 in $parts) {
      if ([string]::IsNullOrEmpty($b64)) { continue }
      $raw = [Convert]::FromBase64String($b64)
      if ($raw.Length -eq 65) {
        if (-not [UmbraNativeHid]::WriteReport65($raw)) {
          $okAll = $false
          break
        }
      }
    }
    if ($okAll) {
      Write-Output "OK:FRAME:$($parts.Count)"
    } else {
      Write-Output "ERR:WRITE_FAIL"
    }
  } elseif ($line -eq "QUIT") {
    [UmbraNativeHid]::CloseDevice()
    break
  }
  [Console]::Out.Flush()
}
