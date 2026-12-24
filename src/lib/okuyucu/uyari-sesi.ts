/** Kısa uyarı sesi ve titreşim (okunmayan barkod, birden çok eşleşme): ses kapalı ya da desteklenmiyorsa sessiz */
let sesBaglami: AudioContext | null = null;
export function uyar() {
  try {
    navigator.vibrate?.([70, 40, 70]);
  } catch {
    /* titreşim yok */
  }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    sesBaglami ??= new Ctor();
    const ctx = sesBaglami;
    const osc = ctx.createOscillator();
    const kazanc = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = 220;
    kazanc.gain.value = 0.04;
    osc.connect(kazanc).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
  } catch {
    /* ses yok */
  }
}
