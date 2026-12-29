import { pavoRetMetni } from '@shared/pavo-kdv-ret';
import { maskele } from '../lib/maskele';

/** Ekrana ve fişe yazılan cihaz metninin en uzunu: bir iki cümle; uzunu hata yanıtının gövdesidir */
const EN_UZUN = 240;

/**
 * Cihazın, köprünün ya da sürücünün hata metni ekrana, olaya, fişe ve denetim kaydına çıkmadan önce (28 Aralık 2026):
 * kasiyerin işine yarayan cümle ve cihazın hata numarası kalır; yanıt gövdesi (JSON, HTML), internet adresi, yığın ve gizli
 * görünen değerler gider (hata kaydının `maskele`si). Bizim kurduğumuz cümleler ve Pavo'nun KDV reddi (kod 224; cihazın
 * sözü olduğu gibi gösterilir ve Pavo desteğine okunur, shared/pavo-kdv-ret.ts) değişmez
 */
export function cihazMetni(ham: string): string {
  if (pavoRetMetni(ham)) return ham;
  const t = maskele(
    ham
      // Yığın: "at işlev (dosya:satır)" satırları
      .replace(/\n\s*at [^\n]*/g, '')
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/?[a-z!][^>]{0,400}>/gi, ' ')
      // Yanıt gövdesi: içinde alan adı olan süslü ya da köşeli parantez, kapanmamış olsa da
      .replace(/[[{]\s*[[{"][\s\S]*/g, '…')
      .replace(/\b(?:https?|wss?):\/\/[^\s"')]+/gi, '…'),
  )
    .replace(/\s+/g, ' ')
    .replace(/(?:…[\s:,;.]*){2,}/g, '… ')
    .trim();
  if (!t || t === '…') return 'cihaz nedenini bildirmedi';
  return t.length > EN_UZUN ? `${t.slice(0, EN_UZUN - 1).trimEnd()}…` : t;
}
