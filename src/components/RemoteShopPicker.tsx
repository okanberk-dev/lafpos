import { useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { subeEtiketiOf, TUMU } from '@shared/uzaktan-sube';
import { cn } from '@/lib/cn';
import { useHesapDili, useHesapT, useT, uzaktanDiliniKur } from '@/lib/dil';
import { chooseShop, isLatestShopSwitch, nextShopSwitch, REMOTE, reconcileShop, remoteTitle, SHOP_PARAM, setShopSwitching, shopIndependent, storedShop, useRemoteShops } from '@/lib/remote';

/** Kabuğun ilk başlığı (index.html); tek şubede ve kasada değişmez */
const BASE_TITLE = typeof document === 'undefined' ? 'AsilPOS' : document.title;

/**
 * Uzaktan görünümün şube şeridi (sahibin isteği, 29 Kasım 2026: "şube seçimi ekle ve Tümü diye de ekle"). Birden çok şube
 * veri gönderirken her ekranın üstünde, telefonda da: "Tümü" ve şubeler (Merkez'deki ya da kasanın bildirdiği adla).
 * Keel segmenti (.k-seg): saydam ray, seçili beyaz başparmak, 44 px. Seçim adreste (`?sube=`) ve cihazda durur; değişince
 * şubeden bağımsız olmayan bütün sorgular sıfırlanır (önceki şubenin verisi bir an bile yeni şubenin adıyla görünmez,
 * uzaktan yönetimin ekranı da yeni kasanınkiyle açılır). Sayfa başlığı seçili şubeyi söyler. Tek şubede hiçbir şey
 * çizilmez, başlık ve adres değişmez
 */
/**
 * Şube seçer: seçim değişince şubeden bağımsız olmayan bütün sorgular sıfırlanır (açılış verisi dahil: önceki şubenin
 * menüsü, adisyonu ya da uzaktan yönetim ekranı yeni şubenin adıyla bir an bile görünmez)
 */
export function useChooseShop() {
  const qc = useQueryClient();
  return useCallback(
    (id: string | null) => {
      if (id === storedShop()) return;
      chooseShop(id);
      // Dil yeni şubenin açılış verisiyle gelir (src/lib/dil.ts uzaktanDiliniKur): o gelene dek Türkçe
      uzaktanDiliniKur(null, id);
      // Açılış verisi sıfırlanmaz (kabuk ve useBoot onsuz çizilemez): yeni şubeninki gelene dek ekran "Şube açılıyor"
      const seq = nextShopSwitch();
      const started = Date.now();
      setShopSwitching(true);
      void qc.resetQueries({ predicate: (q) => !shopIndependent(q.queryKey) && q.queryKey[0] !== 'bootstrap' });
      void qc.refetchQueries({ queryKey: ['bootstrap'] }).finally(() => {
        // Arada başka şube seçildiyse ekranı o geçiş açar (yarıda kesilen isteğin sonu değil)
        if (!isLatestShopSwitch(seq)) return;
        // Yeni şubenin açılış verisi gelmediyse eski şubeninki yeni adla görünmesin: kabuk hata ve "Yeniden dene" gösterir
        const st = qc.getQueryState(['bootstrap']);
        const failed = !!st && st.errorUpdatedAt >= started && st.dataUpdatedAt < started;
        setShopSwitching(false, failed ? { shop: id, at: started } : null);
      });
    },
    [qc],
  );
}

export function RemoteShopBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { shops, multi, selected, tumu, current, loaded } = useRemoteShops();
  const select = useChooseShop();

  // Seçim listeyle uyuşsun: birden çok şubede seçimsiz ya da artık olmayan şube "Tümü"ye, tek şubede "Tümü" kalkar
  useEffect(() => {
    if (!REMOTE || !loaded) return;
    const next = reconcileShop(shops, selected);
    if (next !== undefined) select(next);
  }, [loaded, shops, selected, select]);

  // Seçim adreste: ekranlar arasında gezinince de paylaşılan bağlantı seçili şubeyi açar
  useEffect(() => {
    if (!multi || !selected) return;
    const p = new URLSearchParams(location.search);
    if (p.get(SHOP_PARAM) === selected) return;
    p.set(SHOP_PARAM, selected);
    navigate({ pathname: location.pathname, search: `?${p}`, hash: location.hash }, { replace: true, state: location.state });
  }, [multi, selected, location.pathname, location.search, location.hash, location.state, navigate]);

  // Sayfa başlığında şube (sekmeler ve ana ekrana eklenen uygulamanın geçişinde hangisi olduğu belli olsun)
  const t = useT();
  // "Tümü" ve adsız şubenin adı şubeye ait değil: hesabın dilinde
  const hesapT = useHesapT();
  const hesapDili = useHesapDili();
  const title = remoteTitle(multi, tumu, current, t);
  useEffect(() => {
    if (!REMOTE) return;
    document.title = title ?? BASE_TITLE;
  }, [title]);

  // Telefonda şerit yana kayar: seçili şubenin adı yarım kalmasın
  const seciliRef = useRef<HTMLButtonElement>(null);
  const seciliId = tumu ? TUMU : current?.id;
  useEffect(() => {
    seciliRef.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [multi, seciliId, shops.length]);

  if (!multi) return null;
  const options = [{ id: TUMU, label: hesapT('tumu.ad') }, ...shops.map((s) => ({ id: s.id, label: subeEtiketiOf(s, hesapDili) }))];
  return (
    <div className="flex shrink-0 justify-center px-2.5 pb-1.5 md:px-0 md:pb-0">
      <div role="group" aria-label={t('uzaktan.sube')} className="k-seg no-scrollbar inline-flex max-w-full overflow-x-auto">
        {options.map((o) => {
          const on = o.id === TUMU ? tumu : current?.id === o.id;
          return (
            <button
              key={o.id}
              ref={on ? seciliRef : undefined}
              type="button"
              aria-pressed={on}
              onClick={() => select(o.id)}
              className={cn('k-seg-opt min-h-11 shrink-0 gap-1.5 text-sm')}
            >
              {o.id === TUMU && <Layers aria-hidden="true" className="size-4" />}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
