import type { KeyStyle } from './keys'
import type { Common, LiveAction, PresetId, TuningGroup, TuningOption, Values } from './tuning'

/**
 * Pilotes : ce que RETRO HUB sait régler, émulateur par émulateur.
 * Les valeurs viennent du code source de chaque émulateur. Pour en ajouter un, ajoutez une entrée à DRIVERS.
 */
export interface TuningDriver {
  id: string
  /** Emplacements possibles de chaque fichier ; le premier dont le témoin existe est retenu. */
  files: Record<string, { path: string; when: string }[]>
  /** Forme des lignes du fichier. */
  style: 'compact' | 'spaced' | 'nocash' | 'json'
  /** Façon d'écrire une touche, par fichier et section. */
  keyStyle: KeyStyle
  /** Qt garde « clé\default » à côté de chaque clé : vrai, il ignore la valeur. */
  qt?: boolean
  /** L'émulateur n'écrit que ce qui diffère de l'origine : une ligne absente est normale. */
  sparse?: boolean
  options: TuningOption[]
  presets: Record<Exclude<PresetId, 'none'>, Values>
  volume: { file: string; section: string; key: string; fallback: string; full: string; level: (raw: string) => number; raw: (level: number) => string } | null
  /** Raccourci de plein écran. */
  fullscreenKeys: LiveAction | null
  live: LiveAction[]
  /**
   * Touches posées pour la durée d'une partie, seulement si l'utilisateur n'en a pas d'utilisable.
   * « builtin » : sans ligne dans le fichier, l'émulateur a déjà sa propre touche.
   */
  hotkeys?: { file: string; section: string; key: string; value: string; builtin?: true }[]
  /** Réglages par jeu de l'émulateur lui-même : « {id} » est le numéro du jeu. */
  perGame?: { path: string; when: string }[]
  notes: string[]
  /** L'émulateur doit créer lui-même son fichier : le commencer à sa place sauterait son assistant de premier démarrage. */
  firstRun?: true
  /** Version plus récente, aux fichiers différents : reconnue à un texte que seul son programme contient. */
  newer?: { marker: string; driver: TuningDriver; /** Où la nouvelle version range une ancienne ligne quand elle reprend le fichier. */ moved(key: string, value: string | null): { section: string; key: string; value: string | null } }
}

type Extra = Partial<Pick<TuningOption, 'hint' | 'quick' | 'unit' | 'step' | 'common' | 'args' | 'on' | 'off'>>
/** Fabrique d'options pour un fichier donné. */
const from = (file: string, [on, off]: [string, string]) => {
  const make = (group: TuningGroup, path: string, label: string, fallback: string, rest: Partial<TuningOption>): TuningOption => {
    const cut = path.indexOf('/')
    return { id: `${file}:${path}`, group, label, fallback, file, section: path.slice(0, cut), key: path.slice(cut + 1), kind: 'switch', ...rest }
  }
  return {
    flag: (group: TuningGroup, path: string, label: string, fallback: boolean, extra: Extra = {}) => make(group, path, label, fallback ? on : off, { on, off, ...extra }),
    pick: (group: TuningGroup, path: string, label: string, fallback: string, choices: [string, string][], extra: Extra = {}) => make(group, path, label, fallback, { kind: 'choice', choices, ...extra }),
    slide: (group: TuningGroup, path: string, label: string, fallback: string, min: number, max: number, extra: Extra = {}) => make(group, path, label, fallback, { kind: 'range', min, max, step: 1, ...extra }),
    key: (path: string, label: string, fallback = '') => make('controls', path, label, fallback, { kind: 'key' })
  }
}
const count = (names: string[], start = 0): [string, string][] => names.map((name, i) => [String(i + start), name])
const times = (from_: number, to: number, base: string): [string, string][] => Array.from({ length: to - from_ + 1 }, (_, i) => [String(from_ + i), from_ + i === 1 ? `Native (${base})` : `${from_ + i} fois la native`])
const FULLSCREEN: Extra & { common: Common } = { common: 'fullscreen', quick: true }
const VSYNC: Extra & { common: Common } = { common: 'vsync', quick: true, hint: 'Évite les déchirures de l’image.' }
const argument = (args: string[]): TuningOption => ({ id: '@fullscreen', label: 'Plein écran', group: 'display', kind: 'switch', file: null, section: '', key: '', fallback: '0', on: '1', off: '0', args, ...FULLSCREEN })
const shortcut = (name: string, keys: string) => ({ keys, from: { file: 'main', section: 'UI', key: `Shortcuts\\Main%20Window\\${name}\\KeySeq` } })
const clamp = (n: number): number => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1))
const linear = (max: number) => ({ full: String(max), level: (raw: string) => clamp(Number(raw) / max), raw: (level: number) => String(Math.round(clamp(level) * max)) })

const cfg = from('main', ['true', 'false'])
const lime: TuningDriver = {
  id: 'lime3ds', style: 'compact', keyStyle: 'qt-param', qt: true,
  files: { main: [{ path: '{exe}/user/config/qt-config.ini', when: '{exe}/user' }, { path: '{appdata}/Lime3DS/config/qt-config.ini', when: '' }] },
  perGame: [{ path: '{exe}/user/config/custom/{id}.ini', when: '{exe}/user' }, { path: '{appdata}/Lime3DS/config/custom/{id}.ini', when: '' }],
  volume: { file: 'main', section: 'Audio', key: 'volume', fallback: '1', full: '1', level: (raw) => clamp(Number(raw)) ** 3, raw: (level) => String(Math.round(Math.cbrt(clamp(level)) * 1000) / 1000) },
  options: [
    cfg.pick('graphics', 'Renderer/resolution_factor', 'Résolution interne', '1', [['0', 'Selon la fenêtre'], ...times(1, 10, '400 × 240')], { quick: true, hint: 'Plus elle est haute, plus l’image est nette et plus la carte graphique travaille.' }),
    cfg.pick('graphics', 'Renderer/graphics_api', 'Moteur de rendu', '2', count(['Logiciel (très lent)', 'OpenGL', 'Vulkan'])),
    cfg.pick('graphics', 'Renderer/texture_filter', 'Filtre de textures', '0', count(['Aucun', 'Anime4K', 'Bicubique', 'ScaleForce', 'xBRZ', 'MMPX']), { quick: true }),
    cfg.pick('graphics', 'Renderer/texture_sampling', 'Lissage des textures', '0', count(['Selon le jeu', 'Pixels nets', 'Linéaire'])),
    cfg.flag('graphics', 'Renderer/use_vsync_new', 'Synchronisation verticale', true, VSYNC),
    cfg.flag('graphics', 'Layout/filter_mode', 'Lisser l’image agrandie', true),
    cfg.flag('graphics', 'Renderer/shaders_accurate_mul', 'Shaders précis', true, { hint: 'Corrige certains défauts d’affichage, un peu plus lent.' }),
    cfg.flag('graphics', 'Utility/custom_textures', 'Textures personnalisées', false, { hint: 'Utilise les textures placées dans le dossier « load » de l’émulateur.' }),
    cfg.flag('graphics', 'Utility/preload_textures', 'Précharger ces textures', false),
    cfg.slide('performance', 'Renderer/frame_limit', 'Limite de vitesse', '100', 0, 400, { quick: true, unit: ' %', step: 5, hint: '100 % est la vitesse normale, 0 enlève la limite.' }),
    cfg.flag('performance', 'Renderer/use_hw_shader', 'Shaders sur la carte graphique', true),
    cfg.flag('performance', 'Renderer/use_disk_shader_cache', 'Garder les shaders sur le disque', true, { hint: 'Moins de saccades aux parties suivantes.' }),
    cfg.flag('performance', 'Renderer/async_shader_compilation', 'Compiler les shaders en arrière-plan', false, { hint: 'Moins de saccades, mais des éléments peuvent apparaître en retard.' }),
    cfg.flag('performance', 'Renderer/async_presentation', 'Affichage en parallèle', true),
    cfg.flag('performance', 'Core/use_cpu_jit', 'Processeur accéléré (JIT)', true),
    cfg.slide('performance', 'Core/cpu_clock_percentage', 'Fréquence du processeur émulé', '100', 5, 400, { unit: ' %', step: 5 }),
    cfg.flag('performance', 'System/is_new_3ds', 'Mode New 3DS', true),
    cfg.pick('audio', 'Audio/audio_emulation', 'Émulation du son', '0', count(['Rapide (HLE)', 'Précise (LLE)', 'Précise, plusieurs cœurs'])),
    cfg.flag('audio', 'Audio/enable_audio_stretching', 'Étirer le son en cas de ralentissement', true),
    cfg.flag('audio', 'Audio/enable_realtime_audio', 'Son en temps réel', false),
    cfg.pick('audio', 'Audio/output_type', 'Sortie audio', '0', [['0', 'Automatique'], ['1', 'Aucune'], ['2', 'Cubeb'], ['3', 'OpenAL'], ['4', 'SDL2']]),
    cfg.flag('audio', 'UI/muteWhenInBackground', 'Couper le son en arrière-plan', false),
    cfg.flag('display', 'UI/fullscreen', 'Plein écran', false, FULLSCREEN),
    cfg.pick('display', 'Layout/layout_option', 'Disposition des écrans', '0', count(['L’un au-dessus de l’autre', 'Un seul écran', 'Un grand, un petit', 'Côte à côte', 'Deux fenêtres', 'Hybride', 'Personnalisée']), { quick: true }),
    cfg.flag('display', 'Layout/swap_screen', 'Inverser les deux écrans', false),
    cfg.flag('display', 'Layout/upright_screen', 'Tourner les écrans', false),
    cfg.pick('display', 'Layout/render_3d', 'Relief 3D', '0', count(['Désactivé', 'Côte à côte', 'Côte à côte inversé', 'Anaglyphe', 'Entrelacé', 'Entrelacé inversé', 'Casque Cardboard'])),
    cfg.slide('display', 'Layout/factor_3d', 'Force du relief', '0', 0, 100, { unit: ' %' }),
    cfg.flag('display', 'UI/showStatusBar', 'Barre d’état', true),
    cfg.flag('display', 'UI/hideInactiveMouse', 'Cacher la souris immobile', false),
    ...([['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y'], ['up', 'Croix : haut'], ['down', 'Croix : bas'], ['left', 'Croix : gauche'], ['right', 'Croix : droite'], ['l', 'L'], ['r', 'R'], ['zl', 'ZL'], ['zr', 'ZR'], ['start', 'Start'], ['select', 'Select'], ['home', 'Home']] as const)
      .map(([k, label]) => cfg.key(`Controls/profiles\\{profile}\\button_${k}`, label)),
    cfg.pick('advanced', 'System/region_value', 'Région de la console', '-1', [['-1', 'Automatique'], ['0', 'Japon'], ['1', 'Amérique'], ['2', 'Europe'], ['3', 'Australie'], ['4', 'Chine'], ['5', 'Corée'], ['6', 'Taïwan']]),
    cfg.flag('advanced', 'Renderer/spirv_shader_gen', 'Shaders SPIR-V', true),
    cfg.flag('advanced', 'Renderer/use_shader_jit', 'Shaders accélérés par le processeur', true),
    cfg.flag('advanced', 'UI/pauseWhenInBackground', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' }),
    cfg.flag('advanced', 'UI/confirmClose', 'Demander confirmation avant de fermer', true),
    cfg.flag('advanced', 'UI/enable_discord_presence', 'Afficher le jeu sur Discord', true)
  ],
  presets: {
    performance: { 'main:Renderer/resolution_factor': '1', 'main:Renderer/texture_filter': '0', 'main:Renderer/async_shader_compilation': 'true', 'main:Renderer/use_vsync_new': 'false', 'main:Renderer/shaders_accurate_mul': 'false' },
    balanced: { 'main:Renderer/resolution_factor': '3', 'main:Renderer/texture_filter': '0', 'main:Renderer/async_shader_compilation': 'false', 'main:Renderer/use_vsync_new': 'true', 'main:Renderer/shaders_accurate_mul': 'true' },
    quality: { 'main:Renderer/resolution_factor': '6', 'main:Renderer/texture_filter': '4', 'main:Renderer/async_shader_compilation': 'false', 'main:Renderer/use_vsync_new': 'true', 'main:Renderer/shaders_accurate_mul': 'true' }
  },
  fullscreenKeys: { id: 'fullscreen', touches: ['UI/fullscreen'], label: 'Plein écran', ...shortcut('Fullscreen', 'F11') },
  live: [
    { id: 'layout', touches: ['Layout/layout_option'], label: 'Changer la disposition des écrans', ...shortcut('Toggle%20Screen%20Layout', 'F10') },
    { id: 'swap', touches: ['Layout/swap_screen'], label: 'Inverser les écrans', ...shortcut('Swap%20Screens', 'F9') },
    { id: 'speed', touches: ['Renderer/frame_limit'], label: 'Activer ou enlever la limite de vitesse', ...shortcut('Toggle%20Per-Game%20Speed', 'Ctrl+Z') },
    { id: 'relief', touches: ['Layout/render_3d'], label: 'Relief 3D', ...shortcut('Toggle%203D', 'Ctrl+3') },
    { id: 'textures', touches: ['Utility/custom_textures'], label: 'Textures personnalisées', ...shortcut('Toggle%20Custom%20Textures', 'F7') }
  ],
  notes: []
}

const eden: TuningDriver = {
  id: 'eden', style: 'compact', keyStyle: 'qt-param', qt: true,
  files: { main: [{ path: '{exe}/user/config/qt-config.ini', when: '{exe}/user' }, { path: '{appdata}/eden/config/qt-config.ini', when: '' }] },
  perGame: [{ path: '{exe}/user/config/custom/{id}.ini', when: '{exe}/user' }, { path: '{appdata}/eden/config/custom/{id}.ini', when: '' }],
  volume: { file: 'main', section: 'Audio', key: 'volume', fallback: '100', ...linear(100) },
  options: [
    cfg.pick('graphics', 'Renderer/resolution_setup', 'Résolution', '3', count(['Un quart', 'La moitié', 'Trois quarts', 'Normale (720p / 1080p)', '1,25 fois', '1,5 fois', '2 fois (1440p / 4K)', '3 fois', '4 fois', '5 fois', '6 fois', '7 fois', '8 fois']), { quick: true, hint: 'Première valeur en mode portable, seconde en mode téléviseur.' }),
    cfg.pick('graphics', 'Renderer/backend', 'Moteur de rendu', '1', [['1', 'Vulkan'], ['0', 'OpenGL (GLSL)'], ['3', 'OpenGL (GLASM)'], ['4', 'OpenGL (SPIR-V)']]),
    cfg.pick('graphics', 'Renderer/scaling_filter', 'Filtre de mise à l’échelle', '1', [['0', 'Pixels nets'], ['1', 'Bilinéaire'], ['2', 'Bicubique'], ['3', 'Gaussien'], ['4', 'Lanczos'], ['5', 'ScaleForce'], ['6', 'AMD FSR'], ['7', 'Par surface'], ['12', 'MMPX']], { quick: true }),
    cfg.slide('graphics', 'Renderer/fsr_sharpening_slider', 'Netteté FSR', '25', 0, 200, { unit: ' %' }),
    cfg.pick('graphics', 'Renderer/anti_aliasing', 'Anticrénelage', '0', count(['Aucun', 'FXAA', 'SMAA']), { quick: true }),
    cfg.pick('graphics', 'Renderer/max_anisotropy', 'Filtrage anisotrope', '0', [['0', 'Automatique'], ['1', 'Par défaut'], ['2', '2 fois'], ['3', '4 fois'], ['4', '8 fois'], ['5', '16 fois']]),
    cfg.pick('graphics', 'Renderer/use_vsync', 'Synchronisation verticale', '2', [['0', 'Désactivée'], ['1', 'Mailbox (sans déchirure, rapide)'], ['2', 'Activée (FIFO)'], ['3', 'Souple (FIFO Relaxed)']], { ...VSYNC, on: '2', off: '0' }),
    cfg.pick('graphics', 'Renderer/gpu_accuracy', 'Précision graphique', '0', count(['Basse (rapide)', 'Moyenne', 'Haute (lente)'])),
    cfg.flag('performance', 'Core/use_speed_limit', 'Limiter la vitesse', true, { quick: true }),
    cfg.slide('performance', 'Core/speed_limit', 'Limite de vitesse', '100', 10, 400, { unit: ' %', step: 5, quick: true, hint: '100 % est la vitesse normale.' }),
    cfg.flag('performance', 'Core/use_multi_core', 'Utiliser plusieurs cœurs', true),
    cfg.flag('performance', 'Renderer/use_asynchronous_gpu_emulation', 'Carte graphique émulée en parallèle', true),
    cfg.flag('performance', 'Renderer/use_asynchronous_shaders', 'Compiler les shaders en arrière-plan', false, { hint: 'Moins de saccades, mais des éléments peuvent apparaître en retard.' }),
    cfg.flag('performance', 'Renderer/use_disk_shader_cache', 'Garder les shaders sur le disque', true),
    cfg.pick('performance', 'Renderer/fast_gpu_time', 'Accélération graphique', '1', count(['Normale', 'Moyenne', 'Forte'])),
    cfg.pick('performance', 'Cpu/fast_cpu_time', 'Accélération du processeur', '0', count(['Aucune', 'Boost', 'Rapide'])),
    cfg.pick('performance', 'Cpu/cpu_accuracy', 'Précision du processeur', '0', count(['Automatique', 'Précise', 'Rapide, moins sûre'])),
    cfg.pick('performance', 'Renderer/frame_pacing_mode', 'Régularité des images', '0', count(['Automatique', '30 images/s', '60 images/s', '90 images/s', '120 images/s'])),
    cfg.pick('performance', 'Core/memory_layout_mode', 'Mémoire de la console', '0', count(['4 Go', '6 Go', '8 Go', '10 Go', '12 Go'])),
    cfg.pick('audio', 'Audio/output_engine', 'Sortie audio', '0', count(['Automatique', 'Cubeb', 'SDL2', 'Aucune'])),
    cfg.pick('audio', 'System/sound_index', 'Mode sonore', '1', count(['Mono', 'Stéréo', 'Surround'])),
    cfg.flag('audio', 'Audio/audio_muted', 'Couper le son dans l’émulateur', false),
    cfg.flag('audio', 'Audio/muteWhenInBackground', 'Couper le son en arrière-plan', false),
    cfg.flag('display', 'UI/fullscreen', 'Plein écran', false, FULLSCREEN),
    cfg.pick('display', 'Renderer/fullscreen_mode', 'Type de plein écran', '0', count(['Fenêtre sans bordure', 'Exclusif']), { hint: 'Le menu pendant la partie s’affiche mieux sans bordure.' }),
    cfg.pick('display', 'Renderer/aspect_ratio', 'Format de l’image', '0', count(['16:9', '4:3', '21:9', '16:10', 'Étiré'])),
    cfg.pick('display', 'System/use_docked_mode', 'Mode de la console', '1', [['1', 'Téléviseur'], ['0', 'Portable']], { quick: true }),
    cfg.flag('display', 'UI/showStatusBar', 'Barre d’état', true),
    cfg.flag('display', 'UI/hideInactiveMouse', 'Cacher la souris immobile', true),
    ...([['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y'], ['dup', 'Croix : haut'], ['ddown', 'Croix : bas'], ['dleft', 'Croix : gauche'], ['dright', 'Croix : droite'], ['l', 'L'], ['r', 'R'], ['zl', 'ZL'], ['zr', 'ZR'], ['lstick', 'Joystick gauche enfoncé'], ['rstick', 'Joystick droit enfoncé'], ['plus', '+'], ['minus', '−'], ['home', 'Home']] as const)
      .map(([k, label]) => cfg.key(`Controls/player_0_button_${k}`, label)),
    cfg.flag('controls', 'Controls/vibration_enabled', 'Vibrations', true),
    cfg.slide('controls', 'Controls/player_0_vibration_strength', 'Force des vibrations', '100', 1, 150, { unit: ' %' }),
    cfg.flag('controls', 'Controls/motion_enabled', 'Capteurs de mouvement', true),
    cfg.flag('controls', 'Controls/mouse_enabled', 'Souris émulée', false),
    cfg.pick('advanced', 'System/language_index', 'Langue de la console', '1', [['1', 'Anglais (États-Unis)'], ['2', 'Français'], ['3', 'Allemand'], ['4', 'Italien'], ['5', 'Espagnol'], ['0', 'Japonais'], ['6', 'Chinois'], ['7', 'Coréen'], ['8', 'Néerlandais']]),
    cfg.pick('advanced', 'System/region_index', 'Région de la console', '1', count(['Japon', 'États-Unis', 'Europe', 'Australie', 'Chine', 'Corée', 'Taïwan'])),
    cfg.flag('advanced', 'Renderer/use_reactive_flushing', 'Synchronisation réactive', true),
    cfg.pick('advanced', 'Renderer/nvdec_emulation', 'Décodage des vidéos', '2', count(['Désactivé', 'Processeur', 'Carte graphique'])),
    cfg.pick('advanced', 'UI/confirmStop', 'Confirmation avant de quitter', '0', count(['Toujours', 'Selon le jeu', 'Jamais'])),
    cfg.flag('advanced', 'UI/pauseWhenInBackground', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' }),
    cfg.flag('advanced', 'UI/enable_discord_presence', 'Afficher le jeu sur Discord', false)
  ],
  presets: {
    performance: { 'main:Renderer/resolution_setup': '2', 'main:Renderer/scaling_filter': '6', 'main:Renderer/anti_aliasing': '0', 'main:Renderer/gpu_accuracy': '0', 'main:Renderer/use_asynchronous_shaders': 'true' },
    balanced: { 'main:Renderer/resolution_setup': '3', 'main:Renderer/scaling_filter': '6', 'main:Renderer/anti_aliasing': '1', 'main:Renderer/gpu_accuracy': '0', 'main:Renderer/use_asynchronous_shaders': 'false' },
    quality: { 'main:Renderer/resolution_setup': '6', 'main:Renderer/scaling_filter': '6', 'main:Renderer/anti_aliasing': '2', 'main:Renderer/gpu_accuracy': '1', 'main:Renderer/use_asynchronous_shaders': 'false' }
  },
  fullscreenKeys: { id: 'fullscreen', touches: ['UI/fullscreen'], label: 'Plein écran', ...shortcut('Fullscreen', 'F11') },
  live: [
    { id: 'filter', touches: ['Renderer/scaling_filter'], label: 'Changer de filtre d’image', ...shortcut('Change%20Adapting%20Filter', 'F8') },
    { id: 'gpu', touches: ['Renderer/gpu_accuracy'], label: 'Changer la précision graphique', ...shortcut('Change%20GPU%20Mode', 'F9') },
    { id: 'dock', touches: ['System/use_docked_mode'], label: 'Mode téléviseur ou portable', ...shortcut('Change%20Docked%20Mode', 'F10') },
    { id: 'speed', touches: ['Core/use_speed_limit'], label: 'Activer ou enlever la limite de vitesse', ...shortcut('Toggle%20Framerate%20Limit', 'Ctrl+U') },
    { id: 'overlay', touches: ['UI/show_performance_overlay'], label: 'Afficher les performances', ...shortcut('Toggle%20Performance%20Overlay', 'Ctrl+V') }
  ],
  notes: []
}

const mg = from('main', ['1', '0'])
const mgba: TuningDriver = {
  id: 'mgba', style: 'compact', keyStyle: 'qt', sparse: true,
  files: {
    main: [{ path: '{exe}/config.ini', when: '{exe}/portable.ini' }, { path: '{appdata}/mGBA/config.ini', when: '' }],
    ui: [{ path: '{exe}/qt.ini', when: '{exe}/portable.ini' }, { path: '{appdata}/mGBA/qt.ini', when: '' }]
  },
  volume: { file: 'main', section: 'ports.qt', key: 'volume', fallback: '256', ...linear(256) },
  options: [
    mg.flag('graphics', 'ports.qt/resampleVideo', 'Lisser l’image agrandie', false, { quick: true }),
    mg.flag('graphics', 'ports.qt/interframeBlending', 'Fondre les images entre elles', false, { hint: 'Imite l’écran d’origine et réduit les clignotements.' }),
    mg.pick('graphics', 'ports.qt/hwaccelVideo', 'Moteur de rendu', '0', count(['Logiciel', 'OpenGL'])),
    mg.pick('graphics', 'ports.qt/videoScale', 'Finesse de l’image (OpenGL)', '1', times(1, 8, '240 × 160'), { quick: true, hint: 'N’agit qu’avec le moteur OpenGL.' }),
    mg.flag('graphics', 'ports.qt/videoSync', 'Synchroniser avec l’écran', false, { hint: 'Sur un écran de plus de 60 Hz, le jeu irait trop vite.' }),
    mg.pick('performance', 'ports.qt/fpsTarget', 'Images par seconde', '59.7275', [['59.7275', 'Vitesse normale (59,7)'], ['30', '30, au ralenti'], ['119.455', '119, deux fois plus vite'], ['239', '239, quatre fois plus vite']], { quick: true }),
    mg.slide('performance', 'ports.qt/frameskip', 'Images sautées', '0', 0, 10),
    mg.pick('performance', 'ports.qt/idleOptimization', 'Optimisation des temps morts', 'ignore', [['ignore', 'Désactivée'], ['remove', 'Connus seulement'], ['detect', 'Détection automatique']]),
    mg.flag('performance', 'ports.qt/audioSync', 'Régler la vitesse sur le son', true, { hint: 'Garde la vitesse normale du jeu.' }),
    mg.flag('performance', 'ports.qt/rewindEnable', 'Retour en arrière', false),
    mg.flag('audio', 'ports.qt/mute', 'Couper le son dans l’émulateur', false),
    mg.pick('audio', 'ports.qt/audioBuffers', 'Réserve de son', '1536', [['512', 'Courte (son immédiat)'], ['1024', 'Moyenne'], ['1536', 'Normale'], ['2048', 'Longue'], ['4096', 'Très longue (aucun craquement)']]),
    mg.pick('audio', 'ports.qt/sampleRate', 'Qualité du son', '44100', [['22050', '22 kHz'], ['32000', '32 kHz'], ['44100', '44 kHz'], ['48000', '48 kHz']]),
    mg.flag('audio', 'ports.qt/muteOnFocusLost', 'Couper le son en arrière-plan', false),
    mg.flag('display', 'ports.qt/fullscreen', 'Plein écran', false, FULLSCREEN),
    mg.flag('display', 'ports.qt/lockAspectRatio', 'Garder les proportions', true, { quick: true }),
    mg.flag('display', 'ports.qt/lockIntegerScaling', 'Pixels parfaitement carrés', false),
    mg.flag('display', 'ports.qt/showFps', 'Images par seconde dans le titre', true),
    mg.flag('display', 'ports.qt/showOSD', 'Messages à l’écran', true),
    ...([['Up', 'Haut'], ['Down', 'Bas'], ['Left', 'Gauche'], ['Right', 'Droite'], ['A', 'A'], ['B', 'B'], ['L', 'L'], ['R', 'R'], ['Start', 'Start'], ['Select', 'Select']] as const).map(([k, label]) => mg.key(`gba.input.QT_K/key${k}`, label)),
    mg.flag('advanced', 'ports.qt/useBios', 'Utiliser le BIOS s’il est présent', true),
    mg.flag('advanced', 'ports.qt/skipBios', 'Passer l’écran de démarrage', false),
    mg.flag('advanced', 'ports.qt/sgb.borders', 'Cadres Super Game Boy', true),
    mg.flag('advanced', 'ports.qt/allowOpposingDirections', 'Autoriser gauche et droite ensemble', false),
    mg.flag('advanced', 'ports.qt/pauseOnFocusLost', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' }),
    mg.flag('advanced', 'ports.qt/useDiscordPresence', 'Afficher le jeu sur Discord', false)
  ],
  presets: {
    performance: { 'main:ports.qt/resampleVideo': '0', 'main:ports.qt/interframeBlending': '0', 'main:ports.qt/hwaccelVideo': '0', 'main:ports.qt/videoScale': '1' },
    balanced: { 'main:ports.qt/resampleVideo': '0', 'main:ports.qt/interframeBlending': '0', 'main:ports.qt/hwaccelVideo': '1', 'main:ports.qt/videoScale': '2' },
    quality: { 'main:ports.qt/resampleVideo': '1', 'main:ports.qt/interframeBlending': '1', 'main:ports.qt/hwaccelVideo': '1', 'main:ports.qt/videoScale': '4' }
  },
  hotkeys: [{ file: 'ui', section: 'shortcutKey', key: 'fastForward', value: 'F13', builtin: true }, { file: 'ui', section: 'shortcutKey', key: 'fullscreen', value: 'F14', builtin: true }],
  fullscreenKeys: { id: 'fullscreen', touches: ['ports.qt/fullscreen'], label: 'Plein écran', keys: 'Alt+Enter', from: { file: 'ui', section: 'shortcutKey', key: 'fullscreen' } },
  live: [{ id: 'fast', label: 'Avance rapide', keys: 'Shift+Tab', from: { file: 'ui', section: 'shortcutKey', key: 'fastForward' } }],
  notes: ['La manette se règle dans mGBA : ses numéros de boutons dépendent du modèle.', 'Les autres réglages de mGBA ne changent pas pendant la partie : ils s’appliquent au lancement suivant.']
}

const ml = from('main', ['1', '0'])
const melonds0: TuningDriver = {
  id: 'melonds', style: 'compact', keyStyle: 'qt',
  files: { main: [{ path: '{exe}/melonDS.ini', when: '{exe}/melonDS.ini' }, { path: '{localappdata}/melonDS/melonDS.ini', when: '' }] },
  volume: { file: 'main', section: '', key: 'AudioVolume', fallback: '256', ...linear(256) },
  options: [
    ml.pick('graphics', '/3DRenderer', 'Moteur 3D', '0', count(['Logiciel (fidèle)', 'OpenGL (haute définition)']), { quick: true }),
    ml.pick('graphics', '/GL_ScaleFactor', 'Résolution 3D (OpenGL)', '1', times(1, 16, '256 × 192'), { quick: true, hint: 'N’agit qu’avec le moteur OpenGL.' }),
    ml.flag('graphics', '/GL_BetterPolygons', 'Polygones améliorés (OpenGL)', false),
    ml.flag('graphics', '/ScreenFilter', 'Lisser l’image agrandie', true, { quick: true }),
    ml.flag('graphics', '/ScreenUseGL', 'Affichage par OpenGL', false),
    ml.flag('graphics', '/ScreenVSync', 'Synchronisation verticale', false, { ...VSYNC, hint: 'N’agit qu’avec un affichage OpenGL.' }),
    ml.flag('performance', '/LimitFPS', 'Limiter à la vitesse normale', true, { quick: true, hint: '60 images par seconde.' }),
    ml.flag('performance', '/Threaded3D', '3D logicielle en parallèle', true),
    ml.flag('performance', '/JIT_Enable', 'Processeur accéléré (JIT)', false, { quick: true }),
    ml.slide('performance', '/JIT_MaxBlockSize', 'Taille des blocs JIT', '32', 1, 32),
    ml.flag('performance', '/JIT_FastMemory', 'Mémoire rapide (JIT)', true),
    ml.pick('audio', '/AudioInterp', 'Adoucissement du son', '0', count(['Aucun', 'Linéaire', 'Cosinus', 'Cubique'])),
    ml.pick('audio', '/AudioBitrate', 'Précision du son', '0', count(['Automatique', '10 bits', '16 bits'])),
    ml.flag('audio', '/AudioSync', 'Régler la vitesse sur le son', false),
    argument(['-f']),
    ml.pick('display', '/ScreenLayout', 'Disposition des écrans', '0', count(['Naturelle', 'Verticale', 'Horizontale', 'Hybride']), { quick: true }),
    ml.pick('display', '/ScreenSizing', 'Taille des écrans', '0', count(['Égale', 'Grand écran du haut', 'Grand écran du bas', 'Automatique', 'Écran du haut seul', 'Écran du bas seul'])),
    ml.flag('display', '/ScreenSwap', 'Inverser les deux écrans', false),
    ml.pick('display', '/ScreenRotation', 'Rotation', '0', count(['Aucune', '90°', '180°', '270°'])),
    ml.flag('display', '/IntegerScaling', 'Pixels parfaitement carrés', false),
    ml.flag('display', '/ShowOSD', 'Messages à l’écran', true),
    ...([['Up', 'Haut'], ['Down', 'Bas'], ['Left', 'Gauche'], ['Right', 'Droite'], ['A', 'A'], ['B', 'B'], ['X', 'X'], ['Y', 'Y'], ['L', 'L'], ['R', 'R'], ['Start', 'Start'], ['Select', 'Select']] as const).map(([k, label]) => ml.key(`/Key_${k}`, label, '-1')),
    ml.pick('advanced', '/ConsoleType', 'Console', '0', count(['DS', 'DSi']), { hint: 'Le mode DSi demande les fichiers système de votre console.' }),
    ml.flag('advanced', '/DirectBoot', 'Lancer le jeu directement', true),
    ml.flag('advanced', '/EnableCheats', 'Codes de triche', false),
    ml.flag('advanced', '/MouseHide', 'Cacher la souris immobile', false),
    ml.flag('advanced', '/PauseLostFocus', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' })
  ],
  presets: {
    performance: { 'main:/3DRenderer': '0', 'main:/Threaded3D': '1', 'main:/GL_ScaleFactor': '1', 'main:/JIT_Enable': '1' },
    balanced: { 'main:/3DRenderer': '1', 'main:/GL_ScaleFactor': '2', 'main:/GL_BetterPolygons': '0', 'main:/JIT_Enable': '1' },
    quality: { 'main:/3DRenderer': '1', 'main:/GL_ScaleFactor': '4', 'main:/GL_BetterPolygons': '1', 'main:/JIT_Enable': '0' }
  },
  // melonDS réserve F1 à F12 aux sauvegardes d'état ; F13 et F14 n'existent sur aucun clavier courant.
  hotkeys: [
    { file: 'main', section: '', key: 'HKKey_FullscreenToggle', value: '16777274' }, { file: 'main', section: '', key: 'HKKey_SwapScreens', value: '16777276' }, { file: 'main', section: '', key: 'HKKey_FastForwardToggle', value: '16777277' }
  ],
  fullscreenKeys: { id: 'fullscreen', label: 'Plein écran', keys: 'F11', from: { file: 'main', section: '', key: 'HKKey_FullscreenToggle' } },
  live: [
    { id: 'swap', touches: ['/ScreenSwap'], label: 'Inverser les écrans', keys: 'F13', from: { file: 'main', section: '', key: 'HKKey_SwapScreens' } },
    { id: 'fast', touches: ['/LimitFPS'], label: 'Avance rapide', keys: 'F14', from: { file: 'main', section: '', key: 'HKKey_FastForwardToggle' } }
  ],
  notes: ['La manette se règle dans l’onglet Manettes.']
}
/** melonDS 1.0 a tout renommé et rangé dans melonDS.toml. Table tirée de sa propre fonction de reprise des anciens réglages. */
const MELON1: Record<string, string> = {
  '3DRenderer': '3D/Renderer', GL_ScaleFactor: '3D.GL/ScaleFactor', GL_BetterPolygons: '3D.GL/BetterPolygons', Threaded3D: '3D.Soft/Threaded', ScreenFilter: 'Screen/Filter', ScreenUseGL: 'Screen/UseGL', ScreenVSync: 'Screen/VSync',
  LimitFPS: '/LimitFPS', AudioSync: '/AudioSync', PauseLostFocus: '/PauseLostFocus', JIT_Enable: 'JIT/Enable', JIT_MaxBlockSize: 'JIT/MaxBlockSize', JIT_FastMemory: 'JIT/FastMemory', AudioInterp: 'Audio/Interpolation', AudioBitrate: 'Audio/BitDepth',
  ...Object.fromEntries(['ScreenLayout', 'ScreenSizing', 'ScreenSwap', 'ScreenRotation', 'IntegerScaling', 'ShowOSD'].map((k) => [k, `Instance0.Window0/${k}`])), ConsoleType: 'Emu/ConsoleType', DirectBoot: 'Emu/DirectBoot', EnableCheats: 'Instance0/EnableCheats', MouseHide: 'Mouse/Hide',
  AudioVolume: 'Instance0.Audio/Volume', HKKey_FullscreenToggle: 'Instance0.Keyboard/HK_FullscreenToggle', HKKey_SwapScreens: 'Instance0.Keyboard/HK_SwapScreens', HKKey_FastForwardToggle: 'Instance0.Keyboard/HK_FrameLimitToggle'
}
const melon1Place = (key: string): { section: string; key: string } => { const [section, name] = (MELON1[key] ?? key.replace(/^Key_/, 'Instance0.Keyboard/').replace(/^Joy_/, 'Instance0.Joystick/').replace(/^JoystickID$/, 'Instance0/JoystickID')).split('/'); return { section: section!, key: name! } }
const melonFlags = new Set(melonds0.options.filter((o) => o.kind === 'switch' && o.file).map((o) => o.id))
const melon1Value = (id: string, value: string): string => (melonFlags.has(id) ? (value === '1' ? 'true' : 'false') : value)
const melonds1: TuningDriver = {
  ...melonds0, style: 'spaced', sparse: true,
  files: { main: [{ path: '{exe}/portable/melonDS.toml', when: '{exe}/portable' }, { path: '{localappdata}/melonDS/melonDS.toml', when: '{localappdata}/melonDS/melonDS.toml' }, { path: '{exe}/melonDS.toml', when: '' }] },
  options: melonds0.options.map((o) => (o.file ? { ...o, ...melon1Place(o.key), fallback: melon1Value(o.id, o.fallback), ...(o.kind === 'switch' && { on: 'true', off: 'false' }) } : o)),
  presets: Object.fromEntries(Object.entries(melonds0.presets).map(([name, values]) => [name, Object.fromEntries(Object.entries(values).map(([id, v]) => [id, melon1Value(id, v)]))])) as TuningDriver['presets'],
  volume: { ...melonds0.volume!, ...melon1Place('AudioVolume') },
  hotkeys: melonds0.hotkeys!.map((h) => ({ ...h, ...melon1Place(h.key) })),
  fullscreenKeys: { ...melonds0.fullscreenKeys!, from: { file: 'main', ...melon1Place('HKKey_FullscreenToggle') } },
  live: melonds0.live.map((a) => ({ ...a, from: { file: 'main', ...melon1Place(a.from!.key) } }))
}
const melonds: TuningDriver = { ...melonds0, newer: { marker: 'melonDS.toml', driver: melonds1, moved: (key, value) => ({ ...melon1Place(key), value: value === null ? null : melon1Value(`main:/${key}`, value) }) } }

const ds = from('main', ['1', '0'])
const desmume: TuningDriver = {
  id: 'desmume', style: 'compact', keyStyle: 'windows', sparse: true,
  files: { main: [{ path: '{exe}/desmume.ini', when: '' }] },
  volume: { file: 'main', section: 'Sound', key: 'Volume', fallback: '100', full: '100', level: (raw) => (Number(raw) > 0 ? clamp((Number(raw) / 100) ** (1000 / 2000 * Math.LN10)) : 0), raw: (level) => (level > 0 ? String(Math.max(1, Math.round(100 * clamp(level) ** (2 / Math.LN10)))) : '0') },
  options: [
    ds.pick('graphics', '3D/Renderer', 'Moteur 3D', '2', [['2', 'Logiciel (fidèle)'], ['1', 'OpenGL 3.2'], ['3', 'OpenGL ancien'], ['0', 'Aucun (pas de 3D)']], { quick: true }),
    ds.pick('graphics', '3D/PrescaleHD', 'Résolution interne', '1', times(1, 5, '256 × 192'), { quick: true }),
    ds.pick('graphics', 'Video/Filter', 'Filtre d’image', '0', [['0', 'Aucun'], ['1', 'HQ2x'], ['2', '2xSaI'], ['3', 'Super 2xSaI'], ['4', 'Super Eagle'], ['5', 'Lignes de balayage'], ['6', 'Bilinéaire'], ['7', 'Pixels doublés'], ['11', 'EPX'], ['17', 'HQ4x'], ['18', '2xBRZ'], ['19', '3xBRZ'], ['20', '4xBRZ'], ['21', '5xBRZ']], { quick: true }),
    ds.pick('graphics', '3D/MultisampleSize', 'Anticrénelage (OpenGL)', '0', [['0', 'Aucun'], ['2', '2 fois'], ['4', '4 fois'], ['8', '8 fois'], ['16', '16 fois']]),
    ds.pick('graphics', '3D/TextureScalingFactor', 'Agrandissement des textures', '1', [['1', 'Aucun'], ['2', '2 fois'], ['4', '4 fois']]),
    ds.flag('graphics', '3D/TextureSmooth', 'Lisser les textures', false),
    ds.flag('graphics', '3D/TextureDeposterize', 'Adoucir les dégradés', false),
    ds.flag('graphics', '3D/EnableEdgeMark', 'Contours', true),
    ds.flag('graphics', '3D/EnableFog', 'Brouillard', true),
    ds.flag('graphics', 'Video/VSync', 'Synchronisation verticale', false, VSYNC),
    ds.flag('performance', 'FrameLimit/FrameLimit', 'Limiter à la vitesse normale', true, { quick: true, hint: '60 images par seconde.' }),
    ds.pick('performance', 'Video/FrameSkip', 'Images sautées', 'AUTO0', [['0', 'Aucune'], ['AUTO0', 'Aucune (automatique)'], ['AUTO1', '1 au plus, automatique'], ['AUTO2', '2 au plus, automatique'], ['AUTO4', '4 au plus, automatique'], ['1', '1 sur 2'], ['2', '2 sur 3']]),
    ds.flag('performance', 'Emulation/CPUmode', 'Processeur accéléré (JIT)', false, { quick: true }),
    ds.flag('performance', 'Emulation/AdvancedTiming', 'Chronologie précise', true, { hint: 'Plus fidèle, un peu plus lent.' }),
    ds.pick('audio', 'Sound/SPUInterpolation', 'Adoucissement du son', '2', count(['Aucun', 'Linéaire', 'Cosinus'])),
    ds.pick('audio', 'Sound/SynchMode', 'Son et image', '1', count(['Doubles réserves', 'Synchronisés'])),
    ds.flag('audio', 'Sound/SpuAdvanced', 'Effets sonores avancés', true),
    argument(['--windowed-fullscreen']),
    ds.pick('display', 'Video/LCDsLayout', 'Disposition des écrans', '0', count(['Verticale', 'Horizontale', 'Un seul écran']), { quick: true }),
    ds.pick('display', 'Video/Window Rotate', 'Rotation', '0', [['0', 'Aucune'], ['90', '90°'], ['180', '180°'], ['270', '270°']]),
    ds.flag('display', 'Video/Window Force Ratio', 'Garder les proportions', true),
    ds.flag('display', 'Display/Display Fps', 'Afficher les images par seconde', false),
    ...([['Up', 'Haut'], ['Down', 'Bas'], ['Left', 'Gauche'], ['Right', 'Droite'], ['A', 'A'], ['B', 'B'], ['X', 'X'], ['Y', 'Y'], ['L', 'L'], ['R', 'R'], ['Start', 'Start'], ['Select', 'Select']] as const).map(([k, label]) => ds.key(`Controls/${k}`, label, '0')),
    ds.pick('advanced', 'Firmware/Language', 'Langue de la console', '1', count(['Japonais', 'Anglais', 'Français', 'Allemand', 'Italien', 'Espagnol'])),
    ds.flag('advanced', 'Emulation/GameHacks', 'Corrections propres aux jeux', true),
    ds.flag('advanced', 'Focus/BackgroundPause', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' })
  ],
  presets: {
    performance: { 'main:3D/Renderer': '2', 'main:3D/PrescaleHD': '1', 'main:Video/Filter': '0', 'main:3D/TextureScalingFactor': '1', 'main:Emulation/CPUmode': '1' },
    balanced: { 'main:3D/Renderer': '1', 'main:3D/PrescaleHD': '2', 'main:Video/Filter': '0', 'main:3D/TextureScalingFactor': '1' },
    quality: { 'main:3D/Renderer': '1', 'main:3D/PrescaleHD': '4', 'main:Video/Filter': '0', 'main:3D/TextureScalingFactor': '2', 'main:3D/TextureSmooth': '1' }
  },
  // F13 et F14 n'existent sur aucun clavier courant : aucun conflit avec les touches de l'utilisateur.
  hotkeys: [
    { file: 'main', section: 'Hotkeys', key: 'FrameLimitToggle', value: '124' }, { file: 'main', section: 'Hotkeys', key: 'ToggleFPSDisplay', value: '125' }
  ],
  fullscreenKeys: { id: 'fullscreen', touches: ['Video/Window Fullscreen'], label: 'Plein écran', keys: 'Alt+Enter' },
  live: [
    { id: 'layout', touches: ['Video/LCDsLayout'], label: 'Changer la disposition des écrans', keys: '#35', from: { file: 'main', section: 'Hotkeys', key: 'LCDsLayoutMode' } },
    { id: 'swap', touches: ['Video/LCDsSwap'], label: 'Inverser les écrans', keys: '#34', from: { file: 'main', section: 'Hotkeys', key: 'LCDsSwap' } },
    { id: 'renderer', touches: ['3D/Renderer'], label: 'Moteur 3D logiciel ou OpenGL', keys: '#109', from: { file: 'main', section: 'Hotkeys', key: 'ToggleRasterizer' } },
    { id: 'speed', touches: ['FrameLimit/FrameLimit'], label: 'Activer ou enlever la limite de vitesse', keys: '#124', from: { file: 'main', section: 'Hotkeys', key: 'FrameLimitToggle' } },
    { id: 'fps', touches: ['Display/Display Fps'], label: 'Afficher les images par seconde', keys: '#125', from: { file: 'main', section: 'Hotkeys', key: 'ToggleFPSDisplay' } }
  ],
  notes: ['La manette se règle dans DeSmuME : ses numéros de boutons dépendent du modèle.']
}

const gfx = from('gfx', ['True', 'False'])
const dol = from('main', ['True', 'False'])
const pad = from('pad', ['True', 'False'])
const dolphinFile = (name: string) => [{ path: `{exe}/User/Config/${name}.ini`, when: '{exe}/portable.txt' }, { path: `{documents}/Dolphin Emulator/Config/${name}.ini`, when: '{documents}/Dolphin Emulator' }, { path: `{appdata}/Dolphin Emulator/Config/${name}.ini`, when: '' }]
const dolphin: TuningDriver = {
  id: 'dolphin', style: 'spaced', keyStyle: 'dinput', sparse: true,
  files: { main: dolphinFile('Dolphin'), gfx: dolphinFile('GFX'), pad: dolphinFile('GCPadNew'), wiimote: dolphinFile('WiimoteNew') },
  volume: { file: 'main', section: 'DSP', key: 'Volume', fallback: '100', ...linear(100) },
  options: [
    gfx.pick('graphics', 'Settings/InternalResolution', 'Résolution interne', '1', [['0', 'Selon la fenêtre'], ['1', 'Native (640 × 528)'], ['2', '2 fois (720p)'], ['3', '3 fois (1080p)'], ['4', '4 fois (1440p)'], ['5', '5 fois'], ['6', '6 fois (4K)'], ['7', '7 fois'], ['8', '8 fois (5K)']], { quick: true }),
    dol.pick('graphics', 'Core/GFXBackend', 'Moteur de rendu', '', [['', 'Choix de Dolphin'], ['Vulkan', 'Vulkan'], ['D3D', 'Direct3D 11'], ['D3D12', 'Direct3D 12'], ['OGL', 'OpenGL'], ['Software Renderer', 'Logiciel (très lent)']]),
    gfx.pick('graphics', 'Settings/MSAA', 'Anticrénelage', '1', [['1', 'Aucun'], ['2', '2 fois'], ['4', '4 fois'], ['8', '8 fois']], { quick: true }),
    gfx.flag('graphics', 'Settings/SSAA', 'Anticrénelage de meilleure qualité (SSAA)', false, { hint: 'Très exigeant.' }),
    gfx.pick('graphics', 'Enhancements/MaxAnisotropy', 'Filtrage anisotrope', '0', [['0', 'Par défaut'], ['1', '2 fois'], ['2', '4 fois'], ['3', '8 fois'], ['4', '16 fois']]),
    gfx.pick('graphics', 'Enhancements/ForceTextureFiltering', 'Lissage des textures', '0', count(['Selon le jeu', 'Pixels nets', 'Linéaire'])),
    gfx.pick('graphics', 'Enhancements/OutputResampling', 'Mise à l’échelle de l’image', '0', count(['Par défaut', 'Bilinéaire', 'B-Spline', 'Mitchell', 'Catmull-Rom', 'Bilinéaire nette', 'Par surface'])),
    gfx.flag('graphics', 'Hardware/VSync', 'Synchronisation verticale', false, VSYNC),
    gfx.flag('graphics', 'Settings/EnablePixelLighting', 'Éclairage par pixel', false),
    gfx.flag('graphics', 'Settings/HiresTextures', 'Textures personnalisées', false),
    gfx.flag('graphics', 'Settings/DisableFog', 'Enlever le brouillard', false),
    dol.pick('performance', 'Core/EmulationSpeed', 'Limite de vitesse', '1', [['1', 'Vitesse normale'], ['0.5', '50 %'], ['0.75', '75 %'], ['1.5', '150 %'], ['2', '200 %'], ['0', 'Sans limite']], { quick: true }),
    dol.flag('performance', 'Core/CPUThread', 'Deux cœurs', true, { quick: true, hint: 'Plus rapide. À désactiver si un jeu plante.' }),
    gfx.pick('performance', 'Settings/ShaderCompilationMode', 'Compilation des shaders', '0', count(['Normale', 'UberShaders exclusifs', 'UberShaders hybrides', 'Sauter l’affichage'])),
    gfx.flag('performance', 'Settings/WaitForShadersBeforeStarting', 'Compiler avant de commencer', false),
    gfx.flag('performance', 'Hacks/EFBToTextureEnable', 'Copies d’image rapides', true),
    dol.flag('performance', 'Core/FastDiscSpeed', 'Lecture de disque accélérée', false),
    dol.flag('performance', 'Core/OverclockEnable', 'Changer la fréquence du processeur émulé', false),
    dol.pick('performance', 'Core/Overclock', 'Fréquence du processeur émulé', '1', [['0.5', '50 %'], ['0.75', '75 %'], ['1', '100 %'], ['1.5', '150 %'], ['2', '200 %']]),
    dol.pick('audio', 'DSP/Backend', 'Sortie audio', 'Cubeb', [['Cubeb', 'Cubeb'], ['WASAPI (Exclusive Mode)', 'WASAPI exclusif'], ['OpenAL', 'OpenAL'], ['No Audio Output', 'Aucune']], { hint: 'Avec WASAPI exclusif, le volume de RETRO HUB ne peut pas agir pendant la partie.' }),
    dol.flag('audio', 'Core/DSPHLE', 'Émulation du son rapide (HLE)', true),
    dol.flag('audio', 'Core/AudioStretch', 'Étirer le son en cas de ralentissement', false),
    dol.flag('audio', 'DSP/Muted', 'Couper le son dans l’émulateur', false),
    dol.flag('display', 'Display/Fullscreen', 'Plein écran', false, FULLSCREEN),
    gfx.flag('display', 'Settings/BorderlessFullscreen', 'Plein écran sans bordure', false, { hint: 'Le menu pendant la partie s’affiche mieux ainsi.' }),
    gfx.pick('display', 'Settings/AspectRatio', 'Format de l’image', '0', count(['Automatique', '16:9 forcé', '4:3 forcé', 'Étiré']), { quick: true }),
    gfx.flag('display', 'Settings/wideScreenHack', 'Forcer l’écran large dans le jeu', false, { hint: 'Peut provoquer des défauts d’affichage.' }),
    gfx.flag('display', 'Settings/ShowFPS', 'Afficher les images par seconde', false),
    ...([['Buttons/A', 'A'], ['Buttons/B', 'B'], ['Buttons/X', 'X'], ['Buttons/Y', 'Y'], ['Buttons/Z', 'Z'], ['Buttons/Start', 'Start'], ['Main Stick/Up', 'Joystick : haut'], ['Main Stick/Down', 'Joystick : bas'], ['Main Stick/Left', 'Joystick : gauche'], ['Main Stick/Right', 'Joystick : droite'], ['Triggers/L', 'L'], ['Triggers/R', 'R'], ['D-Pad/Up', 'Croix : haut'], ['D-Pad/Down', 'Croix : bas'], ['D-Pad/Left', 'Croix : gauche'], ['D-Pad/Right', 'Croix : droite']] as const).map(([k, label]) => pad.key(`GCPad1/${k}`, label)),
    dol.pick('advanced', 'Core/SIDevice0', 'Prise manette 1', '6', [['6', 'Manette GameCube'], ['0', 'Vide']]),
    dol.flag('advanced', 'Core/EnableCheats', 'Codes de triche', false),
    dol.flag('advanced', 'Core/SkipIPL', 'Passer l’écran de démarrage GameCube', true),
    dol.flag('advanced', 'Interface/ConfirmStop', 'Demander confirmation avant de quitter', true),
    dol.flag('advanced', 'Interface/PauseOnFocusLost', 'Pause en arrière-plan', false, { hint: 'Le jeu s’arrête aussi quand le menu RETRO HUB est ouvert.' })
  ],
  presets: {
    performance: { 'gfx:Settings/InternalResolution': '1', 'gfx:Settings/MSAA': '1', 'gfx:Settings/SSAA': 'False', 'gfx:Enhancements/MaxAnisotropy': '0', 'gfx:Settings/ShaderCompilationMode': '2', 'main:Core/CPUThread': 'True' },
    balanced: { 'gfx:Settings/InternalResolution': '3', 'gfx:Settings/MSAA': '1', 'gfx:Settings/SSAA': 'False', 'gfx:Enhancements/MaxAnisotropy': '2', 'gfx:Settings/ShaderCompilationMode': '2' },
    quality: { 'gfx:Settings/InternalResolution': '6', 'gfx:Settings/MSAA': '4', 'gfx:Settings/SSAA': 'False', 'gfx:Enhancements/MaxAnisotropy': '4', 'gfx:Settings/EnablePixelLighting': 'True' }
  },
  fullscreenKeys: { id: 'fullscreen', touches: ['Display/Fullscreen'], label: 'Plein écran', keys: 'Alt+Enter' },
  live: [],
  notes: ['Dolphin n’offre par défaut aucun raccourci pour ses options graphiques : elles s’appliquent au lancement suivant.', 'Les Wiimotes et les manettes se règlent dans Dolphin.']
}

const nogba: TuningDriver = {
  id: 'nogba', firstRun: true, style: 'nocash', keyStyle: 'qt', options: [], presets: { performance: {}, balanced: {}, quality: {} }, volume: null, fullscreenKeys: null, live: [],
  files: { main: [{ path: '{exe}/NO$GBA.INI', when: '' }] },
  notes: ['No$GBA ne documente pas les valeurs admises par ses options. RETRO HUB règle son volume, le met en pause et montre son fichier de réglages, sans deviner le reste.']
}

/** Azahar et Citra : même fichier que Lime3DS, qui descend de Citra. Une option absente de leur version n'est pas proposée. */
const citraKin = (id: string, folder: string): TuningDriver => {
  const at = (path: string): { path: string; when: string }[] => [{ path: `{exe}/user/config/${path}`, when: '{exe}/user' }, { path: `{appdata}/${folder}/config/${path}`, when: '' }]
  return { ...lime, id, files: { main: at('qt-config.ini') }, perGame: at('custom/{id}.ini') }
}
const azahar = citraKin('azahar', 'Azahar'), citra = citraKin('citra', 'Citra')

/** Émulateurs dont RETRO HUB règle les manettes et le volume ; le reste de leurs options reste chez eux. */
const padsOnly = (id: string, name: string, files: TuningDriver['files'], more: Partial<TuningDriver> = {}): TuningDriver => ({
  id, style: 'spaced', keyStyle: 'qt', sparse: true, options: [], presets: { performance: {}, balanced: {}, quality: {} }, volume: null, fullscreenKeys: null, live: [], files,
  notes: [`RETRO HUB règle les manettes et le volume de ${name}. Ses autres réglages se changent dans ${name}, ou ligne par ligne ci-dessous.`], ...more
})
const pcsx2 = padsOnly('pcsx2', 'PCSX2', { main: [{ path: '{exe}/inis/PCSX2.ini', when: '{exe}/portable.ini' }, { path: '{exe}/inis/PCSX2.ini', when: '{exe}/portable.txt' }, { path: '{documents}/PCSX2/inis/PCSX2.ini', when: '' }] }, { firstRun: true })
const duckstation = padsOnly('duckstation', 'DuckStation', { main: [
  { path: '{exe}/settings.ini', when: '{exe}/portable.txt' }, { path: '{exe}/settings.ini', when: '{exe}/settings.ini' }, { path: '{documents}/DuckStation/settings.ini', when: '{documents}/DuckStation/settings.ini' }, { path: '{localappdata}/DuckStation/settings.ini', when: '' }
] }, { firstRun: true })
const ppssppFile = (name: string) => [{ path: `{documents}/PPSSPP/PSP/SYSTEM/${name}.ini`, when: '{exe}/installed.txt' }, { path: `{exe}/memstick/PSP/SYSTEM/${name}.ini`, when: '{exe}/memstick' }, { path: `{documents}/PPSSPP/PSP/SYSTEM/${name}.ini`, when: '' }]
const ppsspp = padsOnly('ppsspp', 'PPSSPP', { main: ppssppFile('ppsspp'), controls: ppssppFile('controls') })

const mesen = padsOnly('mesen', 'Mesen', { main: [{ path: '{exe}/settings.json', when: '{exe}/settings.json' }, { path: '{documents}/Mesen2/settings.json', when: '' }] }, { style: 'json', sparse: false, firstRun: true })
const snes9x = padsOnly('snes9x', 'Snes9x', { main: [{ path: '{exe}/snes9x.conf', when: '' }] })
/** Ces émulateurs reconnaissent eux-mêmes les manettes courantes : rien n'est écrit chez eux. */
export const SELF_PADS: Record<string, string> = { retroarch: 'RetroArch', flycast: 'Flycast', stella: 'Stella' }

export const DRIVERS: TuningDriver[] = [lime, eden, mgba, melonds, desmume, dolphin, nogba, pcsx2, duckstation, ppsspp, azahar, citra, mesen, snes9x]
export const driverFor = (presetId: string | null): TuningDriver | null => DRIVERS.find((d) => d.id === presetId) ?? null
