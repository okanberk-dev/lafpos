import { Pencil, RotateCcw, Save, Users } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, EmptyState, Notice } from '@/components/ui/misc';
import { errorMessage, put } from '@/lib/api';
import { useT } from '@/lib/dil';
import { useKapi } from '@/lib/profilKapisi';
import { toast } from '@/lib/toast';

/** GET /cash/days/:id `worked`: o gün çalışanlar (docs/03-ENTEGRASYON.md §4.8) */
export interface WorkedDTO {
  /** Geçerli liste: kayıtlardan çıkan; düzeltme varsa onun eklediği katılır, çıkardığı düşer (kapanmış günde seçilenin tamamı) */
  ids: string[];
  /** Günün kayıtlarından çıkan (adisyon, kalem, ödeme, kasa hareketi, vardiya sayımı, günü açan ve kapatan) */
  derivedIds: string[];
  /** "Bugün çalışanlar" elle düzeltildi */
  corrected: boolean;
  /** Seçilebilecek personel; `linked`: lafmaliyet personeline bağlı (yalnız bağlı kişi lafmaliyet'e gider) */
  people: { id: string; name: string; active: boolean; linked: boolean }[];
}

/**
 * Kasa › Geçmiş günler › "Bugün çalışanlar": lafmaliyet'in yemek kartı günleri bu listeden (bağlı kişilerin personel
 * kimliği gider, ad gitmez). Liste günün kayıtlarından çıkar; ortak girişle çalışan ya da hiç giriş yapmayan (bar)
 * personel görünmez, yalnız günü kapatan yönetici görünür: yönetim düzeltir, düzeltme kayıtların yerine geçer ve gün
 * lafmaliyet'e yeniden gider
 */
export function WorkedStaffCard({ dayId, worked, editable, onSaved }: { dayId: string; worked: WorkedDTO; editable: boolean; onSaved: () => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const byId = new Map(worked.people.map((p) => [p.id, p]));
  const people = worked.ids
    .map((id) => byId.get(id))
    .filter((p): p is WorkedDTO['people'][number] => !!p)
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const anyLinked = worked.people.some((p) => p.linked);
  return (
    <Card
      title={t('calisanlar.baslik')}
      subtitle={worked.corrected ? t('calisanlar.elle') : t('calisanlar.kayittan')}
      actions={
        editable ? (
          <Button size="sm" icon={<Pencil className="size-4" />} className="pointer-coarse:min-h-11" onClick={() => setEditing(true)}>
            {t('calisanlar.duzelt')}
          </Button>
        ) : undefined
      }
    >
      {people.length === 0 ? (
        <EmptyState compact icon={<Users />} title={worked.corrected ? t('calisanlar.kimseYok') : t('calisanlar.kayitYok')} />
      ) : (
        <ul className="flex flex-wrap gap-2 px-4 py-3" aria-label={t('calisanlar.etiket')}>
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-1.5 rounded-[var(--r-chip)] border border-[var(--admin-border)] bg-surface-2 px-3 py-1.5 text-sm">
              <span className="font-medium">{p.name}</span>
              {anyLinked && !p.linked && <Badge>{t('calisanlar.bagliDegil')}</Badge>}
            </li>
          ))}
        </ul>
      )}
      {editing && <WorkedEditor dayId={dayId} worked={worked} onClose={() => setEditing(false)} onSaved={onSaved} />}
    </Card>
  );
}

function WorkedEditor({ dayId, worked, onClose, onSaved }: { dayId: string; worked: WorkedDTO; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  // Yemek kartı kapısı kapalı şubede (mağaza, yurt dışı) yemek kartından söz edilmez
  const yemekKarti = useKapi('yemekKarti');
  const [picked, setPicked] = useState<string[]>(worked.ids);
  const [saving, setSaving] = useState(false);
  const derived = new Set(worked.derivedIds);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const save = async (userIds: string[] | null) => {
    setSaving(true);
    try {
      await put(`/cash/days/${dayId}/worked`, { userIds });
      toast.ok(userIds == null ? t('calisanlar.kayitlaraDondu') : t('calisanlar.kaydedildi'));
      onSaved();
      onClose();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={t('calisanlar.duzeltBaslik')}
      subtitle={t('calisanlar.duzeltAlt')}
      footer={
        <>
          {worked.corrected && (
            <Button icon={<RotateCcw className="size-4" />} disabled={saving} onClick={() => void save(null)}>
              {t('calisanlar.kayitlaraDondur')}
            </Button>
          )}
          <div className="flex-1" />
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" icon={<Save className="size-4" />} loading={saving} onClick={() => void save(picked)}>
            {t('siparis.kaydet')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <div role="group" aria-label={t('calisanlar.etiket')} className="flex flex-wrap gap-2">
          {worked.people.map((p) => (
            <Chip key={p.id} on={picked.includes(p.id)} tone="ink" className="pointer-fine:min-h-11" onClick={() => toggle(p.id)}>
              {p.name}
              {derived.has(p.id) && <span className="sr-only"> {t('calisanlar.kayitlardaVar')}</span>}
            </Chip>
          ))}
        </div>
        <Notice tone="info">{t(yemekKarti ? 'calisanlar.kafeNot' : 'calisanlar.magazaNot')}</Notice>
      </div>
    </Modal>
  );
}
