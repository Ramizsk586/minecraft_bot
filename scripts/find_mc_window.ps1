Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class WinCap {
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBmp, uint nFlags);
    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc enumFunc, int lParam);
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    public delegate bool EnumWindowsProc(IntPtr hWnd, int lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left; public int Top; public int Right; public int Bottom;
    }

    public static byte[] CaptureWindowOrScreen(string targetTitlePattern) {
        IntPtr targetHwnd = IntPtr.Zero;
        RECT targetRect = new RECT();

        EnumWindows((hWnd, lParam) => {
            if (IsWindowVisible(hWnd)) {
                StringBuilder sb = new StringBuilder(256);
                GetWindowText(hWnd, sb, 256);
                string title = sb.ToString();
                if (!string.IsNullOrEmpty(title) && title.IndexOf(targetTitlePattern, StringComparison.OrdinalIgnoreCase) >= 0) {
                    if (title.IndexOf("Qoder", StringComparison.OrdinalIgnoreCase) < 0 && title.IndexOf("Chrome", StringComparison.OrdinalIgnoreCase) < 0) {
                        targetHwnd = hWnd;
                        GetWindowRect(hWnd, out targetRect);
                        return false;
                    }
                }
            }
            return true;
        }, 0);

        int width, height;
        Bitmap bmp;

        if (targetHwnd != IntPtr.Zero && (targetRect.Right - targetRect.Left) > 100) {
            width = targetRect.Right - targetRect.Left;
            height = targetRect.Bottom - targetRect.Top;
            bmp = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                IntPtr hdc = g.GetHdc();
                bool ok = PrintWindow(targetHwnd, hdc, 2);
                g.ReleaseHdc(hdc);
                if (!ok) {
                    g.CopyFromScreen(targetRect.Left, targetRect.Top, 0, 0, new Size(width, height));
                }
            }
        } else {
            Rectangle bounds = System.Windows.Forms.Screen.PrimaryScreen.Bounds;
            width = bounds.Width;
            height = bounds.Height;
            bmp = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.CopyFromScreen(0, 0, 0, 0, bounds.Size);
            }
        }

        using (MemoryStream ms = new MemoryStream()) {
            int outW = width;
            int outH = height;
            if (outW > 1280) {
                outH = (int)((double)height * 1280.0 / width);
                outW = 1280;
            }
            using (Bitmap resized = new Bitmap(bmp, new Size(outW, outH))) {
                ImageCodecInfo jpgEncoder = GetEncoder(ImageFormat.Jpeg);
                EncoderParameters ep = new EncoderParameters(1);
                ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 80L);
                resized.Save(ms, jpgEncoder, ep);
            }
            bmp.Dispose();
            return ms.ToArray();
        }
    }

    private static ImageCodecInfo GetEncoder(ImageFormat format) {
        ImageCodecInfo[] codecs = ImageCodecInfo.GetImageEncoders();
        foreach (ImageCodecInfo codec in codecs) {
            if (codec.FormatID == format.Guid) return codec;
        }
        return null;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bytes = [WinCap]::CaptureWindowOrScreen("Minecraft")
[System.IO.File]::WriteAllBytes("a:\Minecraft_bot\scripts\test_cap.jpg", $bytes)
Write-Host "Captured bytes: " $bytes.Length

