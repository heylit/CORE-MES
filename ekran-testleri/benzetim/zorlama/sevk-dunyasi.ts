import { SEVK_ISLEMLERI } from './sevk-islemleri.ts';
import { ISLEMLER, islemBul } from './islemler.ts';
import type { Islem } from './islemler.ts';
import type { Durum } from './durum.ts';
import type { KopyaVt } from './kopya.ts';
import { gonder, ortamAc, sonaGotur } from './kosucu.ts';
import type { Sinanan } from './kosucu.ts';

// Üç emri de bitmiş, hiçbir şeyi sevk edilmemiş fabrika. Rastgele üretim dizisi sevke çoğu kez hiç varmaz; sevk ve sipariş değişikliği buradan başlar.
export async function sevkDunyasiAc(s: Sinanan, kopya: KopyaVt): Promise<Sinanan> {
  const o = await ortamAc(s, kopya, 'sevk_kaynagi');
  let tamam = false;
  try {
    let sira = 0;
    const b = await sonaGotur(o, {
      bugun: new Date().toISOString().slice(0, 10), kimlik: (ad) => `bnz-sevk-${ad}-${String(sira += 1)}`, sevksiz: true,
      yap: async (istek) => {
        const c = await gonder(o.istemci, istek);
        if (c.sonuc === 'hata') throw new Error(`Sevk dizilerinin fabrikası kurulurken sunucu hatası: ${istek.yontem} ${istek.yol} ${String(c.durum)} ${c.ileti}`.slice(0, 600));
        return { kabul: c.sonuc === 'kabul', ileti: c.ileti };
      },
    });
    if (b.bitmeyen.length > 0) throw new Error(`Sevk dizilerinin fabrikası kurulamadı, bitmeyen emir: ${b.bitmeyen.join('; ')}`.slice(0, 600));
    tamam = true;
  } finally { await o.kapat(tamam ? true : undefined); }
  return { ...s, dunya: o.veritabani };
}

// Sevk zinciri sırayla ilerler: iş depoya düşer (sevk-et), depodan çıkar, sonucu yazılır. Çoğu seferde sırası gelen kayıt seçilir, on beşte
// birinde herhangi biri: hepsi rastgele olsa zincirin sonuna varan dizi kalmaz.
const GELISIGUZEL = 15;
const sirasiGelen = (ad: string, agirlik: number, suz: (b: Durum['bekleyenler'][number], d: Durum) => boolean): Islem => {
  const asil = islemBul(ad);
  return {
    ...asil, agirlik,
    istek: (b, s) => {
      const uygun = b.d.bekleyenler.filter((x) => suz(x, b.d));
      return asil.istek((s[2] ?? 0) % GELISIGUZEL === 0 ? b : { ...b, d: { ...b.d, bekleyenler: uygun, sevkler: b.d.sevkler.filter((x) => uygun.some((y) => y.isId === x.id)) } }, s);
    },
  };
};
const tetikli = (b: Durum['bekleyenler'][number], d: Durum): boolean => d.sevkler.some((x) => x.id === b.isId && x.tetikli);
const acik = (b: Durum['bekleyenler'][number], d: Durum): boolean => d.satisSatirlari.some((x) => x.satirId === b.satisSatiriId && x.durum === 'onayli');

// Yazılmış diziyi yinelerken de bu liste kullanılır.
export const sevkDizisiIslemleri = (): readonly Islem[] => [
  sirasiGelen('sevke-birak', 2, () => true), sirasiGelen('sevk-isi-ac', 4, (b, d) => b.serbest && acik(b, d)), sirasiGelen('sevk-et', 4, (b) => b.serbest),
  sirasiGelen('depo-cikisi', 7, (b, d) => !b.depoda && b.serbest && tetikli(b, d)), sirasiGelen('depo-cikisini-geri-al', 3, (b) => b.depoda),
  sirasiGelen('sevki-geri-al', 1, () => true), sirasiGelen('sevk-sonucu-yaz', 5, (b) => b.depoda),
  ...SEVK_ISLEMLERI.filter((x) => x.ad !== 'sevk-sonucu-yaz'),
];
export const diziIslemleri = (sevk: boolean): readonly Islem[] => (sevk ? sevkDizisiIslemleri() : ISLEMLER);
