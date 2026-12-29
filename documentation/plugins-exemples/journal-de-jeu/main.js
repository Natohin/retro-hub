const started = new Map()

retrohub.on('game-started', (game) => { started.set(game.id, Date.now()) })
retrohub.on('game-finished', async (game) => {
  const minutes = Math.round((Date.now() - (started.get(game.id) ?? Date.now())) / 60000)
  started.delete(game.id)
  const journal = (await retrohub.storage.get('journal')) ?? []
  journal.unshift({ title: game.title, at: Date.now(), minutes })
  await retrohub.storage.set('journal', journal.slice(0, 500))
})

retrohub.command('afficher', async () => {
  const journal = (await retrohub.storage.get('journal')) ?? []
  if (journal.length === 0) return 'Le journal est vide. Jouez, puis revenez ici.'
  return journal.map((e) => `${new Date(e.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} : ${e.title}, ${e.minutes < 1 ? 'moins d’une minute' : `${e.minutes} min`}`).join('\n')
})
retrohub.command('vider', async () => { await retrohub.storage.set('journal', []) })
