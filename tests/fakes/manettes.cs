// Faux lecteur de manettes pour les essais : rejoue les lignes du fichier RETROHUB_PADS_FILE, relu à chaque changement.
using System;
using System.IO;
using System.Threading;
static class Faux {
  static void Main(string[] args) {
    string file = Environment.GetEnvironmentVariable("RETROHUB_PADS_FILE"), last = null;
    string mode = args[0];
    if (mode != "liste") { Thread t = new Thread(delegate() { string l; while ((l = Console.In.ReadLine()) != null) File.AppendAllText(file + ".ordres", l + "\n"); Environment.Exit(0); }); t.IsBackground = true; t.Start(); }
    while (true) {
      string now; try { now = File.ReadAllText(file); } catch (IOException) { Thread.Sleep(20); continue; }
      if (now != last) { last = now; foreach (string line in now.Split('\n')) if (line.StartsWith(mode == "veille" ? "presentes" : "pads") || (mode == "direct" && line.StartsWith("etat"))) Console.Out.WriteLine(line); Console.Out.Flush(); }
      if (mode == "liste") return;
      Thread.Sleep(25);
    }
  }
}
