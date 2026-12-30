import { EventEmitter } from 'node:events';
import type { LiveEvent } from '@shared/events';

/**
 * Bütün cihazlara (kasa, garson telefonları, mutfak/bar ekranı, patron paneli) anlık değişiklik yayını.
 * Yazma işlemi bitince `publish` çağrılır; istemciler olayı alınca ilgili sorguları yeniler.
 */
class LiveBus extends EventEmitter {
  private seq = 0;

  publish(event: Omit<LiveEvent, 'seq' | 'at'>) {
    const full: LiveEvent = { ...event, seq: ++this.seq, at: Date.now() } as LiveEvent;
    // Yazma bitmiştir: bir dinleyicinin hatası ne isteği "yazılamadı" gösterir ne öbür dinleyicileri olaysız bırakır
    for (const dinleyen of this.rawListeners('event')) {
      try {
        dinleyen.call(this, full);
      } catch (e) {
        console.error('[olay] dinleyici hata verdi', full.topic, full.kind, e);
      }
    }
  }
}

export const bus = new LiveBus();
bus.setMaxListeners(200);
