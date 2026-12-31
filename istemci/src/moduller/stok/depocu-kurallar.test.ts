import { describe, expect, it } from 'vitest';
import type { GoturulecekIstek, OkutCozCevabi, SepetSatiri } from '#paylasilan/sozlesme/stok.ts';
import { fasonIsi } from './depo-karti-ornek.ts';
import { arabaSayisi, bosaKalanlar, istekHali, istekUyar, KISIYE, okutulanIstek, sirayiKoru, yerlereAyir } from './depocu-kurallar.ts';
import { izli } from './takip-ornek.ts';

// 4868 depocunun Götürülecek listesi. Veriler uydurmadır (ORN-).
export const istek = (ek: Partial<Omit<GoturulecekIstek, 'takip'>> = {}): GoturulecekIstek => izli({
  id: 1, no: 'MI-000001', kaynakKimligi: 'orn:1', malzemeId: 901, malzemeAd: 'ORN sac', miktar: '40', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna 1', uretimEmriId: null, aciklama: null,
  durum: 'acik', acilis: '2026-12-24T08:00:00Z', guncelleme: '2026-12-24T08:00:00Z', kisiAd: 'ORN Operatör', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null,
  kalan: '40', arabadakiler: [], oneriler: [{ konumId: 3, konumKod: 'A-01-02', partiId: 7, partiEtiketi: 'LT-7', miktar: '40' }], neden: null, red: null, ...ek,
});
const araba = (ek = {}) => ({ satirId: 50, kisiId: 5, kisiAd: 'ORN Depocu', benim: true, miktar: '40', eklenme: '2026-12-24T09:00:00Z', konumKod: 'A-01-02', partiId: 7, partiEtiketi: 'LT-7', ...ek });
type Malzeme = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
const goz = (ek: Partial<Malzeme['yerler'][number]> = {}): Malzeme['yerler'][number] => ({ konumId: 3, kod: 'A-01-02', ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 7, partiEtiketi: 'LT-7', statuId: null, miktar: '400', ...ek });
const lot = (yerler: Malzeme['yerler'], ek: Partial<Malzeme> = {}): Malzeme => ({ tur: 'malzeme', malzeme: { id: 901, kod: 'ORN-901', ad: 'ORN sac', birim: 'adet' }, parti: { id: 7, etiket: 'LT-7' }, yerler, ...ek });

describe('Götürülecek kuralları', () => {
  it('satırın hâli: yalnız kalanı ve önerisi olan arabaya alınır', () => {
    expect(istekHali(istek())).toBe('al');
    expect(istekHali(istek({ kalan: '0', arabadakiler: [araba()] }))).toBe('arabada');
    expect(istekHali(istek({ toplamaId: 9 }))).toBe('listede');
    expect(istekHali(istek({ durum: 'hazirlandi' }))).toBe('hazir');
    expect(istekHali(istek({ istasyonId: null }))).toBe('kisiye');
    expect(istekHali(istek({ oneriler: [], neden: 'stok-yok' }))).toBe('stok-yok');
    expect(istekHali(istek({ oneriler: [], neden: 'ayrilmis' }))).toBe('ayrilmis');
  });
  it('P16: yenilenen listede sıra korunur, yeni gelen sona, kapanan düşer', () => {
    expect(sirayiKoru([], [3, 1, 2])).toEqual([3, 1, 2]);
    expect(sirayiKoru([3, 1, 2], [9, 1, 2])).toEqual([1, 2, 9]);
  });
  it('istasyona göre grup; istasyonsuz istek "Kişiye teslim" başlığında; arabam yalnız benim satırlarım', () => {
    const g = yerlereAyir([istek({ id: 1 }), istek({ id: 2, istasyonId: 5, istasyonAd: 'ORN Freze' }), istek({ id: 3, istasyonId: null, istasyonAd: null }),
      istek({ id: 4, arabadakiler: [araba(), araba({ satirId: 51, benim: false })] })], [2, 1, 3, 4]);
    expect(g.map((x) => [x.ad, x.istekler.map((i) => i.id), x.arabam.map((y) => y.a.satirId)])).toEqual([['ORN Freze', [2], []], ['ORN Torna 1', [1, 4], [50]], [KISIYE, [3], []]]);
  });
  it('P5: listede olmayan isteğin arabadaki satırı ayrıca söylenir; isteksiz satır karışmaz', () => {
    const s = (id: number, istekId: number | null) => ({ id, istekId }) as SepetSatiri;
    expect(bosaKalanlar([s(50, 1), s(60, 2), s(70, null)], [istek({ arabadakiler: [araba()] })]).map((x) => x.id)).toEqual([60]);
  });
  it('madde 10: lot okutulunca istenen kadar girer, gözün tamamı değil; gözde az varsa olan kadar', () => {
    expect(okutulanIstek(lot([goz()]), [istek({ kalan: '25' })])).toMatchObject({ tur: 'al', alinacak: { miktar: '25', konumId: 3, partiId: 7, istek: { id: 1 } } });
    expect(okutulanIstek(lot([goz({ miktar: '10' })]), [istek()])).toMatchObject({ tur: 'al', alinacak: { miktar: '10' } });
  });
  it('okutulan malzeme kartı alınan satırda taşınır; statülü lot, hazır ve kişiye istek alınmaz', () => {
    expect(okutulanIstek(lot([goz()], { refakat: { id: 12 } } as Partial<Malzeme>), [istek()])).toMatchObject({ tur: 'al', alinacak: { refakatPartisiId: 12 } });
    expect(okutulanIstek(lot([goz({ statuId: 3 })]), [istek()]).tur).toBe('yok');
    expect(okutulanIstek(lot([goz()]), [istek({ durum: 'hazirlandi' })]).tur).toBe('yok');
    expect(okutulanIstek(lot([goz()]), [istek({ istasyonId: null })]).tur).toBe('yok');
  });
  it('P4: aynı malzemeyi iki yer istiyorsa sorulur, en eski önde; lot iki gözdeyse göz sorulur', () => {
    const c = okutulanIstek(lot([goz()]), [istek(), istek({ id: 2, istasyonId: 5 })]);
    expect(c).toMatchObject({ tur: 'sec', baslik: 'ORN sac: hangi istek için?' });
    expect(c.tur === 'sec' && c.secenekler.map((x) => x.istek.id)).toEqual([1, 2]);
    expect(okutulanIstek(lot([goz(), goz({ konumId: 8, kod: 'B-1' })]), [istek()])).toMatchObject({ tur: 'sec', baslik: 'ORN sac: hangi gözden?' });
  });
  it('alınamayan okutma nedenini söyler: istenmiyor, zaten sepetinde, başkasında, serbest yok', () => {
    const ileti = (c: Malzeme, l: GoturulecekIstek[]) => { const o = okutulanIstek(c, l); return o.tur === 'yok' ? o.ileti : o.tur; };
    expect(ileti(lot([goz()]), [istek({ malzemeId: 5 })])).toContain('isteyen yok');
    // 5415 D10: fasona gidecek parçada "isteyen yok" yerine işi yazar; hammaddeyi isteyen olsa da işlenmiş parça arabaya alınmaz.
    const fasona = { fasonIsleri: [fasonIsi({ miktar: '7', nereden: 'ORN sevkiyat alanı', neden: 'Araç onayı bekleniyor.' })] };
    const beklenen = "ORN sac: 7 adet, ORN sevkiyat alanı. OP 20 için fasona gidecek: ORN Kaplama. Araç onayı bekleniyor. İşi yapmak için Okut'ta okut.";
    expect(ileti(lot([goz({ statuId: 3 })], fasona), [])).toBe(beklenen);
    expect(ileti(lot([goz({ statuId: 3 })], fasona), [istek()])).toBe(beklenen);
    expect(ileti(lot([goz()], fasona), [istek()])).toBe('al');
    expect(ileti(lot([goz()]), [istek({ kalan: '0', arabadakiler: [araba()] })])).toBe('ORN sac zaten sepetinde; sayısı değişmedi.');
    expect(ileti(lot([goz()]), [istek({ kalan: '0', arabadakiler: [araba({ benim: false })] })])).toBe('ORN sac: Sepette: ORN Depocu.');
    expect(ileti(lot([goz()]), [istek({ toplamaId: 9, toplamaNo: 'TL-9' })])).toBe('ORN sac: TL-9 listesinde; listeden toplanır.');
    expect(ileti(lot([goz({ kaliteDurumu: 'red' }), goz({ istasyonId: 4 }), goz({ partiId: 8 })]), [istek()])).toContain('serbest miktar yok');
  });
  it('P13: göz etiketi o gözden önerilen satırı alır; önerisi olmayan göz bir şey almaz', () => {
    const yer = (konumId: number): Extract<OkutCozCevabi, { tur: 'yer' }> => ({ tur: 'yer', yer: { konumId, kod: `G-${String(konumId)}`, ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: null });
    expect(okutulanIstek(yer(3), [istek(), istek({ id: 2, oneriler: [{ konumId: 4, konumKod: 'X', partiId: null, partiEtiketi: null, miktar: '5' }] })])).toMatchObject({ tur: 'al', alinacak: { istek: { id: 1 }, miktar: '40' } });
    expect(okutulanIstek(yer(9), [istek()])).toMatchObject({ tur: 'yok' });
  });
  it('arabadaki sayı artırılabilir ve azaltılabilir; boş, sıfır ve harf yazılmaz', () => {
    expect(arabaSayisi('55', { miktar: '40' })).toEqual({ miktar: '55', engel: null });
    expect(arabaSayisi('5', { miktar: '40' })).toEqual({ miktar: '5', engel: null });
    for (const g of ['', '0', 'x']) expect(arabaSayisi(g, { miktar: '40' }).engel).not.toBeNull();
  });
  it('arama malzeme, iş, istasyon, göz ve lotla bulur; Türkçe harfte büyük küçük ayırmaz', () => {
    for (const a of ['', 'orn SAC', 'torna', 'a-01', 'lt-7', 'mi-0000']) expect(istekUyar(istek(), a)).toBe(true);
    expect(istekUyar(istek(), 'freze')).toBe(false);
  });
});
