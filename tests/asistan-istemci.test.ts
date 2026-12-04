import { describe, expect, it } from 'vitest';
import {
  aracCagrisi,
  aracSonucuIletisi,
  baslangicIletisi,
  elevenLabsAdresiMi,
  gelenOlay,
  ISTEMCI_ARAC_ADLARI,
  ISTEMCI_ARACLARI,
  kullaniciIletisi,
  pongIletisi,
  type TaslakMenusu,
  YANIT_EN_COK,
} from '@shared/asistan-istemci';
import { ARAC_ADLARI } from '../api/_asistan-araclar';

/**
 * Kasa Asistanının tarayıcı payı (KEL-2; shared/asistan-istemci.ts): ElevenLabs iletileri (paketsiz, yalnız metin),
 * istemci araçları ve taslaklar. Kabul: ajan hiçbir şeyi kendisi yazmaz (taslak yalnız ekranda, Uygula kişinin); ad
 * birebir eşleşmezse taslak açılmaz, adaylar döner; izleyici taslak görmez; açılan ekran yalnız listedekiler; başka
 * adrese bağlanılmaz. Değerler uydurmadır.
 */
const MENU: TaslakMenusu = {
  urunler: [
    { id: 'u_latte', ad: 'Latte', satista: true },
    { id: 'u_iced', ad: 'Iced Latte', satista: true },
    { id: 'u_cay', ad: 'Çay', satista: false },
  ],
  secenekler: [{ id: 's_yulaf', ad: 'Yulaf sütü', grup: 'Süt', satista: true }],
};

describe('ElevenLabs iletileri', () => {
  it('gelen: başlangıç, yanıt, ping, istemci aracı; bozuk ve bilinmeyen yok sayılır', () => {
    expect(gelenOlay(JSON.stringify({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'c1' } }))).toEqual({ tur: 'baslangic', konusmaId: 'c1' });
    expect(gelenOlay(JSON.stringify({ type: 'agent_response', agent_response_event: { agent_response: ' Bugün ciro 12.450 ₺\u0007 ' } }))).toEqual({ tur: 'yanit', metin: 'Bugün ciro 12.450 ₺' });
    expect((gelenOlay(JSON.stringify({ type: 'agent_response', agent_response_event: { agent_response: 'a'.repeat(9000) } })) as { metin: string }).metin).toHaveLength(YANIT_EN_COK);
    expect(gelenOlay(JSON.stringify({ type: 'ping', ping_event: { event_id: 7 } }))).toEqual({ tur: 'ping', id: 7 });
    expect(gelenOlay(JSON.stringify({ type: 'client_tool_call', client_tool_call: { tool_name: 'sayfa_ac', tool_call_id: 't1', parameters: { sayfa: 'menu' } } }))).toEqual({ tur: 'arac', ad: 'sayfa_ac', cagriId: 't1', parametreler: { sayfa: 'menu' } });
    expect(gelenOlay('{')).toEqual({ tur: 'yok' });
    expect(gelenOlay(JSON.stringify({ type: 'audio', audio_event: {} }))).toEqual({ tur: 'yok' });
    expect(gelenOlay(JSON.stringify({ type: 'client_tool_call', client_tool_call: { tool_name: 1 } }))).toEqual({ tur: 'yok' });
  });

  it('giden: yalnız metin görüşmesi, kişinin iletisi (kısaltılır), pong ve araç sonucu', () => {
    expect(JSON.parse(baslangicIletisi({ isletme: 'Kafe' }))).toEqual({ type: 'conversation_initiation_client_data', conversation_config_override: { conversation: { text_only: true } }, dynamic_variables: { isletme: 'Kafe' } });
    expect(JSON.parse(kullaniciIletisi('x'.repeat(900))).text).toHaveLength(500);
    expect(JSON.parse(pongIletisi(7))).toEqual({ type: 'pong', event_id: 7 });
    expect(JSON.parse(aracSonucuIletisi('t1', 'tamam', false))).toEqual({ type: 'client_tool_result', tool_call_id: 't1', result: 'tamam', is_error: false });
  });

  it('bağlanılacak adres yalnız ElevenLabs’in WebSocket’i', () => {
    expect(elevenLabsAdresiMi('wss://api.elevenlabs.io/v1/convai/conversation?agent_id=a&conversation_signature=x')).toBe(true);
    expect(elevenLabsAdresiMi('wss://api.eu.residency.elevenlabs.io/v1/convai/conversation?x=1')).toBe(true);
    expect(elevenLabsAdresiMi('wss://elevenlabs.io.kotu.example/x')).toBe(false);
    expect(elevenLabsAdresiMi('https://api.elevenlabs.io/v1')).toBe(false);
    expect(elevenLabsAdresiMi('wss://kotu.example/elevenlabs.io/')).toBe(false);
    expect(elevenLabsAdresiMi(null)).toBe(false);
  });
});

describe('istemci araçları ve taslaklar', () => {
  it('tanımlar: sunucu araçlarıyla ad çakışmaz; ikisi taslak, biri sayfa', () => {
    expect(ISTEMCI_ARAC_ADLARI).toEqual(['sayfa_ac', 'tukendi_taslagi', 'servis_modu_taslagi']);
    for (const a of ISTEMCI_ARAC_ADLARI) expect(ARAC_ADLARI).not.toContain(a);
    expect(ISTEMCI_ARACLARI.every((a) => a.type === 'client' && a.expects_response)).toBe(true);
  });

  it('Tükendi taslağı: birebir ad (harf ve Türkçe harf yok sayılır), adaylar, zaten öyle, seçenek grubuyla', () => {
    expect(aracCagrisi('tukendi_taslagi', { ad: 'LATTE', tur: 'urun', satista: false }, MENU, true)).toMatchObject({ tur: 'taslak', taslak: { tur: 'urun.satis', veri: { id: 'u_latte', satista: false }, ozet: 'Tükendi: Latte' } });
    expect(aracCagrisi('tukendi_taslagi', { ad: 'cay', tur: 'urun', satista: true }, MENU, true)).toMatchObject({ tur: 'taslak', taslak: { veri: { id: 'u_cay', satista: true }, ozet: 'Satışa aç: Çay' } });
    const aday = aracCagrisi('tukendi_taslagi', { ad: 'lat', tur: 'urun', satista: false }, MENU, true);
    expect(aday).toMatchObject({ tur: 'hata' });
    expect((aday as { mesaj: string }).mesaj).toContain('Latte, Iced Latte');
    expect(aracCagrisi('tukendi_taslagi', { ad: 'Latte', tur: 'urun', satista: true }, MENU, true)).toMatchObject({ tur: 'hata', mesaj: expect.stringContaining('zaten satışta') });
    expect(aracCagrisi('tukendi_taslagi', { ad: 'Mocha', tur: 'urun', satista: false }, MENU, true)).toMatchObject({ tur: 'hata', mesaj: expect.stringContaining('bulunamadı') });
    expect(aracCagrisi('tukendi_taslagi', { ad: 'yulaf sütü', tur: 'secenek', satista: false }, MENU, true)).toMatchObject({ tur: 'taslak', taslak: { tur: 'secenek.satis', veri: { id: 's_yulaf', satista: false }, ad: 'Yulaf sütü (Süt)' } });
    expect(aracCagrisi('tukendi_taslagi', { ad: 'Latte', tur: 'urun' }, MENU, true)).toMatchObject({ tur: 'hata' });
  });

  it('servis modu taslağı; izleyici taslak görmez; sayfa yalnız listeden; bilinmeyen araç', () => {
    expect(aracCagrisi('servis_modu_taslagi', { mod: 'self' }, MENU, true)).toMatchObject({ tur: 'taslak', taslak: { tur: 'ayar.servis', veri: { mod: 'self' }, ozet: 'Servis modu: Self servis' } });
    expect(aracCagrisi('servis_modu_taslagi', { mod: 'hepsi' }, MENU, true)).toMatchObject({ tur: 'hata' });
    expect(aracCagrisi('tukendi_taslagi', { ad: 'Latte', tur: 'urun', satista: false }, MENU, false)).toMatchObject({ tur: 'hata', mesaj: expect.stringContaining('yalnız görmek') });
    expect(aracCagrisi('sayfa_ac', { sayfa: 'menu' }, MENU, false)).toEqual({ tur: 'sayfa', sayfa: 'menu', mesaj: 'Menü (Tükendi) açıldı' });
    expect(aracCagrisi('sayfa_ac', { sayfa: 'https://kotu.example' }, MENU, true)).toMatchObject({ tur: 'hata' });
    expect(aracCagrisi('sayfa_ac', { sayfa: 'raporlar' }, MENU, true)).toMatchObject({ tur: 'sayfa', sayfa: 'raporlar', mesaj: expect.stringContaining('görüşme orada biter') });
    for (const kalitilan of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(aracCagrisi('sayfa_ac', { sayfa: kalitilan }, MENU, true)).toMatchObject({ tur: 'hata' });
    expect(aracCagrisi('bugun_ciro', {}, MENU, true)).toMatchObject({ tur: 'hata' });
  });
});
