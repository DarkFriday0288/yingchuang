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
