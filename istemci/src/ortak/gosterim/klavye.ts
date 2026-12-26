// Gösterim açıkken tuşlar ve okuyucunun yazdığı kod yalnız oynatıcınındır. Aynı pencerede yakalama aşamasında dinleyenler kayıt sırasıyla
// çağrılır; terminalin okuyucusu oynatıcıdan önce kaydolduğu için kapı uygulama çizilmeden kurulur, yoksa okutma alttaki işi değiştirir.
type Alici = (e: KeyboardEvent) => void;
const OLAYLAR = ['keydown', 'keypress', 'keyup'] as const;
let alici: Alici | null = null;
let kuruldu = false;

const kapi = (e: KeyboardEvent): void => {
  // Tab oynatıcının içinde odağı gezdirir (useKatman).
  if (alici === null || e.key === 'Tab') return;
  e.stopImmediatePropagation();
  alici(e);
};

export function klavyeKapisiniKur(): void {
  if (kuruldu) return;
  kuruldu = true;
  for (const x of OLAYLAR) window.addEventListener(x, kapi, true);
}

export function tuslariAl(yeni: Alici): () => void {
  klavyeKapisiniKur();
  alici = yeni;
  return () => { if (alici === yeni) alici = null; };
}
