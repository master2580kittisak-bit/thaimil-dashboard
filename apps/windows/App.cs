// แอปทหารสยามบน Windows: หน้าต่างที่เปิดเว็บของแมพ เว็บอัปเดตเมื่อไร แอปได้ของใหม่ทันที
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("ทหารสยาม | RTA")]
[assembly: AssemblyProduct("ทหารสยาม | RTA")]
[assembly: AssemblyDescription("แอปของแมพทหารสยาม | RTA")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class Program
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);

    [STAThread]
    static void Main()
    {
        bool first;
        using (new Mutex(true, "ThaharnSiam.RTA.App", out first))
        {
            if (!first)
            {
                // เปิดอยู่แล้ว: เรียกหน้าต่างเดิมขึ้นมา
                var self = Process.GetCurrentProcess();
                foreach (var other in Process.GetProcessesByName(self.ProcessName))
                {
                    if (other.Id == self.Id || other.MainWindowHandle == IntPtr.Zero) continue;
                    if (IsIconic(other.MainWindowHandle)) ShowWindow(other.MainWindowHandle, 9);
                    SetForegroundWindow(other.MainWindowHandle);
                }
                return;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainWindow());
        }
    }
}

class MainWindow : Form
{
    const string Web = "https://thaimil-dashboard-f58a.vercel.app";
    const string Home = Web + "/?page=home";
    const string AppName = "ทหารสยาม | RTA";
    static readonly Color Back = Color.FromArgb(12, 17, 13);
    static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ThaharnSiam");
    static readonly string Place = Path.Combine(Data, "window.txt");

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    readonly WebView2 view = new WebView2();

    public MainWindow()
    {
        Text = AppName;
        BackColor = Back;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize = new Size(400, 600);
        Size = new Size(1280, 820);
        StartPosition = FormStartPosition.CenterScreen;
        RestorePlace();
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = Back;
        Controls.Add(view);
        Load += delegate { Start(); };
        FormClosing += delegate { SavePlace(); };
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
    }

    async void Start()
    {
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Data, "WebView2"));
            await view.EnsureCoreWebView2Async(environment);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (MessageBox.Show("เครื่องนี้ยังไม่มี Microsoft Edge WebView2 ซึ่งแอปต้องใช้\nกด OK เพื่อเปิดหน้าโหลดฟรีของ Microsoft", AppName, MessageBoxButtons.OKCancel, MessageBoxIcon.Information) == DialogResult.OK)
                Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/consumer/");
            Close();
            return;
        }
        catch (Exception error)
        {
            MessageBox.Show("เปิดแอปไม่สำเร็จ ลองปิดแล้วเปิดใหม่\n\n" + error.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = view.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.UserAgent += " ThaharnSiamApp/1.0";
        core.DocumentTitleChanged += delegate { Text = core.DocumentTitle.Contains("ทหารสยาม") ? core.DocumentTitle : AppName; };
        core.NewWindowRequested += (sender, e) =>
        {
            e.Handled = true;
            if (Inside(e.Uri)) core.Navigate(e.Uri); else Outside(e.Uri);
        };
        core.NavigationStarting += (sender, e) =>
        {
            if (Inside(e.Uri) || e.Uri.StartsWith("data:text/html", StringComparison.Ordinal) || e.Uri == "about:blank") return;
            e.Cancel = true;
            Outside(e.Uri);
        };
        core.NavigationCompleted += (sender, e) =>
        {
            // มีรหัสตอบกลับ = เว็บตอบแล้ว, ยกเลิกเอง = ลิงก์ที่ส่งไปเปิดนอกแอป
            if (e.IsSuccess || e.HttpStatusCode != 0 || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled || e.WebErrorStatus == CoreWebView2WebErrorStatus.ConnectionAborted) return;
            core.NavigateToString("<!doctype html><html lang=th><meta charset=utf-8><title>ทหารสยาม | RTA</title><body style=\"margin:0;height:100vh;display:grid;place-items:center;background:#0c110d;color:#f1efe6;font:16px 'Leelawadee UI',sans-serif;text-align:center\"><div><h1 style='font-size:24px'>ต่ออินเทอร์เน็ตไม่ได้</h1><p>เช็กเน็ตแล้วกดลองใหม่</p><a href='" + Home + "' style='display:inline-block;margin-top:12px;padding:12px 28px;border-radius:12px;background:#e4bb5b;color:#0c110d;font-weight:700;text-decoration:none'>ลองใหม่</a></div>");
        };
        core.Navigate(Home);
    }

    /** เปิดในแอปเฉพาะเว็บของแมพกับหน้าเข้าสู่ระบบ Discord ที่เหลือส่งไปเบราว์เซอร์ */
    static bool Inside(string address)
    {
        Uri uri;
        if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttps) return false;
        if (uri.GetLeftPart(UriPartial.Authority) == Web) return true;
        return uri.Host == "discord.com" && (uri.AbsolutePath.StartsWith("/oauth2/") || uri.AbsolutePath.StartsWith("/api/oauth2/") || uri.AbsolutePath == "/login" || uri.AbsolutePath == "/register");
    }

    static void Outside(string address)
    {
        Uri uri;
        if (Uri.TryCreate(address, UriKind.Absolute, out uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
            try { Process.Start(uri.AbsoluteUri); } catch (System.ComponentModel.Win32Exception) { }
    }

    void RestorePlace()
    {
        try
        {
            var p = Array.ConvertAll(File.ReadAllText(Place).Split(','), int.Parse);
            var bounds = new Rectangle(p[0], p[1], p[2], p[3]);
            // จอที่เคยใช้อาจถูกถอดไปแล้ว
            if (Screen.GetWorkingArea(bounds).IntersectsWith(bounds))
            {
                StartPosition = FormStartPosition.Manual;
                Bounds = bounds;
            }
            if (p[4] == 1) WindowState = FormWindowState.Maximized;
        }
        catch (Exception) { }
    }

    void SavePlace()
    {
        try
        {
            var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            Directory.CreateDirectory(Data);
            File.WriteAllText(Place, string.Join(",", b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized ? 1 : 0));
        }
        catch (Exception) { }
    }
}
