import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { veriSagligiCevabi, type VeriSagligiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { ReceteRotaDurumCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { veriSagligi, type VeriSagligiGirdisi } from './veri-sagligi-kurallar.ts';

// 782: veri sağlığı raporu. Kural saf; uç gerçek PostgreSQL'de. Veriler uydurmadır.

type Adim = NonNullable<ReceteRotaDurumCevabi['routes']>[string]['steps'][number];
const adim = (p: Partial<Adim>): Adim => ({
  id: 'o10', seq: 10, opNo: 10, opId: '1', name: 'Tornalama', stationId: '1', machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 30, proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: true,
  alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [], ...p,
});
const kart = (id: string, tur: 'ham' | 'mamul', stock: number | null) => ({
  id, kayitNo: Number(id), code: `K-${id}`, name: `Kart ${id}`, type: tur, unit: 'ad', cost: null, stock, min: null, aktif: true,
  kategori: null, kategoriAdi: null, girdiOlabilir: true,
});
const istasyon = (id: string, wcId: string) => ({ id, code: `I-${id}`, name: `İstasyon ${id}`, wcId, eff: 100, opPer: 1, count: 1, cost: null, aktif: true });
const emir = (no: string, due: string | null, status: 'serbest' | 'uretimde' | 'tamam') => ({
  id: no, kayitNo: 1, no, itemId: '3', qty: 5, start: null, due, priority: 3, note: null, rev: null, status, created: 0, doneAt: null, tur: 'seri',
  parentId: null, kol: null, birlestigiId: null, surum: 1,
});
const maliyet = (paraBirimi: string) => ({ birimMaliyet: '100', paraBirimi, surum: 1 });

function durum(p: Partial<ReceteRotaDurumCevabi> = {}): ReceteRotaDurumCevabi {
  return {
    items: [kart('1', 'ham', null), kart('2', 'ham', 40), kart('3', 'mamul', null), kart('4', 'ham', null)],
    units: null, opdefs: null, wcs: null,
    stations: [istasyon('1', '10'), istasyon('2', '20')],
    machines: [
      { id: '5', code: 'M-5', name: 'Makine 5', stationId: '1', status: 'aktif', aktif: true },
      { id: '6', code: 'M-6', name: 'Makine 6', stationId: '2', status: 'ariza', aktif: true },
      { id: '7', code: 'M-7', name: 'Makine 7', stationId: '2', status: 'bakim', aktif: false },
    ],
    people: null,
    routes: {
      3: { base: null, steps: [
        adim({ ins: [{ itemId: '1', qty: 1, scrap: 0 }, { itemId: '2', qty: 1, scrap: 0 }] }),
        adim({ id: 'o20', seq: 20, opNo: 20, name: 'Frezeleme', setup: null, cycle: null, altTimes: { 2: { setup: 5, cycle: null } } }),
        adim({ id: 'o30', seq: 30, opNo: 30, name: 'Kaplama', fasonId: '9', stationId: null, setup: null, cycle: null }),
      ] },
    },
    routeRevs: null, cal: { shifts: [], holidays: [] },
    emirler: { orders: [emir('UE-1', null, 'serbest'), emir('UE-2', '2026-11-01', 'uretimde'), emir('UE-3', null, 'tamam')], opStatus: {}, opProg: {} },
    maliyet: { yazabilir: false, malzeme: { 2: maliyet('EUR') }, istasyon: { 1: maliyet('TRY') }, kisi: {} },
    moves: null, malzemeKesildi: false,
    ...p,
  };
}
const girdi = (p: Partial<VeriSagligiGirdisi> = {}): VeriSagligiGirdisi => ({
  durum: durum(), planAyarliIstasyonlar: new Set(['1']), vardiyaliMerkezler: new Set(['10']),
  tezgahlar: [{ id: '5', ad: 'Makine 5', ucret: 900, ucretIst: 750 }, { id: '6', ad: 'Makine 6', ucret: 500, ucretIst: 500 },
    { id: '8', ad: 'Eski', ucret: 300, ucretIst: undefined }],
  kaynak: null,
  ...p,
});
// 4301: makine 5 (istasyon 1, merkez 10) ayarlı adımın tezgâhıdır. Vardiya 1 gündüz, 2 akşam; ayarcının (kişi 30) vardiyası verilir.
type Kaynak = NonNullable<VeriSagligiGirdisi['kaynak']>;
const kaynak = (merkez10: number[], ayarciVardiyasi: number | null, gorev = 'Ayarcı'): Kaynak => ({
  vardiyalar: [{ id: 1, bas: '08:00', bit: '16:00', molalar: [] }, { id: 2, bas: '16:00', bit: '24:00', molalar: [] }],
  istasyon: {
    merkezler: [{ id: 10 }, { id: 20 }],
    istasyonlar: [{ id: 1, kod: 'I-1', ad: 'İstasyon 1', merkezId: 10, verimYuzde: 100, operatorOrani: 1 }, { id: 2, kod: 'I-2', ad: 'İstasyon 2', merkezId: 20, verimYuzde: 100, operatorOrani: 1 }],
    makineler: [{ id: 5, kod: 'M-5', ad: 'Makine 5', istasyonId: 1 }, { id: 6, kod: 'M-6', ad: 'Makine 6', istasyonId: 2 }],
  },
  takvim: {
    hafta: [...[1, 2, 3, 4, 5].flatMap((gun) => merkez10.map((vardiyaId) => ({ merkezId: 10, gun: gun as 1, vardiyaId }))),
      ...[1, 2, 3, 4, 5].flatMap((gun) => [1, 2].map((vardiyaId) => ({ merkezId: 20, gun: gun as 1, vardiyaId })))],
    kisiVardiyasi: ayarciVardiyasi === null ? [] : [{ kisiId: 30, vardiyaId: ayarciVardiyasi }],
  },
  kisiler: [{ id: 30, ad: 'Ayarci', gorev, yetkinlikler: [], makineler: [], enCok: null }],
});
const bul = (c: VeriSagligiCevabi, anahtar: VeriSagligiCevabi['kategoriler'][number]['anahtar']) => {
  const k = c.kategoriler.find((x) => x.anahtar === anahtar);
  if (!k) throw new Error(`Kategori yok: ${anahtar}`);
  return k;
};

describe('plan: veri sağlığı kuralı', () => {
  test('boş alanlar sayılır, dolu olanlar sayılmaz; toplamlar paydadır', () => {
    const c = veriSagligi(girdi());
    assert.deepEqual([bul(c, 'stok-bos').sayi, bul(c, 'stok-bos').toplam], [1, 2], 'rotada geçmeyen ham kart sayılmaz');
    assert.deepEqual(bul(c, 'stok-bos').ornekler, [{ kod: 'K-1', ad: 'Kart 1' }]);
    assert.deepEqual([bul(c, 'sure-bos').sayi, bul(c, 'sure-bos').toplam], [1, 2], 'fason adım süre istemez');
    assert.match(bul(c, 'sure-bos').ornekler[0]!.ad, /işlem süresi, hazırlık süresi, alternatif istasyon süresi \(1\) boş/);
    assert.equal(bul(c, 'sure-bos').ornekler[0]!.kod, 'K-3 OP 20');
    assert.deepEqual(bul(c, 'istasyon-plan-ayari-yok').ornekler.map((x) => x.kod), ['I-2']);
    assert.deepEqual(bul(c, 'vardiyasiz-istasyon').ornekler.map((x) => x.kod), ['I-2']);
    assert.deepEqual(bul(c, 'istasyon-maliyet-yok').ornekler.map((x) => x.kod), ['I-2']);
    assert.deepEqual(bul(c, 'maliyet-doviz').ornekler, [{ kod: 'malzeme K-2', ad: 'Kart 2 (EUR)' }]);
    assert.deepEqual([bul(c, 'terminsiz-emir').sayi, bul(c, 'terminsiz-emir').toplam], [1, 2], 'biten emir plana girmez');
    assert.deepEqual(bul(c, 'arizali-makine').ornekler, [{ kod: 'M-6', ad: 'Makine 6 (arıza)' }], 'pasif makine sayılmaz');
    assert.deepEqual(bul(c, 'elle-tezgah-ucreti').ornekler, [{ kod: '5', ad: 'Makine 5' }], 'izleme işareti olmayan eski tezgâh bilinemez, sayılmaz');
    assert.deepEqual([c.calismaVar, c.malzemeKesildi], [true, false]);
  });

  test('2681: firması seçilmemiş fason adım (fasonId null, fason true) süre istemez, eksik sayılmaz', () => {
    const d = durum();
    const steps = [...d.routes![3]!.steps, adim({ id: 'o40', seq: 40, opNo: 40, name: 'Boya', fasonId: null, fason: true, stationId: null, setup: null, cycle: null })];
    const c = veriSagligi(girdi({ durum: durum({ routes: { 3: { base: null, steps } } }) }));
    assert.deepEqual([bul(c, 'sure-bos').sayi, bul(c, 'sure-bos').toplam], [1, 2]);
  });

  test('okunamayan dilim 0 değil boş sayıdır', () => {
    const c = veriSagligi(girdi({ durum: durum({ items: null, routes: null, stations: null, machines: null, maliyet: null, emirler: null }), tezgahlar: null }));
    for (const k of c.kategoriler) assert.deepEqual([k.anahtar, k.sayi, k.ornekler], [k.anahtar, null, []]);
    assert.equal(c.calismaVar, false);
  });

  test('4301: gündüz açık tezgâh, akşamcı ayarcı: ayarlı adımın tezgâhı listelenir; ayarlı adımı olmayan tezgâh listelenmez', () => {
    const c = veriSagligi(girdi({ kaynak: kaynak([1], 2) }));
    // Makine 5'in istasyonunda (1) hazırlıklı adım var; makine 6'nın istasyonundaki tek adım hazırlıksız (o20 setup null), fason sayılmaz.
    assert.deepEqual([bul(c, 'ayarcisiz-tezgah').sayi, bul(c, 'ayarcisiz-tezgah').toplam], [1, 1]);
    assert.deepEqual(bul(c, 'ayarcisiz-tezgah').ornekler, [{ kod: 'M-5', ad: 'Makine 5 (İstasyon 1)' }]);
  });
  test('4301: bir vardiyada ayarcı olan tezgâh listelenmez; vardiyası olan ayarcı hiç yoksa (159 b) liste boş', () => {
    assert.equal(bul(veriSagligi(girdi({ kaynak: kaynak([1, 2], 2) })), 'ayarcisiz-tezgah').sayi, 0);
    assert.equal(bul(veriSagligi(girdi({ kaynak: kaynak([1], 1) })), 'ayarcisiz-tezgah').sayi, 0);
    assert.equal(bul(veriSagligi(girdi({ kaynak: kaynak([1], null) })), 'ayarcisiz-tezgah').sayi, 0);
    assert.equal(bul(veriSagligi(girdi({ kaynak: kaynak([1], 2, 'Operatör') })), 'ayarcisiz-tezgah').sayi, 0, 'ayarcı görevli kişi yok');
  });
  test('4301: ayarsız işaretli adım (1310 a) ayarcı istemez; tezgâhı listelenmez', () => {
    const d = durum();
    const steps = d.routes![3]!.steps.map((x) => (x.id === 'o10' ? { ...x, ayarli: false } : x));
    const c = veriSagligi(girdi({ durum: durum({ routes: { 3: { base: null, steps } } }), kaynak: kaynak([1], 2) }));
    assert.deepEqual([bul(c, 'ayarcisiz-tezgah').sayi, bul(c, 'ayarcisiz-tezgah').toplam], [0, 0]);
  });
  // İstasyon 2'nin merkezi (20) yalnız gündüz açık: akşamcı ayarcı onun tezgâhıyla da örtüşmez.
  const gunduz20 = (k: Kaynak): Kaynak => ({ ...k, takvim: { ...k.takvim!, hafta: k.takvim!.hafta.filter((h) => h.merkezId !== 20 || h.vardiyaId === 1) } });
  const rotaEk = (...ek: ReturnType<typeof adim>[]) => durum({ routes: { 3: { base: null, steps: [...durum().routes![3]!.steps, ...ek] } } });
  test('4301: hazırlıklı fason adım (firmalı ya da firması seçilmemiş) ayarcı istemez; istasyonunun tezgâhı listelenmez', () => {
    for (const f of [{ fasonId: '9' }, { fasonId: null, fason: true }]) {
      const c = veriSagligi(girdi({ durum: rotaEk(adim({ id: 'o40', seq: 40, opNo: 40, name: 'Boya', stationId: '2', setup: 30, ...f })), kaynak: gunduz20(kaynak([1], 2)) }));
      assert.deepEqual(bul(c, 'ayarcisiz-tezgah').ornekler.map((x) => x.kod), ['M-5'], JSON.stringify(f));
    }
  });
  test('4301: alternatif istasyonu olan hazırlıklı adım alternatifin tezgâhını da aday sayar', () => {
    const c = veriSagligi(girdi({ durum: rotaEk(adim({ id: 'o40', seq: 40, opNo: 40, stationId: '1', alts: ['2'] })), kaynak: gunduz20(kaynak([1], 2)) }));
    assert.deepEqual([bul(c, 'ayarcisiz-tezgah').sayi, bul(c, 'ayarcisiz-tezgah').toplam], [2, 2]);
    assert.deepEqual(bul(c, 'ayarcisiz-tezgah').ornekler.map((x) => x.kod), ['M-5', 'M-6']);
  });
  test('4301: haftası olmayan iş merkezindeki tezgâh atölyenin açık vardiyalarıyla çalışır: ayarcı onlarda yoksa listelenir, varsa listelenmez', () => {
    const haftasiz = (ayarci: number): Kaynak => {
      const k = kaynak([1], ayarci);
      return {
        ...k,
        istasyon: { ...k.istasyon!, istasyonlar: k.istasyon!.istasyonlar.map((i) => (i.id === 2 ? { ...i, merkezId: null } : i)) },
        takvim: { ...k.takvim!, hafta: k.takvim!.hafta.filter((h) => h.merkezId === 10) },
      };
    };
    const d = rotaEk(adim({ id: 'o40', seq: 40, opNo: 40, stationId: '2' }));
    assert.deepEqual(bul(veriSagligi(girdi({ durum: d, kaynak: haftasiz(2) })), 'ayarcisiz-tezgah').ornekler.map((x) => x.kod), ['M-5', 'M-6']);
    assert.deepEqual(bul(veriSagligi(girdi({ durum: d, kaynak: haftasiz(1) })), 'ayarcisiz-tezgah').ornekler, []);
  });
  // 4300: İstasyon 1 (merkez 10) ve 2 (merkez 20) insanlı; merkez 10 yalnız gündüz (1), merkez 20 gündüz ve akşam (2).
  const elKaynak = (): Kaynak => {
    const k = kaynak([1], null);
    return {
      ...k,
      istasyon: { ...k.istasyon!, istasyonlar: k.istasyon!.istasyonlar.map((i) => ({ ...i, insanli: true })) },
      takvim: { ...k.takvim!, kisiVardiyasi: [{ kisiId: 7, vardiyaId: 2 }, { kisiId: 9, vardiyaId: 2 }, { kisiId: 5, vardiyaId: 1 }] },
      kisiler: [
        { id: 7, ad: 'Aksamci montaj', gorev: 'Operatör', yetkinlikler: [1], makineler: [], enCok: null },
        { id: 9, ad: 'Aksamci capak', gorev: 'Operatör', yetkinlikler: [1, 2], makineler: [], enCok: null },
        { id: 5, ad: 'Gunduzcu', gorev: 'Operatör', yetkinlikler: [1, 2], makineler: [], enCok: null },
        { id: 3, ad: 'Vardiyasiz', gorev: 'Operatör', yetkinlikler: [1], makineler: [], enCok: null },
      ],
    };
  };
  test('4300: vardiyası yetkin olduğu insanlı istasyonun merkezinde açık olmayan kişi listelenir; vardiyasız kişi ve makineli istasyon sayılmaz', () => {
    const c = veriSagligi(girdi({ kaynak: elKaynak() }));
    const k = bul(c, 'kisi-vardiyasi-merkezde-yok');
    assert.deepEqual([k.sayi, k.toplam], [2, 5]);
    assert.deepEqual(k.ornekler, [
      { kod: '7', ad: 'Aksamci montaj: vardiyası İstasyon 1 iş merkezinde açık değil' },
      { kod: '9', ad: 'Aksamci capak: vardiyası İstasyon 1 iş merkezinde açık değil' },
    ]);
    const makineli = elKaynak();
    const yalniz = veriSagligi(girdi({ kaynak: { ...makineli, istasyon: { ...makineli.istasyon!, istasyonlar: makineli.istasyon!.istasyonlar.map((i) => ({ ...i, insanli: false })) } } }));
    assert.deepEqual([bul(yalniz, 'kisi-vardiyasi-merkezde-yok').sayi, bul(yalniz, 'kisi-vardiyasi-merkezde-yok').toplam], [0, 0]);
    assert.deepEqual([bul(veriSagligi(girdi()), 'kisi-vardiyasi-merkezde-yok').sayi], [null], 'kaynak dilimi okunamazsa boş sayı');
  });
  test('4301: kaynak dilimi okunamazsa kategori boş sayıdır; yanıt sözleşmeye uyar', () => {
    const c = veriSagligi(girdi());
    assert.deepEqual([bul(c, 'ayarcisiz-tezgah').sayi, bul(c, 'ayarcisiz-tezgah').toplam], [null, null]);
    assert.ok(veriSagligiCevabi.safeParse(veriSagligi(girdi({ kaynak: kaynak([1], 2) }))).success);
  });

  test('malzeme listesi kesildiyse işaret geçer; örnekler en çok 20', () => {
    const items = Array.from({ length: 30 }, (_, i) => kart(String(100 + i), 'ham', null));
    const ins = items.map((x) => ({ itemId: x.id, qty: 1, scrap: 0 }));
    const c = veriSagligi(girdi({ durum: durum({ items, routes: { 3: { base: null, steps: [adim({ ins })] } }, malzemeKesildi: true }) }));
    assert.equal(c.malzemeKesildi, true);
    assert.deepEqual([bul(c, 'stok-bos').sayi, bul(c, 'stok-bos').ornekler.length], [30, 20]);
  });
});

describe('plan (gerçek PostgreSQL): veri sağlığı ucu', () => {
  const { c, istek, tamam, mamulAc, yeniAdim, yururlugeAlinmisRota } = planTestOrtami();
  const yol = '/plan/veri-sagligi';

  test('782: rapor yalnız okur; stoku olmayan hammadde ve plan ayarı olmayan istasyon görünür; yetkisiz 403, oturumsuz 401', async () => {
    await yururlugeAlinmisRota(await mamulAc(), [yeniAdim()]);
    const r = await tamam<VeriSagligiCevabi>(c.planlama, 'GET', yol);
    assert.ok((bul(r, 'stok-bos').sayi ?? 0) >= 1, 'örnek adımın hammaddesinin stoku yok');
    assert.equal(bul(r, 'sure-bos').sayi, 0, 'onaylı rotada süre zorunlu');
    assert.ok((bul(r, 'istasyon-plan-ayari-yok').sayi ?? 0) >= 1);
    assert.equal(bul(r, 'elle-tezgah-ucreti').sayi === null, !r.calismaVar, 'çalışma yoksa elle ücret sayılamaz');
    assert.equal(typeof bul(r, 'ayarcisiz-tezgah').sayi, 'number', '4301: kaynak dilimi planlamacının yetkisiyle okunur');
    assert.deepEqual(await tamam<VeriSagligiCevabi>(c.planlama, 'GET', yol), r, 'okuma yazmaz, ikinci okuma aynı');
    assert.equal((await istek(c.operator, 'GET', yol)).statusCode, 403);
    assert.equal((await istek('', 'GET', yol)).statusCode, 401);
  });
});
