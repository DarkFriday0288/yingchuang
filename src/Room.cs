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
        static Library library;
        static Library.View listing;
        static string token, code;
        static readonly Queue<DateTime> attempts = new Queue<DateTime>();
        static int choice;
        static bool choosing, choosingFolder;
        static Hotspot hotspot;
        static string currentAP;
        // Network ownership belongs to the desktop process. Only the current
        // controller can see the credentials, never a second tab or a receiver.
        static string apOffer,apProgress;
        static bool keepInTray;
        static System.Threading.Timer abandoned;
        internal static bool HasHotspot { get { lock(gate)return hotspot!=null; } }
        internal static void StopHotspot() {
            lock(gate) {
                ClearDeadline();
                if(hotspot!=null)hotspot.Stop();
            }
        }
        static void ClearDeadline() {
            if(abandoned==null)return;
            abandoned.Dispose();
            abandoned=null;
        }
        static void WaitForController() {
            if(hotspot==null || keepInTray || Program.Stopped.WaitOne(0))return;
            ClearDeadline();
            var service=hotspot;
            System.Threading.Timer deadline=null;
            deadline=new System.Threading.Timer(_=>{
                lock(gate) {
                    if(abandoned!=deadline || host!=null || hotspot!=service)return;
                    StopHotspot();
                }
            },null,Program.Test?4500:90000,Timeout.Infinite);
            abandoned=deadline;
        }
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
            Program.Stopped.Set();
            Hotspot old;
            // Revoke access before waiting for Windows to turn off a hotspot.
            lock(gate) {
                ClearDeadline();
                ++choice;
                Unload();
                DropPhone("hostLeft");
                if (host!=null) { host.Send("shutdown"); host.Close(); host=null; }
                old=hotspot;
                if(old!=null)old.Stop();
            }
            if(old!=null) old.Wait(32000);
            Program.StopExtra();
        }
        static void StartAP(Connection owner,bool share) {
            if (hotspot!=null || !Hotspot.CanStart) {owner.Send("apError 热点正在切换，请稍后再试");return;}
            HotspotPreferences prefs;
            try {prefs=HotspotPreferences.Read();}
            catch {owner.Send("apError 无法读取本机热点设置，请先重新保存或恢复随机设置");return;}
            Hotspot service=null;
            service=new Hotspot(share,delegate(string message) {
                lock(gate) {
                    if(service!=hotspot) return;
                    if(message.StartsWith("wifi ")) {
                        apOffer=message;
                        apProgress=null;
                    } else if(message.StartsWith("access ")) {
                        string ip=message.Substring(7);
                        currentAP=ip;
                        apProgress=null;
                        DropPhone("reset");
                        if(host!=null) Rotate();
                    } else if(message=="waiting" || message=="localFallback" || message=="retryLocal" || message.StartsWith("waitLine ")) {
                        apProgress=message;
                    }
                    if(message=="off" || message.StartsWith("apError ")) {
                        ClearDeadline();
                        keepInTray=false;
                        apOffer=apProgress=null;
                        if(currentAP!=null) {
                            Program.StopExtra();
                            currentAP=null;
                            DropPhone("reset");
                            if(host!=null) Rotate();
                        }
                        hotspot=null;
                    }
                    if(host!=null) host.Send(message);
                }
            },delegate(string ip) {
                lock(gate) {
                    if(service!=hotspot || Program.Stopped.WaitOne(0)) return -1;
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
            var endpoints=new List<string>();
            var addresses=currentAP==null?Program.Addresses:new List<string>{currentAP};
            bool failed=false;
            host.Send("certs");
            foreach(var ip in addresses) {
                string endpoint=Program.Endpoint(ip);
                if(Program.PlainLoopbackFixture && ip=="127.0.0.1") { endpoints.Add(endpoint);continue; }
                try {
                    var tls=Transport.For(ip);
                    host.Send("cert "+endpoint+" "+tls.RootHash+" "+tls.LeafHash+" "+tls.Expiry);
                    endpoints.Add(endpoint);
                } catch (Exception ex) {
                    failed=true;
                    System.Diagnostics.Debug.WriteLine(ex.Message);
                }
            }
            host.Send("ready " + token + " " + code + " " + string.Join(",",endpoints));
            if(failed)host.Send("certError");
        }
        static bool EndFolder() {
            if (choosingFolder) ++choice;
            if (library==null) return false;
            string id=library.Id;
            Unload();
            if (host!=null) host.Send("folderClosed "+id);
            return true;
        }
        static void DropPhone(string reason) {
            EndFolder();
            if (phone == null) return;
            phone.Send(reason);
            phone.Close();
            phone = null;
            if (host != null) host.Send("offline");
        }
        internal static void Open(Connection client) {
            lock (gate) {
                if (Program.Stopped.WaitOne(0)) { client.Close(); return; }
                if (host != null) { client.Send("duplicate"); return; }
                ClearDeadline();
                host = client;
                client.Send("version "+Program.Version);
                Rotate();
                if(hotspot!=null) {
                    client.Send("apResume");
                    if(apOffer!=null)client.Send(apOffer);
                    if(keepInTray)client.Send("tray 1");
                    if(currentAP!=null)client.Send("access "+currentAP);
                    if(apProgress!=null)client.Send(apProgress);
                }
            }
        }
        internal static bool Allows(Connection client) {
            lock (gate) return client.Local || MatchesPhone(client);
        }
        static bool MatchesPhone(Connection client) {
            return phone!=null && phone.IP==client.IP && phone.Address==client.Address &&
                (client.Local && Program.PlainLoopbackFixture || client.Session!=null && client.Session==phone.Session);
        }
        internal static Media FolderFile(Connection client,string url) {
            lock (gate) {
                if (listing==null || !MatchesPhone(client)) return null;
                return listing.Find(url);
            }
        }
        static void Unload() {
            library=null; listing=null; Media.Clear();
        }
        static void Browse(Connection client,string message) {
            if (message.Length>72) return;
            string[] parts=message.Split(' ');
            int request;
            if (parts.Length!=4 || !int.TryParse(parts[2],out request)) return;
            Library share;
            string path;
            lock (gate) {
                if (client!=phone || library==null || parts[1]!=library.Id) return;
                share=library;
                path=parts[3]=="root" ? share.Root : listing==null ? null : listing.Target(share,parts[3]);
            }
            try {
                if (path==null) throw new InvalidDataException();
                // Enumeration must not block stopping the share or the other control channel.
                var next=new Library.View(share,path);
                foreach (string batch in next.Messages(share,parts[2])) {
                    lock (gate) {
                        if (client!=phone || share!=library) return;
                        listing=next;
                        client.Send(batch);
                    }
                }
            } catch {
                lock (gate) {
                    if (client==phone && share==library) client.Send("libraryError "+share.Id+" "+parts[2]);
                }
            }
        }
        internal static void Leave(Connection client) {
            lock (gate) {
                if (client == host) {
                    host = null;
                    ++choice;
                    Unload();
                    DropPhone("hostLeft");
                    // No grace period for files or pairing. Only the access
                    // point can survive a broken socket or controller takeover.
                    WaitForController();
                } else if (client == phone) {
                    phone = null;
                    bool closed=EndFolder();
                    if (host != null) host.Send("offline");
                    if (closed && host!=null) Rotate();
                }
            }
        }
        static void Join(Connection client, string key) {
            if (host == null) { client.Send("nohost"); return; }
            if (currentAP!=null && client.Address!=currentAP) {client.Send("network");return;}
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
            if (Program.Stopped.WaitOne(0)) return;
            if (client.Paired && value == "ping") { client.Send("pong"); return; }
            if (client.Paired && value.StartsWith("browse ",StringComparison.Ordinal)) { Browse(client,value); return; }
            lock (gate) {
                if (client.Admin && value == "take" && host != client) {
                    if (host != null) { host.Send("replaced"); Leave(host); }
                    Open(client); return;
                }
                if (!client.Admin && !client.Paired && value.StartsWith("pair ", StringComparison.Ordinal)) {
                    Join(client, value.Substring(5)); return;
                }
                if (client==phone && library!=null && value=="endFolder "+library.Id) {
                    EndFolder(); return;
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
                    case "tray 0": case "tray 1":
                        if(hotspot!=null && apOffer!=null) {
                            keepInTray=value=="tray 1";
                            client.Send(value);
                        }
                        break;
                    case "panelClosed":
                        if(!keepInTray)StopHotspot();
                        Leave(client);
                        client.Close();
                        break;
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
                    case "quit": Program.Stopped.Set(); break;
                    case "unload": ++choice; Unload(); break;
                    case "pick": Pick(client,false); break;
                    case "pickFolder": Pick(client,true); break;
                    default:
                        if(value.StartsWith("savePrefs ",StringComparison.Ordinal))Preferences(client,value.Substring(10));
                        else if(value.StartsWith("exportCert ",StringComparison.Ordinal)) {
                            try {
                                string path=Transport.Export(value.Substring(11));
                                if(!Program.Test) System.Diagnostics.Process.Start("explorer.exe","/select,\""+path+"\"");
                                client.Send("exported "+Path.GetFileName(path));
                            } catch { client.Send("exportError"); }
                        }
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
        static void Pick(Connection client,bool folder) {
            if (choosing) { client.Send("pickerBusy"); return; }
            choosing = true;
            choosingFolder = folder;
            int id = ++choice;
            var thread = new Thread(delegate() {
                string path = folder ? Library.Fixture : Media.Fixture;
                try {
                    if (folder && !Program.Test) {
                        using (var owner = new Form {
                            Text="映窗 · 选择共享文件夹", ShowInTaskbar=true, TopMost=true, Opacity=0.01,
                            StartPosition=FormStartPosition.CenterScreen, Width=1, Height=1
                        })
                        using (var picker = new FolderBrowserDialog {
                            Description="选择要共享的文件夹。配对的手机可以浏览子文件夹、读取和播放其中的视频。", ShowNewFolderButton=false
                        }) {
                            owner.Show();
                            owner.Activate();
                            if (picker.ShowDialog(owner) == DialogResult.OK) path = picker.SelectedPath;
                        }
                    } else if (!folder && path == null && !Program.Test) {
                        using (var owner = new Form { ShowInTaskbar=false, TopMost=true, Opacity=0 })
                        using (var picker = new OpenFileDialog {
                            Title="选择原视频", Multiselect=false, CheckFileExists=true, RestoreDirectory=true,
                            Filter="视频文件|*.mp4;*.m4v;*.mov;*.webm;*.mkv;*.ogv"
                        }) {
                            owner.Show();
                            if (picker.ShowDialog(owner) == DialogResult.OK) path = picker.FileName;
                        }
                    }
                    var share=folder && path!=null ? new Library(path) : null;
                    lock (gate) {
                        if (id != choice || client != host) return;
                        if (path == null) { client.Send(folder ? "folderCanceled" : "canceled"); return; }
                        if (share!=null) {
                            Unload();
                            library=share;
                            client.Send("folder " + share.Id + " " + share.Name);
                            return;
                        }
                        string url = Media.Select(path);
                        listing=null;library=null;
                        client.Send("file " + url + " " + Path.GetFileName(path));
                    }
                } catch { client.Send(folder ? "folderError" : "fileError"); }
                finally { lock (gate) { choosing = false; choosingFolder = false; } }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
        }
    }
}
