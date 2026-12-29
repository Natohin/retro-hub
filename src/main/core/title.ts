const REGIONS: [RegExp, string][] = [
  [/\b(usa|us)\b/i, 'US'], [/\b(europe|eu)\b/i, 'EU'], [/\b(japan|jp)\b/i, 'JP'], [/\b(france|fr)\b/i, 'FR'],
  [/^u$/i, 'US'], [/^e$/i, 'EU'], [/^j$/i, 'JP'], [/^f$/i, 'FR'],
  [/\b(world)\b/i, 'Monde'], [/\b(germany|de)\b/i, 'DE'], [/\b(spain|es)\b/i, 'ES'], [/\b(italy|it)\b/i, 'IT']
]

/** « Legend of Test, The (USA) [!].sfc » → « The Legend of Test », région US. */
export function parseTitle(baseName: string): { title: string; region: string } {
  const tags = [...baseName.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]!)
  // La première étiquette qui parle de région fait foi ; les suivantes listent souvent les langues.
  let region = ''
  for (const tag of tags) {
    const found = REGIONS.filter(([re]) => re.test(tag)).map(([, label]) => label)
    if (found.length) { region = found.slice(0, 2).join(' '); break }
  }
  const disc = tags.map((t) => /^(?:disc|disk|disque|cd)\s*(\d+)/i.exec(t)?.[1]).find(Boolean)
  let title = baseName.replace(/([)\]])\s*\+\s*(?=[([])/g, '$1').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const article = /^(.+?), (The|A|An|Les|Le|La|Der|Die|Das)\b(.*)$/i.exec(title)
  if (article) title = `${article[2]} ${article[1]}${article[3]}`
  if (!title) title = baseName
  return { title: disc ? `${title} (disque ${disc})` : title, region }
}
