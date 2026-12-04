import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { STOK_METIN, STOK_SINIR, stokAnahtari, type StokGirisSatiri, type StokMalzeme, type StokMalzemeListesi } from '@shared/stok-girisi';
import { fmtAgo, fmtDateShort, fmtDateTime } from '@shared/time';
import { Badge, Card, CARD, EmptyState, PageHeader } from '@/components/admin/ui';
import { Button, IconButton } from '@/components/ui/Button';
import { Field, Input, NumberInput, SearchInput, Select } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { onLive } from '@/lib/live';
import { foldTr } from '@shared/search';
import { toast } from '@/lib/toast';

interface Satir {
  malzeme: StokMalzeme;
  miktar: number;
  /** Seçili birimin sırası (`malzeme.units`) */
  birim: number;
}

const DURUM: Record<StokGirisSatiri['durum'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  gonderildi: { label: 'Panele yazıldı', tone: 'success' },
  bekliyor: { label: 'Kasada bekliyor', tone: 'warning' },
  reddedildi: { label: 'Gönderilemedi', tone: 'danger' },
};

const miktarMetni = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });

/**
 * Yönetim › Mal girişi (ST1-4k; server/sync/stok-girisi.ts, docs/03-ENTEGRASYON.md §4.14): faturası panele gelmeyen
 * şubede yetkili personel teslim aldığı malı malzeme ve miktarla Asil yönetim panelinin stoğuna yazar. Tutar yok. Panele
 * ulaşılamazsa giriş kasada bekler ve kendiliğinden yeniden gönderilir (aynı kayıt kimliğiyle; panel ikinci kez yazmaz).
 * Bölüm yalnız panele bağlı kasada görünür (sections.ts `panel`)
 */
export default function MalGirisiAdmin() {
  const boot = useBoot();
  // Bölüm panele bağlı olmayan kasada menülerde yok; adresle açılırsa yalnız not (panele istek gitmez)
  if (!boot.integrations.lafmaliyetPush)
    return (
      <div className="space-y-4">
        <PageHeader title="Mal girişi" description="Faturasız gelen malı Asil yönetim panelinin stoğuna yazma" />
        <EmptyState icon={<PackagePlus />} title="Bu kasa Asil yönetim paneline bağlı değil">
          Mal girişi Asil yönetim panelinden yapılır; kasa panele bağlanınca bu ekran Yönetim › Menü altında açılır
        </EmptyState>
      </div>
    );
  return <MalGirisiFormu />;
}

function MalGirisiFormu() {
  const qc = useQueryClient();
  const boot = useBoot();
  const liste = useQuery({ queryKey: ['stok', 'malzemeler'], queryFn: () => get<StokMalzemeListesi>('/sync/lafmaliyet/stok/malzemeler'), staleTime: 5 * 60_000 });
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
  const [busy, setBusy] = useState<'gonder' | 'yenile' | 'dene' | null>(null);

  useEffect(
    () =>
      onLive((e) => {
        if (e.topic === 'sync' && (e.kind === 'stok.giris' || e.kind === 'internet')) void qc.invalidateQueries({ queryKey: ['stok', 'girisler'] });
      }),
    [qc],
  );

  const items = liste.data?.items;
  const bulunan = useMemo(() => {
    const q = foldTr(ara.trim());
    if (!q || !items) return [];
    const secili = new Set(satirlar.map((s) => s.malzeme.id));
    return items.filter((i) => !secili.has(i.id) && (foldTr(i.name).includes(q) || foldTr(i.category).includes(q))).slice(0, 8);
  }, [ara, items, satirlar]);

  const ekle = (m: StokMalzeme) => {
    if (satirlar.length >= STOK_SINIR.kalem) return toast.warn(`Bir girişte en çok ${STOK_SINIR.kalem} malzeme olur`);
    setSatirlar((s) => [...s, { malzeme: m, miktar: 0, birim: 0 }]);
    setAra('');
  };
  const degistir = (id: number, patch: Partial<Satir>) => setSatirlar((s) => s.map((x) => (x.malzeme.id === id ? { ...x, ...patch } : x)));
  const eksik = satirlar.some((s) => !(s.miktar > 0));

  const yenile = async () => {
    setBusy('yenile');
    try {
      qc.setQueryData(['stok', 'malzemeler'], await get<StokMalzemeListesi>('/sync/lafmaliyet/stok/malzemeler?yenile=1'));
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
        toast.err(r.hata ?? 'Asil yönetim paneli girişi kabul etmedi');
        if (r.hata === STOK_METIN.birim || r.hata === STOK_METIN.malzeme) void yenile();
      } else {
        if (r.durum === 'gonderildi') toast.ok(STOK_METIN.gonderildi);
        else toast.warn(STOK_METIN.kuyrukta);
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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Mal girişi"
        description="Faturasız gelen malı Asil yönetim panelinin stoğuna yazın; tutar girilmez, panel son alış fiyatıyla değerler"
        actions={
          <Button icon={<RefreshCw className="size-4" />} loading={busy === 'yenile'} disabled={!!busy && busy !== 'yenile'} onClick={() => void yenile()}>
            Listeyi yenile
          </Button>
        }
      />
      {boot.integrations.deneme && (
        <Notice tone="warn" role="note" title="Kurulum modunda mal girişi gönderilmez">
          Örnek PIN&apos;ler açık ya da yazarkasa eğitim simülatöründe; canlı kullanıma geçince açılır
        </Notice>
      )}
      {l?.faturali && (
        <Notice tone="warn" role="note" title={STOK_METIN.faturaliBaslik}>
          {STOK_METIN.faturali}
        </Notice>
      )}
      {l?.hata && !l.eskiPanel && (
        <Notice tone="info" role="status" title="Asil yönetim paneline şu an ulaşılamıyor">
          Malzeme listesi {fmtAgo(l.at)} alındı. Giriş kasada bekler ve kendiliğinden gönderilir ({l.hata})
        </Notice>
      )}

      {liste.isPending ? (
        <div className={CARD}>
          <ListSkeleton rows={4} className="p-0" />
        </div>
      ) : liste.isError ? (
        <ErrorState className={CARD} title="Malzeme listesi alınamadı" error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} />
      ) : l!.eskiPanel ? (
        <EmptyState icon={<PackagePlus />} title="Asil yönetim paneli henüz güncel değil">
          {STOK_METIN.eskiPanel}
        </EmptyState>
      ) : (
        <Card title="Yeni giriş" subtitle={`${l!.items.length} malzeme · liste ${fmtAgo(l!.at)} alındı`}>
          <div className="space-y-4">
            <div>
              <SearchInput value={ara} onChange={setAra} label="Malzeme ara" placeholder="Malzeme ara (süt, kahve, bardak…)" />
              {ara.trim() && (
                <ul className="mt-2 divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-btn)] border border-[var(--admin-divider)]" aria-label="Bulunan malzemeler">
                  {bulunan.length === 0 ? (
                    <li className="px-4 py-3 text-sm text-[var(--admin-text-mute)]">Bu adla malzeme yok</li>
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
              <ul className="divide-y divide-[var(--admin-divider)]" aria-label="Girilecek malzemeler">
                {satirlar.map((s) => (
                  <li key={s.malzeme.id} className="flex flex-wrap items-end gap-3 py-3">
                    <div className="min-w-[10rem] flex-1">
                      <p className="text-sm font-semibold text-[var(--admin-text)] [overflow-wrap:anywhere]">{s.malzeme.name}</p>
                      {s.malzeme.category && <p className="text-xs text-[var(--admin-text-mute)]">{s.malzeme.category}</p>}
                    </div>
                    <Field label="Miktar" className="w-28">
                      <NumberInput value={s.miktar} decimals={3} min={0} max={STOK_SINIR.miktar} commitOnChange onCommit={(v) => degistir(s.malzeme.id, { miktar: v })} aria-label={`${s.malzeme.name} miktarı`} />
                    </Field>
                    {s.malzeme.units.length > 1 ? (
                      <Field label="Birim" className="w-24">
                        <Select value={String(s.birim)} onChange={(e) => degistir(s.malzeme.id, { birim: Number(e.target.value) })} aria-label={`${s.malzeme.name} birimi`}>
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
                    <IconButton label={`${s.malzeme.name} satırını kaldır`} onClick={() => setSatirlar((x) => x.filter((y) => y.malzeme.id !== s.malzeme.id))}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--admin-text-mute)]">Teslim aldığınız malzemeyi arayıp seçin; miktarını ve birimini yazın</p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tedarikçi" hint="isteğe bağlı">
                <Input value={tedarikci} maxLength={STOK_SINIR.tedarikci} onChange={(e) => setTedarikci(e.target.value)} placeholder="Toptancı, market…" />
              </Field>
              <Field label="Not" hint="isteğe bağlı">
                <Input value={not} maxLength={STOK_SINIR.not} onChange={(e) => setNot(e.target.value)} placeholder="Sabah teslim, irsaliye no…" />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {eksik && <span className="text-xs text-[var(--admin-text-mute)]">Her malzemenin miktarını yazın</span>}
              <Button variant="primary" icon={<Send className="size-4" />} loading={busy === 'gonder'} disabled={!satirlar.length || eksik || boot.integrations.deneme || (!!busy && busy !== 'gonder')} onClick={() => void gonder()}>
                Panele yaz
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card
        title="Son girişler"
        subtitle="Bu kasadan yapılanlar; panelde Stok sayımı › Mal girişi'nde de görünür"
        flush
        actions={
          bekleyen ? (
            <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === 'dene'} disabled={!!busy && busy !== 'dene'} onClick={() => void simdiDene()}>
              Şimdi dene
            </Button>
          ) : undefined
        }
      >
        {girisler.isPending ? (
          <ListSkeleton rows={3} className="px-5 pb-4" />
        ) : girisler.isError ? (
          <ErrorState title="Son girişler alınamadı" error={girisler.error} onRetry={() => void girisler.refetch()} retrying={girisler.isFetching} />
        ) : son.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-[var(--admin-text-mute)]">Bu kasadan henüz mal girişi yapılmadı</p>
        ) : (
          <ul className="divide-y divide-[var(--admin-divider)]">
            {son.map((g) => (
              <li key={g.anahtar} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--admin-text-mute)]">
                  <span className="tabular-nums">{fmtDateTime(g.at)}</span>
                  <Badge tone={DURUM[g.durum].tone}>{DURUM[g.durum].label}</Badge>
                  <span>{fmtDateShort(g.gun)} günü</span>
                  {g.kisi && <span>· {g.kisi}</span>}
                  {g.tedarikci && <span className="[overflow-wrap:anywhere]">· {g.tedarikci}</span>}
                </div>
                <p className="mt-1 text-sm text-[var(--admin-text)] [overflow-wrap:anywhere]">{g.kalemler.map((k) => `${k.ad} ${miktarMetni(k.miktar)} ${k.birim}`).join(', ')}</p>
                {g.not && <p className="mt-0.5 text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{g.not}</p>}
                {g.hata && <p className={`mt-1 text-xs [overflow-wrap:anywhere] ${g.durum === 'reddedildi' ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text-soft)]'}`}>{g.hata}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
