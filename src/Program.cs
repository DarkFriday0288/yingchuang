using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("映窗 · 网页投屏")]
[assembly: System.Reflection.AssemblyProduct("映窗")]
[assembly: System.Reflection.AssemblyVersion("1.4.2.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

namespace YingChuang {
    internal static class Program {
        internal static readonly ManualResetEvent Stopped = new ManualResetEvent(false);
        static readonly List<TcpListener> listeners = new List<TcpListener>();
        internal static readonly List<string> Addresses = new List<string>();
        internal static int Port;
        internal static bool Test;
        internal static bool PlainLoopbackFixture;
        static TcpListener extra;
        static NotifyIcon tray;
        static EventWaitHandle reopen, runningVersion;
        internal static readonly string Version=typeof(Program).Assembly.GetName().Version.ToString(3);
        static readonly string BuildEvent=@"Local\YingChuang-Build-"+Version;

        [STAThread]
        static int Main(string[] args) {
            // The test runner uses only loopback, with no UI or single-instance state.
            bool test = args.Length >= 2 && args.Length <= 4 && (args[0] == "--test" || args[0]=="--test-tls");
            Test=test;
            PlainLoopbackFixture=test && args[0]=="--test";
            if (test && args.Length >= 3) Media.Fixture = args[2];
            if (test && args.Length == 4) Library.Fixture = args[3];
            bool serve = args.Length == 1 && args[0] == "--serve";
            int start = 5788;
            if (test && (!int.TryParse(args[1], out start) || start < 1024 || start > 65535)) return 2;
            try {
                if (!test && !serve) {
                    bool first;
                    reopen = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\YingChuang-Open-v1", out first);
                    if (!first) {
                        try {
                            using(EventWaitHandle.OpenExisting(BuildEvent)) reopen.Set();
                        } catch (WaitHandleCannotBeOpenedException) {
                            MessageBox.Show("电脑右下角的托盘中已有其他版本的映窗在运行。\n请先右键托盘图标，选择「退出映窗」，再打开当前版本。\n退出旧版会停止投屏、共享和它创建的热点。",
                                "映窗 "+Version+" · 版本提示",MessageBoxButtons.OK,MessageBoxIcon.Information);
                        }
                        return 0;
                    }
                    runningVersion=new EventWaitHandle(false,EventResetMode.ManualReset,BuildEvent);
                }
                var interfaces = new List<string>();
                // LAN interfaces can disappear during dial-up. Keep the local
                // controller usable so the hotspot can bind its own IP later.
                if(!test) {
                    try { interfaces=GetLAN(); } catch(NetworkInformationException) {}
                }
                for (int offset = 0; offset < (test || serve ? 1 : 20); ++offset) {
                    Port = start + offset;
                    if (!Listen("127.0.0.1")) continue;
                    foreach (var address in interfaces)
                        if (Listen(address)) Addresses.Add(address);
                    if (interfaces.Count == 0 || Addresses.Count != 0) break;
                    foreach (var socket in listeners) socket.Stop();
                    listeners.Clear();
                }
                if(listeners.Count==0 && !test && !serve) {
                    for(int i=0;i<20;i++) {
                        Port=start+i;
                        if(Listen("127.0.0.1"))break;
                    }
                }
                if (listeners.Count == 0) throw new Exception("端口无法打开，请退出其他投屏程序后重试。");
                if (test && args[0]=="--test-tls") {
                    if(!Listen("127.0.0.2"))return 2;
                    Addresses.Add("127.0.0.2");
                } else if(test) Addresses.Add("127.0.0.1");
                ThreadPool.SetMinThreads(12, 8);
                foreach (var listener in listeners) {
                    var t = new Thread(Accept) { IsBackground = true };
                    t.Start(listener);
                }
                if (test || serve) Stopped.WaitOne();
                else RunTray();
                return 0;
            } catch (Exception ex) {
                if (!test && !serve) MessageBox.Show(ex.Message, "映窗", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            } finally {
                Room.Shutdown();
                if (tray != null) { tray.Visible = false; tray.Dispose(); }
                foreach (var socket in listeners) socket.Stop();
                Transport.Shutdown();
                if (runningVersion != null) runningVersion.Dispose();
                if (reopen != null) reopen.Dispose();
            }
        }

        static void RunTray() {
            Application.EnableVisualStyles();
            var menu = new ContextMenuStrip();
            menu.Items.Add("打开映窗", null, (s, e) => Open(null));
            menu.Items.Add("在 Chrome 中打开", null, (s, e) => Open("chrome"));
            menu.Items.Add("在 Edge 中打开", null, (s, e) => Open("msedge"));
            menu.Items.Add(new ToolStripSeparator());
            var endAP=menu.Items.Add("关闭电脑热点", null, (s, e) => Room.StopHotspot());
            menu.Opening+=(s,e)=>{endAP.Enabled=Room.HasHotspot;};
            menu.Items.Add("退出映窗", null, (s, e) => Application.ExitThread());
            tray = new NotifyIcon {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                Text = "映窗 "+Version+" · 双击打开投屏控制台", ContextMenuStrip = menu, Visible = true
            };
            tray.DoubleClick += (s, e) => Open(null);
            var timer = new System.Windows.Forms.Timer { Interval = 350 };
            timer.Tick += (s, e) => {
                if (Stopped.WaitOne(0)) Application.ExitThread();
                else if (reopen.WaitOne(0)) Open(null);
            };
            timer.Start();
            Open(null);
            Application.Run();
            timer.Dispose();
        }

        static void Open(string preferred) {
            string url = "http://127.0.0.1:" + Port + "/";
            try {
                if (preferred == null) {
                    var app = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice", "ProgId", "") as string;
                    preferred = (app ?? "").StartsWith("MSEdge", StringComparison.OrdinalIgnoreCase) ? "msedge" : "chrome";
                }
                string[] browsers = {preferred, preferred == "chrome" ? "msedge" : "chrome"};
                foreach (string browser in browsers) {
                    var key = @"\Software\Microsoft\Windows\CurrentVersion\App Paths\" + browser + ".exe";
                    var path = (Registry.GetValue("HKEY_CURRENT_USER" + key, "", null) ??
                                Registry.GetValue("HKEY_LOCAL_MACHINE" + key, "", null)) as string;
                    if (!string.IsNullOrEmpty(path) && System.IO.File.Exists(path.Trim('"'))) {
                        Process.Start(new ProcessStartInfo(path.Trim('"'), "--app=" + url + " --window-size=1250,865") { UseShellExecute = false });
                        return;
                    }
                }
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            } catch {
                MessageBox.Show("请在 Chrome 或 Edge 中打开 " + url, "映窗");
            }
        }

        static List<string> GetLAN() {
            var primary = new List<string>();
            var secondary = new List<string>();
            foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces()) {
                var type = adapter.NetworkInterfaceType;
                if (adapter.OperationalStatus != OperationalStatus.Up ||
                    (type != NetworkInterfaceType.Ethernet && type != NetworkInterfaceType.Wireless80211 &&
                     type != NetworkInterfaceType.GigabitEthernet && type != NetworkInterfaceType.FastEthernetT)) continue;
                string name = (adapter.Description + " " + adapter.Name).ToLowerInvariant();
                if (name.Contains("vmware") || name.Contains("virtualbox") || name.Contains("vpn") ||
                    name.Contains("loopback") || name.Contains("wintun") || name.Contains("tap-windows")) continue;
                var props = adapter.GetIPProperties();
                bool gw = false;
                foreach (var gateway in props.GatewayAddresses)
                    if (gateway.Address.AddressFamily == AddressFamily.InterNetwork && !gateway.Address.Equals(IPAddress.Any)) gw = true;
                if (!gw && (name.Contains("hyper-v") || (name.Contains("virtual") && !name.Contains("wi-fi direct")))) continue;
                foreach (var ip in props.UnicastAddresses) {
                    if (!Private(ip.Address)) continue;
                    var s = ip.Address.ToString();
                    if (!primary.Contains(s) && !secondary.Contains(s)) (gw ? primary : secondary).Add(s);
                }
            }
            primary.AddRange(secondary);
            var ap=Hotspot.Adapter();
            if(ap!=null && primary.Remove(ap)) primary.Insert(0,ap);
            return primary;
        }

        static bool Private(IPAddress address) {
            if (address.AddressFamily != AddressFamily.InterNetwork) return false;
            var b = address.GetAddressBytes();
            return b[0] == 10 || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && (b[1] & 240) == 16);
        }

        static bool Listen(string ip) {
            var listener = new TcpListener(IPAddress.Parse(ip), Port);
            try {
                listener.ExclusiveAddressUse = true;
                listener.Start(32);
                listeners.Add(listener);
                return true;
            } catch (SocketException) { listener.Stop(); return false; }
        }

        internal static void StopExtra() {
            if(extra!=null) {
                Addresses.Remove(((IPEndPoint)extra.LocalEndpoint).Address.ToString());
                extra.Stop();extra=null;
            }
        }
        internal static string Endpoint(string address) {
            var endpoint=extra==null?null:(IPEndPoint)extra.LocalEndpoint;
            return endpoint!=null && endpoint.Address.ToString()==address ? endpoint.ToString() : address+":"+Port;
        }
        // A recently closed peer may still own the last endpoint in TIME_WAIT.
        // Keep exclusive binds and use another port instead of reusing that socket.
        internal static int BindExtra(string address) {
            if(Test) return (int)SocketError.AccessDenied;
            if(extra!=null && ((IPEndPoint)extra.LocalEndpoint).Address.ToString()==address) return 0;
            StopExtra();
            if(Addresses.Contains(address)) return 0;
            int last=0;
            for(int n=0;n<20;n++) {
                int port=5788+(Port-5788+n)%20;
                var listener=new TcpListener(IPAddress.Parse(address),port);
                try {
                    listener.ExclusiveAddressUse=true;
                    listener.Start(24);
                    extra=listener;
                    var thread=new Thread(Accept) {IsBackground=true};
                    thread.Start(listener);
                    return 0;
                } catch(SocketException ex) {
                    listener.Stop();
                    last=ex.ErrorCode;
                    if(ex.SocketErrorCode!=SocketError.AddressAlreadyInUse &&
                       ex.SocketErrorCode!=SocketError.AccessDenied) break;
                }
            }
            return last;
        }
        static readonly Semaphore slots = new Semaphore(32, 32);
        static void Accept(object state) {
            var listener = (TcpListener)state;
            while (!Stopped.WaitOne(0)) {
                try {
                    var client = listener.AcceptTcpClient();
                    var ip = ((IPEndPoint)client.Client.RemoteEndPoint).Address;
                    if ((!Private(ip) && !IPAddress.IsLoopback(ip)) || !slots.WaitOne(0)) {
                        client.Close(); continue;
                    }
                    ThreadPool.QueueUserWorkItem(delegate {
                        try { using (client) new Connection(client).Run(); }
                        catch (Exception ex) { Debug.WriteLine(ex.Message); }
                        finally { slots.Release(); }
                    });
                } catch (SocketException) { break; }
                  catch (ObjectDisposedException) { break; }
            }
        }
    }
}
