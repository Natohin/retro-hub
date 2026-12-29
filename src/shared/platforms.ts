import type { Platform } from './types'

const p = (
  id: string, name: string, short: string, maker: string, color: string,
  extensions: string[], sharedExtensions: string[], folders: string[], archives = true
): Platform => ({ id, name, short, maker, color, extensions, sharedExtensions, folders, archives })

/** Consoles intégrées. D'autres peuvent être ajoutées dans config/platforms/*.json. */
export const BUILTIN_PLATFORMS: Platform[] = [
  p('nes', 'Nintendo (NES)', 'NES', 'Nintendo', '#c8453b', ['nes', 'fds', 'unf', 'unif'], [], ['nes', 'famicom', 'nintendo', 'nintendoentertainmentsystem']),
  p('snes', 'Super Nintendo', 'SNES', 'Nintendo', '#8d7fd6', ['sfc', 'smc'], [], ['snes', 'supernintendo', 'superfamicom', 'sfc', 'supernes']),
  p('gb', 'Game Boy', 'GB', 'Nintendo', '#8ea65a', ['gb'], [], ['gb', 'gameboy']),
  p('gbc', 'Game Boy Color', 'GBC', 'Nintendo', '#35a7c9', ['gbc'], [], ['gbc', 'gameboycolor']),
  p('gba', 'Game Boy Advance', 'GBA', 'Nintendo', '#6b62cf', ['gba'], [], ['gba', 'gameboyadvance']),
  p('nds', 'Nintendo DS', 'DS', 'Nintendo', '#9fb0c4', ['nds'], [], ['nds', 'ds', 'nintendods']),
  p('3ds', 'Nintendo 3DS', '3DS', 'Nintendo', '#d0454c', ['3ds', '3dsx', 'cci', 'cxi'], [], ['3ds', 'n3ds', 'nintendo3ds'], false),
  p('n64', 'Nintendo 64', 'N64', 'Nintendo', '#3f9b56', ['z64', 'n64', 'v64'], [], ['n64', 'nintendo64']),
  p('gamecube', 'GameCube', 'GC', 'Nintendo', '#6f5bc4', ['gcm'], ['iso', 'rvz', 'ciso', 'gcz', 'wia'], ['gc', 'ngc', 'gamecube', 'nintendogamecube'], false),
  p('wii', 'Wii', 'Wii', 'Nintendo', '#4fb3d9', ['wbfs'], ['iso', 'rvz', 'ciso', 'gcz', 'wia', 'wad'], ['wii', 'nintendowii'], false),
  p('switch', 'Nintendo Switch', 'Switch', 'Nintendo', '#e0434b', ['nsp', 'xci', 'nro'], [], ['switch', 'nintendoswitch', 'nsw'], false),
  p('mastersystem', 'Sega Master System', 'SMS', 'Sega', '#d6493f', ['sms'], [], ['sms', 'mastersystem', 'segamastersystem']),
  p('megadrive', 'Mega Drive', 'MD', 'Sega', '#4c79c9', ['gen', 'smd'], ['bin', 'md'], ['md', 'megadrive', 'genesis', 'segamegadrive', 'segagenesis']),
  p('dreamcast', 'Dreamcast', 'DC', 'Sega', '#e08a3c', ['gdi', 'cdi'], ['chd', 'cue', 'm3u'], ['dc', 'dreamcast', 'segadreamcast'], false),
  p('ps1', 'PlayStation', 'PS1', 'Sony', '#8b95a5', [], ['cue', 'chd', 'iso', 'img', 'pbp', 'm3u'], ['ps1', 'psx', 'playstation', 'playstation1', 'sonyplaystation'], false),
  p('ps2', 'PlayStation 2', 'PS2', 'Sony', '#4169c4', [], ['iso', 'chd', 'cso', 'cue', 'm3u'], ['ps2', 'playstation2', 'sonyplaystation2'], false),
  p('psp', 'PSP', 'PSP', 'Sony', '#5d7f9e', ['cso'], ['iso', 'chd', 'pbp'], ['psp', 'playstationportable', 'sonypsp'], false),
  p('atari2600', 'Atari 2600', '2600', 'Atari', '#b8743a', ['a26'], ['bin'], ['atari', 'atari2600', '2600']),
  p('atari7800', 'Atari 7800', '7800', 'Atari', '#a85f4a', ['a78'], [], ['atari7800', '7800']),
  p('lynx', 'Atari Lynx', 'Lynx', 'Atari', '#c79a35', ['lnx'], [], ['lynx', 'atarilynx']),
  p('arcade', 'Arcade', 'ARC', 'Divers', '#d64f8c', [], [], ['arcade', 'mame', 'fbneo', 'finalburnneo', 'neogeo', 'cps1', 'cps2', 'cps3'])
]
