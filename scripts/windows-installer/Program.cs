using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Windows.Forms;

namespace CloudNotesInstaller
{
    internal static class Program
    {
        private const string Version = "2.5.0";

        [STAThread]
        private static int Main()
        {
            try
            {
                string root = Environment.GetEnvironmentVariable("CLOUDNOTES_INSTALL_ROOT");
                string installRoot = string.IsNullOrWhiteSpace(root)
                    ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CloudNotes")
                    : Path.GetFullPath(root);
                Directory.CreateDirectory(installRoot);

                string temp = Path.Combine(Path.GetTempPath(), "CloudNotes-install-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(temp);
                string tempZip = Path.Combine(temp, "CloudNotes-Windows.zip");
                try
                {
                    using (Stream embedded = OpenEmbeddedArchive())
                    using (FileStream file = File.Create(tempZip))
                    {
                        embedded.CopyTo(file);
                    }
                    string extracted = Path.Combine(temp, "files");
                    Directory.CreateDirectory(extracted);
                    ZipFile.ExtractToDirectory(tempZip, extracted);
                    CopyDirectory(extracted, installRoot);
                }
                finally
                {
                    TryDelete(temp);
                }

                string launcher = Path.Combine(installRoot, "启动CloudNotes.cmd");
                if (!File.Exists(launcher)) throw new InvalidOperationException("安装包缺少启动CloudNotes.cmd");
                string uninstaller = WriteUninstaller(installRoot);
                if (Environment.GetEnvironmentVariable("CLOUDNOTES_SKIP_SHELL") != "1")
                    CreateShellIntegration(installRoot, launcher, uninstaller);
                ShowMessage("CloudNotes 已安装到\r\n" + installRoot, "CloudNotes", MessageBoxIcon.Information);
                return 0;
            }
            catch (Exception error)
            {
                ShowMessage("安装失败\r\n\r\n" + error.Message, "CloudNotes", MessageBoxIcon.Error);
                return 1;
            }
        }

        private static Stream OpenEmbeddedArchive()
        {
            Assembly assembly = Assembly.GetExecutingAssembly();
            string name = null;
            foreach (string item in assembly.GetManifestResourceNames())
                if (item.EndsWith("CloudNotes-Windows.zip", StringComparison.OrdinalIgnoreCase)) name = item;
            if (name == null) throw new FileNotFoundException("安装包内缺少 CloudNotes 发布文件");
            Stream result = assembly.GetManifestResourceStream(name);
            if (result == null) throw new FileNotFoundException("无法读取 CloudNotes 发布文件");
            return result;
        }

        private static void CopyDirectory(string source, string destination)
        {
            Directory.CreateDirectory(destination);
            foreach (string directory in Directory.GetDirectories(source))
                CopyDirectory(directory, Path.Combine(destination, Path.GetFileName(directory)));
            foreach (string file in Directory.GetFiles(source))
                File.Copy(file, Path.Combine(destination, Path.GetFileName(file)), true);
        }

        private static string WriteUninstaller(string installRoot)
        {
            string path = Path.Combine(installRoot, "卸载 CloudNotes.ps1");
            string safeRoot = installRoot.Replace("'", "''");
            string script = "$ErrorActionPreference = 'Stop'\r\n" +
                "$root = '" + safeRoot + "'\r\n" +
                "if ((Read-Host '请输入 UNINSTALL 以确认卸载，应用数据会保留') -ne 'UNINSTALL') { exit 1 }\r\n" +
                "$stash = Join-Path $env:TEMP ('CloudNotes-data-' + [guid]::NewGuid().ToString('N'))\r\n" +
                "$data = Join-Path $root 'data'\r\n" +
                "if (Test-Path -LiteralPath $data) { Move-Item -LiteralPath $data -Destination $stash }\r\n" +
                "$cleanup = Join-Path $env:TEMP ('CloudNotes-remove-' + [guid]::NewGuid().ToString('N') + '.ps1')\r\n" +
                "$safeRoot = $root.Replace(\"'\", \"''\")\r\n" +
                "$safeStash = $stash.Replace(\"'\", \"''\")\r\n" +
                "$safeCleanup = $cleanup.Replace(\"'\", \"''\")\r\n" +
                "@\"\r\n" +
                "Start-Sleep -Seconds 1\r\n" +
                "Remove-Item -LiteralPath '$safeRoot' -Recurse -Force -ErrorAction SilentlyContinue\r\n" +
                "if (Test-Path -LiteralPath '$safeStash') {\r\n" +
                "  New-Item -ItemType Directory -Force -Path '$safeRoot' | Out-Null\r\n" +
                "  Move-Item -LiteralPath '$safeStash' -Destination (Join-Path '$safeRoot' 'data')\r\n" +
                "}\r\n" +
                "Remove-Item -LiteralPath '$safeCleanup' -Force -ErrorAction SilentlyContinue\r\n" +
                "\"@ | Set-Content -LiteralPath $cleanup -Encoding utf8\r\n" +
                "Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $cleanup) -WindowStyle Hidden\r\n";
            File.WriteAllText(path, script, new System.Text.UTF8Encoding(true));
            return path;
        }

        private static void CreateShellIntegration(string installRoot, string launcher, string uninstaller)
        {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Start Menu", "Programs", "CloudNotes");
            Directory.CreateDirectory(programs);
            CreateShortcut(Path.Combine(desktop, "CloudNotes.lnk"), launcher, installRoot, null);
            CreateShortcut(Path.Combine(programs, "CloudNotes.lnk"), launcher, installRoot, null);
            CreateShortcut(Path.Combine(programs, "卸载 CloudNotes.lnk"), "powershell.exe", installRoot, "-NoProfile -ExecutionPolicy Bypass -File \"" + uninstaller + "\"");

            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CloudNotes"))
            {
                if (key == null) return;
                key.SetValue("DisplayName", "CloudNotes");
                key.SetValue("DisplayVersion", Version);
                key.SetValue("Publisher", "CloudNotes");
                key.SetValue("InstallLocation", installRoot);
                key.SetValue("UninstallString", "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"" + uninstaller + "\"");
            }
        }

        private static void CreateShortcut(string path, string target, string workingDirectory, string arguments)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new InvalidOperationException("系统缺少快捷方式组件");
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic shortcut = shell.CreateShortcut(path);
            shortcut.TargetPath = target;
            shortcut.WorkingDirectory = workingDirectory;
            if (!string.IsNullOrEmpty(arguments)) shortcut.Arguments = arguments;
            string icon = Path.Combine(workingDirectory, "CloudNotes.ico");
            if (File.Exists(icon)) shortcut.IconLocation = icon + ",0";
            shortcut.Description = "CloudNotes 文档、计划、协作与电子书";
            shortcut.Save();
            Marshal.FinalReleaseComObject(shortcut);
            Marshal.FinalReleaseComObject(shell);
        }

        private static void ShowMessage(string message, string title, MessageBoxIcon icon)
        {
            if (Environment.GetEnvironmentVariable("CLOUDNOTES_NO_UI") != "1")
                MessageBox.Show(message, title, MessageBoxButtons.OK, icon);
        }

        private static void TryDelete(string path)
        {
            try { if (Directory.Exists(path)) Directory.Delete(path, true); }
            catch { }
        }
    }
}
