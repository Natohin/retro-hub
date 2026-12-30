// Lecture des manettes avec SDL3, la bibliothèque dont se servent aussi les émulateurs.
// manettes.exe liste [INDICE=valeur...]  : écrit la liste des manettes (« pads [...] ») puis s'arrête. Les indices sont ceux de SDL :
//                                          chaque émulateur règle SDL à sa façon, on voit donc les manettes comme lui.
// manettes.exe direct                    : suit les branchements et envoie l'état des manettes (« etat {...} »), jusqu'à la fermeture de l'entrée standard.
// manettes.exe stylet EXE vid:pid N X Y BOUTONS VITESSE [INDICE=valeur...] : le joystick déplace la souris dans la fenêtre de EXE, un bouton la clique.
//                                          X et Y : entrées « droite,gauche » et « bas,haut ». Rien ne bouge si une autre fenêtre est devant.
// manettes.exe veille                    : pendant une partie, signale les branchements sans ouvrir aucune manette (« presentes vid:pid,... »).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Manettes {
  const string Sdl = "SDL3";
  const CallingConvention C = CallingConvention.Cdecl;
  [StructLayout(LayoutKind.Sequential)] struct Guid16 { public ulong A, B; }
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_Init(uint flags);
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_Quit();
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_GetError();
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_SetHint([MarshalAs(UnmanagedType.LPStr)] string name, [MarshalAs(UnmanagedType.LPStr)] string value);
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_UpdateGamepads();
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_UpdateJoysticks();
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_PumpEvents();
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_GetJoysticks(out int count);
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_free(IntPtr memory);
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_IsGamepad(uint id);
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_OpenGamepad(uint id);
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_CloseGamepad(IntPtr pad);
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_OpenJoystick(uint id);
  [DllImport(Sdl, CallingConvention = C)] static extern void SDL_CloseJoystick(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_GetGamepadName(IntPtr pad);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetRealGamepadType(IntPtr pad);
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_GetGamepadMapping(IntPtr pad);
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_GetGamepadButton(IntPtr pad, int button);
  [DllImport(Sdl, CallingConvention = C)] static extern short SDL_GetGamepadAxis(IntPtr pad, int axis);
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_GamepadHasSensor(IntPtr pad, int sensor);
  [DllImport(Sdl, CallingConvention = C)] static extern IntPtr SDL_GetJoystickName(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern Guid16 SDL_GetJoystickGUID(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern ushort SDL_GetJoystickVendor(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern ushort SDL_GetJoystickProduct(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetJoystickPlayerIndex(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetJoystickConnectionState(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetJoystickPowerInfo(IntPtr stick, out int percent);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetNumJoystickAxes(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetNumJoystickButtons(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern int SDL_GetNumJoystickHats(IntPtr stick);
  [DllImport(Sdl, CallingConvention = C)] static extern short SDL_GetJoystickAxis(IntPtr stick, int axis);
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_GetJoystickButton(IntPtr stick, int button);
  [DllImport(Sdl, CallingConvention = C)] static extern byte SDL_GetJoystickHat(IntPtr stick, int hat);
  [DllImport(Sdl, CallingConvention = C)] [return: MarshalAs(UnmanagedType.I1)] static extern bool SDL_RumbleJoystick(IntPtr stick, ushort low, ushort high, uint ms);

  const uint Joystick = 0x200, Gamepad = 0x2000;

  class Pad {
    public uint Id; public IntPtr Handle, Stick; public bool Known; public string Last = "";
    public int Axes, Buttons, Hats;
  }
  static readonly List<Pad> pads = new List<Pad>();
  static readonly object gate = new object();

  static void Say(string line) { Console.Out.WriteLine(line); Console.Out.Flush(); }
  static string Text(IntPtr utf8) {
    if (utf8 == IntPtr.Zero) return "";
    int n = 0; while (Marshal.ReadByte(utf8, n) != 0) n++;
    byte[] data = new byte[n]; Marshal.Copy(utf8, data, 0, n);
    return Encoding.UTF8.GetString(data);
  }
  static string Quote(string text) {
    StringBuilder s = new StringBuilder("\"");
    foreach (char c in text) { if (c == '"' || c == '\\') s.Append('\\').Append(c); else if (c < 32 || c > 126) s.AppendFormat("\\u{0:x4}", (int)c); else s.Append(c); }
    return s.Append('"').ToString();
  }
  static string Hex(Guid16 g) {
    StringBuilder s = new StringBuilder();
    foreach (byte b in BitConverter.GetBytes(g.A)) s.Append(b.ToString("x2"));
    foreach (byte b in BitConverter.GetBytes(g.B)) s.Append(b.ToString("x2"));
    return s.ToString();
  }

  static uint[] Ids() {
    int count; IntPtr list = SDL_GetJoysticks(out count);
    if (list == IntPtr.Zero) return new uint[0];
    uint[] ids = new uint[count];
    for (int i = 0; i < count; i++) ids[i] = (uint)Marshal.ReadInt32(list, i * 4);
    SDL_free(list);
    return ids;
  }

  static Pad Open(uint id) {
    Pad p = new Pad(); p.Id = id;
    p.Stick = SDL_OpenJoystick(id);
    if (p.Stick == IntPtr.Zero) return null;
    if (SDL_IsGamepad(id)) p.Handle = SDL_OpenGamepad(id);
    p.Known = p.Handle != IntPtr.Zero;
    p.Axes = Math.Max(0, SDL_GetNumJoystickAxes(p.Stick)); p.Buttons = Math.Max(0, SDL_GetNumJoystickButtons(p.Stick)); p.Hats = Math.Max(0, SDL_GetNumJoystickHats(p.Stick));
    return p;
  }
  static void Close(Pad p) { if (p.Known) SDL_CloseGamepad(p.Handle); SDL_CloseJoystick(p.Stick); }

  static string Describe(Pad p) {
    string mapping = "";
    if (p.Known) { IntPtr m = SDL_GetGamepadMapping(p.Handle); mapping = Text(m); if (m != IntPtr.Zero) SDL_free(m); }
    int percent; SDL_GetJoystickPowerInfo(p.Stick, out percent);
    return string.Format(CultureInfo.InvariantCulture,
      "{{\"id\":{0},\"name\":{1},\"guid\":\"{2}\",\"vid\":{3},\"pid\":{4},\"type\":{5},\"known\":{6},\"mapping\":{7},\"player\":{8},\"wireless\":{9},\"battery\":{10},\"motion\":{11},\"axes\":{12},\"buttons\":{13},\"hats\":{14},\"winmm\":{15}}}",
      p.Id, Quote(Text(p.Known ? SDL_GetGamepadName(p.Handle) : SDL_GetJoystickName(p.Stick))), Hex(SDL_GetJoystickGUID(p.Stick)), SDL_GetJoystickVendor(p.Stick), SDL_GetJoystickProduct(p.Stick),
      p.Known ? SDL_GetRealGamepadType(p.Handle) : 0, p.Known ? "true" : "false", Quote(mapping), SDL_GetJoystickPlayerIndex(p.Stick), SDL_GetJoystickConnectionState(p.Stick) == 2 ? "true" : "false", percent,
      p.Known && SDL_GamepadHasSensor(p.Handle, 1) && SDL_GamepadHasSensor(p.Handle, 2) ? "true" : "false", p.Axes, p.Buttons, p.Hats, OldNumber(p));
  }

  /// Numéro de la manette dans l'ancienne interface de Windows, la seule que lit Snes9x. -1 : elle n'y est pas.
  [DllImport("winmm")] static extern uint joyGetDevCapsW(IntPtr id, byte[] caps, uint size);
  [DllImport("winmm")] static extern uint joyGetPosEx(uint id, uint[] info);
  static int OldNumber(Pad p) {
    int vid = SDL_GetJoystickVendor(p.Stick), pid = SDL_GetJoystickProduct(p.Stick), skip = 0;
    foreach (Pad other in pads) { if (other == p) break; if (SDL_GetJoystickVendor(other.Stick) == vid && SDL_GetJoystickProduct(other.Stick) == pid) skip++; }
    for (uint i = 0; i < 16; i++) {
      byte[] caps = new byte[728]; uint[] info = new uint[13]; info[0] = 52; info[1] = 255;
      if (joyGetDevCapsW((IntPtr)i, caps, 728) != 0 || BitConverter.ToUInt16(caps, 0) != vid || BitConverter.ToUInt16(caps, 2) != pid || joyGetPosEx(i, info) != 0) continue;
      if (skip-- == 0) return (int)i;
    }
    return -1;
  }
  static void SayPads() {
    List<string> parts = new List<string>();
    foreach (Pad p in pads) parts.Add(Describe(p));
    Say("pads [" + string.Join(",", parts.ToArray()) + "]");
  }

  /// Boutons par position (masque) et axes de la manette reconnue, puis valeurs brutes : seules disponibles si elle est inconnue de SDL.
  static string State(Pad p) {
    StringBuilder s = new StringBuilder();
    uint mask = 0;
    if (p.Known) for (int b = 0; b < 26; b++) if (SDL_GetGamepadButton(p.Handle, b)) mask |= 1u << b;
    s.AppendFormat("{{\"id\":{0},\"b\":{1},\"a\":[", p.Id, mask);
    if (p.Known) for (int a = 0; a < 6; a++) s.Append(a == 0 ? "" : ",").Append(SDL_GetGamepadAxis(p.Handle, a));
    s.Append("],\"rb\":[");
    bool first = true;
    for (int b = 0; b < p.Buttons; b++) if (SDL_GetJoystickButton(p.Stick, b)) { s.Append(first ? "" : ",").Append(b); first = false; }
    s.Append("],\"ra\":[");
    for (int a = 0; a < p.Axes; a++) s.Append(a == 0 ? "" : ",").Append(SDL_GetJoystickAxis(p.Stick, a));
    s.Append("],\"rh\":[");
    for (int h = 0; h < p.Hats; h++) s.Append(h == 0 ? "" : ",").Append(SDL_GetJoystickHat(p.Stick, h));
    return s.Append("]}").ToString();
  }

  static bool Refresh() {
    uint[] ids = Ids();
    bool changed = false;
    for (int i = pads.Count - 1; i >= 0; i--) if (Array.IndexOf(ids, pads[i].Id) < 0) { Close(pads[i]); pads.RemoveAt(i); changed = true; }
    foreach (uint id in ids) {
      if (pads.Exists(delegate(Pad p) { return p.Id == id; })) continue;
      Pad opened = Open(id);
      if (opened != null) { pads.Add(opened); changed = true; }
    }
    return changed;
  }

  static int Live() {
    Thread input = new Thread(delegate() {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        string[] words = line.Split(' ');
        uint id;
        if (words[0] == "vibre" && words.Length == 2 && uint.TryParse(words[1], out id))
          lock (gate) foreach (Pad p in pads) if (p.Id == id) SDL_RumbleJoystick(p.Stick, 0x9000, 0x9000, 350);
      }
      Environment.Exit(0);
    });
    input.IsBackground = true; input.Start();
    bool first = true;
    int turn = 0;
    while (true) {
      lock (gate) {
        SDL_PumpEvents(); SDL_UpdateGamepads(); SDL_UpdateJoysticks();
        if (turn++ % 12 == 0 && (Refresh() || first)) { SayPads(); first = false; }
        foreach (Pad p in pads) { string now = State(p); if (now != p.Last) { p.Last = now; Say("etat " + now); } }
      }
      Thread.Sleep(16);
    }
  }

  // ─── Veille : liste de Windows, sans toucher aux manettes ───
  [StructLayout(LayoutKind.Sequential)] struct RawDevice { public IntPtr Handle; public uint Type; }
  [StructLayout(LayoutKind.Sequential)] struct RawInfo { public uint Size, Type, Vendor, Product, Version; public ushort Page, Usage; uint a, b; }
  [DllImport("user32")] static extern uint GetRawInputDeviceList([Out] RawDevice[] list, ref uint count, uint size);
  [DllImport("user32")] static extern uint GetRawInputDeviceInfoW(IntPtr device, uint command, ref RawInfo info, ref uint size);
  static string Present() {
    uint count = 0, size = (uint)Marshal.SizeOf(typeof(RawDevice));
    GetRawInputDeviceList(null, ref count, size);
    if (count == 0) return "";
    RawDevice[] list = new RawDevice[count];
    uint got = GetRawInputDeviceList(list, ref count, size);
    if (got == uint.MaxValue) return null;
    List<string> found = new List<string>();
    for (int i = 0; i < got; i++) {
      if (list[i].Type != 2) continue;
      RawInfo info = new RawInfo(); info.Size = (uint)Marshal.SizeOf(typeof(RawInfo)); uint n = info.Size;
      // Page 1, usages 4 et 5 : manche et manette de jeu.
      if (GetRawInputDeviceInfoW(list[i].Handle, 0x2000000b, ref info, ref n) == uint.MaxValue || info.Page != 1 || (info.Usage != 4 && info.Usage != 5)) continue;
      found.Add(info.Vendor.ToString("x4") + ":" + info.Product.ToString("x4"));
    }
    found.Sort();
    return string.Join(",", found.ToArray());
  }
  static int Watch() {
    Thread input = new Thread(delegate() { while (Console.In.ReadLine() != null) { } Environment.Exit(0); });
    input.IsBackground = true; input.Start();
    string last = null;
    while (true) {
      string now = Present();
      if (now != null && now != last) { last = now; Say("presentes " + now); }
      Thread.Sleep(700);
    }
  }

  // ─── Stylet ───
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32")] static extern bool GetClientRect(IntPtr window, out Rect rect);
  [DllImport("user32")] static extern bool ClientToScreen(IntPtr window, ref Point point);
  [DllImport("user32")] static extern bool GetCursorPos(out Point point);
  [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32")] static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref uint size);

  static uint lastPid; static bool lastMine;
  static bool Mine(IntPtr window, string exe) {
    uint pid; if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0) return false;
    if (pid == lastPid) return lastMine;
    IntPtr process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return false;
    StringBuilder name = new StringBuilder(1024); uint size = 1024;
    bool read = QueryFullProcessImageNameW(process, 0, name, ref size);
    CloseHandle(process);
    lastPid = pid; lastMine = read && string.Equals(name.ToString(), exe, StringComparison.OrdinalIgnoreCase);
    return lastMine;
  }
  static readonly string[] Buttons = { "south", "east", "west", "north", "back", "guide", "start", "l3", "r3", "lb", "rb", "up", "down", "left", "right", "misc1", "paddle1", "paddle2", "paddle3", "paddle4", "touchpad" };
  static readonly string[] Axes = { "lx", "ly", "rx", "ry", "lt", "rt" };
  static double Half(short value, bool negative) { return Math.Max(0, (negative ? -(double)value : value) / 32767.0); }
  /// Force d'une entrée, de 0 à 1 : même vocabulaire que src/shared/pads.ts.
  static double Strength(Pad p, string input) {
    int button = Array.IndexOf(Buttons, input);
    if (button >= 0) return p.Known && SDL_GetGamepadButton(p.Handle, button) ? 1 : 0;
    if (input.Length < 2) return 0;
    int axis = Array.IndexOf(Axes, input.Substring(0, 2));
    if (axis >= 0) return p.Known ? Half(SDL_GetGamepadAxis(p.Handle, axis), input.EndsWith("-")) : 0;
    char last = input[input.Length - 1];
    int n; if (!int.TryParse(input.Substring(1).TrimEnd('+', '-', 'n', 'e', 's', 'w'), out n)) return 0;
    if (input[0] == 'b') return SDL_GetJoystickButton(p.Stick, n) ? 1 : 0;
    if (input[0] == 'a') return Half(SDL_GetJoystickAxis(p.Stick, n), last == '-');
    if (input[0] == 'h') return (SDL_GetJoystickHat(p.Stick, n) & (last == 'n' ? 1 : last == 'e' ? 2 : last == 's' ? 4 : 8)) != 0 ? 1 : 0;
    return 0;
  }
  static int Stylus(string[] args) {
    string exe = args[1], key = args[2]; int index = int.Parse(args[3], CultureInfo.InvariantCulture);
    string[] x = args[4].Split(','), y = args[5].Split(','), press = args[6].Split(',');
    double speed = double.Parse(args[7], CultureInfo.InvariantCulture) / 100, px = 0, py = 0;
    bool down = false; object end = new object();
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    Action release = delegate { lock (end) { if (down) { mouse_event(4, 0, 0, 0, UIntPtr.Zero); down = false; } } };
    Thread input = new Thread(delegate() { while (Console.In.ReadLine() != null) { } release(); Environment.Exit(0); });
    input.IsBackground = true; input.Start();
    int turn = 0; bool wasDown = true; Point put = new Point(); bool moving = false;
    System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew(); double before = 0;
    while (true) {
      double now = clock.Elapsed.TotalSeconds, step = Math.Min(0.05, now - before); before = now;
      SDL_PumpEvents(); SDL_UpdateGamepads(); SDL_UpdateJoysticks();
      if (turn++ % 100 == 0) Refresh();
      Pad pad = null; int seen = 0;
      foreach (Pad p in pads) {
        ushort vid = SDL_GetJoystickVendor(p.Stick);
        string own = vid != 0 ? vid.ToString("x4") + ":" + SDL_GetJoystickProduct(p.Stick).ToString("x4") : Hex(SDL_GetJoystickGUID(p.Stick)).Substring(8);
        if (own == key) { pad = p; if (seen++ == index) break; }
      }
      IntPtr window = GetForegroundWindow(); Rect r;
      if (pad == null || !Mine(window, exe) || !GetClientRect(window, out r) || r.Right < 40 || r.Bottom < 40) { release(); wasDown = true; moving = false; Thread.Sleep(30); continue; }
      double dx = Strength(pad, x[0]) - Strength(pad, x[1]), dy = Strength(pad, y[0]) - Strength(pad, y[1]), force = Math.Min(1, Math.Sqrt(dx * dx + dy * dy));
      Point corner = new Point(); ClientToScreen(window, ref corner);
      bool wants = false; foreach (string b in press) if (Strength(pad, b) > 0.5) wants = true;
      if (force > 0.18) {
        Point at; GetCursorPos(out at);
        // La souris a bougé d'elle-même, ou commence ici : on repart de sa vraie place, ou du milieu de l'écran tactile.
        if (!moving || Math.Abs(at.X - put.X) > 2 || Math.Abs(at.Y - put.Y) > 2) {
          bool inside = at.X >= corner.X && at.Y >= corner.Y && at.X < corner.X + r.Right && at.Y < corner.Y + r.Bottom;
          px = inside ? at.X : corner.X + r.Right * 0.5; py = inside ? at.Y : corner.Y + r.Bottom * 0.75;
        }
        // Précis quand on pousse peu, rapide à fond.
        double push = (force - 0.18) / 0.82, pace = push * push * Math.Min(r.Right, r.Bottom) * 1.6 * speed * step / force;
        px = Math.Max(corner.X, Math.Min(corner.X + r.Right - 1, px + dx * pace)); py = Math.Max(corner.Y, Math.Min(corner.Y + r.Bottom - 1, py + dy * pace));
        put.X = (int)Math.Round(px); put.Y = (int)Math.Round(py); SetCursorPos(put.X, put.Y); moving = true;
      } else moving = false;
      if (wants && !wasDown) {
        Point at; GetCursorPos(out at);
        if (at.X < corner.X || at.Y < corner.Y || at.X >= corner.X + r.Right || at.Y >= corner.Y + r.Bottom) SetCursorPos(corner.X + r.Right / 2, corner.Y + r.Bottom * 3 / 4);
        lock (end) { mouse_event(2, 0, 0, 0, UIntPtr.Zero); down = true; }
      }
      if (!wants) release();
      wasDown = wants;
      Thread.Sleep(6);
    }
  }

  static int Main(string[] args) {
    string mode = args.Length > 0 ? args[0] : "";
    if (mode == "veille") return Watch();
    if (mode != "liste" && mode != "direct" && (mode != "stylet" || args.Length < 8)) return 2;
    try {
      SDL_SetHint("SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", "1");
      SDL_SetHint("SDL_JOYSTICK_THREAD", "1");
      SDL_SetHint("SDL_NO_SIGNAL_HANDLERS", "1");
      for (int i = mode == "stylet" ? 8 : 1; i < args.Length; i++) { int at = args[i].IndexOf('='); if (at > 0) SDL_SetHint(args[i].Substring(0, at), args[i].Substring(at + 1)); }
      if (!SDL_Init(Joystick | Gamepad)) { Say("erreur " + Text(SDL_GetError())); return 1; }
    } catch (DllNotFoundException) { Say("erreur SDL3.dll est absent"); return 1; }
    if (mode == "direct") return Live();
    if (mode == "stylet") return Stylus(args);
    // Les manettes sans fil et les Joy-Con réunis n'apparaissent pas toujours au premier tour.
    for (int i = 0; i < 12; i++) { SDL_PumpEvents(); SDL_UpdateGamepads(); SDL_UpdateJoysticks(); Refresh(); Thread.Sleep(25); }
    SayPads();
    foreach (Pad p in pads) Close(p);
    SDL_Quit();
    return 0;
  }
}
