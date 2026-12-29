import type { EmulatorPreset } from './types'

/** Modèles intégrés. D'autres peuvent être ajoutés dans config/emulators/*.json. */
export const BUILTIN_PRESETS: EmulatorPreset[] = [
  {
    id: 'retroarch', name: 'RetroArch', executables: ['^retroarch\\.exe$'], args: '-L {core} {rom}',
    platforms: ['nes', 'snes', 'gb', 'gbc', 'gba', 'nds', 'n64', 'mastersystem', 'megadrive', 'dreamcast', 'ps1', 'psp', 'atari2600', 'atari7800', 'lynx', 'arcade']
  },
  { id: 'mesen', name: 'Mesen', executables: ['^mesen.*\\.exe$'], args: '{rom}', platforms: ['nes', 'snes', 'gb', 'gbc', 'gba', 'mastersystem'] },
  { id: 'snes9x', name: 'Snes9x', executables: ['^snes9x.*\\.exe$'], args: '{rom}', platforms: ['snes'] },
  { id: 'mgba', name: 'mGBA', executables: ['^mgba(-qt)?\\.exe$'], args: '{rom}', platforms: ['gba', 'gb', 'gbc'] },
  { id: 'melonds', name: 'melonDS', executables: ['^melonds\\.exe$'], args: '{rom}', platforms: ['nds'] },
  { id: 'desmume', name: 'DeSmuME', executables: ['^desmume.*\\.exe$'], args: '{rom}', platforms: ['nds'] },
  { id: 'azahar', name: 'Azahar', executables: ['^azahar\\.exe$'], args: '{rom}', platforms: ['3ds'] },
  { id: 'lime3ds', name: 'Lime3DS', executables: ['^lime3ds(-gui)?\\.exe$'], args: '{rom}', platforms: ['3ds'] },
  { id: 'citra', name: 'Citra', executables: ['^citra-qt\\.exe$'], args: '{rom}', platforms: ['3ds'] },
  { id: 'nogba', name: 'No$GBA', executables: ['^no\\$gba\\.exe$'], args: '{rom}', platforms: ['gba', 'nds'] },
  { id: 'eden', name: 'Eden', executables: ['^eden\\.exe$'], args: '{rom}', platforms: ['switch'] },
  { id: 'project64', name: 'Project64', executables: ['^project64.*\\.exe$'], args: '{rom}', platforms: ['n64'] },
  { id: 'dolphin', name: 'Dolphin', executables: ['^dolphin\\.exe$'], args: '-b -e {rom}', platforms: ['gamecube', 'wii'] },
  { id: 'fusion', name: 'Kega Fusion', executables: ['^fusion\\.exe$'], args: '{rom}', platforms: ['megadrive', 'mastersystem'] },
  { id: 'flycast', name: 'Flycast', executables: ['^flycast\\.exe$'], args: '{rom}', platforms: ['dreamcast'] },
  { id: 'redream', name: 'redream', executables: ['^redream\\.exe$'], args: '{rom}', platforms: ['dreamcast'] },
  { id: 'duckstation', name: 'DuckStation', executables: ['^duckstation-qt.*\\.exe$'], args: '-batch -- {rom}', platforms: ['ps1'] },
  { id: 'pcsx2', name: 'PCSX2', executables: ['^pcsx2-qt.*\\.exe$'], args: '-batch -- {rom}', platforms: ['ps2'] },
  { id: 'ppsspp', name: 'PPSSPP', executables: ['^ppssppwindows(64)?\\.exe$'], args: '{rom}', platforms: ['psp'] },
  { id: 'stella', name: 'Stella', executables: ['^stella\\.exe$'], args: '{rom}', platforms: ['atari2600'] },
  { id: 'mame', name: 'MAME', executables: ['^mame(64)?\\.exe$'], args: '{romName} -rompath {romDir}', platforms: ['arcade'] }
]
