/** Tarayıcının mikrofonu (kasa asistanı; K3). Kurallar src/lib/kasa-asistan-ses.ts'te, burası yalnız tarayıcıya sorar */
import { mikrofonHatasi, type sesEngeli } from './kasa-asistan-ses';

/** Tarayıcının `sesEngeli` girdileri */
export function sesOrtami(kilitDk: number): Parameters<typeof sesEngeli>[0] {
  const medya = navigator.mediaDevices as MediaDevices | undefined;
  return { guvenli: window.isSecureContext, mikrofonVar: typeof medya?.getUserMedia === 'function', ornekleme: !!medya?.getSupportedConstraints?.().sampleRate, kilitDk };
}

/** Mikrofon izni oturumdan ÖNCE alınır: izin yoksa görüşme hiç açılmaz, günlük sınır harcanmaz */
export async function mikrofonIzniAl(): Promise<void> {
  try {
    const akis = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const t of akis.getTracks()) t.stop();
  } catch (e) {
    throw mikrofonHatasi(e);
  }
}
