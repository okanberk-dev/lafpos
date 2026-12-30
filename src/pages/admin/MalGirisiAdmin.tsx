import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PackagePlus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { STOK_METIN, STOK_SINIR, stokAnahtari, type StokGirisSatiri, type StokMalzeme, type StokMalzemeListesi } from '@shared/stok-girisi';
import { businessDate, fmtAgo, fmtDateShort } from '@shared/time';
import { Badge, Card, CARD, EmptyState, PageHeader } from '@/components/admin/ui';
import { Button, IconButton } from '@/components/ui/Button';
import { Field, Input, NumberInput, SearchInput, Select } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useTick } from '@/lib/hooks';
import { onLive } from '@/lib/live';
import { foldTr } from '@shared/search';
import { toast } from '@/lib/toast';
import { t, useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { gunAy, tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';

interface Satir {
  malzeme: StokMalzeme;
  miktar: number;
  /** Seçili birimin sırası (`malzeme.units`) */
  birim: number;
}

const DURUM: Record<StokGirisSatiri['durum'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  gonderildi: { get label() { return t('malGirisi.durum.yazildi'); }, tone: 'success' },
  bekliyor: { get label() { return t('malGirisi.durum.bekliyor'); }, tone: 'warning' },
  reddedildi: { get label() { return t('malGirisi.durum.gonderilemedi'); }, tone: 'danger' },
};

const LISTE = ['stok', 'malzemeler'];

const miktarMetni = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });

/**
 * Yönetim › Mal girişi (ST1-4k; server/sync/stok-girisi.ts, docs/03-ENTEGRASYON.md §4.14): faturası panele gelmeyen
 * şubede yetkili personel teslim aldığı malı malzeme ve miktarla Asil yönetim panelinin stoğuna yazar. Tutar yok. Panele
 * ulaşılamazsa giriş kasada bekler ve kendiliğinden yeniden gönderilir (aynı kayıt kimliğiyle; panel ikinci kez yazmaz).
 * Seçilen malzemenin fatura kalemi girişin gününde deftere girdiyse satırın altında uyarı (panelin formundaki); giriş
 * kapanmaz, uyarı girişle gönderilmez. Bölüm yalnız panele bağlı kasada görünür (sections.ts `panel`)
 */
export default function MalGirisiAdmin() {
  const t = useMagazaT();
  const boot = useBoot();
  // Bölüm panele bağlı olmayan kasada menülerde yok; adresle açılırsa yalnız not (panele istek gitmez)
  if (!boot.integrations.lafmaliyetPush)
    return (
      <div className="space-y-4">
        <PageHeader title={t('yonetim.bolum.malGirisi.ad')} description={t('malGirisi.panelsizAciklama')} />
        <EmptyState icon={<PackagePlus />} title={t('malGirisi.panelsiz')}>
          {t('malGirisi.panelsizNot')}
        </EmptyState>
      </div>
    );
  return <MalGirisiFormu />;
}

function MalGirisiFormu() {
  const t = useMagazaT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const boot = useBoot();
  // Listeyi kasanın sunucusu 5 dakika saklar: ekran her açılışta ona sorar, panele en sık o aralıkla gidilir
  const liste = useQuery({ queryKey: LISTE, queryFn: () => get<StokMalzemeListesi>('/sync/lafmaliyet/stok/malzemeler') });
  const girisler = useQuery({
    queryKey: ['stok', 'girisler'],
    queryFn: () => get<{ girisler: StokGirisSatiri[] }>('/sync/lafmaliyet/stok/girisler'),
    refetchInterval: (q) => (q.state.data?.girisler.some((g) => g.durum === 'bekliyor') ? 30_000 : false),
  });
  const [ara, setAra] = useState('');
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [tedarikci, setTedarikci] = useState('');
  const [not, setNot] = useState('');
  // Formun kayıt kimliği: aynı formun ikinci basışı (çift dokunuş, yanıtsız kalan istek) ikinci giriş açmaz
  const [anahtar, setAnahtar] = useState(stokAnahtari);
  const [busy, setBusy] = useState<'gonder' | 'yenile' | 'dene' | 'gordum' | null>(null);

  useEffect(
    () =>
      onLive((e) => {
        if (e.topic === 'sync' && (e.kind === 'stok.giris' || e.kind === 'internet')) void qc.invalidateQueries({ queryKey: ['stok', 'girisler'] });
      }),
    [qc],
  );

  // Girişin yazılacağı gün ekran açıkken ya da başka ekrandayken değişebilir (gün kapandı, açıldı, 05:00 geçti): uyarı yeni
  // güne kasada saklanan listeden geçer, panele istek gitmez
  const isGunu = businessDate(useTick(60_000));
  useEffect(() => {
    const uyariyiYenile = async () => {
      if (!qc.getQueryData(LISTE)) return;
      const y = await get<Pick<StokMalzemeListesi, 'faturaUyarisi'>>('/sync/lafmaliyet/stok/fatura-uyarisi').catch(() => null);
      if (y) qc.setQueryData<StokMalzemeListesi>(LISTE, (l) => l && { ...l, faturaUyarisi: y.faturaUyarisi });
    };
    void uyariyiYenile();
    return onLive((e) => {
      if (e.topic === 'cash' && e.kind.startsWith('day.')) void uyariyiYenile();
    });
  }, [qc, isGunu]);

  const items = liste.data?.items;
  const bulunan = useMemo(() => {
    const q = foldTr(ara.trim());
    if (!q || !items) return [];
    const secili = new Set(satirlar.map((s) => s.malzeme.id));
    return items.filter((i) => !secili.has(i.id) && (foldTr(i.name).includes(q) || foldTr(i.category).includes(q))).slice(0, 8);
  }, [ara, items, satirlar]);

  const ekle = (m: StokMalzeme) => {
    // uyari-kodsuz: form
    if (satirlar.length >= STOK_SINIR.kalem) return toast.warn(t('malGirisi.enCok', { kalem: STOK_SINIR.kalem }));
    setSatirlar((s) => [...s, { malzeme: m, miktar: 0, birim: 0 }]);
    setAra('');
  };
  const degistir = (id: number, patch: Partial<Satir>) => setSatirlar((s) => s.map((x) => (x.malzeme.id === id ? { ...x, ...patch } : x)));
  const eksik = satirlar.some((s) => !(s.miktar > 0));
  const uyari = liste.data?.faturaUyarisi;

  const yenile = async () => {
    setBusy('yenile');
    try {
      qc.setQueryData(LISTE, await get<StokMalzemeListesi>('/sync/lafmaliyet/stok/malzemeler?yenile=1'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const gonder = async () => {
    if (!satirlar.length || eksik) return;
    setBusy('gonder');
    try {
      const r = await post<StokGirisSatiri>('/sync/lafmaliyet/stok/giris', {
        anahtar,
        kalemler: satirlar.map((s) => ({ malzeme: s.malzeme.id, miktar: s.miktar, birim: s.malzeme.units[s.birim]!.unit, carpan: s.malzeme.units[s.birim]!.factor })),
        tedarikci: tedarikci.trim() || null,
        not: not.trim() || null,
      });
      if (r.durum === 'reddedildi') {
        // Form kalır: kişi düzeltip yeniden gönderebilsin (yeni kimlikle; reddedilen kayıt listede nedeniyle durur)
        toast.err(r.hata ? sunucuMetni(dil, r.hata) : t('malGirisi.kabulEdilmedi'));
        if (r.hata === STOK_METIN.birim || r.hata === STOK_METIN.malzeme) void yenile();
      } else {
        if (r.durum === 'gonderildi') toast.ok(sunucuMetni(dil, STOK_METIN.gonderildi));
        else toast.warn(sunucuMetni(dil, STOK_METIN.kuyrukta));
        setSatirlar([]);
        setTedarikci('');
        setNot('');
      }
      setAnahtar(stokAnahtari());
      void qc.invalidateQueries({ queryKey: ['stok', 'girisler'] });
    } catch (e) {
      // Kasa sunucusuna ulaşılamadı ya da denetim reddetti: kimlik aynı kalır, yeniden basış aynı girişi gönderir. Aynı
      // kimlikle başka içerik: ilk giriş kaydedilmiş, form yeni kimlik alır
      if (e instanceof ApiError && e.code === 'stok_ayni_anahtar') {
        setAnahtar(stokAnahtari());
        void qc.invalidateQueries({ queryKey: ['stok', 'girisler'] });
      }
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const simdiDene = async () => {
    setBusy('dene');
    try {
      qc.setQueryData(['stok', 'girisler'], await post<{ girisler: StokGirisSatiri[] }>('/sync/lafmaliyet/stok/simdi-dene'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const l = liste.data;
  const son = girisler.data?.girisler ?? [];
  const bekleyen = son.some((g) => g.durum === 'bekliyor');
  const yeniRet = son.filter((g) => g.yeniRet);

  // Yalnız bu listede görünen retlerin uyarısı kapanır: bu arada reddedilen başka giriş yine uyarır
  const gordum = async () => {
    setBusy('gordum');
    try {
      qc.setQueryData(['stok', 'girisler'], await post<{ girisler: StokGirisSatiri[] }>('/sync/lafmaliyet/stok/girisler/goruldu', { anahtarlar: yeniRet.map((g) => g.anahtar) }));
      void qc.invalidateQueries({ queryKey: ['sync', 'status'] });
      toast.ok(t('malGirisi.goruldu'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('yonetim.bolum.malGirisi.ad')}
        description={t('malGirisi.aciklama')}
        actions={
          <Button icon={<RefreshCw className="size-4" />} loading={busy === 'yenile'} disabled={!!busy && busy !== 'yenile'} onClick={() => void yenile()}>
            {t('malGirisi.yenile')}
          </Button>
        }
      />
      {boot.integrations.deneme && (
        <Notice tone="warn" role="note" title={t('malGirisi.kurulumModu')}>
          {t('malGirisi.kurulumModuNot')}
        </Notice>
      )}
      {l?.faturali && (
        <Notice tone="warn" role="note" title={sunucuMetni(dil, STOK_METIN.faturaliBaslik)}>
          {sunucuMetni(dil, STOK_METIN.faturali)}
        </Notice>
      )}
      {l?.hata && !l.eskiPanel && (
        <Notice tone="info" role="status" title={t('malGirisi.ulasilamiyor')}>
          {t('malGirisi.eskiListe', { at: fmtAgo(l.at, undefined, dil), hata: sunucuMetni(dil, l.hata) })}
        </Notice>
      )}

      {liste.isPending ? (
        <div className={CARD}>
          <ListSkeleton rows={4} className="p-0" />
        </div>
      ) : liste.isError ? (
        <ErrorState className={CARD} title={t('malGirisi.listeAlinamadi')} error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} />
      ) : l!.eskiPanel ? (
        <EmptyState icon={<PackagePlus />} title={t('malGirisi.panelEski')}>
          {sunucuMetni(dil, STOK_METIN.eskiPanel)}
        </EmptyState>
      ) : (
        <Card title={t('malGirisi.yeni')} subtitle={t('malGirisi.yeniAlt', { items: l!.items.length, at: fmtAgo(l!.at, undefined, dil) })}>
          <div className="space-y-4">
            <div>
              <SearchInput value={ara} onChange={setAra} label={t('malGirisi.ara')} placeholder={t('malGirisi.araIpucu')} />
              {ara.trim() && (
                <ul className="mt-2 divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-btn)] border border-[var(--admin-divider)]" aria-label={t('malGirisi.bulunan')}>
                  {bulunan.length === 0 ? (
                    <li className="px-4 py-3 text-sm text-[var(--admin-text-mute)]">{t('malGirisi.bulunamadi')}</li>
                  ) : (
                    bulunan.map((m) => (
                      <li key={m.id}>
                        <button type="button" onClick={() => ekle(m)} className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-hover active:bg-press">
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">{m.name}</span>
                            {m.category && <span className="block text-xs text-[var(--admin-text-mute)]">{m.category}</span>}
                          </span>
                          <span className="shrink-0 text-xs text-[var(--admin-text-mute)]">{m.units.map((u) => u.unit).join(' · ')}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>

            {satirlar.length > 0 ? (
              <ul className="divide-y divide-[var(--admin-divider)]" aria-label={t('malGirisi.girilecek')}>
                {satirlar.map((s) => (
                  <li key={s.malzeme.id} className="flex flex-wrap items-end gap-3 py-3">
                    <div className="min-w-[10rem] flex-1">
                      <p className="text-sm font-semibold text-[var(--admin-text)] [overflow-wrap:anywhere]">{s.malzeme.name}</p>
                      {s.malzeme.category && <p className="text-xs text-[var(--admin-text-mute)]">{s.malzeme.category}</p>}
                    </div>
                    <Field label={t('malGirisi.miktar')} className="w-28">
                      <NumberInput value={s.miktar} decimals={3} min={0} max={STOK_SINIR.miktar} commitOnChange onCommit={(v) => degistir(s.malzeme.id, { miktar: v })} aria-label={t('malGirisi.miktarAdi', { name: s.malzeme.name })} />
                    </Field>
                    {s.malzeme.units.length > 1 ? (
                      <Field label={t('malGirisi.birim')} className="w-24">
                        <Select value={String(s.birim)} onChange={(e) => degistir(s.malzeme.id, { birim: Number(e.target.value) })} aria-label={t('malGirisi.birimAdi', { name: s.malzeme.name })}>
                          {s.malzeme.units.map((u, i) => (
                            <option key={u.unit} value={i}>
                              {u.unit}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    ) : (
                      <span className="flex h-10 w-24 items-center text-sm text-[var(--admin-text-soft)] pointer-coarse:h-11">{s.malzeme.units[0]!.unit}</span>
                    )}
                    <IconButton label={t('malGirisi.kaldir', { name: s.malzeme.name })} onClick={() => setSatirlar((x) => x.filter((y) => y.malzeme.id !== s.malzeme.id))}>
                      <Trash2 className="size-4" />
                    </IconButton>
                    {uyari?.malzemeler.includes(s.malzeme.id) && (
                      <Notice tone="warn" role="status" className="w-full" title={t('malGirisi.faturaKalemi')}>
                        {t('malGirisi.faturaKalemiNot', { gun: gunAy(uyari.gun, dil) })}
                      </Notice>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--admin-text-mute)]">{t('malGirisi.bos')}</p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('malGirisi.tedarikci')} hint={t('malGirisi.istegeBagli')}>
                <Input value={tedarikci} maxLength={STOK_SINIR.tedarikci} onChange={(e) => setTedarikci(e.target.value)} placeholder={t('malGirisi.tedarikciOrnek')} />
              </Field>
              <Field label={t('malGirisi.not')} hint={t('malGirisi.istegeBagli')}>
                <Input value={not} maxLength={STOK_SINIR.not} onChange={(e) => setNot(e.target.value)} placeholder={t('malGirisi.notOrnek')} />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {eksik && <span className="text-xs text-[var(--admin-text-mute)]">{t('malGirisi.miktarGerekli')}</span>}
              <Button variant="primary" icon={<Send className="size-4" />} loading={busy === 'gonder'} disabled={!satirlar.length || eksik || boot.integrations.deneme || (!!busy && busy !== 'gonder')} onClick={() => void gonder()}>
                {t('malGirisi.yaz')}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card
        title={t('malGirisi.son')}
        subtitle={t('malGirisi.sonAlt')}
        flush
        actions={
          bekleyen || yeniRet.length ? (
            // Telefonda alt alta: iki düğme yan yana dar ekranda kartın kenarından taşar
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
              {bekleyen && (
                <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === 'dene'} disabled={!!busy && busy !== 'dene'} onClick={() => void simdiDene()}>
                  {t('malGirisi.simdiDene')}
                </Button>
              )}
              {yeniRet.length > 0 && (
                <Button size="sm" icon={<Check className="size-4" />} loading={busy === 'gordum'} disabled={!!busy && busy !== 'gordum'} onClick={() => void gordum()}>
                  {t('malGirisi.gordum')}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {girisler.isPending ? (
          <ListSkeleton rows={3} className="px-5 pb-4" />
        ) : girisler.isError ? (
          <ErrorState title={t('malGirisi.sonAlinamadi')} error={girisler.error} onRetry={() => void girisler.refetch()} retrying={girisler.isFetching} />
        ) : son.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-[var(--admin-text-mute)]">{t('malGirisi.sonYok')}</p>
        ) : (
          <ul className="divide-y divide-[var(--admin-divider)]">
            {son.map((g) => (
              <li key={g.anahtar} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--admin-text-mute)]">
                  <span className="tabular-nums">{tarihSaat(g.at, dil)}</span>
                  <Badge tone={DURUM[g.durum].tone}>{DURUM[g.durum].label}</Badge>
                  <span>{t('malGirisi.gun', { gun: fmtDateShort(g.gun, dil) })}</span>
                  {g.kisi && <span>· {g.kisi}</span>}
                  {g.tedarikci && <span className="[overflow-wrap:anywhere]">· {g.tedarikci}</span>}
                </div>
                <p className="mt-1 text-sm text-[var(--admin-text)] [overflow-wrap:anywhere]">{g.kalemler.map((k) => `${k.ad} ${miktarMetni(k.miktar)} ${k.birim}`).join(', ')}</p>
                {g.not && <p className="mt-0.5 text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{g.not}</p>}
                {g.hata && <p className={`mt-1 text-xs [overflow-wrap:anywhere] ${g.durum === 'reddedildi' ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-soft)]'}`}>{sunucuMetni(dil, g.hata)}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
