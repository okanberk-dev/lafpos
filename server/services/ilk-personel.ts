import { and, eq, ne } from 'drizzle-orm';
import { ILK_PERSONEL_ETIKETI, ILK_PERSONEL_ROLLERI, type IlkPersonelOzetiDTO, type IlkPersonelRolu } from '@shared/acilis';
import { type Dil, gecerliDil } from '@shared/dil';
import { type DB, db, schema, type Tx } from '../db/client';
import { type AuthUser } from '../lib/auth';
import { type Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { isSamplePinHash } from '../lib/ornek-pin';
import { getSyncState, setSyncState } from '../lib/settings';

/**
 * İlk personel (docs/03-ENTEGRASYON.md §4d "İlk personel"): asıl yönetici şubeyi açarken ladmin'de Patron, Müdür ve
 * Barista'nın adını ve PIN'ini girer; kasa bağlanırken (ya da kurulum koduyla) PIN'ler kasanın açık anahtarıyla şifreli
 * gelir. Kasa çözer, kurallarını denetler ve hemen kendi PIN özetiyle özetler (server/sync/ladmin-acilis.ts): burada
 * yalnız özet durur (`sync_state` `acilis.personel`). Düz PIN hiçbir yere yazılmaz.
 *
 * Uygulama anı "Denemeyi bitir" ya da "Geçişi tamamla"nın işlemidir (services/deneme.ts), denetim kaydı silindikten
 * sonra: Patron işlemi yapan patron hesabına, Müdür örnek PIN'li Müdür satırına, Barista örnek PIN'li Kasa
 * (kasiyer) satırına yazılır. O rolde örnek PIN'li satır kalmadıysa (deneme sırasında elle değiştirilmiş) kasadaki
 * geçerlidir, panelinki atlanır; PIN başka bir hesabın PIN'iyle aynıysa o kişi atlanır (kimde olduğu söylenmez).
 * Patron yeni PIN yazarsa o geçer. Garson ve Bar ekranı bugünkü gibi kapanır.
 */

export const ILK_PERSONEL_KEY = 'acilis.personel';

export interface BekleyenKisi {
  rol: IlkPersonelRolu;
  ad: string;
  /** Kasanın PIN özeti (server/lib/auth.ts `hashPin`); düz PIN değil */
  pinHash: string;
  /** Panelde seçilen ekran dili; seçilmediyse alan yok (hesabın diline dokunulmaz) */
  dil?: Dil;
}

export interface BekleyenPersonel {
  v: 1;
  at: number;
  sube: { id: string; ad: string } | null;
  kisi: BekleyenKisi[];
}

function oku(raw: unknown): BekleyenPersonel | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || !Array.isArray(o.kisi)) return null;
  const kisi = o.kisi.filter(
    (k): k is BekleyenKisi =>
      !!k && typeof k === 'object' && ILK_PERSONEL_ROLLERI.includes((k as BekleyenKisi).rol) && typeof (k as BekleyenKisi).ad === 'string' && /^[0-9a-f]{64}$/.test(String((k as BekleyenKisi).pinHash)),
  );
  return kisi.length ? { v: 1, at: typeof o.at === 'number' ? o.at : 0, sube: (o.sube as BekleyenPersonel['sube']) ?? null, kisi } : null;
}

/** Bekleyen ilk personel (yalnız özetler); yoksa null */
export function bekleyenPersonel(): BekleyenPersonel | null {
  return oku(getSyncState(ILK_PERSONEL_KEY));
}

/** Bağlanınca gelen personeli saklar (öncekinin yerine geçer); boş listede kaydı siler */
export function personeliSakla(sube: { id: string; ad: string } | null, kisi: BekleyenKisi[], now = Date.now()): void {
  if (!kisi.length) {
    db.delete(schema.syncState).where(eq(schema.syncState.key, ILK_PERSONEL_KEY)).run();
    return;
  }
  setSyncState(ILK_PERSONEL_KEY, { v: 1, at: now, sube, kisi } satisfies BekleyenPersonel);
}

/** Pencerenin listesi: bekleyen kişilerin rolü ve adı (PIN yok); yoksa null */
export function bekleyenOzet(): { rol: IlkPersonelRolu; ad: string }[] | null {
  const p = bekleyenPersonel();
  return p ? p.kisi.map((k) => ({ rol: k.rol, ad: k.ad })) : null;
}

/**
 * Patronun bekleyen PIN'i işlenebilir mi: patronun şu anki PIN'i örnek PIN ve bekleyen PIN başka bir hesapta değil.
 * Öyleyse "Denemeyi bitir" yeni PIN istemez (bekleyen PIN geçer)
 */
export function bekleyenPatronGecer(t: Tx | DB, userId: string): boolean {
  const p = oku(t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, ILK_PERSONEL_KEY)).get()?.value);
  const patron = p?.kisi.find((k) => k.rol === 'patron');
  if (!patron) return false;
  const me = t.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, userId)).get();
  if (!me || !isSamplePinHash(me.pinHash)) return false;
  return !t
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.pinHash, patron.pinHash), ne(schema.users.id, userId)))
    .get();
}

const etiket = (k: { rol: IlkPersonelRolu; ad: string }) => `${ILK_PERSONEL_ETIKETI[k.rol]} (${k.ad})`;

/**
 * Bekleyen ilk personeli hesaplara yazar (çağıranın işleminde; denetim kaydı silindikten sonra). Örnek PIN'li öbür
 * hesapların kapatılmasından ÖNCE çağrılır: PIN'i yazılan Müdür ve Kasa satırı artık örnek PIN'li değildir, açık kalır.
 * Bekleyen kayıt yoksa null (hiçbir şey değişmez, denetime bir şey yazılmaz)
 */
export function ilkPersoneliUygula(t: Tx, user: AuthUser, newPin: string | undefined, fx: Effects): IlkPersonelOzetiDTO | null {
  const p = oku(t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, ILK_PERSONEL_KEY)).get()?.value);
  if (!p) return null;
  const ozet: IlkPersonelOzetiDTO = { islenen: [], atlanan: [] };
  const sira = ILK_PERSONEL_ROLLERI.flatMap((rol) => p.kisi.filter((k) => k.rol === rol).slice(0, 1));
  for (const k of sira) {
    let hedef: { id: string; pinHash: string } | undefined;
    if (k.rol === 'patron') {
      if (newPin) {
        ozet.atlanan.push({ rol: k.rol, ad: k.ad, neden: 'Yazdığınız yeni PIN geçti' });
        continue;
      }
      hedef = t.select({ id: schema.users.id, pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
    } else {
      // Kurulumun örnek PIN'li satırı (Müdür, Kasa): deneme sırasında PIN'i elle değiştirilmişse kasadaki geçerli
      hedef = t
        .select({ id: schema.users.id, pinHash: schema.users.pinHash })
        .from(schema.users)
        .where(and(eq(schema.users.role, k.rol), eq(schema.users.active, true)))
        .all()
        .find((u) => isSamplePinHash(u.pinHash));
    }
    if (!hedef || !isSamplePinHash(hedef.pinHash)) {
      ozet.atlanan.push({ rol: k.rol, ad: k.ad, neden: 'Kasadaki hesabın PIN’i deneme sırasında değiştirilmiş; kasadaki geçerli' });
      continue;
    }
    const cakisan = t
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.pinHash, k.pinHash), ne(schema.users.id, hedef.id)))
      .get();
    if (cakisan) {
      // Kimde olduğu söylenmez (PIN taranamasın)
      ozet.atlanan.push({ rol: k.rol, ad: k.ad, neden: 'Bu PIN kasada başka bir hesapta; kişi atlandı, PIN’ini Yönetim › Personel’den verin' });
      continue;
    }
    t.update(schema.users).set({ name: k.ad, pinHash: k.pinHash, active: true, ...(gecerliDil(k.dil) ? { dil: k.dil } : {}) }).where(eq(schema.users.id, hedef.id)).run();
    // PIN'i değişen hesabın açık oturumları kapanır (işlemi yapan patronunki kalır)
    if (hedef.id !== user.id) t.delete(schema.sessions).where(eq(schema.sessions.userId, hedef.id)).run();
    ozet.islenen.push({ rol: k.rol, ad: k.ad });
  }
  // Patronun bekleyen PIN'i işlenemediyse örnek PIN gerçek kullanımda kalamaz: yeni PIN istenir (işlem geri alınır)
  const patronKaldi = !newPin && sira.some((k) => k.rol === 'patron') && !ozet.islenen.some((k) => k.rol === 'patron');
  if (patronKaldi) {
    const me = t.select({ pinHash: schema.users.pinHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
    if (me && isSamplePinHash(me.pinHash)) throw new HttpError(422, 'PIN’iniz hâlâ örnek PIN: gerçek kullanım için yeni PIN’inizi yazın', 'new_pin_required');
  }
  t.delete(schema.syncState).where(eq(schema.syncState.key, ILK_PERSONEL_KEY)).run();
  const islenen = ozet.islenen.map(etiket).join(', ');
  const atlanan = ozet.atlanan.map(etiket).join(', ');
  fx.audit(t, {
    userId: user.id,
    action: 'personel.ilk',
    entity: 'users',
    message: `Asil yönetim panelinden ilk personel işlendi: ${islenen || 'kimse'}${atlanan ? `; atlanan: ${atlanan}` : ''}`,
    data: { islenen: ozet.islenen, atlanan: ozet.atlanan.map((a) => ({ rol: a.rol, ad: a.ad })), sube: p.sube?.id ?? null },
  });
  return ozet;
}
