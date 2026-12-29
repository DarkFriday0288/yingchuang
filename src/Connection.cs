using System;
using System.IO;
using System.Text;
using System.Net;
using System.Net.Sockets;
using System.Collections.Generic;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;

namespace YingChuang {
    // Only the bundled pages, a capability URL for the selected file, and two
    // same-origin signaling sockets are exposed. No filesystem path is accepted.
    sealed class Connection {
        static readonly Encoding StrictText = new UTF8Encoding(false, true);
        static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
            {"html","text/html; charset=utf-8"}, {"css","text/css; charset=utf-8"},
            {"js","text/javascript; charset=utf-8"}, {"svg","image/svg+xml"},
            {"png","image/png"}, {"webmanifest","application/manifest+json"}
        };
        readonly TcpClient tcp;
        Stream stream;
        readonly object sendLock = new object();
        internal readonly bool Local;
        internal readonly string IP;
        internal readonly string Address;
        internal string Session { get; private set; }
        const string SessionName="__Host-yc=";
        internal bool Admin;
        internal bool Paired;
        internal bool Head;
        int closed;
        internal Connection(TcpClient client) {
            tcp = client;
            tcp.NoDelay = true;
            tcp.ReceiveTimeout = 6000;
            tcp.SendTimeout = 6000;
            stream = client.GetStream();
            var endpoint = (IPEndPoint)tcp.Client.RemoteEndPoint;
            IP = endpoint.Address.ToString();
            Address = ((IPEndPoint)client.Client.LocalEndPoint).Address.ToString();
            Local = IPAddress.IsLoopback(endpoint.Address) && Address=="127.0.0.1";
        }
        static string ReadSession(string cookies) {
            foreach(string field in cookies.Split(';')) {
                string pair=field.Trim();
                if(!pair.StartsWith(SessionName,StringComparison.Ordinal))continue;
                string value=pair.Substring(SessionName.Length);
                if(value.Length!=22)return null;
                foreach(char c in value)
                    if(!(c>='a' && c<='z' || c>='A' && c<='Z' || c>='0' && c<='9' || c=='-' || c=='_'))return null;
                return value;
            }
            return null;
        }

        internal void Run() {
            // Only the Windows control page on 127.0.0.1 uses HTTP. No LAN
            // application bytes are parsed before the TLS handshake succeeds.
            if(!Local) stream=Transport.For(Address).Accept(stream);
            try { Handle(); }
            finally { stream.Dispose(); }
        }
        void Handle() {
            var header = new byte[16384];
            int len = 0;
            while (len < header.Length) {
                int size = stream.Read(header, len, header.Length - len);
                if (size <= 0) return;
                len += size;
                if (len >= 4 && header[len-4] == 13 && header[len-3] == 10 &&
                    header[len-2] == 13 && header[len-1] == 10) break;
            }
            if (len >= header.Length) return;
            string[] lines = Encoding.ASCII.GetString(header,0,len).Split(new[]{"\r\n"}, StringSplitOptions.None);
            string[] request = lines[0].Split(' ');
            if (request.Length != 3 || request[2] != "HTTP/1.1" || !(request[0] == "GET" || request[0] == "HEAD")) {
                Error("400 Bad Request"); return;
            }
            Head = request[0] == "HEAD";
            var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < lines.Length && lines[i].Length > 0; i++) {
                int index = lines[i].IndexOf(':');
                if (index <= 0) return;
                string name = lines[i].Substring(0,index).Trim();
                if (fields.ContainsKey(name)) return;
                fields.Add(name, lines[i].Substring(index+1).Trim());
            }
            string authority = tcp.Client.LocalEndPoint.ToString();
            string host;
            if (!fields.TryGetValue("host", out host) || host != authority) { Error("403 Forbidden"); return; }
            string path = request[1].Split('?')[0];
            string cookies;
            if(!Local && fields.TryGetValue("cookie",out cookies))Session=ReadSession(cookies);
            if(Local && !Program.PlainLoopbackFixture && (path=="/join" || path=="/play" || path=="/player.html")) {
                Error("404 Not Found"); return;
            }
            if (path == "/control" || path == "/join") {
                Admin = path == "/control";
                string origin, key, upgrade, version;
                if ((Admin && !Local) || (!Local && Session==null) || Head || !fields.TryGetValue("origin",out origin) ||
                    origin != (Local?"http://":"https://") + authority || !fields.TryGetValue("upgrade",out upgrade) ||
                    !upgrade.Equals("websocket",StringComparison.OrdinalIgnoreCase) ||
                    !fields.TryGetValue("sec-websocket-version", out version) || version != "13" ||
                    !fields.TryGetValue("sec-websocket-key", out key) || key.Length != 24) {
                    Error("403 Forbidden"); return;
                }
                string accept;
                using (var sha = SHA1.Create())
                    accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
                WriteText("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
                Signal();
                return;
            }
            if (path.StartsWith("/media/", StringComparison.Ordinal)) {
                string range; fields.TryGetValue("range",out range);
                Media.Serve(this, stream, path, range);
                return;
            }
            if (path == "/") path = Local ? "/host.html" : "/player.html";
            if (path == "/play") path = "/player.html";
            if (!Local && (path == "/host.html" || path == "/host.js" || path == "/qr.js" || path == "/hotspot.js" || path=="/relay-send.js" || path=="/samples.js")) { Error("404 Not Found"); return; }
            string type;
            if (!path.StartsWith("/") || path.IndexOf('/',1) != -1 || !Types.TryGetValue(path.Substring(path.LastIndexOf('.')+1), out type)) {
                Error("404 Not Found"); return;
            }
            using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("web." + path.Substring(1))) {
                if (resource == null) { Error("404 Not Found"); return; }
                string cookie = !Local && path=="/player.html" && !Head && Session==null ?
                    "Set-Cookie: "+SessionName+Room.RandomKey()+"; Path=/; Secure; HttpOnly; SameSite=Strict\r\n" : "";
                string socketSource=(Local ? "ws://" : "wss://")+authority;
                string testMedia=Local && Program.PlainLoopbackFixture?" http://127.0.0.1:*":"";
                Respond("200 OK", type, resource.Length,cookie+
                    "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob: https:"+testMedia+"; connect-src 'self' "+socketSource+"; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'\r\n" +
                    "Permissions-Policy: camera=(), microphone=(), geolocation=()\r\n");
                if (!Head) resource.CopyTo(stream);
            }
        }
        internal void Error(string status) { Respond(status, "text/plain", 0, ""); }
        internal void Respond(string status, string type, long count, string extra) {
            WriteText("HTTP/1.1 " + status + "\r\nContent-Type: " + type +
                "\r\nContent-Length: " + count + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n" +
                "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n" + extra + "\r\n");
        }
        void WriteText(string value) {
            byte[] data = Encoding.ASCII.GetBytes(value);
            stream.Write(data, 0, data.Length);
        }

        void Signal() {
            tcp.ReceiveTimeout = 35000;
            tcp.SendTimeout = 1800;
            using (var pulse = new Timer(_ => SendFrame(9, new byte[0]), null, 9000, 9000))
            try {
                if (Admin) Room.Open(this);
                var text = new MemoryStream();
                bool parts = false, binary=false;
                while (closed == 0) {
                    int first = stream.ReadByte(), second = stream.ReadByte();
                    if (first < 0 || second < 0 || (first & 112) != 0 || (second & 128) == 0) break;
                    bool final = (first & 128) != 0;
                    int op = first & 15, length = second & 127;
                    if (op >= 8 && (!final || length > 125)) break;
                    if (op<8) {
                        if(parts ? op!=0 : (op!=1 && (op!=2 || !Admin))) break;
                        if(!parts) binary=op==2;
                    }
                    if (length == 127) {
                        if(!Admin || !binary)break;
                        byte[] extended = Read(8);
                        if((extended[0]|extended[1]|extended[2]|extended[3]|extended[4])!=0)break;
                        length=(extended[5]<<16)|(extended[6]<<8)|extended[7];
                    } else if (length == 126) { byte[] extended = Read(2); length = extended[0]*256 + extended[1]; }
                    if (length + text.Length > (binary ? 6291456 : 65500)) break;
                    var mask = Read(4);
                    byte[] bytes = Read(length);
                    for (int i = 0; i < length; i++) bytes[i] ^= mask[i % 4];
                    if (op == 8) { SendFrame(8, new byte[0]); break; }
                    if (op == 9) { SendFrame(10, bytes); continue; }
                    if (op == 10) continue;
                    if(binary && final && !parts) {
                        Room.Relay(this,bytes);
                        continue;
                    }
                    text.Write(bytes,0,bytes.Length);
                    parts = !final;
                    if (final) {
                        if(binary)Room.Relay(this,text.ToArray());
                        else Room.Process(this, StrictText.GetString(text.GetBuffer(),0,(int)text.Length));
                        text.SetLength(0);
                    }
                }
            } finally { Room.Leave(this); Close(); }
        }

        byte[] Read(int length) {
            var b = new byte[length];
            for (int i = 0; i < length;) {
                int n = stream.Read(b,i,length-i);
                if (n < 1) throw new EndOfStreamException();
                i += n;
            }
            return b;
        }
        internal void Send(string value) { SendFrame(1, Encoding.UTF8.GetBytes(value)); }
        internal void MediaPacket(byte[] payload) {
            int size=payload.Length;
            if(size<=12 || size>6291456) return;
            if(size<65536) { SendFrame(2,payload);return; }
            lock(sendLock) {
                if(closed!=0)return;
                var header=new byte[]{130,127,0,0,0,0,0,(byte)(size>>16),(byte)(size>>8),(byte)size};
                try {
                    stream.Write(header,0,header.Length);
                    stream.Write(payload,0,size);
                } catch(Exception) {Close();}
            }
        }
        void SendFrame(int type, byte[] payload) {
            lock (sendLock) {
                int length = payload.Length;
                if (closed != 0 || length > 65535) return;
                int start = length < 126 ? 2 : 4;
                byte[] frame = new byte[length + start];
                frame[0] = (byte)(128 | type);
                frame[1] = (byte)(start == 2 ? length : 126);
                if (start == 4) { frame[2] = (byte)(length >> 8); frame[3] = (byte)length; }
                Buffer.BlockCopy(payload,0,frame,start,length);
                try { stream.Write(frame,0,frame.Length); }
                catch (Exception) { Close(); }
            }
        }
        internal void Close() {
            if (Interlocked.Exchange(ref closed,1) == 0) tcp.Close();
        }
    }
}
