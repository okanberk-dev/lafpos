import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS, permissionLabel } from '../shared/permissions';

/**
 * DS-2 kalanları (sitesiz kasa): Yönetim › Roller ve yetkiler, Personel, Uzaktan › Roller ve yetkili onayı penceresinde
 * bağlantı yetkisinin adı site bağına göre; Bağlantı bilgileri'nde site kartı yalnız site adresi ya da anahtarı
 * tanımlıyken. Yetki anahtarları ve kayıtlı rol setleri değişmez, yalnız görünen ad
 */
const oku = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('sitesiz kasada site sözü geçmeyen adlar', () => {
  it('siteli kasada yetki adları bugünkü gibi', () => {
    for (const p of ALL_PERMISSIONS) expect(permissionLabel(p)).toBe(PERMISSIONS[p]);
    for (const p of ALL_PERMISSIONS) expect(permissionLabel(p, true)).toBe(PERMISSIONS[p]);
    expect(PERMISSIONS['senkron.yonet']).toBe('Site ve Asil yönetim paneli bağlantısı');
  });

  it('sitesiz kasada hiçbir yetki adında site geçmez; değişen yalnız bağlantı yetkisi', () => {
    expect(permissionLabel('senkron.yonet', false)).toBe('Asil yönetim paneli bağlantısı');
    for (const p of ALL_PERMISSIONS) {
      expect(permissionLabel(p, false), p).not.toMatch(/(^|[^\p{L}])(site|laffogato)/iu);
      if (p !== 'senkron.yonet') expect(permissionLabel(p, false)).toBe(PERMISSIONS[p]);
    }
  });

  it('yetki adını gösteren ekranlar site bağını sorar (doğrudan PERMISSIONS[...] okumaz)', () => {
    for (const f of ['src/pages/admin/RolesAdmin.tsx', 'src/pages/admin/UsersAdmin.tsx', 'src/pages/kontrol/RollerSekmesi.tsx', 'src/lib/approval.tsx']) {
      const kod = oku(f);
      expect(kod, f).not.toMatch(/PERMISSIONS\[/);
      expect(kod, f).toMatch(/useSiteBagli\(\)/);
      // Onay penceresi (KS07) adı ekranın dilinde `yetkiAdi`'ndan alır; o site bağını permissionLabel'a geçirir. Rol ve
      // personel ekranı (KS26) `ekranYetkiAdi`'ndan: Türkçede profilYetkiAdi(permissionLabel(…, site)), başka dilde yetkiAdi
      expect(kod, f).toMatch(f === 'src/lib/approval.tsx' ? /yetkiAdi\(pending\.permission, dil, site, profil\)/ : f.startsWith('src/pages/admin/') ? /ekranYetkiAdi\(p, dil, site, profil\)/ : /permissionLabel\(/);
    }
    expect(oku('shared/profil-ekranlari.ts')).toMatch(/if \(dil === VARSAYILAN_DIL\) return permissionLabel\(perm, site\);/);
    expect(oku('shared/profil-ekranlari.ts')).toMatch(/return dil === VARSAYILAN_DIL \? profilYetkiAdi\(perm, permissionLabel\(perm, site\), p\) : yetkiAdi\(perm, dil, site, p\);/);
  });

  it('site bağı kendi isteğini atmaz: önbellekteki açılış verisini okur, yoksa siteli sayar', () => {
    const kod = oku('src/lib/boot.ts');
    const govde = kod.slice(kod.indexOf('export function useSiteBagli'), kod.indexOf('export function useBoot('));
    expect(govde).toMatch(/enabled: false/);
    expect(govde).toMatch(/data \? !!data\.integrations\.laffogatoUrl : true/);
  });

  it('Bağlantı bilgileri: site kartı yalnız site alanı tanımlıyken', () => {
    const kod = oku('src/pages/admin/ConnectionsAdmin.tsx');
    expect(kod).toMatch(/g\.id === 'site'\)\?\.fields\.some\(\(f\) => f\.set\)/);
    expect(kod).toMatch(/\{groups\.map\(/);
    expect(kod).not.toMatch(/\{CONN_GROUPS\.map\(/);
  });
});
