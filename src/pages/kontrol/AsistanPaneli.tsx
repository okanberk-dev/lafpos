import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Send } from 'lucide-react';
import {
  aracCagrisi,
  aracSonucuIletisi,
  ASISTAN_OTURUM_YOLU,
  type AsistanOturumu,
  baslangicIletisi,
  elevenLabsAdresiMi,
  gelenOlay,
  KULLANICI_EN_COK,
  kullaniciIletisi,
  pongIletisi,
  type Sayfa,
  type Taslak,
  type TaslakMenusu,
} from '@shared/asistan-istemci';
import { uyeYapabilir } from '@shared/kontrol';
import { Button } from '@/components/ui/Button';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type Ceviri, useDilDegeri } from '@/lib/dil';
import { gecersizKilmaReddi, kapanisNedeni } from '@/lib/kasa-asistan';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps, useYonetimT } from './ortak';
import { secenekGruplari, urunSatirlari } from './yardimci';

type Durum = 'kapali' | 'baglaniyor' | 'acik';
/** Taslak hazırlandığı kasaya bağlı (`kurulum`): şube şeridinden başka şube seçilince Uygula göndermez */
type Satir =
  | { id: number; kim: 'ben' | 'asistan' | 'sistem'; metin: string }
  | { id: number; kim: 'taslak'; taslak: Taslak; kurulum: string | undefined; durum: 'bekliyor' | 'gonderildi' | 'vazgecildi' };
/** Kimliksiz satır (birleşimin her kolunda ayrı) */
type YeniSatir = Satir extends infer S ? (S extends Satir ? Omit<S, 'id'> : never) : never;

/** Taslak kartının metni ekranın dilinde (Türkçesi `Taslak.ozet`'in aynısı); ürünün adı menüdeki gibi */
export const taslakMetni = (x: Taslak, t: Ceviri): string =>
  x.tur === 'ayar.servis' ? t('uzAsistan.taslak.servis', { mod: t(`ayarlar.mod.${x.veri.mod}.ad`) }) : t(x.veri.satista ? 'uzAsistan.taslak.satis' : 'uzAsistan.taslak.tukendi', { ad: x.ad });

/**
 * Kasa Asistanı (KEL-2; shared/asistan-istemci.ts, docs/ASISTAN-SES.md "Yazılı sohbet ve taslaklar"): Uzaktan yönetimde
 * yazılı sohbet. Oturum ucundan imzalı adres alınır, ElevenLabs'e doğrudan WebSocket'le yalnız metin bağlanılır (paket
 * yok, mikrofon yok). Ajan raporları sunucu araçlarıyla okur; istemci araçlarıyla ekran açar ya da Tükendi ve servis modu
 * için TASLAK kartı açar: kart kişinin "Uygula"sıyla mevcut komut yolundan gider (rol, imza, Geçmiş aynen). Asistan
 * kapalıysa (anahtar yok ya da Erişim'de kapalı) oturum ucunun nedeni görünür. Ekran ve asistanın yanıtları hesabın
 * dilinde (`baslangicIletisi`'nin dili); gönderilen komut dil taşımaz
 */
export function AsistanPaneli({ panel, gonder, sayfaAc }: Pick<SekmeProps, 'panel' | 'gonder'> & { sayfaAc: (s: Sayfa) => void }) {
  const boot = useBoot();
  const t = useYonetimT();
  const dil = useDilDegeri();
  const [durum, setDurum] = useState<Durum>('kapali');
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [metin, setMetin] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const sayac = useRef(0);
  const liste = useRef<HTMLOListElement | null>(null);
  const rol = panel.ben.rol;

  // Taslağın çözüldüğü menü: Uzaktan'ın açılış verisi (Menü sekmesinin listesi)
  const menu = useMemo<TaslakMenusu>(
    () => ({
      urunler: urunSatirlari(boot).map((u) => ({ id: u.id, ad: u.ad, satista: u.satista })),
      secenekler: secenekGruplari(boot).flatMap((g) => g.secenekler.map((s) => ({ id: s.id, ad: s.ad, grup: g.ad, satista: s.satista }))),
    }),
    [boot],
  );
  const guncel = useRef({ menu, rol, sayfaAc, kurulum: panel.kurulum, t });
  guncel.current = { menu, rol, sayfaAc, kurulum: panel.kurulum, t };

  const ekle = (s: YeniSatir) => setSatirlar((x) => [...x.slice(-60), { ...s, id: ++sayac.current } as Satir]);

  // Görüşme ekrandan çıkınca kapanır
  useEffect(() => () => ws.current?.close(), []);
  useEffect(() => {
    liste.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [satirlar.length]);

  const bitir = () => {
    ws.current?.close();
    ws.current = null;
    setDurum('kapali');
  };

  const baslat = async () => {
    if (durum !== 'kapali') return;
    setHata(null);
    setDurum('baglaniyor');
    let o: AsistanOturumu;
    try {
      o = await post<AsistanOturumu>(ASISTAN_OTURUM_YOLU, { kanal: 'yazili' });
    } catch (e) {
      setHata(errorMessage(e, dil));
      setDurum('kapali');
      return;
    }
    if (!elevenLabsAdresiMi(o.signedUrl)) {
      setHata(t('uzAsistan.adresHatasi'));
      setDurum('kapali');
      return;
    }
    const s = new WebSocket(o.signedUrl);
    ws.current = s;
    // Türkçe dışındaki dilde istem görüşme başında geçersiz kılınır: ajanın izni yoksa neden yazılır (kasadakiyle aynı)
    let acildi = false;
    let basladi = false;
    let reddedildi = false;
    s.onopen = () => {
      acildi = true;
      s.send(baslangicIletisi(o.dinamikDegiskenler, dil));
      setDurum('acik');
      ekle({ kim: 'sistem', metin: guncel.current.t('uzAsistan.baglandi') });
    };
    s.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      const olay = gelenOlay(ev.data);
      if (olay.tur === 'baslangic') basladi = true;
      else if (olay.tur === 'yok' && !basladi && gecersizKilmaReddi(ev.data)) reddedildi = true;
      else if (olay.tur === 'ping') s.send(pongIletisi(olay.id));
      else if (olay.tur === 'yanit') ekle({ kim: 'asistan', metin: olay.metin });
      else if (olay.tur === 'arac') {
        const g = guncel.current;
        // Kişinin rolü bu komutu verebilir mi (izleyici taslak görmez; yönetici Tükendi ve servis modunu yönetir)
        const yazabilir = g.rol !== 'izleyici' && uyeYapabilir(g.rol, 'urun.satis') && uyeYapabilir(g.rol, 'ayar.servis');
        const r = aracCagrisi(olay.ad, olay.parametreler, g.menu, yazabilir);
        if (r.tur === 'sayfa') g.sayfaAc(r.sayfa);
        if (r.tur === 'taslak') ekle({ kim: 'taslak', taslak: r.taslak, kurulum: g.kurulum, durum: 'bekliyor' });
        s.send(aracSonucuIletisi(olay.cagriId, r.mesaj, r.tur === 'hata'));
      }
    };
    s.onerror = () => setHata(guncel.current.t('uzAsistan.koptu'));
    s.onclose = (ev) => {
      if (ws.current === s) ws.current = null;
      const neden = dil === 'tr' ? null : kapanisNedeni({ acildi, basladi, reddedildi, neden: ev.reason });
      if (neden === 'asistan.kurulumYenile') setHata(guncel.current.t(neden));
      setDurum('kapali');
      ekle({ kim: 'sistem', metin: guncel.current.t('uzAsistan.bitti') });
    };
  };

  const yolla = (e: React.FormEvent) => {
    e.preventDefault();
    const m = metin.trim();
    if (!m || durum !== 'acik' || !ws.current) return;
    ws.current.send(kullaniciIletisi(m));
    ekle({ kim: 'ben', metin: m });
    setMetin('');
  };

  const uygula = async (id: number, x: Taslak, kurulum: string | undefined) => {
    // Ürün kimliği hazırlandığı kasanın menüsünden: başka şubeye gönderilmez
    if (kurulum !== panel.kurulum) {
      toast.err(t('uzAsistan.baskaSube'));
      vazgec(id);
      return;
    }
    try {
      await gonder(x.tur === 'ayar.servis' ? { tur: x.tur, veri: x.veri } : { tur: x.tur, veri: x.veri, ad: x.ad });
      setSatirlar((l) => l.map((s) => (s.id === id && s.kim === 'taslak' ? { ...s, durum: 'gonderildi' } : s)));
    } catch (err) {
      toast.err(errorMessage(err, dil));
    }
  };
  const vazgec = (id: number) => setSatirlar((x) => x.map((s) => (s.id === id && s.kim === 'taslak' ? { ...s, durum: 'vazgecildi' } : s)));

  return (
    <Card
      title={t('uzAsistan.baslik')}
      subtitle={t('uzAsistan.alt')}
      actions={
        durum === 'kapali' ? (
          <Button variant="secondary" icon={<Bot className="size-4" />} onClick={() => void baslat()}>
            {t('uzAsistan.ac')}
          </Button>
        ) : (
          <Button variant="ghost" loading={durum === 'baglaniyor'} onClick={bitir}>
            {t('uzAsistan.bitir')}
          </Button>
        )
      }
    >
      {hata && (
        <p role="alert" className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>
          {hata}
        </p>
      )}
      {satirlar.length > 0 && (
        <ol ref={liste} aria-label={t('uzAsistan.gorusme')} aria-live="polite" className="max-h-96 space-y-2 overflow-y-auto px-5 py-3">
          {satirlar.map((s) =>
            s.kim === 'taslak' ? (
              <li key={s.id} className="rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning">{t('uzAsistan.taslak')}</Badge>
                  <span className="min-w-0 flex-1 text-sm font-medium text-ink">{taslakMetni(s.taslak, t)}</span>
                </div>
                {s.durum === 'bekliyor' ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" onClick={() => void uygula(s.id, s.taslak, s.kurulum)}>
                      {t('uzAsistan.uygula')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => vazgec(s.id)}>
                      {t('uzAsistan.vazgec')}
                    </Button>
                  </div>
                ) : (
                  <p className={cn('mt-1', NOT)}>{s.durum === 'gonderildi' ? t('uzAsistan.gonderildi') : t('uzAsistan.vazgecildi')}</p>
                )}
              </li>
            ) : (
              <li key={s.id} className={cn('text-pretty text-sm', s.kim === 'ben' ? 'text-right text-ink' : s.kim === 'asistan' ? 'text-ink-2' : NOT)}>
                <span className="sr-only">{s.kim === 'ben' ? t('uzAsistan.siz') : s.kim === 'asistan' ? t('uzAsistan.asistan') : ''}</span>
                <span className={cn('inline-block max-w-[85%] whitespace-pre-wrap rounded-[var(--r-tile)] px-3 py-2 text-left', s.kim === 'ben' ? 'bg-[var(--admin-primary-soft)]' : s.kim === 'asistan' ? 'bg-[var(--k-well)]' : '')}>
                  {s.metin}
                </span>
              </li>
            ),
          )}
        </ol>
      )}
      {durum === 'acik' && (
        <form onSubmit={yolla} className="flex gap-2 border-t border-[var(--admin-divider)] px-5 py-3">
          <label htmlFor="asistan-metin" className="sr-only">
            {t('uzAsistan.yazin')}
          </label>
          <input
            id="asistan-metin"
            value={metin}
            maxLength={KULLANICI_EN_COK}
            onChange={(e) => setMetin(e.target.value)}
            placeholder={t('uzAsistan.ornek')}
            autoComplete="off"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-muted focus:border-[var(--admin-primary)] focus:shadow-[0_0_0_3px_var(--admin-primary-soft)] focus:outline-none"
          />
          <Button type="submit" variant="primary" icon={<Send className="size-4" />} disabled={!metin.trim()}>
            {t('uzAsistan.gonder')}
          </Button>
        </form>
      )}
      <p className={cn('px-5 py-3', NEDEN)}>
        {t('uzAsistan.not')}
      </p>
    </Card>
  );
}
