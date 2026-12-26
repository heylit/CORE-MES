import assert from 'node:assert/strict';
import test from 'node:test';
import { baglananYili, gerceklesmeRaporu, gideriBol, nedenBekleyenler, raporKapsami, sapmaDurumu, satirinNotu, type GiderBelgesi, type RaporGirdisi, type SapmaNotuKaydi } from './kurallar.ts';

const belge = (ek: Partial<GiderBelgesi> = {}): GiderBelgesi => ({ ay: 3, tutar: '100.00', kur: '1', iade: false, birimNo: 7, kalem: 'egitim', dagilim: null, ...ek });

test('gideriBol: siparişsiz belge kendi birim ve kalemine; dövizli ve iade paylara kuruşu tam bölünür', () => {
  assert.deepEqual(gideriBol(belge({ kur: '40.123456' })), [{ birimNo: 7, kalem: 'egitim', ay: 3, kurus: 401_235 }]);
  const dagilim = { paylar: [{ birimNo: 1, kalem: 'uretim_maliyeti' as const, kurus: 3333 }, { birimNo: 2, kalem: null, kurus: 3333 }], belgeyeKalan: 3334 };
  const p = gideriBol(belge({ dagilim, kur: '40.123456', iade: true }));
  assert.deepEqual(p.map((x) => [x.birimNo, x.kalem]), [[1, 'uretim_maliyeti'], [2, null], [7, 'egitim']]);
  assert.equal(p.reduce((t, x) => t + x.kurus, 0), -401_235);
  assert.deepEqual(gideriBol(belge({ dagilim: { ...dagilim, belgeyeKalan: 0 } })).map((x) => x.birimNo), [1, 2]);
});

test('baglananYili: beklenen teslimin yılı; termini boş ya da geçmiş ve teslimi bitmiş sipariş bu yılın', () => {
  const yil = (termin: string | null, teslimBitti = false) => baglananYili({ termin, teslimBitti }, '2027-12-30');
  assert.deepEqual([yil('2028-01-02'), yil('2027-12-31'), yil('2026-11-01'), yil(null), yil('2028-01-02', true)], [2028, 2027, 2027, 2027, 2027]);
});

test('sapmaDurumu: tam yüzde 10 işaretlenmez, üstü işaretlenir; gelirde eksik kalan kötüdür; bütçesiz ve sıfır bütçede oran yok', () => {
  assert.deepEqual(sapmaDurumu(false, 100_000, 110_000), { sapma: 10_000, oran: 10, sinirAsildi: false });
  assert.deepEqual(sapmaDurumu(false, 100_000, 110_001), { sapma: 10_001, oran: 10, sinirAsildi: true });
  assert.equal(sapmaDurumu(false, 100_000, 50_000).sinirAsildi, false);
  assert.equal(sapmaDurumu(true, 100_000, 90_000).sinirAsildi, false);
  assert.equal(sapmaDurumu(true, 100_000, 89_999).sinirAsildi, true);
  assert.equal(sapmaDurumu(true, 100_000, 150_000).sinirAsildi, false);
  assert.deepEqual(sapmaDurumu(false, 0, 5), { sapma: 5, oran: null, sinirAsildi: true });
  assert.deepEqual(sapmaDurumu(false, 0, 0), { sapma: 0, oran: null, sinirAsildi: false });
  assert.deepEqual(sapmaDurumu(false, null, 5), { sapma: null, oran: null, sinirAsildi: false });
});

const g: RaporGirdisi = {
  yil: 2027, ay: 3, bugun: '2027-03-20', kapsam: { birim: 'hepsi', personel: true },
  butce: [
    ...Array.from({ length: 12 }, (_, i) => ({ birimNo: 1, kalem: 'uretim_maliyeti' as const, ay: i + 1, kurus: 1000 })),
    { birimNo: 1, kalem: 'personel', ay: 1, kurus: 9000 }, { birimNo: null, kalem: 'gelir', ay: 1, kurus: 50_000 },
  ],
  giderler: [
    { birimNo: 1, kalem: 'uretim_maliyeti', ay: 1, kurus: 1500 }, { birimNo: 1, kalem: 'uretim_maliyeti', ay: 3, kurus: 400 }, { birimNo: 2, kalem: 'uretim_maliyeti', ay: 4, kurus: 70 },
    { birimNo: 1, kalem: 'personel', ay: 2, kurus: 8000 }, { birimNo: null, kalem: null, ay: 2, kurus: 30 },
  ],
  gelirler: [{ ay: 1, kurus: 40_000 }], baglananlar: [{ birimNo: 1, kalem: 'uretim_maliyeti', kurus: 600 }, { birimNo: 2, kalem: null, kurus: 5 }],
};
const kalem = (r: ReturnType<typeof gerceklesmeRaporu>, k: string | null) => r.satirlar.find((x) => x.kalem === k);

test('gerceklesmeRaporu: ay ve yılbaşından beri; tahmin geçen ayın gerçekleşeni, bu ayın büyüğü, kalanın bütçesi', () => {
  const r = gerceklesmeRaporu(g);
  assert.deepEqual(kalem(r, 'uretim_maliyeti'), {
    kalem: 'uretim_maliyeti', ay: { butce: 1000, gerceklesen: 400, sapma: -600 },
    birikimli: { butce: 3000, gerceklesen: 1900, sapma: -1100, oran: -36.67, sinirAsildi: false },
    baglanan: 600, yillikButce: 12_000, tahmin: 1500 + 0 + 1000 + 9000, butcesizAy: 0,
  });
  assert.equal(kalem(r, 'personel')!.butcesizAy, 10);
  assert.deepEqual([kalem(r, null)!.birikimli.gerceklesen, kalem(r, null)!.baglanan, kalem(r, null)!.yillikButce], [30, 5, null]);
  const gelirAsimi = (bugun: string) => kalem(gerceklesmeRaporu({ ...g, bugun }), 'gelir')!.birikimli.sinirAsildi;
  assert.deepEqual([gelirAsimi('2027-03-31'), gelirAsimi('2027-04-01'), gelirAsimi('2026-12-24'), gelirAsimi('2028-01-01')], [false, true, false, true], 'gelirin eksiği ay bitince işaretlenir');
  assert.equal(r.giderToplami.birikimli.gerceklesen, 1900 + 8000 + 30);
  assert.deepEqual([r.giderToplami.birikimli.butce, r.giderToplami.yillikButce, r.giderToplami.baglanan], [3000 + 9000, 12_000 + 9000, 605], 'gelirin bütçesi gider toplamına girmez');
  const yalnizBaglanan = gerceklesmeRaporu({ ...g, giderler: [] });
  assert.deepEqual([kalem(yalnizBaglanan, null)?.baglanan, kalem(gerceklesmeRaporu({ ...g, giderler: [], baglananlar: [] }), null)], [5, undefined], 'eşlenmemiş kalemin satırı yalnız bağlananı varken de çizilir');
  assert.equal(r.giderToplami.tahmin, r.satirlar.filter((x) => x.kalem !== 'gelir').reduce((t, x) => t + x.tahmin, 0));
  // Bu ay üretim bütçesinin altında, bütçesiz eğitim gideri var: aşım öteki kalemin boşluğunda kaybolmaz.
  const e = gerceklesmeRaporu({ ...g, giderler: [...g.giderler, { birimNo: 1, kalem: 'egitim', ay: 3, kurus: 900 }] });
  assert.equal(e.giderToplami.tahmin, r.giderToplami.tahmin + 900);
});

test('gerceklesmeRaporu: bitmiş yılda tahmin gerçekleşendir, başlamamış yılda bütçedir', () => {
  assert.equal(kalem(gerceklesmeRaporu({ ...g, ay: 12, bugun: '2028-01-05' }), 'uretim_maliyeti')!.tahmin, 1970);
  assert.equal(kalem(gerceklesmeRaporu({ ...g, giderler: [], bugun: '2026-12-24' }), 'uretim_maliyeti')!.tahmin, 12_000);
});

test('gerceklesmeRaporu: birim raporunda başka birim ve gelir yok; personel görülmüyorsa hiçbir sayıda izi kalmaz', () => {
  const r = gerceklesmeRaporu({ ...g, kapsam: { birim: 1, personel: false } });
  assert.deepEqual(r.satirlar.map((x) => x.kalem), ['uretim_maliyeti', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim']);
  assert.deepEqual(r, gerceklesmeRaporu({ ...g, kapsam: { birim: 1, personel: false }, butce: g.butce.filter((b) => b.kalem !== 'personel'), giderler: g.giderler.filter((x) => x.kalem !== 'personel') }));
  assert.equal(r.giderToplami.birikimli.gerceklesen, 1900);
  assert.equal(gerceklesmeRaporu({ ...g, kapsam: { birim: null, personel: true } }).giderToplami.birikimli.gerceklesen, 30);
});

test('raporKapsami: tam gören her birimi, müdür yalnız kendi birimini personel hariç görür; seçim yoksa ilk birimi açılır', () => {
  assert.deepEqual(raporKapsami({ tam: true, birimler: [] }, undefined), { birim: 'hepsi', personel: true });
  assert.deepEqual(raporKapsami({ tam: true, birimler: [] }, null), { birim: null, personel: true });
  const mudur = { tam: false, birimler: [4, 9] };
  assert.deepEqual([undefined, 9].map((x) => raporKapsami(mudur, x)), [{ birim: 4, personel: false }, { birim: 9, personel: false }]);
  assert.deepEqual([raporKapsami(mudur, 'hepsi'), raporKapsami(mudur, null), raporKapsami(mudur, 5), raporKapsami({ tam: false, birimler: [] }, undefined)], [null, null, null, null]);
});

test('satirinNotu ve nedenBekleyenler: son not geçerlidir; önceki ayın notu görünür ama nedeni bekletir; tutar değişince eski tutara göredir', () => {
  const asan = (ay: number, kurus = 4000) => {
    const r = gerceklesmeRaporu({ ...g, ay, giderler: [{ birimNo: 1, kalem: 'uretim_maliyeti', ay: 1, kurus }] });
    return { r, s: kalem(r, 'uretim_maliyeti')! };
  };
  const not = (ay: number, ek: Partial<SapmaNotuKaydi> = {}): SapmaNotuKaydi & { m: string } => ({ m: `not ${ay}`, ay, birim: 'hepsi', kalem: 'uretim_maliyeti', butceKurus: 2000, gerceklesenKurus: 4000, ...ek });
  const { r, s } = asan(2), bekleyen = (l: SapmaNotuKaydi[]) => nedenBekleyenler(r.satirlar, l, 'hepsi', 2).map((x) => x.kalem);
  assert.equal(satirinNotu([], 'hepsi', 2, s), null);
  assert.deepEqual([satirinNotu([not(1), { ...not(2), m: 'yeni' }, not(2)], 'hepsi', 2, s)?.m, satirinNotu([not(3), not(1)], 'hepsi', 2, s)?.m], ['yeni', 'not 1']);
  assert.equal(satirinNotu([not(2, { birim: 1 }), not(2, { birim: null }), not(2, { kalem: 'egitim' })], 'hepsi', 2, s), null, 'başka kapsamın ve kalemin notu');
  assert.deepEqual([not(2), not(2, { gerceklesenKurus: 3999 }), not(2, { butceKurus: 1 }), not(1, { butceKurus: 1 })].map((n) => satirinNotu([n], 'hepsi', 2, s)!.eskiTutar), [false, true, true, false]);
  // Gelirin eksiği ocakta kaldı, ay bittiği için o da neden bekler.
  assert.deepEqual([bekleyen([]), bekleyen([not(1)]), bekleyen([not(2)])], [['gelir', 'uretim_maliyeti'], ['gelir', 'uretim_maliyeti'], ['gelir']]);
  assert.deepEqual(nedenBekleyenler(asan(2, 2200).r.satirlar, [], 'hepsi', 2).map((x) => x.kalem), ['gelir']);
});
