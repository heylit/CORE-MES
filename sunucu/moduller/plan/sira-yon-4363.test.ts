import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu, type DegerlendirmeIstegi, type DegerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi, yeniCalisma } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import { siraUygula, yenidenPlanlaUygula, yonUygula } from './taslak-kurallar.ts';

// 4363 (kullanıcı kartı 10.12): elle plan sırası (4211) ve emrin yönü (3282 1c) değişikliği uygulayınca plana girer; arama sırayı bozmaz;
// bölge yalnız "Dondurulmuş bölge" ayarıdır (w.dondurma); geri planlanamayan ve sırası tutulamayan emir uyarı alır. Veriler uydurmadır.
// Şimdi pazartesi 19.10 08:00 (tesis), vardiya 08:00-16:00, hafta içi.

const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
const adim = (p: string, seq: number, st: string, cycle: number) => ({ id: `${p}-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId: st, setup: 0, cycle, alts: [], altTimes: {}, ins: [] });
const emir = (id: string, item: string, qty: number, due: string) => ({ id, no: `E-${id}`, itemId: item, qty, start: '2026-10-19', due, priority: 2, status: 'serbest' });
// 50: tek adım torna (60 dk); 51: freze (120 dk) sonra torna (30 dk).
const kayit = (orders: ReturnType<typeof emir>[]) => ({
  version: 7, savedAt: 9,
  items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul' }, { id: '51', code: 'MM-2', name: 'Ornek burc', type: 'mamul' }],
  opdefs: [{ id: '13', name: 'Tornalama' }],
  machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', plan: tezgah('100', '10') }, { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', plan: tezgah('200', '20') }],
  routes: { 50: { base: null, steps: [adim('50', 10, '10', 60)] }, 51: { base: null, steps: [adim('51', 10, '20', 120), adim('51', 20, '10', 30)] } },
  orders,
});
const KAYNAK = {
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }, { id: '20', code: 'FRZ', name: 'Freze', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
    machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }, { id: '200', code: 'F1', name: 'Freze 1', stationId: '20', status: 'aktif', aktif: true }],
    people: [],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
};
const AN = Date.parse('2026-10-19T05:00:00Z');
type Is = { job: string; m: string; S: number; C: number };
type Kayit = ReturnType<typeof kayit>;

// Kayıtlı plan: aynı girdiyle kural tabanlı plan (sayfanın kaydettiği biçimin en azı); w ve kilitler çalışmaya sonradan yazılır.
function planli(k: Kayit, w: Record<string, unknown> = {}, ek: Record<string, unknown> = {}): Record<string, unknown> {
  let S: Record<string, unknown> = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 1 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  let g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' });
  for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' }); }
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null);
  return { ...S, ...ek, w: { ...(S['w'] as object), ...w }, plan: { ops: p.ops, fail: [], J: {}, dataVer: S['dataVer'] } };
}
async function uygula(c: Record<string, unknown>, k: Kayit, isler: string[] | null, an = AN): Promise<{ ops: Record<string, Is>; warn: { t: string; j?: string; txt: string }[]; ms: number }> {
  const t0 = Date.now();
  const istek: DegerlendirmeIstegi = isler === null ? { tur: 'plan-kur' } : { tur: 'plan-uygula', isler };
  const r = await degerlendirmeYap({ calisma: c, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19', istek }, an);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s: DegerlendirmeSonucu = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'plan-uygula' && s.tur !== 'plan-kur') return assert.fail(s.tur);
  return { ops: s.plan['ops'] as Record<string, Is>, warn: (s.plan['warn'] ?? []) as { t: string; j?: string; txt: string }[], ms: Date.now() - t0 };
}
// Sıra ve yön komutu bekleyen satırı kilitsiz yazar (taslak-kurallar); dizme o emirlerde dondurma bölgesinin geçici kilidini tutmaz.
const kilitsiz = (c: Record<string, unknown>, isler: string[]) => ({ ...c, bekleyen: [{ id: 'ORN-k', ne: 'Plan sırası değişti', ayrinti: '', kim: '', t: 1, isler, geri: [], kilitsiz: true }] });
const sirasi = (ops: Record<string, Is>, m: string) => Object.values(ops).filter((r) => r.m === m).sort((a, b) => a.S - b.S).map((r) => r.job);
const ilk = (ops: Record<string, Is>, job: string) => Math.min(...Object.values(ops).filter((r) => r.job === job).map((r) => r.S));
const ops0 = (c: Record<string, unknown>) => (c['plan'] as { ops: Record<string, Is> }).ops;

describe('4363: elle sıra dizmeye girer', () => {
  // Kural terminle O1, O2, O3 der (her biri 2 saat torna).
  const K3 = kayit([emir('O1', '50', 2, '2026-10-20'), emir('O2', '50', 2, '2026-10-21'), emir('O3', '50', 2, '2026-10-22')]);

  test('T1: sıra O3 > O1, bütün plan yeniden dizilir: torna O3, O1, sonra listede olmayan O2', async () => {
    const c = planli(K3, { sira: ['O3', 'O1'] });
    assert.deepEqual(sirasi(ops0(c), '100'), ['O1', 'O2', 'O3'], 'kayıtlı plan kural sırasında');
    const r = await uygula(kilitsiz(c, ['*']), K3, ['*']);
    assert.deepEqual(sirasi(r.ops, '100'), ['O3', 'O1', 'O2']);
    assert.equal(r.warn.filter((w) => w.t === 'sira').length, 0, JSON.stringify(r.warn));
  });

  test('T2: yalnız sırası değişen emirler dizilir; donuk bölge (2 sa) dışındaki yakın iş eski 24 saatlik denge bölgesinde kilitli kalmaz', async () => {
    const c = planli(K3, { sira: ['O3', 'O2'], dondurma: 2 });
    const r = await uygula(kilitsiz(c, ['O2', 'O3']), K3, ['O2', 'O3']);
    assert.deepEqual(sirasi(r.ops, '100'), ['O1', 'O3', 'O2'], 'O1 donuk bölgede yerinde; O3 O2nin önüne geçer');
  });

  test('T8: dondurma bölgesi O2yi de kapsarsa O2 yerinde kalır (bölge kilitten bağımsız tutulur); ekranı olmayan w.denge etkisizdir', async () => {
    const c = planli(K3, { sira: ['O3', 'O2'], dondurma: 4, denge: 'otomatik' });
    const r = await uygula(kilitsiz(c, ['O2', 'O3']), K3, ['O2', 'O3']);
    assert.deepEqual(sirasi(r.ops, '100'), ['O1', 'O2', 'O3']);
  });

  test('T10: dondurulmuş bölge 0 (varsayılan) iken kişinin isteği olmayan dizmede de geçici kilit yoktur; 4 saatte bölge yakın işleri tutar', async () => {
    const c = planli(K3, { sira: ['O3', 'O1'] });
    assert.deepEqual(sirasi((await uygula(c, K3, ['*'])).ops, '100'), ['O3', 'O1', 'O2']);
    const d = planli(K3, { sira: ['O3', 'O1'], dondurma: 4 });
    const r = await uygula(d, K3, ['*']);
    for (const id of ['O1.10', 'O2.10']) assert.equal(r.ops[id]!.S, ops0(d)[id]!.S, id);
  });

  test('T11 (Test): yeni çalışmanın Dondurulmuş bölgesi 0; bölge alanı olmayan çalışmada motor girdisi 0, yakın iş geçici kilitlenmez', async () => {
    assert.equal((yeniCalisma(null, null, '2026-10-19')['w'] as Record<string, unknown>)['dondurma'], 0);
    const c = planli(K3, { sira: ['O3', 'O1'] });
    const { dondurma: _, ...w } = c['w'] as Record<string, unknown>;
    const d = { ...c, w };
    const g = planGirdisi({ calisma: d, kayit: K3, kaynak: KAYNAK, bugun: '2026-10-19' });
    assert.equal((g?.st as { w: Record<string, unknown> } | undefined)?.w['dondurma'], 0);
    assert.deepEqual(sirasi((await uygula(d, K3, ['*'])).ops, '100'), ['O3', 'O1', 'O2']);
  });

  test('T3: arama elle sırayı bozan adayı almaz (gecikmeyi düşürse de); sınırlı sürede biter', async () => {
    // Altı emir; termin sırası E1..E6, elle sıra tam tersi: sıra her emri geciktirir, arama geri çevirmek ister.
    const l = Array.from({ length: 6 }, (_, i) => emir(`E${String(i + 1)}`, '50', 3, `2026-10-${String(19 + i)}`));
    const K = kayit(l);
    const c = planli(K, { sira: l.map((e) => e.id).reverse(), sure: 2 });
    const r = await uygula(kilitsiz(c, ['*']), K, ['*']);
    assert.deepEqual(sirasi(r.ops, '100'), ['E6', 'E5', 'E4', 'E3', 'E2', 'E1']);
    assert.ok(r.ms < 15_000, `${String(r.ms)} ms`);
  });

  test('T9 (Test): geride kalan iş elle sırayla yeniden dizilince hiçbir iş şimdiden önce başlamaz; sıra tutulur', async () => {
    // Şimdi 09:00: O1 (08-10) geride. Sıra O3 > O1: O3 geride işin anahtarını alır, anahtar şimdiye çekilir (geçmişte sabit kalmaz).
    const c = planli(K3, { sira: ['O3', 'O1'] });
    const r = await uygula(kilitsiz(c, ['*']), K3, ['*'], AN + 3_600_000);
    assert.deepEqual(sirasi(r.ops, '100'), ['O3', 'O1', 'O2']);
    const simdi = ilk(ops0(c), 'O1') + 1;
    for (const x of Object.values(r.ops)) assert.ok(x.S >= simdi - 1e-6, `${x.job} ${String(x.S)} >= ${String(simdi)}`);
  });

  test('T6: öncülü geç biten emrin önündeki boşluğa sığan iş girer; emrin sırası tutulamaz, plan nedenini söyler', async () => {
    // O9: freze 2 x 120 dk sonra torna. Sıra O9 > O1, ama O9 tornaya 4 saat sonra hazır; O1 tornada önce başlar.
    // O1 (2 saat) o boşluğa sığar; sığmasaydı tezgâh O9'u beklerdi (4824, emir-sirasi-yollari.test.ts; üç yolda aynı kural).
    const K = kayit([emir('O1', '50', 2, '2026-10-20'), emir('O9', '51', 2, '2026-10-22')]);
    const c = { ...planli(K, { sira: ['O9', 'O1'] }), plan: null };
    const r = await uygula(c, K, null);
    assert.deepEqual(sirasi(r.ops, '100'), ['O1', 'O9']);
    const u = r.warn.find((w) => w.t === 'sira' && w.j === 'O9');
    assert.ok(u, JSON.stringify(r.warn));
    assert.match(u.txt, /^O9: elle verilen sırada tutulamadı; öncülü O9\.10 .* bitiyor$/);
  });
});

describe('4363: emrin yönü geri', () => {
  // O1 2 sa, O2 2 sa, O3 2 sa: O3 bugün 13:00'te başlar (şimdiden 4 saat sonra). O3'ün termini 30.10.
  const K = kayit([emir('O1', '50', 2, '2026-10-20'), emir('O2', '50', 2, '2026-10-21'), emir('O3', '50', 2, '2026-10-30')]);

  test('T4a: eski 24 saatlik bölgede ama donuk bölge (2 sa) dışında: teslimden geriye dizilir, termine yakın başlar', async () => {
    const c = planli(K, { dondurma: 2, yonEmir: { O3: 'geri' } });
    const once = ilk(ops0(c), 'O3');
    const r = await uygula(c, K, ['O3']);
    assert.ok(ilk(r.ops, 'O3') > once + 5 * 24, `${String(ilk(r.ops, 'O3'))} > ${String(once)} + 5 gün`);
    assert.equal(r.warn.filter((w) => w.t === 'geri').length, 0, JSON.stringify(r.warn));
  });

  test('T4b: adımı donuk bölgede (6 sa) olan geri emir yerinde kalır, yarım kalmaz; plan nedenini söyler', async () => {
    const c = planli(K, { dondurma: 6, yonEmir: { O3: 'geri' } });
    const once = ilk(ops0(c), 'O3');
    const r = await uygula(c, K, ['O3']);
    assert.equal(ilk(r.ops, 'O3'), once);
    assert.ok(r.warn.some((w) => w.t === 'geri' && w.txt === 'O3: dondurulmuş bölgede adımı olduğu için geriye planlanmadı'), JSON.stringify(r.warn));
  });

  test('T4c (Test): sıra ya da yön komutunun kilitsiz satırı bölgenin kilidini düşürse de donuk bölgedeki geri emir yerinde kalır, uyarı alır', async () => {
    const satir = { id: 'ORN-k', ne: 'Emrin yönü değişti', ayrinti: '', kim: '', t: 1, isler: ['O3'], geri: [], kilitsiz: true };
    const c = { ...planli(K, { dondurma: 6, yonEmir: { O3: 'geri' } }), bekleyen: [satir] };
    const once = ilk(ops0(c), 'O3');
    const r = await uygula(c, K, ['O3']);
    assert.equal(ilk(r.ops, 'O3'), once);
    assert.ok(r.warn.some((w) => w.t === 'geri' && w.txt === 'O3: dondurulmuş bölgede adımı olduğu için geriye planlanmadı'), JSON.stringify(r.warn));
  });

  test('T5b (Risk r1): yönü geri olan istenmeyen emir canlıdaki gibi geri yerindedir (5318), donuk bölgede adımı yoksa uyarı almaz', async () => {
    const c = planli(K, { dondurma: 2, yonEmir: { O3: 'geri' } });
    const r = await uygula(c, K, ['O1']);
    assert.ok(ilk(r.ops, 'O3') > ilk(ops0(c), 'O3'));
    assert.equal(ilk(r.ops, 'O3'), ilk((await uygula(c, K, ['O3'])).ops, 'O3'));
    assert.equal(r.warn.filter((w) => w.t === 'geri').length, 0, JSON.stringify(r.warn));
  });

  test('T5: elle kilitli adımı olan geri emir yerinde kalır; plan nedenini söyler', async () => {
    const c0 = planli(K, { dondurma: 0, yonEmir: { O3: 'geri' } });
    const r3 = ops0(c0)['O3.10']!;
    const c = { ...c0, locks: { 'O3.10': { m: r3.m, S: r3.S } } };
    const r = await uygula(c, K, ['O3']);
    assert.equal(ilk(r.ops, 'O3'), r3.S);
    assert.ok(r.warn.some((w) => w.t === 'geri' && w.txt === 'O3: başlamış ya da kilitli adımı olduğu için geriye planlanmadı'), JSON.stringify(r.warn));
  });
});

describe('4363: komutların bekleyen satırı kilitsizdir', () => {
  const k = { kim: 'ORN-Planlamaci', sayfa: 'Kokpit', t: 1, kilitYetkisi: true };
  const calisma = (ek: Record<string, unknown> = {}) => ({
    dataVer: 3, kapali: [], locks: { 'S1.10': { m: 'T1', S: 8 } }, w: { dondurma: 4, mat: 'uyari' }, param: { tampon: false },
    plan: { dataVer: 3, ops: { 'S1.10': { m: 'T1', S: 8, job: 'S1' }, 'S2.10': { m: 'T1', S: 16, job: 'S2' } } },
    D: { siparisler: [{ id: 'S1' }, { id: 'S2' }] }, ...ek,
  });
  type Satir = { kilitsiz?: true; isler: string[] };
  const son = (r: ReturnType<typeof siraUygula>): Satir => { assert.ok(!('hata' in r) && r.degisti); return (r.deger as { bekleyen: Satir[] }).bekleyen.at(-1)!; };

  test('T7: sıra, yön ve baştan kur (elle kilit kalkmasa da) satırı kilitsiz yazar; elle kilit yalnız kilit kaldırmayla kalkar', () => {
    assert.equal(son(siraUygula(calisma(), ['S2', 'S1'], ['S1', 'S2'], k)).kilitsiz, true);
    assert.equal(son(yonUygula(calisma(), 'S2', 'geri', k)).kilitsiz, true);
    const b = yenidenPlanlaUygula(calisma(), ['*'], k, false);
    assert.equal(son(b).kilitsiz, true);
    assert.ok(!('hata' in b) && 'S1.10' in (b.deger as { locks: object }).locks, 'elle kilit durur');
  });
});
