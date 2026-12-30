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
// Bundan kısa pencerede sıradaki iş kartı halkasız ve sıkışık çizilir; pratik tuşlar ancak öteki sınırdan uzun pencerede altta sabit durur.
export const KISA_BOY = 330;
export const ALT_TUS_BOYU = 430;
// Bundan dar pencerede tuşlar iki sıra olur ve karta yer bırakmaz: altta sabit durmaz, sayfada gelir.
export const ALT_TUS_ENI = 300;

// Pencere veri gelmeden, basış anında açılır ve sonradan kendiliğinden büyüyemez: boyu dizilimden kestirilir. Fazlası boşluk, eksiği
// ikinci sayfa olur.
const BASLIK_VE_ALT = 92;
const TUS_SATIRI = 78;
const DIKKAT_BOYU = 210;
const PANO_BOYU = 306;
const GENIS_BOYU = 164;
const YARIM_BOYU = 122;
// Saat çizgisi ve altı satır.
const AKIS_BOYU = 262;
// akisli: pencere sayılarla değil canlı akışla açılır.
export function buyukBoy(dizilim: Dizilim, akisli = false, ekranBoyu = window.screen.availHeight): PencereBoyu {
  let yarim = 0;
  let boy = BASLIK_VE_ALT + (dizilim.tuslar.length > 0 ? TUS_SATIRI : 0);
  if (akisli) boy += AKIS_BOYU + DIKKAT_BOYU;
  else for (const w of masaustuWidgetlari(dizilim.cizilen)) {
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

export interface Blok {
  ust: number;
  alt: number;
  // İçindeki satırların başladığı yükseklikler: sayfadan uzun widget buralardan bölünür.
  satirlar?: readonly number[];
  // Uzun liste: bütün olarak öteki sayfaya geçmez, kalan yere sığan satırlarıyla burada başlar.
  akar?: boolean;
}

// Akan liste bundan az satırla başlamaz: başlığının altında tek satır kalmaz.
const AKAN_EN_AZ = 2;
// Her sayfanın başladığı yükseklik. Yan yana duranlar birlikte geçer; sayfaya sığmayan tek widget satır arasından, satır da sığmıyorsa
// olduğu yerden bölünür: altta ulaşılmayan içerik kalmaz.
export function sayfalaraBol(bloklar: readonly Blok[], yer: number): number[] {
  const siralar: { ust: number; alt: number; satirlar: number[]; akar: boolean }[] = [];
  for (const b of bloklar) {
    if (b.alt === b.ust) continue;
    const son = siralar.at(-1);
    if (son !== undefined && b.ust < son.alt) { son.alt = Math.max(son.alt, b.alt); son.satirlar.push(...(b.satirlar ?? [])); } else siralar.push({ ust: b.ust, alt: b.alt, satirlar: [...(b.satirlar ?? [])], akar: b.akar === true });
  }
  const sayfalar = [0];
  if (yer <= 0) return sayfalar;
  let bas = 0;
  const gec = (yeni: number) => { bas = yeni; sayfalar.push(yeni); };
  for (const s of siralar) {
    const baslar = s.akar && s.satirlar.filter((y) => y - bas <= yer).length > AKAN_EN_AZ;
    if (s.alt - bas > yer && s.ust > bas && !baslar) gec(s.ust);
    while (s.alt - bas > yer) {
      const sonra = bas;
      const sigan = s.satirlar.filter((y) => y > sonra && y - sonra <= yer);
      gec(sigan.length > 0 ? Math.max(...sigan) : bas + yer);
    }
  }
  return sayfalar;
}
