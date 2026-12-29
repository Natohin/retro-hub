retrohub.command('choisir', async () => {
  const games = (await retrohub.games()).filter((game) => !game.missing)
  if (games.length === 0) return 'Ajoutez d’abord des jeux à votre bibliothèque.'
  const fresh = games.filter((game) => game.playCount === 0)
  const choices = fresh.length ? fresh : games
  const game = choices[Math.floor(Math.random() * choices.length)]
  return `${game.title}\n${game.platform || 'Console à classer'}${fresh.length ? '\nVous n’y avez jamais joué.' : ''}`
})
