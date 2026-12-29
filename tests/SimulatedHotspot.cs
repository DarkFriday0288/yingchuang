// Compiled INSTEAD of src/Hotspot.cs only by tests/background.ps1.
// No Wi-Fi, WinRT network management, power, or device access.
using System;
using System.IO;
using System.Threading;
namespace YingChuang {
    sealed class Hotspot {
        internal static bool CanStart { get { return Program.Test && Program.PlainLoopbackFixture; } }
        internal static string Adapter() { return null; }
        readonly ManualResetEvent stop=new ManualResetEvent(false);
        readonly ManualResetEvent done=new ManualResetEvent(false);
        readonly Action<string> notify;
        readonly bool share;
        readonly string log=Path.Combine(Path.GetTempPath(),"test-ap-"+Program.Port+".log");
        internal Hotspot(bool internet, Action<string> callback, Func<string,int> bind, HotspotPreferences prefs) {
            if(!CanStart)throw new InvalidOperationException();
            share=internet;
            notify=callback;
        }
        internal void Start() {
            var worker=new Thread(delegate() {
                File.AppendAllText(log,"start\n");
                notify("waitLine 15");
                if(!stop.WaitOne(450)) {
                    notify("wifi Test-AP TestPass1234 "+(share?"shared TestLine":"local"));
                    notify("access 127.0.0.1");
                    stop.WaitOne();
                }
                notify("off");
                File.AppendAllText(log,"off\n");
                done.Set();
            });
            worker.IsBackground=true;
            worker.Start();
        }
        internal void Stop() { stop.Set(); }
        internal bool Wait(int ms) { return done.WaitOne(ms); }
    }
}
