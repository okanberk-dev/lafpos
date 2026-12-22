import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { DAVET_ROLLERI, type DavetRolu, UYE_ROL_ETIKET, type UzaktanUye } from '@shared/kontrol';
import { subeEtiketiOf } from '@shared/uzaktan-sube';
import { Field, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { uyeSubeleriniYaz } from '@/lib/kontrol';
import { type RemoteShop, remoteShopsQuery } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { FormAlti, FormHatasi, NOT } from './ortak';

/** Formdaki seçim: `kip` seçilene dek null (hepsi varsayılmaz) */
export interface SubeKapsami {
  kip: 'hepsi' | 'secili' | null;
  idler: string[];
}
/** Kayıttaki kapsamdan formun seçimi: alan yoksa bütün şubeler */
export const kapsamdan = (subeler: string[] | undefined): SubeKapsami => (subeler ? { kip: 'secili', idler: subeler } : { kip: 'hepsi', idler: [] });
export const SECILMEDI: SubeKapsami = { kip: null, idler: [] };
/** Buluta giden biçim: null bütün şubeler; seçim eksikse undefined */
export const istekKapsami = (k: SubeKapsami): string[] | null | undefined => (k.kip === 'hepsi' ? null : k.kip === 'secili' && k.idler.length ? k.idler : undefined);

type Ceviri = ReturnType<typeof useT>;
/** Şubenin adı; veri göndermeyen (listede olmayan) şube kimliğinin başıyla */
export const subeAdi = (id: string, dukkanlar: RemoteShop[], t: Ceviri): string => {
  const d = dukkanlar.find((s) => s.id === id);
  return d ? subeEtiketiOf(d) : t('erisim.sube.bilinmeyen', { kod: id.slice(0, 6) });
};
/** Satırda kapsam: "Bütün şubeler", "Şubeler: Bahçe, İskele" ya da "Göreceği şube yok" */
export function kapsamMetni(subeler: string[] | undefined, dukkanlar: RemoteShop[], t: Ceviri): string {
  if (!subeler) return t('erisim.sube.hepsi');
  if (!subeler.length) return t('erisim.sube.satirYok');
  return t('erisim.sube.satir', { adlar: subeler.map((id) => subeAdi(id, dukkanlar, t)).join(', ') });
}

const KUTU = 'mt-0.5 size-5 shrink-0 accent-[var(--admin-primary)] pointer-fine:size-4';

/**
 * Göreceği şubeler: "Bütün şubeler" ya da "Seçili şubeler" ve listesi. Seçim açıkça yapılır; veri göndermeyen ama kayıtta
 * duran şube de listede kalır (kaydedince kendiliğinden düşmesin)
 */
export function SubeSecimi({ deger, onDegis, hata, kilitli }: { deger: SubeKapsami; onDegis: (k: SubeKapsami) => void; hata: string | null; kilitli?: boolean }) {
  const t = useT();
  const ad = useId();
  const q = useQuery(remoteShopsQuery);
  const dukkanlar = q.data ?? [];
  // Kayıttan gelen, listede olmayan şubeler işaret kalksa da satırını korur
  const [kayitta] = useState(deger.idler);
  const idler = [...dukkanlar.map((d) => d.id), ...kayitta.filter((id) => !dukkanlar.some((d) => d.id === id))];
  const degistir = (id: string) => onDegis({ kip: 'secili', idler: deger.idler.includes(id) ? deger.idler.filter((x) => x !== id) : [...deger.idler, id] });
  const secenekler = [
    { kip: 'hepsi', baslik: t('erisim.sube.hepsi'), not: t('erisim.sube.hepsiNot') },
    { kip: 'secili', baslik: t('erisim.sube.secili'), not: t('erisim.sube.seciliNot') },
  ] as const;
  return (
    <fieldset className="grid gap-2" disabled={kilitli} aria-describedby={hata ? `${ad}-hata` : undefined}>
      <legend className="mb-1.5 text-[13px] font-semibold text-ink">{t('erisim.sube.baslik')}</legend>
      {secenekler.map((s) => (
        <label
          key={s.kip}
          className={cn(
            'flex min-h-11 cursor-pointer items-start gap-3 rounded-[var(--r-tile)] border px-4 py-3 transition-colors duration-150',
            deger.kip === s.kip ? 'k-picked' : 'border-[var(--admin-border)] hover:border-[var(--admin-border-strong)]',
          )}
        >
          <input type="radio" name={ad} value={s.kip} checked={deger.kip === s.kip} onChange={() => onDegis({ ...deger, kip: s.kip })} className={KUTU} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{s.baslik}</span>
            <span className="mt-0.5 block text-pretty text-[13px] leading-5 text-muted">{s.not}</span>
          </span>
        </label>
      ))}
      {deger.kip === 'secili' &&
        (q.isError && !q.data ? (
          <ErrorState compact title={t('erisim.sube.listeAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : q.isSuccess && !idler.length ? (
          <p className={NOT}>{t('erisim.sube.listeYok')}</p>
        ) : (
          <div role="group" aria-label={t('erisim.sube.secili')} className="grid gap-x-4 sm:grid-cols-2">
            {idler.map((id) => (
              <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-4 text-sm text-ink">
                <input type="checkbox" checked={deger.idler.includes(id)} onChange={() => degistir(id)} className={cn(KUTU, 'mt-0')} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{subeAdi(id, dukkanlar, t)}</span>
              </label>
            ))}
          </div>
        ))}
      {hata && (
        <p id={`${ad}-hata`} role="alert" className="text-[13px] font-medium text-danger-text">
          {hata}
        </p>
      )}
    </fieldset>
  );
}

/** Seçim eksikse iletisi */
export const secimHatasi = (k: SubeKapsami, t: Ceviri): string | null => (istekKapsami(k) !== undefined ? null : k.kip ? t('erisim.sube.enAzBir') : t('erisim.sube.sec'));

/**
 * Üyenin (ya da bekleyen davetin) göreceği şubeler. Ortamdaki sahipte aynı pencere sahiplikten çıkınca kalacağı rolü de
 * sorar: sahipken etkisizdir, kişi ortamdaki listeden çıkarılınca işler; seçim kaldırılabilir (kişi giremez)
 */
export function SubeFormu({ uye: u, onClose, onKayit }: { uye: UzaktanUye; onClose: () => void; onKayit: () => void }) {
  const t = useT();
  const formId = useId();
  const [rol, setRol] = useState<DavetRolu>(u.sabit ? (u.cikinca?.rol ?? 'izleyici') : u.rol === 'yonetici' ? 'yonetici' : 'izleyici');
  const [kapsam, setKapsam] = useState<SubeKapsami>(u.sabit ? (u.cikinca ? kapsamdan(u.cikinca.subeler) : SECILMEDI) : kapsamdan(u.subeler));
  const [denendi, setDenendi] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [bekle, setBekle] = useState(false);

  const yaz = async (subeler: string[] | null, yeniRol: DavetRolu | null) => {
    if (bekle) return;
    setBekle(true);
    setHata(null);
    try {
      await uyeSubeleriniYaz({ eposta: u.eposta, subeler, ...(u.sabit ? { rol: yeniRol } : {}) });
      toast.ok(t('erisim.sube.kaydedildi', { eposta: u.eposta }));
      onKayit();
      onClose();
    } catch (e) {
      setHata(errorMessage(e, 'tr'));
      setBekle(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const subeler = istekKapsami(kapsam);
    if (subeler === undefined) return setDenendi(true);
    void yaz(subeler, rol);
  };
  return (
    <Modal
      open
      persistent={bekle}
      hideClose={bekle}
      onClose={onClose}
      title={u.sabit ? t('erisim.cikinca.baslik') : t('erisim.sube.baslik')}
      subtitle={u.eposta}
      footer={<FormAlti formId={formId} bekle={bekle} kilitli={bekle} etiket={t('erisim.sube.kaydet')} onClose={onClose} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="px-5 py-4 sm:px-6">
        <div className="grid gap-4">
          {u.sabit && <p className={NOT}>{t('erisim.cikinca.not')}</p>}
          {u.sabit && (
            <Field label={t('erisim.cikinca.rol')}>
              <Select value={rol} disabled={bekle} onChange={(e) => setRol(e.target.value as DavetRolu)}>
                {DAVET_ROLLERI.map((r) => (
                  <option key={r} value={r}>
                    {UYE_ROL_ETIKET[r]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <SubeSecimi deger={kapsam} onDegis={setKapsam} hata={denendi ? secimHatasi(kapsam, t) : null} kilitli={bekle} />
          {!u.sabit && <p className={NOT}>{t('erisim.sube.hemen')}</p>}
          {u.cikinca && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" disabled={bekle} onClick={() => void yaz(null, null)} className="min-h-11 text-sm font-semibold text-ink underline underline-offset-4">
                {t('erisim.cikinca.kaldir')}
              </button>
              <span className={NOT}>{t('erisim.cikinca.kaldirNot')}</span>
            </div>
          )}
        </div>
        <FormHatasi hata={hata} />
      </form>
    </Modal>
  );
}
