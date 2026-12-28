import { birlikteSayilmayanlar, karisanVarMi, serbestYiginMi, yalnizSerbestSayilirMi, yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import type { BakiyeSatiri, KonumAyrintiCevabi, SayimGovdesi } from '#paylasilan/sozlesme/stok.ts';

// 4997: gözün sayılacak satırları (malzeme, lot, statü, kalite). Kör sayımdır (1279 a): sistem miktarı ekrana çıkmaz, yalnız sayım
// sırasında değişip değişmediğini sunucu anlasın diye geri gönderilir.
export interface SistemYigini extends SayimYigini { malzemeAd: string | null; partiEtiketi: string | null; miktar: string; yolda: string | null; goturulen?: string; eksiSayilir?: true }
export interface SayilmayanYigin extends SayimYigini { malzemeAd: string | null; neden: string }
export interface SayilacakGoz { konumId: number; sonHareketId: number; satirlar: SistemYigini[]; sayilmayanlar: SayilmayanYigin[]; yolaCikan: number; firmadakiler: SayimYigini[] }

// 5013: kendiliğinden kapanacak eksi satır nedeniyle listelenir; kapanma yolu kalmamış olan sayılır ve ötekilerle birlikte istenir.
const VARSAYILAN_NEDEN = 'teslim alınmamış parça var; önce parça teslim alınır.';
const kalan = (b: { miktar: string; yolda: string | null }): number => Number(b.miktar) - Number(b.yolda ?? 0);

const sayilirMi = (b: SistemYigini): boolean => b.eksiSayilir === true || kalan(b) > 0;

export function sayilacakGoz(g: Pick<KonumAyrintiCevabi, 'bakiyeler' | 'sonHareketId'> & { konum: { id: number; tur: string } }): SayilacakGoz {
  const hepsi = g.bakiyeler.map((b: BakiyeSatiri): SistemYigini => ({
    malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu ?? 'serbest', malzemeAd: b.malzemeAd, partiEtiketi: b.partiEtiketi,
    miktar: b.miktar, yolda: b.yolda ?? null, ...(b.goturulen === undefined ? {} : { goturulen: b.goturulen }), ...(b.sayilmazNedeni === null ? { eksiSayilir: true as const } : {}),
  }));
  const firma = yalnizSerbestSayilirMi(g.konum.tur);
  const durumlu = hepsi.filter((b) => !serbestYiginMi(b));
  // Kendiliğinden kapanacak eksi satır ve tamamı yola çıkmış satır sayılacak parça değildir.
  const satirlar = hepsi.filter((b) => (serbestYiginMi(b) ? b.yolda === null || kalan(b) !== 0 : !firma && sayilirMi(b)));
  // Aynı lotun durumları alt alta durur, serbest olan üstte; lotların sırası gözün sırasıdır.
  const sira = new Map<string, number>();
  for (const b of satirlar) { const k = `${b.malzemeId}:${b.partiId ?? ''}`; if (!sira.has(k)) sira.set(k, sira.size); }
  const yer = (b: SistemYigini) => sira.get(`${b.malzemeId}:${b.partiId ?? ''}`)!;
  return {
    konumId: g.konum.id, sonHareketId: g.sonHareketId,
    satirlar: satirlar.toSorted((a, b) => yer(a) - yer(b) || Number(serbestYiginMi(b)) - Number(serbestYiginMi(a))),
    yolaCikan: hepsi.filter((b) => b.yolda !== null && Number(b.miktar) > 0 && kalan(b) === 0 && (serbestYiginMi(b) || !firma)).length,
    sayilmayanlar: g.bakiyeler.flatMap((b): SayilmayanYigin[] => {
      const y = { malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu ?? 'serbest' };
      return serbestYiginMi(y) || Number(b.miktar) >= 0 || b.sayilmazNedeni === null ? [] : [{ ...y, malzemeAd: b.malzemeAd, neden: b.sayilmazNedeni ?? VARSAYILAN_NEDEN }];
    }),
    firmadakiler: firma ? durumlu.filter((b) => Number(b.miktar) > 0) : [],
  };
}

// Girilen satırlarla karışabilen ama sayılmamış satırlar: birlikte sayılmadan kayıt yazılmaz (sunucu da reddeder).
export const birlikteEksikler = (girilen: readonly SayimYigini[], g: SayilacakGoz): SistemYigini[] =>
  birlikteSayilmayanlar(girilen, g.satirlar.filter(sayilirMi));

export function sayimGovdesiKur(g: SayilacakGoz, sayilan: readonly (SayimYigini & { sayilanMiktar: string })[], hareketliMi = true): SayimGovdesi {
  const dolular = g.satirlar.filter(sayilirMi);
  return {
    konumId: g.konumId, ...(hareketliMi ? { okunanHareketId: g.sonHareketId } : {}),
    satirlar: sayilan.map((s) => {
      const b = g.satirlar.find((x) => yiginAnahtari(x) === yiginAnahtari(s));
      return {
        malzemeId: s.malzemeId, partiId: s.partiId, sayilanMiktar: s.sayilanMiktar,
        ...(serbestYiginMi(s) ? {} : { statuId: s.statuId, kaliteDurumu: s.kaliteDurumu }),
        // Tek başına duran serbest satır sayılırken hareket görebilir (1279 a): orada okunan miktar gönderilmez.
        ...(karisanVarMi(s, dolular) ? { beklenenMiktar: b?.miktar ?? '0' } : {}),
        ...(b?.yolda == null ? {} : { beklenenYolda: b.yolda }),
      };
    }),
  };
}
