import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  ayarCevir, canliSaatFarki, calismaDurdurulanlari, calismaEkMesaisi, calismaElleBolmeleri, calismaFarki, farkYerleri, saatiDegisenler, calismaIsleri, calismaElleSirasi, calismaKilitleri, calismaKuyruklari, durdurmaBekleyenler, durusOkumaSonuYaz, ekAdimlariKat, ekAdimMi, hedefsizCalismaIsi, yazilmayanUyarilari, yazilmazCalisanIs, yakinsamadiUyarisi, kaymaNedeni, planAni,
  taslaktanCalismaya,
} from './planlama-kurallar.ts';

// Planlama çalışmasının saf kuralları (658 b: Reçete ve Rota'dan taşındı; test kimlikleri aynı kaldı).
describe('planlama kuralları: plan ayarı', () => {
  test('RR-K20: plan ayarı prototipin settings adlarına çevrilir (kural, yön, tampon, dondurma, personel kısıtı, taslak emirler)', () => {
    assert.deepEqual(ayarCevir({ kural: 'fifo', yon: 'geri', tamponGun: 1.5, dondurmaGun: 3, personelKisiti: true, taslakEmirler: true }),
      { rule: 'fifo', dir: 'geri', buffer: 1.5, freezeDays: 3, peopleLimit: true, planDrafts: true });
  });
});


// 499 a, 503 a: çalışma planının plan modülüne yazılacak işleri, canlıyla farkı ve kuyrukları (sayfanın soKuyruklari ve paFark'ı). Uydurma.
describe('planlama kuralları: duruşların okunduğu pencerenin sonu', () => {
  test('okunan gün çalışmaya yazılır, öteki alanlar ve girdi nesnesi değişmez; okunmadıysa çalışmadaki değer kalır', () => {
    const c = { surum: 2, down: [{ m: '1' }], durusOkumaSonu: '2027-01-01' };
    assert.deepEqual(durusOkumaSonuYaz(c, '2027-11-23'), { surum: 2, down: [{ m: '1' }], durusOkumaSonu: '2027-11-23' });
    assert.equal(c.durusOkumaSonu, '2027-01-01');
    assert.deepEqual(durusOkumaSonuYaz({ surum: 2 }, '2027-11-23'), { surum: 2, durusOkumaSonu: '2027-11-23' });
    for (const okunmadi of [null, undefined, '', '23.11.2027', '2027-11-23 08:00', 20271123]) assert.equal(durusOkumaSonuYaz(c, okunmadi), c);
    assert.equal(durusOkumaSonuYaz(null, '2027-11-23'), null);
  });
});

describe('planlama kuralları: çalışma planı ve canlı plan', () => {
  const kimlik = { '1.10': 'E1|10', '1.20': 'E1|20', '2.10': 'E2|10', '3.10': 'E3|10', '4.10': 'E4|10' };
  const ops = [
    { id: '1.10', m: '5', S: 10, C: 11, bitti: false },
    { id: '1.20', m: '@7', S: 12, C: 30, bitti: false },
    { id: '2.10', m: '5', S: 8, C: 9, bitti: true },
    { id: '3.10', m: 'K2', S: 8, C: 9, bitti: false },
    { id: '4.10', m: '6', S: 8, C: 9, bitti: false },
    { id: '5.10', m: 'kisi-4', S: 9, C: 10, bitti: false },
    { id: '9.10', m: '5', S: 1, C: 2, bitti: false },
  ];
  test('3484 c: ufka taşan işin tarihleri gerçektir; canlıya yazılır, uyarı yazılmaz', () => {
    const r = calismaIsleri([{ id: '1.10', m: '5', S: 10, C: 11, bitti: false, ufukDisi: 4 }, { id: '4.10', m: '6', S: 8, C: 9, bitti: false }], kimlik, new Set(['E1|10', 'E4|10']));
    assert.deepEqual(r.yazilacak.map((i) => i.anahtar), ['E1|10', 'E4|10']);
    assert.deepEqual(r.yazilamaz, []);
    assert.equal(r.uyarilar.length, 0);
  });
  test('RR-499-1, B-2500-2: biten ve fason iş dokunulmaz; kişi tezgâhı (kisi-<id>) yazılır; tanınmayan kaynak, karşılıksız ve planlanacak olmayan iş yazılamaz', () => {
    const r = calismaIsleri(ops, { ...kimlik, '5.10': 'E5|10' }, new Set(['E1|10', 'E3|10', 'E5|10']));
    assert.deepEqual(r.yazilacak, [
      { k: '1.10', anahtar: 'E1|10', kaynak: { tur: 'makine', id: 5 }, S: 10, C: 11 }, { k: '5.10', anahtar: 'E5|10', kaynak: { tur: 'kisi', id: 4 }, S: 9, C: 10 },
    ]);
    assert.deepEqual(r.yazilamaz.sort(), ['9.10', 'E3|10', 'E4|10']);
    assert.deepEqual([...r.dokunulmaz].sort(), ['E1|20', 'E2|10']);
  });
  test('4838: saati değişen iş; taşınanda bir dakika, ötekilerde yarım saat aranır, şimdiden önceki saat fark sayılmaz', () => {
    const an = (dk: number) => new Date(Date.UTC(2026, 9, 19, 8, dk)).toISOString();
    const m = { tur: 'makine' as const, id: 5 };
    const is = (k: string, dk: number) => ({ k, anahtar: k, kaynak: m, S: 8 + dk / 60, C: 9 + dk / 60 });
    const baslangic = '2026-10-19';
    const sifir = Date.parse(planAni(baslangic, 8));
    const canli = (l: Record<string, number>) => new Map(Object.entries(l).map(([k, dk]) => [k, [{ kaynak: m, baslangic: new Date(sifir + dk * 60_000).toISOString() }]]));
    const isler = [is('a', 60), is('b', 60), is('c', 60), is('d', 60), is('e', 60)];
    const c = canli({ a: 0, b: 40, c: 59, d: 59, f: 0 });
    assert.deepEqual(saatiDegisenler(isler, new Set(['b']), c, baslangic, 0, new Set(['c'])).map((x) => x.k), ['a', 'c'], 'b zaten farklı, d payın içinde, e canlıda yok');
    assert.deepEqual(saatiDegisenler(isler, new Set(), c, baslangic, sifir + 60 * 60_000, new Set(['a'])), [], 'ikisi de geçmişte');
    const parcali = new Map([['a', [{ kaynak: m, baslangic: an(50) }, { kaynak: m, baslangic: an(10) }]]]);
    assert.equal(farkYerleri('a', isler, parcali, baslangic).eski?.baslangic, an(10), 'bölünmüş işte ilk parça');
    assert.deepEqual(farkYerleri('yok', isler, parcali, baslangic), { eski: null, yeni: null });
  });
  test('RR-499-2: fark türleri; saat kıyaslanmaz, tezgâhtaki sıra en az işle işaretlenir', () => {
    const an = (dk: number) => new Date(Date.UTC(2026, 9, 19, 8, dk)).toISOString();
    const is = (k: string, S: number, makineId = 5) => ({ k, anahtar: `${k.toUpperCase()}|10`, kaynak: { tur: 'makine' as const, id: makineId }, S, C: S + 1 });
    const m = (id: number) => ({ tur: 'makine' as const, id });
    const isler = [is('a', 1), is('b', 2), is('c', 3), is('d', 4), is('e', 5), is('t', 1, 6), is('y', 1)];
    const canli = new Map([
      // canlıda sıra a, c, d, b, e: çalışmada b öne alınmış; yalnız b işaretlenir. Saatler çalışmadan çok farklı, sayılmaz.
      ['A|10', [{ kaynak: m(5), baslangic: an(0) }]], ['C|10', [{ kaynak: m(5), baslangic: an(10) }]], ['D|10', [{ kaynak: m(5), baslangic: an(20) }]],
      ['B|10', [{ kaynak: m(5), baslangic: an(30) }]], ['E|10', [{ kaynak: m(6), baslangic: an(0) }, { kaynak: m(5), baslangic: an(40) }]],
      ['T|10', [{ kaynak: m(5), baslangic: an(0) }, { kaynak: { tur: 'kisi' as const, id: 5 }, baslangic: an(0) }]],
      ['F|10', [{ kaynak: m(5), baslangic: an(50) }]], ['G|10', [{ kaynak: m(5), baslangic: an(60) }]],
    ]);
    const f = calismaFarki(isler, new Set(['G|10']), canli, (x) => (x === 'F|10' ? 'f' : null), '2026-10-19');
    assert.deepEqual(f.isler, [
      { k: 't', anahtar: 'T|10', tur: 'tezgah' }, { k: 'y', anahtar: 'Y|10', tur: 'yeni' }, { k: 'b', anahtar: 'B|10', tur: 'sira' },
      { k: 'f', anahtar: 'F|10', tur: 'eksik' },
    ]);
    assert.deepEqual([f.tezgah, f.sira, f.yeni, f.eksik], [1, 1, 1, 1]);
    assert.deepEqual(calismaFarki([is('a', 1), is('b', 9)], new Set(), new Map([['A|10', [{ kaynak: m(5), baslangic: an(0) }]], ['B|10', [{ kaynak: m(5), baslangic: an(1) }]]]), () => null, '2026-10-19').isler, []);
  });
  test('4837: çalışmada aynı anda başlayan işlerin canlıdaki dizilişi fark değildir; arkadan gelen iş öne geçtiyse farktır', () => {
    const kisi = { tur: 'kisi' as const, id: 4 };
    const is = (k: string, S: number) => ({ k, anahtar: `${k}|10`, kaynak: kisi, S, C: S + 1 });
    const canli = (sira: string[]) => new Map(sira.map((k, n) => [`${k}|10`, [{ kaynak: kisi, baslangic: new Date(Date.UTC(2026, 9, 19, 8 + n)).toISOString() }]] as const));
    // Yazım kuyruğu kayıttaki sırayı (c, a, b) korur; kimlik sırasıyla kıyas yayından sonra da fark bırakıyordu.
    const isler = [is('c', 5), is('a', 5), is('b', 5), is('d', 6)];
    assert.deepEqual(calismaFarki(isler, new Set(), canli(['c', 'a', 'b', 'd']), () => null, '2026-10-19').isler, []);
    assert.deepEqual(calismaFarki(isler, new Set(), canli(['d', 'c', 'a', 'b']), () => null, '2026-10-19').isler.map((x) => [x.k, x.tur]), [['d', 'sira']]);
  });
  test('5518: başka işin arkasına geçmesiyle yeri ve saati değişmeyen iş fark değildir', () => {
    const m = { tur: 'makine' as const, id: 5 }, baslangic = '2026-10-19';
    const is = (k: string, S: number) => ({ k, anahtar: `${k}|10`, kaynak: m, S, C: S + 1 });
    const canli = new Map([['X|10', [{ kaynak: m, baslangic: planAni(baslangic, 8) }]], ['Y|10', [{ kaynak: m, baslangic: planAni(baslangic, 10) }]]]);
    assert.deepEqual(calismaFarki([is('Y', 10), is('X', 20)], new Set(), canli, () => null, baslangic).isler.map((x) => [x.k, x.tur]), [['X', 'sira']]);
  });
  test('4730: hedefi 0 olan iş hedefsizdir; hedefi olan ya da adedi bilinmeyen iş değildir', () => {
    const adet = new Map([['E1|10', 0], ['E1|20', 1]]);
    assert.deepEqual(['E1|10', 'E1|20', 'E1|30'].map((anahtar) => hedefsizCalismaIsi({ anahtar }, adet)), [true, false, false]);
  });
  test('4730: yazılmayan iş adıyla ve nedeniyle söylenir; on işten sonrası sayıyla', () => {
    const l = Array.from({ length: 12 }, (_, i) => ({ emirNo: `ORN-${String(i + 1)}`, opNo: 20, neden: 'Neden.' }));
    assert.deepEqual(yazilmayanUyarilari([]), []);
    assert.deepEqual(yazilmayanUyarilari(l.slice(0, 1)), ['ORN-1 OP 20 plana yazılmadı. Neden.']);
    assert.equal(yazilmayanUyarilari(l.slice(0, 10)).length, 10);
    assert.deepEqual(yazilmayanUyarilari(l).slice(9), ['ORN-10 OP 20 plana yazılmadı. Neden.', '2 iş daha plana yazılmadı; nedenleri Veri Sağlığı sayfasının Planlanamayan emirler bölümündedir.']);
  });
  test('4821: üst sınırda oturmayan yazım emri, adımı ve varsa parçayı söyler', () => {
    assert.match(yakinsamadiUyarisi({ emirNo: 'ORN-1', opNo: 40, parca: null }), /^ORN-1 OP 40 öncülünün arkasına yerleştirilemedi/);
    assert.match(yakinsamadiUyarisi({ emirNo: 'ORN-1', opNo: 40, parca: 2 }), /^ORN-1 OP 40 parça 2 öncülünün/);
  });
  test('4741: ek adım onu ilk bekleyen işin önüne girer, zincirde sırası korunur; bekleyeni yoksa şimdiye', () => {
    const m = { tur: 'makine' as const, id: 5 };
    const is = (anahtar: string, S: number) => ({ k: anahtar, anahtar, kaynak: m, S, C: S + 1 });
    const r = ekAdimlariKat([is('A|10', 1), is('A|20', 7), is('B|10', 5)], [
      { anahtar: 'A|12', kaynak: m, sureDk: 30, ardillar: ['A|14'] }, { anahtar: 'A|14', kaynak: m, sureDk: 60, ardillar: ['A|20'] },
      { anahtar: 'C|12', kaynak: m, sureDk: 60, ardillar: ['C|20'] },
    ], 3);
    assert.deepEqual(r.toSorted((x, y) => x.S - y.S).map((x) => x.anahtar), ['A|10', 'C|12', 'B|10', 'A|12', 'A|14', 'A|20']);
    assert.deepEqual(r.map((x) => ekAdimMi(x.k)), [false, false, false, true, true, true]);
    assert.equal(r.find((x) => x.anahtar === 'C|12')!.C, 4);
    // 4744: Kokpit'in gösterdiği başlangıç geçer; plan eskiyse bile ek adım ardılının arkasına düşmez.
    const y = (S: number) => ekAdimlariKat([is('A|20', 7)], [{ anahtar: 'A|12', kaynak: m, sureDk: 60, ardillar: ['A|20'] }], 3, new Map([['A|12', S]])).at(-1)!.S;
    assert.equal(y(4), 4);
    assert.ok(y(9) < 7);
  });
  test('4737: çalışan adım yazılmaz; canlıda da bölünmüşse payları yazılabilir', () => {
    const c = new Set(['A|10']);
    const parca = { no: 1, adet: 3 };
    assert.deepEqual([
      yazilmazCalisanIs({ anahtar: 'A|10' }, c, 0), yazilmazCalisanIs({ anahtar: 'A|10' }, c, 1), yazilmazCalisanIs({ anahtar: 'A|10', parca }, c, 1),
      yazilmazCalisanIs({ anahtar: 'A|10', parca }, c, 2), yazilmazCalisanIs({ anahtar: 'B|10' }, c, 0),
    ], [true, true, true, false, false]);
  });
  test('RR-503-1, B-2500-1/-2: kuyruk kaynak başına başlangıç sırasıyla; kuyruk başı şimdiden önce olmaz; önizleme çalışmanın saati; kilitli iş sabit', () => {
    const b = '2026-10-19';
    const simdi = Date.parse(planAni(b, 9));
    const { kuyruklar: q, sabitler } = calismaKuyruklari(b, [
      { k: 'x', anahtar: 'E-1|20', kaynak: { tur: 'makine', id: 5 }, S: 12, C: 13 }, { k: 'y', anahtar: 'E-1|10', kaynak: { tur: 'makine', id: 5 }, S: 8, C: 9 },
      { k: 'z', anahtar: 'E-2|10', kaynak: { tur: 'makine', id: 6 }, S: 10, C: 11 }, { k: 'p', anahtar: 'E-2|20', kaynak: { tur: 'kisi', id: 5 }, S: 11, C: 12 },
    ], simdi, new Set(['x', 'yok']));
    assert.deepEqual(q.map((x) => [x.kaynak, x.baslangic, x.isler.map((i) => [i.emirNo, i.opNo])]), [
      [{ tur: 'makine', id: 5 }, new Date(simdi).toISOString(), [['E-1', 10], ['E-1', 20]]], [{ tur: 'makine', id: 6 }, planAni(b, 10), [['E-2', 10]]],
      [{ tur: 'kisi', id: 5 }, planAni(b, 11), [['E-2', 20]]],
    ]);
    assert.deepEqual([...sabitler], ['E-1|20'], 'aynı kimlikli makine ve kişi ayrı kuyruk; kilit çalışmadaki işin');
    assert.deepEqual(q[0]!.isler[1], {
      emirNo: 'E-1', opNo: 20, dondurulmus: false, elle: true, elleKaynak: true, onizleme: { baslangic: planAni(b, 12), bitis: planAni(b, 13) },
    });
  });

  test('4403: canlıya almada yalnız elle iz "elle": iz yok ikisi false, kilit ikisi true ve sabit, elle bölme payı yalnız tezgâh, w.sira emri yalnız sıra', () => {
    const b = '2026-10-19';
    const m = (id: number) => ({ tur: 'makine' as const, id });
    const isler = [
      { k: '1.10', anahtar: 'E-1|10', kaynak: m(5), S: 1, C: 2 }, { k: '2.10', anahtar: 'E-2|10', kaynak: m(5), S: 3, C: 4 },
      { k: '3.10', anahtar: 'E-3|10', kaynak: m(6), S: 1, C: 2, parca: { no: 1, adet: 6 } }, { k: '3.10', anahtar: 'E-3|10', kaynak: m(7), S: 1, C: 2, parca: { no: 2, adet: 4 } },
      { k: '4.10', anahtar: 'E-4|10', kaynak: m(6), S: 3, C: 4 }, { k: '4.20', anahtar: 'E-4|20', kaynak: m(7), S: 5, C: 6 },
      { k: '5.10', anahtar: 'E-5|10', kaynak: m(8), S: 1, C: 2, parca: { no: 1, adet: 3, motorBolmesi: true as const } },
    ];
    const izler = (q: ReturnType<typeof calismaKuyruklari>['kuyruklar']) => Object.fromEntries(q.flatMap((x) => x.isler.map((i) => [`${i.emirNo}|${String(i.opNo)}${i.parca ? `~${String(i.parca.no)}` : ''}`, [i.elle, i.elleKaynak]])));
    const hic = calismaKuyruklari(b, isler, 0);
    assert.ok(Object.values(izler(hic.kuyruklar)).every(([e, k]) => !e && !k), 'elle hiçbir şey yapılmamış çalışma: bütün işler motorun önerisi');
    assert.deepEqual(hic.sabitler.size, 0);
    const r = calismaKuyruklari(b, isler, 0, new Set(['2.10']), new Set(['3.10', '5.10']), new Set(['4', 'yok']));
    assert.deepEqual(izler(r.kuyruklar), {
      'E-1|10': [false, false], 'E-2|10': [true, true], 'E-3|10~1': [false, true], 'E-3|10~2': [false, true],
      'E-4|10': [true, false], 'E-4|20': [true, false], 'E-5|10~1': [false, false],
    }, 'kilit ikisi, elle bölme payı tezgâh, w.sira emrinin bütün adımları sıra; motorun bölmesi elle değil');
    assert.deepEqual([...r.sabitler], ['E-2|10'], 'kilitli iş sabitlerde kalır');
    assert.deepEqual([...calismaElleSirasi({ w: { sira: ['4', 7, '9'] } })], ['4', '9'], 'w.sira: metin olmayan kimlik atlanır');
    assert.deepEqual([...calismaElleSirasi({ w: {} })], []);
  });

  test('RR-507-2: ek vardiya sayı kimlikli tezgâh ve vardiyayla, gün takvim günü; elle girilmiş kimlik yazılamaz, tekrar bir kez', () => {
    const r = calismaEkMesaisi('2026-10-30', [
      { m: '5', gun: 2, vardiya: '3' }, { m: '5', gun: 2, vardiya: '3' }, { m: 'T1', gun: 0, vardiya: '3' }, { m: '5', gun: 0, vardiya: 'V3' },
    ]);
    assert.deepEqual(r, { satirlar: [{ makineId: 5, gun: '2026-11-01', vardiyaId: 3, personelId: null }], yazilamaz: 2 });
  });

  test('3801: başlamış adımda taslaktaki aynı tezgâhlı bölme çalışmaya yazılmaz (yer ve bölme atlanır); başlamamış adımda ya da farklı tezgâhta yazılır', () => {
    const b = '2026-10-19';
    const deger = {
      D: { meta: { baslangic: b } }, gercek: { x: { m: '5', S: 3, n: 4 } },
      plan: { dataVer: 3, ops: { x: { S: 10, C: 12, m: '5' }, y: { S: 20, C: 21, m: '5' }, w: { S: 30, C: 31, m: '5' } } },
    };
    const parca = (k: string, ...tz: number[]) => ({ k, anahtar: `E|${k}`, kaynak: { tur: 'makine' as const, id: 5 }, baslangic: planAni(b, 40), bitis: planAni(b, 41), kilitli: false, parcalar: tz.map((id) => ({ adet: 5, kaynak: { tur: 'makine' as const, id }, motorBolmesi: false })) });
    const r = taslaktanCalismaya(deger, [parca('x', 5, 5), parca('y', 5, 5), parca('w', 5, 6)])!;
    assert.deepEqual(r.atlanan, ['E|x']);
    assert.equal(r.yazilan, 2);
    const d = r.deger as { elleBol: Record<string, unknown>; plan: { ops: Record<string, Record<string, unknown>> } };
    assert.deepEqual(Object.keys(d.elleBol).sort(), ['w', 'y'], 'x için bölme yazılmaz');
    assert.equal(d.plan.ops.x!.S, 10, 'atlanan işin yeri de dokunulmaz');
  });

  test('RR-507-3: taslağın yeri çalışmanın ekseninde yazılır, ayar başlangıcı ve ilk parti aynı kayar; kilit taslağınki; biten ve olmayan işlem atlanır', () => {
    const b = '2026-10-19';
    const deger = {
      D: { meta: { baslangic: b } }, locks: { y: { m: '5', S: 1 }, z: { m: '5', S: 2 } },
      plan: { dataVer: 3, ops: { x: { S: 10, C: 12, m: '5', Su: 10.5, lot1: 11, pin: 1 }, y: { S: 20, C: 21, m: '5' }, z: { S: 1, C: 2, m: '5', done: 1 } } },
    };
    const r = taslaktanCalismaya(deger, [
      { k: 'x', anahtar: 'E|10', kaynak: { tur: 'makine', id: 6 }, baslangic: planAni(b, 14), bitis: planAni(b, 16), kilitli: true },
      { k: 'y', anahtar: 'E|20', kaynak: { tur: 'makine', id: 5 }, baslangic: planAni(b, 30), bitis: planAni(b, 31), kilitli: false },
      { k: 'z', anahtar: 'E|30', kaynak: { tur: 'makine', id: 5 }, baslangic: planAni(b, 3), bitis: planAni(b, 4), kilitli: true },
      { k: 'q', anahtar: 'E|40', kaynak: { tur: 'makine', id: 5 }, baslangic: planAni(b, 3), bitis: planAni(b, 4), kilitli: false },
    ])!;
    assert.deepEqual([r.yazilan, r.kilitli, r.atlanan], [2, 1, ['E|30', 'E|40']]);
    const d = r.deger as typeof deger & { plan: { ops: Record<string, Record<string, unknown>> } };
    assert.deepEqual(d.plan.ops.x, { S: 14, C: 16, m: '6', Su: 14.5, lot1: 15, pin: 1 });
    assert.deepEqual(d.plan.ops.y, { S: 30, C: 31, m: '5' });
    assert.deepEqual(d.locks, { x: { m: '6', S: 14 }, z: { m: '5', S: 2 } }, 'kilitsiz y açılır, biten z dokunulmaz');
    assert.equal(d.plan.dataVer, null);
    assert.equal(deger.plan.ops.x.S, 10, 'girdi değişmez');
    assert.equal(taslaktanCalismaya({ D: { meta: { baslangic: b } }, plan: null }, []), null, 'planı olmayan çalışma');
    assert.equal(taslaktanCalismaya({ D: {}, plan: { ops: {} } }, []), null, 'başlangıcı olmayan çalışma');
  });

  test('B-2483-3: ayar bitişi (Su) işlemle kayar, ayar süresi korunur; işlemin dışına taşmaz', () => {
    const b = '2026-10-19';
    const ops = (Su: number, lot1: number) => ({ D: { meta: { baslangic: b } }, plan: { ops: { x: { S: 10, C: 20, m: '5', Su, lot1 } } } });
    const yaz = (deger: unknown, bas: number, bit: number) =>
      (taslaktanCalismaya(deger, [{ k: 'x', anahtar: 'E|10', kaynak: { tur: 'makine', id: 5 }, baslangic: planAni(b, bas), bitis: planAni(b, bit), kilitli: false }])!
        .deger as { plan: { ops: { x: { Su: number; lot1: number } } } }).plan.ops.x;
    assert.deepEqual(yaz(ops(12, 14), 30, 40), { S: 30, C: 40, m: '5', Su: 32, lot1: 34 }, 'iki saatlik ayar iki saat kalır');
    assert.deepEqual(yaz(ops(12, 19), 30, 34), { S: 30, C: 34, m: '5', Su: 32, lot1: 34 }, 'kısalan işte ilk parti bitişi aşmaz');
    assert.deepEqual(yaz(ops(18, 19), 30, 31), { S: 30, C: 31, m: '5', Su: 31, lot1: 31 }, 'ayar bitişi işlemin bitişini aşmaz');
  });

  test('B-2500-1/-2: kaydın kalıcı kilitleri okunur, motorun geçici kilidi sayılmaz; kişi kaynağındaki taslak yeri kisi-<id> yazılır', () => {
    assert.deepEqual([...calismaKilitleri({ locks: { a: { m: '5', S: 1 }, b: { m: '5', S: 2, gecici: 1 }, c: null } })], ['a']);
    assert.deepEqual([...calismaKilitleri(null)], []);
    const b = '2026-10-19';
    const r = taslaktanCalismaya({ D: { meta: { baslangic: b } }, plan: { ops: { x: { S: 1, C: 2, m: 'kisi-4' } } } },
      [{ k: 'x', anahtar: 'E|10', kaynak: { tur: 'kisi', id: 4 }, baslangic: planAni(b, 5), bitis: planAni(b, 6), kilitli: true }])!;
    assert.deepEqual((r.deger as { plan: { ops: { x: unknown } }; locks: unknown }).plan.ops.x, { S: 5, C: 6, m: 'kisi-4' });
    assert.deepEqual((r.deger as { locks: unknown }).locks, { x: { m: 'kisi-4', S: 5 } });
  });
  test('4300: kişinin istasyonlu tezgâhı (kisi-<kişi>-<istasyon>) kişi kaynağıdır; taslak aynı kişiyi yazarken çalışmadaki tezgâh korunur, başka kişide ilk tezgâh yazılır', () => {
    const r0 = calismaIsleri([{ id: '5.10', m: 'kisi-4-21', S: 9, C: 10, bitti: false }, { id: '1.10', m: 'kisi-4-0', S: 9, C: 10, bitti: false }], { '5.10': 'E5|10', '1.10': 'E1|10' }, new Set(['E5|10', 'E1|10']));
    assert.deepEqual(r0.yazilacak.map((i) => i.kaynak), [{ tur: 'kisi', id: 4 }]);
    assert.deepEqual(r0.yazilamaz, ['E1|10']);
    const b = '2026-10-19';
    const yer = (k: string, id: number) => ({ k, anahtar: `${k}|10`, kaynak: { tur: 'kisi' as const, id }, baslangic: planAni(b, 5), bitis: planAni(b, 6), kilitli: true });
    const r = taslaktanCalismaya({ D: { meta: { baslangic: b } }, plan: { ops: { x: { S: 1, C: 2, m: 'kisi-4-21' }, y: { S: 1, C: 2, m: 'kisi-4-21' } } } }, [yer('x', 4), yer('y', 9)])!;
    const d = r.deger as { plan: { ops: Record<string, { m: string }> }; locks: Record<string, { m: string }> };
    assert.deepEqual([d.plan.ops['x']?.m, d.locks['x']?.m, d.plan.ops['y']?.m, d.locks['y']?.m], ['kisi-4-21', 'kisi-4-21', 'kisi-9', 'kisi-9']);
  });
});

// 2524 b: çalışmanın elle bölmesi (S.elleBol) plan taslağına parça olarak yazılır, taslaktaki elle bölme çalışmaya geri döner. Veriler uydurmadır.
describe('planlama kuralları: elle bölme (2524 b)', () => {
  const b = '2026-11-09';
  const kimlik = { '1.10': 'E1|10', '2.10': 'E2|10' };
  const op = (id: string, m: string, S: number) => ({ id, m, S, C: S + 2, bitti: false });

  const adet = new Map([['E1|10', 10], ['E2|10', 10]]);
  test('elle bölünen işin payları parça olarak yazılır; motorun kendi bölmesi de parça olarak, adedi eşit bölünerek ve motorBolmesi ile (B-2482-13)', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 6, m: '5' }, { adet: 4, m: '6' }], kotu: [{ adet: 0, m: '5' }, { adet: 1, m: '6' }], tek: [{ adet: 10, m: '5' }] } });
    assert.deepEqual([...elle.keys()], ['1.10', 'tek'], 'adedi geçersiz kayıt atlanır');
    const ops = [op('1.10', '5', 1), op('1.10~2', '6', 1), op('2.10', '5', 4), op('2.10~2', '6', 4), op('2.10~3', '7', 4)];
    const r = calismaIsleri(ops, kimlik, new Set(['E1|10', 'E2|10']), elle, adet);
    assert.deepEqual(r.yazilacak.map((i) => [i.k, i.kaynak.id, i.parca ?? null]), [
      ['1.10', 5, { no: 1, adet: 6 }], ['1.10', 6, { no: 2, adet: 4 }],
      ['2.10', 5, { no: 1, adet: 4, motorBolmesi: true }], ['2.10', 6, { no: 2, adet: 3, motorBolmesi: true }], ['2.10', 7, { no: 3, adet: 3, motorBolmesi: true }],
    ]);
    assert.deepEqual([r.yazilamaz, r.uyarilar], [[], []]);
    const { kuyruklar, sabitler } = calismaKuyruklari(b, r.yazilacak, 0, new Set(['1.10']));
    const m6 = kuyruklar.find((q) => q.kaynak.id === 6)!;
    assert.deepEqual(m6.isler.map((x) => [x.emirNo, x.opNo, x.parca]), [['E1', 10, { no: 2, adet: 4 }], ['E2', 10, { no: 2, adet: 3, motorBolmesi: true }]]);
    assert.equal(sabitler.has('E1|10'), false, 'elle bölünen işin payı sabitlenmez');
  });

  // B-2482-14 ve Test T-2524-2-1: pay adedi motorun uyguladığından; toplam hiçbir zaman adım adedini aşmaz, taslak yazımı düşmez.
  test('elle 6 + 4, adım adedi 9: paylar orana göre ve uyarıyla, toplam 9 (B-2482-14)', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 6, m: '5' }, { adet: 4, m: '6' }] } });
    const r = calismaIsleri([op('1.10', '5', 1), op('1.10~2', '6', 1)], kimlik, new Set(['E1|10']), elle, new Map([['E1|10', 9]]));
    const parcalar = r.yazilacak.map((i) => i.parca!);
    assert.equal(parcalar.reduce((t, p) => t + p.adet, 0), 9);
    assert.deepEqual(parcalar.map((p) => p.adet), [6, 3], 'motorun kuralı: taban 5 + 3, kalan 1 ilk paya');
    assert.deepEqual(r.uyarilar, ['E1 OP 10: adım adedi 9, elle bölmenin toplamı 10; paylar orana göre 6 + 3 yapıldı.']);
  });

  test('(a) motor elle bölmeyi uygulamayıp işi bütün bıraktı: iş parçasız yazılır, uyarı; tek parça gitmez', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 6, m: '5' }, { adet: 4, m: '6' }] } });
    const r = calismaIsleri([op('1.10', '5', 1)], kimlik, new Set(['E1|10']), elle, adet);
    assert.deepEqual(r.yazilacak.map((i) => [i.kaynak.id, i.parca ?? null]), [[5, null]]);
    assert.deepEqual(r.uyarilar, ['E1 OP 10: motor elle bölmeyi uygulamadı; iş bütün yazıldı.']);
  });

  test('(b) motor elle bölmeyi yok sayıp kendi bölmesini kurdu: motorun tezgâhları motorun adetleriyle, elle adetler yazılmaz', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 6, m: '5' }, { adet: 4, m: '6' }] } });
    const r = calismaIsleri([op('1.10', '7', 1), op('1.10~2', '8', 1)], kimlik, new Set(['E1|10']), elle, adet);
    assert.deepEqual(r.yazilacak.map((i) => [i.kaynak.id, i.parca]), [[7, { no: 1, adet: 5, motorBolmesi: true }], [8, { no: 2, adet: 5, motorBolmesi: true }]]);
    assert.deepEqual(r.uyarilar, ['E1 OP 10: motor elle bölmeyi uygulamadı; kendi bölmesi (2 pay) yazıldı.']);
  });

  test('(c) elle 15 + 5, adım adedi 10: toplam 10 yazılır (fazla adet taslağa girmez, yazım reddedilmez)', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 15, m: '5' }, { adet: 5, m: '6' }] } });
    const r = calismaIsleri([op('1.10', '5', 1), op('1.10~2', '6', 1)], kimlik, new Set(['E1|10']), elle, adet);
    assert.deepEqual(r.yazilacak.map((i) => i.parca!.adet), [8, 2]);
    assert.equal(r.uyarilar.length, 1);
  });

  test('pay numarası atlanan, adım adedi bilinmeyen ya da pay sayısından az olan bölünmüş iş yazılamaz; bölmesiz çalışmada eski davranış', () => {
    const elle = calismaElleBolmeleri({ elleBol: { '1.10': [{ adet: 6, m: '5' }, { adet: 4, m: '6' }] } });
    assert.deepEqual(calismaIsleri([op('1.10', '5', 1), op('1.10~3', '7', 1)], kimlik, new Set(['E1|10']), elle, adet).yazilamaz, ['E1|10']);
    assert.deepEqual(calismaIsleri([op('1.10', '5', 1), op('1.10~2', '6', 1)], kimlik, new Set(['E1|10']), elle).yazilamaz, ['E1|10']);
    assert.deepEqual(calismaIsleri([op('1.10', '5', 1), op('1.10~2', '6', 1), op('1.10~3', '7', 1)], kimlik, new Set(['E1|10']), new Map(), new Map([['E1|10', 2]])).yazilamaz, ['E1|10']);
    assert.deepEqual(calismaIsleri([op('1.10', '5', 1)], kimlik, new Set(['E1|10'])).yazilacak.map((i) => i.parca), [undefined]);
  });

  test('taslaktaki elle bölme çalışmaya döner; motor bölmesi dönmez; taslakta bütün iş çalışmadaki bölmeyi kaldırır, tek paylı kayıt kalır', () => {
    const deger = {
      D: { meta: { baslangic: b } }, plan: { ops: { x: { S: 1, C: 2, m: '5' }, y: { S: 1, C: 2, m: '5' }, z: { S: 1, C: 2, m: '5' }, t: { S: 1, C: 2, m: '5' } } },
      elleBol: { y: [{ adet: 5, m: '5' }, { adet: 5, m: '6' }], t: [{ adet: 10, m: '5' }] },
    };
    const yer = (k: string, parcalar?: { adet: number; kaynak: { tur: 'makine' | 'kisi'; id: number }; motorBolmesi: boolean }[]) =>
      ({ k, anahtar: `E${k}|10`, kaynak: { tur: 'makine' as const, id: 5 }, baslangic: planAni(b, 3), bitis: planAni(b, 4), kilitli: false, ...(parcalar ? { parcalar } : {}) });
    const r = taslaktanCalismaya(deger, [
      yer('x', [{ adet: 7, kaynak: { tur: 'makine', id: 5 }, motorBolmesi: false }, { adet: 3, kaynak: { tur: 'kisi', id: 9 }, motorBolmesi: false }]),
      yer('y'),
      yer('z', [{ adet: 5, kaynak: { tur: 'makine', id: 5 }, motorBolmesi: true }, { adet: 5, kaynak: { tur: 'makine', id: 6 }, motorBolmesi: true }]),
      yer('t'),
    ])!;
    assert.deepEqual((r.deger as { elleBol: unknown }).elleBol, { x: [{ adet: 7, m: '5' }, { adet: 3, m: 'kisi-9' }], t: [{ adet: 10, m: '5' }] });
    assert.equal((taslaktanCalismaya({ D: { meta: { baslangic: b } }, plan: { ops: { x: { S: 1, C: 2, m: '5' } } } }, [yer('x')])!.deger as { elleBol?: unknown }).elleBol, undefined,
      'bölmesiz çalışmaya alan eklenmez');
  });
});

// 3414-7 a: durdurulup kalanı taşınan iş sahada sürüyorsa canlıya almada adıyla söylenir. Uydurma.
describe('planlama kuralları: terminalde durdurulmayı bekleyen iş', () => {
  test('RR-K60: yalnız çalışmada durdurulmuş ve sahada süren iş söylenir; durmuş, karşılıksız ya da işaretsiz iş söylenmez', () => {
    assert.deepEqual(calismaDurdurulanlari({ w: { durdurulan: { '1.10': 1, '2.10': 1 } } }), ['1.10', '2.10']);
    assert.deepEqual(calismaDurdurulanlari({ w: {} }), []);
    assert.deepEqual(calismaDurdurulanlari(null), []);
    const kimlik = { '1.10': 'ORN-1|10', '2.10': 'ORN-2|10', '3.10': 'ORN-3|10' };
    assert.deepEqual(durdurmaBekleyenler(['1.10', '2.10', '9.10'], kimlik, new Set(['ORN-1|10', 'ORN-3|10'])),
      ['ORN-1 OP 10 terminalde durdurulmayı bekliyor: canlıda eski yerinde kalır, operatör durdurunca kalan adet yeni yerine geçer.']);
    assert.deepEqual(durdurmaBekleyenler([], kimlik, new Set(['ORN-1|10'])), []);
  });
});

describe('planlama kuralları: sıraya aykırı adımın kaynağı (3793 3a)', () => {
  const DK = 60_000;
  const sahada = { emirNo: 'ORN-A', opNo: 10, kaynak: 'makine:1', kaynakAdi: 'ORN-T1', baslangic: -60 * DK, bitis: 990 * DK, neden: 'sahada' as const };
  test('emrin önceki adımları canlıda kayıyorsa ilk kayan adım, kayma ve kaynağında yerinde kalan iş söylenir', () => {
    const adimlar = [
      { opNo: 10, kokpit: 0, canli: { kaynak: 'makine:1', baslangic: 990 * DK } },
      { opNo: 20, kokpit: 60 * DK, canli: { kaynak: 'makine:2', baslangic: 1050 * DK } },
      { opNo: 30, kokpit: 120 * DK, canli: { kaynak: 'kisi:5', baslangic: 125 * DK } },
    ];
    assert.deepEqual(kaymaNedeni(30, adimlar, [sahada, { ...sahada, emirNo: 'ORN-C', kaynak: 'makine:2', bitis: 30 * DK }]), {
      ilkOp: 10, sonOp: 20, kaymaDk: 990,
      engel: { emirNo: 'ORN-A', opNo: 10, kaynak: 'ORN-T1', baslangic: new Date(-60 * DK).toISOString(), bitis: new Date(990 * DK).toISOString(), neden: 'sahada' },
    });
    assert.equal(kaymaNedeni(30, adimlar, [])?.engel, null, 'yerinde kalan iş yoksa yalnız kayma');
  });
  test('15 dk ve altındaki fark kayma sayılmaz; kayma yoksa ihlal Kokpit planındadır (null)', () => {
    assert.equal(kaymaNedeni(20, [{ opNo: 10, kokpit: 0, canli: { kaynak: 'makine:1', baslangic: 15 * DK } }, { opNo: 20, kokpit: 60 * DK, canli: null }], [sahada]), null);
  });
});

describe('planlama kuralları: canlıda ayrılan saat ve gecikme hükmü (5184)', () => {
  const GUN = '2026-10-19', an = (saat: number) => Date.parse(`${GUN}T00:00:00+03:00`) + saat * 3_600_000;
  const is = (anahtar: string, S: number, C: number, k = anahtar): Parameters<typeof canliSaatFarki>[0][number] => ({ k, anahtar, kaynak: { tur: 'makine', id: 1 }, S, C });
  const yer = (S: number, C: number) => ({ baslangic: an(S), bitis: an(C) });
  const emirler = new Map([['A|10', 10], ['A|20', 20], ['B|10', 10], ['C|10', 10]].map(([k, opNo]) => [k as string,
    { emirNo: (k as string).slice(0, 1), opNo: opNo as number, termin: GUN, terminSonu: an(24) }]));
  const fark = (isler: Parameters<typeof canliSaatFarki>[0], yazilan: Record<string, ReturnType<typeof yer>>, atlanan: string[] = []) =>
    canliSaatFarki(isler, new Map(Object.entries(yazilan)), GUN, new Set(atlanan), emirler);

  test('15 dakikayı aşan ayrılma listelenir, 15 dakika listelenmez; yalnız bitişi ayrılan iş de listelenir', () => {
    const f = fark([is('A|10', 8, 10), is('B|10', 8, 10), is('C|10', 8, 10)], { 'A|10': yer(8.25, 10.25), 'B|10': yer(8.3, 10), 'C|10': yer(8, 9) });
    assert.deepEqual(f.isler.map((x) => x.emirNo), ['C', 'B']);
    assert.deepEqual(f.isler[0]!.canli, { baslangic: new Date(an(8)).toISOString(), bitis: new Date(an(9)).toISOString() });
    assert.deepEqual(f.emirler, []);
  });
  test('hüküm emrin son bitişinden okunur: geciken önce, artık gecikmeyen sonra; ara adımın kayması hükmü değiştirmez', () => {
    const f = fark([is('A|10', 8, 10), is('A|20', 10, 23), is('B|10', 8, 30), is('C|10', 8, 23)], { 'A|10': yer(8, 12), 'A|20': yer(12, 24), 'B|10': yer(8, 20), 'C|10': yer(8, 24.5) });
    assert.deepEqual(f.emirler.map((x) => [x.emirNo, x.gecikir]), [['C', true], ['B', false]]);
  });
  test('gün sonuna bir dakikalık yuvarlama hüküm değiştirmez', () => {
    assert.deepEqual(fark([is('A|10', 8, 24)], { 'A|10': yer(8, 24 + 1 / 60) }), { isler: [], emirler: [] });
  });
  test('sahadaki ve itilen iş listelenmez ama emrin hükmüne girer; canlıya yazılamayan işi olan emrin hükmü yoktur', () => {
    const f = fark([is('A|10', 8, 10), is('A|20', 10, 12), is('B|10', 8, 10)], { 'A|10': yer(8, 30), 'B|10': yer(8, 30) }, ['A|10', 'B|10']);
    assert.deepEqual(f, { isler: [], emirler: [{ emirNo: 'B', termin: GUN, gecikir: true, kokpit: new Date(an(10)).toISOString(), canli: new Date(an(30)).toISOString() }] });
  });
  test('bölünmüş adım tek satırdır: ilk payın başı ile son payın bitişi canlıdaki yerin aralığıyla ölçülür', () => {
    assert.deepEqual(fark([is('A|10', 8, 10, 'A#1'), is('A|10', 9, 14, 'A#2')], { 'A|10': yer(8, 14) }).isler, []);
  });
  test('termini olmayan emir hüküm almaz; plandan çıkmış iş ve canlıda yeri olmayacak iş saat farkı sayılmaz', () => {
    const terminsiz = new Map([['A|10', { emirNo: 'A', opNo: 10, termin: null, terminSonu: null }]]);
    const f = canliSaatFarki([is('A|10', 8, 10), is('B|10', 8, 10)], new Map([['A|10', yer(8, 90)], ['C|10', yer(50, 60)]]), GUN, new Set(), terminsiz);
    assert.deepEqual([f.isler.map((x) => x.emirNo), f.emirler], [['A'], []]);
  });
  test('terminin son dakikası zamanında, ertesi gün başlayınca geç', () => {
    const hukum = (C: number) => fark([is('A|10', 8, 10)], { 'A|10': yer(8, C) }).emirler.map((x) => x.gecikir);
    assert.deepEqual([hukum(24 - 1 / 60), hukum(24), hukum(24 + 2 / 60)], [[], [], [true]]);
  });
  test('son işi fason olan emirde hüküm iki yandaki dönüşe göredir (5217); canlıdaki dönüş bilinmiyorsa hüküm yok', () => {
    const f = (canli: number, kokpit: number, donus: number | null) => canliSaatFarki([is('A|10', 8, 10)], new Map([['A|10', yer(8, canli)]]), GUN, new Set(), emirler,
      new Map([['A', { kokpit: an(kokpit), canli: donus === null ? null : an(donus) }]])).emirler;
    assert.deepEqual(f(14, 22, 26), [{ emirNo: 'A', termin: GUN, gecikir: true, kokpit: new Date(an(22)).toISOString(), canli: new Date(an(26)).toISOString() }]);
    assert.deepEqual(f(14, 30, 34), [], 'fason yüzünden iki yerde de geç');
    assert.deepEqual(f(25, 9, 9).map((x) => x.canli), [new Date(an(25)).toISOString()], 'sonra gelen iş varsa fason sayılmaz');
    assert.deepEqual(f(14, 22, null), []);
  });
});
