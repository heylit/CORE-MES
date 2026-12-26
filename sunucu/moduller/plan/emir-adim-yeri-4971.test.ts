import assert from 'node:assert/strict';
import vm from 'node:vm';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeKodu, degerlendirmeYap } from './degerlendirme.ts';
import { cozumGirdisi, planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import { emirRotasi } from './istasyon-sirasi-kurallar.ts';
import { elleBolUygula } from './taslak-kurallar.ts';

// 4971: emirde yeri değişen adım (fasona alınan, istasyonu ya da süresi değişen) Kokpit'in planında emirdeki yerindedir; kural canlı planı dizen
// çözümünkidir (988 a, 1559 a, 1567 a). Ürün 50: OP10 istasyon 10 (makine 100), OP20 istasyon 20 (makine 200), OP30 istasyon 10; ürün 60'ta
// OP20 rotada fason (firma 7). Vardiya 08:00-16:00 hafta içi, 19.10 pazartesi. Veriler uydurmadır.

type Alan = Record<string, unknown>;
const adim = (p: string, op: number, ist: string | null, cycle: number, a: Alan = {}): Alan => ({ id: `${p}-o${String(op)}`, seq: op, opNo: op, opId: '13', stationId: ist, fasonId: null, terminGun: null, setup: 0, cycle, alts: [], altTimes: {}, ins: [], ...a });
const ROTALAR: Record<string, Alan[]> = {
  50: [adim('50', 10, '10', 30), adim('50', 20, '20', 60), adim('50', 30, '10', 30)],
  60: [adim('60', 10, '10', 30), adim('60', 20, null, 0, { fasonId: '7', terminGun: 3 }), adim('60', 30, '10', 30)],
};
const emir = (id: string, itemId = '50', a: Alan = {}): Alan => ({ id, no: `E-${id}`, itemId, qty: 4, start: '2026-10-19', due: '2026-11-20', priority: 2, note: '', status: 'serbest', ...a });
const yer = (a: Alan): Alan => ({ fasonId: null, terminGun: null, stationId: null, setup: null, cycle: null, ...a });
interface Durum { orders?: Alan[]; opYer?: Alan; opBitenYer?: Alan; opStatus?: Alan; rotalar?: Record<string, Alan[]>; emirGorunmez?: boolean; ekDurum?: Alan }
const kaynak = (d: Durum) => ({
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Merkez', week: null, aktif: true }],
    stations: ['10', '20', '30', '40'].map((id) => ({ id, code: `I${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
    machines: [['100', '10'], ['200', '20'], ['300', '30']].map(([id, st]) => ({ id, code: `M${id!}`, name: `Makine ${id!}`, stationId: st, status: 'aktif', aktif: true })),
    people: [], fasonFirms: [{ id: '7', name: 'ORN-Kaplama' }, { id: '8', name: 'ORN-Isil' }],
    items: [{ id: '50', code: 'ORN-1', name: 'Ornek govde', type: 'mamul', unit: 'adet', stock: 0 }, { id: '60', code: 'ORN-2', name: 'Ornek mil', type: 'mamul', unit: 'adet', stock: 0 }],
    opdefs: [{ id: '13', code: 'OP', name: 'Isleme' }],
    routes: Object.fromEntries(Object.entries(d.rotalar ?? ROTALAR).map(([id, steps]) => [id, { steps }])),
    routeRevs: Object.keys(d.rotalar ?? ROTALAR).map((id) => ({ id: `r${id}`, itemId: id, status: 'yururlukte' })),
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    emirler: d.emirGorunmez ? null : { orders: d.orders ?? [emir('1')], opStatus: d.opStatus ?? {}, opProg: {}, opYer: d.opYer ?? {}, ...(d.opBitenYer ? { opBitenYer: d.opBitenYer } : {}) },
    ...d.ekDurum,
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
});
const KAYIT = { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] };
const calisma = (a: Alan = {}): Alan => ({
  surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  rrSavedAt: 9, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, fasonGun: 7 },
  param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null, ...a,
});
type Is = { S: number; C: number; m: string; run?: number; fas?: unknown; aparat?: unknown };
interface Sonuc { S: Alan & { dataVer: number; D: { siparisler: Alan[]; urunler: Alan[] } }; ops: Record<string, Is>; fail: string[] }
function kokpit(d: Durum, c: Alan = calisma()): Sonuc {
  const g = planGirdisi({ calisma: c, kayit: KAYIT, kaynak: kaynak(d), bugun: '2026-10-19' });
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null) as unknown as { ops: Record<string, Is>; fail?: string[] };
  // Motorun nesneleri ayrı bağlamdandır; karşılaştırma için bu bağlama kopyalanır.
  return JSON.parse(JSON.stringify({ S: g.S, ops: p.ops, fail: p.fail ?? [] })) as Sonuc;
}
const FASONDA = yer({ fasonId: '7', terminGun: 2 });
const saat = (gun: number, s: number): number => (gun - 19) * 24 + s;

describe('4971: emirde fasona alınan adım', () => {
  test('K1, K2, K3: reçetedeki tezgâhta değil firmanın hattındadır; emrin günü kadar sürer, sonraki adım dönüşü bekler', () => {
    const r = kokpit({ opYer: { '1|root|2': FASONDA } });
    assert.deepEqual(r.fail, []);
    const f = r.ops['1.20']!;
    assert.equal(f.m, '@7');
    assert.ok(f.fas);
    assert.equal(f.C - f.S, 48);
    assert.ok(r.ops['1.30']!.S >= f.C);
    assert.equal(Object.values(r.ops).some((x) => x.m === '200'), false);
  });

  test('K1: süre sırayla firma tarihi, emrin günü, tahmin, motorun fason süresi', () => {
    const f = (a: Alan): Is => kokpit({ opYer: { '1|root|2': yer({ fasonId: '7', ...a }) } }).ops['1.20']!;
    assert.equal(f({ terminGun: 2, fasonSiparis: { tarih: '2026-10-28', siparisNo: null } }).C, saat(28, 8));
    assert.equal(((x) => x.C - x.S)(f({ terminGun: 2, tahminGun: 5 })), 48);
    assert.equal(((x) => x.C - x.S)(f({ tahminGun: 5 })), 120);
    assert.equal(((x) => x.C - x.S)(f({})), 168);
  });

  test('K4: içeri alınan adım tezgâhına döner, plan hiç fasona gitmemiş gibidir; elle dönüş termini etkisiz kalır', () => {
    const once = kokpit({});
    const fasonda = kokpit({ opYer: { '1|root|2': FASONDA } });
    const D = fasonda.S.D as unknown as Alan;
    const donen = kokpit({ opYer: { '1|root|2': yer({ stationId: '20', setup: 0, cycle: 60 }) } }, { ...fasonda.S, D: { ...D, fasonTermin: { '1.20': '2026-11-10 08:00' } } });
    assert.deepEqual(donen.ops, once.ops);
    assert.deepEqual(donen.S.D.siparisler, once.S.D.siparisler);
    // İstasyonu boş bırakılmış adımda reçetedeki istasyon geçer.
    assert.deepEqual(kokpit({ opYer: { '1|root|2': yer({}) } }).ops, once.ops);
  });

  test('K8: reçetede fason adım emrin firmasına ve gününe geçer', () => {
    const r = kokpit({ orders: [emir('1', '60')], opYer: { '1|root|2': yer({ fasonId: '8', terminGun: 5 }) } }).ops['1.20']!;
    assert.deepEqual([r.m, r.C - r.S], ['@8', 120]);
    const yalnizFirma = kokpit({ orders: [emir('1', '60')], opYer: { '1|root|2': yer({ fasonId: '8', terminGun: 3 }) } }).ops['1.20']!;
    assert.deepEqual([yalnizFirma.m, yalnizFirma.C - yalnizFirma.S], ['@8', 72]);
    const ayni = kokpit({ orders: [emir('1', '60')], opYer: { '1|root|2': yer({ fasonId: '7', terminGun: 3 }) } });
    assert.equal('adimYeri' in ayni.S.D.siparisler[0]!, false);
  });

  test('K9: dış kontrole alınan adım tezgâh tutmaz', () => {
    const r = kokpit({ opYer: { '1|root|2': yer({ kontrolDisi: true, terminGun: 4 }) } }).ops['1.20']!;
    assert.deepEqual([r.m, r.C - r.S], ['@~dis-kontrol', 96]);
  });

  test('K10: çok parçalı emrin alt parçasında fasona alınan adım da fasondadır', () => {
    const alt = (a: Alan): Alan => emir('1', '60', { dugumler: [{ dugum: '0.1', itemId: '50', carpan: 1, birim: 1, ust: '0', ustOpNo: 10, adimlar: [10, 20, 30].map((op) => ({ opNo: 1000 + op, kaynakOpNo: op, durum: 'bekliyor', ...(op === 20 ? a : {}) })) }] });
    const icerde = kokpit({ orders: [alt({})] }), r = kokpit({ orders: [alt({ fasonId: '7', terminGun: 2 })] });
    assert.equal(icerde.ops['1-Y1.20']!.m, '200');
    assert.deepEqual([r.ops['1-Y1.20']!.m, r.ops['1-Y1.20']!.C - r.ops['1-Y1.20']!.S], ['@7', 48]);
    assert.ok(r.ops['1-Y1.30']!.S >= r.ops['1-Y1.20']!.C);
  });

  test('K11: aynı ürünün başka emri ve ürünün kendisi değişmez', () => {
    const iki = [emir('1'), emir('2')], once = kokpit({ orders: iki }), r = kokpit({ orders: iki, opYer: { '1|root|2': FASONDA } });
    assert.equal(r.ops['2.20']!.m, '200');
    assert.deepEqual(r.S.D.urunler, once.S.D.urunler);
    assert.deepEqual(r.S.D.siparisler.find((s) => s['id'] === '2'), once.S.D.siparisler.find((s) => s['id'] === '2'));
  });

  test('K13: eski tezgâhtaki kilit, elle sıra ve elle bölme adımı plansız bırakmaz; kayıtları durur', () => {
    const kilit = { '1.20': { m: '200', S: 34 } }, istSira = { 200: ['1.20'] }, elleBol = { '1.20': [{ m: '200', adet: 2 }, { m: '200', adet: 2 }] };
    for (const c of [{ locks: kilit }, { w: { famK: 0.3, mat: 'sert', dondurma: 0, istSira } }, { elleBol }]) {
      const r = kokpit({ opYer: { '1|root|2': FASONDA } }, calisma(c));
      assert.deepEqual([r.fail, r.ops['1.20']?.m], [[], '@7'], JSON.stringify(c));
      for (const [a, v] of Object.entries(c)) assert.deepEqual((r.S as unknown as Alan)[a], v);
    }
    const donen = kokpit({}, calisma({ locks: kilit }));
    assert.deepEqual([donen.ops['1.20']!.m, donen.ops['1.20']!.S], ['200', 34]);
  });

  test('K14: yer değişince plan eskir, aynı okumada yeniden eskimez', () => {
    const ilk = kokpit({}), ayni = kokpit({}, ilk.S), degisti = kokpit({ opYer: { '1|root|2': FASONDA } }, ayni.S), tekrar = kokpit({ opYer: { '1|root|2': FASONDA } }, degisti.S);
    assert.equal(ayni.S.dataVer, ilk.S.dataVer);
    assert.equal(degisti.S.dataVer, ayni.S.dataVer + 1);
    assert.equal(tekrar.S.dataVer, degisti.S.dataVer);
  });

  test('K24: kayıtlı planda tezgâhtaki iş fasona alınınca "Planı güncelle" ve "Baştan kur" onu fasona yerleştirir; dondurulmuş bölge engel olmaz', async () => {
    const ilk = kokpit({}, calisma({ w: { famK: 0.3, mat: 'sert', dondurma: 48, sure: 1, fasonGun: 7 } }));
    const c = { ...ilk.S, plan: { ops: ilk.ops, fail: [], J: {}, dataVer: ilk.S.dataVer } };
    for (const isler of [['1'], ['*']]) {
      const r = await degerlendirmeYap({ calisma: c, kayit: KAYIT, kaynak: kaynak({ opYer: { '1|root|2': FASONDA } }), bugun: '2026-10-19', istek: { tur: 'plan-uygula', isler } }, Date.parse('2026-10-19T05:00:00Z'));
      assert.ok(r && !('hata' in r), JSON.stringify(r));
      const s = degerlendirmeSonucu.parse(r.sonuc);
      if (s.tur !== 'plan-uygula') return assert.fail(s.tur);
      const p = s.plan as unknown as { ops: Record<string, Is>; fail: string[] };
      assert.deepEqual([p.fail, p.ops['1.20']?.m], [[], '@7']);
      assert.ok(p.ops['1.30']!.S >= p.ops['1.20']!.C);
    }
  });

  test('K4: kayıtlı planda dönüş günü geçmiş fason adım içeri alınınca bitmiş sayılmaz, şimdiden sonra tezgâhına yerleşir', async () => {
    const ilk = kokpit({ opYer: { '1|root|1': FASONDA } });
    const c = { ...ilk.S, plan: { ops: ilk.ops, fail: [], J: {}, dataVer: ilk.S.dataVer } };
    const simdi = Date.parse('2026-10-28T05:00:00Z');
    assert.ok(ilk.ops['1.10']!.C < saat(28, 8));
    const r = await degerlendirmeYap({ calisma: c, kayit: KAYIT, kaynak: kaynak({ opYer: { '1|root|1': yer({ stationId: '10', setup: 0, cycle: 30 }) } }), bugun: '2026-10-28', istek: { tur: 'plan-uygula', isler: ['1'] } }, simdi);
    assert.ok(r && !('hata' in r), JSON.stringify(r));
    const s = degerlendirmeSonucu.parse(r.sonuc);
    if (s.tur !== 'plan-uygula') return assert.fail(s.tur);
    const p = s.plan as unknown as { ops: Record<string, Is & { done?: unknown }>; fail: string[] };
    assert.deepEqual([p.fail, p.ops['1.10']?.m, Boolean(p.ops['1.10']?.done)], [[], '100', false]);
    assert.ok(p.ops['1.20']!.S >= p.ops['1.10']!.C);
  });

  test('K18: fasona gönderilmiş adım kilidi ve eski yeri ne olursa olsun fasondadır; reçetedeki tezgâha dönmez', () => {
    const r = kokpit({ opStatus: { '1|root|1': 'tamam', '1|root|2': 'calisiyor' }, opYer: { '1|root|2': FASONDA } }, calisma({ locks: { '1.20': { m: '200', S: 34 } } }));
    assert.deepEqual([r.fail, r.ops['1.20']!.m], [[], '@7']);
    assert.ok(r.ops['1.30']!.S >= r.ops['1.20']!.C);
  });

  test('K23: emirde fasona alınan adım planda reçetede fason yazılmış adımın aynısıdır (kaynak ve maliyet dahil)', () => {
    const emirde = kokpit({ opYer: { '1|root|2': yer({ fasonId: '7', terminGun: 3 }) } }), recetede = kokpit({ orders: [emir('1', '60')] });
    assert.deepEqual(emirde.ops, recetede.ops);
  });

  test('fasona alınan adım elle bölünmez; istasyonu değişen adım yeni istasyonun makinesine bölünür', () => {
    const kisi = { kim: 'ORN Planlamacı', sayfa: 'kokpit', t: Date.parse('2026-10-19T05:00:00Z') };
    const bol = (r: Sonuc, m: string): string => {
      const y = elleBolUygula({ ...r.S, plan: { ops: r.ops } }, { isId: '1.20', paylar: [{ adet: 2, tezgah: '200' }, { adet: 2, tezgah: m }] }, kisi);
      return 'hata' in y ? y.hata.ileti : 'geçti';
    };
    assert.equal(bol(kokpit({ opYer: { '1|root|2': FASONDA } }), '200'), 'Fason adım elle bölünmez.');
    assert.equal(bol(kokpit({}), '300'), '300 bu adıma uygun değil.');
    assert.equal(bol(kokpit({ opYer: { '1|root|2': yer({ stationId: '30', setup: 5, cycle: 10 }) } }), '300'), 'geçti');
    assert.deepEqual(emirRotasi(kokpit({ opYer: { '1|root|2': FASONDA } }).S.D as unknown as Alan, '1').map((o) => o['fason'] ?? null), [null, '7', null]);
  });

  test('K20: bölünen partinin fasona alınan adımı ana emrin aynı adımını etkilemez', () => {
    const r = kokpit({ orders: [emir('1'), emir('2', '50', { parentId: '1', kol: { n: 1, m: 3 } })], opYer: { '2|root|2': FASONDA } });
    assert.deepEqual([r.ops['1.20']!.m, r.ops['2.20']!.m], ['200', '@7']);
  });

  test('K21: ilk, son ve art arda iki adım fasonda', () => {
    const r = kokpit({ opYer: { '1|root|1': FASONDA, '1|root|2': yer({ fasonId: '8', terminGun: 1 }) } });
    assert.deepEqual([r.fail, r.ops['1.10']!.m, r.ops['1.20']!.m], [[], '@7', '@8']);
    assert.ok(r.ops['1.20']!.S >= r.ops['1.10']!.C && r.ops['1.30']!.S >= r.ops['1.20']!.C);
    assert.equal(kokpit({ opYer: { '1|root|3': FASONDA } }).ops['1.30']!.m, '@7');
  });

  test('K22: emirleri göremeyen kişi açınca emrin yeri silinmez', () => {
    const c = kokpit({ opYer: { '1|root|2': FASONDA } });
    const goremeyen = kokpit({ emirGorunmez: true }, c.S);
    const sonra = kokpit({ opYer: { '1|root|2': FASONDA } }, c.S);
    assert.equal(sonra.S.dataVer, c.S.dataVer);
    assert.deepEqual(goremeyen.S.D.siparisler.filter((s) => s['adimYeri'] !== undefined).length, goremeyen.S.D.siparisler.length);
  });
});

describe('4971: emirde istasyonu, süresi ya da beklemesi değişen adım', () => {
  const adaylar = (o: Alan | undefined): unknown => (o?.['tezgahlar'] as Alan[] | undefined)?.map((t) => [t['id'], t['ayar'], t['cevrim']]);
  const fark = (r: Sonuc): Alan => (r.S.D.siparisler[0]!['adimYeri'] as Record<string, Alan> | undefined)?.['20'] ?? {};

  test('K5: emirdeki istasyon ilk adaydır, reçetedeki kendi süresiyle aday kalır; daha hızlıysa iş oradadır', () => {
    const r = kokpit({ opYer: { '1|root|2': yer({ stationId: '30', setup: 5, cycle: 10 }) } });
    assert.deepEqual(adaylar(fark(r)), [['300', 5, 10], ['200', 0, 60]]);
    assert.equal(r.ops['1.20']!.m, '300');
  });

  test('K5: ayar kısıtı kapatılınca emirdeki ayar süresi de sayılmaz', () => {
    const opYer = { '1|root|2': yer({ stationId: '30', setup: 120, cycle: 15 }) }, sure = (c: Alan): number => ((x) => x.C - x.S)(kokpit({ opYer }, calisma(c)).ops['1.20']!);
    assert.deepEqual([sure({}), sure({ kapali: ['ayar'] })], [3, 1]);
  });

  test('K6: yalnız süresi değişen adım emrin süresiyle; boş süre reçeteninkidir', () => {
    const r = kokpit({ opYer: { '1|root|2': yer({ stationId: '20', cycle: 30 }) } });
    assert.deepEqual(adaylar(fark(r)), [['200', 0, 30]]);
    assert.equal(r.ops['1.20']!.C - r.ops['1.20']!.S, 2);
  });

  test('K7: reçetede fason adım emirde içeri alınınca istasyonunda; istasyonu yoksa fason kalır', () => {
    const r = kokpit({ orders: [emir('1', '60')], opYer: { '1|root|2': yer({ stationId: '20', setup: 0, cycle: 15 }) } });
    assert.deepEqual([r.fail, r.ops['1.20']!.m, r.ops['1.20']!.fas], [[], '200', undefined]);
    assert.equal(kokpit({ orders: [emir('1', '60')], opYer: { '1|root|2': yer({}) } }).ops['1.20']!.m, '@7');
  });

  test('K12: emirdeki yer reçetedekiyle aynıysa sipariş ve plan değişmez; makinesi olmayan istasyon reçetedeki gibi kalır', () => {
    const once = kokpit({});
    for (const y of [yer({ stationId: '20', setup: 0, cycle: 60, bekleme: null }), yer({ stationId: '40', cycle: 5 })]) {
      const r = kokpit({ opYer: { '1|root|2': y } });
      assert.deepEqual([r.ops, r.S.D.siparisler], [once.ops, once.S.D.siparisler]);
    }
  });

  test('K17: emirde değişen bekleme sonraki adımı bekletir; emirde kaldırılan bekleme beklenmez', () => {
    const r = kokpit({ opYer: { '1|root|2': yer({ stationId: '20', setup: 0, cycle: 60, bekleme: 360 }) } });
    assert.ok(r.ops['1.30']!.S >= r.ops['1.20']!.C + 6);
    const rotalar = { ...ROTALAR, 50: ROTALAR['50']!.map((a, i) => (i === 1 ? { ...a, beklemeDk: 360 } : a)) };
    assert.ok('1.b20' in kokpit({ rotalar }).ops);
    assert.equal('1.b20' in kokpit({ rotalar, opYer: { '1|root|2': yer({ stationId: '20', setup: 0, cycle: 60, bekleme: null }) } }).ops, false);
  });

  test('K19: tezgâhta süren adım emirde istasyonu değişse de sürdüğü tezgâhta kalır', () => {
    const calisanAdimlar = [{ anahtar: 'E-1|10', makineId: '100', baslangic: '2026-10-19T05:00:00Z', sayimAni: null, kalanVerimliDk: 60, saglam: 2, adet: 4 }];
    const r = kokpit({ opStatus: { '1|root|1': 'calisiyor' }, opYer: { '1|root|1': yer({ stationId: '30', setup: 0, cycle: 30 }) }, ekDurum: { calisanAdimlar } });
    assert.equal(r.ops['1.10']!.m, '100');
  });
});

describe('4971: eski yerin kilidi ve boş süre', () => {
  test('dondurulan fason adımın firması değişince ya da adım içeri alınınca iş ve ardılı plansız kalmaz', () => {
    const dondur = calisma({ locks: { '1.20': { m: '@7', S: 34, gun: 1 } } });
    const m = (item: string, x?: Alan): unknown[] => {
      const r = kokpit({ orders: [emir('1', item)], ...(x ? { opYer: { '1|root|2': x } } : {}) }, dondur);
      assert.deepEqual((r.S as unknown as Alan)['locks'], { '1.20': { m: '@7', S: 34, gun: 1 } }, 'çalışmadaki kayıt durur');
      return [r.fail, r.ops['1.20']?.m, r.ops['1.30']?.m];
    };
    assert.deepEqual(m('60'), [[], '@7', '100']);
    assert.deepEqual(m('60', yer({ fasonId: '8', terminGun: 2 })), [[], '@8', '100']);
    assert.deepEqual(m('60', yer({ stationId: '20', setup: 0, cycle: 60 })), [[], '200', '100']);
    assert.deepEqual(m('50'), [[], '200', '100'], 'fasondan geri alınan adım');
    assert.deepEqual(m('50', yer({ kontrolDisi: true, terminGun: 2 })), [[], '@~dis-kontrol', '100']);
  });

  test('talaşlı fasona izinli tezgâh adımı talaş hattına kilitliyken orada kalır; başka fason hattının kilidi iş plansız bırakmadan düşer', () => {
    const kilitli = (m: string): unknown[] => {
      const g = planGirdisi({ calisma: calisma({ locks: { '1.20': { m, S: 34 } } }), kayit: KAYIT, kaynak: kaynak({}), bugun: '2026-10-19' });
      assert.ok(g);
      const D = (g.st as unknown as { D: { ayarlar: Alan; urunler: { rota: Alan[] }[] } }).D;
      D.ayarlar = { ...D.ayarlar, fasonTalas: '8' };
      for (const u of D.urunler) for (const o of u.rota) if (String(o['k']) === '20') o['fasonIzin'] = true;
      const p = motorYukle().schedule(g.st, 'dagit', null) as unknown as { ops: Record<string, Is>; fail?: string[] };
      return [[...(p.fail ?? [])], p.ops['1.20']?.m];
    };
    assert.deepEqual(kilitli('@8'), [[], '@8']);
    assert.deepEqual(kilitli('@7'), [[], '200']);
  });

  test('reçetede süresi boş adım emirde süre girilince plana girer', () => {
    const rotalar = { ...ROTALAR, 50: [adim('50', 10, '10', 30), adim('50', 20, '20', 0, { cycle: null, proc: null, chg: null }), adim('50', 30, '10', 30)] };
    assert.ok(kokpit({ rotalar }).fail.includes('1.20'));
    for (const [ist, mak] of [['20', '200'], ['30', '300']] as const) {
      const r = kokpit({ rotalar, opYer: { '1|root|2': yer({ stationId: ist, setup: 0, cycle: 15 }) } });
      assert.deepEqual([r.fail, r.ops['1.20']!.m, r.ops['1.20']!.run], [[], mak, 1]);
    }
  });

  test('emirde el işi istasyonuna alınan adımın eski kişi kilidi kişinin o istasyondaki tezgâhına çevrilir', () => {
    const rotalar = { ...ROTALAR, 50: [adim('50', 10, '10', 30), adim('50', 20, '30', 60), adim('50', 30, '10', 30)] };
    const k = kaynak({ rotalar, opYer: { '1|root|2': yer({ stationId: '40', setup: 0, cycle: 30 }) }, ekDurum: { people: [{ id: '5', name: 'Ornek kisi', code: 'K5', skills: ['20', '40'], machines: [], wcId: '', stationId: '', active: true }] } });
    const g = planGirdisi({ calisma: calisma({ locks: { '1.20': { m: 'kisi-5', S: 34 } } }), kayit: KAYIT, bugun: '2026-10-19',
      kaynak: { ...k, ek: { ...k.ek, takvim: { ...k.ek.takvim, kisiVardiyasi: { 5: '3' } }, insanliIstasyonlar: ['20', '40'] } } } as never);
    assert.ok(g);
    assert.equal((g.st as unknown as { locks: Record<string, { m: string }> }).locks['1.20']!.m, 'kisi-5-40');
  });
});

describe('4971 K16: canlı planı dizen çözümde emrin yeri', () => {
  test('emrin yeri çözüme bir kez girer: gün reçeteden ya da emirden, istasyon ve ortak ürün eskisi gibi', () => {
    const rota = [adim('50', 10, '10', 30), adim('50', 20, null, 0, { fasonId: '7', terminGun: 3 }), adim('50', 30, '10', 30), adim('50', 40, null, 0, { fasonId: '8', terminGun: 4 }), adim('50', 50, '20', 30)];
    const g = cozumGirdisi({
      calisma: calisma(), kayit: KAYIT, kaynak: kaynak({ rotalar: { ...ROTALAR, 50: rota }, opYer: {
        '1|root|2': yer({ fasonId: '7' }), '1|root|3': yer({ fasonId: '7', terminGun: 2 }), '1|root|4': yer({ fasonId: '8', terminGun: 6 }), '1|root|5': yer({ stationId: '30', setup: 0, cycle: 15 }),
      } }),
      istek: { simdi: '2026-10-19T05:00:00Z', kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10'] }, { makineId: 300, anahtarlar: ['E-1|50'] }], sabitler: [], calisanlar: [] },
    });
    assert.ok(g);
    const D = (g.st as unknown as { D: { siparisler: Alan[]; urunler: { id: string; rota: Alan[] }[] } }).D;
    const s = D.siparisler[0]!, u = D.urunler.find((x) => x.id === s['urun'])!;
    assert.equal('adimYeri' in s, false);
    assert.deepEqual([1, 2, 3].map((i) => [u.rota[i]!['fason'], u.rota[i]!['fasonGun']]), [['7', 3], ['7', 2], ['8', 6]]);
    assert.equal((u.rota[4]!['tezgahlar'] as Alan[])[0]!['id'], '300');
  });
});

// 4984: biten adımın yeri ayrı alandadır (opBitenYer): plana girmez, maliyeti emirde işlendiği yerden sayılır.
describe('4984: biten adımın maliyeti ve dış kontrolde geçen gün', () => {
  const fiyatli = (): Alan => calisma({ D: { ...(calisma()['D'] as Alan),
    tezgahlar: [['100', '10', 60], ['200', '20', 120], ['300', '30', 600]].map(([id, grup, ucret]) => ({ id, grup, ucret })), fasoncular: [{ id: '7', fiyat: 25 }] } });
  interface Maliyet { mc: number; sc: number; fc: number; miss: string[] }
  function degerle(d: Durum): { st: unknown; plan: Alan } {
    const g = planGirdisi({ calisma: fiyatli(), kayit: KAYIT, kaynak: kaynak(d), bugun: '2026-10-19' });
    assert.ok(g);
    const m = motorYukle(), plan = m.schedule(g.st, 'dagit', null), e = m.evaluate(plan, g.st, null, false) as Alan;
    return { st: g.st, plan: { ...(plan as Alan), J: e['J'] } };
  }
  function maliyet(d: Durum): Maliyet {
    const J = degerle(d).plan['J'] as Record<string, Maliyet>;
    const { mc, sc, fc, miss } = JSON.parse(JSON.stringify(J['1'])) as Maliyet;
    return { mc, sc, fc, miss: miss.filter((x) => x !== 'gelir') };
  }
  // Plan seçeneklerini kârına göre sıralayan hesap (pdOzet) fason bedelini ayrıca toplar.
  function secenekKari(d: Durum): unknown {
    const b = vm.createContext({ ...degerle(d), self: {} });
    vm.runInContext(`${degerlendirmeKodu()}\nS = st;`, b);
    const { fas, eksik } = JSON.parse(vm.runInContext("JSON.stringify(pdOzet(plan, st).sip['1'])", b) as string) as { fas: number; eksik: string[] };
    return [fas, eksik.filter((x) => x === 'fason fiyatı')];
  }
  const bitti = { opStatus: { '1|root|1': 'tamam', '1|root|2': 'tamam' } };
  const basta = { opStatus: { '1|root|1': 'tamam' } };

  test('K1: fasona alınan adım bitince maliyet firma fiyatıyladır, sürerkenkiyle aynı', () => {
    const surerken = maliyet({ ...basta, opYer: { '1|root|2': FASONDA } });
    assert.deepEqual([surerken.fc, surerken.miss], [100, []]);
    assert.deepEqual(maliyet({ ...bitti, opBitenYer: { '1|root|2': FASONDA } }), surerken);
    assert.equal(maliyet(bitti).fc, 0, 'yer gelmezse reçetedeki tezgâh sayılır');
  });

  test('K2: istasyonu değişen adım bitince o istasyonun ücreti ve emrin süresi sayılır', () => {
    const x = yer({ stationId: '30', setup: 6, cycle: 15 }), surerken = maliyet({ ...basta, opYer: { '1|root|2': x } }), sonra = maliyet({ ...bitti, opBitenYer: { '1|root|2': x } });
    // OP10 ve OP30: 4 adet x 30 dk x 60 = 120'şer; OP20: 4 adet x 15 dk x 600 = 600, ayar 6 dk x 600 = 60.
    assert.deepEqual([sonra.mc, sonra.sc], [840, 60]);
    assert.deepEqual([surerken.mc, surerken.sc].map(Math.round), [840, 60]);
  });

  test('K3: biten dış kontrol adımı maliyete girmez, kârı bilinmez yapmaz', () => {
    const x = yer({ kontrolDisi: true, terminGun: 4 });
    assert.deepEqual(maliyet({ ...bitti, opBitenYer: { '1|root|2': x } }), { mc: 240, sc: 0, fc: 0, miss: [] });
    const rotada = { rotalar: { ...ROTALAR, 50: [adim('50', 10, '10', 30), adim('50', 20, null, 0, { kontrolDisi: true, terminGun: 4 }), adim('50', 30, '10', 30)] } };
    assert.deepEqual(maliyet({ ...bitti, ...rotada }), { mc: 240, sc: 0, fc: 0, miss: [] });
    // Plandayken de aynı: satın alınmayan hattın fiyatı aranmaz. Fiyatsız firma ise eksiktir.
    const sayi = (d: Durum, beklenen: unknown): void => { const { fc, miss } = maliyet(d); assert.deepEqual([fc, miss], beklenen); assert.deepEqual(secenekKari(d), beklenen); };
    sayi({ ...basta, opYer: { '1|root|2': x } }, [0, []]);
    sayi({ ...basta, ...rotada }, [0, []]);
    sayi({ ...basta, opYer: { '1|root|2': yer({ fasonId: '7', terminGun: 2, bekleme: 600 }) } }, [100, []]);
    sayi({ ...basta, opYer: { '1|root|2': yer({ fasonId: '8', terminGun: 2 }) } }, [0, ['fason fiyatı']]);
  });

  test('K4: adım bitince yalnız maliyet yeri taşınır; öteki adımlar ve plan değişmez', () => {
    const surerken = kokpit({ ...basta, opYer: { '1|root|2': FASONDA } });
    const yersiz = kokpit(bitti, surerken.S), r = kokpit({ ...bitti, opBitenYer: { '1|root|2': FASONDA } }, surerken.S);
    assert.deepEqual(r.ops, yersiz.ops);
    assert.equal('1.20' in r.ops, false);
    assert.equal(r.S.dataVer, surerken.S.dataVer);
  });

  const DIS = (gecenGun?: number): Durum => ({ ...basta, opYer: { '1|root|2': yer({ kontrolDisi: true, terminGun: 4, ...(gecenGun === undefined ? {} : { gecenGun }) }) } });
  const sure = (d: Durum, id = '1.20'): number => { const x = kokpit(d).ops[id]!; return x.C - x.S; };

  test('K7, K8, K11: dış kontrolde geçen gün bekleme gününden düşer; aşınca bekleme kalmaz', () => {
    assert.deepEqual([DIS(), DIS(3), DIS(4), DIS(9)].map((d) => sure(d)), [96, 24, 0, 0]);
    // 5186: gönderilmiş fasonun süresi de gidişinden sayılır.
    const gidisAni = Date.parse('2026-10-19T07:00:00+03:00');
    assert.deepEqual([1, 25, 200].map((s) => sure({ ...basta, opYer: { '1|root|2': { ...FASONDA, gidis: new Date(gidisAni - s * 3_600_000).toISOString() } } })), [47, 23, 0]);
    const r = kokpit(DIS(3)).ops;
    assert.ok(r['1.30']!.S < kokpit(DIS()).ops['1.30']!.S);
  });

  test('K7: dış kontrolde geçen gün en erken bitiş hesabında da düşer; alt sınır planın bitişini aşmaz', () => {
    for (const gecen of [1, 3, 4]) {
      const g = planGirdisi({ calisma: calisma(), kayit: KAYIT, kaynak: kaynak(DIS(gecen)), bugun: '2026-10-19' });
      assert.ok(g);
      const m = motorYukle(), p = m.schedule(g.st, 'dagit', null), son = p.ops['1.30']!.C;
      assert.equal(m.lowerBound(g.st).C['1'], son, String(gecen));
      assert.equal(m.lbHeadsTails(g.st, m.compile(g.st)).fin['1.30'], son, String(gecen));
    }
  });

  test('K9: geçen gün değişince plan eskimez, siparişin farkına yazılmaz', () => {
    const bir = kokpit(DIS(1)), iki = kokpit(DIS(2), bir.S);
    assert.equal(iki.S.dataVer, bir.S.dataVer);
    assert.equal(JSON.stringify(iki.S.D).includes('gecen'), false);
    assert.equal(iki.ops['1.20']!.C - iki.ops['1.20']!.S, 48);
  });

  test('günü boş dış kontrolde geçen gün motorun gününden düşer; gün kesirli olabilir; dondurulan adımda da düşer', () => {
    const kontrol = (x: Alan): Durum => ({ ...basta, opYer: { '1|root|2': yer({ kontrolDisi: true, ...x }) } });
    assert.deepEqual([{}, { gecenGun: 3 }, { gecenGun: 8 }, { terminGun: 4, gecenGun: 0.5 }].map((x) => sure(kontrol(x))), [168, 96, 0, 84]);
    const x = kokpit(DIS(3), calisma({ locks: { '1.20': { m: '@~dis-kontrol', S: 34, gun: 1 } } })).ops['1.20']!;
    assert.deepEqual([x.S, x.C], [34, 58]);
  });

  test('bitirme geri alınınca adım emirdeki yerine döner; fiyatı olmayan firmada biten adımın maliyeti eksik kalır', () => {
    const once = kokpit({ ...basta, opYer: { '1|root|2': FASONDA } }), bitince = kokpit({ ...bitti, opBitenYer: { '1|root|2': FASONDA } }, once.S);
    assert.deepEqual(kokpit({ ...basta, opYer: { '1|root|2': FASONDA } }, bitince.S).ops, once.ops);
    assert.deepEqual(maliyet({ ...bitti, opBitenYer: { '1|root|2': yer({ fasonId: '8', terminGun: 2 }) } }).miss, ['fason fiyatı']);
  });

  test('K10: reçetede dış kontrol olan ve emirde değişmeyen adımda da düşer', () => {
    const rotalar = { ...ROTALAR, 50: [adim('50', 10, '10', 30), adim('50', 20, null, 0, { kontrolDisi: true, terminGun: 4 }), adim('50', 30, '10', 30)] };
    const r = kokpit({ ...DIS(3), rotalar });
    assert.equal('adimYeri' in r.S.D.siparisler[0]!, false);
    assert.equal(r.ops['1.20']!.C - r.ops['1.20']!.S, 24);
  });
});
