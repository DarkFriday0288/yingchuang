using System;
using System.Threading;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Net;
using System.IO;
using System.Text;
namespace YingChuang {
  // Explicit short-lived test. Never requests an upstream connection.
  static class Check {
    static int Main() {
      bool ok=false;
      if(Hotspot.Adapter()!=null){Console.WriteLine("An existing access point is running. Skipping.");return 2;}
      Program.Port=5788;
      TcpListener occupied=null;
      int tries=0;
      using (var done = new ManualResetEvent(false)) {
        var service=new Hotspot(false,msg=>{
            if(msg.StartsWith("wifi ")) Console.WriteLine("AP started with temporary password");
            else Console.WriteLine(msg);
            if(msg.StartsWith("access ")) {
              string addr=msg.Substring(7), actual=Program.Endpoint(addr);
              int port=int.Parse(actual.Split(':')[1]);
              Console.WriteLine("Local endpoint selected: "+actual);
              string expected=Transport.For(addr).LeafHash;
              using(var tcp=new TcpClient(addr,port))
              using(var stream=new SslStream(tcp.GetStream(),false,(sender,cert,chain,errors)=>{
                  if(cert==null || (errors & ~SslPolicyErrors.RemoteCertificateChainErrors)!=0)return false;
                  using(var sha=SHA256.Create())
                     return BitConverter.ToString(sha.ComputeHash(cert.GetRawCertData())).Replace("-","")==expected;
              })) {
                  tcp.ReceiveTimeout=4000;
                  stream.AuthenticateAsClient(addr,null,SslProtocols.Tls12,false);
                  var req=Encoding.ASCII.GetBytes("GET /play HTTP/1.1\r\nHost: "+actual+"\r\nConnection: close\r\n\r\n");
                  stream.Write(req,0,req.Length);
                  string response=new StreamReader(stream,Encoding.UTF8).ReadToEnd();
                  ok=port!=Program.Port && response.StartsWith("HTTP/1.1 200") && response.Contains("relay-view.js");
                  Console.WriteLine("Pinned HTTPS playback page and alternate port verified: "+ok);
              }
              done.Set();
            }
            if(msg.StartsWith("apError ")) done.Set();
        },addr=>{
            // Simulate a briefly unavailable address, followed by a busy default port.
            if(tries++==0) return (int)SocketError.AddressNotAvailable;
            if(occupied==null){
                occupied=new TcpListener(IPAddress.Parse(addr),Program.Port);
                try{occupied.ExclusiveAddressUse=true;occupied.Start(1);}
                catch(SocketException ex){Console.WriteLine("Port already unavailable: "+ex.ErrorCode);}
            }
            return Program.BindExtra(addr);
        });
        service.Start();
        try { done.WaitOne(12000); }
        finally { service.Stop(); service.Wait(5000); Program.StopExtra();if(occupied!=null)occupied.Stop();Transport.Shutdown(); }
        for(int i=0;i<25 && Hotspot.Adapter()!=null;i++)Thread.Sleep(200);
        Console.WriteLine("Wi-Fi Direct address released: "+(Hotspot.Adapter()==null));
        return ok?0:1;
      }
    }
  }
}
