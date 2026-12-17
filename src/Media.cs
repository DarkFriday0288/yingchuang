using System;
using System.IO;
using System.Collections.Generic;
using System.Globalization;
using System.Net.Sockets;

namespace YingChuang {
    // Sequential byte ranges support seeking and Safari's initial two-byte probe.
    sealed class Media {
        internal static string Fixture;
        static volatile Media selected;
        readonly string path, url, type;
        readonly long size;
        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            {".mp4","video/mp4"}, {".m4v","video/mp4"}, {".mov","video/quicktime"},
            {".webm","video/webm"}, {".mkv","video/x-matroska"}, {".ogv","video/ogg"}
        };
        Media(string file) {
            path = file;
            string ext = Path.GetExtension(file);
            if (!Mime.TryGetValue(ext,out type)) throw new InvalidDataException();
            using (var f = File.OpenRead(path)) size = f.Length;
            if (size <= 0) throw new InvalidDataException();
            url = "/media/" + Room.RandomKey() + ext.ToLowerInvariant();
        }
        internal static string Select(string path) {
            var item = new Media(path);
            selected = item;
            return item.url;
        }
        internal static void Clear() { selected = null; }

        static bool Number(string value, out long n) {
            return long.TryParse(value,NumberStyles.None,CultureInfo.InvariantCulture,out n);
        }
        bool Slice(string range, out long start, out long end) {
            start = 0; end = size - 1;
            if (range == null) return true;
            if (!range.StartsWith("bytes=",StringComparison.OrdinalIgnoreCase)) return false;
            string[] parts = range.Substring(6).Trim().Split('-');
            if (parts.Length != 2) return false;
            if (parts[0] == "") {
                long count;
                if (!Number(parts[1],out count) || count == 0) return false;
                start = Math.Max(0,size - count);
            } else {
                if (!Number(parts[0],out start)) return false;
                if (parts[1] != "" && !Number(parts[1],out end)) return false;
                end = Math.Min(end,size - 1);
            }
            return start <= end;
        }
        internal static void Serve(Connection client, NetworkStream output, string requested, string range) {
            Media item = selected;
            if (item == null || item.url != requested || !Room.Allows(client)) { client.Error("404 Not Found"); return; }
            long start,end;
            if (!item.Slice(range,out start,out end)) {
                client.Respond("416 Range Not Satisfiable",item.type,0,"Content-Range: bytes */" + item.size + "\r\n");
                return;
            }
            using (var file = new FileStream(item.path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan)) {
                if (file.Length != item.size) { client.Error("409 Conflict"); return; }
                string extra = "Accept-Ranges: bytes\r\nCross-Origin-Resource-Policy: same-origin\r\n";
                if (range != null) extra += "Content-Range: bytes " + start + "-" + end + "/" + item.size + "\r\n";
                long count = end - start + 1;
                client.Respond(range == null ? "200 OK" : "206 Partial Content",item.type,count,extra);
                if (client.Head) return;
                file.Position = start;
                var buffer = new byte[65536];
                int chunk = 0;
                while (count > 0 && item == selected) {
                    if ((++chunk % 8) == 0 && !Room.Allows(client)) break;
                    int amount = file.Read(buffer,0,(int)Math.Min(buffer.Length,count));
                    if (amount == 0) break;
                    output.Write(buffer,0,amount);
                    count -= amount;
                }
            }
        }
    }
}
