import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, RefreshCw, Save, Trash2 } from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { alanAdi, alanIpucu, checkConnValue, CLOUD_KEY_GROUPS, CONN_GROUPS, type ConnGroup, connField, grupAciklamasi, grupAdi, ORTAK_ANAHTAR_ENV, parseEnvLines, SUBE_ANAHTARI_ENV } from '@shared/baglanti';
import { cevir, type Dil } from '@shared/dil';
import { PANEL_ADI, PANEL_PLATFORMLARI, type PanelGorunumu, type PanelPlatform, panelDurumMetni, type PanelTonu } from '@shared/platform-panel';
import { PLATFORM_LABEL } from '@shared/platforms';
import { baglantiAcik, kapiAcik } from '@shared/profil-ekranlari';
import { fmtTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Textarea } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { Badge, Card, CARD, CODE, PageHeader } from '@/components/admin/ui';
import { errorMessage, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { parcala, useDilDegeri, useT } from '@/lib/dil';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { useProfil } from '@/lib/profilKapisi';
import { tarihSaat } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';

/** Sunucunun görünümü (server/lib/ayar-dosyasi.ts `connectionView`): gizli alanın değeri hiç gelmez */
interface ConnView {
  available: boolean;
  restart: 'otomatik' | 'elle' | null;
  pending: boolean;
  groups: { id: string; fields: { key: string; set: boolean; value: string | null; source?: 'bulut' | 'panel' | 'yerel' }[] }[];
  /**
   * Platform anahtarlarının buluttan son çekimi (#75 İş 2): bu şube için son başarılı çekim, son denemenin sonucu,
   * kasanın şube etiketi (Vercel adındaki ŞUBE; geçersizse null) ve AsilPOS Uzaktan'ın kurulu olup olmadığı. `panelAt`:
   * Asil yönetim panelinden son alım (eski sunucu göndermez)
   */
  bulut?: { at: number | null; ok: boolean | null; error: string | null; sube: string | null; uzaktan: boolean; subeAnahtari?: SubeAnahtari; panelAt?: number | null };
  /** Şube kurulumu (server/sync/kurulum-kodu.ts `kurulumGorunumu`); eski sunucu göndermez */
  kurulum?: KurulumView;
  /**
   * Asil yönetim panelinden gelen paket servis anahtarları (server/sync/platform-sinama.ts `panelGorunumu`): kasa panele
   * bağlı mı, platform başına bağlantı sınamasının sonucu (sabit kod, değer değil); eski sunucu göndermez
   */
  panel?: PanelGorunumu;
}

/**
 * Şube kurulumunun durumu: kasanın şubesi (null: seçilmedi), ladmin'e verilmeyi bekleyen kurulum kodu, son denemenin sonucu
 * (`kalici`: yeniden denenmez, yeni bağlantı gerekir) ve Merkez kapalıyken ikinci şubenin uyarısı
 */
interface KurulumView {
  sube: string | null;
  subeAdi: string | null;
  kodBekliyor: boolean;
  durum: { ok: boolean; sube: { id: string; ad: string } | null; at: number; hata: string | null; kalici: boolean; kilitli: boolean } | null;
  merkezUyarisi: string | null;
}
type FieldState = ConnView['groups'][number]['fields'][number];

/** Şube anahtarının durumu (server/lib/kafe-anahtari.ts `subeAnahtariGorunumu`); eski sunucu göndermez */
interface SubeAnahtari {
  durum: 'yok' | 'subesiz' | 'kisa' | 'ortakla-ayni' | 'bulutta-yok' | 'bulutta-yok-ortaksiz' | 'bag-reddi' | 'kullaniliyor' | 'denenmedi';
  ad: string | null;
}

/** AsilPOS Uzaktan kartında şube anahtarının durumu; boşsa satır yok (ortak anahtar, eskisi gibi). Ekranın dilinde (KS37) */
export function subeAnahtariLine(s: SubeAnahtari | undefined, dil: Dil = 'tr'): string | null {
  if (!s || s.durum === 'yok') return null;
  const ad = s.ad ?? cevir(dil, 'baglanti.subeAnahtari.varsayilanAd');
  switch (s.durum) {
    case 'subesiz':
      return cevir(dil, 'baglanti.subeAnahtari.subesiz');
    case 'kisa':
      return cevir(dil, 'baglanti.subeAnahtari.kisa');
    case 'ortakla-ayni':
      return cevir(dil, 'baglanti.subeAnahtari.ortaklaAyni', { ad });
    case 'bulutta-yok':
      return cevir(dil, 'baglanti.subeAnahtari.buluttaYok', { ad });
    case 'bulutta-yok-ortaksiz':
      return cevir(dil, 'baglanti.subeAnahtari.buluttaYokOrtaksiz', { ad });
    case 'bag-reddi':
      return cevir(dil, 'baglanti.subeAnahtari.bagReddi', { ad });
    case 'kullaniliyor':
      return cevir(dil, 'baglanti.subeAnahtari.kullaniliyor', { ad });
    default:
      return cevir(dil, 'baglanti.subeAnahtari.denenmedi', { ad });
  }
}

const QUERY = ['admin', 'baglanti'] as const;

/** Satırın kartı (CONN_GROUPS kimliği); bilinmeyen anahtarda boş */
const grupOf = (key: string) => CONN_GROUPS.find((g) => g.fields.some((f) => f.key === key))?.id ?? '';

/** Başlığın açıklamasındaki parçalar (`baglanti.parca.<ad>` ve ilgi ekli `<ad>Ilgi`) */
type Parca = 'panel' | 'uzaktan' | 'site' | 'token' | 'platform';

/**
 * Başlığın açıklaması: "a, b ve c'nin adresleri ve gizli kodları"; ilgi eki yalnız sonuncuda (boş öğeler atlanır).
 * İngilizcede "Addresses and secret codes for a, b and c"
 */
export function adresMetni(parcalar: (Parca | false)[], dil: Dil = 'tr'): string {
  const p = parcalar.filter((x): x is Parca => !!x);
  const son = cevir(dil, `baglanti.parca.${p[p.length - 1]!}Ilgi`);
  const liste = p.length < 2 ? son : cevir(dil, 'baglanti.ikili', { liste: p.slice(0, -1).map((x) => cevir(dil, `baglanti.parca.${x}`)).join(', '), son });
  return cevir(dil, 'baglanti.aciklama', { liste });
}

/** Kaydedince ne olur: Windows kurulumunda bekçi yeniden başlatır, değilse elle */
const savedText = (v: ConnView, dil: Dil) => cevir(dil, v.restart === 'otomatik' ? 'baglanti.kaydedildiOto' : 'baglanti.kaydedildiElle');

/**
 * Bir bağlantının kartı (lafmaliyet, Uzaktan, site...): adres ve kimlik alanları değeriyle, gizli anahtarlar boş gelir
 * ("Tanımlı" yazar; yazılırsa değişir, boş bırakılırsa aynen kalır). Kaydet yalnız değişen alanları gönderir; adresi
 * silmek satırı kaldırır. "Bağlantıyı kaldır" kartın bütün satırlarını siler
 */
/** Platform kartında şube: Vercel'de bu şubenin anahtarları hangi adla girilir (yalnız ad, değer değil) */
function subeLine(groupId: string, bulut: ConnView['bulut'], dil: Dil): string {
  if (!bulut?.sube) return cevir(dil, 'baglanti.subeGecersiz');
  return cevir(dil, 'baglanti.subeSatiri', { sube: bulut.sube, onek: groupId.toUpperCase() });
}

/** Asil yönetim panelinin adı (kaynak satırı; Şube ayarları › Paket servis bağlantıları'ndan girilir) */
export const PANEL_KAYNAGI = PANEL_ADI;

/** Sınama sonucunun rengi: yalnız düzeltilmesi gereken kırmızı, yeniden denenen sarı; ötekiler kartın soluk yazısı */
export const PANEL_TON: Record<PanelTonu, string> = { iyi: '', bilgi: '', uyari: 'text-[var(--admin-warning)]', hata: 'text-[var(--admin-danger-ink)]' };

/**
 * Platform kartında bağlantı sınamasının sonucu (yalnız değerleri panelden gelen platformda): sade cümle ve sınamanın
 * saati. Platform neden açılmadıysa burada yazar (shared/platform-panel.ts `panelDurumMetni`)
 */
export function panelLine(platform: PanelPlatform, panel: PanelGorunumu | undefined, dil: Dil = 'tr'): { metin: string; ton: PanelTonu } | null {
  const d = panel?.platformlar[platform];
  if (!d) return null;
  const { metin: turkce, ton } = panelDurumMetni(platform, d.mod, d.sonuc, panel!.otomatik);
  const metin = sunucuMetni(dil, turkce);
  return { metin: d.at ? `${metin} · ${fmtTime(d.at)}` : metin, ton };
}

/** "Panelden şimdi al": iki platform kartında aynı düğme, aynı istek (bağlantı sorusu tektir); en sık 30 saniyede bir */
interface PanelPull {
  busy: boolean;
  /** Bekleme sürerken true (sunucu da 30 saniye dolmadan kabul etmez) */
  waiting: boolean;
  run: () => void;
}

/**
 * Platform kartında anahtarların kaynağı: Asil yönetim paneli (Şube ayarları › Paket servis bağlantıları; platformda
 * değeri varsa önce gelir), bulut (Vercel'deki AsilPOS Uzaktan, yalnız bu şubenin adıyla girilenler) ya da yerel, ve son
 * alımın saati. Hiçbiri yoksa "Bu şubede tanımlı değil" yalnız bu şube için son çekim başarılıysa
 * (Marina'da Trendyol yok); hiç çekilmediyse, son çekim olmadıysa, Uzaktan kurulu değilse ya da şube geçersizse nedeni yazar
 */
export function cloudLine(state: FieldState[], bulut: ConnView['bulut'], dil: Dil = 'tr'): string {
  const fromPanel = state.some((s) => s.source === 'panel');
  const fromCloud = state.some((s) => s.source === 'bulut');
  const fromLocal = state.some((s) => s.source === 'yerel');
  const error = bulut?.ok === false && bulut.error ? sunucuMetni(dil, bulut.error) : null;
  const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
  const c = (k: Parameters<typeof cevir>[1], saat?: number) => cevir(dil, k, saat === undefined ? undefined : { saat: fmtTime(saat) });
  if (fromPanel) return line(c(fromLocal ? 'baglanti.kaynak.panelYerel' : 'baglanti.kaynak.panel'), bulut?.panelAt ? c('baglanti.sonAlim', bulut.panelAt) : null);
  if (fromCloud || fromLocal) {
    const source = c(fromCloud && fromLocal ? 'baglanti.kaynak.bulutYerel' : fromCloud ? 'baglanti.kaynak.bulut' : 'baglanti.kaynak.yerel');
    const at = !bulut?.uzaktan ? c('baglanti.uzaktanKuruluDegil') : bulut.at ? c('baglanti.sonCekim', bulut.at) : c('baglanti.henuzCekilmediKucuk');
    return line(source, at, error);
  }
  if (!bulut?.uzaktan) return c('baglanti.tanimsizUzaktanYok');
  if (!bulut.sube) return c('baglanti.tanimsizSubeGecersiz');
  if (!bulut.at) return line(c(bulut.ok === false ? 'baglanti.buluttanCekilemedi' : 'baglanti.buluttanHenuzCekilmedi'), error);
  if (bulut.ok === false) return line(c('baglanti.sonCekimOlmadi'), c('baglanti.sonBasariliCekim', bulut.at), error);
  return c('baglanti.buSubedeYok', bulut.at);
}

function GroupCard({
  group,
  state,
  editable,
  onSaved,
  bulut,
  panel,
  pull,
}: {
  group: ConnGroup;
  state: FieldState[];
  editable: boolean;
  onSaved: (v: ConnView) => void;
  bulut?: ConnView['bulut'];
  panel?: PanelGorunumu;
  /** Yalnız patronda ve kasa panele bağlıyken: "Panelden şimdi al" */
  pull?: PanelPull;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const baslik = grupAdi(group, dil);
  const cloudGroup = CLOUD_KEY_GROUPS.some((g) => g.id === group.id);
  const panelDurumu = (PANEL_PLATFORMLARI as readonly string[]).includes(group.id) ? panelLine(group.id as PanelPlatform, panel, dil) : null;
  const initial = () => Object.fromEntries(group.fields.map((f) => [f.key, f.kind === 'secret' ? '' : (state.find((s) => s.key === f.key)?.value ?? '')]));
  const [draft, setDraft] = useState<Record<string, string>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const stateKey = state.map((s) => `${s.key}:${s.set}:${s.value ?? ''}`).join('|');
  // Sunucudan gelen yeni durum (kayıttan sonra, yeniden başlayınca) taslağı sıfırlar
  useEffect(() => setDraft(initial()), [stateKey]);

  const fieldOf = (key: string) => state.find((s) => s.key === key);
  const dirty = group.fields.filter((f) => (f.kind === 'secret' ? draft[f.key] !== '' : draft[f.key] !== (fieldOf(f.key)?.value ?? '')));
  const anySet = state.some((s) => s.set);
  // Uzaktan: ortak anahtar yerine yalnız şube anahtarı da yeter (yurt dışındaki ya da mağaza kasası)
  const subeAnahtariYeter = (key: string) => key === ORTAK_ANAHTAR_ENV && !!fieldOf(SUBE_ANAHTARI_ENV)?.set;
  const allSet = group.fields.filter((f) => !f.optional && !subeAnahtariYeter(f.key)).every((f) => fieldOf(f.key)?.set);

  const send = async (values: Record<string, string | null>, what: 'save' | 'clear') => {
    setBusy(what);
    try {
      const v = await put<ConnView & { changed: string[] }>('/admin/baglanti', { values });
      onSaved(v);
      toast.ok(what === 'clear' ? t('baglanti.kaldirildi', { ad: baslik }) : savedText(v, dil));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    if (busy || !dirty.length) return;
    const next: Record<string, string> = {};
    const values: Record<string, string | null> = {};
    for (const f of dirty) {
      const r = checkConnValue(f, draft[f.key] ?? '', dil);
      if ('error' in r) next[f.key] = r.error.replace(`${alanAdi(f, dil)}: `, '');
      else values[f.key] = r.value;
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    await send(values, 'save');
  };
  const clear = async () => {
    if (busy) return;
    const ok = await confirmDialog({
      title: t('baglanti.kaldirSoru', { ad: baslik }),
      body: t('baglanti.kaldirMetin'),
      confirmLabel: t('baglanti.kaldir'),
      tone: 'danger',
    });
    if (ok) await send(Object.fromEntries(group.fields.map((f) => [f.key, null])), 'clear');
  };

  return (
    <Card
      title={baslik}
      subtitle={grupAciklamasi(group, dil)}
      actions={
        <Badge tone={allSet ? 'success' : anySet ? 'warning' : 'neutral'} dot>
          {allSet ? t('baglanti.tanimli') : anySet ? t('baglanti.eksik') : t('baglanti.bos')}
        </Badge>
      }
      bodyClassName="space-y-4"
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {group.id === 'uzaktan' && subeAnahtariLine(bulut?.subeAnahtari, dil) && (
          <p data-sube-anahtari className="text-[13px] text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">
            {subeAnahtariLine(bulut?.subeAnahtari, dil)}
          </p>
        )}
        {cloudGroup && (
          <div className="space-y-0.5 text-[13px] text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">
            <p data-bulut-sube>{subeLine(group.id, bulut, dil)}</p>
            <p data-bulut-kaynak>{cloudLine(state, bulut, dil)}</p>
            {panelDurumu && (
              <p data-panel-durum className={cn(PANEL_TON[panelDurumu.ton])}>
                {panelDurumu.metin}
              </p>
            )}
          </div>
        )}
        {cloudGroup && pull && (
          // Sahibin panelde girdiği anahtar 10 dakikayı beklemeden alınır; iki kartta aynı düğme (tek soru)
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button size="sm" icon={<RefreshCw className="size-4" />} loading={pull.busy} disabled={pull.waiting && !pull.busy} onClick={pull.run} data-panelden-al>
              {t('baglanti.paneldenAl')}
            </Button>
            <span className="text-xs text-[var(--admin-text-mute)]">{pull.waiting && !pull.busy ? t('baglanti.yarimDakika') : t('baglanti.paneldenAlIpucu')}</span>
          </div>
        )}
        {group.fields.map((f) => {
          const st = fieldOf(f.key);
          const secret = f.kind === 'secret';
          const cloud = st?.source === 'bulut' || st?.source === 'panel';
          return (
            <Field key={f.key} label={alanAdi(f, dil)} hint={alanIpucu(f, dil)} error={errors[f.key] ?? null}>
              {(() => {
                const common = {
                  name: f.key,
                  value: draft[f.key] ?? '',
                  onChange: (e: ChangeEvent<HTMLInputElement>) => {
                    setDraft({ ...draft, [f.key]: e.target.value });
                    if (errors[f.key]) setErrors({ ...errors, [f.key]: '' });
                  },
                  disabled: !editable || !!busy,
                  placeholder: cloud ? (st?.source === 'panel' ? t('baglanti.paneldenTanimli') : t('baglanti.buluttanTanimli')) : secret ? (st?.set ? t('baglanti.tanimliDegistir') : t('baglanti.tanimliDegil')) : (f.placeholder ?? ''),
                  autoCapitalize: 'none',
                  spellCheck: false,
                  className: 'font-mono text-[13px]',
                };
                // Gizli alan (anahtar, parola): şifre kutusu; gizliyken değerin karakterleri sayfaya yazılmaz
                const parola = /parola/i.test(f.label);
                return secret ? (
                  <PasswordInput {...common} autoComplete="new-password" showLabel={t(parola ? 'baglanti.parolayiGoster' : 'baglanti.anahtariGoster')} hideLabel={t(parola ? 'baglanti.parolayiGizle' : 'baglanti.anahtariGizle')} />
                ) : (
                  <Input {...common} type={f.kind === 'url' ? 'url' : 'text'} autoComplete="off" />
                );
              })()}
            </Field>
          );
        })}
        {editable && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--admin-divider)] pt-4 max-sm:[&>*]:grow">
            <Button type="submit" variant="primary" icon={<Save className="size-4" />} loading={busy === 'save'} disabled={!dirty.length || (!!busy && busy !== 'save')}>
              {t('baglanti.kaydet')}
            </Button>
            {anySet && (
              <Button variant="dangerGhost" icon={<Trash2 className="size-4" />} loading={busy === 'clear'} disabled={!!busy && busy !== 'clear'} onClick={() => void clear()}>
                {t('baglanti.kaldir')}
              </Button>
            )}
          </div>
        )}
      </form>
    </Card>
  );
}

/** Şube kurulumu kartının rozeti: kuruldu, kalıcı hata, yeniden denenecek, kod bekliyor ya da elle kurulan kasa */
function kurulumBadge(k: KurulumView, dil: Dil): { tone: 'success' | 'danger' | 'warning' | 'neutral'; text: string } {
  const c = (a: Parameters<typeof cevir>[1]) => cevir(dil, a);
  if (k.durum?.ok) return { tone: 'success', text: c('baglanti.kurulum.kuruldu') };
  if (k.durum && k.durum.kalici) return { tone: 'danger', text: c('baglanti.kurulum.kurulamadi') };
  if (k.durum) return { tone: 'warning', text: c('baglanti.kurulum.yenidenDenenecek') };
  if (k.kodBekliyor) return { tone: 'warning', text: c('baglanti.kurulum.bekliyor') };
  return k.sube ? { tone: 'neutral', text: c('baglanti.kurulum.elle') } : { tone: 'warning', text: c('baglanti.kurulum.subeYok') };
}

/**
 * Şube kurulumu (ladmin › Şubeler'in şubeye özel kurucusu, docs/03-ENTEGRASYON.md §4b): kasanın şubesi, kodun ladmin'e
 * verilip verilmediği, son denemenin saati ve hatası. Şube seçilmediyse neyin beklediğini söyler. Yalnız durum: kod ve
 * anahtar görünmez, yazılacak bir şey yok
 */
function KurulumCard({ k }: { k: KurulumView }) {
  const t = useT();
  const dil = useDilDegeri();
  const badge = kurulumBadge(k, dil);
  const d = k.durum;
  return (
    <Card
      title={t('baglanti.kurulum.baslik')}
      subtitle={t('baglanti.kurulum.altBaslik')}
      actions={
        <Badge tone={badge.tone} dot>
          {badge.text}
        </Badge>
      }
      bodyClassName="space-y-3 text-sm [overflow-wrap:anywhere]"
    >
      <p data-kurulum-sube>{k.sube ? t('baglanti.kurulum.sube', { ad: k.subeAdi ?? k.sube, sube: k.sube }) : t('ayarlar.sube.yok')}</p>
      {d?.ok && d.sube && (
        <p className="text-[var(--admin-text-soft)]" data-kurulum-durum>
          {t('baglanti.kurulum.paneldenKuruldu', { ad: d.sube.ad, sube: d.sube.id, zaman: tarihSaat(d.at, dil) })}
        </p>
      )}
      {d && !d.ok && (
        <Notice tone={d.kalici ? 'danger' : 'warn'} title={d.kalici ? t('baglanti.kurulum.yapilamadi') : t('baglanti.kurulum.henuzYapilamadi')} className="text-[13px]">
          <span data-kurulum-hata>
            {t('baglanti.kurulum.hataSatiri', { hata: sunucuMetni(dil, d.hata) ?? t('baglanti.kurulum.bilinmeyenHata'), zaman: tarihSaat(d.at, dil) })}
            {d.kalici ? '' : t('baglanti.kurulum.yenidenDenenir')}
          </span>
        </Notice>
      )}
      {!d && k.kodBekliyor && <p className="text-[var(--admin-text-soft)]">{t('baglanti.kurulum.kodBekliyor')}</p>}
      {!d && !k.kodBekliyor && <p className="text-[var(--admin-text-soft)]">{t('baglanti.kurulum.elleKurulan')}</p>}
      {k.merkezUyarisi && (
        <Notice tone="warn" title={t('baglanti.kurulum.merkezKapali')} className="text-[13px]">
          {sunucuMetni(dil, k.merkezUyarisi)}
        </Notice>
      )}
    </Card>
  );
}

/**
 * Hazır satırlar: kurulumda sahibe verilen ayar satırları (ANAHTAR=değer) olduğu gibi yapıştırılır. Bilinen anahtarlar
 * ayarlar dosyasına, Pavo'nun adresi ve seri no'su yazarkasa ayarına gider; bilinmeyenler söylenir, yazılmaz
 */
function PasteCard({ onSaved }: { onSaved: (v: ConnView) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  const profil = useProfil();
  const apply = async () => {
    if (busy) return;
    const { values, unknown: tanimsiz, later } = parseEnvLines(text);
    const { PAVO_URL: pavoUrl, PAVO_SERIAL: pavoSerial, ...rest } = values;
    // Şube profilinin kapısı kapalı kartın satırları (yurt dışında Pavo ve Token; mağazada paket platformları) yazılmaz,
    // tanınmayan satır gibi söylenir (KP-12; sunucu da 403 verir)
    const kullanilmayan = Object.keys(values).filter((k) => (k.startsWith('PAVO_') ? !kapiAcik('yazarkasa', profil) : !baglantiAcik(grupOf(k), profil)));
    const unknown = [...tanimsiz, ...kullanilmayan];
    const [PAVO_URL, PAVO_SERIAL] = kapiAcik('yazarkasa', profil) ? [pavoUrl, pavoSerial] : [undefined, undefined];
    const conn: Record<string, string | null> = {};
    const bad: string[] = [];
    for (const [key, raw] of Object.entries(rest)) {
      if (key.startsWith('PAVO_') || kullanilmayan.includes(key)) continue;
      const r = checkConnValue(connField(key)!, raw, dil);
      if ('error' in r) bad.push(r.error);
      else if (r.value != null) conn[key] = r.value;
    }
    if (bad.length) return setNote({ tone: 'danger', text: bad.join(' · ') });
    const pavo = PAVO_URL && PAVO_SERIAL;
    if (!Object.keys(conn).length && !pavo)
      return setNote({ tone: later.length ? 'info' : 'danger', text: later.length ? t('baglanti.yapistir.sonraGirilecek', { liste: later.join(', ') }) : t('baglanti.yapistir.taninanYok') });
    setBusy(true);
    setNote(null);
    try {
      const done: string[] = [];
      if (pavo) {
        await put('/okc/pavo', { address: PAVO_URL, serial: PAVO_SERIAL });
        void qc.invalidateQueries({ queryKey: ['okc'] });
        done.push(t('baglanti.yapistir.pavo'));
      }
      if (Object.keys(conn).length) {
        const v = await put<ConnView & { changed: string[] }>('/admin/baglanti', { values: conn });
        onSaved(v);
        done.push(t('baglanti.yapistir.bilgi', { sayi: v.changed.length }));
      }
      setText('');
      toast.ok(t('baglanti.yapistir.kaydedildi', { liste: done.length > 1 ? t('baglanti.ikili', { liste: done[0]!, son: done[1]! }) : done[0]! }));
      const skipped = [
        later.length ? t('baglanti.yapistir.sonraYazilmadi', { liste: later.join(', ') }) : '',
        unknown.length ? t('baglanti.yapistir.taninmayan', { liste: unknown.join(', ') }) : '',
      ].filter(Boolean);
      if (skipped.length) setNote({ tone: 'info', text: skipped.join(' · ') });
    } catch (e) {
      setNote({ tone: 'danger', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('baglanti.yapistir.baslik')} subtitle={t('baglanti.yapistir.altBaslik')} bodyClassName="space-y-3">
      <Field label={t('baglanti.yapistir.etiket')}>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} spellCheck={false} autoCapitalize="none" placeholder={'LAFMALIYET_URL=https://…\nLAFMALIYET_SYNC_SECRET=…'} className="font-mono text-[13px]" />
      </Field>
      {note && (
        <Notice tone={note.tone} className="text-[13px] [overflow-wrap:anywhere]">
          {note.text}
        </Notice>
      )}
      <div className="flex max-sm:[&>*]:grow">
        <Button icon={<ClipboardPaste className="size-4" />} loading={busy} disabled={!text.trim()} onClick={() => void apply()}>
          {t('baglanti.yapistir.kaydet')}
        </Button>
      </div>
    </Card>
  );
}

/**
 * Yönetim › Bağlantı bilgileri: lafmaliyet, AsilPOS Uzaktan, site, Token ve paket platformlarının adresleri ve anahtarları
 * (şube profilinin kapısı kapalı kartlar yok: shared/profil-ekranlari.ts `PROFIL_BAGLANTILARI`). Ayarlar dosyasına yazılır (server/lib/ayar-dosyasi.ts); Windows kurulumunda bekçi AsilPOS'u birkaç saniyede yeni
 * bilgilerle açar, ekran o sırada durumu yoklar. Görme ayar yetkisiyle, yazma yalnız patron
 */
export default function ConnectionsAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const me = useAuth((s) => s.me);
  const q = useQuery({
    queryKey: QUERY,
    queryFn: () => get<ConnView>('/admin/baglanti'),
    // Yeniden başlama beklenirken sık bakılır: sunucu yeni bilgilerle açılınca "bekliyor" kalkar
    refetchInterval: (query) => (query.state.data?.pending && query.state.data.restart === 'otomatik' ? 2500 : false),
    retry: 6,
  });
  const [waiting, setWaiting] = useState(false);
  const d = q.data;
  useEffect(() => {
    if (waiting && d && !d.pending) {
      setWaiting(false);
      toast.ok(t('baglanti.acildi'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, d]);

  const onSaved = (v: ConnView) => {
    qc.setQueryData(QUERY, v);
    if (v.pending && v.restart === 'otomatik') setWaiting(true);
  };
  const patron = me?.role === 'patron';
  const profil = useProfil();
  const yazarkasa = kapiAcik('yazarkasa', profil);

  // "Panelden şimdi al": sunucu 30 saniyede bir kabul eder; düğme o sürede bekler (iki kartta birlikte)
  const [pulling, setPulling] = useState(false);
  const [pullUntil, setPullUntil] = useState(0);
  useEffect(() => {
    if (!pullUntil) return;
    const t = setTimeout(() => setPullUntil(0), Math.max(0, pullUntil - Date.now()));
    return () => clearTimeout(t);
  }, [pullUntil]);
  const pullNow = async () => {
    if (pulling || pullUntil) return;
    setPulling(true);
    try {
      const v = await post<ConnView>('/admin/baglanti/panelden-al');
      qc.setQueryData(QUERY, v);
      // Platform kendiliğinden açılmış olabilir: mod ve sipariş şeridi yenilensin
      void qc.invalidateQueries({ queryKey: ['platforms'] });
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      const lines = PANEL_PLATFORMLARI.map((p) => {
        const line = panelLine(p, v.panel, dil);
        return line ? `${PLATFORM_LABEL[p]}: ${line.metin}` : null;
      }).filter(Boolean);
      toast.ok(lines.length ? t('baglanti.paneldenAlindi', { liste: lines.join(' · ') }) : t('baglanti.paneldenAlindiYok'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setPulling(false);
      setPullUntil(Date.now() + 30_000);
    }
  };
  // Site kartı yalnız siteye bağlı kasada (DS-2, Ş-E9): site adresi ya da anahtarı tanımlıysa görünür. Sitesiz kasada kart
  // ve site sözü yok; site bağı gerekirse satır "Hazır satırları yapıştır" ile girilir (LAFFOGATO_URL), sonra kart kendiliğinden gelir
  // Şube profilinin kapıları (KP-12; shared/profil-ekranlari.ts `PROFIL_BAGLANTILARI`): yurt dışında Token yazarkasası,
  // mağazada ve yurt dışında paket platformları ve site kartı yok (sunucu da görünümde vermez, anahtarı yazmaz)
  const site = (!d || !!d.groups.find((g) => g.id === 'site')?.fields.some((f) => f.set)) && baglantiAcik('site', profil);
  const groups = CONN_GROUPS.filter((g) => (g.id === 'site' ? site : baglantiAcik(g.id, profil)));
  const token = baglantiAcik('tokenx', profil);
  const platform = ['yemeksepeti', 'getir', 'trendyol'].some((g) => baglantiAcik(g, profil));
  const aciklama = adresMetni(['panel', 'uzaktan', site && 'site', token && 'token', platform && 'platform'], dil);
  const header = <PageHeader title={t('baglanti.baslik')} description={aciklama} />;

  if (!d)
    return (
      <div className="space-y-4">
        {header}
        {q.isError ? (
          <ErrorState className={CARD} title={t('baglanti.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : (
          <div role="status" aria-label={t('baglanti.yukleniyor')} className="grid items-start gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-56 rounded-[var(--r-card)]" />
            ))}
          </div>
        )}
      </div>
    );

  const editable = d.available && patron;
  return (
    <div className="space-y-4">
      {header}
      {!d.available && (
        <Notice tone="info" title={t('baglanti.dosyadanBaslik')}>
          {parcala(t('baglanti.dosyadanMetin'), { dosya: <code className={CODE}>.env</code> })}
        </Notice>
      )}
      {d.available && d.pending && (
        <Notice tone={d.restart === 'otomatik' ? 'info' : 'warn'} role="status" title={d.restart === 'otomatik' ? t('baglanti.yenidenBasliyor') : t('baglanti.henuzGecerliDegil')}>
          {d.restart === 'otomatik' ? t('baglanti.birkacSaniye') : t('baglanti.yenidenBaslatinca')}
        </Notice>
      )}
      {d.available && !patron && <Notice tone="info">{t('baglanti.yalnizPatron')}</Notice>}
      <p className="text-sm text-muted">
        {yazarkasa && (
          <>
            {parcala(t('baglanti.pavoNotu'), {
              baglanti: (
                <Link to="/yonetim/yazarkasa" className="font-semibold text-[var(--admin-primary-ink)] underline underline-offset-2">
                  {t('baglanti.yazarkasaPos')}
                </Link>
              ),
            })}{' '}
          </>
        )}
        {t('baglanti.gizliNotu')}
      </p>
      {d.kurulum && <KurulumCard k={d.kurulum} />}
      {editable && <PasteCard onSaved={onSaved} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <GroupCard
            key={g.id}
            group={g}
            state={d.groups.find((x) => x.id === g.id)?.fields ?? []}
            editable={editable}
            onSaved={onSaved}
            bulut={d.bulut}
            panel={d.panel}
            pull={patron && d.panel?.bagli ? { busy: pulling, waiting: pullUntil > 0, run: () => void pullNow() } : undefined}
          />
        ))}
      </div>
    </div>
  );
}
