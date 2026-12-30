// Compagnon d'une partie : volume de l'émulateur seul, pause, plein écran, fermeture.
// Usage : partie.exe <pid> [volume de Windows avant la partie]. Les ordres arrivent sur l'entrée standard, un par ligne ; les réponses partent sur la sortie.
// Si RETRO HUB se ferme, il réveille le jeu, attend sa fin et rend à Windows le volume d'origine de l'émulateur.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IDevices devices); }
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevices { [PreserveSig] int GetCount(out uint count); [PreserveSig] int Item(uint index, out IDevice device); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice { [PreserveSig] int Activate(ref Guid id, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result); }
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionManager { int Unused1(); int Unused2(); [PreserveSig] int GetSessionEnumerator(out ISessions sessions); }
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessions { [PreserveSig] int GetCount(out int count); [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session); }
[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISession {
  int a(); int b(); int c(); int d(); int e(); int f(); int g(); int h(); int i(); int j();
  [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetProcessId(out uint pid);
}
[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVolume { [PreserveSig] int Set(float level, IntPtr context); [PreserveSig] int Get(out float level); }

static class Partie {
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
  [StructLayout(LayoutKind.Sequential)] struct KeyInput { public ushort Vk, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct Input { [FieldOffset(0)] public uint Type; [FieldOffset(8)] public KeyInput Key; }
  delegate bool EnumProc(IntPtr window, IntPtr parameter);
  [DllImport("user32")] static extern bool EnumWindows(EnumProc proc, IntPtr parameter);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr window, uint command);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("user32")] static extern bool BringWindowToTop(IntPtr window);
  [DllImport("user32")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32")] static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32")] static extern uint GetCurrentThreadId();
  [DllImport("ntdll")] static extern int NtSuspendProcess(IntPtr process);
  [DllImport("ntdll")] static extern int NtResumeProcess(IntPtr process);

  static Process game;
  static uint pid;
  static bool paused;
  static float target = -1;
  /// Vrai tant que le volume demandé est une part de celui que Windows gardait.
  static bool relative;
  static float known = -1;
  static string pad = "off";
  static readonly object gate = new object();
  /// Sessions sonores déjà vues, avec leur volume d'avant la partie.
  static readonly Dictionary<string, KeyValuePair<IVolume, float>> sessions = new Dictionary<string, KeyValuePair<IVolume, float>>();

  static void Say(string line) { lock (Console.Out) { try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch { } } }
  static string N(float value) { return value.ToString("0.#####", CultureInfo.InvariantCulture); }

  static void FollowSound() {
    IDevices devices; uint count;
    if (((IDeviceEnumerator)new DeviceEnumerator()).EnumAudioEndpoints(0, 1, out devices) != 0 || devices.GetCount(out count) != 0) return;
    for (uint d = 0; d < count; d++) {
      IDevice device; object manager; ISessions list; int total; Guid id = typeof(ISessionManager).GUID;
      if (devices.Item(d, out device) != 0 || device.Activate(ref id, 23, IntPtr.Zero, out manager) != 0) continue;
      if (((ISessionManager)manager).GetSessionEnumerator(out list) != 0 || list.GetCount(out total) != 0) continue;
      for (int i = 0; i < total; i++) {
        object raw; uint owner; string name; float level;
        if (list.GetSession(i, out raw) != 0) continue;
        ISession session = raw as ISession; IVolume volume = raw as IVolume;
        if (session == null || volume == null) continue;
        session.GetProcessId(out owner);
        if (owner != pid || session.GetSessionInstanceIdentifier(out name) != 0) continue;
        lock (gate) {
          if (sessions.ContainsKey(name) || target < 0) continue;
          volume.Get(out level);
          if (known >= 0) level = known;
          else if (sessions.Count == 0) Say("original " + N(level));
          if (relative) { target *= level; relative = false; }
          volume.Set(target, IntPtr.Zero);
          sessions[name] = new KeyValuePair<IVolume, float>(volume, level);
          Say("sound " + N(target));
        }
      }
    }
  }

  static IntPtr MainWindow() {
    IntPtr best = IntPtr.Zero; long area = 0;
    EnumWindows(delegate(IntPtr window, IntPtr p) {
      uint owner; Rect r;
      GetWindowThreadProcessId(window, out owner);
      if (owner != pid || !IsWindowVisible(window) || GetWindow(window, 4) != IntPtr.Zero || !GetWindowRect(window, out r)) return true;
      long size = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (size > area) { area = size; best = window; }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  static void Describe() {
    IntPtr window = MainWindow(); Rect r = new Rect(); MonitorInfo info = new MonitorInfo(); info.Size = Marshal.SizeOf(info);
    if (window == IntPtr.Zero) { Say("window none"); return; }
    GetWindowRect(window, out r); GetMonitorInfo(MonitorFromWindow(window, 2), ref info); Rect m = info.Monitor;
    bool full = r.Left <= m.Left && r.Top <= m.Top && r.Right >= m.Right && r.Bottom >= m.Bottom;
    // Une fenêtre agrandie déborde aussi de l'écran, mais jamais sur la barre des tâches.
    Say(string.Format("window {0} {1} {2} {3} {4}", m.Left, m.Top, m.Right - m.Left, m.Bottom - m.Top, full ? "full" : "windowed"));
  }

  // ─── Manette ───
  [StructLayout(LayoutKind.Sequential)] struct PadState { public uint Packet; public ushort Buttons; public byte Left, Right; public short Lx, Ly, Rx, Ry; }
  [StructLayout(LayoutKind.Sequential)] struct JoyInfo { public int Size, Flags, X, Y, Z, R, U, V, Buttons, Number, Pov, A, B; }
  // Le numéro 100 est la seule entrée qui rapporte aussi le bouton central.
  [DllImport("xinput1_4", EntryPoint = "#100")] static extern int XInputGetStateEx(int index, out PadState state);
  [DllImport("winmm")] static extern int joyGetPosEx(int index, ref JoyInfo info);

  static bool PadPressed() {
    int xbox = pad == "select-start" ? 0x30 : pad == "sticks" ? 0xC0 : 0x400, other = pad == "select-start" ? 0x300 : pad == "sticks" ? 0xC00 : 0x1000;
    bool found = false;
    for (int i = 0; i < 4; i++) { PadState s; if (XInputGetStateEx(i, out s) != 0) continue; found = true; if ((s.Buttons & xbox) == xbox) return true; }
    if (found) return false;
    // Manettes PlayStation : Windows ne les expose que par l'ancienne interface.
    for (int i = 0; i < 4; i++) { JoyInfo j = new JoyInfo(); j.Size = Marshal.SizeOf(j); j.Flags = 0x80; if (joyGetPosEx(i, ref j) == 0 && (j.Buttons & other) == other) return true; }
    return false;
  }
  static void WatchPad() {
    bool held = false;
    while (true) {
      Thread.Sleep(pad == "off" ? 500 : 50);
      if (pad == "off") continue;
      bool now; try { now = PadPressed(); } catch { return; }
      if (now && !held) Say("menu");
      held = now;
    }
  }

  static bool Focus() { return Raise(MainWindow()); }
  static bool Raise(IntPtr window) {
    if (window == IntPtr.Zero) return false;
    if (IsIconic(window)) ShowWindow(window, 9);
    for (int i = 0; i < 10 && GetForegroundWindow() != window; i++) {
      uint other; uint thread = GetWindowThreadProcessId(GetForegroundWindow(), out other), mine = GetCurrentThreadId();
      AttachThreadInput(mine, thread, true);
      BringWindowToTop(window); SetForegroundWindow(window);
      AttachThreadInput(mine, thread, false);
      Thread.Sleep(30);
    }
    return GetForegroundWindow() == window;
  }

  static ushort Vk(string key) {
    int number;
    if (key.Length == 1) { char c = char.ToUpperInvariant(key[0]);
      // Sur un clavier AZERTY, la rangée du haut ne produit pas de chiffres : on passe par le pavé numérique.
      if (c >= '0' && c <= '9') return (ushort)(0x60 + c - '0');
      if (char.IsLetterOrDigit(c) && c < 128) return c; return (ushort)(c == '+' ? 0x6B : c == '-' ? 0x6D : c == '.' ? 0xBE : c == ',' ? 0xBC : 0); }
    if (key[0] == 'F' && int.TryParse(key.Substring(1), out number)) return (ushort)(0x6F + number);
    switch (key) {
      case "Ctrl": return 0x11; case "Alt": return 0x12; case "Shift": return 0x10; case "Enter": case "Return": return 0x0D; case "Tab": return 9;
      case "Space": return 0x20; case "Esc": case "Escape": return 0x1B; case "End": return 0x23; case "PageDown": return 0x22; case "PageUp": return 0x21; case "Home": return 0x24;
    }
    return key.StartsWith("#") && int.TryParse(key.Substring(1), out number) ? (ushort)number : (ushort)0;
  }

  static void Press(ushort key, bool up) {
    Input input = new Input(); input.Type = 1; input.Key.Vk = key; input.Key.Scan = (ushort)MapVirtualKey(key, 0);
    bool extended = key >= 0x21 && key <= 0x28;
    input.Key.Flags = (up ? 2u : 0u) | (extended ? 1u : 0u);
    SendInput(1, new Input[] { input }, Marshal.SizeOf(input));
  }

  static void Keys(string combo) {
    List<ushort> keys = new List<ushort>();
    string rest = combo.EndsWith("++") ? combo.Substring(0, combo.Length - 2) : combo == "+" ? "" : combo;
    foreach (string part in rest.Split(new char[] { '+' }, StringSplitOptions.RemoveEmptyEntries)) keys.Add(Vk(part));
    if (rest != combo) keys.Add(Vk("+"));
    if (keys.Count == 0 || keys.Contains(0)) { Say("keys unknown"); return; }
    // Sans le jeu au premier plan, la touche partirait dans une autre fenêtre : on n'envoie rien.
    if (!Focus()) { Say("keys unfocused"); return; }
    Thread.Sleep(60);
    foreach (ushort key in keys) { Press(key, false); Thread.Sleep(15); }
    // Assez long pour les émulateurs qui lisent le clavier une fois par image.
    Thread.Sleep(70);
    keys.Reverse();
    foreach (ushort key in keys) Press(key, true);
    Say("keys sent");
  }

  static void Pause(bool on) {
    if (on == paused || game.HasExited) return;
    if ((on ? NtSuspendProcess(game.Handle) : NtResumeProcess(game.Handle)) == 0) { paused = on; if (!on) Say("paused 0"); }
  }

  static void Obey(string line) {
    int space = line.IndexOf(' ');
    string verb = space < 0 ? line : line.Substring(0, space), value = space < 0 ? "" : line.Substring(space + 1);
    if (verb == "volume" || verb == "relative") {
      float level;
      if (!float.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out level)) return;
      lock (gate) { relative = verb == "relative" && sessions.Count == 0; target = Math.Max(0, Math.Min(1, level)); foreach (KeyValuePair<IVolume, float> s in sessions.Values) s.Key.Set(target, IntPtr.Zero); }
      if (!relative) Say("volume " + N(target));
    }
    else if (verb == "pause") { bool on = value == "1"; bool said = paused && !on; Pause(on); if (!said) Say("paused " + (paused ? "1" : "0")); }
    else if (verb == "window") Describe();
    else if (verb == "pad") pad = value;
    else if (verb == "raise") { long handle; if (long.TryParse(value, out handle)) Say("raised " + Raise(new IntPtr(handle))); }
    else if (verb == "focus") { Pause(false); Say("focus " + Focus()); }
    else if (verb == "keys") { Pause(false); Keys(value); }
    else if (verb == "close") { Pause(false); IntPtr window = MainWindow(); if (window != IntPtr.Zero) { Focus(); PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero); } Say("closing"); }
    else if (verb == "kill") { Pause(false); try { game.Kill(); } catch { } Say("killed"); }
  }

  [MTAThread] static int Main(string[] args) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    if (args.Length < 1 || !uint.TryParse(args[0], out pid)) return 2;
    if (args.Length > 1) float.TryParse(args[1], NumberStyles.Float, CultureInfo.InvariantCulture, out known);
    try { game = Process.GetProcessById((int)pid); IntPtr open = game.Handle; } catch { return 3; }
    Say("ready");
    Thread orders = new Thread(delegate() {
      string line;
      try { while ((line = Console.In.ReadLine()) != null) { try { Obey(line); } catch (Exception e) { Say("error " + e.Message.Replace('\n', ' ')); } } } catch { }
      Pause(false);
    });
    orders.IsBackground = true; orders.Start();
    Thread pads = new Thread(WatchPad); pads.IsBackground = true; pads.Start();
    int start = Environment.TickCount;
    // Très attentif au début : le son du jeu ne doit pas avoir le temps de partir trop fort.
    while (!game.WaitForExit(Environment.TickCount - start < 60000 ? 25 : 400)) { try { FollowSound(); } catch { } }
    Thread.Sleep(300);
    foreach (KeyValuePair<IVolume, float> s in sessions.Values) try { s.Key.Set(s.Value, IntPtr.Zero); } catch { }
    Say("ended");
    return 0;
  }
}
