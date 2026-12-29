using System;
using System.Net;
using System.Net.Sockets;
using System.Collections.Generic;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using Windows.Devices.WiFiDirect;
using Windows.Networking.NetworkOperators;
using Windows.Security.Credentials;

namespace YingChuang {
    // A transient Wi-Fi Direct group doesn't turn on Internet Connection Sharing.
    // Windows Mobile Hotspot is a separate, explicitly selected per-session mode.
    sealed class Hotspot {
        internal static bool CanStart { get { return !Program.Test; } }
        const uint Continuous=0x80000000, SystemRequired=1;
        [DllImport("kernel32.dll")]
        static extern uint SetThreadExecutionState(uint flags);
        readonly List<WiFiDirectDevice> devices = new List<WiFiDirectDevice>();
        readonly ManualResetEvent cancel = new ManualResetEvent(false);
        readonly ManualResetEvent ended = new ManualResetEvent(false);
        readonly Action<string> emit;
        readonly Func<string,int> bind;
        readonly bool share;
        WiFiDirectAdvertisementPublisher ap;
        WiFiDirectConnectionListener listener;
        NetworkOperatorTetheringManager tether;
        volatile bool owned;
        volatile string reason;
        readonly string ssid, password;
        internal Hotspot(bool shareInternet, Action<string> callback, Func<string,int> bindAddress=null, HotspotPreferences preferences=null) {
            share = shareInternet;
            emit = callback;
            bind = bindAddress;
            var prefs=preferences??new HotspotPreferences();
            ssid = prefs.Name.Length==0 ? "YingChuang-" + Secret(4) : prefs.Name;
            password = prefs.Password.Length==0 ? Secret(16) : prefs.Password;
        }
        static string Secret(int length) {
            const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            var bytes = new byte[length];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            var text = new char[length];
            for (int i=0;i<length;i++) text[i]=alphabet[bytes[i]&31];
            return new string(text);
        }
        internal static string Adapter() {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()) {
                if (nic.OperationalStatus != OperationalStatus.Up ||
                    nic.Description.IndexOf("Wi-Fi Direct",StringComparison.OrdinalIgnoreCase)<0) continue;
                foreach (var addr in nic.GetIPProperties().UnicastAddresses) {
                    if(addr.Address.AddressFamily!=AddressFamily.InterNetwork) continue;
                    if(addr.DuplicateAddressDetectionState!=DuplicateAddressDetectionState.Preferred) continue;
                    var b=addr.Address.GetAddressBytes();
                    if (b[0]==10 || (b[0]==192 && b[1]==168) || (b[0]==172 && b[1]>=16 && b[1]<=31))
                        return addr.Address.ToString();
                }
            }
            return null;
        }
        internal void Start() {
            var thread=new Thread(Run) { IsBackground=true };
            thread.SetApartmentState(ApartmentState.MTA);
            thread.Start();
        }
        internal void Stop() { cancel.Set(); }
        internal bool Wait(int milliseconds) { return ended.WaitOne(milliseconds); }
        // The inbox Framework compiler can't project generic WinRT awaiters.
        // These operations run on background MTA threads, never on the UI thread.
        static T Finish<T>(Windows.Foundation.IAsyncOperation<T> op) {
            try {
                for(int i=0;(int)op.Status==0;i++) {
                    if(i>=750) {op.Cancel();throw new TimeoutException();}
                    Thread.Sleep(40);
                }
                return op.GetResults();
            } finally {op.Close();}
        }
        void Requested(WiFiDirectConnectionListener sender, WiFiDirectConnectionRequestedEventArgs args) {
            try {
                using(var request=args.GetConnectionRequest()) {
                    var device = Finish(WiFiDirectDevice.FromIdAsync(request.DeviceInformation.Id));
                    if(device==null) return;
                    lock(devices) {
                        if (cancel.WaitOne(0)) device.Dispose();
                        else {
                            devices.Add(device);
                            device.ConnectionStatusChanged+=(d,unused)=>{
                                if (d.ConnectionStatus==WiFiDirectConnectionStatus.Disconnected) {
                                    lock(devices) if(devices.Remove(d)) d.Dispose();
                                }
                            };
                        }
                    }
                }
            } catch { /* A requester may disappear during association. */ }
        }
        void LocalOnly() {
            ap=new WiFiDirectAdvertisementPublisher();
            ap.Advertisement.IsAutonomousGroupOwnerEnabled=true;
            ap.Advertisement.ListenStateDiscoverability=WiFiDirectAdvertisementListenStateDiscoverability.Normal;
            var settings=ap.Advertisement.LegacySettings;
            settings.IsEnabled=true;
            settings.Ssid=ssid;
            settings.Passphrase=new PasswordCredential { Password=password };
            ap.StatusChanged+=(sender,evt)=>{
                if(evt.Status==WiFiDirectAdvertisementPublisherStatus.Aborted) {
                    reason=evt.Error==WiFiDirectError.RadioNotAvailable ? "请先开启电脑 Wi-Fi，再点开启热点" :
                       "无线网卡忙，请关闭系统移动热点或无线显示后重试（"+evt.Error+"）";
                    cancel.Set();
                }
            };
            ap.Start();
            for(int i=0;i<60 && ap.Status==WiFiDirectAdvertisementPublisherStatus.Created && !cancel.WaitOne(150);i++) {}
            if(cancel.WaitOne(0)) return;
            if(ap.Status!=WiFiDirectAdvertisementPublisherStatus.Started)
                throw new InvalidOperationException("热点未启动，请打开电脑 Wi-Fi 并关闭系统移动热点后重试");
            listener=new WiFiDirectConnectionListener();
            listener.ConnectionRequested+=Requested;
        }
        // One failed PPP profile must not prevent trying other active wired
        // profiles, or starting a local AP when Windows cannot share any.
        bool TryInternet(Uplink line) {
            NetworkOperatorTetheringManager manager;
            TetheringOperationalState state;
            try {
                manager=NetworkOperatorTetheringManager.CreateFromConnectionProfile(line.Profile);
                state=manager.TetheringOperationalState;
            } catch { return false; }
            const string busy="系统热点已开启或正在切换，请稍后点「检测已有热点」";
            if(state==TetheringOperationalState.On || state==TetheringOperationalState.InTransition)
                throw new InvalidOperationException(busy);
            if(state!=TetheringOperationalState.Off)return false;
            bool requested=false;
            TetheringOperationStatus result;
            try {
                var settings=new NetworkOperatorTetheringSessionAccessPointConfiguration {
                    Ssid=ssid,Passphrase=password,AuthenticationKind=TetheringWiFiAuthenticationKind.Wpa2,
                    Band=TetheringWiFiBand.Auto
                };
                if(cancel.WaitOne(0))return false;
                var op=manager.StartTetheringAsync(settings);
                requested=true;
                result=Finish(op).Status;
            } catch {
                if(requested && manager.TetheringOperationalState!=TetheringOperationalState.Off)
                    throw new InvalidOperationException(busy);
                return false;
            }
            if(result==TetheringOperationStatus.Success) {
                tether=manager;
                owned=true;
                return true;
            }
            if(result==TetheringOperationStatus.AlreadyOn || result==TetheringOperationStatus.OperationInProgress ||
                manager.TetheringOperationalState!=TetheringOperationalState.Off)
                throw new InvalidOperationException(busy);
            return false;
        }
        void StartLocal() {
            if(share) {
                emit("localFallback");
                // Never displace a system hotspot started concurrently.
                if(Adapter()!=null)throw new InvalidOperationException("检测到已有热点，请点「检测已有热点」");
            }
            LocalOnly();
        }
        void Announce(Uplink upstream) {
            string name=owned?ssid:ap.Advertisement.LegacySettings.Ssid;
            string mode=owned?"shared "+Uri.EscapeDataString(upstream.Name):(share?"fallback":"local");
            emit("wifi " + Uri.EscapeDataString(name) + " " + Uri.EscapeDataString(password)+" "+mode);
        }
        bool StopShared() {
            if(!owned)return true;
            try {
                if(Finish(tether.StopTetheringAsync()).Status!=TetheringOperationStatus.Success)return false;
                owned=false;
                return true;
            } catch { return false; }
        }
        // Windows can report successful sharing before its private IP is usable.
        // Recover once, only before the first receiver URL and only for our own AP.
        bool RecoverLocal() {
            if(!owned || cancel.WaitOne(0) || tether.TetheringOperationalState!=TetheringOperationalState.On)return false;
            emit("retryLocal");
            if(!StopShared())return false;
            for(int i=0;i<25 && Adapter()!=null;i++)if(cancel.WaitOne(200))return true;
            if(cancel.WaitOne(0))return true;
            StartLocal();
            if(!cancel.WaitOne(0))Announce(null);
            return true;
        }
        void Run() {
            bool awake=false;
            try {
                if (Adapter()!=null)
                    throw new InvalidOperationException("检测到已有热点或无线直连，请直接扫码或先关闭原来的热点");
                var upstream=Uplink.Start(share,Uplink.List,TryInternet,StartLocal,()=>cancel.WaitOne(0),
                    ms=>cancel.WaitOne(ms),seconds=>emit("waitLine "+seconds));
                if(cancel.WaitOne(0)) return;
                // This is scoped to this worker thread. Allow display timeout
                // and explicit sleep, and never change the Windows power plan.
                awake=SetThreadExecutionState(Continuous|SystemRequired)!=0;
                Announce(upstream);
                if(!awake)emit("apPowerWarning");
                string current=null;
                int attempts=0;
                for(int tick=0;!cancel.WaitOne(400);tick++) {
                    if (owned && tether.TetheringOperationalState!=TetheringOperationalState.On) {
                        owned=false;
                        reason="系统已关闭移动热点";
                        break;
                    }
                    if (ap!=null && ap.Status!=WiFiDirectAdvertisementPublisherStatus.Started) {
                        reason="投屏热点已停止"; break;
                    }
                    string addr=Adapter();
                    if(addr!=null && addr!=current) {
                        int error=bind==null ? 0 : bind(addr);
                        if(error!=0) {
                            if(++attempts>=30) {
                                if(current==null && RecoverLocal()) {attempts=0;tick=-1;continue;}
                                reason="热点地址 "+addr+" 尚不可用（"+error+"），请检查网卡地址或改用局域网";
                                break;
                            }
                            if(attempts==3) emit("waiting");
                            continue;
                        }
                        attempts=0;
                        current=addr;
                        emit("access "+addr);
                    }
                    if(addr==null && current==null && tick==15) emit("waiting");
                    if(addr==null && current==null && tick>=(owned?45:75)) {
                        if(RecoverLocal()) {attempts=0;tick=-1;continue;}
                        reason="系统未分配可用的热点地址，请检查 Wi-Fi 是否开启";break;
                    }
                }
            } catch(InvalidOperationException ex) { reason=ex.Message; }
            catch(Exception ex) { reason="请确认电脑已开启 Wi-Fi，或改用系统移动热点（"+ex.HResult.ToString("X")+"）"; }
            finally {
                cancel.Set();
                try {
                    if (listener!=null) listener.ConnectionRequested-=Requested;
                    lock(devices) {
                        var old=devices.ToArray();
                        devices.Clear();
                        foreach(var d in old) d.Dispose();
                    }
                } catch {}
                try { if(ap!=null) ap.Stop(); } catch {}
                if(!StopShared())reason="请在 Windows 设置中检查并关闭移动热点";
                if(awake)SetThreadExecutionState(Continuous);
                emit(reason==null?"off":"apError "+reason);
                ended.Set();
            }
        }
    }
}
