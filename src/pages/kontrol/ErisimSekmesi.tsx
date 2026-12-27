import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Lock, ShieldCheck, ShieldOff, Store, UserMinus } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { DAVET_ROLLERI, type DavetRolu, type DavetYaniti, type KontrolPaneli, type UzaktanUye } from '@shared/kontrol';
import { DIL_ADI, type Dil, DILLER, gecerliDil } from '@shared/dil';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useUzaktanT } from '@/lib/magaza-dili';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useFinePointer } from '@/lib/hooks';
import { kontrolAnahtari, uyeDavetEt, uyeIkiAdimSifirla, uyeKaldir, uyelerSorgusu, uyeRolDegistir } from '@/lib/kontrol';
import { type RemoteShop, remoteShopsQuery } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { AsistanKarti } from './AsistanKarti';
import { FormAlti, FormHatasi, NEDEN, NOT, SATIR } from './ortak';
import { istekKapsami, kapsamdan, SECILMEDI, type SubeKapsami } from './subeKapsami';
import { kapsamMetni, secimHatasi, SubeFormu, SubeSecimi } from './SubeSecimi';
import { ALAN_ADI } from '@shared/eski-adlar';

const EPOSTA_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Erişim (yalnız sahip): internetteki panele kim girer. Sahip e-posta ve rol (Yönetici ya da Yalnız görür) seçer; kişiye
 * bir kez görünen davet kodu verilir. Kişinin göreceği şubeler davette sorulur, satırından değişir (SubeSecimi.tsx). Kasadaki Patron paneli yetkisinden ayrıdır: o, kasadaki ekranı açar. Ortamda
 * (Vercel) tanımlı sahip kilitlidir: panelden değiştirilmez, kaldırılmaz
 */
export function ErisimSekmesi({ panel }: { panel: KontrolPaneli }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const q = useQuery(uyelerSorgusu);
  // Pencere: yeni kişi ya da davet bekleyen kişiye yeni kod (önceki kod geçersiz olur)
  const [ekle, setEkle] = useState<{ eposta: string; rol: DavetRolu; kapsam: SubeKapsami; dil?: Dil } | null>(null);
  const [subeUyesi, setSubeUyesi] = useState<UzaktanUye | null>(null);
  const dukkanlar = useQuery(remoteShopsQuery).data ?? [];
  const [mesgul, setMesgul] = useState<string | null>(null);
  // Parolalı girişte (e-postasız oturum) üyelik kapalıdır: davet edilen kişi giremez
  const uyelikKapali = !panel.demo && panel.ben.eposta == null;
  const kapali = panel.demo ? t('kontrol.neden.ornek') : uyelikKapali ? t('hesap.erisim.uyelikKapali') : null;
  const uyeler = [...(q.data?.uyeler ?? [])].sort((a, b) => Number(b.sabit) - Number(a.sabit) || a.eposta.localeCompare(b.eposta, 'tr'));

  const yenile = () => {
    void qc.invalidateQueries({ queryKey: kontrolAnahtari.uyeler });
    // Geçmiş'teki panel erişimi listesi: sekme açılınca yeniden okunsun
    void qc.invalidateQueries({ queryKey: kontrolAnahtari.uyeGecmis });
  };
  const rolDegistir = async (u: UzaktanUye, rol: DavetRolu) => {
    if (rol === u.rol) return;
    setMesgul(u.eposta);
    try {
      await uyeRolDegistir(u.eposta, rol);
      toast.ok(t('hesap.erisim.rolDegisti', { eposta: u.eposta, rol: t(`hesap.uyeRol.${rol}`) }));
      yenile();
    } catch (e) {
      toast.err(errorMessage(e, dil));
    } finally {
      setMesgul(null);
    }
  };
  const kaldir = async (u: UzaktanUye) => {
    const ok = await confirmDialog({
      title: t('hesap.erisim.kaldirSoru', { eposta: u.eposta }),
      body: u.durum === 'davet' ? t('hesap.erisim.kaldirDavet') : t('hesap.erisim.kaldirUye'),
      confirmLabel: t('ui.kaldir'),
      dil,
    });
    if (!ok) return;
    setMesgul(u.eposta);
    try {
      await uyeKaldir(u.eposta);
      toast.ok(t('hesap.erisim.kaldirildi', { eposta: u.eposta }));
      yenile();
    } catch (e) {
      toast.err(errorMessage(e, dil));
    } finally {
      setMesgul(null);
    }
  };

  // Telefonunu kaybeden kişinin iki adımlı girişi (yalnız sahip, kendisi değil): kişi yalnız parolasıyla girer, oturumu düşmez
  const ikiAdimSifirla = async (u: UzaktanUye) => {
    const ok = await confirmDialog({ title: t('ikiAdim.sifirla.soru', { eposta: u.eposta }), body: t('ikiAdim.sifirla.govde'), confirmLabel: t('ikiAdim.sifirla.onay'), dil });
    if (!ok) return;
    setMesgul(u.eposta);
    try {
      await uyeIkiAdimSifirla(u.eposta);
      toast.ok(t('ikiAdim.sifirlandi', { eposta: u.eposta }));
      yenile();
    } catch (e) {
      toast.err(errorMessage(e, dil));
    } finally {
      setMesgul(null);
    }
  };

  return (
    <>
      {uyelikKapali ? (
        <Notice tone="warn" role="note" title={t('hesap.erisim.uyelikKapali')}>
          {t('hesap.erisim.uyelikKapaliNot')}
        </Notice>
      ) : (
        <Notice tone="info" role="note">
          {t('hesap.erisim.not')}
        </Notice>
      )}
      <Card
        title={t('hesap.erisim.baslik')}
        subtitle={q.data ? t('hesap.erisim.sayi', { n: uyeler.length }) : undefined}
        actions={
          <Button variant="primary" disabled={!!kapali} title={kapali ?? undefined} onClick={() => setEkle({ eposta: '', rol: 'yonetici', kapsam: SECILMEDI })}>
            {t('hesap.erisim.ekle')}
          </Button>
        }
      >
        {q.isPending ? (
          <ListSkeleton rows={3} />
        ) : q.isError && !q.data ? (
          <ErrorState compact title={t('hesap.erisim.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : uyeler.length === 0 ? (
          <EmptyState compact title={t('hesap.erisim.yok')}>
            {uyelikKapali ? t('hesap.erisim.yokKapali') : t('hesap.erisim.yokMetin')}
          </EmptyState>
        ) : (
          <ul>
            {uyeler.map((u) => (
              <UyeSatiri
                key={u.eposta}
                uye={u}
                ben={panel.ben.eposta}
                kapali={kapali}
                mesgul={mesgul === u.eposta}
                onRol={(r) => void rolDegistir(u, r)}
                onKaldir={() => void kaldir(u)}
                onIkiAdimSifirla={() => void ikiAdimSifirla(u)}
                onYeniKod={() => setEkle({ eposta: u.eposta, rol: u.rol === 'izleyici' ? 'izleyici' : 'yonetici', kapsam: kapsamdan(u.subeler), dil: u.dil })}
                dukkanlar={dukkanlar}
                onSube={() => setSubeUyesi(u)}
              />
            ))}
          </ul>
        )}
      </Card>
      {/* Kasa Asistanı (yalnız sahip; bu sekme de yalnız sahibe görünür): aç/kapat, deneme, günlük sınır, ortam var/yok */}
      <AsistanKarti />
      {ekle && <DavetFormu ilk={ekle} onClose={() => setEkle(null)} onDavet={yenile} />}
      {subeUyesi && <SubeFormu uye={subeUyesi} onClose={() => setSubeUyesi(null)} onKayit={yenile} />}
    </>
  );
}

function UyeSatiri({
  uye: u,
  ben,
  kapali,
  mesgul,
  onRol,
  onKaldir,
  onIkiAdimSifirla,
  onYeniKod,
  dukkanlar,
  onSube,
}: {
  uye: UzaktanUye;
  ben: string | null;
  kapali: string | null;
  mesgul: boolean;
  onRol: (r: DavetRolu) => void;
  onKaldir: () => void;
  onIkiAdimSifirla: () => void;
  onYeniKod: () => void;
  dukkanlar: RemoteShop[];
  onSube: () => void;
}) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  // E-posta Türkçe kurala göre küçültülmez (I → ı olurdu)
  const kendisi = !!ben && ben.toLowerCase() === u.eposta.toLowerCase();
  // İki adımı sahip başkası için sıfırlar (ortamdaki öteki sahip dahil); kendisininkini Hesabım'dan kapatır
  const sifirlanir = !!u.ikiAdim && !kendisi;
  // Öteki sahibin sahiplikten çıkınca kalacağı rol ve şubeler önceden yazılır (üyeliği açıksa)
  const cikincaYazilir = u.sabit && !kendisi && u.durum === 'aktif';
  const iz = u.ikiAdimSifirlama;
  const durum = u.durum === 'davet' ? (u.davetBitis ? t('hesap.erisim.davetSonGun', { tarih: tarihSaat(u.davetBitis, dil) }) : t('hesap.erisim.davetBekliyor')) : t('personel.etkin');
  return (
    <li className={cn(SATIR, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
      <div className="min-w-0 flex-[1_1_14rem]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{u.eposta}</span>
          {kendisi && <Badge tone="primary">{t('personel.siz')}</Badge>}
          {u.sabit && (
            <Badge>
              <Lock aria-hidden="true" className="size-3" />
              {t(`hesap.uyeRol.${u.rol}`)}
            </Badge>
          )}
          {u.ikiAdim && (
            <Badge tone="success">
              <ShieldCheck aria-hidden="true" className="size-3" />
              {t('ikiAdim.rozet')}
            </Badge>
          )}
        </div>
        <p className="mt-0.5 text-[13px] text-muted">{durum}</p>
        {!u.sabit && <p className="mt-0.5 text-pretty text-[13px] text-muted [overflow-wrap:anywhere]">{kapsamMetni(u.subeler, dukkanlar, t)}</p>}
        {u.cikinca && <p className={cn('mt-0.5 [overflow-wrap:anywhere]', NEDEN)}>{t('erisim.cikinca.satir', { rol: t(`hesap.uyeRol.${u.cikinca.rol}`), subeler: kapsamMetni(u.cikinca.subeler, dukkanlar, t) })}</p>}
        {iz && <p className={cn('mt-0.5', NEDEN)}>{t('ikiAdim.sifirlama.iz', { tarih: tarihSaat(iz.at, dil), kim: iz.kim === 'ortam' ? t('ikiAdim.sifirlama.ortam') : iz.kim })}</p>}
        {u.sabit && <p className={cn('mt-0.5', NEDEN)}>{t('hesap.erisim.sabitNot')}</p>}
      </div>
      {(!u.sabit || sifirlanir || cikincaYazilir) && (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {sifirlanir && (
            <Button size="sm" icon={<ShieldOff className="size-4" />} disabled={!!kapali || mesgul} title={kapali ?? undefined} onClick={onIkiAdimSifirla} aria-label={t('ikiAdim.sifirla.aria', { eposta: u.eposta })} wrap>
              {t('ikiAdim.sifirla')}
            </Button>
          )}
          {(!u.sabit || cikincaYazilir) && (
            <Button size="sm" icon={<Store className="size-4" />} disabled={!!kapali || mesgul} title={kapali ?? undefined} onClick={onSube} aria-label={u.sabit ? `${t('erisim.cikinca.baslik')}: ${u.eposta}` : t('erisim.sube.aria', { eposta: u.eposta })} wrap>
              {u.sabit ? t('erisim.cikinca.dugme') : t('erisim.sube.dugme')}
            </Button>
          )}
          {!u.sabit && (
            <>
              {/* Telefonda seçim kutusu en az kendi eni (min-w-36) kadar yer ister: sığmazsa Kaldır alt satıra iner */}
              <label className="min-w-0 max-sm:flex-[1_1_9rem]">
                <span className="sr-only">{t('hesap.erisim.rolu', { eposta: u.eposta })}</span>
                <Select value={u.rol} disabled={!!kapali || mesgul} title={kapali ?? undefined} onChange={(e) => onRol(e.target.value as DavetRolu)} className="min-w-36">
                  {DAVET_ROLLERI.map((r) => (
                    <option key={r} value={r}>
                      {t(`hesap.uyeRol.${r}`)}
                    </option>
                  ))}
                </Select>
              </label>
              {/* Kod bir kez görünür: kaybolduysa yeni kod (öncekinin yerine geçer) */}
              {u.durum === 'davet' && (
                <Button size="sm" icon={<KeyRound className="size-4" />} disabled={!!kapali || mesgul} title={kapali ?? undefined} onClick={onYeniKod} aria-label={t('hesap.erisim.yeniKodKisi', { eposta: u.eposta })}>
                  {t('hesap.erisim.yeniKod')}
                </Button>
              )}
              <Button size="sm" variant="dangerOutline" icon={<UserMinus className="size-4" />} disabled={!!kapali || mesgul} title={kapali ?? undefined} onClick={onKaldir} aria-label={t('hesap.erisim.kaldirKisi', { eposta: u.eposta })}>
                {t('ui.kaldir')}
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Kişi ekle (ya da davet bekleyene yeni kod): e-posta ve rol; yanıttaki davet kodu bu pencerede bir kez görünür, pencere
 * kapanınca unutulur. İstek sürerken pencere kapanmaz: kapansaydı davet oluşur, kod kimseye görünmezdi
 */
function DavetFormu({ ilk, onClose, onDavet }: { ilk: { eposta: string; rol: DavetRolu; kapsam: SubeKapsami; dil?: Dil }; onClose: () => void; onDavet: () => void }) {
  const t = useUzaktanT();
  const dil = useDilDegeri();
  const fine = useFinePointer();
  const formId = useId();
  const [eposta, setEposta] = useState(ilk.eposta);
  const [rol, setRol] = useState<DavetRolu>(ilk.rol);
  const [kapsam, setKapsam] = useState<SubeKapsami>(ilk.kapsam);
  // Kişinin ekran dili (isteğe bağlı): ilk girişte hesabına geçer, sonra kendisi Hesabım'dan değiştirir
  const [kisiDili, setKisiDili] = useState<Dil | null>(ilk.dil ?? null);
  const yeniKod = !!ilk.eposta;
  const [denendi, setDenendi] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);
  const [davet, setDavet] = useState<(DavetYaniti & { eposta: string }) | null>(null);
  const temiz = eposta.trim().toLowerCase();
  const epostaHata = !temiz ? t('hesap.erisim.epostaGerekli') : EPOSTA_RE.test(temiz) ? null : t('hesap.erisim.epostaBozuk');
  // Kod giriş sayfasındaki adlarla anlatılır: "Üye girişi › Davet kodum var" (RemoteLoginPage)
  const davetNotu = t('hesap.erisim.davetNotu', { alan: ALAN_ADI });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (bekle) return;
    const subeler = istekKapsami(kapsam);
    if (epostaHata || subeler === undefined) return setDenendi(true);
    setBekle(true);
    setHata(null);
    try {
      const r = await uyeDavetEt(temiz, rol, subeler, kisiDili);
      setDavet({ ...r, eposta: temiz });
      onDavet();
    } catch (err) {
      setHata(errorMessage(err, dil));
    } finally {
      setBekle(false);
    }
  };
  const kopyala = async (kod: string) => {
    try {
      await navigator.clipboard.writeText(kod);
      toast.ok(t('hesap.erisim.kodKopyalandi'));
    } catch {
      toast.err(t('hesap.erisim.kopyalanamadi'));
    }
  };

  if (davet)
    return (
      // Kod yalnız burada görünür: arka plana dokunmak pencereyi kapatıp kodu kaybettirmesin
      <Modal
        open
        persistent
        onClose={onClose}
        title={t('hesap.erisim.kodBaslik')}
        subtitle={`${davet.eposta} · ${t(`hesap.uyeRol.${rol}`)}`}
        size="sm"
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose} className="max-sm:w-full">
              {t('hesap.erisim.tamam')}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 px-5 py-4 sm:px-6">
          <p className="text-sm text-ink-2">{t('hesap.erisim.kodBirKez')}</p>
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--r-tile)] border border-[var(--admin-border)] bg-surface-2 px-4 py-3">
            <code className="min-w-0 flex-1 select-all font-mono text-xl font-semibold tracking-[0.06em] text-ink [overflow-wrap:anywhere]">{davet.kod}</code>
            <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void kopyala(davet.kod)}>
              {t('hesap.erisim.kopyala')}
            </Button>
          </div>
          <p className={NOT}>{t('hesap.erisim.sonGun', { not: davetNotu, tarih: tarihSaat(davet.bitis, dil) })}</p>
        </div>
      </Modal>
    );

  return (
    <Modal
      open
      persistent={bekle}
      hideClose={bekle}
      onClose={onClose}
      title={yeniKod ? t('hesap.erisim.yeniKodBaslik') : t('hesap.erisim.ekle')}
      subtitle={yeniKod ? t('hesap.erisim.oncekiGecersiz') : t('hesap.erisim.ekleAlt')}
      footer={<FormAlti formId={formId} bekle={bekle} kilitli={bekle} etiket={t('hesap.erisim.kodOlustur')} onClose={onClose} />}
    >
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="px-5 py-4 sm:px-6">
        <div className="grid gap-4">
          <Field label={t('hesap.erisim.eposta')} required error={denendi ? epostaHata : null}>
            <Input type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={120} value={eposta} readOnly={yeniKod} autoFocus={fine && !yeniKod} onChange={(e) => setEposta(e.target.value)} />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 text-[13px] font-semibold text-ink">{t('personel.rol')}</legend>
            {DAVET_ROLLERI.map((r) => (
              <label
                key={r}
                className={cn(
                  'flex min-h-11 cursor-pointer items-start gap-3 rounded-[var(--r-tile)] border px-4 py-3 transition-colors duration-150',
                  rol === r ? 'k-picked' : 'border-[var(--admin-border)] hover:border-[var(--admin-border-strong)]',
                )}
              >
                <input type="radio" name="davet-rol" value={r} checked={rol === r} onChange={() => setRol(r)} className="mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">{t(`hesap.uyeRol.${r}`)}</span>
                  <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">{t(`hesap.uyeRolNot.${r}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <SubeSecimi deger={kapsam} onDegis={setKapsam} hata={denendi ? secimHatasi(kapsam, t) : null} kilitli={bekle} />
          <Field label={t('hesap.erisim.dil')} hint={t('hesap.erisim.dilIpucu')}>
            <Select value={kisiDili ?? ''} onChange={(e) => setKisiDili(gecerliDil(e.target.value) ? e.target.value : null)}>
              <option value="">{t('hesap.erisim.dilSecilmedi')}</option>
              {DILLER.map((d) => (
                <option key={d} value={d}>
                  {DIL_ADI[d]}
                </option>
              ))}
            </Select>
          </Field>
          <p className={NOT}>{davetNotu}</p>
        </div>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
