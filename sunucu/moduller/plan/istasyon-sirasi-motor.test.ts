import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { degerlendirmeSonucu, type DegerlendirmeIstegi } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { istasyonSiraKaldirUygula, istasyonSiraUygula } from './istasyon-sirasi-kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorKodu, motorYukle } from './plan-motoru.ts';

// 4818 (kullanıcı kartı 23.12, a "Sığıyorsa araya girsin"): istasyonda elle verilen sıra kalıcıdır. Komut taslak kuralından geçer, plan gerçek
// motorla üç yolda kurulur. Boşluk kuralının kendisi 4824'tür (emir-sirasi-yollari.test.ts); burada istasyon sırasıyla yinelenir.
// Şimdi pazartesi 19.10 08:00 (tesis), vardiya 08:00-20:00, hafta içi, hazırlık süresi 0. Veriler uydurmadır.

const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
// Ürün kodu: adımlar "istasyon:dakika". 10 tek torna (T1), 11 iki torna (A1, A2), 20 freze, 30 ilgisiz makine.
const adimlar = (p: string) => p.split(' ').map((x, i) => { const [st, dk] = x.split(':'); return { id: `${p}-o${String(i)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId: '13', stationId: st, setup: 0, cycle: Number(dk), alts: [], altTimes: {}, ins: [] }; });
const MAKINELER = [['10', '100', 'T1'], ['11', '110', 'A1'], ['11', '111', 'A2'], ['20', '200', 'F1'], ['30', '300', 'M3']] as const;
type Emirler = Record<string, string>;
const F = '20:240 10:60';
const kayit = (e: Emirler) => ({
  version: 7, savedAt: 9,
  items: [...new Set(Object.values(e))].map((u) => ({ id: u, code: `MM-${u}`, name: `Ornek ${u}`, type: 'mamul' })),
  opdefs: [{ id: '13', name: 'Isleme' }],
  machines: MAKINELER.map(([st, id, code]) => ({ id, code, name: code, stationId: st, plan: tezgah(id, st) })),
  routes: Object.fromEntries([...new Set(Object.values(e))].map((u) => [u, { base: null, steps: adimlar(u) }])),
  orders: Object.entries(e).map(([id, u], i) => ({ id, no: `ORN-${id}`, itemId: u, qty: 1, start: '2026-10-19', due: id === 'ACIL' ? '2026-10-19' : `2026-10-${String(20 + i)}`, priority: 2, status: 'serbest' })),
});
const kaynak = (kapali: readonly string[] = []) => ({
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [...new Set(MAKINELER.map(([st]) => st))].map((id) => ({ id, code: `I${id}`, name: `I${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
    machines: MAKINELER.filter(([, id]) => !kapali.includes(id)).map(([st, id, code]) => ({ id, code, name: code, stationId: st, status: 'aktif', aktif: true })),
    people: [],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '20:00', breaks: [] }], holidays: [] },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
});
const AN = Date.parse('2026-10-19T05:00:00Z');
type Is = { job: string; m: string; S: number; C: number };
type Uyari = { t: string; j?: string; id?: string; txt: string };
interface Sonuc { ops: Record<string, Is>; warn: Uyari[]; fail: string[] }
type Calisma = Record<string, unknown>;

function planli(e: Emirler, w: Calisma = {}, ek: Calisma = {}): Calisma {
  const k = kayit(e);
  let S: Calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 1 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  let g = planGirdisi({ calisma: S, kayit: k, kaynak: kaynak(), bugun: '2026-10-19' });
  for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: k, kaynak: kaynak(), bugun: '2026-10-19' }); }
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null);
  return { ...S, ...ek, w: { ...(S['w'] as object), ...w }, plan: { ops: p.ops, fail: [], J: {}, dataVer: S['dataVer'] } };
}
const KISI = { kim: 'ORN-Planlamaci', sayfa: 'Kokpit', t: AN, kilitYetkisi: true };
// Gerçek komut: iş tezgâhın sırasına konur. Sonucu bekleyen satırıyla (kilitsiz, yeniden dizilecek emirler) çalışmadır.
function tasi(c: Calisma, isId: string, sira: string[], m = '100'): Calisma {
  const r = istasyonSiraUygula(c, { tezgah: m, isId, sira }, KISI);
  assert.ok(!('hata' in r), JSON.stringify(r)); assert.ok(r.degisti);
  return r.deger;
}
const YOLLAR = ['Sıranın etkisi', 'Baştan kur', 'Planı kur'] as const;
type Yol = (typeof YOLLAR)[number];
async function kos(yol: Yol, c: Calisma, e: Emirler, kapali: string[] = [], an = AN): Promise<Sonuc> {
  const satirlar = (c['bekleyen'] ?? []) as { isler: string[] }[];
  const isler = yol === 'Baştan kur' || satirlar.length === 0 ? ['*'] : [...new Set(satirlar.flatMap((x) => x.isler))];
  const cb = yol === 'Baştan kur' ? { ...c, bekleyen: [{ id: 'ORN-k', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 1, isler, geri: [], kilitsiz: true }] } : c;
  const istek: DegerlendirmeIstegi = yol === 'Planı kur' ? { tur: 'plan-kur' } : { tur: 'plan-uygula', isler };
  const r = await degerlendirmeYap({ calisma: cb, kayit: kayit(e), kaynak: kaynak(kapali), bugun: '2026-10-19', istek }, an);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'plan-uygula' && s.tur !== 'plan-kur') return assert.fail(s.tur);
  return { ops: s.plan['ops'] as Record<string, Is>, warn: (s.plan['warn'] ?? []) as Uyari[], fail: (s.plan['fail'] ?? []) as string[] };
}
// Uygulanan plan kayıtlı plan olur; bekleyen satırı düşer.
const kaydet = (c: Calisma, s: Sonuc): Calisma => ({ ...c, bekleyen: [], plan: { ...(c['plan'] as object), ops: s.ops, dataVer: c['dataVer'] } });
const yuvarla = (x: number) => Math.round(x * 100) / 100;
const cizelge = (s: Pick<Sonuc, 'ops'>, m = '100') => Object.values(s.ops).filter((r) => r.m === m).sort((a, b) => a.S - b.S).map((r) => `${r.job} ${String(yuvarla(r.S))}-${String(yuvarla(r.C))}`);
const siraUyarilari = (s: Sonuc) => s.warn.filter((w) => w.t === 'sira').map((w) => w.txt).sort();
const UC: Emirler = { O1: '10:120', O2: '10:120', O3: '10:120' };
const istSira = (c: Calisma) => (c['w'] as { istSira?: Record<string, string[]> }).istSira;

describe('4818: istasyon sırası üç yolda planda kalır', () => {
  test('T1, T3: O3 en öne: O3, O1, O2; hiçbir iş kilitlenmez ve hemen yeniden taşınır', async () => {
    const c = planli(UC);
    assert.deepEqual(cizelge(c['plan'] as Sonuc), ['O1 8-10', 'O2 10-12', 'O3 12-14'], 'taşımadan önce');
    const t = tasi(c, 'O3.10', ['O3.10']);
    for (const yol of YOLLAR) {
      const s = await kos(yol, t, UC);
      assert.deepEqual(cizelge(s), ['O3 8-10', 'O1 10-12', 'O2 12-14'], yol);
      assert.deepEqual(siraUyarilari(s), [], yol);
    }
    assert.deepEqual(t['locks'], {});
    const k = kaydet(t, await kos('Sıranın etkisi', t, UC));
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, tasi(k, 'O1.10', ['O1.10', 'O3.10']), UC)), ['O1 8-10', 'O3 10-12', 'O2 12-14'], yol);
  });

  test('T2: öndeki iş 1 saat uzayınca arkadakiler kayar, sıra aynı, arada boşluk yok', async () => {
    const t = tasi(planli(UC), 'O3.10', ['O3.10']);
    const k = kaydet(t, await kos('Sıranın etkisi', t, UC)), uzun = { ...UC, O3: '10:180' };
    const satir = { ...k, bekleyen: [{ id: 'ORN-u', ne: 'Adım uzadı', ayrinti: '', kim: '', t: 1, isler: ['O3'], geri: [] }] };
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, satir, uzun)), ['O3 8-11', 'O1 11-13', 'O2 13-15'], yol);
  });

  test('T2: emir sırasındaki iş uzayınca da arkadakiler kayar; ilgisiz makinede boşluğun ardındaki iş canlıdaki gibi öne gelir (5318)', async () => {
    const e = { ...UC, Z: '30:60' }, c = planli(e, { sira: ['O3', 'O1', 'O2'] }), k = kaydet(c, await kos('Baştan kur', c, e));
    const ops = (k['plan'] as Sonuc).ops, gec = { ...k, plan: { ...(k['plan'] as object), ops: { ...ops, 'Z.10': { ...ops['Z.10']!, S: 15, C: 16 } } } };
    const satir = { ...gec, bekleyen: [{ id: 'ORN-u', ne: 'Adım uzadı', ayrinti: '', kim: '', t: 1, isler: ['O3'], geri: [] }] };
    const s = await kos('Sıranın etkisi', satir, { ...e, O3: '10:180' });
    assert.deepEqual([cizelge(s), cizelge(s, '300')], [['O3 8-11', 'O1 11-13', 'O2 13-15'], ['Z 8-9']]);
    // Yeni emir aynı güncellemeye düşünce de öyle; dondurulmuş bölgedeki iş yerinde kalır.
    const yeni = { ...e, O3: '10:180', Y: '20:60' }, yenili = { ...satir, bekleyen: [{ ...satir.bekleyen[0]!, isler: ['O3', 'Y'] }] };
    const y = await kos('Sıranın etkisi', yenili, yeni);
    assert.deepEqual([cizelge(y, '300'), cizelge(y, '200')], [['Z 8-9'], ['Y 8-9']]);
    const donuk = { ...satir, w: { ...(satir as Calisma)['w'] as object, dondurma: 8 } };
    assert.deepEqual(cizelge(await kos('Sıranın etkisi', donuk, { ...e, O3: '10:180' }), '300'), ['Z 15-16']);
  });

  test('5318 (Risk U1): yalnız başka emir uygulanınca bekleyen sıra ve makine değişikliği plana girmez', async () => {
    const z = { id: 'ORN-z', ne: 'Yeniden planla', ayrinti: '', kim: '', t: 1, isler: ['Z'], geri: [] };
    const yalnizZ = async (c: Calisma, e: Emirler) => {
      const r = await degerlendirmeYap({ calisma: { ...c, bekleyen: [...(c['bekleyen'] as object[]), z] }, kayit: kayit(e), kaynak: kaynak(), bugun: '2026-10-19', istek: { tur: 'plan-uygula', isler: ['Z'] } }, AN);
      const s = degerlendirmeSonucu.parse(r && !('hata' in r) ? r.sonuc : r);
      return s.tur === 'plan-uygula' ? { ops: s.plan['ops'] as Record<string, Is> } : assert.fail(s.tur);
    };
    const e = { ...UC, Z: '30:60' };
    assert.deepEqual(cizelge(await yalnizZ(tasi(planli(e), 'O3.10', ['O3.10']), e)), ['O1 8-10', 'O2 10-12', 'O3 12-14']);
    const iki = { P1: '11:120', P2: '11:120', P3: '11:120', Z: '30:60' }, c = planli(iki), once = c['plan'] as Sonuc;
    const s = await yalnizZ(tasi(c, 'P1.10', ['P1.10'], once.ops['P1.10']!.m === '110' ? '111' : '110'), iki);
    for (const m of ['110', '111']) assert.deepEqual(cizelge(s, m), cizelge(once, m), m);
  });

  test('T20: iki listede duran iş motorda da ilk listesinin makinesindedir', async () => {
    const e = { O1: '11:120', O2: '11:120' }, c = planli(e, { istSira: { 110: ['O1.10'], 111: ['O1.10', 'O2.10'] } });
    for (const yol of YOLLAR) { const s = await kos(yol, c, e); assert.deepEqual([s.ops['O1.10']!.m, s.ops['O2.10']!.m, siraUyarilari(s)], ['110', '111', []], yol); }
  });

  test('T2: kayan işin başka makinedeki sonraki adımı da kayar', async () => {
    const e = { O1: '10:120 20:60', O2: '10:120 20:60', O3: '10:120', Z: '30:120 20:60' };
    const t = tasi(planli(e), 'O3.10', ['O3.10']), k = kaydet(t, await kos('Sıranın etkisi', t, e)), uzun = { ...e, O3: '10:240' };
    const satir = { ...k, bekleyen: [{ id: 'ORN-u', ne: 'Adım uzadı', ayrinti: '', kim: '', t: 1, isler: ['O3'], geri: [] }] };
    for (const yol of YOLLAR) {
      const s = await kos(yol, satir, uzun);
      assert.deepEqual(cizelge(s), ['O3 8-12', 'O1 12-14', 'O2 14-16'], yol);
      assert.deepEqual(cizelge(s, '200').filter((x) => !x.startsWith('Z')), ['O1 14-15', 'O2 16-17'], yol);
    }
  });

  test('T4: başka makineye bırakılan iş orada kalır, eski makine boş kalsa bile dönmez', async () => {
    const e = { O1: '11:120', O2: '11:120', O3: '11:120' };
    const sira = ['O1.10', 'O2.10', 'O3.10'];
    // A2'de zaten ilk duran iş için komut yazmaz; sonraki taşımada önündeki iş olarak listeye girer.
    const hepsiA2 = sira.reduce((x, isId, i) => { const r = istasyonSiraUygula(x, { tezgah: '111', isId, sira: sira.slice(0, i + 1) }, KISI); return 'hata' in r ? assert.fail(JSON.stringify(r)) : r.deger; }, planli(e));
    assert.deepEqual(istSira(hepsiA2), { 111: sira });
    for (const yol of YOLLAR) {
      const s = await kos(yol, hepsiA2, e);
      assert.deepEqual(cizelge(s, '111'), ['O1 8-10', 'O2 10-12', 'O3 12-14'], yol);
      assert.deepEqual(cizelge(s, '110'), [], yol);
    }
  });

  test('T5: istasyon sırası olan makinede emir sırası geri kalır, olmayanda geçerlidir; emir sırası uyarısı çıkmaz', async () => {
    const e = { O1: '10:120', O2: '10:120', O3: '10:120', P1: '30:120', P2: '30:120' };
    const c = planli(e, { sira: ['O2', 'P2', 'O1', 'O3', 'P1'] });
    const t = tasi(kaydet(c, await kos('Baştan kur', c, e)), 'O3.10', ['O3.10', 'O1.10']);
    for (const yol of YOLLAR) {
      const s = await kos(yol, t, e);
      assert.deepEqual(cizelge(s), ['O3 8-10', 'O1 10-12', 'O2 12-14'], yol);
      assert.deepEqual(cizelge(s, '300'), ['P2 8-10', 'P1 10-12'], yol);
      assert.deepEqual(siraUyarilari(s), [], yol);
    }
  });

  const ORNEKLER: { ad: string; e: Emirler; beklenen: string[] }[] = [
    { ad: 'kısa işler boşluğa girer', e: { O1: '10:120', O2: '10:120', F }, beklenen: ['O1 8-10', 'O2 10-12', 'F 12-13'] },
    { ad: 'sığmayan iş arkaya kalır', e: { O1: '10:300', O2: '10:120', F }, beklenen: ['O2 8-10', 'F 12-13', 'O1 13-18'] },
    { ad: 'sığan yoksa makine bekler', e: { O1: '10:300', F }, beklenen: ['F 12-13', 'O1 13-18'] },
    { ad: 'tam sığan girer', e: { O1: '10:240', O2: '10:120', F }, beklenen: ['O1 8-12', 'F 12-13', 'O2 13-15'] },
    { ad: 'vardiya sonunu aşan girmez', e: { O1: '10:840', F: '20:780 10:60' }, beklenen: ['F 33-34', 'O1 34-60'] },
  ];
  test('T6, T7a, T7b: öndeki iş geç hazırsa arkadaki yalnız sığıyorsa araya girer; üç yolda ve ilgisiz işle aynı', async () => {
    for (const o of ORNEKLER) for (const z of [null, '30:30', '30:480']) for (const yol of YOLLAR) {
      const e: Emirler = z === null ? o.e : { ...o.e, Z: z };
      assert.deepEqual(cizelge(await kos(yol, tasi(planli(e), 'F.20', ['F.20']), e)), o.beklenen, `${o.ad} ${String(z)} ${yol}`);
    }
  });

  test('T6 uyarısı: beklenen işin öncülünü ve araya giren işi yazar', async () => {
    const e = { O1: '10:300', O2: '10:120', F };
    for (const yol of YOLLAR) {
      const l = siraUyarilari(await kos(yol, tasi(planli(e), 'F.20', ['F.20', 'O1.10']), e));
      assert.equal(l.length, 3, JSON.stringify(l));
      assert.match(l[0]!, /^F\.20: istasyonda elle verilen sırada tutulamadı; öncülü F\.10 .* bitiyor$/);
      assert.equal(l[1], 'O1.10: istasyonda elle verilen sırada tutulamadı; F.20 işinden önceki boşluğa sığmıyor, O2.10 sığdı');
      assert.match(l[2]!, /^T1: elle verilen sıra için F\.20 işini 2 sa boş bekliyor; öncülü F\.10 /);
    }
  });

  test('T7d: arama gecikmeyi düşürecek olsa da istasyon sırasını ve makineyi bozmaz; "Planı iyileştir" de', async () => {
    const e = { ACIL: '10:600', O2: '10:120', F }, beklenen = ['O2 8-10', 'F 12-13', 'ACIL 13-35'];
    const t = tasi(planli(e, { sure: 6 }), 'F.20', ['F.20']);
    assert.equal(cizelge(await kos('Planı kur', planli(e, { sure: 6 }), e))[0], 'ACIL 8-18', 'sırasız planda önce acil iş');
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, t, e)), beklenen, yol);
    const k = kaydet(t, await kos('Baştan kur', t, e));
    const r = await degerlendirmeYap({ calisma: k, kayit: kayit(e), kaynak: kaynak(), bugun: '2026-10-19', istek: { tur: 'plan-iyilestir' } }, AN);
    assert.ok(r && !('hata' in r), JSON.stringify(r));
    const s = degerlendirmeSonucu.parse(r.sonuc);
    if (s.tur !== 'plan-iyilestir') return assert.fail(s.tur);
    if (s.plan !== null) assert.deepEqual(cizelge(s.plan as unknown as Sonuc), beklenen);
  });

  test('T9: sıradaki iş başlayınca ötekilerin sırası değişmez', async () => {
    const t = tasi(planli(UC), 'O2.10', ['O3.10', 'O1.10', 'O2.10']);
    const k = kaydet(t, await kos('Sıranın etkisi', t, UC));
    // Saat 09:00: O3 08:00'de başladı, sürüyor.
    const an = AN + 3_600_000, b = { ...k, gercek: { 'O3.10': { m: '100', S: 8, sunucu: 1 } }, bekleyen: [{ id: 'ORN-b', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 1, isler: ['*'], geri: [], kilitsiz: true }] };
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, b, UC, [], an)).map((x) => x.split(' ')[0]), ['O3', 'O1', 'O2'], yol);
  });

  test('T11: sıra kaldırılınca plan sırasız planla aynıdır; boş ve bozuk kayıt da', async () => {
    const e = { O1: '10:300', O2: '10:120', F }, c = planli(e);
    const r = istasyonSiraKaldirUygula(tasi(c, 'F.20', ['F.20']), { tezgahlar: ['100'] }, KISI);
    assert.ok(!('hata' in r) && r.degisti); assert.equal(istSira(r.deger), undefined);
    const sirasiz = await kos('Planı kur', c, e);
    assert.deepEqual((await kos('Planı kur', r.deger, e)).ops, sirasiz.ops);
    for (const x of [{}, [], 'x', { 100: 'x' }, { 100: [3, null, 'constructor', 'YOK.10'] }, { constructor: ['F.20'], 999: ['O1.10'] }]) {
      assert.deepEqual((await kos('Planı kur', { ...c, w: { ...(c['w'] as object), istSira: x } }, e)).ops, sirasiz.ops, JSON.stringify(x));
    }
  });

  test('T15: listedeki iş kilitlenirse kilit geçer; ötekiler onun üstüne binmez', async () => {
    const t = tasi(planli(UC), 'O3.10', ['O3.10', 'O1.10']);
    const c = { ...t, locks: { 'O3.10': { m: '100', S: 11 } } };
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, c, UC)), ['O1 8-10', 'O3 11-13', 'O2 13-15'], yol);
  });

  test('T17: makine kapanınca iş kuralla öteki makineye gider, plansız kalmaz, uyarı yazar; açılınca yerine döner', async () => {
    const e = { O1: '11:120', O2: '11:120', O3: '11:120' }, c = planli(e);
    const t = tasi(c, 'O3.10', ['O3.10'], '111');
    for (const yol of YOLLAR) {
      const s = await kos(yol, t, e, ['111']);
      assert.deepEqual([s.fail, s.ops['O3.10']!.m], [[], '110'], yol);
      assert.ok(siraUyarilari(s).some((x) => /^O3\.10: .* için elle verilen sırası uygulanmadı; tezgâh bu adıma artık uygun değil, iş A1 tezgâhında$/.test(x)), JSON.stringify(s.warn));
      assert.equal(cizelge(await kos(yol, kaydet(t, s), e), '111')[0], 'O3 8-10', yol);
    }
  });
});

// Motorun kendi girdisiyle: rota içi sıra, düğüm, öncülün kendi listesi, kural ve öne alma.
type Kayit = Record<string, unknown>;
interface Plan { ops: Record<string, Is>; fail: string[] }
interface Ic { W0: Kayit; stHazirla: (st: unknown) => Kayit; schedule: (st: unknown, kip: string, taban: unknown, o?: Kayit) => Plan; evaluate: (p: Plan, st: Kayit, ref: null) => { warn: Uyari[] } }
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, schedule, evaluate })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const op = (k: string, m: string | string[], dk: number, ek: Kayit = {}) => ({ k, ad: `OP ${k}`, tezgahlar: [m].flat().map((id) => ({ id, cevrim: dk, ayar: 0 })), ...ek });
const sonra = (p: string): Kayit => ({ bag: [[p, 'b']] });
function durum(m: Ic, urunler: Record<string, unknown[]>, liste: Record<string, string[]>, ek: Kayit = {}, w: Kayit = {}, sip: Record<string, Kayit> = {}) {
  return m.stHazirla({
    D: {
      meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '20:00' }], calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])),
      tezgahlar: ['T', 'T2'].map((id) => ({ id, grup: id, opOran: 0 })), personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['T'], ayar: true }, { id: 'P2', vardiya: 'V1', gruplar: ['T'], ayar: true }],
      malzemeler: [], urunler: Object.entries(urunler).map(([id, rota]) => ({ id, rota })),
      siparisler: Object.keys(urunler).map((id, i) => ({ id, urun: id, adet: 1, termin: `2026-01-${String(12 + i)} 16:00`, ...sip[id] })),
    },
    now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, siraKur: 1, sira: {},
    istYer: Object.fromEntries(Object.entries(liste).flatMap(([t, l]) => l.map((id, n) => [id, { m: t, n }]))), ...ek, w: { ...m.W0, tampon: false, mat: 'sert', dondurma: 0, ...w },
  });
}
const hat = (p: Plan, m = 'T') => Object.entries(p.ops).filter(([, r]) => r.m === m).sort((a, b) => a[1].S - b[1].S).map(([id, r]) => `${id} ${String(yuvarla(r.S))}-${String(yuvarla(r.C))}`);
function ikiKip(m: Ic, u: Record<string, unknown[]>, liste: Record<string, string[]>, ek: Kayit = {}): Plan[] {
  const taban = m.schedule(durum(m, u, {}, ek), 'dagit', null);
  return [m.schedule(durum(m, u, liste, ek), 'dagit', null), m.schedule(durum(m, u, liste, ek), 'sabit', taban, { liste: true })];
}

describe('4818: motorun yerleştirme sırası', () => {
  test('aynı emrin aynı makinedeki iki işi ve aradaki başka iş listedeki sırayla dizilir; uyarı yok', () => {
    const m = motor(), u = { A: [op('10', 'T', 60), op('20', 'T', 60, sonra('10'))], B: [op('10', 'T', 60)] };
    for (const l of [['A.10', 'B.10', 'A.20'], ['B.10', 'A.10', 'A.20'], ['A.10', 'A.20', 'B.10']]) for (const p of ikiKip(m, u, { T: l })) {
      assert.deepEqual(hat(p).map((x) => x.split(' ')[0]), l);
      const st = durum(m, u, { T: l });
      assert.deepEqual([...m.evaluate(p, st, null).warn].filter((x) => x.t === 'sira'), []);
    }
  });

  test('öndeki işin öncülü başka makinede kendi listesindeki yerini bekler; arkadaki iş öndekini yine geciktirmez', () => {
    // A.20 T'de ilk; öncülü A.10, T2'nin listesinde ikincidir (C'den sonra). B 6 saat: A.20 hazır olana dek (12:00) sığmaz.
    const u = { A: [op('10', 'T2', 120), op('20', 'T', 60, sonra('10'))], C: [op('10', 'T2', 120)], B: [op('10', 'T', 360)] };
    for (const p of ikiKip(motor(), u, { T: ['A.20', 'B.10'], T2: ['C.10', 'A.10'] })) {
      assert.deepEqual(hat(p, 'T2'), ['C.10 8-10', 'A.10 10-12']);
      assert.deepEqual(hat(p), ['A.20 12-13', 'B.10 13-19']);
    }
  });

  test('listede olmayan öncül, kendi makinesinin listesindekileri geciktirmez', () => {
    const u = { A: [op('10', 'T2', 120), op('20', 'T', 60, sonra('10'))], C: [op('10', 'T2', 120)], D: [op('10', 'T2', 120)] };
    for (const p of ikiKip(motor(), u, { T: ['A.20'], T2: ['C.10', 'D.10'] })) assert.deepEqual([hat(p, 'T2'), hat(p)], [['C.10 8-10', 'D.10 10-12', 'A.10 12-14'], ['A.20 14-15']]);
  });

  test('birbirini bekleyen iki liste kilitlenmez: bütün işler yerleşir, bozulan yer uyarı alır', () => {
    // T: A.20 önce, B.10 sonra; T2: B.20 önce, A.10 sonra. İkisi birden tutulamaz.
    const m = motor(), u = { A: [op('10', 'T2', 60), op('20', 'T', 60, sonra('10'))], B: [op('10', 'T', 60), op('20', 'T2', 60, sonra('10'))] };
    const l = { T: ['A.20', 'B.10'], T2: ['B.20', 'A.10'] };
    for (const p of ikiKip(m, u, l)) {
      assert.deepEqual([[...p.fail], Object.keys(p.ops).length], [[], 4]);
      assert.ok(p.ops['A.20']!.S >= p.ops['A.10']!.C - 1e-6 && p.ops['B.20']!.S >= p.ops['B.10']!.C - 1e-6);
      assert.ok(m.evaluate(p, durum(m, u, l), null).warn.some((x) => x.t === 'sira'));
    }
  });

  test('T17: makinede çalışma saati bulunamazsa iş plansız kalmaz, kuralla öteki makineye gider ve uyarı yazar', () => {
    const m = motor(), u = { O1: [op('10', ['T', 'T2'], 60)], O2: [op('10', ['T', 'T2'], 60)] };
    const ek = { down: [{ m: 'T2', a: 0, b: 100_000 }] };
    const st = durum(m, u, { T2: ['O2.10'] }, ek), p = m.schedule(st, 'dagit', null);
    assert.deepEqual([[...p.fail], p.ops['O2.10']!.m], [[], 'T']);
    assert.ok(m.evaluate(p, st, null).warn.some((x) => x.t === 'sira' && x.txt === 'O2.10: T2 için elle verilen sırası uygulanmadı; tezgâhta çalışma saati bulunamadı, iş T tezgâhında'), JSON.stringify(m.evaluate(p, st, null).warn));
  });

  test('T4: sonraki adımı elle kilitli iş "Planı kur"da da bırakıldığı makinede kalır; oraya yetişmiyorsa nedenini yazar', async () => {
    // O1.10 A2'ye bırakıldı, O1.20 frezede elle kilitli; A2 boş, kilide yetişir.
    const e = { O1: '11:120 20:60', O2: '11:60' }, c = tasi(planli(e), 'O1.10', ['O1.10'], '111');
    const kilitli = { ...c, locks: { 'O1.20': { m: '200', S: 14 } } };
    for (const yol of YOLLAR) {
      const s = await kos(yol, kilitli, e);
      assert.deepEqual([s.ops['O1.10']!.m, s.ops['O1.20']!.S, siraUyarilari(s)], ['111', 14, []], yol);
    }
    // Kilitli olmayan ikinci ardılı için öne çekilirken de makinesi değişmez.
    const m = motor(), cat = { O1: [op('10', ['T', 'T2'], 120), op('20', 'T', 60, { bag: [['10', 'b']] }), op('30', 'T2', 60, { bag: [['10', 'b']] })] };
    const on = m.schedule(durum(m, cat, { T2: ['O1.10'] }, { locks: { 'O1.20': { m: 'T', S: 16 } } }), 'dagit', null);
    assert.deepEqual([on.ops['O1.10']!.m, on.ops['O1.10']!.S], ['T2', 8]);
    // T2 15:00'e dek kapalı: iş 16:00'daki kilide orada yetişmez, öteki makineye gider.
    const u = { O1: [op('10', ['T', 'T2'], 120), op('20', 'T', 60, { bag: [['10', 'b']] })] };
    const st = durum(m, u, { T2: ['O1.10'] }, { locks: { 'O1.20': { m: 'T', S: 16 } }, down: [{ m: 'T2', a: 0, b: 15 }] }), p = m.schedule(st, 'dagit', null);
    assert.deepEqual([p.ops['O1.10']!.m, p.ops['O1.20']!.S], ['T', 16]);
    assert.deepEqual([...m.evaluate(p, st, null).warn].filter((x) => x.t === 'sira').map((x) => x.txt), ['O1.10: T2 için elle verilen sırası uygulanmadı; orada kilitli O1.20 işine yetişmiyor, iş T tezgâhında']);
  });

  test('T18: istasyon sırası kurallardan, acil öne almadan ve gürültüden önce gelir', () => {
    const m = motor(), u = { O1: [op('10', 'T', 60)], O2: [op('10', 'T', 60)], O3: [op('10', 'T', 60)] };
    for (const rule of ['atcs', 'oncelik', 'edd', 'cr', 'spt', 'fifo']) {
      const p = m.schedule(durum(m, u, { T: ['O3.10', 'O2.10'] }, { boost: { O1: 1 } }, { rule }, { O1: { oncelik: 5, termin: '2026-01-05 10:00' } }), 'dagit', null, { noise: 1, boostOps: { 'O1.10': 1 } });
      assert.deepEqual(hat(p), ['O3.10 8-9', 'O2.10 9-10', 'O1.10 10-11'], rule);
    }
  });

  test('T19: geri yönlü emir listede yerini tutar ya da neden tutamadığını yazar', () => {
    const m = motor(), u = { O1: [op('10', 'T', 120)], O2: [op('10', 'T', 120)] };
    const st = durum(m, u, { T: ['O2.10', 'O1.10'] }, {}, {}, { O2: { yon: 'geri' } }), p = m.schedule(st, 'dagit', null);
    const l = m.evaluate(p, st, null).warn.filter((x) => x.t === 'sira');
    assert.ok(p.ops['O2.10']!.S < p.ops['O1.10']!.S || l.some((x) => /^O2\.10: istasyonda elle verilen sırada tutulamadı; emir .* öncesi başlayamıyor/.test(x.txt)), JSON.stringify([hat(p), l]));
    assert.equal(p.fail.length, 0);
  });
});
