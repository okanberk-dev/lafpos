import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';

/**
 * Yetkili onayı penceresi (src/lib/approval.tsx) giriş ekranıyla tek PIN düzeninde: onay tuşu tuş takımının son
 * sırasında (⌫ · 0 · Onayla), altında yalnız Vazgeç. e2e akışları (e2e/flows.mjs) "Yetkili onayı" penceresinde rakam
 * tuşlarına ve "Onayla"ya adıyla basar: adlar değişmez (metinler sözlükten, KS07; Türkçesi eski metin). Pencere
 * document.body'ye çizildiği için kaynaktan denetlenir; iki dilde çizim tests/onay-pencereleri-dil.test.ts.
 */
const src = readFileSync(join(__dirname, '../src/lib/approval.tsx'), 'utf8');

describe('yetkili onayı: tek PIN düzeni', () => {
  it('onay tuş takımında, dört haneden önce kapalı; klavyenin Enter’ı da ona gider (ayrı onEnter yok)', () => {
    expect(src).toContain("confirm={{ label: t('onay.onayla'), disabled: pin.length < 4, onPress: () => submit() }}");
    expect([tr['onay.baslik'], tr['onay.onayla'], tr['ui.vazgec']]).toEqual(['Yetkili onayı', 'Onayla', 'Vazgeç']);
    expect(src).not.toContain('onEnter=');
  });

  it('tuş takımının dışında ikinci bir Onayla düğmesi yok; Vazgeç tam genişlikte sakin düğme', () => {
    expect(src.match(/>\s*(?:Onayla|\{t\('onay\.onayla'\)\})\s*</g)).toBeNull();
    expect(src).toMatch(/<Button variant="ghost" block onClick=\{cancel\}>\s*\{t\('ui\.vazgec'\)\}\s*<\/Button>/);
  });
});
