import { DIKKAT, masaustuWidgetlari, type Dizilim } from './dizilim.ts';

// Masaüstü penceresinin iki biçimi (5644). Ölçüler pencerenin iç alanıdır, piksel.
export interface PencereBoyu { en: number; boy: number }

const EN = 420;
const EN_AZ_BOY = 320;
// Tarayıcı pencereyi ekranın bu payından büyük açmaz.
const EKRAN_PAYI = 0.8;
export const KUCUK_YUKSEKLIK = 76;
// Bu yükseklikte başlık ve widget'a birlikte yer yoktur: pencere tek satır sayı olur.
export const KUCUK_SINIRI = 130;

// Pencere veri gelmeden, basış anında açılır ve sonradan kendiliğinden büyüyemez: boyu dizilimden kestirilir. Fazlası boşluk, eksiği
// ikinci sayfa olur.
const BASLIK_VE_ALT = 92;
const TUS_SATIRI = 78;
const DIKKAT_BOYU = 236;
const PANO_BOYU = 306;
const GENIS_BOYU = 164;
const YARIM_BOYU = 122;
export function buyukBoy(dizilim: Dizilim, ekranBoyu = window.screen.availHeight): PencereBoyu {
  let yarim = 0;
  let boy = BASLIK_VE_ALT + (dizilim.tuslar.length > 0 ? TUS_SATIRI : 0);
  for (const w of masaustuWidgetlari(dizilim.cizilen)) {
    if (!dizilim.genisler.has(w.anahtar)) { if (yarim === 0) boy += YARIM_BOYU; yarim = 1 - yarim; continue; }
    yarim = 0;
    boy += w.anahtar === DIKKAT ? DIKKAT_BOYU : w.mini !== undefined ? PANO_BOYU : GENIS_BOYU;
  }
  const tavan = ekranBoyu > 0 ? Math.floor(ekranBoyu * EKRAN_PAYI) : boy;
  return { en: EN, boy: Math.max(EN_AZ_BOY, Math.min(tavan, boy)) };
}

// Küçük biçimde adı okunan kaç sayı sığar.
const OGE_ENI = 104;
const BUYUT_ENI = 56;
export const ogeSayisi = (en: number): number => Math.max(1, Math.min(5, Math.floor((en - BUYUT_ENI) / OGE_ENI)));

// Yalnız penceredeki basışın hemen ardından çağrılır; tarayıcı reddederse pencere olduğu gibi kalır.
export function pencereyiBoyutla(pencere: Window, { en, boy }: PencereBoyu): void {
  try {
    pencere.resizeTo(en + pencere.outerWidth - pencere.innerWidth, boy + pencere.outerHeight - pencere.innerHeight);
  } catch { /* kişi kenarından tutup değiştirir */ }
}

// Her sayfanın başladığı yükseklik. Yan yana duranlar birlikte geçer; sayfaya sığmayan tek parça kendi sayfasını alır.
export function sayfalaraBol(bloklar: readonly { ust: number; alt: number }[], yer: number): number[] {
  const satirlar: { ust: number; alt: number }[] = [];
  for (const b of bloklar) {
    if (b.alt === b.ust) continue;
    const son = satirlar.at(-1);
    if (son !== undefined && b.ust < son.alt) son.alt = Math.max(son.alt, b.alt); else satirlar.push({ ...b });
  }
  const sayfalar = [0];
  for (const s of satirlar) {
    const bas = sayfalar.at(-1) ?? 0;
    if (yer > 0 && s.alt - bas > yer && s.ust > bas) sayfalar.push(s.ust);
  }
  return sayfalar;
}
