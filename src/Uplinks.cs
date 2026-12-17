using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.NetworkInformation;
using Windows.Networking.Connectivity;
using Windows.Networking.NetworkOperators;

namespace YingChuang {
    // Internet access is optional. Never gate a local Wi-Fi Direct AP on a
    // successful dial-up connection or on NCSI recognizing one default route.
    sealed class Uplink {
        internal readonly Guid Adapter;
        internal readonly string Name;
        internal readonly bool Preferred,Verified,Enabled,Dial;
        internal readonly ConnectionProfile Profile;
        internal Uplink(Guid adapter,string name,bool dial,bool preferred,bool verified,bool enabled,ConnectionProfile profile) {
            Adapter=adapter;
            Name=name;
            Dial=dial;
            Preferred=preferred;
            Verified=verified;
            Enabled=enabled;
            Profile=profile;
        }
        static bool OnlinePpp(Guid id) {
            foreach(var a in NetworkInterface.GetAllNetworkInterfaces()) {
                Guid current;
                if(a.NetworkInterfaceType==NetworkInterfaceType.Ppp && a.OperationalStatus==OperationalStatus.Up &&
                    Guid.TryParse(a.Id,out current) && id==current)return true;
            }
            return false;
        }
        static void Add(List<Uplink> list,ConnectionProfile profile,bool preferred) {
            if(profile==null)return;
            try {
                var adapter=profile.NetworkAdapter;
                if(adapter==null)return;
                uint kind=adapter.IanaInterfaceType;
                if(kind!=6 && kind!=23)return;
                var id=adapter.NetworkAdapterId;
                bool internet=profile.GetNetworkConnectivityLevel()==NetworkConnectivityLevel.InternetAccess;
                // NCSI may not have verified a second, simultaneously connected PPP interface.
                if(!internet && (kind!=23 || !OnlinePpp(id)))return;
                bool enabled=NetworkOperatorTetheringManager.GetTetheringCapabilityFromConnectionProfile(profile)==TetheringCapability.Enabled;
                list.Add(new Uplink(id,profile.ProfileName,kind==23,preferred,internet,enabled,profile));
            } catch(Exception) { /* A profile can disappear while enumerating. */ }
        }
        internal static List<Uplink> List() {
            var list=new List<Uplink>();
            try { Add(list,NetworkInformation.GetInternetConnectionProfile(),true); } catch {}
            try {
                foreach(var p in NetworkInformation.GetConnectionProfiles()) Add(list,p,false);
            } catch { /* Some Windows policies restrict full enumeration. */ }
            return list;
        }
        internal static Uplink Start(bool share,Func<List<Uplink>> lookup,Func<Uplink,bool> tryInternet,
                                    Action local,Func<bool> stopped) {
            if(stopped())return null;
            if(share) {
                List<Uplink> list;
                try {list=lookup();} catch {list=new List<Uplink>();}
                var seen=new HashSet<Guid>();
                foreach(var line in list.Where(p=>p.Enabled).OrderByDescending(p=>p.Preferred).ThenByDescending(p=>p.Verified)) {
                    if(stopped())return null;
                    if(!seen.Add(line.Adapter))continue;
                    if(tryInternet(line))return line;
                }
            }
            if(!stopped())local();
            return null;
        }
    }
}
