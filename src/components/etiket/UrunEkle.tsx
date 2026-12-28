import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { EtiketListesiDTO, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import type { ProductDTO } from '@shared/types';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/misc';
import { errorMessage, get } from '@/lib/api';
import { useBoot, useProducts } from '@/lib/boot';
import { etiketleriEkle } from '@/lib/etiket-listesi';
import { toast } from '@/lib/toast';
import { AramaSonucSatiri } from '@/pages/order/perakende/AramaSonucu';
import { aramaBolumleri, enterUrunu } from '@/pages/order/perakende/satir';
import { useEtiketT } from './metin';

type Sonuc = { q: string; products: ProductDTO[]; similarFrom?: number; hata?: boolean };

/** Listeye ürün ekleme: arama kutusu (ad ya da barkod), indirimdekiler ve kategori (`onToplu`: toplu eklendi), raf listelerinin düğmeleri (`children`). Okuyucu bütün ekranda çalışır */
export function UrunEkle({ onEkle, onKod, onToplu, children }: { onEkle: (productId: string) => void; onKod: (kod: string) => void; onToplu: () => void; children?: ReactNode }) {
  const t = useEtiketT();
  const [ara, setAra] = useState('');
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const [secili, setSecili] = useState(0);
  const [kategoriler, setKategoriler] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const q = ara.trim();

  // Sunucuda arama: yazım durunca, bayat yanıt düşer
  const no = useRef(0);
  useEffect(() => {
    const bu = ++no.current;
    if (!q) return setSonuc(null);
    const zaman = setTimeout(() => {
      get<Omit<Sonuc, 'q'>>(`/urunler/ara?q=${encodeURIComponent(q)}&limit=20`).then(
        (r) => {
          if (bu !== no.current) return;
          setSonuc({ q, products: r.products, similarFrom: r.similarFrom });
          setSecili(0);
        },
        () => bu === no.current && setSonuc({ q, products: [], hata: true }),
      );
    }, 150);
    return () => clearTimeout(zaman);
  }, [q]);

  const taze = sonuc?.q === q ? sonuc : null;
  const { kesin, benzer } = taze ? aramaBolumleri(taze) : { kesin: [], benzer: [] };
  const sec = (p: ProductDTO) => {
    setAra('');
    onEkle(p.id);
  };
  const tus = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSecili((i) => Math.max(0, Math.min(kesin.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      const p = enterUrunu(kesin, secili);
      if (p) sec(p);
      // Aramada çıkmayan ürün (kasada gizli) yazılan barkoduyla da eklenir
      else if (/^\S*\d{4,}\S*$/.test(q)) {
        setAra('');
        onKod(q);
      }
    }
  };

  /** Kaynağın bütün sayfaları listeye girer */
  const topluEkle = async (sorgu: string, bosMetin: string) => {
    setYukleniyor(true);
    try {
      const hepsi: EtiketUrunuDTO[] = [];
      for (let sayfa = 1; ; sayfa++) {
        const r = await get<EtiketListesiDTO>(`/etiket/urunler?${sorgu}&sayfa=${sayfa}`);
        hepsi.push(...r.satirlar);
        if (!r.satirlar.length || hepsi.length >= r.toplam || hepsi.length > IS_ETIKET_EN_COK) break;
      }
      const n = etiketleriEkle(hepsi.map((u) => ({ productId: u.productId, kopya: 1, eski: null })));
      // uyari-kodsuz: form
      if (n === null) toast.err(t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
      else if (n) toast.ok(t('etiket.ekle.eklendi', { n }));
      else toast.info(hepsi.length ? t('etiket.ekle.hepsiVar') : bosMetin);
      if (n) onToplu();
      setKategoriler(false);
    } catch (e) {
      toast.err(`${t('etiket.ekle.eklenemedi')}. ${errorMessage(e)}`);
    } finally {
      setYukleniyor(false);
    }
  };

  return (
    <Card title={t('etiket.ekle.baslik')} subtitle={t('etiket.ekle.ipucu')}>
      <div className="space-y-3 p-5">
        <SearchInput value={ara} onChange={setAra} label={t('etiket.ekle.alan')} placeholder={t('etiket.ekle.alanKisa')} onKeyDown={tus} />
        {q && (
          <div className="max-h-[24rem] overflow-y-auto rounded-xl border border-[var(--card-line)] p-1" aria-live="polite">
            {!taze ? (
              <p className="p-3 text-sm text-muted">{t('perakende.araniyor')}</p>
            ) : taze.hata ? (
              <p role="alert" className="p-3 text-sm text-[var(--admin-danger-ink)]">{t('etiket.ekle.hata')}</p>
            ) : (
              <>
                {!kesin.length && <p className="p-3 text-sm text-muted">{t('etiket.ekle.sonucYok')}</p>}
                <ul aria-label={t('perakende.sonuclar')}>
                  {kesin.map((p, i) => (
                    <AramaSonucSatiri key={p.id} p={p} secik={i === secili} onSec={sec} />
                  ))}
                </ul>
                {benzer.length > 0 && (
                  <section aria-labelledby="etiket-benzer">
                    <h3 id="etiket-benzer" className="px-3 pb-1 pt-2 text-xs font-semibold text-muted">{t('perakende.benzer')}</h3>
                    <ul>
                      {benzer.map((p) => (
                        <AramaSonucSatiri key={p.id} p={p} secik={false} onSec={sec} />
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="lg" loading={yukleniyor && !kategoriler} onClick={() => void topluEkle('kaynak=indirimli', t('etiket.ekle.indirimYok'))}>
            {t('etiket.ekle.indirimli')}
          </Button>
          <Button size="lg" disabled={yukleniyor} onClick={() => setKategoriler(true)}>
            {t('etiket.ekle.kategori')}
          </Button>
          {children}
        </div>
      </div>
      <Modal open={kategoriler} onClose={() => setKategoriler(false)} title={t('etiket.ekle.kategoriSec')}>
        <KategoriListesi kapali={yukleniyor} onSec={(id) => void topluEkle(`kaynak=kategori&kategori=${encodeURIComponent(id)}`, t('etiket.ekle.kategoriBos'))} />
      </Modal>
    </Card>
  );
}

function KategoriListesi({ kapali, onSec }: { kapali: boolean; onSec: (id: string) => void }) {
  const boot = useBoot();
  const urunler = useProducts();
  const adet = new Map<string, number>();
  for (const p of urunler) if (satistaGorunur(p)) adet.set(p.categoryId, (adet.get(p.categoryId) ?? 0) + 1);
  return (
    <ul className="p-2">
      {boot.categories
        .filter((c) => adet.has(c.id))
        .sort((a, b) => a.sort - b.sort)
        .map((c) => (
          <li key={c.id}>
            <button type="button" disabled={kapali} onClick={() => onSec(c.id)} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-hover active:bg-press disabled:opacity-50">
              <span className="min-w-0 flex-1">{c.name}</span>
              <span className="tabular text-muted">{adet.get(c.id)}</span>
            </button>
          </li>
        ))}
    </ul>
  );
}
