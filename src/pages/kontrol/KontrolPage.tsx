import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, KeyRound, ShieldCheck, Store, UserRound, UsersRound, UtensilsCrossed } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { GUN_SONU_OMRU_MS, type KomutIstegi, type KomutTuru, type KontrolFiyatIzi, type KontrolGecmisi, type KontrolPaneli, kontrolVergisiOku } from '@shared/kontrol';
import type { Role } from '@shared/permissions';
import { GunSatiri } from '@/components/GunSatiri';
import { buttonClass } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, FLOAT_CARD, Notice, RAIL_FADE, Skeleton, useRail } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { ApiError } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type Dil, HesapDilinde, useDilDegeri, useHesapDili, useHesapT, useT } from '@/lib/dil';
import { DENEME_YERI, DOWNLOAD_PATH, MERKEZ_PATH } from '@/lib/download';
import { useTick } from '@/lib/hooks';
import { komutGonder, komutIptal, kontrolAnahtari, kontrolDurumSorgusu } from '@/lib/kontrol';
import { REMOTE, remoteShopsQuery, storedShop, tumuQuery } from '@/lib/remote';
import { subeEtiketiOf, type TumuSube } from '@shared/uzaktan-sube';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { confirmLeave } from '@/lib/unsavedGuard';
import { guncellemeNotu } from '@/lib/uzaktan-metni';
import { EkipSekmesi } from './EkipSekmesi';
import { ErisimSekmesi } from './ErisimSekmesi';
import { GecmisSekmesi } from './GecmisSekmesi';
import { HesapSekmesi } from './HesapSekmesi';
import { KasaSekmesi } from './KasaSekmesi';
import { AsistanPaneli } from './AsistanPaneli';
import { MenuSekmesi } from './MenuSekmesi';
import { NOT, type SekmeProps } from './ortak';
import { RollerSekmesi } from './RollerSekmesi';
import {
  bekleyenBitirme,
  bekleyenHaritasi,
  denemeyiBitirdi,
  gecerliDurum,
  type GecmeyenIslem,
  gecmeyenNedeni,
  genelNeden,
  gorulmeMetni,
  hedefBulucu,
  hesapDuyurulari,
  hizliKomutVar,
  islemNedeni,
  kasaCevrimici,
  type Sekme,
  sekmeEtiketi,
  sekmeler,
  sekmeSec,
  secenekGruplari,
  siraMetni,
  urunSatirlari,
  uygulananHaritasi,
} from './yardimci';

const SEKME_IKON: Record<Sekme, ReactNode> = {
  ekip: <UsersRound aria-hidden="true" />,
  roller: <ShieldCheck aria-hidden="true" />,
  menu: <UtensilsCrossed aria-hidden="true" />,
  kasa: <Store aria-hidden="true" />,
  erisim: <KeyRound aria-hidden="true" />,
  gecmis: <History aria-hidden="true" />,
  hesap: <UserRound aria-hidden="true" />,
};

/** Biten işlemden sonra menü özetinin yeniden sorulduğu anlar: hemen ve kasanın bir sonraki itmesinden sonra */
const MENU_YENILE_MS = [0, 30_000];
/** Sonucu beklenen (kuyruktan düşmüş, geçmişte henüz görünmeyen) en çok bu kadar işlem izlenir */
const IZLENEN_EN_COK = 100;

/**
 * AsilPOS Uzaktan › Uzaktan yönetim (docs/UZAKTAN-YONETIM.md): kasanın personeli, PIN'leri, rol yetkileri, Tükendi'si ve
 * servis modu telefondan. Her değişiklik buluttaki kuyruğa girer, kasa Merkez nabzında alır ve kasadaki yönetim
 * ekranının kurallarıyla uygular; ekranda "Bekliyor → Uygulandı / Reddedildi" görünür. Sahip burada panele kimin
 * gireceğini de belirler (Erişim). Rol kapısı arayüzde de var (izleyici yalnız görür, yönetici patron hesabına ve rol
 * yetkilerine dokunamaz); asıl denetim bulutta ve kasada
 */
export default function KontrolPage() {
  const qc = useQueryClient();
  const q = useQuery(kontrolDurumSorgusu);
  const boot = useBoot();
  const shops = useQuery({ ...remoteShopsQuery, enabled: REMOTE });
  // Kasanın son sipariş ve gün sonu saati (UZ2): "Tümü" okumasıyla (şubeler tek yanıtta); yoklama yok, açılınca, odağa
  // dönünce ve işlem bitince okunur. Gelmezse satır yazılmaz
  const gunSorgusu = useQuery({ ...tumuQuery, enabled: REMOTE, staleTime: 5 * 60_000, refetchInterval: false, refetchOnWindowFocus: false });
  const [params, setParams] = useSearchParams();
  const now = useTick(30_000);
  const p = q.data;
  const rol = p?.ben.rol;
  const t = useT();
  const hesapT = useHesapT();
  const dil = useDilDegeri();
  const hesapDili = useHesapDili();
  const { duyuruCevirisi, sonucDuyurusu } = useMemo(() => hesapDuyurulari(hesapT, dil), [hesapT, dil]);
  // Hesabım (iki adımlı giriş) yalnız üye girişinde: parolalı girişin hesabı yok. Panel gelmeden açık sayılır (adresteki
  // ?sekme=hesap yüklenirken Ekip'e düşmesin)
  const uye = !p || p.demo || p.ben.eposta != null;
  const liste = sekmeler(rol, uye);
  const sekme = sekmeSec(params.get('sekme'), rol, uye);
  const rail = useRail<HTMLDivElement>(`${sekme}:${liste.length}`);
  const durum = gecerliDurum(p?.durum);
  const bitirme = p && bekleyenBitirme(p);
  // Kartın başlığı panelin kasası: birden çok şubede hangi kasaya işlem gideceği burada yazar (seçicinin adıyla)
  const panelSubesi = shops.data?.find((s) => s.id === (p?.kurulum ?? storedShop()));
  const coklu = (shops.data?.length ?? 0) > 1;
  // Panelin kasasının satırı: kurulum kimliği dükkân kimliğidir; kimlik gelmediyse (eski bulut) tek şubeli kurulumda tek satır
  const gunSubeleri = gunSorgusu.data?.subeler ?? [];
  const gunSubesi = gunSubeleri.find((x) => x.id === (p?.kurulum ?? storedShop())) ?? (gunSubeleri.length === 1 ? gunSubeleri[0] : undefined);
  const dukkan = (panelSubesi && coklu ? subeEtiketiOf(panelSubesi, t) : null) || boot.branch?.name || panelSubesi?.ad || boot.settings.businessName || 'Kafe';

  // Sekme adreste (?sekme=): yenileyince ve paylaşılan bağlantıda aynı sekme açılır. Roller'de kaydedilmemiş değişiklik
  // varken sekme değişmeden önce sorulur (sekme değişince taslak gider)
  const navigate = useNavigate();
  const sec = async (s: Sekme) => {
    if (s === sekme || !(await confirmLeave())) return;
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (s === 'ekip') n.delete('sekme');
        else n.set('sekme', s);
        return n;
      },
      { replace: true },
    );
  };

  // Bekleyen işlemin satırı: ürün ve seçenek adları menü özetinden, kişiler kasanın özetinden
  const bul = useMemo(
    () =>
      hedefBulucu({
        personel: durum?.personel.map((k) => ({ id: k.id, ad: k.ad })) ?? [],
        urun: urunSatirlari(boot).map((u) => ({ id: u.id, ad: u.ad })),
        secenek: secenekGruplari(boot).flatMap((g) => g.secenekler.map((s) => ({ id: s.id, ad: s.ozetAdi }))),
      }),
    [durum?.personel, boot],
  );
  const bekleyen = useMemo(() => bekleyenHaritasi(p?.bekleyen ?? [], bul), [p?.bekleyen, bul]);
  const uygulanan = useMemo(() => uygulananHaritasi(p?.gecmis ?? [], boot.serverTime, bul), [p?.gecmis, boot.serverTime, bul]);

  // Bir işlem bitince (kuyruktan düştü) menü özeti hemen ve kasanın bir sonraki itmesinden sonra yeniden sorulur
  // (değişmediyse 304): Tükendi'nin yeni hâli 5 dakikalık yoklamayı beklemesin. Sonucu da duyurulur: reddedilen işlem
  // satırdaki "Bekliyor" rozeti düşünce uygulanmış gibi görünmesin (toast, ekran okuyucu ve Geçmiş'te kırmızı sayı)
  const onceki = useRef<string[]>([]);
  const sonucuBeklenen = useRef(new Set<string>());
  const zamanlar = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [yeniRet, setYeniRet] = useState<string[]>([]);
  const [duyuru, setDuyuru] = useState('');
  // Uygulanan bitirme: kartı kalkar, sonucu Kasa sekmesinde sayfadan çıkılana dek durur (kasa değişirse o kasanınki değildir)
  const [denemeSonucu, setDenemeSonucu] = useState<{ kurulum: string | undefined; g: KontrolGecmisi } | null>(null);
  const bekleyenIdler = (p?.bekleyen ?? []).map((b) => b.id).join(',');
  const gecmis = p?.gecmis;
  useEffect(() => {
    const simdi = bekleyenIdler ? bekleyenIdler.split(',') : [];
    const dusen = onceki.current.filter((id) => !simdi.includes(id));
    onceki.current = simdi;
    if (dusen.length) {
      for (const ms of MENU_YENILE_MS) {
        zamanlar.current.push(setTimeout(() => void qc.invalidateQueries({ queryKey: ['bootstrap'] }), ms));
        // Gün sonu uygulandıysa kasa özeti bir sonraki itmede getirir: satır da o anlarda yeniden sorulur
        zamanlar.current.push(setTimeout(() => void qc.invalidateQueries({ queryKey: tumuQuery.queryKey }), ms));
      }
      for (const id of dusen) sonucuBeklenen.current.add(id);
      // Sonucu hiç gelmeyen (geçmişten taşmış) kimlik birikmesin
      for (const id of [...sonucuBeklenen.current].slice(0, Math.max(0, sonucuBeklenen.current.size - IZLENEN_EN_COK))) sonucuBeklenen.current.delete(id);
    }
    // Kuyruktan düşen işlemin sonucu geçmişte (aynı yanıtta ya da bir sonrakinde): iptal sessiz, öteki duyurulur
    const retler: string[] = [];
    const metinler: string[] = [];
    for (const id of [...sonucuBeklenen.current]) {
      const g = gecmis?.find((x) => x.id === id);
      if (!g) continue;
      sonucuBeklenen.current.delete(id);
      // Hesap sekmelerinin ve Sürüm kartının işlemi hesabın dilinde duyurulur (ekranı gibi; sonucDuyurusu)
      const sonuc = sonucDuyurusu(g, t);
      if (!sonuc) continue;
      if (denemeyiBitirdi(g)) setDenemeSonucu({ kurulum: p?.kurulum, g });
      if (sonuc.ton === 'err') retler.push(id);
      metinler.push(sonuc.duyuru);
      (sonuc.ton === 'err' ? toast.err : toast.ok)(sonuc.bildirim, sonuc.sure ? { duration: sonuc.sure } : undefined);
    }
    if (retler.length) setYeniRet((x) => [...x, ...retler]);
    if (metinler.length) setDuyuru(metinler.join('. '));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dil değişince eski sonuç yeniden duyurulmaz
  }, [bekleyenIdler, gecmis, qc]);
  useEffect(() => () => zamanlar.current.forEach(clearTimeout), []);
  // Geçmiş açıkken (ya da açılınca) görülmemiş ret sayısı sıfırlanır
  useEffect(() => {
    if (sekme === 'gecmis' && yeniRet.length) setYeniRet([]);
  }, [sekme, yeniRet.length]);

  // Deneme şeridindeki düğmeyle gelindi (#deneme): Kasa sekmesindeki kart görünür olsun. Şeride yeniden basmak da getirir
  // (konumun anahtarı değişir); sekme değişince adresteki iz düşer
  const { hash, key: konum } = useLocation();
  const yuklendi = !!p;
  useEffect(() => {
    if (!yuklendi || sekme !== 'kasa' || hash !== `#${DENEME_YERI}`) return;
    const kart = document.getElementById(DENEME_YERI);
    kart?.scrollIntoView({ block: 'start' });
    kart?.focus({ preventScroll: true });
  }, [yuklendi, sekme, hash, konum]);

  const panelKasa = p?.kasa;
  const hedef = p?.kurulum;
  const hizli = hizliKomutVar(durum);
  // Geçmiş'in "Önceki fiyata dön"ü (K1): Menü sekmesine geçilir, fiyat penceresi önceki fiyatla açılır
  const [dolgu, setDolgu] = useState<KontrolFiyatIzi | null>(null);
  // Duyurular ekranın dilinde; hesap sekmeleri (Ekip, Roller), asistan ve Kasa sekmesindeki Sürüm kartı hesabın
  // dilinde (Sürüm kartı türüne göre, duyuruCevirisi)
  const gonderIle = useCallback(
    (ekranT: typeof t, ekranDili: Dil) => async (istek: KomutIstegi, secenek?: { sessiz?: boolean }) => {
      const tt = duyuruCevirisi(istek.tur, ekranT);
      // Komut panelin gösterdiği kasaya: seçim o arada değiştiyse bulut reddeder (hedef_uyusmuyor), başka kasaya gitmez
      // Ürün komutu seçili kasanın vergi görüntüsüyle (KS23; Türkiye kasasında yok: bugünkü doğrulama)
      const r = await komutGonder({ ...istek, ...(hedef ? { hedef } : {}) }, undefined, kontrolVergisiOku(durum?.vergi));
      // Satır hemen "Bekliyor" olsun; kasa çevrimiçiyse yoklama 15 sn'ye iner
      qc.setQueryData<KontrolPaneli>(kontrolAnahtari.durum, (d) => (d && !d.bekleyen.some((b) => b.id === r.komut.id) ? { ...d, bekleyen: [...d.bekleyen, r.komut] } : d));
      void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      // Tek duyuru (sekme ayrıca duyurmaz): kasa kapalıysa "5 dakikada" sözü verilmez, süresi işleme göre (siraMetni)
      // Hızlı komut sorusunu bilen kasada (K1) süre "genelde 1 dk"
      const sira = siraMetni(istek.tur, kasaCevrimici(panelKasa?.sonGorulme, Date.now()), hizli, tt);
      // `sessiz`: çağıran kendi iletisini verir (geri almanın ters isteği). "Gün sonu al ve güncelle"de kanalın son sürümü
      // kasanın menü kipini bilmiyorsa (MO-51a) güncelleme gönderilmedi: gün sonu yine alınır, neden aynı duyuruda
      const kip = guncellemeNotu(r.guncelleme, ekranDili);
      if (!secenek?.sessiz) {
        if (kip) toast.warn(`${sira.metin}. ${kip}`);
        else (sira.ton === 'ok' ? toast.ok : toast.warn)(sira.metin);
      }
      return r.komut;
    },
    [qc, panelKasa?.sonGorulme, hedef, hizli, durum?.vergi, duyuruCevirisi],
  );
  const gonder = useMemo(() => gonderIle(t, dil), [gonderIle, t, dil]);
  const gonderHesap = useMemo(() => gonderIle(hesapT, hesapDili), [gonderIle, hesapT, hesapDili]);

  // Bekleyen işlemi satırın kendi düğmesiyle geri almak (son niyet, yardimci.ts sonNiyet): Geçmiş'teki İptal'in ucu.
  // Kasaya gitmiş (409 delivered) ya da artık kuyrukta olmayan (404) işlem geri döner, çağıran ters isteği gönderir
  const geriAl = useCallback(
    async (komutlar: KontrolGecmisi[]) => {
      const gecmeyen: GecmeyenIslem[] = [];
      try {
        for (const k of komutlar) {
          try {
            const r = await komutIptal(k.id, hedef);
            qc.setQueryData<KontrolPaneli>(kontrolAnahtari.durum, (d) => d && { ...d, bekleyen: d.bekleyen.filter((b) => b.id !== k.id), gecmis: r.komut ? [r.komut, ...d.gecmis.filter((g) => g.id !== r.komut.id)] : d.gecmis });
          } catch (e) {
            const gecmeme = gecmeyenNedeni(e);
            if (!gecmeme) throw e;
            gecmeyen.push({ ...k, gecmeme });
          }
        }
      } finally {
        void qc.invalidateQueries({ queryKey: kontrolAnahtari.durum });
      }
      return gecmeyen;
    },
    [qc, hedef],
  );

  // Mağaza şubesinin sekmeleri (Menü, Kasa) ekranın dilinde; hesap sekmeleri (Ekip, Roller, Erişim, Geçmiş, Hesabım)
  // hesabın dilinde, seçilmediyse Türkçe (S-08; `HesapDilinde`): nedenleri, duyuruları ve ortak bileşenleriyle. Asistan
  // henüz çevrilmedi: Türkçe
  const genel = p ? genelNeden(p, t) : null;
  const neden = useCallback((tur: KomutTuru, hedefRoller?: (Role | undefined)[]) => (p ? islemNedeni(p, tur, hedefRoller, t) : t('kontrol.yukleniyor')), [p, t]);
  const nedenHesap = useCallback((tur: KomutTuru, hedefRoller?: (Role | undefined)[]) => (p ? islemNedeni(p, tur, hedefRoller, hesapT) : hesapT('kontrol.yukleniyor')), [p, hesapT]);
  const ortak: SekmeProps | null = p ? { panel: p, durum, genel, neden, bekleyen, uygulanan, gonder, geriAl, dukkan } : null;
  const ortakHesap: SekmeProps | null = p ? { panel: p, durum, genel: genelNeden(p, hesapT), neden: nedenHesap, bekleyen, uygulanan, gonder: gonderHesap, geriAl, dukkan } : null;

  // Ekranın sekmeleri: tablette ve bilgisayarda üst çubuğun ortasında, telefonda başlığın altında yatay kayan şerit;
  // seçili sekme şeritte görünür kalır (?sekme=gecmis ile açılınca da), gizli içeriğin kenarı solar (useRail)
  const menu = (
    <div ref={rail} role="tablist" aria-label={t('kontrol.bolumler')} className={cn('lp-menu', RAIL_FADE)}>
      {liste.map((s) => (
        // relative: sayının ekran okuyucu eki (sr-only, mutlak konumlu) şeridin kaydırma kabında kalsın; yoksa sahnenin
        // başlığına göre konumlanıp sayfayı yana taşırırdı
        <button key={s} id={`kontrol-sekme-${s}`} type="button" role="tab" aria-selected={sekme === s} aria-controls="kontrol-paneli" onClick={() => void sec(s)} className="lp-menu-item relative">
          {SEKME_IKON[s]}
          <span className="min-w-0 flex-1 truncate">{sekmeEtiketi(s, t, hesapT)}</span>
          {s === 'gecmis' && sekme !== 'gecmis' && yeniRet.length > 0 && (
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--admin-danger-soft)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--admin-danger-ink)]">
              {yeniRet.length}
              <span className="sr-only">{t('kontrol.sekme.yeniRet')}</span>
            </span>
          )}
          {s === 'gecmis' && !!p?.bekleyen.length && (
            <span className="n">
              {p.bekleyen.length}
              <span className="sr-only">{t('kontrol.sekme.bekleyen')}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  );

  return (
    // Telefonda ekranın adını kabuğun üst şeridi yazar (sahnedeki başlık ekran okuyucuda kalır), açıklama görünür
    <Stage name={t('kontrol.baslik')} sub={t('kontrol.altBaslik')} leafLabel={t('kontrol.baslik')} float menu={menu}>
      {/* Tek sütun en çok yaprak kadar (minmax(0, 1fr)): uzun kategori adlı seçici ya da e-posta kartı yapraktan taşırmasın */}
      <div className="lp-leaf-pad grid grid-cols-[minmax(0,1fr)] gap-[var(--grid-gap)]">
        {q.isPending ? (
          <div role="status" aria-label={t('kontrol.yukleniyorUc')} className="grid gap-[var(--grid-gap)]">
            <Skeleton className="h-28 rounded-[var(--r-card)]" />
            <Skeleton className="h-64 rounded-[var(--r-card)]" />
          </div>
        ) : !p || !ortak || !ortakHesap ? (
          q.error instanceof ApiError && q.error.code === 'remote_admin' ? (
            // Parolasız görünüm: gerçek giriş yok, yeniden denemek bir şey değiştirmez
            <EmptyState className={FLOAT_CARD} icon={<KeyRound />} title={t('kontrol.parolasiz.baslik')}>
              {t('kontrol.parolasiz.metin')}
            </EmptyState>
          ) : (
            <ErrorState className={FLOAT_CARD} title={t('kontrol.acilamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
          )
        ) : (
          <>
            {/* İşlem sonuçları ekran okuyucuya (toast'a ek olarak) */}
            <div aria-live="polite" className="sr-only">
              {duyuru}
            </div>
            <KasaKarti panel={p} dukkan={dukkan} now={now} coklu={coklu} gun={gunSubesi} />
            {p.demo ? (
              <Notice tone="info" role="note">
                {t('kontrol.uyari.ornek')}
              </Notice>
            ) : p.ben.rol === 'izleyici' ? (
              <Notice tone="info" role="note" title={t('kontrol.neden.izleyici')}>
                {t('kontrol.uyari.izleyici')}
              </Notice>
            ) : !durum && !p.kasa ? (
              // Kasa Merkez'e hiç bağlanmadı: güncellenecek bir kasa yok, önce program kurulur
              <Notice
                tone="warn"
                title={t('kontrol.neden.bagliDegil')}
                action={
                  <Link to={DOWNLOAD_PATH} className={buttonClass('secondary', 'sm')}>
                    {t('kontrol.uyari.indir')}
                  </Link>
                }
              >
                {t('kontrol.uyari.bagliDegil')}
              </Notice>
            ) : !durum ? (
              p.ben.rol === 'sahip' ? (
                <Notice
                  tone="warn"
                  title={t('kontrol.neden.guncelDegil')}
                  action={
                    <Link to={MERKEZ_PATH} className={buttonClass('secondary', 'sm')}>
                      {t('kontrol.uyari.merkezeGit')}
                    </Link>
                  }
                >
                  {t('kontrol.uyari.guncelDegilSahip')}
                </Notice>
              ) : (
                <Notice tone="warn" title={t('kontrol.neden.guncelDegil')}>
                  {t('kontrol.uyari.guncelDegil')}
                </Notice>
              )
            ) : !durum.acik ? (
              <Notice tone="warn" title={t('kontrol.neden.kapali')}>
                {t('kontrol.uyari.kapali')}
              </Notice>
            ) : genel ? (
              <Notice tone="warn" title={t('kontrol.uyari.yeniSurum')}>
                {t('kontrol.uyari.yeniSurumMetin')}
              </Notice>
            ) : !kasaCevrimici(p.kasa?.sonGorulme, now) ? (
              <Notice tone="warn" title={t('kontrol.uyari.cevrimdisi')}>
                {!bitirme ? t('kontrol.uyari.cevrimdisiMetin') : bitirme.teslim ? t('kontrol.uyari.cevrimdisiDenemeAlindi') : t('kontrol.uyari.cevrimdisiDeneme', { dk: GUN_SONU_OMRU_MS / 60_000 })}
              </Notice>
            ) : null}
            <div role="tabpanel" id="kontrol-paneli" aria-labelledby={`kontrol-sekme-${sekme}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[var(--grid-gap)]">
              {sekme === 'menu' && <MenuSekmesi {...ortak} dolgu={dolgu} dolguBitti={() => setDolgu(null)} />}
              {sekme === 'kasa' && <KasaSekmesi {...ortak} denemeSonucu={denemeSonucu && denemeSonucu.kurulum === p.kurulum ? denemeSonucu.g : null} />}
              {/* Hesabın sekmeleri seçili şubeden bağımsız, hesabın dilinde (S-08) */}
              <HesapDilinde>
                {sekme === 'ekip' && <EkipSekmesi {...ortakHesap} />}
                {sekme === 'roller' && <RollerSekmesi {...ortakHesap} />}
                {sekme === 'erisim' && <ErisimSekmesi panel={p} />}
                {sekme === 'hesap' && <HesapSekmesi panel={p} />}
                {sekme === 'gecmis' && (
                  <GecmisSekmesi
                    panel={p}
                    onOncekiFiyat={(iz) => {
                      setDolgu(iz);
                      void sec('menu');
                    }}
                  />
                )}
              </HesapDilinde>
            </div>
            {/* Kasa Asistanı (KEL-2): yazılı sohbet ve taslaklar; yalnız bulutta kuruluyken (anahtarsız hiç görünmez), örnek
                görünümde yok (oturum ucu da reddeder) */}
            {!p.demo && p.asistan && (
              <HesapDilinde>
                <AsistanPaneli
                  panel={p}
                  gonder={gonderHesap}
                  sayfaAc={(s) => (s === 'raporlar' ? void navigate('/raporlar') : void sec(s))}
                />
              </HesapDilinde>
            )}
          </>
        )}
      </div>
    </Stage>
  );
}

/** Sayfanın başı: dükkân, kasanın son görülmesi ve sürümü, uzaktan yönetimin kasadaki anahtarı, teslim süresi */
function KasaKarti({ panel, dukkan, now, coklu, gun }: { panel: KontrolPaneli; dukkan: string; now: number; coklu: boolean; gun: TumuSube | undefined }) {
  const t = useT();
  const dil = useDilDegeri();
  const kasa = panel.kasa;
  const durum = gecerliDurum(panel.durum);
  const online = kasaCevrimici(kasa?.sonGorulme, now);
  // Geri al yalnız sahibin gördüğü karttadır: öbür üyelere söylenmez
  const bitirme = bekleyenBitirme(panel);
  const denemeNotu = bitirme && (bitirme.teslim ? t('kontrol.kart.notDenemeAlindi') : [t('kontrol.kart.notDeneme', { dk: GUN_SONU_OMRU_MS / 60_000 }), panel.ben.rol === 'sahip' && t('kontrol.kart.notDenemeGeriAl')].filter(Boolean).join('. '));
  return (
    <section aria-label={t('kontrol.sekme.kasa')} className={cn(FLOAT_CARD, 'p-5')}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold leading-6 tracking-[-0.015em]">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', online ? 'bg-[var(--admin-success)]' : 'bg-[var(--admin-text-mute)]')} />
            <span className="truncate">{dukkan}</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {kasa
              ? joinMeta([online ? t('kontrol.kart.cevrimici') : t('kontrol.kart.sonGorulme', { ne: gorulmeMetni(kasa.sonGorulme, now, t, dil) }), kasa.surum ? t('kontrol.kart.surum', { surum: kasa.surum }) : t('kontrol.kart.surumYok'), kasa.gunAcik == null ? null : kasa.gunAcik ? t('kontrol.kart.gunAcik') : t('kontrol.kart.gunKapali')])
              : t('kontrol.kart.bagliDegil')}
          </p>
          {/* Son sipariş ve son gün sonu (UZ2): kasa çevrimdışıysa verinin hangi andan olduğu da yazılır */}
          {gun && <GunSatiri gun={gun.gun} gunAcik={gun.gunAcik} at={gun.at} className="mt-0.5" />}
        </div>
        {durum ? (
          <Badge tone={durum.acik ? 'success' : 'warning'} dot>
            {durum.acik ? t('kontrol.kart.acik') : t('kontrol.kart.kapali')}
          </Badge>
        ) : (
          <Badge tone="warning">{kasa ? t('kontrol.neden.guncelDegil') : t('kontrol.kart.bagliDegilRozet')}</Badge>
        )}
      </div>
      <p className={cn('mt-3 border-t border-[var(--admin-divider)] pt-3', NOT)}>
        {coklu && t('kontrol.kart.yalnizBuKasa', { dukkan })}
        {denemeNotu || (online || !kasa ? t('kontrol.kart.notCevrimici') : t('kontrol.kart.notCevrimdisi'))}
      </p>
    </section>
  );
}
