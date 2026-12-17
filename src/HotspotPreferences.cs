using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;

namespace YingChuang {
    // Empty values mean "generate a new value for each session".
    sealed class HotspotPreferences {
        internal readonly string Name;
        internal readonly string Password;
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);

        internal HotspotPreferences(string name="",string password="") {
            if(name==null || name.Trim()!=name || Utf8.GetByteCount(name)>32)
                throw new ArgumentException("名称最多 32 字节，首尾不能有空格");
            foreach(char c in name)
                if(char.IsControl(c))throw new ArgumentException("热点名称不能包含控制字符");
            if(password==null || (password.Length!=0 && (password.Length<8 || password.Length>63 || password.Trim()!=password)))
                throw new ArgumentException("密码须为 8–63 位，首尾不能有空格");
            foreach(char c in password)
                if(c<32 || c>126)throw new ArgumentException("密码请用英文字母、数字或英文符号");
            Name=name;
            Password=password;
        }
        internal string Summary() {
            return (Password.Length>0?"1":"0")+" "+Uri.EscapeDataString(Name);
        }
        static string SettingsFile {
            get {
                if(Program.Test) return Path.Combine(Path.GetTempPath(),"yc-test-"+Program.Port+".dat");
                var dir=new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
                if(dir.Name=="成品" && dir.Parent!=null && File.Exists(Path.Combine(dir.Parent.FullName,"src","Program.cs")))
                    dir=dir.Parent;
                return Path.Combine(dir.FullName,"本机设置","热点.dat");
            }
        }
        internal static HotspotPreferences Read() {
            string file=SettingsFile;
            if(!File.Exists(file))return new HotspotPreferences();
            if(new FileInfo(file).Length>8192)throw new InvalidDataException();
            var raw=ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser);
            try {
                var pieces=Utf8.GetString(raw).Split('\n');
                if(pieces.Length!=2)throw new InvalidDataException();
                return new HotspotPreferences(pieces[0],pieces[1]);
            } finally { Array.Clear(raw,0,raw.Length); }
        }
        internal static HotspotPreferences Update(string fields) {
            var values=fields.Split(' ');
            if(fields.Length>1000 || values.Length!=3)throw new ArgumentException("请重新填写热点设置");
            string name=Uri.UnescapeDataString(values[1]),password="";
            switch(values[0]) {
                case "keep":
                    password=Read().Password;
                    if(password.Length==0) throw new ArgumentException("请先填写固定密码");
                    break;
                case "set":
                    password=Uri.UnescapeDataString(values[2]);
                    if(password.Length==0)throw new ArgumentException("请输入固定密码");
                    break;
                case "random": break;
                default: throw new ArgumentException("请选择密码方式");
            }
            var result=new HotspotPreferences(name,password);
            result.Save();
            return result;
        }
        void Save() {
            string file=SettingsFile;
            if(Name.Length==0 && Password.Length==0) {
                if(File.Exists(file))File.Delete(file);
                return;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            var raw=Utf8.GetBytes(Name+"\n"+Password);
            string tmp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
            try {
                var encrypted=ProtectedData.Protect(raw,null,DataProtectionScope.CurrentUser);
                File.WriteAllBytes(tmp,encrypted);
                if(File.Exists(file))File.Replace(tmp,file,null);
                else File.Move(tmp,file);
            } finally {
                Array.Clear(raw,0,raw.Length);
                if(File.Exists(tmp))File.Delete(tmp);
            }
        }
    }
}
