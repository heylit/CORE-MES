import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KuyrukYazCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { degerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import type { PlanMotoruIstegi } from './disari.ts';
import { coz } from './plan-cozucusu.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle, type MotorPlani } from './plan-motoru.ts';
import { motorPlaniDenetle } from './motor-sinir.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4869: süren işin tezgâhında çalışma saati yoksa (vardiyası tanımsız) bitişi bilinmez; uydurulmaz ve öteki işlerin planını durdurmaz (168 b).
// Veriler uydurmadır. Tesis Europe/Istanbul (UTC+3): 05:00Z tesiste 08:00, vardiya 08:00-16:00.
const V = '3';
const HAFTA = { 1: [V], 2: [V], 3: [V], 4: [V], 5: [V] };
const adim = (opNo: number, dk: number, stationId: string) => ({
  id: `50-o${String(opNo)}`, opNo, seq: opNo, opId: '13', name: 'Tornalama', stationId, machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 0, proc: dk, chg: null, cycle: dk, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
});
const emir = (id: string) => ({ id, no: `E-${id}`, itemId: '50', qty: 2, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest' });
const istasyon = (id: string, wcId: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId, eff: 100, opPer: 1, count: 1, aktif: true });
const makine = (id: string, stationId: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId, status: 'aktif', aktif: true });
const SUREN = { anahtar: 'E-1|10', baslangic: '2026-10-19T04:00:00.000Z', sayimAni: '2026-10-19T04:30:00.000Z', kalanVerimliDk: 30 };
// OP 10 makine 200'de (merkez 2), OP 20 makine 100'de (merkez 1, her zaman vardiyalı). secenekli: OP 10 makine 100'de de yapılabilir.
const kaynak = (secenek: { vardiyali?: boolean; kalanDk?: number; suren?: boolean; secenekli?: boolean } = {}) => ({
  calisma: {
    surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null as unknown,
    w: { famK: 0.3, mat: 'uyari', dondurma: 4 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
    D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  },
  kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
  kaynak: {
    durum: {
      items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul', unit: 'ad', stock: 0 }],
      opdefs: [{ id: '13', code: 'TOR', name: 'Tornalama' }],
      routes: { 50: { base: null, steps: [{ ...adim(10, 30, '20'), ...(secenek.secenekli ? { alts: ['10'], altTimes: { 10: { setup: 0, cycle: 30 } } } : {}) }, adim(20, 15, '10')] } },
      routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
      wcs: [{ id: '1', code: 'IM-1', name: 'Merkez 1', aktif: true }, { id: '2', code: 'IM-2', name: 'Merkez 2', aktif: true }],
      stations: [istasyon('10', '1'), istasyon('20', '2')], machines: [makine('100', '10'), makine('200', '20')], people: [],
      cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
      emirler: { orders: [emir('1'), emir('2')], opStatus: {}, opProg: {} },
      calisanAdimlar: secenek.suren === false ? [] : [{ ...SUREN, kalanVerimliDk: secenek.kalanDk ?? 30, makineId: '200', saglam: 1, adet: 2 }],
    },
    ek: { takvim: { hafta: secenek.vardiyali ? { 1: HAFTA, 2: HAFTA } : { 1: HAFTA }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
  },
});
const istekOf = (anahtarlar: string[], kalanDk = 30, ek: Partial<PlanMotoruIstegi> = {}): PlanMotoruIstegi => ({
  kip: 'sabit', simdi: new Date('2026-10-19T05:00:00Z'), sabitler: [], taslakId: 1, kuyruklar: [{ makineId: 100, anahtarlar }],
  calisanlar: [{ ...SUREN, makineId: 200, kalanDk, kalanVerimliDk: kalanDk }], ...ek,
});

describe('4869: motorda vardiyası tanımsız tezgâhta süren iş', () => {
  for (const kip of ['sabit', 'yeni'] as const) test(`${kip} kip: öteki emrin işi yerleşir, süren işin ardılı nedeniyle bekler`, async () => {
    const r = await coz(kaynak(), istekOf(['E-1|20', 'E-2|20'], 30, { kip }));
    assert.deepEqual(r.yerlesimler.map((y) => [y.anahtar, y.baslangic]), [['E-2|20', '2026-10-19T05:00:00.000Z']]);
    assert.deepEqual(r.yerlesmeyen, ['E-1|20']);
    assert.deepEqual(r.nedenler['E-1|20'], { kod: 'oncul', metin: 'Önceki adım (E-1 OP 10) vardiyası tanımsız tezgâhta sürüyor; bitişi bilinmediği için bekliyor.', hedef: null });
  });

  test('kuyruğun başındaki ardıl düşünce arkasındaki işler planlamacının sırasını korur', async () => {
    const k = kaynak();
    k.kaynak.durum.emirler.orders.push({ ...emir('3'), priority: 4 }, { ...emir('4'), due: '2026-10-20', priority: 1 });
    const r = await coz(k, istekOf(['E-1|20', 'E-3|20', 'E-2|20', 'E-4|20']));
    assert.deepEqual([...r.yerlesimler].sort((a, b) => a.baslangic.localeCompare(b.baslangic)).map((y) => y.anahtar), ['E-3|20', 'E-2|20', 'E-4|20']);
  });

  for (const suren of [true, false]) test(`vardiyasız tezgâhın kuyruğundaki ${suren ? 'süren' : 'başlamamış'} iş bitmiş sayılmaz; ardılı bekler`, async () => {
    const r = await coz(kaynak({ suren }), istekOf(['E-1|20', 'E-2|20'], 30, {
      ...(suren ? {} : { calisanlar: [] }), kuyruklar: [{ makineId: 200, anahtarlar: ['E-1|10'] }, { makineId: 100, anahtarlar: ['E-1|20', 'E-2|20'] }],
    }));
    assert.deepEqual([r.yerlesimler.map((y) => y.anahtar), r.yerlesmeyen, r.vardiyasiz], [['E-2|20'], ['E-1|20'], ['E-1|10']]);
    assert.equal(r.nedenler['E-1|20']!.metin, 'Önceki adım (E-1 OP 10) yerleşmedi.');
  });

  test('zincir: sonraki adımların hepsi bekler; yeri sabit ardıl yerinde kalır', async () => {
    const k = kaynak();
    k.kaynak.durum.routes[50].steps.push(adim(30, 15, '10'));
    const r = await coz(k, istekOf(['E-1|20', 'E-1|30', 'E-2|20']));
    assert.deepEqual([r.yerlesimler.map((y) => y.anahtar), r.yerlesmeyen], [['E-2|20'], ['E-1|20', 'E-1|30']]);
    assert.equal(r.nedenler['E-1|30']!.metin, 'Önceki adım (E-1 OP 20) yerleşmedi.');
    const sabit = { anahtar: 'E-1|20', makineId: 100, baslangic: '2026-10-19T08:00:00.000Z', bitis: '2026-10-19T08:30:00.000Z' };
    const s = await coz(k, istekOf(['E-1|30', 'E-2|20'], 30, { sabitler: [sabit] }));
    assert.deepEqual(s.yerlesmeyen, []);
    assert.equal(s.yerlesimler.find((y) => y.anahtar === 'E-1|30')!.baslangic, '2026-10-19T08:30:00.000Z', 'sabit ardılın bitişinden sonra');
  });

  test('sonsuz bitişli plan sınırda hâlâ reddedilir', () => {
    assert.throws(() => motorPlaniDenetle({ ops: { x: { m: '100', S: 1, C: Infinity } } }), /geçersiz sonuç/);
  });

  test('vardiya tanımlanınca ardıl süren işin bitişinden sonra başlar', async () => {
    const r = await coz(kaynak({ vardiyali: true }), istekOf(['E-1|20', 'E-2|20']));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(r.yerlesimler.find((y) => y.anahtar === 'E-1|20')!.baslangic, '2026-10-19T05:30:00.000Z', 'kalan 30 dakika 08:00 vardiyasında işlenir');
  });

  test('bütün adedi sayılmış süren iş vardiyasız tezgâhta da ardılını bekletmez', async () => {
    const r = await coz(kaynak({ kalanDk: 0 }), istekOf(['E-1|20'], 0));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(r.yerlesimler[0]!.baslangic, '2026-10-19T05:00:00.000Z');
  });

  test('kalanı kurulu takvimi aşan süren iş takvimi büyütür, bitişi sonludur', async () => {
    // Günde 8 saatten 300 iş günü: ilk kurulan takvime sığmaz.
    const r = await coz(kaynak({ vardiyali: true, kalanDk: 300 * 480 }), istekOf(['E-2|20', 'E-1|20'], 300 * 480));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.ok(Date.parse(r.yerlesimler.find((y) => y.anahtar === 'E-1|20')!.baslangic) > Date.parse('2027-12-01T00:00:00Z'));
    assert.equal(r.yerlesimler.find((y) => y.anahtar === 'E-2|20')!.baslangic, '2026-10-19T05:00:00.000Z');
  });

  // Planlama sayfasının hesabı: planın kendisi süren işi taşır, neden Kokpit'in "vardiya yok" tanısıdır.
  const sayfa = (k: ReturnType<typeof kaynak>) => {
    let calisma: Record<string, unknown> = k.calisma;
    let g = planGirdisi({ ...k, calisma, bugun: '2026-10-19' })!;
    for (let i = 0; i < 4 && g.S['dataVer'] !== calisma['dataVer']; i++) { calisma = g.S; g = planGirdisi({ ...k, calisma, bugun: '2026-10-19' })!; }
    return { calisma: g.S, st: g.st };
  };
  type Neden = { kod: string; oncul?: string; tani?: { alt: string; m: string | null } };
  for (const secenekli of [false, true]) test(`baştan kurma${secenekli ? ' (işin vardiyalı seçeneği de var)' : ''}: süren iş nedeniyle yerleşmeyenlerde, ardılı onu bekler`, async () => {
    const k = kaynak({ secenekli });
    const z = await degerlendirmeYap({ ...k, calisma: sayfa(k).calisma, bugun: '2026-10-19', istek: { tur: 'plan-kur' } } as unknown as Parameters<typeof degerlendirmeYap>[0], Date.parse('2026-10-19T05:00:00Z'));
    assert.ok(z !== null && 'sonuc' in z, JSON.stringify(z));
    const p = z.sonuc['plan'] as { ops: Record<string, { S: number; C: number }>; fail: string[]; failNeden: Record<string, Neden> };
    for (const [id, r] of Object.entries(p.ops)) assert.ok(Number.isFinite(r.C), id);
    const suren = p.fail.find((id) => p.failNeden[id]?.kod === 'zaman' && id.startsWith('1.'))!;
    assert.deepEqual([p.failNeden[suren]!.tani!.alt, p.failNeden[suren]!.tani!.m], ['vardiya', '200']);
    const ardil = p.fail.find((id) => id.startsWith('1.') && id !== suren)!;
    assert.deepEqual([p.failNeden[ardil]!.kod, p.failNeden[ardil]!.oncul], ['oncul', suren]);
    assert.equal(Object.keys(p.ops).filter((id) => id.startsWith('2.')).length, secenekli ? 2 : 0, 'öteki emir yapılabildiği tezgâhta planda');
  });

  // Vardiya, plan kaydedildikten sonra silindi ve sayım geldi: kayıtlı planın süren işi de aynı kuraldan geçer.
  for (const istek of [{ tur: 'plan-uygula', isler: ['2'] }, { tur: 'plan-uygula', isler: ['*'] }, { tur: 'plan-iyilestir' }, { tur: 'plan-secenekleri' }, { tur: 'termin-secenekleri', siparisId: '2' }, { tur: 'one-al', siparisId: '2' }] as const) {
    test(`kayıtlı planın hesabı: ${JSON.stringify(istek)}`, async () => {
      const once = kaynak({ vardiyali: true }), an = Date.parse('2026-10-19T05:00:00Z');
      const hesap = async (k: ReturnType<typeof kaynak>, calisma: unknown, i: unknown) => {
        const z = await degerlendirmeYap({ ...k, calisma, bugun: '2026-10-19', istek: i } as unknown as Parameters<typeof degerlendirmeYap>[0], an);
        assert.ok(z !== null && 'sonuc' in z, JSON.stringify(z));
        return z;
      };
      const { calisma } = sayfa(once);
      const kurulu = await hesap(once, calisma, { tur: 'plan-kur' });
      const plan = kurulu.sonuc['plan'] as { ops: Record<string, unknown>; fail: string[] };
      assert.deepEqual([Object.keys(plan.ops).length, plan.fail], [4, []]);
      const sonra = kaynak();
      let S: Record<string, unknown> = { ...calisma, plan: { ...plan, dataVer: calisma['dataVer'] } };
      for (let i = 0; i < 4; i++) { const g = planGirdisi({ ...sonra, calisma: S, bugun: '2026-10-19' })!; const dur = g.S['dataVer'] === S['dataVer']; S = g.S; if (dur) break; }
      const saat = (ops: Record<string, unknown>) => { const { S: b, C: e } = ops['1.10'] as { S: number; C: number }; return [b, e]; };
      assert.deepEqual(saat((S['plan'] as { ops: Record<string, unknown> }).ops), saat(plan.ops), 'sayım, bitişi bilinmeyen işin kayıtlı yerini bozmaz');
      S = { ...S, plan: { ...plan, ...(S['plan'] as object), dataVer: S['dataVer'] } };
      const z = await hesap(sonra, S, istek);
      // Sonsuz sayı JSON'da null olur, saat alanı null kabul etmez: taşınan biçim de sınanır.
      JSON.stringify(z.sonuc, (alan, v: unknown) => { assert.ok(typeof v !== 'number' || Number.isFinite(v), alan); return v; });
      degerlendirmeSonucu.parse(JSON.parse(JSON.stringify(z.sonuc)));
      if (istek.tur !== 'plan-uygula') return;
      const p = z.sonuc['plan'] as { ops: Record<string, unknown>; fail: string[]; failNeden: Record<string, Neden> };
      assert.deepEqual([p.ops['1.10'], p.fail.includes('1.10'), p.failNeden['1.10']?.tani?.alt], [undefined, true, 'vardiya']);
    });
  }

  test('plana göre süren, başlatılmamış iş vardiyasız kalan tezgâhta planı bozmaz; nedeniyle yerleşmeyenlere yazılır', () => {
    const { st } = sayfa(kaynak({ suren: false }));
    const m = motorYukle();
    const durum = m.stHazirla({ ...st, now: 10 });
    const id = (m.compile(durum) as { ops: { id: string }[] }).ops.find((o) => o.id.startsWith('1.'))!.id;
    const taban = { ops: { [id]: { id, job: '1', m: '200', S: 9, Su: 9, C: 11, lot1: 11, su: 0, run: 1 } }, fail: [] } as unknown as MotorPlani;
    const p = m.schedule(durum, 'sabit', taban);
    for (const [k, r] of Object.entries(p.ops)) assert.ok(Number.isFinite(r.C), k);
    assert.ok((p.fail ?? []).includes(id));
    assert.equal(p.ops[id], undefined);
  });

  test('ardılı elle kilitliyse baştan dağıtım süren işi başka tezgâha koymaz; kilitli iş yerinde kalır', () => {
    const { st } = sayfa(kaynak({ secenekli: true }));
    const m = motorYukle();
    const durum = m.stHazirla({ ...st, now: 8 });
    const [suren, ardil] = (m.compile(durum) as { ops: { id: string }[] }).ops.filter((o) => o.id.startsWith('1.')).map((o) => o.id) as [string, string];
    const p = m.schedule({ ...durum, locks: { [ardil]: { m: '100', S: 12 } } }, 'dagit', null);
    assert.equal(p.ops[suren], undefined);
    assert.equal(p.ops[ardil]!.S, 12);
  });
});

describe('4869: vardiyası tanımsız tezgâhta süren iş (gerçek PostgreSQL)', () => {
  const { c, vt, tamam, yeniAdim, isEmirleriAc, planOku, durum } = planTestOrtami();
  const kuyruk = (makineId: number, p: PlanCevabi, isler: readonly number[]) => ({ kuyruklar: [{
    kaynak: { tur: 'makine', id: makineId }, baslangic: ileriAn(1, 8).toISOString(),
    isler: isler.map((id) => { const x = [...p.yerlesmemis, ...p.yerlesimler].find((y) => y.isEmriId === id)!; return { emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false }; }),
  }] });

  test('kuyruk yaz öteki emri yazar; süren iş çalışır kalır ve nedeni görünür; yazılı yeri silinmez, uyarır', async () => {
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'SV-IM', ad: 'Vardiyasiz merkez', aciklama: null });
    const istasyonId = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'SV-A', ad: 'Vardiyasiz istasyon', isMerkeziId: merkez.id })).id;
    const makineId = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'SV-MA', ad: 'Vardiyasiz makine', istasyonId })).id;
    const { operatorId, makineA } = durum();
    await vt().tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyonId]));
    const [suren, ardil] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineId } }), yeniAdim()], 10) as [number, number];
    const oteki = await isEmirleriAc([yeniAdim(), yeniAdim()], 10);
    const op = (await vt().tx((db) => kullaniciYukle(db, operatorId)))!;
    const emirId = (await vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [suren])))!.u;
    await vt().tx((db) => emirBaslat(db, op, emirId));

    const r = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', kuyruk(makineA, await planOku(), [...oteki, ardil]));
    assert.equal(r.yazilan, 2);
    assert.deepEqual(r.yerlesmeyen!.map((x) => [x.opNo, x.nedenKodu]), [[20, 'oncul']]);
    assert.match(r.yerlesmeyen![0]!.neden, /OP 10\) vardiyası tanımsız tezgâhta sürüyor/);
    const p = await planOku(r.taslak);
    assert.deepEqual(p.yerlesimler.map((y) => y.isEmriId).sort(), [...oteki].sort());
    const kalan = (id: number) => p.yerlesmemis.find((x) => x.isEmriId === id)!;
    assert.deepEqual([kalan(suren).durum, kalan(suren).neden], ['basladi', 'Tezgâhın vardiyası tanımsız.']);
    assert.equal(kalan(ardil).neden, 'Önceki adım (OP 10) vardiyası tanımsız tezgâhta sürüyor; bitişi bilinmediği için bekliyor.');

    // Vardiya iş planlandıktan sonra silinmiş gibi: süren işin canlı planda yeri var.
    await vt().tx((db) => db.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, kilitli, dondurulmus, elle_kaynak, yazan_kisi_id)
      VALUES ($1, $2, $3, $4, false, false, false, $5)`, [suren, makineId, ileriAn(1, 8), ileriAn(1, 9), operatorId]));
    await vt().tx((db) => db.sorgu("UPDATE plan_yerlesimi SET baslangic = now() - interval '2 hours', bitis = now() + interval '1 hour' WHERE is_emri_id = $1", [suren]));
    const canli = await planOku();
    const y = canli.yerlesimler.find((x) => x.isEmriId === suren)!;
    assert.ok(y.uyarilar.includes('Tezgâhın vardiyası tanımsız; iş sürüyor, bitişi bilinmediği için sonraki adımı yerleşmez.'), JSON.stringify(y.uyarilar));
    assert.equal(canli.yerlesmemis.find((x) => x.isEmriId === ardil)!.neden, kalan(ardil).neden);
  });
});
