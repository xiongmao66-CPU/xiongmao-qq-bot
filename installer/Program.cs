using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http;
using System.Text;

namespace XiongmaoSetup;

internal static class Program
{
    public const string Version = "0.3.3";
    public const string Repo = "xiongmao66-CPU/xiongmao-qq-bot";
    public static readonly string SourceZipUrl = $"https://github.com/{Repo}/releases/latest/download/xiongmao-qq-bot-source.zip";
    public static readonly string DefaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "xiongmao-qq-bot");

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new SetupForm());
    }

    public static (int code, string text) Run(string file, string args, string? cwd = null, int timeoutMs = 180000)
    {
        var psi = new ProcessStartInfo(file, args)
        {
            UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true,
            CreateNoWindow = true, WorkingDirectory = cwd ?? Environment.CurrentDirectory,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        using var p = Process.Start(psi)!;
        var sb = new StringBuilder();
        p.OutputDataReceived += (_, e) => { if (e.Data != null) lock (sb) sb.AppendLine(e.Data); };
        p.ErrorDataReceived += (_, e) => { if (e.Data != null) lock (sb) sb.AppendLine(e.Data); };
        p.BeginOutputReadLine(); p.BeginErrorReadLine();
        if (!p.WaitForExit(timeoutMs)) { try { p.Kill(true); } catch { } return (-1, "命令超时：" + file + " " + args); }
        p.WaitForExit();
        return (p.ExitCode, sb.ToString().Trim());
    }

    public static (bool ok, string detail) CheckCommand(string file, string args)
    {
        try { var r = Run(file, args, timeoutMs: 15000); return (r.code == 0, r.code == 0 ? r.text.Split('\n')[0].Trim() : r.text); }
        catch (Exception e) { return (false, e.Message); }
    }

    public static (bool ok, string detail) CheckNode()
    {
        var (ok, detail) = CheckCommand("node", "--version");
        if (!ok) return (false, "未找到 Node.js（需要 >= 22.13.0）");
        var v = detail.TrimStart('v').Split('.');
        if (v.Length < 2 || !int.TryParse(v[0], out var maj) || !int.TryParse(v[1], out var min)) return (false, "Node 版本无法识别：" + detail);
        var good = maj > 22 || (maj == 22 && min >= 13);
        return (good, good ? detail + "（满足 >= 22.13.0）" : detail + " 太旧，需要 >= 22.13.0");
    }

    public static async Task<bool> PortOpenAsync(string host, int port)
    {
        try
        {
            using var c = new System.Net.Sockets.TcpClient();
            var task = c.ConnectAsync(host, port);
            var done = await Task.WhenAny(task, Task.Delay(1000));
            if (done != task) return false;
            await task; return c.Connected;
        }
        catch { return false; }
    }
}

internal sealed class SetupForm : Form
{
    readonly TextBox dirBox = new() { Text = Program.DefaultDir, Dock = DockStyle.Fill };
    readonly ListView checks = new() { View = View.Details, FullRowSelect = true, Dock = DockStyle.Fill, Columns = { "检测项", "结果" } };
    readonly TextBox log = new() { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, Height = 160 };
    readonly Button btnCheck = new() { Text = "重新检测环境", AutoSize = true };
    readonly Button btnInstall = new() { Text = "安装并打开首次使用向导", AutoSize = true };
    readonly Button btnBrowse = new() { Text = "选择目录…", AutoSize = true };
    readonly ToolStripStatusLabel status = new() { Text = "正在检测…", Spring = true, TextAlign = ContentAlignment.MiddleLeft };
    bool busy;

    public SetupForm()
    {
        Text = "xiongmao-qq-bot 一键安装 · v" + Program.Version;
        Width = 760; Height = 640; MinimumSize = new Size(620, 500);
        StartPosition = FormStartPosition.CenterScreen;
        var title = new Label { Text = "xiongmao-qq-bot · 环境检测与安装", Font = new Font(Font.FontFamily, 15f, FontStyle.Bold), AutoSize = true, Margin = new Padding(0, 0, 0, 6) };
        var sub = new Label { Text = "先检测 Node.js / Git / 本机服务端口。安装包会下载源码、安装依赖并打开浏览器向导；不会改动 QQ 或 DSH 配置。\n提示：本项目未购买代码签名证书，本程序是未签名应用；Windows 可能提示「未知发布者」，核对哈希后点「更多信息 → 仍要运行」即可。", AutoSize = true, ForeColor = SystemColors.GrayText, Margin = new Padding(0, 0, 0, 12) };
        var dirPanel = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, WrapContents = false };
        dirPanel.Controls.Add(new Label { Text = "安装目录：", AutoSize = true, Padding = new Padding(0, 8, 0, 0) });
        dirPanel.Controls.Add(dirBox); dirBox.Width = 450; dirPanel.Controls.Add(btnBrowse);
        var buttons = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(0, 8, 0, 8) };
        buttons.Controls.Add(btnCheck); buttons.Controls.Add(btnInstall);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 6, ColumnCount = 1, Padding = new Padding(16) };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize)); layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 170));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.Controls.Add(title, 0, 0); layout.Controls.Add(sub, 0, 1); layout.Controls.Add(dirPanel, 0, 2);
        checks.Anchor = AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Top; layout.Controls.Add(checks, 0, 3);
        layout.Controls.Add(buttons, 0, 4); layout.Controls.Add(log, 0, 5);
        StatusStrip strip = new(); strip.Items.Add(status); Controls.Add(layout); Controls.Add(strip);
        btnCheck.Click += async (_, _) => await RunChecksAsync();
        btnInstall.Click += async (_, _) => await InstallAsync();
        btnBrowse.Click += (_, _) => { using var d = new FolderBrowserDialog(); d.SelectedPath = dirBox.Text; if (d.ShowDialog() == DialogResult.OK) dirBox.Text = d.SelectedPath; };
        Shown += async (_, _) => await RunChecksAsync();
    }

    void Append(string s) { log.AppendText(DateTime.Now.ToString("HH:mm:ss ") + s + Environment.NewLine); status.Text = s.Length > 100 ? s[..100] : s; }
    void SetBusy(bool b) { busy = b; btnCheck.Enabled = btnInstall.Enabled = btnBrowse.Enabled = !b; UseWaitCursor = b; }

    async Task RunChecksAsync()
    {
        if (busy) return;
        SetBusy(true); checks.Items.Clear(); Append("开始环境检测…");
        try
        {
            await Task.Run(async () =>
            {
                var results = new List<(string label, bool ok, string detail)>();
                var (nodeOk, nodeDetail) = Program.CheckNode(); results.Add(("Node.js", nodeOk, nodeDetail));
                var git = Program.CheckCommand("git", "--version"); results.Add(("Git", git.ok, git.detail));
                results.Add(("安装来源", true, "GitHub Releases: " + Program.Repo));
                results.Add(("DSH 端口 3080", await Program.PortOpenAsync("127.0.0.1", 3080), "可选；桥接启动前需就绪"));
                results.Add(("OneBot HTTP 3000", await Program.PortOpenAsync("127.0.0.1", 3000), "可选；网关启动后供桥接连接"));
                results.Add(("OneBot WS 3001", await Program.PortOpenAsync("127.0.0.1", 3001), "可选；QQ 收发依赖"));
                Invoke(() =>
                {
                    foreach (var r in results) checks.Items.Add(new ListViewItem(new[] { r.label, (r.ok ? "✓ 通过" : "✗ 未通过") + " — " + r.detail }));
                    var core = results[0].ok && results[1].ok;
                    if (!results[0].ok) Append("提示：请先安装 Node.js >= 22.13.0：https://nodejs.org/ ；Git 可选，仅源码目录安装需要。");
                    status.Text = core ? "核心环境检测通过；可以开始安装。" : "核心环境有未通过项，请先处理。";
                });
            });
        }
        catch (Exception e) { Append("检测失败：" + e.Message); }
        finally { SetBusy(false); }
    }

    async Task InstallAsync()
    {
        if (busy) return;
        var dir = dirBox.Text.Trim();
        if (string.IsNullOrWhiteSpace(dir)) { MessageBox.Show(this, "请选择安装目录。"); return; }
        var node = Program.CheckNode();
        if (!node.ok) { MessageBox.Show(this, "Node.js 不可用：" + node.detail + "\n请先从 https://nodejs.org/ 安装 Node.js 22 LTS 后重新检测。", "缺少运行环境"); return; }
        try { if (!File.Exists(Path.Combine(dir, "package.json"))) { if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any()) { if (MessageBox.Show(this, "目录非空且没有 package.json，安装会写入新文件。继续？", "确认目录", MessageBoxButtons.OKCancel) != DialogResult.OK) return; } } }
        catch (Exception e) { MessageBox.Show(this, e.Message); return; }
        SetBusy(true);
        try
        {
            Append("安装目录：" + dir);
            await Task.Run(async () =>
            {
                if (!File.Exists(Path.Combine(dir, "package.json")))
                {
                    Directory.CreateDirectory(dir);
                    var zip = Path.Combine(Path.GetTempPath(), "xiongmao-qq-bot-source-" + Guid.NewGuid().ToString("N") + ".zip");
                    Invoke(() => Append("下载源码包（GitHub Release）…"));
                    using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) })
                    {
                        http.DefaultRequestHeaders.UserAgent.ParseAdd("xiongmao-qq-bot-setup/" + Program.Version);
                        using var resp = await http.GetAsync(Program.SourceZipUrl, HttpCompletionOption.ResponseHeadersRead);
                        if (!resp.IsSuccessStatusCode) throw new Exception("源码包下载失败：HTTP " + (int)resp.StatusCode + "。" + "也可从 GitHub Releases 页面手动下载并解压到该目录。");
                        await using var fs = File.Create(zip); await resp.Content.CopyToAsync(fs);
                    }
                    var tmpDir = Path.Combine(Path.GetTempPath(), "xiongmao-extract-" + Guid.NewGuid().ToString("N"));
                    ZipFile.ExtractToDirectory(zip, tmpDir);
                    var entries = Directory.GetFileSystemEntries(tmpDir);
                    var srcRoot = entries.Length == 1 && Directory.Exists(entries[0]) ? entries[0] : tmpDir;
                    foreach (var ent in Directory.GetFileSystemEntries(srcRoot))
                    {
                        var name = Path.GetFileName(ent); var dest = Path.Combine(dir, name);
                        if (Directory.Exists(ent)) { if (Directory.Exists(dest)) Directory.Delete(dest, true); CopyDirectory(ent, dest); }
                        else File.Copy(ent, dest, true);
                    }
                    try { File.Delete(zip); } catch { }
                }
                else { Invoke(() => Append("目录中已有源码，跳过下载。")); }
                if (!File.Exists(Path.Combine(dir, "config.json")) && File.Exists(Path.Combine(dir, "config.example.json")))
                    File.Copy(Path.Combine(dir, "config.example.json"), Path.Combine(dir, "config.json"));
                Invoke(() => Append("运行 npm install（可能需要几分钟）…"));
                var npm = Program.Run("npm.cmd", "install --no-audit --no-fund", dir, 900000);
                if (npm.code != 0) throw new Exception("npm install 失败：" + npm.text + "\n请检查网络/npm 后重新点击安装。");
                Invoke(() => Append("依赖安装完成。启动控制面板与向导…"));
                await StartPanelAndOpenWizardAsync(dir);
            });
        }
        catch (Exception e) { Append("安装失败：" + e.Message); Invoke(() => MessageBox.Show(this, e.Message, "安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error)); }
        finally { SetBusy(false); }
    }

    static void CopyDirectory(string src, string dest)
    {
        Directory.CreateDirectory(dest);
        foreach (var ent in Directory.GetFileSystemEntries(src))
        {
            var name = Path.GetFileName(ent); var target = Path.Combine(dest, name);
            if (Directory.Exists(ent)) CopyDirectory(ent, target); else File.Copy(ent, target, true);
        }
    }

    async Task StartPanelAndOpenWizardAsync(string dir)
    {
        var server = Path.Combine(dir, "launcher", "server.mjs");
        if (!File.Exists(server)) throw new Exception("找不到 launcher/server.mjs");
        var port = 3210;
        try { if (await Program.PortOpenAsync("127.0.0.1", port)) { Invoke(() => Append("端口 3210 已在使用，直接打开已运行的面板。")); } else Launch(dir, server); }
        catch { Launch(dir, server); }
        await Task.Delay(1200);
        Process.Start(new ProcessStartInfo("http://127.0.0.1:3210/setup") { UseShellExecute = true });
        Invoke(() => { Append("已打开首次使用向导。若浏览器没有自动打开，请访问 http://127.0.0.1:3210/setup"); status.Text = "安装完成；在浏览器向导里填写 DSH / OneBot 连接信息。"; });
    }

    static void Launch(string dir, string server)
    {
        var psi = new ProcessStartInfo("node", '"' + server + '"') { UseShellExecute = true, WorkingDirectory = dir, WindowStyle = ProcessWindowStyle.Minimized };
        Process.Start(psi);
    }
}
