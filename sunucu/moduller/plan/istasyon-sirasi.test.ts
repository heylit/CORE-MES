import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { taslakKomutu, type TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { isTasi } from './atolye-komutlari-kurallar.ts';
import { istasyonSiraKaldirUygula, istasyonSiraUygula, sirayaAlinmazNedeni } from './istasyon-sirasi-kurallar.ts';
import { istasyonElleIsleri, istasyonSiralari } from './planlama-kurallar.ts';
import { araDegisiklikleri, catismalar, dizImzasi, imza, komutAdi, oynat, secimeGore, type TaslakHesaplari } from './taslak-kurallar.ts';

// 4818: istasyonda elle sıra komutları, geri yaması, çatışması. T1 ve T2 aynı istasyonun iki tezgâhı, F1 freze. Şimdi pazartesi 08:00 (tesis)
// ve çalışma saati 8. Veriler uydurmadır.
type N = Record<string, unknown>;
const AN = Date.parse('2026-10-19T05:00:00Z');
const K = { kim: 'ORN-Planlamaci', sayfa: 'Kokpit', t: AN, kilitYetkisi: true };
const is = (job: string, m: string, S: number, ek: N = {}): N => ({ job, m, S, C: S + 2, ...ek });
const adim = (k: string, tez: string[], bag: string[] = []): N => ({ k, tezgahlar: tez.map((id) => ({ id, cevrim: 60, ayar: 0 })), bag: bag.map((x) => [x, 'b']) });
function calisma(ek: N = {}, opEk: Record<string, N> = {}): N {
  const ops: Record<string, N> = {
    'S1.10': is('S1', 'T1', 9), 'S2.10': is('S2', 'T1', 11), 'S3.10': is('S3', 'T1', 13), 'S4.10': is('S4', 'T2', 9),
    'R1.10': is('R1', 'T1', 15), 'R1.20': is('R1', 'F1', 17), 'R1.30': is('R1', 'T1', 19),
  };
  for (const [id, x] of Object.entries(opEk)) ops[id] = { ...ops[id], ...x };
  return {
    dataVer: 3, kapali: [], locks: {}, gercek: {}, down: [], ekMesai: [], param: { tampon: false }, plan: { dataVer: 3, ops },
    D: {
      meta: { baslangic: '2026-10-19' }, tezgahlar: ['T1', 'T2', 'F1'].map((id) => ({ id, ad: id })),
      urunler: [{ id: 'U', rota: [adim('10', ['T1', 'T2'])] }, { id: 'R', rota: [adim('10', ['T1', 'T2']), adim('20', ['F1'], ['10']), adim('30', ['T1'], ['20'])] }],
      siparisler: [...['S1', 'S2', 'S3', 'S4'].map((id) => ({ id, urun: 'U', adet: 1 })), { id: 'R1', urun: 'R', adet: 1 }],
    },
    ...ek, w: { dondurma: 0, mat: 'uyari', ...(ek.w as object | undefined) },
  };
}
const komut = (isId: string, sira: string[], tezgah = 'T1'): Extract<TaslakKomutu, { tur: 'istasyon-sira' }> => ({ tur: 'istasyon-sira', tezgah, isId, sira });
type Satir = { ne: string; ayrinti: string; isler: string[]; kilitsiz?: boolean; geri: { yol: string[]; id?: string; once?: unknown }[] };
const uygula = (c: N, isId: string, sira: string[], tezgah = 'T1'): N => {
  const r = istasyonSiraUygula(c, { tezgah, isId, sira }, K);
  assert.ok(!('hata' in r), JSON.stringify(r)); assert.ok(r.degisti);
  return r.deger as N;
};
const sonSatir = (d: N): Satir => (d.bekleyen as Satir[]).at(-1)!;
const listeler = (d: unknown) => Object.fromEntries(istasyonSiralari((d as N).w));
const w = (istSira: unknown): N => ({ w: { istSira } });
const hataOf = (r: ReturnType<typeof istasyonSiraUygula>) => ('hata' in r ? r.hata.ileti : assert.fail('hata bekleniyordu'));

describe('4818: istasyon sırası komutu', () => {
  test('sıra yazılır, iş kilitlenmez; yalnız yeri değişenler kilitsiz dizilir; geri yaması alanı kaldırır', () => {
    const c = calisma(), d = uygula(c, 'S3.10', ['S1.10', 'S3.10']);
    assert.deepEqual(listeler(d), { T1: ['S1.10', 'S3.10'] });
    assert.deepEqual([d.locks, (d.plan as N).ops], [{}, (c.plan as N).ops]);
    const s = sonSatir(d);
    assert.deepEqual([s.ne, s.ayrinti, s.kilitsiz, s.isler], ['İstasyon sırası değişti', 'S3.10: T1 tezgâhında 2. sıraya', true, ['S3', 'S2']]);
    assert.deepEqual(s.geri, [{ yol: ['w'], id: 'istSira' }]);
    assert.deepEqual(listeler(c), {}, 'verilen çalışma değişmez');
  });

  test('ikinci taşıma eski listeyi geri yamasında tutar', () => {
    const d = uygula(calisma(w({ T1: ['S1.10', 'S3.10'] })), 'S2.10', ['S2.10', 'S1.10', 'S3.10']);
    assert.deepEqual(listeler(d), { T1: ['S2.10', 'S1.10', 'S3.10'] });
    assert.deepEqual(sonSatir(d).geri, [{ yol: ['w'], id: 'istSira', once: { T1: ['S1.10', 'S3.10'] } }]);
  });

  test('başka tezgâha: eski listeden düşer, yeni listeye girer; bırakılan yerden sonrası yeniden dizilir', () => {
    const d = uygula(calisma(w({ T1: ['S3.10', 'S1.10'] })), 'S3.10', ['S3.10'], 'T2');
    assert.deepEqual(listeler(d), { T1: ['S1.10'], T2: ['S3.10'] });
    assert.deepEqual([sonSatir(d).isler, sonSatir(d).ayrinti], [['S3', 'S4'], 'S3.10: T1 tezgâhından T2 tezgâhında 1. sıraya']);
  });

  test('T10: aynı yere bırakma bir şey yazmaz', () => {
    for (const [c, isId, l] of [[calisma(), 'S1.10', ['S1.10']], [calisma(), 'S2.10', ['S1.10', 'S2.10']], [calisma(w({ T1: ['S3.10'] })), 'S1.10', ['S3.10', 'S1.10']]] as const) {
      const r = istasyonSiraUygula(c, { tezgah: 'T1', isId, sira: l }, K);
      assert.ok(!('hata' in r) && !r.degisti && r.deger === c);
    }
  });

  test('T8: sıra rotayı geçemez; geçişli öncül de sayılır', () => {
    assert.equal(hataOf(istasyonSiraUygula(calisma(), { tezgah: 'T1', isId: 'R1.30', sira: ['R1.30'] }, K)), 'R1 emrinin 30 adımı, 10 adımı bitmeden başlayamaz; sıra rotayı geçemez.');
    assert.deepEqual(listeler(uygula(calisma(), 'R1.30', ['R1.10', 'R1.30'])), { T1: ['R1.10', 'R1.30'] });
    // Öncülü listede olmayan sıralı iş (rota değişince olur) başka işin taşınmasını engellemez.
    assert.deepEqual(listeler(uygula(calisma(w({ T1: ['R1.30'] })), 'S2.10', ['R1.30', 'S2.10'])), { T1: ['R1.30', 'S2.10'] });
  });

  test('T9: sıraya alınamayan iş nedeniyle reddedilir, yeniden oynatmada sessizce atlanır', () => {
    const nedenler: [N, RegExp][] = [
      [calisma({}, { 'S2.10': { bitti: 1 } }), /^Biten iş taşınmaz/],
      [calisma({}, { 'S2.10': { act: 1 } }), /^Başlamış iş taşınmaz/],
      [calisma({ gercek: { 'S2.10': { S: 7.5 } } }), /^Başlamış iş taşınmaz/],
      [calisma({ locks: { 'S2.10': { m: 'T1', S: 11 } } }), /^İş canlı planda sabitlenmiş/],
      [calisma({}, { 'S2.10': { fas: 1 } }), /^Fason adım/],
      [calisma({ elleBol: { 'S2.10': [{}, {}] } }), /^Bölünmüş adım/],
      [calisma({ w: { durdurulan: { 'S2.10': { oran: 0.5 } } } }), /^Durdurulan işin/],
      [calisma({ w: { dondurma: 4 } }), /dondurulmuş bölgede/],
    ];
    for (const [c, re] of nedenler) {
      const g = { tezgah: 'T1', isId: 'S2.10', sira: ['S2.10'] };
      assert.match(hataOf(istasyonSiraUygula(c, g, K)), re);
      const o = istasyonSiraUygula(c, g, K, true);
      assert.ok(!('hata' in o) && !o.degisti && o.deger === c, String(re));
      assert.equal(o.uyari, /sabitlenmiş/.test(re.source) ? 'Bu arada sabitlendi; sıra değişikliği uygulanmadı.' : undefined);
    }
    assert.match(String(sirayaAlinmazNedeni(calisma(), 'YOK.10', 8)), /^İş planda yok/);
    assert.equal(sirayaAlinmazNedeni(calisma({ locks: { 'S2.10': { m: 'T1', S: 11, gecici: 1 } } }, { 'S2.10': { S: 6 } }), 'S2.10', 8), null, 'geçici kilit ve geride kalan iş taşınır');
  });

  test('uygun olmayan ve bilinmeyen tezgâh, plansız ve okunamayan çalışma reddedilir', () => {
    assert.equal(hataOf(istasyonSiraUygula(calisma(), { tezgah: 'F1', isId: 'S1.10', sira: ['S1.10'] }, K)), 'F1 bu adıma uygun değil.');
    assert.match(hataOf(istasyonSiraUygula(calisma(), { tezgah: 'T9', isId: 'S1.10', sira: ['S1.10'] }, K)), /^Tezgâh çalışmada yok/);
    assert.match(hataOf(istasyonSiraUygula(calisma({ plan: null }), { tezgah: 'T1', isId: 'S1.10', sira: ['S1.10'] }, K)), /^Henüz plan yok/);
    assert.match(hataOf(istasyonSiraUygula(null, { tezgah: 'T1', isId: 'S1.10', sira: ['S1.10'] }, K)), /okunamadı/);
  });

  test('biten ve plandan kalkan iş listeden kendiliğinden düşer; Gantt\'ta kilitlenen iş yerini korur', () => {
    const c = calisma({ w: { istSira: { T1: ['S1.10', 'ESKI.10', 'S2.10'] } }, locks: { 'S2.10': { m: 'T1', S: 11 } } }, { 'S1.10': { bitti: 1 } });
    assert.deepEqual(listeler(uygula(c, 'S3.10', ['S1.10', 'ESKI.10', 'S3.10', 'S2.10'])), { T1: ['S3.10', 'S2.10'] });
  });

  test('tezgâha artık uymayan iş sonraki sıra komutunda listeden düşer', () => {
    assert.deepEqual(listeler(uygula(calisma(w({ T1: ['R1.20', 'S1.10'] })), 'S3.10', ['R1.20', 'S1.10', 'S3.10'])), { T1: ['S1.10', 'S3.10'] });
  });

  test('T11: sıra kaldırılınca yalnız seçilen tezgâhınki gider; boş tezgâhta yazılmaz', () => {
    const c = calisma(w({ T1: ['S3.10', 'S1.10'], T2: ['S4.10'] })), r = istasyonSiraKaldirUygula(c, { tezgahlar: ['T1', 'F1'] }, K);
    assert.ok(!('hata' in r) && r.degisti);
    assert.deepEqual(listeler(r.deger), { T2: ['S4.10'] });
    assert.deepEqual([sonSatir(r.deger as N).ne, sonSatir(r.deger as N).isler], ['İstasyon sırası kaldırıldı', ['S3', 'S1']]);
    const bos = istasyonSiraKaldirUygula(c, { tezgahlar: ['F1'] }, K);
    assert.ok(!('hata' in bos) && !bos.degisti);
    const son = istasyonSiraKaldirUygula(calisma(w({ T2: ['S4.10'] })), { tezgahlar: ['T2'] }, K);
    assert.ok(!('hata' in son) && !('istSira' in ((son.deger as N).w as N)));
  });

  test('T15: Gantt\'ta başka tezgâha taşınan iş sıradan düşer, aynı tezgâhta kalan düşmez', () => {
    const c = calisma(w({ T1: ['S3.10', 'S1.10'] }));
    const tasi = (tezgah: string) => { const r = isTasi(c, { isId: 'S3.10', tezgah, baslangic: 20 }, K, (_, __, g) => ({ gecerli: true, ileti: null, isler: [{ isId: g.isId, tezgah: g.tezgah, S: g.baslangic, C: g.baslangic + 2, eskiTezgah: '', eskiS: 0, tur: 'tasinan' }] })); assert.ok(!('hata' in r), JSON.stringify(r)); return r.deger as N; };
    assert.deepEqual(listeler(tasi('T2')), { T1: ['S1.10'] });
    assert.ok(sonSatir(tasi('T2')).geri.some((g) => g.id === 'istSira' && JSON.stringify(g.once) === '{"T1":["S3.10","S1.10"]}'));
    assert.deepEqual(listeler(tasi('T1')), { T1: ['S3.10', 'S1.10'] });
  });

  test('T20: bozuk kayıt okunmaz; iş yalnız ilk listesinde sayılır', () => {
    for (const x of [null, 'x', 7, [], { T1: 'x' }, { T1: [] }, { T1: [1, null] }]) assert.deepEqual(Object.fromEntries(istasyonSiralari({ istSira: x })), {}, JSON.stringify(x));
    const l = [...istasyonSiralari({ istSira: { T1: ['S1.10', 'S1.10'], T2: ['S1.10', 'S4.10'], constructor: ['S2.10'] } })];
    assert.deepEqual(l, [['T1', ['S1.10']], ['T2', ['S4.10']], ['constructor', ['S2.10']]]);
  });

  test('T13: elle izi yalnız listedeki yerinde duran işe düşer', () => {
    const elle = istasyonElleIsleri({ w: { istSira: { T1: ['S1.10', 'S2.10'] } } }, [{ id: 'S1.10', m: 'T1' }, { id: 'S2.10', m: 'T2' }, { id: 'S3.10', m: 'T1' }]);
    assert.deepEqual([...elle], ['S1.10']);
  });
});

describe('4818: taslakta istasyon sırası', () => {
  const c = calisma({ dataVer: 3 });
  test('sözleşme: taşınan iş sırada olmalı, tekrar olmamalı, liste boş olamaz', () => {
    for (const [k, gecer] of [[komut('S1.10', ['S1.10']), true], [komut('S1.10', ['S1.10', 'S1.10']), false], [komut('S1.10', []), false], [{ tur: 'istasyon-sira-kaldir', tezgahlar: [] }, false], [{ tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] }, true]] as const) assert.equal(taslakKomutu.safeParse(k).success, gecer, JSON.stringify(k));
  });

  test('ad: kişinin okuyacağı satır', () => {
    assert.equal(komutAdi(komut('S3.10', ['S1.10', 'S3.10'])), 'S3.10 → T1 sırasında 2.');
    assert.equal(komutAdi({ tur: 'istasyon-sira-kaldir', tezgahlar: ['T1', 'T2'] }), 'T1, T2 elle sırası kaldırıldı');
  });

  test('komutlar sırayla oynatılır; aradan biri geri alınınca ötekiler kalır', () => {
    const l = [komut('S3.10', ['S3.10']), komut('S4.10', ['S4.10', 'S3.10'], 'T1'), komut('S2.10', ['S2.10'], 'T2')].map((x) => ({ komut: x }));
    const son = (x: typeof l, d = c) => { const o = oynat(d, x, K, {} as TaslakHesaplari); assert.deepEqual(o.hatalar, x.map(() => null)); return listeler(o.deger); };
    assert.deepEqual(son(l), { T1: ['S4.10', 'S3.10'], T2: ['S2.10'] });
    assert.deepEqual(son(l.filter((_, i) => i !== 1)), { T1: ['S3.10'], T2: ['S2.10'] });
    assert.deepEqual(son(l, calisma({}, { 'S3.10': { act: 1 } })), { T1: ['S4.10'], T2: ['S2.10'] }, 'bu arada başlayan işin satırı etkisizdir, ötekiler yazılır');
  });

  const taban = imza(calisma(w({ T1: ['S1.10'] })));
  const cat = (simdi: N, k: TaslakKomutu) => catismalar(taban, imza(simdi), [{ komut: k, ne: 'sıra' }]).map((x) => x.anahtar);
  test('T12: aynı tezgâhın sırasını başkası değiştirdiyse çatışır; onun seçilirse komut düşer', () => {
    const simdi = calisma(w({ T1: ['S2.10', 'S1.10'] })), k = komut('S3.10', ['S3.10', 'S1.10']);
    assert.deepEqual(catismalar(taban, imza(simdi), [{ komut: k, ne: 'sıra' }]).map((x) => [x.anahtar, x.ad]), [['istsira:T1', 'T1 tezgâhının elle sırası']]);
    assert.deepEqual(secimeGore(taban, imza(simdi), [{ komut: k, ne: 'sıra' }], { 'istsira:T1': 'onun' }), []);
    assert.equal(secimeGore(taban, imza(simdi), [{ komut: k, ne: 'sıra' }], { 'istsira:T1': 'benim' })?.length, 1);
    assert.deepEqual(cat(simdi, { tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] }), ['istsira:T1']);
  });

  test('T12: başka tezgâhın sırası çatışmaz; aynı işi iki kişi ayrı tezgâha koyarsa çatışır', () => {
    const simdi = calisma(w({ T1: ['S1.10'], T2: ['S4.10'] }));
    assert.deepEqual(cat(simdi, komut('S3.10', ['S3.10', 'S1.10'])), []);
    assert.deepEqual(cat(calisma(w({ T1: ['S1.10'], T2: ['S3.10'] })), komut('S3.10', ['S3.10', 'S1.10'])), ['emir:S3']);
    assert.deepEqual(cat(simdi, { tur: 'sira', sira: ['S1'], isler: ['S1'] }), []);
  });

  test('T12: işin geldiği tezgâhın sırası da çatışır; yalnız yer değişimi (üye aynı) da çatışır', () => {
    const iki = imza(calisma(w({ T1: ['S1.10', 'S2.10'] }))), simdi = imza(calisma(w({ T1: ['S2.10', 'S1.10'] })));
    const anahtarlar = (k: TaslakKomutu) => catismalar(iki, simdi, [{ komut: k, ne: 'sıra' }]).map((x) => x.anahtar);
    assert.deepEqual(anahtarlar(komut('S3.10', ['S3.10', 'S1.10', 'S2.10'])), ['istsira:T1']);
    assert.deepEqual(anahtarlar(komut('S1.10', ['S1.10'], 'T2')), ['istsira:T1'], 'S1 T1\'in listesinden çıkıyor');
    assert.deepEqual(anahtarlar(komut('S3.10', ['S3.10'], 'T2')), []);
  });

  test('T12: yalnız istasyon sırası değişen yazma kaynağıyla sorulur; geri alınan sıra sorulmaz', () => {
    const once = imza(calisma(w({ T1: ['S1.10', 'S2.10'] }))), sonra = imza(calisma(w({ T1: ['S2.10', 'S1.10'] })));
    const yazma = [{ kisiId: 9, kim: 'ORN-Baska', zaman: null, defter: [], once, sonra }];
    const sorulan = (simdi: typeof once, yazmalar: typeof yazma | null) => catismalar(once, simdi, [{ komut: komut('S3.10', ['S3.10']), ne: 'sıra' }], araDegisiklikleri(once, simdi, yazmalar, 1)).map((x) => x.anahtar);
    assert.deepEqual([sorulan(sonra, null), sorulan(sonra, yazma), sorulan(once, yazma)], [['istsira:T1'], ['istsira:T1'], []]);
  });

  test('T14: sıra yokken imza ve dizme imzası eskisiyle aynıdır; bu alandan önce açılmış taslak çatışmaz', () => {
    const { istSira, ...eski } = imza(c);
    assert.deepEqual(istSira, {});
    assert.deepEqual(catismalar(eski, imza(c), [{ komut: komut('S3.10', ['S3.10']), ne: 'sıra' }]), []);
    assert.equal(dizImzasi(c, c).includes('istSira'), false);
    assert.notEqual(dizImzasi(uygula(c, 'S3.10', ['S3.10']), c), dizImzasi(c, c), 'sıra değişince dizilmiş plan bayatlar');
  });
});
