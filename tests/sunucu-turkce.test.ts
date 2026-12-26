import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { bildirimMetni } from '../shared/sunucu-metni';
import { sunucuCevirisi, uyariAnahtari, uyariCevirisi } from '../src/lib/sunucu-metni';
import { kaynakOku, metinler, sabitleriOku, tsDosyalari } from './ileti-metinleri';
import { KALAN } from './sunucu-turkce-kalan';

/**
 * Sunucuda yazılan her Türkçe metnin İngilizcesi var (docs/10-DIL.md §4): mağazada İngilizce ekranı kullanan kişi unutulmuş bir
 * cümleyle karşılaşmaz. Hata iletileri tests/hata-kodlari-dil.test.ts'te, denetim satırları tests/uyari-dili.test.ts'te denetlenir;
 * burada geri kalan bütün metinler toplanır. İngilizcesi olmayan metin tests/sunucu-turkce-kalan.ts'te nedeniyle durur
 */

/** Yalnız kafenin ya da Türkiye'nin dosyaları: yazarkasa, paket platformları, site, oda, masa çağrısı, ikizler */
const KAFEYE_OZGU = /^server\/(?:okc|delivery|db)\/|^server\/routes\/okc|laffogato|platform|^server\/seed|^server\/services\/rooms|^server\/sync\/(?:menu-ikiz|menu-sync|modpos|option-profile|site-outbox|table-calls|stok-girisi)/;
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
/** Kasanın günlüğü ve öteki denetimlerin konusu */
const BASKA_DENETIM = /^(?:console\.\w+|log|warn|ileti|HttpError|bad|conflict|fail)$/;

function kalanlar(): Record<string, string[]> {
  sabitleriOku(['server', 'shared', 'api'].flatMap(tsDosyalari).map(kaynakOku));
  const out: Record<string, string[]> = {};
  for (const kaynak of ['server', 'api'].flatMap(tsDosyalari).map(kaynakOku)) {
    if (KAFEYE_OZGU.test(kaynak.fileName)) continue;
    const bulunan = new Set<string>();
    const gez = (n: ts.Node): void => {
      if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && BASKA_DENETIM.test(n.expression.getText())) return;
      if (ts.isPropertyAssignment(n) && n.name.getText() === 'message' && n.parent.properties.some((p) => p.name?.getText() === 'action')) return;
      // Bulutun elle yazılan hata yanıtı (`{ error, code }`): kodun çevirisi tests/hata-kodlari-dil.test.ts'te
      if (ts.isPropertyAssignment(n) && n.name.getText() === 'error' && n.parent.properties.some((p) => p.name?.getText() === 'code')) return;
      if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) {
        if (!TURKCE_HARF.test(n.getText())) return;
        const eksik = metinler(n, false, true).some((m) => {
          if (m == null || !TURKCE_HARF.test(m)) return false;
          // Telefon bildirimi abonenin dilinde gider (tests/bildirim-dili.test.ts)
          const bildirim = bildirimMetni('en', m);
          const c = sunucuCevirisi('en', m) ?? uyariCevirisi('en', m) ?? (bildirim === m ? null : bildirim);
          return c == null ? !uyariAnahtari(m)?.birlesik : TURKCE_HARF.test(c);
        });
        if (eksik) bulunan.add(n.getText().slice(1, -1));
        return;
      }
      ts.forEachChild(n, gez);
    };
    gez(kaynak);
    if (bulunan.size) out[kaynak.fileName] = [...bulunan];
  }
  return out;
}

describe('sunucunun Türkçe metinleri', () => {
  const bulunan = kalanlar();
  it('yeni metin İngilizcesiyle gelir (`sunucu.`, `uyari.` ya da `hata.` anahtarı); ekrana çıkmayan listeye nedeniyle girer', () => {
    const yeni = Object.entries(bulunan).flatMap(([d, l]) => l.filter((m) => !KALAN[d]?.includes(m)).map((m) => `${d}: ${m}`));
    expect(yeni).toEqual([]);
  });
  it('tam birim olmayan tutarın hatası iki hâliyle, alan denetiminin nedeni ve bulutun almadığı gün İngilizcede', async () => {
    const { GunParaHatasi } = await import('../server/sync/gun-parasi');
    expect(sunucuCevirisi('en', new GunParaHatasi('ciro', 123456, 'KES', 0).message)).toBe('The amount ciro (1234.56 KES) isn’t a whole shilling; amounts aren’t sent rounded, so the end of day wasn’t prepared');
    expect(sunucuCevirisi('en', new GunParaHatasi('ciro', 123456, 'KES', 1).message)).toContain('has more than one decimal');
    expect(sunucuCevirisi('en', 'En çok 40 harf olmalı')).toBe('use at most 40 characters');
    expect(sunucuCevirisi('en', 'Gün çok büyük, bulut saklamadı: 2026-11-02')).toBe('The day is too big, so the cloud didn’t keep it: 2026-11-02');
  });
  it('listede kaynakta kalmayan ya da çevrilmiş metin durmaz', () => {
    const fazla = Object.entries(KALAN).flatMap(([d, l]) => l.filter((m) => !bulunan[d]?.includes(m)).map((m) => `${d}: ${m}`));
    expect(fazla).toEqual([]);
  });
});
