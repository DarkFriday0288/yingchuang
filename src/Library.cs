using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace YingChuang {
    // The computer picks the root. Only entries enumerated for the active
    // receiver are addressable, and the receiver never supplies a filesystem path.
    sealed class Library {
        internal static string Fixture;
        internal readonly string Root, Name, Id;
        const FileAttributes Excluded = FileAttributes.ReparsePoint | FileAttributes.Hidden | FileAttributes.System;

        internal Library(string path) {
            var dir = new DirectoryInfo(path);
            if (dir.Parent == null) throw new InvalidDataException();
            Root = dir.FullName.TrimEnd(Path.DirectorySeparatorChar);
            Name = dir.Name;
            Check(Root,Root,true);
            Id = Room.RandomKey();
        }
        internal static void Check(string root,string path,bool directory) {
            string current = Path.GetFullPath(path);
            if (current != root && !current.StartsWith(root + "\\",StringComparison.Ordinal))
                throw new InvalidDataException();
            for (;;) {
                FileAttributes flags = File.GetAttributes(current);
                if ((flags & FileAttributes.ReparsePoint)!=0 ||
                    (current!=root && (flags & Excluded)!=0) ||
                    ((flags & FileAttributes.Directory)!=0)!=directory)
                    throw new InvalidDataException();
                if (current==root) return;
                current = Path.GetDirectoryName(current);
                if (current==null) throw new InvalidDataException();
                directory = true;
            }
        }

        // Recheck the actual opened handle before sending even a two-byte probe.
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
        static extern uint GetFinalPathNameByHandle(SafeFileHandle file,StringBuilder path,uint length,uint flags);
        internal static bool SameFile(FileStream file,string path) {
            var final = new StringBuilder(32768);
            uint length = GetFinalPathNameByHandle(file.SafeFileHandle,final,(uint)final.Capacity,0);
            if (length==0 || length>=final.Capacity) return false;
            string expected = path.StartsWith(@"\\",StringComparison.Ordinal)
                ? @"\\?\UNC\"+path.Substring(2) : @"\\?\"+path;
            return string.Equals(expected,final.ToString(),StringComparison.OrdinalIgnoreCase);
        }

        internal sealed class View {
            internal readonly string DirectoryPath;
            readonly Dictionary<string,string> children = new Dictionary<string,string>();
            readonly Dictionary<string,Media> files = new Dictionary<string,Media>();
            readonly List<object> rows = new List<object>();
            internal View(Library share,string path) {
                Check(share.Root,path,true);
                DirectoryPath = path;
                foreach (var entry in new DirectoryInfo(path).EnumerateFileSystemInfos()) {
                    try {
                        if ((entry.Attributes & Excluded)!=0) continue;
                        if (entry is DirectoryInfo) {
                            var id=Room.RandomKey();
                            children.Add(id,entry.FullName);
                            rows.Add(new { name=entry.Name, folder=id });
                        } else if (Media.Supported(entry.Extension)) {
                            var size=((FileInfo)entry).Length;
                            if (size<=0) continue;
                            var item=new Media(entry.FullName,share.Root,size);
                            files.Add(item.url,item);
                            rows.Add(new { name=entry.Name, url=item.url, size=size });
                        }
                    } catch (IOException) { } // Removed or unavailable during enumeration.
                      catch (UnauthorizedAccessException) { }
                }
                Check(share.Root,path,true);
            }
            internal Media Find(string url) {
                Media item;
                return files.TryGetValue(url,out item) ? item : null;
            }
            internal string Target(Library share,string key) {
                if (key=="refresh") return DirectoryPath;
                if (key=="up" && DirectoryPath!=share.Root) return Path.GetDirectoryName(DirectoryPath);
                string result;
                return children.TryGetValue(key,out result) ? result : null;
            }
            internal IEnumerable<string> Messages(Library share,string request) {
                // Keep each UTF-8 message below the signaling frame limit even for long names.
                var json=new JavaScriptSerializer();
                string trail=share.Name+DirectoryPath.Substring(share.Root.Length).Replace("\\"," / ");
                int offset=0;
                do {
                    int count=Math.Min(32,rows.Count-offset);
                    yield return "library "+json.Serialize(new {
                        id=share.Id, request=request, trail=trail, up=DirectoryPath!=share.Root,
                        offset=offset, total=rows.Count, entries=rows.GetRange(offset,count)
                    });
                    offset+=count;
                } while (offset<rows.Count);
            }
        }
    }
}
