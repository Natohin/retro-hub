export function put(path: string, data?: string | Buffer): string
export function nes(): Buffer
export function megadrive(): Buffer
export function gameboy(cgb: number): Buffer
export function gamecube(): Buffer
export function wii(): Buffer
export function iso(options?: { system?: string; cnf?: string; raw?: boolean }): Buffer
export function zip(name: string): Buffer
export function n3ds(options?: { titleId?: bigint; encrypted?: boolean }): Buffer
