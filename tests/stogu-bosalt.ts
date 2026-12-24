/**
 * "Denemeyi bitir"in stok adımları, silmedeki sırayla (server/services/deneme.ts `finishDeneme`). Kasa stoğu olan mağazada
 * bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); adımların kendisi doğrudan denenir. Deneme kapanır, siparişler durur
 */
export async function stoguBosalt(): Promise<void> {
  const { tx } = await import('../server/db/client');
  const { stokTablolariniSil } = await import('../server/services/stok');
  const { denemedeUygulananlariSakla } = await import('../server/services/stok-belgesi');
  const { stokOzetiYazGuvenli } = await import('../server/sync/stok-belgesi');
  const { updateSettings } = await import('../server/lib/settings');
  tx((t) => {
    denemedeUygulananlariSakla(t);
    stokTablolariniSil(t);
    updateSettings({ demoMode: false, okcProvider: 'kapali', liveSince: Date.now() }, t);
    stokOzetiYazGuvenli('deneme_bitti', { t });
  });
}
