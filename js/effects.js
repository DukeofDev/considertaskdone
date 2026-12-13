// Célébrations discrètes : confettis, sons, vibration.
let audio;
function notes(frequencies, volume) {
  try {
    audio ??= new AudioContext();
    frequencies.forEach((f, i) => {
      const osc = audio.createOscillator(), gain = audio.createGain();
      const start = audio.currentTime + i * 0.09;
      osc.frequency.value = f;
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } catch { /* pas de son : tant pis */ }
}

const CHEERS = ['Bravo !', 'Une de moins !', 'Bien joué !', 'Ça avance !', 'Super !'];

export function celebrate() {
  notes([523, 659, 784, 1047], 0.12);
  navigator.vibrate?.([30, 40, 60]);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 36; i++) {
      const bit = document.createElement('i');
      bit.className = 'confetti';
      bit.style.left = `${Math.random() * 100}vw`;
      bit.style.background = `hsl(${Math.random() * 360} 85% 60%)`;
      bit.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.append(bit);
      setTimeout(() => bit.remove(), 1800);
    }
  }
  return CHEERS[Math.floor(Math.random() * CHEERS.length)];
}

export function softly() {
  notes([440, 370, 330], 0.06);
}
