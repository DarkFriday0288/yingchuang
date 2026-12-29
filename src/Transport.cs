using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace YingChuang {
    // Each local address has a separate TLS identity. The one-use issuer key
    // never enters the PFX, the Windows trust store, or the exported .cer.
    sealed class Transport : IDisposable {
        static readonly Dictionary<string,Transport> identities = new Dictionary<string,Transport>();
        readonly X509Certificate2 server;
        readonly byte[] anchor;
        internal readonly string RootHash, LeafHash;
        internal string Expiry { get { return server.NotAfter.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture); } }

        static string Settings {
            get {
                if(Program.Test) return Path.Combine(Path.GetTempPath(),"yc-tls-"+Program.Port);
                var dir=new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
                if(dir.Name=="成品" && dir.Parent!=null && File.Exists(Path.Combine(dir.Parent.FullName,"src","Program.cs")))
                    dir=dir.Parent;
                return Path.Combine(dir.FullName,"本机设置");
            }
        }
        static string Hash(byte[] der) {
            using (var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(der)).Replace("-","");
        }
        static byte[] Create(IPAddress address) {
            var now=DateTimeOffset.UtcNow;
            var start=now.AddMinutes(-10);
            using(var signer=new ECDsaCng(256))
            using(var key=new ECDsaCng(256)) {
                var ca=new CertificateRequest("CN=YingChuang "+address+" "+Guid.NewGuid().ToString("N").Substring(0,12),
                    signer,HashAlgorithmName.SHA256);
                ca.CertificateExtensions.Add(new X509BasicConstraintsExtension(true,true,0,true));
                ca.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign|X509KeyUsageFlags.CrlSign,true));
                ca.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(ca.PublicKey,false));
                var sig=X509SignatureGenerator.CreateForECDsa(signer);
                var leaf=new CertificateRequest("CN=YingChuang "+address,key,HashAlgorithmName.SHA256);
                var names=new SubjectAlternativeNameBuilder();
                names.AddIpAddress(address);
                leaf.CertificateExtensions.Add(names.Build());
                leaf.CertificateExtensions.Add(new X509BasicConstraintsExtension(false,false,0,true));
                leaf.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature,true));
                leaf.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") },false));
                leaf.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(leaf.PublicKey,false));
                using(var root=ca.Create(ca.SubjectName,sig,start,now.AddDays(366),Guid.NewGuid().ToByteArray()))
                using(var issued=leaf.Create(root.SubjectName,sig,start,now.AddDays(365),Guid.NewGuid().ToByteArray()))
                using(var signed=issued.CopyWithPrivateKey(key))
                using(var buffer=new MemoryStream())
                using(var writer=new BinaryWriter(buffer)) {
                    byte[] pfx=signed.Export(X509ContentType.Pfx,"");
                    try {
                        writer.Write(root.RawData.Length);
                        writer.Write(root.RawData);
                        writer.Write(pfx);
                        writer.Flush();
                        var serialized=buffer.ToArray();
                        try { return ProtectedData.Protect(serialized,address.GetAddressBytes(),DataProtectionScope.CurrentUser); }
                        finally { Array.Clear(serialized,0,serialized.Length); }
                    } finally {
                        Array.Clear(pfx,0,pfx.Length);
                        Array.Clear(buffer.GetBuffer(),0,(int)buffer.Length);
                    }
                }
            }
        }
        Transport(byte[] encrypted,IPAddress address) {
            byte[] data=ProtectedData.Unprotect(encrypted,address.GetAddressBytes(),DataProtectionScope.CurrentUser);
            try {
                int length=BitConverter.ToInt32(data,0);
                if(length<1 || length>=data.Length-4) throw new InvalidDataException();
                anchor=new byte[length];
                Buffer.BlockCopy(data,4,anchor,0,length);
                RootHash=Hash(anchor);
                var pfx=new byte[data.Length-4-length];
                try {
                    Buffer.BlockCopy(data,4+length,pfx,0,pfx.Length);
                    // A transient Schannel key container, never installed as trusted.
                    server=new X509Certificate2(pfx,"",X509KeyStorageFlags.UserKeySet);
                } finally { Array.Clear(pfx,0,pfx.Length); }
                if(!server.HasPrivateKey) throw new CryptographicException();
                LeafHash=Hash(server.RawData);
            } finally { Array.Clear(data,0,data.Length); }
        }
        internal static Transport For(string ip) {
            lock(identities) {
                Transport existing;
                if(identities.TryGetValue(ip,out existing))return existing;
                var address=IPAddress.Parse(ip);
                string dir=Path.Combine(Settings,"传输");
                Directory.CreateDirectory(dir);
                string file=Path.Combine(dir,address+".dat");
                if(File.Exists(file)) {
                    if(new FileInfo(file).Length>65536)throw new InvalidDataException();
                    existing=new Transport(File.ReadAllBytes(file),address);
                    if(existing.server.NotAfter.ToUniversalTime()>DateTime.UtcNow.AddDays(1))
                        return identities[ip]=existing;
                    existing.Dispose();
                }
                var encrypted=Create(address);
                string pending=Path.Combine(dir,Guid.NewGuid().ToString("N")+".dat");
                File.WriteAllBytes(pending,encrypted);
                if(File.Exists(file)) File.Replace(pending,file,null);
                else File.Move(pending,file);
                return identities[ip]=new Transport(encrypted,address);
            }
        }
        internal static string Export(string rootHash) {
            lock(identities) {
                foreach(var pair in identities) {
                    var item=pair.Value;
                    if(item.RootHash!=rootHash)continue;
                    string dir=Path.Combine(Settings,"手机证书");
                    Directory.CreateDirectory(dir);
                    string path=Path.Combine(dir,"YingChuang-"+pair.Key+"-"+rootHash.Substring(0,12)+".cer");
                    if(!File.Exists(path)) {
                        using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                            f.Write(item.anchor,0,item.anchor.Length);
                    }
                    if(new FileInfo(path).Length!=item.anchor.Length || Hash(File.ReadAllBytes(path))!=rootHash)
                        throw new InvalidDataException();
                    return path;
                }
                throw new InvalidDataException();
            }
        }
        internal SslStream Accept(Stream raw) {
            var ssl=new SslStream(raw,false);
            try {
                // The in-box .NET Framework compiler may not name TLS 1.3.
                const SslProtocols tls13=(SslProtocols)12288;
                ssl.AuthenticateAsServer(server,false,SslProtocols.Tls12|tls13,false);
                if(!ssl.IsEncrypted || !ssl.IsSigned || (ssl.SslProtocol!=SslProtocols.Tls12 && ssl.SslProtocol!=tls13))
                    throw new AuthenticationException();
                return ssl;
            } catch { ssl.Dispose(); throw; }
        }
        public void Dispose() { server.Dispose(); }
        internal static void Shutdown() {
            lock(identities) {
                foreach(var item in identities.Values)item.Dispose();
                identities.Clear();
            }
        }
    }
}
