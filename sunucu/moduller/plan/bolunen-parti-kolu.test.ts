import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import { olayEkle, type KomutSonucu } from './atolye-komutlari-kurallar.ts';
import { durusUygula, yenidenPlanlaUygula } from './taslak-kurallar.ts';
import { kolYerleri } from '../../../istemci/src/moduller/plan/planlama/tipler.ts';

// 3512: adım ortasından bölünen parti (kol) rotanın yalnız kendi adımlarını işler; ayrıldığı yerden önceki adımı üst emir partinin adediyle
// birlikte yapar, parti katıldığı adımda üst emre döner. Emirler kaynak okumasındaki biçimdedir (Reçete ve Rota emirleriCevir: parentId,
// kol { n, m }, adimAdetleri "emir no|OP"); veriler uydurmadır.

const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
// 10. adım ham malzeme tüketir (parça başına 2 kg).
const adim = (seq: number, st: string, cycle: number, setup: number) => ({ id: `51-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId: st, setup, cycle, alts: [], altTimes: {}, ins: seq === 10 ? [{ itemId: '90', qty: 2 }] : [] });
// Üç adım: 10 frezede, 20 tornada, 30 frezede.
const kayit = (adimlar = [adim(10, '20', 60, 0), adim(20, '10', 60, 0), adim(30, '20', 60, 0)]) => ({
  version: 7, savedAt: 9,
  items: [{ id: '51', code: 'MM-2', name: 'Ornek burc', type: 'mamul' }, { id: '90', code: 'HM-1', name: 'Ornek cubuk', type: 'ham', unit: 'kg' }],
  opdefs: [{ id: '13', name: 'Tornalama' }],
  machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', plan: tezgah('100', '10') }, { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', plan: tezgah('200', '20') }],
  routes: { 51: { base: null, steps: adimlar } },
  orders: [],
});
type Kol = { n: number; m: number } | null;
type Emir = { id: string; no: string; itemId: string; qty: number; start: string; due: string; priority: number; status: string; note: string; parentId: string | null; kol: Kol };
const emir = (id: string, qty: number, parentId: string | null = null, kol: Kol = null): Emir =>
  ({ id, no: `E-${id}`, itemId: '51', qty, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest', note: '', parentId, kol });
interface Ek { yavasFreze?: boolean; opStatus?: Record<string, string>; adimAdetleri?: Record<string, number>; w?: Record<string, unknown>; locks?: Record<string, { m: string; S: number }>; kayit?: ReturnType<typeof kayit>; acikSiparisler?: { kod: string; miktar: number; tarih: string; siparisNo: string }[] }
const kaynak = (orders: Emir[], ek: Ek) => ({
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }, { id: '20', code: 'FRZ', name: 'Freze', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
    machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true },
      ...(ek.yavasFreze ? [{ id: '201', code: 'F0', name: 'Freze 0', stationId: '20', status: 'aktif', aktif: true }] : []),
      { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', status: 'aktif', aktif: true }],
    people: [], cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    emirler: { orders, opStatus: ek.opStatus ?? {}, opProg: {} },
    adimAdetleri: ek.adimAdetleri ?? {},
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, ...(ek.acikSiparisler ? { acikSiparisler: ek.acikSiparisler } : {}) },
});
const calismaKur = (w: Record<string, unknown> = {}, locks: Record<string, unknown> = {}): Record<string, unknown> => ({
  surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4, ...w },
  param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
});
interface Is { m: string; S: number; C: number; run: number }
interface Sonuc {
  ops: Record<string, Is>; isler: string[]; adimBekle: Record<string, { kadar: number }>;
  // Motorun gördüğü: plandaki emirler, biten adımlar, kolun işlemediği adımlar, emir başına ayrılan malzeme ve siparişi verilmemiş eksik (kg).
  emirler: string[]; bitti: string[]; kolDisi: Record<string, number>; malzeme: Record<string, number>; eksik: number;
  // Ölçüm (değerlendirme hesabı) için: birleşmiş çalışma ve sayfanın kaydettiği biçimin en azıyla plan.
  S: Record<string, unknown>; plan: Record<string, unknown>;
}
function kur(orders: Emir[], ek: Ek = {}): Sonuc {
  const k = kaynak(orders, ek), kyt = ek.kayit ?? kayit();
  let S = calismaKur(ek.w, ek.locks);
  let g = planGirdisi({ calisma: S, kayit: kyt, kaynak: k, bugun: '2026-10-19' });
  for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: kyt, kaynak: k, bugun: '2026-10-19' }); }
  assert.ok(g && g.S['dataVer'] === S['dataVer'], 'birleşme kararlı');
  const st = g.st as unknown as { adimBekle?: unknown; bitti?: Record<string, unknown>; kolDisi?: Record<string, number>; D: { siparisler: { id: string }[]; satinalma?: { tm?: string; miktar: number }[] } };
  const eksik = (st.D.satinalma ?? []).filter((x) => x.tm === 'siparis-yok').reduce((t, x) => t + x.miktar, 0);
  const emirler = st.D.siparisler.map((x) => x.id).sort();
  const cx = motorYukle().compile(g.st) as unknown as { mat: { res: Record<string, { det: { need: number }[] }> } };
  const malzeme = Object.fromEntries(Object.entries(cx.mat.res).map(([j, r]) => [j, r.det.reduce((t, d) => t + d.need, 0)]));
  const m = motorYukle(), p = m.schedule(g.st, 'dagit', null);
  const e = m.evaluate(p, g.st, null, false) as { J: Record<string, { C: number; T: number }> };
  const yerlesmeyen = p.fail ?? [];
  assert.equal(yerlesmeyen.length, 0, `bütün adımlar yerleşti: ${yerlesmeyen.join(', ')}`);
  const ops = p.ops as unknown as Record<string, Is>;
  return {
    ops, isler: Object.keys(ops).sort(), adimBekle: JSON.parse(JSON.stringify(st.adimBekle ?? {})) as Record<string, { kadar: number }>,
    emirler, bitti: Object.keys(st.bitti ?? {}).sort(), kolDisi: JSON.parse(JSON.stringify(st.kolDisi ?? {})) as Record<string, number>, malzeme, eksik,
    S: g.S, plan: { ops, fail: [], J: Object.fromEntries(Object.entries(e.J).map(([id, x]) => [id, { C: x.C, T: x.T }])), dataVer: g.S['dataVer'] },
  };
}
// Üst emir 2 (9 adetten 6'sı kaldı), 2. adımdan bölünen parti 3 (3 adet). Üst emrin 1. adımı 9 adet işler (adimAdetleri).
const ust = emir('2', 6);
const ADET = { adimAdetleri: { 'E-2|10': 9 } };
// "Partiyi böl" ölçümü: kayıtlı planın üstünde emri partilere ayırıp yeniden dizer. Dönen: ölçümün planındaki işler.
async function bol(orders: Emir[], ek: Ek, siparisId: string, adetler: number[], an = '2026-10-19T05:00:00Z'): Promise<Record<string, Is>> {
  return (await bolPlani(orders, ek, siparisId, adetler, an))['ops'] as Record<string, Is>;
}
async function bolPlani(orders: Emir[], ek: Ek, siparisId: string, adetler: number[], an = '2026-10-19T05:00:00Z'): Promise<Record<string, unknown>> {
  const onceki = kur(orders, ek);
  const r = await degerlendirmeYap({ calisma: { ...onceki.S, plan: onceki.plan }, kayit: ek.kayit ?? kayit(), kaynak: kaynak(orders, ek), bugun: '2026-10-19',
    istek: { tur: 'parti-bolme', siparisId, dagitim: 'ayni', adetler } }, Date.parse(an));
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'parti-bolme' || !s.sonuc) return assert.fail(JSON.stringify(s));
  assert.deepEqual(s.sonuc.plan['fail'] ?? [], [], 'ölçümde bütün adımlar yerleşti');
  return s.sonuc.plan;
}

describe('adım ortasından bölünen parti (3512)', () => {
  test('KL-01: katılmayan kol yalnız ayrıldığı adımdan sonrasını işler; önceki adımı üst emir partinin adediyle yapar, parti onu bekler', () => {
    const r = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], ADET);
    assert.deepEqual(r.isler, ['2.10', '2.20', '2.30', '3.20', '3.30'], 'partinin 10. adımı planda yok');
    assert.equal(r.ops['2.10']!.run, 9, 'üst emrin 10. adımı 9 adet');
    assert.equal(r.ops['2.20']!.run, 6);
    assert.equal(r.ops['3.20']!.run, 3);
    assert.ok(r.ops['3.20']!.S >= r.ops['2.10']!.C - 1e-9, `parti üst emrin 10. adımını bekler: ${String(r.ops['3.20']!.S)} >= ${String(r.ops['2.10']!.C)}`);
  });

  test('KL-02: katılan kol katıldığı adımdan sonrasını da işlemez; üst emrin o adımı partinin son adımını bekler', () => {
    const r = kur([ust, emir('3', 3, '2', { n: 1, m: 3 })], { adimAdetleri: { 'E-2|10': 9, 'E-2|30': 9 } });
    assert.deepEqual(r.isler, ['2.10', '2.20', '2.30', '3.20']);
    assert.equal(r.ops['2.30']!.run, 9, 'katılma adımı 9 adet');
    assert.ok(r.ops['3.20']!.S >= r.ops['2.10']!.C - 1e-9, 'parti üst emrin 10. adımını bekler');
    assert.ok(r.ops['2.30']!.S >= r.ops['3.20']!.C - 1e-9, `katılma adımı partiyi bekler: ${String(r.ops['2.30']!.S)} >= ${String(r.ops['3.20']!.C)}`);
    assert.ok(r.ops['2.30']!.S >= r.ops['2.20']!.C - 1e-9, 'kendi önceki adımını da bekler');
  });

  test('KL-03: üst emrin önceki adımı bittiyse parti beklemez; ilk adımdan ayrılıp katılan kolun öncülü yoktur', () => {
    const biten = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { opStatus: { '2|root|1': 'tamam' } });
    assert.deepEqual(biten.isler, ['2.20', '2.30', '3.20', '3.30']);
    assert.equal(Math.min(biten.ops['2.20']!.S, biten.ops['3.20']!.S), 8, 'tornanın ilk işi sabah başlar');
    const bastan = kur([ust, emir('3', 3, '2', { n: 0, m: 2 })], { adimAdetleri: { 'E-2|20': 9, 'E-2|30': 9 } });
    assert.deepEqual(bastan.isler, ['2.10', '2.20', '2.30', '3.10']);
    assert.ok(bastan.ops['2.20']!.S >= bastan.ops['3.10']!.C - 1e-9, 'katılma adımı partiyi bekler');
  });

  test('KL-04: ilk adımdan bölünen tam rotalı parti ve rotaya uymayan aralık bütün rotasıyla dizilir', () => {
    assert.deepEqual(kur([ust, emir('3', 3, '2')]).isler, ['2.10', '2.20', '2.30', '3.10', '3.20', '3.30']);
    for (const kol of [{ n: 2, m: 3 }, { n: 1, m: 5 }, { n: 3, m: 4 }]) {
      assert.deepEqual(kur([ust, emir('3', 3, '2', kol)]).isler, ['2.10', '2.20', '2.30', '3.10', '3.20', '3.30'], JSON.stringify(kol));
    }
    assert.deepEqual(kur([ust, emir('3', 3, null, { n: 1, m: 4 })]).isler, ['2.10', '2.20', '2.30', '3.10', '3.20', '3.30'], 'üst emri olmayan emir kol değildir');
  });

  test('KL-05: kendi adımlarının hepsi biten kol plandan düşer; bir kısmı bittiyse kalanı dizilir', () => {
    const hepsi = kur([ust, emir('3', 3, '2', { n: 1, m: 3 })], { opStatus: { '3|root|2': 'tamam' } });
    assert.deepEqual(hepsi.isler, ['2.10', '2.20', '2.30']);
    assert.deepEqual(hepsi.emirler, ['2'], 'kendi adımı kalmayan kol plandaki emirlerden düşer');
    const kismi = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { opStatus: { '3|root|2': 'tamam' } });
    assert.deepEqual(kismi.isler, ['2.10', '2.20', '2.30', '3.30']);
  });

  test('KL-06: bağ yalnız ayrılma ve katılma adımındadır: parti üst emrin aynı sıradaki adımını, üst emrin ara adımı da partiyi beklemez', () => {
    // Üst emrin 20. adımı 104. saate (08:00, vardiya içi) kilitli: parti onu beklemeden, 10. adım biter bitmez başlar.
    const gecUst = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { ...ADET, locks: { '2.20': { m: '100', S: 104 } } });
    assert.equal(gecUst.ops['2.20']!.S, 104);
    assert.ok(gecUst.ops['3.20']!.S >= gecUst.ops['2.10']!.C - 1e-9 && gecUst.ops['3.20']!.C <= 104, `parti 20. adımı beklemez: ${String(gecUst.ops['3.20']!.S)}`);
    // Partinin 20. adımı 104. saate (08:00, vardiya içi) kilitli: üst emrin 20. adımı onu beklemez, katılma adımı (30) bekler.
    const gecParti = kur([ust, emir('3', 3, '2', { n: 1, m: 3 })], { adimAdetleri: { 'E-2|10': 9, 'E-2|30': 9 }, locks: { '3.20': { m: '100', S: 104 } } });
    assert.equal(gecParti.ops['3.20']!.S, 104);
    assert.ok(gecParti.ops['2.20']!.C <= 104, `üst emrin 20. adımı partiyi beklemez: ${String(gecParti.ops['2.20']!.S)}`);
    assert.ok(gecParti.ops['2.30']!.S >= gecParti.ops['3.20']!.C - 1e-9, 'katılma adımı bekler');
  });

  test('KZ-05 (3502): kilitli adımın öncülünü bölünen parti de bekliyorsa öncül kilide yaslanmaz, en erken yere konur; başka bekleyeni yoksa kilide yaslanır', () => {
    const kilit = { locks: { '2.20': { m: '100', S: 104 } } };
    // Parti (20. adımdan ayrılan kol) üst emrin 10. adımını bekler: o adım geç yapılırsa parti kilide kadar boşuna bekler.
    const partili = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { ...ADET, ...kilit }).ops;
    assert.equal(partili['2.20']!.S, 104);
    assert.deepEqual([partili['2.10']!.S, partili['2.10']!.C], [8, 33], 'öncül planın başında');
    assert.equal(partili['3.20']!.S, partili['2.10']!.C, 'parti öncül biter bitmez başlar');
    const neden = (r: Is | undefined): string => JSON.stringify((r as unknown as { why?: unknown }).why);
    assert.equal(neden(partili['2.10']), JSON.stringify({ t: 'kilit-oncul', r: '2.20', o: 1 }), 'öne çekilen öncülün nedeni ayrı');
    // Aynı emir partisiz: öncülü yalnız kilitli adım bekler. Kilitten önceki son iş gününe (80.-88. saat) yaslanır.
    const yalin = kur([ust], kilit).ops;
    assert.equal(yalin['2.20']!.S, 104);
    assert.ok(yalin['2.10']!.S >= 80 && yalin['2.10']!.C <= 88 + 1e-9, `öncül kilide yaslanır: ${String(yalin['2.10']!.S)}-${String(yalin['2.10']!.C)}`);
    assert.equal(neden(yalin['2.10']), JSON.stringify({ t: 'kilit-oncul', r: '2.20' }));
  });

  test('KZ-06 (3502): en erken yere konan öncül, en erken bitirdiği tezgâha konur', () => {
    // İkinci freze yarı hızda ve listede önde: iki tezgâh da boş, başlangıç aynı. Bitişe bakılmazsa öncül yavaş tezgâha düşer, parti daha geç başlar.
    const k = kayit();
    k.machines.splice(1, 0, { id: '201', code: 'F0', name: 'Freze 0', stationId: '20', plan: { ...tezgah('201', '20'), verim: 0.5 } });
    const r = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { ...ADET, yavasFreze: true, kayit: k, locks: { '2.20': { m: '100', S: 100 } } }).ops;
    assert.deepEqual([r['2.10']!.m, r['2.10']!.S, r['2.10']!.C], ['200', 8, 33]);
    assert.equal(r['3.20']!.S, 33);
  });

  test('KZ-07 (3502): öne çekilen öncülün kendi öncülü de onunla birlikte öne gelir', () => {
    // Parti 30. adımdan ayrılır: üst emrin 20. adımını hem kilitli 30. adım hem parti bekler. 20. adım öne gelebilsin diye 10. adım da öne gelir.
    const r = kur([ust, emir('3', 3, '2', { n: 2, m: 4 })], { adimAdetleri: { 'E-2|10': 9, 'E-2|20': 9 }, locks: { '2.30': { m: '200', S: 200 } } }).ops;
    assert.equal(r['2.30']!.S, 200);
    assert.deepEqual([r['2.10']!.S, r['2.10']!.C, r['2.20']!.S], [8, 33, 33]);
    assert.equal(r['3.30']!.S, r['2.20']!.C, 'parti 20. adım biter bitmez başlar');
    // Partisiz aynı emir: iki öncülü de yalnız zincir bekler, ikisi de kilide yaslı kalır (kilit ikinci haftanın salısında, öncüller o haftada).
    const yalin = kur([ust], { locks: { '2.30': { m: '200', S: 200 } } }).ops;
    assert.ok(yalin['2.20']!.S >= 176 && yalin['2.20']!.C <= 200 + 1e-9, `20. adım kilide yaslı: ${String(yalin['2.20']!.S)}`);
    assert.ok(yalin['2.10']!.S >= 104 && yalin['2.10']!.C <= yalin['2.20']!.S + 1e-9, `10. adım 20. adıma yaslı: ${String(yalin['2.10']!.S)}`);
  });

  test('KL-07: üst emrin beklemesi kolun yalnız kendi adımına geçer (3511)', () => {
    const r = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { ...ADET, w: { adimBekle: { '2.10': { kadar: 100, neden: 'malzeme' }, '2.20': { kadar: 200, neden: 'malzeme' } } } });
    assert.deepEqual(r.adimBekle, { '2.10': { kadar: 100 }, '2.20': { kadar: 200 }, '3.20': { kadar: 200 } }, 'partinin işlemediği 10. adıma bekleme yazılmaz');
    assert.ok(r.ops['3.20']!.S >= 200);
  });

  test('KL-08: kolun işlemediği adım bitmiş sayılmaz; malzeme payı üst emir o adımı bitirene dek ihtiyaçta kalır, sonra düşer', () => {
    const bekleyen = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], ADET);
    assert.deepEqual(bekleyen.bitti, [], 'partinin 10. adımı biten adım değil (maliyeti partiye yazılmaz)');
    assert.deepEqual(bekleyen.kolDisi, { '3.10': 1 });
    assert.deepEqual(bekleyen.malzeme, { 2: 12, 3: 6 }, 'üst emir 6 adet, parti 3 adet: toplam 9 adedin malzemesi');
    assert.equal(bekleyen.eksik, 18, 'siparişi verilmemiş eksik de 9 adet içindir');
    const biten = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { opStatus: { '2|root|1': 'tamam' } });
    assert.deepEqual(biten.bitti, ['2.10']);
    assert.deepEqual(biten.kolDisi, { '3.10': 2 });
    assert.deepEqual(biten.malzeme, { 2: 0, 3: 0 }, 'üst emir adımı bitirince partinin payı da tüketilmiştir');
    assert.equal(biten.eksik, 0);
    // Kaynak kolun işlemediği yere durum yazsa da o adım kolun biten adımı olmaz.
    const yabanci = kur([ust, emir('3', 3, '2', { n: 1, m: 4 })], { ...ADET, opStatus: { '3|root|1': 'tamam' } });
    assert.deepEqual([yabanci.bitti, yabanci.kolDisi, yabanci.isler], [[], { '3.10': 1 }, ['2.10', '2.20', '2.30', '3.20', '3.30']]);
    // Katılan kol: katıldığı adımdan sonrası da kol dışıdır.
    assert.deepEqual(kur([ust, emir('3', 3, '2', { n: 1, m: 3 })], { adimAdetleri: { 'E-2|10': 9, 'E-2|30': 9 } }).kolDisi, { '3.10': 1, '3.30': 1 });
  });

  test('KL-09: koldan bölünen kol: adımın sahibi o yeri kendi işleyen en yakın üst emirdir', () => {
    // 3 (20 ve 30), 2'den 2. adımda ayrıldı; 4 (yalnız 30), 3'ten 3. adımda ayrıldı. 4'ün 10. adımını 2, 20. adımını 3 yapar.
    const emirler = [ust, emir('3', 2, '2', { n: 1, m: 4 }), emir('4', 1, '3', { n: 2, m: 4 })];
    const r = kur(emirler, ADET);
    assert.deepEqual(r.isler, ['2.10', '2.20', '2.30', '3.20', '3.30', '4.30']);
    assert.ok(r.ops['4.30']!.S >= r.ops['3.20']!.C - 1e-9, `4, 3'ün 20. adımını bekler: ${String(r.ops['4.30']!.S)} >= ${String(r.ops['3.20']!.C)}`);
    assert.deepEqual(r.kolDisi, { '3.10': 1, '4.10': 1, '4.20': 1 });
    const biten = kur(emirler, { opStatus: { '2|root|1': 'tamam' } });
    assert.deepEqual(biten.kolDisi, { '3.10': 2, '4.10': 2, '4.20': 1 }, "4'ün 10. adımının sahibi 2'dir (3 o adımı işlemez)");
    assert.deepEqual(biten.malzeme, { 2: 0, 3: 0, 4: 0 });
  });

  test('KL-11: üst emir kapandıysa (bitti ya da iptal) kolun işlemediği adım yapılmış sayılır, malzeme payı düşer', () => {
    for (const status of ['tamam', 'iptal']) {
      const r = kur([{ ...ust, status }, emir('3', 3, '2', { n: 1, m: 4 })], ADET);
      assert.deepEqual([r.emirler, r.isler, r.kolDisi, r.malzeme, r.eksik], [['3'], ['3.20', '3.30'], { '3.10': 2 }, { 3: 0 }, 0], status);
    }
  });

  test('KL-12: katılma adımının sahibi de o yeri kendi işleyen en yakın üst emirdir', () => {
    // 3 (10 ve 20) 2'ye 3. adımda katılır; 4 (10 ve 20) 3'ten ayrıldı ve 3'e katılmaz: adımları 3'ün katılma yerinde biter (kaynak böyle
    // partiye { 0, 3 } verir). 30. adımı 3 işlemez: 4'ü bekleyecek olan 2'dir.
    const emirler = [ust, emir('3', 1, '2', { n: 0, m: 3 }), emir('4', 3, '3', { n: 0, m: 3 })];
    const r = kur(emirler, { adimAdetleri: { 'E-2|30': 10 }, w: { adimBekle: { '4.20': { kadar: 200, neden: 'malzeme' } } } });
    assert.deepEqual(r.isler, ['2.10', '2.20', '2.30', '3.10', '3.20', '4.10', '4.20']);
    assert.deepEqual(r.kolDisi, { '3.30': 1, '4.30': 1 });
    assert.ok(r.ops['4.20']!.S >= 200 && r.ops['2.30']!.S >= r.ops['4.20']!.C - 1e-9, `2'nin 30. adımı 4'ün son adımını bekler: ${String(r.ops['2.30']!.S)} >= ${String(r.ops['4.20']!.C)}`);
  });

  test('KL-10: motor ile Kokpit\'in kendi hesabı kolun adımlarını aynı kuralla seçer', () => {
    // Kural iki yerde yazılıdır (motor girdisi ve istemci tipler.ts); biri değişip öbürü kalırsa Kokpit partiyi motordan farklı gösterir.
    const adimlar = [adim(10, '20', 60, 0), adim(20, '10', 60, 0), adim(30, '20', 60, 0)];
    const araliklar: Kol[] = [{ n: 1.5, m: 4 }, { n: 1, m: 3.5 }];
    for (let n = -1; n <= 4; n++) for (let m = 0; m <= 6; m++) araliklar.push({ n, m });
    for (const sayi of [2, 3]) for (const kol of araliklar) for (const ustId of ['2', null]) {
      const parti = emir('3', 3, ustId, kol), rota = adimlar.slice(0, sayi);
      const motor = kur([ust, parti], { kayit: kayit(rota) }).isler.filter((x) => x.startsWith('3.'));
      const yer = kolYerleri([ust, parti]).get('3');
      const istemci = rota.filter((_, i) => !yer || yer(i + 1, sayi)).map((a) => `3.${String(a.seq)}`);
      assert.deepEqual(motor, istemci, `kol ${JSON.stringify(kol)}, ${String(sayi)} adım, üst ${String(ustId)}`);
    }
  });
});

describe('"Partiyi böl" ölçümü biten ve kol dışı adımı partilere taşır (3514)', () => {
  test('PB-01: biten adım ölçümde yeniden planlanmaz', async () => {
    const ops = await bol([emir('2', 6)], { opStatus: { '2|root|1': 'tamam' } }, '2', [4, 2]);
    assert.deepEqual(Object.keys(ops).sort(), ['2/1.20', '2/1.30', '2/2.20', '2/2.30']);
  });

  test('PB-02: bölünen kol ölçümde de yalnız kendi adımlarıyla dizilir; partileri üst emrin önceki adımını bekler', async () => {
    const ops = await bol([ust, emir('3', 3, '2', { n: 1, m: 4 })], ADET, '3', [2, 1]);
    assert.deepEqual(Object.keys(ops).sort(), ['2.10', '2.20', '2.30', '3/1.20', '3/1.30', '3/2.20', '3/2.30']);
    for (const p of ['3/1.20', '3/2.20']) assert.ok(ops[p]!.S >= ops['2.10']!.C - 1e-9, `${p} üst emrin 10. adımını bekler: ${String(ops[p]!.S)} >= ${String(ops['2.10']!.C)}`);
  });

  test('PB-03: bölünen üst emrin partileri de kolun adımlarına bağlıdır', async () => {
    // Katılan kol (yalnız 20): üst emrin 30. adımı kolu bekler. Üst emir ölçümde bölününce iki partinin 30. adımı da bekler.
    const ops = await bol([ust, emir('3', 3, '2', { n: 1, m: 3 })], { adimAdetleri: { 'E-2|10': 9, 'E-2|30': 9 } }, '2', [4, 2]);
    assert.deepEqual(Object.keys(ops).sort(), ['2/1.10', '2/1.20', '2/1.30', '2/2.10', '2/2.20', '2/2.30', '3.20']);
    for (const p of ['2/1.30', '2/2.30']) assert.ok(ops[p]!.S >= ops['3.20']!.C - 1e-9, `${p} kolun son adımını bekler`);
    assert.ok(ops['3.20']!.S >= Math.max(ops['2/1.10']!.C, ops['2/2.10']!.C) - 1e-9, 'kol iki partinin 10. adımını da bekler');
  });

  test('PB-04: üst emrin beklemesi ölçümde bölünen partinin partilerinde de geçerlidir (3511)', async () => {
    const KADAR = 200;
    const w = { adimBekle: { '2.20': { kadar: KADAR, neden: 'malzeme', an: 1 } } };
    const ops = await bol([ust, emir('3', 3, '2')], { w }, '3', [2, 1]);
    for (const p of ['3/1.20', '3/2.20']) assert.ok(ops[p]!.S >= KADAR, `${p}: ${String(ops[p]!.S)} >= ${String(KADAR)}`);
    assert.ok(ops['3/1.10']!.S < KADAR, 'beklemesi olmayan adım yerinde');
  });

  test('PB-05: adımın emrin adedinden farklı adedi ilk partide kalır', async () => {
    const sure = (ops: Record<string, Is>, k: string): number[] => [ops[`2/1.${k}`]!.run, ops[`2/2.${k}`]!.run];
    // Üst emir (6 adet) 10. adımı kolun 3 adediyle birlikte, 9 adet işler: ölçümde 7 + 2.
    const kollu = await bol([ust, emir('3', 3, '2', { n: 1, m: 4 })], ADET, '2', [4, 2]);
    assert.deepEqual([sure(kollu, '10'), sure(kollu, '20'), sure(kollu, '30')], [[7, 2], [4, 2], [4, 2]]);
    // Hurdası düşülmüş adım (6 yerine 5 adet): 3 + 2. Başka emrin adım adedi partilere karışmaz.
    const hurdali = await bol([emir('2', 6), emir('4', 6)], { adimAdetleri: { 'E-2|20': 5, 'E-4|30': 8 } }, '2', [4, 2]);
    assert.deepEqual([sure(hurdali, '10'), sure(hurdali, '20'), sure(hurdali, '30'), hurdali['4.30']!.run], [[4, 2], [3, 2], [4, 2], 8]);
    // Fark ilk partiye adet bırakmıyorsa taşınmaz.
    const azalan = await bol([emir('2', 6)], { adimAdetleri: { 'E-2|20': 2 } }, '2', [4, 2]);
    assert.deepEqual(sure(azalan, '20'), [4, 2]);
  });

  test('PB-06: biten adımın malzemesi ölçümde partilerle yeniden ihtiyaca girmez; başka emir malzemesini gelişinden önce almaz', async () => {
    // Emir 2'nin 10. adımı bitti, malzemesi tüketildi. Emir 4'ün 12 kg'ı 22.10 08:00'de (80. saat) gelecek açık siparişte.
    const emirler = [emir('2', 6), emir('4', 6)];
    const ek = { opStatus: { '2|root|1': 'tamam' }, acikSiparisler: [{ kod: '90', miktar: 12, tarih: '2026-10-22', siparisNo: 'SA-ORN-1' }] };
    const onceki = kur(emirler, ek);
    assert.deepEqual([onceki.ops['4.10']!.S, onceki.eksik], [80, 0]);
    const ops = await bol(emirler, ek, '2', [4, 2]);
    assert.equal(ops['4.10']!.S, 80, 'ölçüm emir 4\'ü malzemesi gelmeden başlatmaz');
  });
});

describe('"Partiyi böl" ölçümü plana göre süren adımı ilk partinin adediyle sürdürür (3518)', () => {
  // Plan 10. adımı 08:00-14:00'e (8.-14. saat) yazdı; gerçekleşen kaydı yok. Ölçüm 09:00'da (06:00Z) yapılır: adım plana göre sürüyor sayılır.
  const SONRA = '2026-10-19T06:00:00Z';
  const yer = (ops: Record<string, Is>): Record<string, (string | number)[]> => Object.fromEntries(Object.entries(ops).map(([id, r]) => [id, [r.m, r.S, r.C, r.run]]));

  test('PB-07: ölçüm anı adımın plandaki başlangıcından sonraysa sonuç başlangıç anındaki ölçümle aynıdır', async () => {
    const basta = await bol([emir('2', 6)], {}, '2', [4, 2]);
    const sonra = await bol([emir('2', 6)], {}, '2', [4, 2], SONRA);
    assert.deepEqual([yer(sonra)['2/1.10'], yer(sonra)['2/2.10']], [['200', 8, 12, 4], ['200', 12, 14, 2]]);
    assert.deepEqual(yer(sonra), yer(basta));
  });

  test('PB-08: süren adımın adedi emrin adedinden farklıysa ilk parti fazlasıyla sürdürür', async () => {
    // Üst emir 10. adımı kolun 3 adediyle birlikte 9 adet işler (08:00'den ertesi gün 09:00'a): ilk parti 7 adet.
    const emirler = [ust, emir('3', 3, '2', { n: 1, m: 4 })];
    const basta = await bol(emirler, ADET, '2', [4, 2]);
    const sonra = await bol(emirler, ADET, '2', [4, 2], SONRA);
    assert.deepEqual([yer(sonra)['2/1.10'], yer(sonra)['2/2.10']], [['200', 8, 15, 7], ['200', 15, 33, 2]]);
    // Başlangıç anındaki ölçüm iki partiyi öbür sırayla dizer; 10. adımın bitişi ve sonraki adımlar aynıdır.
    const sonrasi = (ops: Record<string, Is>): unknown => Object.fromEntries(Object.entries(yer(ops)).filter(([id]) => !id.endsWith('.10')));
    assert.deepEqual(sonrasi(sonra), sonrasi(basta));
  });

  test('PB-09: öteki partiler adıma başlamamıştır; ilk partinin payı şimdiden önce bitiyorsa o da yapılmış sayılmaz', async () => {
    const ops = await bol([emir('2', 6)], {}, '2', [2, 4], SONRA);
    assert.deepEqual([ops['2/1.10']!.S, ops['2/1.10']!.C, ops['2/2.10']!.run], [8, 10, 4]);
    assert.ok(ops['2/2.10']!.S >= 10 - 1e-9, `ikinci parti ilk partiden sonra: ${String(ops['2/2.10']!.S)}`);
    // 1 adetlik ilk partinin payı 09:00'da biter; ölçüm 09:30'da. Kaydı olmayan iş bitmiş sayılmaz, şimdiden sonraya dizilir.
    const kucuk = await bol([emir('2', 6)], {}, '2', [1, 5], '2026-10-19T06:30:00Z');
    assert.deepEqual([kucuk['2/1.10']!.run, kucuk['2/2.10']!.run], [1, 5]);
    for (const p of ['2/1.10', '2/2.10']) assert.ok(kucuk[p]!.S >= 9.5 - 1e-9, `${p} şimdiden sonra: ${String(kucuk[p]!.S)}`);
  });

  test('PB-10: fasonda süren adım bütün partilerde plandaki dönüşüyle kalır', async () => {
    // 10. adım fason: 08:00'de çıktı, adımın termin günüyle (2 gün, 4381 a) 56. saatte döner. Parçalar birlikte dışarıdadır; hiçbir parti
    // yeniden gönderilmez.
    const fasonlu = kayit([{ ...adim(10, '20', 60, 0), stationId: null as unknown as string, fasonId: 'F1', terminGun: 2 } as unknown as ReturnType<typeof adim>, adim(20, '10', 60, 0), adim(30, '20', 60, 0)]);
    const ops = await bol([emir('2', 6)], { kayit: fasonlu }, '2', [4, 2], SONRA);
    assert.deepEqual([ops['2/1.10']!.C, ops['2/2.10']!.C, ops['2/1.20']!.S, ops['2/2.20']!.S], [56, 56, 56, 60]);
  });

  test('PB-11: ilk parça kontrolü olan süren adımda ilk parçanın süresi ayarda kalır, işleme süresine yeniden eklenmez', async () => {
    // İlk parça kontrollü adım: ilk parça ayara sayılır (1 saat), kalan 3 adet işlenir. 4 adetlik ilk parti 08:00-12:00.
    const faili = kayit([{ ...adim(10, '20', 60, 0), plan: { k: '10', fai: true } } as unknown as ReturnType<typeof adim>, adim(20, '10', 60, 0), adim(30, '20', 60, 0)]);
    const basta = await bol([emir('2', 6)], { kayit: faili }, '2', [4, 2]);
    const sonra = await bol([emir('2', 6)], { kayit: faili }, '2', [4, 2], SONRA);
    assert.deepEqual([yer(sonra)['2/1.10'], yer(sonra)['2/2.10']], [['200', 8, 12, 3], ['200', 12, 14, 1]]);
    assert.deepEqual(yer(sonra), yer(basta));
  });

  test('PB-12: ölçüm süren adımı nasıl aldığını söyler: ilk partinin payı ölçüm anından önce bitiyorsa erken, sürüyorsa süresi yenilendi (3520)', async () => {
    // 1 adetlik ilk partinin payı 09:00'da biterdi; ölçüm 09:30'da. Kaydı olmayan pay şimdiden sonraya dizilir.
    const erken = await bolPlani([emir('2', 6)], {}, '2', [1, 5], '2026-10-19T06:30:00Z');
    assert.deepEqual(erken['partiBilgi'], [{ id: '2/1.10', k: '10', tur: 'erken', adet: 1 }]);
    // 4 adetlik ilk parti 09:00'da adımı sürdürür, 12:00'de biter.
    const suren = await bolPlani([emir('2', 6)], {}, '2', [4, 2], SONRA);
    assert.deepEqual(suren['partiBilgi'], [{ id: '2/1.10', k: '10', tur: 'yenilendi', adet: 4 }]);
    // İlk partide kalan fazlalık adede girer (üst emir 10. adımı kolun 3 adediyle 9 adet işler: ilk parti 7).
    const fazla = await bolPlani([ust, emir('3', 3, '2', { n: 1, m: 4 })], ADET, '2', [4, 2], SONRA);
    assert.deepEqual(fazla['partiBilgi'], [{ id: '2/1.10', k: '10', tur: 'yenilendi', adet: 7 }]);
    // Adım başlamadan ölçülürse bilgi yoktur.
    assert.equal((await bolPlani([emir('2', 6)], {}, '2', [4, 2]))['partiBilgi'], undefined);
  });
});

// "Değişikliği uygula": plan `once` emirleriyle kurulur; sonra emirler `sonra` olur (bölme, adet düzeltmesi) ve istenen emirler dizilir.
async function uygula(once: Emir[], sonra: Emir[], isler: string[], an: string, ek: Ek = {}, calismaEki: Record<string, unknown> = {}): Promise<Record<string, Is>> {
  return (await uygulaPlani(once, sonra, isler, an, ek, calismaEki))['ops'] as Record<string, Is>;
}
async function uygulaPlani(once: Emir[], sonra: Emir[], isler: string[], an: string, ek: Ek = {}, calismaEki: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const onceki = kur(once, ek);
  const r = await degerlendirmeYap({ calisma: { ...onceki.S, plan: onceki.plan, ...calismaEki }, kayit: ek.kayit ?? kayit(), kaynak: kaynak(sonra, ek), bugun: '2026-10-19',
    istek: { tur: 'plan-uygula', isler } }, Date.parse(an));
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'plan-uygula') return assert.fail(JSON.stringify(s));
  assert.deepEqual(s.plan['fail'] ?? [], [], 'bütün adımlar yerleşti');
  return s.plan;
}

describe('plana göre süren adım yerinde kalır, süresi yeni adetle yenilenir (3519)', () => {
  // Plan 6 adetle kuruldu: 10. adım 08:00-14:00 (8.-14. saat), gerçekleşen kaydı yok. 09:00'da (06:00Z) adım plana göre sürüyor sayılır.
  const SONRA = '2026-10-19T06:00:00Z';
  const yer = (ops: Record<string, Is>, id: string): (string | number)[] => { const r = ops[id]; return r ? [r.m, r.S, r.C, r.run] : []; };
  // İşin nedeni (motor başka bağlamda koşar: düz nesneye çevrilir).
  const nedeni = (ops: Record<string, Is>, id: string): { t: string; r?: string; o?: number } => JSON.parse(JSON.stringify((ops[id] as unknown as { why: unknown }).why)) as { t: string };
  // Aynı tezgâhta üst üste binen ya da aynı emirde bir önceki adımı bitmeden başlayan işler.
  const bozuk = (ops: Record<string, Is>): string[] => {
    const l: string[] = [], tezgahlar: Record<string, [string, Is][]> = {};
    for (const [id, r] of Object.entries(ops)) {
      (tezgahlar[r.m] ??= []).push([id, r]);
      const [j, k] = id.split('.'), q = ops[`${String(j)}.${String(Number(k) - 10)}`];
      if (q && r.S < q.C - 1e-6) l.push(`${id} öncülü bitmeden başlıyor`);
    }
    for (const t of Object.values(tezgahlar)) { t.sort((a, b) => a[1].S - b[1].S); for (let i = 1; i < t.length; i++) if (t[i]![1].S < t[i - 1]![1].C - 1e-6) l.push(`${t[i]![0]} ile ${t[i - 1]![0]} üst üste`); }
    return l;
  };

  test('SU-01: emir gerçekten bölününce üst emrin süren adımı aynı saatte, kalan adedinin süresiyle sürer; parti ondan sonra başlar', async () => {
    const ops = await uygula([emir('2', 6)], [emir('2', 4), emir('3', 2, '2')], ['3'], SONRA);
    assert.deepEqual([yer(ops, '2.10'), yer(ops, '3.10')], [['200', 8, 12, 4], ['200', 12, 14, 2]]);
    assert.deepEqual(bozuk(ops), []);
    // Ardılın bindirmeli başlayabileceği an (ilk aktarma partisinin bitişi) da yeni adettendir: 4 adette 1 parça, 09:00.
    assert.equal((ops['2.10'] as unknown as { lot1: number }).lot1, 9);
    // "Partiyi böl" ölçümü de aynı hesabı görür: ilk parti 08:00-12:00, ilk aktarma 09:00.
    const olcum = await bol([emir('2', 6)], {}, '2', [4, 2], SONRA);
    assert.deepEqual([yer(olcum, '2/1.10'), (olcum['2/1.10'] as unknown as { lot1: number }).lot1], [['200', 8, 12, 4], 9]);
    // Adet değişmediyse süren adım olduğu gibi kalır.
    const ayni = await uygula([emir('2', 6)], [emir('2', 6), emir('4', 2)], ['4'], SONRA);
    assert.deepEqual([yer(ayni, '2.10'), yer(ayni, '4.10')], [['200', 8, 14, 6], ['200', 14, 16, 2]]);
  });

  test('SU-02: adet artınca süren adım yerinde uzar; eski bitişine yaslanan iş onunla üst üste kalmaz', async () => {
    const once = [emir('2', 6), emir('4', 3)];
    assert.deepEqual(yer(kur(once).ops, '4.10').slice(0, 2), ['200', 14], 'örnek plan: öteki emir süren adımın eski bitişinde başlıyor');
    const ops = await uygula(once, [emir('2', 8), emir('4', 3), emir('5', 1)], ['5'], SONRA);
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 16, 8]);
    assert.ok(ops['4.10']!.S >= 16 - 1e-9, `öteki emir süren adım bitince: ${String(ops['4.10']!.S)}`);
    assert.deepEqual(bozuk(ops), []);
  });

  test('SU-03: yenilenen bitiş şimdiden önceyse adım yapılmış sayılmaz, şimdiden sonraya dizilir', async () => {
    // 1 adede inen üst emrin payı 09:00'da biterdi; an 09:30. Kaydı olmayan iş bitmiş sayılmaz.
    const ops = await uygula([emir('2', 6)], [emir('2', 1), emir('3', 5, '2')], ['3'], '2026-10-19T06:30:00Z');
    assert.equal(ops['2.10']!.run, 1);
    assert.ok(ops['2.10']!.S >= 9.5 - 1e-9, `şimdiden sonra: ${String(ops['2.10']!.S)}`);
    assert.deepEqual(bozuk(ops), []);
    // Yeniden dizme süresi yok denecek kadar kısayken de (arama koşmaz) saati geçmiş iş sonuca sızmaz.
    const kisa = await uygula([emir('2', 6)], [emir('2', 1), emir('3', 5, '2')], ['3'], '2026-10-19T06:30:00Z', { w: { sure: 0.001 } });
    assert.ok(kisa['2.10']!.S >= 9.5 - 1e-9, `arama koşmadan: ${String(kisa['2.10']!.S)}`);
  });

  test('SU-04: ilk parça kontrollü süren adımda ilk parçanın süresi ayarda kalır; yeni duruş da yenilenen süreyle birlikte sayılır', async () => {
    const faili = kayit([{ ...adim(10, '20', 60, 0), plan: { k: '10', fai: true } } as unknown as ReturnType<typeof adim>, adim(20, '10', 60, 0), adim(30, '20', 60, 0)]);
    const f = await uygula([emir('2', 6)], [emir('2', 4), emir('3', 2, '2')], ['3'], SONRA, { kayit: faili });
    assert.deepEqual(yer(f, '2.10'), ['200', 8, 12, 3]);
    // Plandan sonra girilen duruş (10:00-11:00) süren adımı böler: 4 adetlik iş 12:00 yerine 13:00'te biter.
    const durus = { down: [{ id: 'd1', m: '200', from: 10, to: 11, neden: 'ariza' }] };
    const d = await uygula([emir('2', 6)], [emir('2', 4), emir('3', 2, '2')], ['3'], SONRA, {}, durus);
    assert.deepEqual(yer(d, '2.10'), ['200', 8, 13, 4]);
    assert.ok(d['3.10']!.S >= 13 - 1e-9, `parti süren adım bitince: ${String(d['3.10']!.S)}`);
    assert.deepEqual(bozuk(d), []);
  });

  // Motorun tek geçişi: plan `once` ile kuruldu; emirler `sonra` olunca saat 09:30'da kayıtlı plan taban alınarak yeniden çözülür.
  type TekIs = Is & { kesik?: number; Su?: number; frz?: number };
  // durusBilinir: taban bütün duruşları biliyor sayılır (Değişikliği uygula aramasının sahte tabanı gibi, lnsDecode).
  const tekGecis = (sonra: Emir[], calismaEki: Record<string, unknown> = {}, kyt = kayit(), ilk: Emir[] = [emir('2', 6)], an = 9.5, ek: Ek = {}, durusBilinir = false): Record<string, TekIs> => {
    const once = kur(ilk, { ...ek, kayit: kyt }), k = kaynak(sonra, ek);
    let S: Record<string, unknown> = { ...once.S, plan: once.plan, ...calismaEki };
    let g = planGirdisi({ calisma: S, kayit: kyt, kaynak: k, bugun: '2026-10-19' });
    for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: kyt, kaynak: k, bugun: '2026-10-19' }); }
    assert.ok(g && g.S['dataVer'] === S['dataVer'], 'birleşme kararlı');
    const p = motorYukle().schedule({ ...g.st, now: an } as typeof g.st, 'sabit', { ops: once.ops, fail: [], downIds: durusBilinir ? ((g.st as { down?: { id?: string }[] }).down ?? []).map((d) => d.id) : [] } as never);
    assert.equal((p.fail ?? []).length, 0, 'bütün adımlar yerleşti');
    return p.ops as unknown as Record<string, TekIs>;
  };

  test('SU-06: motorun tek geçişinde de yenilenen bitişi şimdiden önce kalan adım yerinde bırakılmaz', () => {
    // "Değişikliği uygula" motoru art arda çalıştırır; sonraki geçiş saati geçmiş işi zaten yeniden dizer. Kural tek geçişte de geçerlidir:
    // kaydı olmayan iş plana bitmiş diye girmez.
    const ops = tekGecis([emir('2', 1), emir('3', 5, '2')]);
    assert.equal(ops['2.10']!.run, 1);
    assert.ok(ops['2.10']!.S >= 9.5 - 1e-9, `şimdiden sonra: ${String(ops['2.10']!.S)}`);
    // Bitişi şimdiyi aşan adım aynı geçişte yerinde kalır (4 adet, 08:00-12:00).
    assert.deepEqual(yer(tekGecis([emir('2', 4), emir('3', 2, '2')]), '2.10'), ['200', 8, 12, 4]);
  });

  test('SU-07: planın bilmediği duruş süren adımı adedi değişmese de uzatır ve işaretler; yalnız süresi yenilenen adım işaret taşımaz', () => {
    const durus = { down: [{ id: 'd1', m: '200', from: 10, to: 11, neden: 'ariza' }] };
    const d = tekGecis([emir('2', 6)], durus);
    assert.deepEqual([yer(d, '2.10'), d['2.10']!.kesik], [['200', 8, 15, 6], 1]);
    const y = tekGecis([emir('2', 4), emir('3', 2, '2')]);
    assert.deepEqual([yer(y, '2.10'), y['2.10']!.kesik], [['200', 8, 12, 4], undefined]);
    // Duruş ayarın içine düşerse ayarın bitişi de kayar: 2 saatlik ayar 08:00-10:00 yerine 11:00'de biter, işleme ondan sonra başlar.
    const ayarli = kayit([adim(10, '20', 60, 120), adim(20, '10', 60, 0), adim(30, '20', 60, 0)]);
    const a = tekGecis([emir('2', 6)], { down: [{ id: 'd1', m: '200', from: 9, to: 10, neden: 'ariza' }] }, ayarli);
    assert.deepEqual([a['2.10']!.S, a['2.10']!.Su, a['2.10']!.C], [8, 11, 33]);
  });

  test('SU-08: uzayan süren adım yerinde kalır; dondurma penceresindeki başlamamış iş onun arkasına kayar', async () => {
    // Saat 11:00, dondurma 4 saat: 14:00'te başlayacak öteki emir donuktur. Süren adım 8 adede çıkınca 16:00'ya uzar ve onun üstüne biner.
    const once = [emir('2', 6), emir('4', 3)], sonra = [emir('2', 8), emir('4', 3), emir('5', 1)];
    const ops = await uygula(once, sonra, ['5'], '2026-10-19T08:00:00Z');
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 16, 8]);
    assert.ok(ops['4.10']!.S >= 16 - 1e-9, `donuk iş süren adım bitince: ${String(ops['4.10']!.S)}`);
    assert.deepEqual(bozuk(ops), []);
    // Motorun tek geçişinde de: süren adım 08:00-16:00, donuk iş onun arkasında.
    const tek = tekGecis([emir('2', 8), emir('4', 3)], {}, kayit(), once, 11);
    assert.deepEqual(yer(tek, '2.10'), ['200', 8, 16, 8]);
    assert.ok(tek['4.10']!.S >= 16 - 1e-9, `tek geçişte donuk iş: ${String(tek['4.10']!.S)}`);
    // Süren adım uzamadıysa donuk iş yerinde kalır (14:00).
    assert.deepEqual(yer(tekGecis(once, {}, kayit(), once, 11), '4.10').slice(0, 2), ['200', 14]);
    // Yalnız aynı tezgâhtaki donuk iş kayar. Öteki emrin ilk adımı bitmiş, tornadaki adımı 12:00'ye kadar bekliyor (donuk, 12:00-13:00),
    // frezedeki son adımı 14:00'te (donuk). Süren adım uzayınca frezedeki kayar, tornadaki donuk kalır.
    const ek: Ek = { opStatus: { '4|root|1': 'tamam' }, w: { adimBekle: { '4.20': { kadar: 12, neden: 'malzeme' } } } };
    const ilk = [emir('2', 4), emir('4', 1)];
    assert.deepEqual(yer(kur(ilk, ek).ops, '4.30').slice(0, 2), ['200', 13], 'örnek plan: frezedeki son adım süren adımın eski bitişinden sonra, 13:00');
    const ayri = tekGecis([emir('2', 8), emir('4', 1)], {}, kayit(), ilk, 11, ek);
    assert.deepEqual(yer(ayri, '2.10'), ['200', 8, 16, 8]);
    assert.deepEqual([ayri['4.20']!.m, ayri['4.20']!.S, ayri['4.20']!.frz], ['100', 12, 1], 'tornadaki donuk iş yerinde');
    assert.ok(ayri['4.30']!.S >= 16 - 1e-9, `frezedeki donuk iş süren adım bitince: ${String(ayri['4.30']!.S)}`);
  });

  test('SU-09: arkaya kayan donuk işin başka tezgâhtaki donuk ardılı da onunla kayar; elle kilitli iş de süren işin arkasına kayar (3538 b)', async () => {
    // Öteki emir 1 adet: frezede 14:00-15:00, tornada 15:00-16:00; saat 11:30'da ikisi de donuk. Süren adım 7 adede çıkıp 15:00'e uzar.
    const once = [emir('2', 6), emir('4', 1)], sonra = [emir('2', 7), emir('4', 1)];
    const basta = kur(once).ops;
    assert.deepEqual([yer(basta, '4.10').slice(0, 3), yer(basta, '4.20').slice(0, 3)], [['200', 14, 15], ['100', 15, 16]], 'örnek plan');
    const tek = tekGecis(sonra, {}, kayit(), once, 11.5);
    assert.deepEqual(yer(tek, '2.10'), ['200', 8, 15, 7]);
    assert.ok(tek['4.10']!.S >= 15 - 1e-9 && tek['4.20']!.S >= tek['4.10']!.C - 1e-9, `ardıl öncülünden sonra: ${String(tek['4.10']!.S)}, ${String(tek['4.20']!.S)}`);
    assert.deepEqual(bozuk(tek), []);
    const ops = await uygula(once, [...sonra, emir('5', 1)], ['5'], '2026-10-19T08:30:00Z');
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 15, 7]);
    assert.deepEqual(bozuk(ops), []);
    // 3538 b: süren adım elle kilitli işin üstüne uzarsa yerinde kalır; kilitli iş süren adımın bitişine kayar, nedeni kilidin eski saatini
    // taşır. Süren adım vardiya sonunda (16:00) bittiği için kilit ertesi sabaha (32. saat) konur.
    const plan = await uygulaPlani(once, [emir('2', 8), emir('4', 1), emir('5', 1)], ['5'], '2026-10-19T08:00:00Z', {}, { locks: { '4.10': { m: '200', S: 14 } } });
    const kilitli = plan['ops'] as Record<string, Is>;
    const uyari = (plan['warn'] as { t: string; id?: string; txt: string }[]).filter((w) => w.id === '4.10');
    assert.deepEqual(uyari.map((w) => [w.t, w.txt]), [['kilit', '4.10: tezgâhta süren 2.10 uzadı; kilit 19.10 Pzt 14:00 yerine 20.10 Sal 08:00 saatine kaydı']]);
    assert.deepEqual(yer(kilitli, '2.10'), ['200', 8, 16, 8]);
    assert.deepEqual(yer(kilitli, '4.10'), ['200', 32, 33, 1]);
    assert.deepEqual(nedeni(kilitli, '4.10'), { t: 'kilit-kaydi', r: '2.10', o: 14 });
    assert.ok(kilitli['4.20']!.S >= 33 - 1e-9, `kilitli işin ardılı onun arkasında: ${String(kilitli['4.20']!.S)}`);
    assert.deepEqual(bozuk(kilitli), []);
  });

  test('SU-10: süren adım elle kilitli işin üstüne uzarsa kilitli iş kayar; arkasındaki kilit üst üste binmeyecek kadar kayar, uzamayan kilit yerinde (3538 b)', () => {
    // Saat 11:00. Plan: süren adım 08:00-14:00 (6 adet), öteki emirler 14:00 ve 15:00'te; ikisi elle kilitli. Süren adım 7 adede çıkıp 15:00'e
    // uzar: ilk kilit 15:00'e, ikincisi vardiya 16:00'da bittiği için ertesi sabaha (32. saat) kayar.
    const once = [emir('2', 6), emir('4', 1), emir('6', 1)];
    const basta = kur(once).ops;
    assert.deepEqual([yer(basta, '4.10').slice(0, 2), yer(basta, '6.10').slice(0, 2)], [['200', 14], ['200', 15]], 'örnek plan');
    const kilit = { locks: { '4.10': { m: '200', S: 14 }, '6.10': { m: '200', S: 15 } } };
    const tek = tekGecis([emir('2', 7), emir('4', 1), emir('6', 1)], kilit, kayit(), once, 11);
    assert.deepEqual([yer(tek, '2.10'), yer(tek, '4.10'), yer(tek, '6.10')], [['200', 8, 15, 7], ['200', 15, 16, 1], ['200', 32, 33, 1]]);
    assert.deepEqual([nedeni(tek, '4.10'), nedeni(tek, '6.10')],
      [{ t: 'kilit-kaydi', r: '2.10', o: 14 }, { t: 'kilit-kaydi', r: '4.10', o: 15 }]);
    assert.deepEqual(bozuk(tek), []);
    // Süren adım uzamadıysa kilitler yerinde kalır.
    const ayni = tekGecis(once, kilit, kayit(), once, 11);
    assert.deepEqual([yer(ayni, '4.10').slice(0, 2), nedeni(ayni, '4.10').t], [['200', 14], 'kilit']);
    // Uzayan süren adım yalnız üstüne bindiği kilidi kaydırır: 15:00'teki kilit 15:00'e uzayan adımın bitişindedir (üstüne binmez), yerinde kalır.
    // (Kilit 16:00 olamaz: vardiya dışı kilit ilk açık ana, ertesi sabaha yerleşir; 3601.)
    const uzak = tekGecis([emir('2', 7), emir('4', 1)], { locks: { '4.10': { m: '200', S: 15 } } }, kayit(), [emir('2', 6), emir('4', 1)], 11);
    assert.deepEqual([yer(uzak, '4.10').slice(0, 2), nedeni(uzak, '4.10').t], [['200', 15], 'kilit']);
  });

  test('SU-11: başlamış (gerçekleşen kaydı olan) adımın kalanı elle kilitli işin üstüne uzarsa kilitli iş kayar (3538 b)', () => {
    // 10. adım 08:00'de terminalde başladı; 11:00'deki sayımda kalan 5 saat: 16:00'da, vardiya sonunda biter. 14:00'teki kilitli iş ertesi
    // sabaha (32. saat) kayar: kilit tezgâhın açık olduğu ilk ana konur.
    const once = [emir('2', 6), emir('4', 1)];
    const ek = { locks: { '4.10': { m: '200', S: 14 } }, gercek: { '2.10': { m: '200', S: 8, kalan: 5, sayim: 11 } } };
    const tek = tekGecis(once, ek, kayit(), once, 11);
    assert.deepEqual([tek['2.10']!.S, tek['2.10']!.C], [8, 16]);
    assert.deepEqual([yer(tek, '4.10').slice(0, 3), nedeni(tek, '4.10')], [['200', 32, 33], { t: 'kilit-kaydi', r: '2.10', o: 14 }]);
    assert.deepEqual(bozuk(tek), []);
  });

  test('SU-12: geçici kilit (değişikliği uygula) süren adımın arkasına kaydırılmaz; çakışmayı onarım çözer, neden kilit kaydı olmaz (3538 b)', async () => {
    // Saat 11:00. Süren adım 6 adetten 7 adede çıkıp 15:00'e uzar; 14:00'teki işin kilidi geçici. Tek geçişte geçici kilit yerinde kalır.
    const once = [emir('2', 6), emir('4', 1)], sonra = [emir('2', 7), emir('4', 1)];
    const tek = tekGecis(sonra, { locks: { '4.10': { m: '200', S: 14, gecici: 1 } } }, kayit(), once, 11);
    assert.deepEqual(yer(tek, '4.10').slice(0, 2), ['200', 14]);
    assert.notEqual(nedeni(tek, '4.10').t, 'kilit-kaydi');
    // Değişikliği uygula öteki emirlere geçici kilit koyar: süren adım yerinde, 4.10 onun arkasında; neden kilit kaydı değil, kilit uyarısı yok.
    const plan = await uygulaPlani(once, [...sonra, emir('5', 1)], ['5'], '2026-10-19T08:00:00Z');
    const ops = plan['ops'] as Record<string, Is>;
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 15, 7]);
    assert.ok(ops['4.10']!.S >= 15 - 1e-9, `geçici kilitli iş süren adımdan sonra: ${String(ops['4.10']!.S)}`);
    assert.notEqual(nedeni(ops, '4.10').t, 'kilit-kaydi');
    assert.deepEqual((plan['warn'] as { t: string }[]).filter((w) => w.t === 'kilit'), []);
    assert.deepEqual(bozuk(ops), []);
  });

  test('DS-03: taban duruşu biliyor sayılsa da plana göre süren adımın takvimle bitişi kayıtlı bitişi aşarsa adım uzar ve kesik işaretlenir (3534)', () => {
    const durus = { down: [{ id: 'd1', m: '200', from: 10, to: 11, neden: 'ariza' }] };
    const d = tekGecis([emir('2', 6)], durus, kayit(), [emir('2', 6)], 9.5, {}, true);
    assert.deepEqual([yer(d, '2.10'), d['2.10']!.kesik], [['200', 8, 15, 6], 1]);
    // Duruş yokken yalnız süresi yeni adetle yenilenen adım işaret taşımaz.
    const y = tekGecis([emir('2', 4), emir('3', 2, '2')], {}, kayit(), [emir('2', 6)], 9.5, {}, true);
    assert.deepEqual([yer(y, '2.10'), y['2.10']!.kesik], [['200', 8, 12, 4], undefined]);
  });

  test('SU-05: kişi süren adımın emrini de yeniden dizdirirse adım şimdiden sonraya, yeni adedinin süresiyle dizilir (3335-2b)', async () => {
    const ops = await uygula([emir('2', 6)], [emir('2', 4), emir('3', 2, '2')], ['2', '3'], SONRA);
    assert.deepEqual([yer(ops, '2.10'), yer(ops, '3.10')], [['200', 9, 13, 4], ['200', 13, 15, 2]]);
  });
});

describe('"Değişikliği uygula" planın bilmediği duruşu plana göre süren ve donuk işe işler (3534)', () => {
  // Plan 6 adetle kuruldu (duruş yokken): 10. adım 08:00-14:00. Sonra arıza girilir, yeni emir uygulanır (öteki emirler etkilenmez).
  const yer = (ops: Record<string, Is>, id: string): (string | number)[] => { const r = ops[id]; return r ? [r.m, r.S, r.C, r.run] : []; };
  const ariza = (from: number, to: number) => ({ down: [{ id: 'd1', m: '200', from, to, neden: 'ariza' }] });

  test('DS-01: adedi değişmeyen süren adım yeni duruş kadar uzar, arkasındaki iş onun bitişinden sonra; ikinci uygulamada bir daha uzamaz', async () => {
    // 09:00'da 10:00-11:00 arıza: adım 14:00 yerine 15:00'te biter.
    const ops = await uygula([emir('2', 6)], [emir('2', 6), emir('4', 1)], ['4'], '2026-10-19T06:00:00Z', {}, ariza(10, 11));
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 15, 6]);
    assert.ok(ops['4.10']!.S >= 15 - 1e-9, `öteki emir süren adım bitince: ${String(ops['4.10']!.S)}`);
    // Duruşu zaten işlemiş plan taban alınınca adım aynı yerde kalır.
    const ikinci = await uygula([emir('2', 6)], [emir('2', 6), emir('4', 1), emir('5', 1)], ['5'], '2026-10-19T06:00:00Z', {},
      { ...ariza(10, 11), plan: { ops: { '2.10': { id: '2.10', job: '2', m: '200', S: 8, Su: 8, C: 15, su: 0, run: 6, lot1: 9 } }, fail: [] } });
    assert.deepEqual(yer(ikinci, '2.10'), ['200', 8, 15, 6]);
  });

  test('DS-02: dondurma penceresinde başlamamış iş yeni duruşun içinde kalmaz', async () => {
    // Saat 11:00, dondurma 4 saat: 14:00-15:00'teki öteki emir donuk. 14:00-15:00'e arıza girilir, o emir uygulanır; iş arızadan sonraya kayar.
    // Denge ufku yok (otomatik): ufuktaki işler geçici kilitlenseydi kilitli iş arıza süresince durur, uyarı çıkardı (kilit a).
    const once = [emir('2', 6), emir('4', 1)], ek: Ek = { w: { denge: 'otomatik' } };
    assert.deepEqual(yer(kur(once, ek).ops, '4.10').slice(0, 3), ['200', 14, 15], 'örnek plan');
    const ops = await uygula(once, once, ['4'], '2026-10-19T08:00:00Z', ek, ariza(14, 15));
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 14, 6]);
    assert.ok(ops['4.10']!.S >= 15 - 1e-9, `donuk iş arızadan sonra: ${String(ops['4.10']!.S)}`);
  });
});

describe('Duruş yalnız durduğu tezgâhın işlerini yeniden dizdirir; plana göre süren adım şimdiye dizilmez (3539)', () => {
  // Plan 6 adetle kuruldu: 10. adım freze F1'de 08:00-14:00, 20. adım tornada. Saat 09:00'da (06:00Z) duruş girilir, bekleyen uygulanır.
  const AN = '2026-10-19T06:00:00Z', KISI = { kim: 'ORN-Planci', sayfa: 'kokpit', t: Date.parse(AN) };
  const yer = (ops: Record<string, Is>, id: string): (string | number)[] => { const r = ops[id]; return r ? [r.m, r.S, r.C, r.run] : []; };
  type Komut = (c: Record<string, unknown>) => KomutSonucu;
  const ariza = (m: string, bas: number, saat: number): Komut => (c) => olayEkle(c, { tip: 'ariza', m, bas, saat }, KISI);
  // Ekranın "Değişikliği uygula"sı gibi: bekleyen satırların işleri birleşir, biri '*' ise hepsi.
  async function uygulaKomutla(once: Emir[], komutlar: Komut[], ek: Ek = {}): Promise<{ ops: Record<string, Is>; once: Record<string, Is> }> {
    const onceki = kur(once, ek);
    let c: Record<string, unknown> = { ...onceki.S, plan: onceki.plan };
    for (const k of komutlar) { const r = k(c); assert.ok('deger' in r, JSON.stringify(r)); c = r.deger; }
    const l = (c['bekleyen'] as { isler: string[] }[]).flatMap((b) => b.isler);
    const isler = l.length === 0 || l.includes('*') ? ['*'] : [...new Set(l)];
    const d = await degerlendirmeYap({ calisma: c, kayit: ek.kayit ?? kayit(), kaynak: kaynak(once, ek), bugun: '2026-10-19', istek: { tur: 'plan-uygula', isler } }, Date.parse(AN));
    assert.ok(d && !('hata' in d), JSON.stringify(d));
    const s = degerlendirmeSonucu.parse(d.sonuc);
    if (s.tur !== 'plan-uygula') return assert.fail(JSON.stringify(s));
    return { ops: s.plan['ops'] as Record<string, Is>, once: onceki.ops };
  }

  test('DT-01: durduğu tezgâhta plana göre süren adım duruş kadar uzar, şimdiden yeniden dizilmez', async () => {
    const { ops, once } = await uygulaKomutla([emir('2', 6)], [ariza('200', 10, 1)]);
    assert.deepEqual(yer(once, '2.10'), ['200', 8, 14, 6], 'örnek plan');
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 15, 6]);
  });

  test('DT-02: başka tezgâha girilen duruş plana göre süren adımı yerinden oynatmaz', async () => {
    const { ops } = await uygulaKomutla([emir('2', 6)], [ariza('100', 10, 1)]);
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 14, 6]);
  });

  test('DT-03: taslağın duruş komutu öteki tezgâhın işini yerinde tutar; satır yalnız o tezgâhın siparişlerini işaretler', async () => {
    // İkinci ürün yalnız tornada işlenir: emir 5 tornada 08:00-11:00 plana göre sürer, freze duruşundan etkilenmez.
    const k = kayit(); k.items.push({ id: '52', code: 'MM-3', name: 'Ornek pim', type: 'mamul' }); (k.routes as Record<string, unknown>)['52'] = { base: null, steps: [adim(10, '10', 60, 0)] };
    const once = [emir('2', 6), { ...emir('5', 3), itemId: '52' }];
    const durus: Komut = (c) => durusUygula(c, { tezgah: '200', bas: 10, bit: 11, neden: 'arıza' }, KISI);
    const { ops, once: o } = await uygulaKomutla(once, [durus], { kayit: k });
    assert.deepEqual(yer(o, '5.10'), ['100', 8, 11, 3], 'örnek plan');
    assert.deepEqual(yer(ops, '5.10'), ['100', 8, 11, 3]);
    assert.deepEqual(yer(ops, '2.10'), ['200', 8, 15, 6]);
    const p = kur(once, { kayit: k }), r = durus({ ...p.S, plan: p.plan });
    assert.ok('deger' in r);
    assert.deepEqual((r.deger['bekleyen'] as { isler: string[] }[]).map((b) => b.isler), [['2']]);
  });

  test('DT-04: aynı emir açıkça yeniden planlanırsa süren adım duruşla birlikte şimdiden sonraya dizilir (3335-2b)', async () => {
    const yeniden: Komut = (c) => yenidenPlanlaUygula(c, ['2'], KISI);
    const { ops } = await uygulaKomutla([emir('2', 6)], [ariza('200', 10, 1), yeniden]);
    assert.deepEqual(yer(ops, '2.10'), ['200', 9, 16, 6]);
  });
});
