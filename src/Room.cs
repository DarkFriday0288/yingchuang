using System;
using System.IO;
using System.Threading;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Windows.Forms;

namespace YingChuang {
    static class Room {
        static readonly object gate = new object();
        static Connection host, phone;
        static string token, code;
        static readonly Queue<DateTime> attempts = new Queue<DateTime>();
        static int choice;
        static bool choosing;
        static Hotspot hotspot;
        static string currentAP;
        static void Preferences(Connection owner,string change) {
            if(change!=null && hotspot!=null) {owner.Send("prefsError 请先关闭热点再修改");return;}
            try {
                var prefs=change==null?HotspotPreferences.Read():HotspotPreferences.Update(change);
                owner.Send((change==null?"prefs ":"saved ")+prefs.Summary());
            } catch(ArgumentException ex) {
                owner.Send("prefsError "+ex.Message);
            } catch {
                owner.Send(change==null?"prefsError 本机设置无法读取，请重新保存或恢复随机设置":
                    "prefsError 无法保存设置，请检查当前 Windows 账户和文件夹的写入权限");
            }
        }
        internal static void Shutdown() {
            Hotspot old;
            lock(gate) { old=hotspot; if(old!=null)old.Stop(); }
            if(old!=null) old.Wait(32000);
            Program.StopExtra();
        }
        static void StartAP(Connection owner,bool share) {
            if (hotspot!=null || Program.Test) {owner.Send("apError 热点正在切换，请稍后再试");return;}
            HotspotPreferences prefs;
            try {prefs=HotspotPreferences.Read();}
            catch {owner.Send("apError 无法读取本机热点设置，请先重新保存或恢复随机设置");return;}
            Hotspot service=null;
            service=new Hotspot(share,delegate(string message) {
                lock(gate) {
                    if(service!=hotspot) return;
                    if(message.StartsWith("access ")) {
                        string ip=message.Substring(7);
                        currentAP=ip;
                        DropPhone("reset");
                        if(owner==host) Rotate();
                    }
                    if(message=="off" || message.StartsWith("apError ")) {
                        if(currentAP!=null) {
                            Program.StopExtra();
                            currentAP=null;
                            DropPhone("reset");
                            if(host!=null) Rotate();
                        }
                        hotspot=null;
                    }
                    if(owner==host) owner.Send(message);
                }
            },delegate(string ip) {
                lock(gate) {
                    if(service!=hotspot || owner!=host) return -1;
                    return Program.BindExtra(ip);
                }
            },prefs);
            hotspot=service;
            service.Start();
        }

        internal static string RandomKey() {
            byte[] bytes = new byte[16];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            return Convert.ToBase64String(bytes).Substring(0,22).Replace('/', '_').Replace('+','-');
        }
        static void Rotate() {
            token = RandomKey();
            var bytes = new byte[4];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            code = (BitConverter.ToUInt32(bytes,0) % 1000000).ToString("D6");
            attempts.Clear();
            host.Send("ready " + token + " " + code + " " +
                (currentAP==null?string.Join(",",Program.Addresses.ConvertAll(Program.Endpoint)):Program.Endpoint(currentAP)));
        }
        static void DropPhone(string reason) {
            if (phone == null) return;
            phone.Send(reason);
            phone.Close();
            phone = null;
            if (host != null) host.Send("offline");
        }
        internal static void Open(Connection client) {
            lock (gate) {
                if (host != null) { client.Send("duplicate"); return; }
                host = client;
                Rotate();
            }
        }
        internal static bool Allows(Connection client) {
            lock (gate) return client.Local || (phone != null && phone.IP == client.IP);
        }
        internal static void Leave(Connection client) {
            lock (gate) {
                if (client == host) {
                    host = null;
                    if(hotspot!=null)hotspot.Stop();
                    ++choice;
                    Media.Clear();
                    DropPhone("hostLeft");
                } else if (client == phone) {
                    phone = null;
                    if (host != null) host.Send("offline");
                }
            }
        }
        static void Join(Connection client, string key) {
            if (host == null) { client.Send("nohost"); return; }
            if (currentAP!=null && client.Address!=currentAP) {client.Send("wrong");return;}
            var now = DateTime.UtcNow;
            while (attempts.Count > 0 && (now - attempts.Peek()).TotalSeconds >= 60) attempts.Dequeue();
            if (key != token) {
                if (attempts.Count >= 8) { client.Send("limit"); return; }
                if (key != code) { attempts.Enqueue(now); client.Send("wrong"); return; }
            }
            if (phone != null && phone != client) {
                if (phone.IP != client.IP || key != token) { client.Send("busy"); return; }
                DropPhone("replaced");
            }
            phone = client;
            client.Paired = true;
            client.Send("paired " + token);
            host.Send("online " + client.IP);
        }
        // Only the active loopback controller can send fallback video and audio.
        // Don't hold the pairing lock while waiting for a slow receiver.
        internal static void Relay(Connection client, byte[] frame) {
            Connection target;
            lock(gate) {
                if(host!=client || phone==null || frame.Length<=12 || (frame[0]!=1 && frame[0]!=2)) return;
                target=phone;
            }
            target.MediaPacket(frame);
        }
        internal static void Process(Connection client, string value) {
            lock (gate) {
                if (client.Admin && value == "take" && host != client) {
                    if (host != null) { host.Send("replaced"); Leave(host); }
                    Open(client); return;
                }
                if (!client.Admin && !client.Paired && value.StartsWith("pair ", StringComparison.Ordinal)) {
                    Join(client, value.Substring(5)); return;
                }
                if (value.StartsWith("s{", StringComparison.Ordinal)) {
                    if (client == host && phone != null) phone.Send(value);
                    else if (client == phone && host != null) host.Send(value);
                    return;
                }
                if (client != host) return;
                switch (value) {
                    case "prefs": Preferences(client,null);break;
                    case "ap": StartAP(client,false);break;
                    case "share": StartAP(client,true);break;
                    case "apOff": if(hotspot!=null)hotspot.Stop();else client.Send("off");break;
                    case "windows":
                        if(!Program.Test)
                            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ms-settings:network-mobilehotspot"){UseShellExecute=true});
                        break;
                    case "scan":
                        if (hotspot==null && !Program.Test) {
                            var addr=Hotspot.Adapter();
                            if(addr!=null && Program.BindExtra(addr)==0) {
                                if(!Program.Addresses.Contains(addr)) Program.Addresses.Insert(0,addr);
                                currentAP=null;
                                DropPhone("reset");Rotate();client.Send("attached");
                            } else client.Send("apError 请先打开系统移动热点，稍等几秒后再检测");
                        } break;
                    case "reset": DropPhone("reset"); Rotate(); break;
                    case "quit": DropPhone("hostLeft"); Program.Stopped.Set(); break;
                    case "unload": ++choice; Media.Clear(); break;
                    case "pick": Pick(client); break;
                    default:
                        if(value.StartsWith("savePrefs ",StringComparison.Ordinal))Preferences(client,value.Substring(10));
                        break;
                    case "extension":
                        var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "网页原片扩展");
                        if (Directory.Exists(dir))
                            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(dir) { UseShellExecute = true });
                        else client.Send("missing");
                        break;
                }
            }
        }
        static void Pick(Connection client) {
            if (choosing) return;
            choosing = true;
            int id = ++choice;
            var thread = new Thread(delegate() {
                string path = Media.Fixture;
                try {
                    if (path == null) {
                        using (var owner = new Form { ShowInTaskbar=false, TopMost=true, Opacity=0 })
                        using (var picker = new OpenFileDialog {
                            Title="选择原视频", Multiselect=false, CheckFileExists=true, RestoreDirectory=true,
                            Filter="视频文件|*.mp4;*.m4v;*.mov;*.webm;*.mkv;*.ogv"
                        }) {
                            owner.Show();
                            if (picker.ShowDialog(owner) == DialogResult.OK) path = picker.FileName;
                        }
                    }
                    lock (gate) {
                        if (id != choice || client != host) return;
                        if (path == null) { client.Send("canceled"); return; }
                        string url = Media.Select(path);
                        client.Send("file " + url + " " + Path.GetFileName(path));
                    }
                } catch { client.Send("fileError"); }
                finally { lock (gate) choosing = false; }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
        }
    }
}
