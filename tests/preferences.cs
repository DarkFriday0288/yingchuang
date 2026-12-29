using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Net;
using Windows.Networking.NetworkOperators;

namespace YingChuang {
    static class PreferencesCheck {
        static void Check(bool valid,string detail) {
            if(!valid) throw new Exception("Failed: "+detail);
        }
        static void Invalid(string name,string pass) {
            try {new HotspotPreferences(name,pass);}
            catch(ArgumentException) {return;}
            throw new Exception("Bad input accepted");
        }
        static void Main(string[] args) {
            try {Run(args);}
            catch(Exception e){Console.Error.WriteLine(e.GetType()+" "+e.Message);Environment.ExitCode=1;}
        }
        static void CheckStartup(Uplink ready,Uplink secondary,Uplink disabled) {
            int seconds=0,queries=0,attempts=0,offline=0;
            var pending=new Uplink(ready.Adapter,ready.Name,true,true,false,true,null);
            var countdown=new List<int>();
            Func<bool> running=()=>false;
            Func<int,bool> wait=ms=>{
                Check(ms>0 && ms<=1000,"bounded poll interval");
                seconds++;
                return false;
            };
            Action local=()=>offline++;
            Func<Uplink,bool> accept=p=>{attempts++;return true;};
            Func<List<Uplink>> connected=()=>new List<Uplink>{ready,ready};
            Check(Uplink.Start(true,connected,accept,local,running,wait,countdown.Add)==ready &&
                  attempts==1 && seconds==0 && offline==0 && countdown.Count==0,"no delay when connected");
            attempts=0;
            var late=Uplink.Start(true,()=>{
                queries++;
                if(seconds==0)throw new Exception("profile not yet present");
                if(seconds==1)return new List<Uplink>{disabled};
                if(seconds==2)return new List<Uplink>{pending};
                return connected();
            },accept,local,running,wait,countdown.Add);
            Check(late==ready && attempts==1 && queries==4 && seconds==3 && offline==0,"PPP arrives three seconds late");
            Check(countdown.Count==3 && countdown[0]==15 && countdown[2]==13,"waiting feedback");
            seconds=attempts=0;
            Check(Uplink.Start(true,connected,p=>++attempts==2,local,running,wait)==ready &&
                  seconds==3 && attempts==2 && offline==0,"one delayed retry after refusal");
            seconds=attempts=0;
            var other=Uplink.Start(true,()=>new List<Uplink>{ready,ready,secondary},p=>{
                attempts++;return p==secondary;
            },local,running,wait);
            Check(other==secondary && attempts==3 && seconds==4 && offline==0,"secondary PPP without NCSI");
            seconds=attempts=0;
            Check(Uplink.Start(true,()=>new List<Uplink>{seconds<5?pending:ready},p=>{
                attempts++;return p.Verified;
            },local,running,wait)==ready && seconds==5 && attempts==2,"same adapter becomes routable");
            seconds=attempts=0;
            Check(Uplink.Start(true,()=>seconds==15?connected():new List<Uplink>(),accept,local,running,wait)==ready &&
                  seconds==15 && attempts==1 && offline==0,"last poll catches a late dial");
            seconds=attempts=0;
            Check(Uplink.Start(true,connected,p=>{attempts++;return false;},local,running,wait)==null &&
                  seconds==15 && attempts==2 && offline==1,"bounded retries and single fallback");
            seconds=queries=0;
            Func<List<Uplink>> none=()=>{queries++;return new List<Uplink>();};
            Uplink.Start(false,none,accept,local,running,wait);
            Check(seconds==0 && queries==0 && offline==2,"local only bypasses wait");
            Uplink.Start(true,none,accept,local,running,ms=>true);
            Check(queries==1 && offline==2,"cancel during wait does not start another hotspot");
            Uplink.Start(true,none,accept,local,running,wait);
            Check(seconds==15 && queries==17 && offline==3,"no connection still starts local access");
            Console.WriteLine("Delayed PPP, immediate online, deduplication, bounded retry, last poll, cancellation and fallback passed");
        }
        static void Run(string[] args) {
            if(args.Length==1 && args[0]=="--read-lines") {
                var live=Uplink.List();
                var selected=Uplink.Start(true,()=>live,p=>true,()=>{},()=>false);
                Console.WriteLine("Automatically chosen via read-only check: "+(selected==null?"local Wi-Fi":selected.Name));
                foreach(var line in live) {
                    Console.WriteLine("{0}  dial={1}  selected by Windows={2}  available={3}",line.Name,line.Dial,line.Preferred,line.Enabled);
                    if(line.Enabled) {
                        var tm=NetworkOperatorTetheringManager.CreateFromConnectionProfile(line.Profile);
                        Console.WriteLine("Read-only manager state: "+tm.TetheringOperationalState);
                    }
                }
                Check(live.Count!=0,"enumeration");
                return;
            }
            // Exercise two simultaneous connections with identical display names.
            var one=new Uplink(Guid.NewGuid(),"测试 宽带",true,true,true,true,null);
            var two=new Uplink(Guid.NewGuid(),"测试 宽带",true,false,false,true,null);
            var off=new Uplink(Guid.NewGuid(),"已停用",true,false,true,false,null);
            CheckStartup(one,two,off);
            var list=new List<Uplink>{two,off,one,one};
            var attempts=new List<Uplink>();
            int local=0;
            Action offline=()=>local++;
            Func<bool> running=()=>false;
            Func<Uplink,bool> ok=p=>{attempts.Add(p);return true;};
            Check(Uplink.Start(true,()=>new List<Uplink>{one},ok,offline,running)==one && local==0,"single PPP");
            attempts.Clear();
            Check(Uplink.Start(true,()=>list,ok,offline,running)==one && attempts.Count==1,"Windows default");
            attempts.Clear();
            Check(Uplink.Start(true,()=>list,p=>{attempts.Add(p);return p==two;},offline,running)==two,"next PPP");
            Check(local==0 && attempts.Count==2 && attempts[0]==one && attempts[1]==two,"skip duplicate and disabled");
            attempts.Clear();
            Check(Uplink.Start(true,()=>list,p=>{attempts.Add(p);return false;},offline,running)==null &&
                local==1 && attempts.Count==2,"all Internet sharing attempts failed");
            Check(Uplink.Start(true,()=>new List<Uplink>(),ok,offline,running)==null && local==2,"no PPP");
            Check(Uplink.Start(true,()=>{throw new Exception("reconnecting");},ok,offline,running)==null &&
                local==3,"failed discovery");
            bool queried=false;
            Check(Uplink.Start(false,()=>{queried=true;return list;},ok,offline,running)==null &&
                local==4 && !queried,"local-only bypasses discovery");
            bool stop=false;
            Uplink.Start(true,()=>list,p=>{stop=true;return false;},offline,()=>stop);
            Check(local==4,"cancel does not create a fallback AP");
            Console.WriteLine("Single/multiple PPP, failover, disabled/duplicate, no Internet, discovery error, local-only, cancellation passed");
            Invalid(" bad",""); Invalid(new string('a',33),"");Invalid(new string('窗',11),"");
            Invalid("","1234567");Invalid("",new string('a',64));Invalid("","12345678 ");
            Invalid("","1234测试56"); Invalid("","ab\ncdefg");
            new HotspotPreferences(new string('a',32),new string('x',63));
            Program.Test=true;
            Program.Port=9000000+new Random().Next(1000000);
            string file=Path.Combine(Path.GetTempPath(),"yc-test-"+Program.Port+".dat");
            if(File.Exists(file))throw new Exception("Use new test path");
            try {
                string name="映窗 : ; , \\ \"", pass=Guid.NewGuid().ToString("N")+";  ,:%\\\"";
                HotspotPreferences.Update("set "+Uri.EscapeDataString(name)+" "+Uri.EscapeDataString(pass));
                var saved=HotspotPreferences.Read();
                Check(saved.Name==name && saved.Password==pass,"encrypted roundtrip");
                Check(!Encoding.UTF8.GetString(File.ReadAllBytes(file)).Contains(pass) && !saved.Summary().Contains(pass),"no cleartext");
                HotspotPreferences.Update("keep Other%20name ");
                Check(HotspotPreferences.Read().Password==pass && HotspotPreferences.Read().Name=="Other name","keep");
                HotspotPreferences.Update("random Other%20name ");
                Check(HotspotPreferences.Read().Password=="" && HotspotPreferences.Read().Name=="Other name","random pass");
                HotspotPreferences.Update("random  ");
                Check(!File.Exists(file),"clear");
                Console.WriteLine("Validation, encrypted storage, change, keep, reset passed");
            } finally {if(File.Exists(file)) File.Delete(file);}
        }
    }
}
