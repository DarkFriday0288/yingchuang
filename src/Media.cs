using System;
using System.IO;
using System.Collections.Generic;
using System.Globalization;

namespace YingChuang {
    // Sequential byte ranges support seeking and Safari's initial two-byte probe.
    sealed class Media {
        internal static string Fixture;
        static volatile Media selected;
        readonly string path, type, root;
        internal readonly string url;
        readonly long size;
        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            {".mp4","video/mp4"}, {".m4v","video/mp4"}, {".mov","video/quicktime"},
            {".webm","video/webm"}, {".mkv","video/x-matroska"}, {".ogv","video/ogg"}
        };
        internal static bool Supported(string extension) { return Mime.ContainsKey(extension); }
        internal Media(string file, string folder = null, long length = 0) {
            path = file;
            root = folder;
            string ext = Path.GetExtension(file);
            if (!Mime.TryGetValue(ext,out type)) throw new InvalidDataException();
            if (root == null) { using (var f = File.OpenRead(path)) size = f.Length; }
            else size = length;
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
        static Media Resolve(Connection client,string requested) {
            Media item = selected;
            if (item != null && item.url == requested && Room.Allows(client)) return item;
            return Room.FolderFile(client,requested);
        }
        internal static void Serve(Connection client, Stream output, string requested, string range) {
            Media item = Resolve(client,requested);
            if (item == null) { client.Error("404 Not Found"); return; }
            long start,end;
            if (!item.Slice(range,out start,out end)) {
                client.Respond("416 Range Not Satisfiable",item.type,0,"Content-Range: bytes */" + item.size + "\r\n");
                return;
            }
            FileStream opened;
            try {
                if (item.root!=null) Library.Check(item.root,item.path,false);
                opened = new FileStream(item.path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan);
            } catch (InvalidDataException) { client.Error("404 Not Found"); return; }
              catch (IOException) { client.Error("404 Not Found"); return; }
              catch (UnauthorizedAccessException) { client.Error("404 Not Found"); return; }
            using (var file = opened) {
                if (item.root!=null && (!Library.SameFile(file,item.path) || Resolve(client,requested)!=item)) {
                    client.Error("404 Not Found"); return;
                }
                if (file.Length != item.size) { client.Error("409 Conflict"); return; }
                string extra = "Accept-Ranges: bytes\r\nCross-Origin-Resource-Policy: same-origin\r\n";
                if (range != null) extra += "Content-Range: bytes " + start + "-" + end + "/" + item.size + "\r\n";
                long count = end - start + 1;
                client.Respond(range == null ? "200 OK" : "206 Partial Content",item.type,count,extra);
                if (client.Head) return;
                file.Position = start;
                var buffer = new byte[65536];
                while (count > 0 && Resolve(client,requested)==item) {
                    int amount = file.Read(buffer,0,(int)Math.Min(buffer.Length,count));
                    if (amount == 0) break;
                    output.Write(buffer,0,amount);
                    count -= amount;
                }
            }
        }
    }
}
