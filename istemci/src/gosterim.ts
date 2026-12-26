import { yalit } from './ortak/gosterim/yalitim.ts';

// Anlatımlı gösterimin çerçevesi. Yalıtım, uygulama kodu yüklenmeden kurulur: modüller açılırken depoyu ve ağı okur.
const cerceve = window.frameElement as HTMLIFrameElement | null;
if (cerceve?.dataset['gosterim'] !== undefined) {
  const yalitim = yalit(window);
  const { gosterim, bolum = '0', profil = 'tam' } = cerceve.dataset;
  // Kişinin yazı boyu örnek ekrana da geçer: okuyamayacağı kadar küçük bir terminal gösterilmez.
  document.documentElement.style.fontSize = window.parent.getComputedStyle(window.parent.document.documentElement).fontSize;
  void import('./gosterim-uygulama.tsx').then((m) => m.baslat(yalitim, { ad: gosterim ?? '', bolum: Number(bolum), profil }));
} else {
  const kok = document.getElementById('kok');
  if (kok !== null) kok.textContent = 'Gösterimler Yardım ve rehber penceresinden açılır.';
}
