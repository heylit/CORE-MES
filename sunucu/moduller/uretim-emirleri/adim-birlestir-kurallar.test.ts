import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimBirlestir, ezilenDegerler, yerleriUydur, type AdimHali } from './adim-birlestir-kurallar.ts';

// 5541: "Rotayı güncelle" emirde yapılmış değişikliği ezmez. Veriler uydurmadır.
const M = (id: number) => ({ tur: 'makine' as const, id });
const F = (id: number) => ({ tur: 'fason' as const, id });
const aday = (id: number, birimSureDk: string) => ({ kaynak: M(id), ayarSuresiDk: '30', birimSureDk });
const rota = (ek: Partial<AdimHali> = {}): AdimHali => ({
  opNo: 20, ad: 'Frezeleme', operasyonTipiId: 1, kaynak: M(1), istasyonId: null, fasonFirmasiz: false, kontrolDisi: false, ayarSuresiDk: '30', birimSureDk: '12', adaylar: [],
  terminGun: null, fasonTuru: null, donusKontrolu: null, kontrolBeklemeGun: null, kontrolTuru: 'gkk', muayeneSuresiSaat: null, ...ek,
});
const FASON: Partial<AdimHali> = { kaynak: F(7), ayarSuresiDk: null, birimSureDk: null, terminGun: 5, adaylar: [] };
const birlestir = (eski: Partial<AdimHali>, yeni: Partial<AdimHali>, emir: Partial<AdimHali>, ek: { siparisli?: boolean; yerRotadan?: 'gecersiz' | 'kural' } = {}) => {
  const r = adimBirlestir({ eski: rota(eski), yeni: rota(yeni), emir: rota({ istasyonId: 4, ...emir }), siparisli: false, ...ek });
  const { kaynak, ayarSuresiDk, birimSureDk, adaylar, terminGun, ad, operasyonTipiId } = r.adim;
  return { ...r, kisa: { yer: kaynak === null ? null : `${kaynak.tur} ${String(kaynak.id)}`, ayar: ayarSuresiDk, birim: birimSureDk, aday: (adaylar ?? []).map((a) => `${String(a.kaynak.id)}:${String(a.birimSureDk)}`), gun: terminGun, ad, tip: operasyonTipiId } };
};

describe('rota yeniden uygulanınca adım emirdekiyle birleşir (5541)', () => {
  test('K1, K2, K11: rotada değişmeyen süre emirden, değişen rotadan; hazırlık ve birim ayrı ayrı', () => {
    const k1 = birlestir({}, {}, { birimSureDk: '21' });
    assert.deepEqual([k1.kisa.birim, k1.satirlar], ['21', ['OP 20: emirdeki süre korundu (rotada 12 dk)']]);
    const k2 = birlestir({}, { birimSureDk: '13' }, { birimSureDk: '21' });
    assert.deepEqual([k2.kisa.birim, k2.satirlar], ['13', []]);
    const k11 = birlestir({}, { birimSureDk: '13' }, { ayarSuresiDk: '45' });
    assert.deepEqual([k11.kisa.ayar, k11.kisa.birim, k11.satirlar], ['45', '13', ['OP 20: emirdeki hazırlık süresi korundu (rotada 30 dk)']]);
  });

  test('K25: sayı değer olarak karşılaştırılır, aday sırası değişiklik sayılmaz', () => {
    const r = birlestir({ birimSureDk: '12', adaylar: [aday(2, '18'), aday(3, '20')] }, { birimSureDk: '12.00', adaylar: [aday(3, '20.0'), aday(2, '18')] }, { birimSureDk: '12.000', adaylar: [aday(2, '18.00'), aday(3, '20')] });
    assert.deepEqual([r.kisa.birim, r.kisa.aday, r.satirlar], ['12.000', ['2:18.00', '3:20'], []]);
  });

  test('K17: planın adaya geçirdiği işte süre ve adaylar seçili makineye göre okunur; "korundu" yalnız makineyi söyler', () => {
    const eski = { adaylar: [aday(2, '18')] }, emir = { kaynak: M(2), birimSureDk: '18', adaylar: [aday(1, '12')] };
    const dene = (yeni: Partial<AdimHali>) => { const r = birlestir(eski, yeni, emir); return [r.kisa.yer, r.kisa.birim, r.kisa.aday, r.satirlar, r.kaynakKorundu]; };
    assert.deepEqual(dene(eski), ['makine 2', '18', ['1:12'], [], true]);
    assert.deepEqual(dene({ birimSureDk: '13', adaylar: [aday(2, '18')] }), ['makine 2', '18', ['1:13'], [], true]);
    assert.deepEqual(dene({ adaylar: [aday(2, '20')] }), ['makine 2', '20', ['1:12'], [], true]);
    assert.deepEqual(dene({ adaylar: [] }), ['makine 1', '12', [], ['OP 20: emirdeki kaynak yeni rotada yok, rotadaki yer yazıldı'], false]);
    // Seçili makine yeni rotada ilk kez aday olduysa süresi o adayındır.
    const elle = birlestir({}, { adaylar: [aday(9, '16')] }, { kaynak: M(9) });
    assert.deepEqual([elle.kisa.yer, elle.kisa.birim, elle.kisa.aday], ['makine 9', '16', ['1:12']]);
  });

  test('K27: elle süre ve aday makine birlikte korunur; emirde düzeltilen aday listesi kalır', () => {
    const eski = { adaylar: [aday(2, '18')] };
    const r = birlestir(eski, eski, { kaynak: M(2), birimSureDk: '21', adaylar: [aday(1, '12')] });
    assert.deepEqual([r.kisa.yer, r.kisa.birim, r.kisa.aday, r.satirlar], ['makine 2', '21', ['1:12'], ['OP 20: emirdeki süre korundu (rotada 18 dk)']]);
    const liste = birlestir(eski, eski, { adaylar: [aday(5, '12')] });
    assert.deepEqual([liste.kisa.aday, liste.satirlar], [['5:12'], ['OP 20: emirdeki aday listesi korundu']]);
  });

  test('K4, K32: rotada yeri ya da dış kontrol işareti değişen adımın yeri, süresi ve adayları rotadandır', () => {
    for (const yeni of [{ kaynak: M(3) }, { kaynak: null, istasyonId: 6 }, { kontrolDisi: true, kaynak: null, ayarSuresiDk: null, birimSureDk: null }]) {
      const r = birlestir({}, yeni, { kaynak: M(2), birimSureDk: '21', adaylar: [aday(5, '9')] });
      assert.deepEqual(r.adim, rota(yeni));
      assert.deepEqual([r.kaynakKorundu, r.yerKorundu], [false, false]);
    }
    const isaret = birlestir({ ...FASON, kaynak: null, terminGun: 1 }, { ...FASON, kaynak: null, terminGun: 1, kontrolDisi: true }, { ...FASON });
    assert.equal(isaret.kisa.yer, null);
  });

  test('K8, K9: ad ve tip emirde değişmişse kalır; rotada tip değişmişse her şey rotadandır', () => {
    const k8 = birlestir({}, {}, { ad: 'Kaba freze', operasyonTipiId: 3 });
    assert.deepEqual([k8.kisa.ad, k8.kisa.tip, k8.satirlar], ['Kaba freze', 3, ['OP 20: emirdeki ad korundu', 'OP 20: emirdeki operasyon tipi korundu, kontrol listesi rotadan geldi']]);
    assert.equal(birlestir({}, { ad: 'Yeni ad' }, { ad: 'Kaba freze' }).kisa.ad, 'Yeni ad');
    const k9 = birlestir({}, { operasyonTipiId: 2 }, { ad: 'Kaba freze', operasyonTipiId: 3, kaynak: M(2), birimSureDk: '21' });
    assert.deepEqual([k9.adim, k9.satirlar], [rota({ operasyonTipiId: 2 }), []]);
  });

  test('K5, K18: fasona alınmış adım rotada süre değişse de fasonda kalır, yeni süre söylenir', () => {
    const r = birlestir({}, { birimSureDk: '13' }, FASON);
    assert.deepEqual(r.kisa, { yer: 'fason 7', ayar: null, birim: null, aday: [], gun: 5, ad: 'Frezeleme', tip: 1 });
    assert.deepEqual(r.satirlar, ['OP 20: emirdeki yer korundu (fason)', 'OP 20 firmada; yeni süre (13 dk) içeri alınırsa elle yazılır']);
    assert.equal(r.yerKorundu, true);
  });

  test('K6, K18: rotada fason, emirde içeri alınmış adım, rotada yalnız fason bilgisi değişse de içeride kalır', () => {
    const r = birlestir(FASON, { ...FASON, donusKontrolu: 'adet_hasar', terminGun: 7 }, { birimSureDk: '14' });
    assert.deepEqual(r.kisa, { yer: 'makine 1', ayar: '30', birim: '14', aday: [], gun: null, ad: 'Frezeleme', tip: 1 });
    assert.deepEqual([r.adim.donusKontrolu, r.satirlar], [null, ['OP 20: emirdeki yer korundu (içeride)']]);
  });

  test('K22: rotada firması seçilmemiş fasonun emirde seçilen firması ve termini kalır; rotada değişen fason bilgisi gelir', () => {
    const bos = { ...FASON, kaynak: null, fasonFirmasiz: true };
    const r = birlestir(bos, { ...bos, donusKontrolu: 'adet_hasar' }, { ...FASON, terminGun: 9 });
    assert.deepEqual([r.kisa.yer, r.kisa.gun, r.adim.donusKontrolu, r.adim.fasonFirmasiz], ['fason 7', 9, 'adet_hasar', false]);
    assert.deepEqual(r.satirlar, ['OP 20: emirdeki termin günü korundu (rotada 5 gün)']);
  });

  test('K7, K21, K29: siparişi açık fason adımın yeri ve fason bilgisi, rotada yer ya da tip değişse de kalır', () => {
    const SOZ = 'OP 20: siparişi açık, yeri değişmedi; siparişi kontrol edin.';
    for (const [yeni, satirlar] of [[FASON, []], [{ ...FASON, kaynak: F(8) }, [SOZ]], [{}, [SOZ]], [{ operasyonTipiId: 2 }, [SOZ]], [{ ...FASON, terminGun: 9 }, ['OP 20: siparişi açık, fason bilgisi değişmedi; siparişi kontrol edin.']]] as const) {
      const r = birlestir(FASON, yeni, FASON, { siparisli: true });
      assert.deepEqual([r.kisa.yer, r.kisa.birim, r.kisa.gun, r.satirlar, r.yerKorundu], ['fason 7', null, 5, satirlar, false]);
    }
  });

  test('K20, K23: kullanılamayan kaynağın yerine rotadaki yer gelir; "makine seçilmedi" boş kalır, istasyonu kaybolmaz', () => {
    const k20 = birlestir({}, {}, { kaynak: M(2), birimSureDk: '21' }, { yerRotadan: 'gecersiz' });
    assert.deepEqual([k20.kisa.yer, k20.kisa.birim, k20.satirlar], ['makine 1', '12', ['OP 20: emirdeki kaynak artık kullanılamıyor, rotadaki yer yazıldı']]);
    const k23 = birlestir({}, {}, { kaynak: null });
    assert.deepEqual([k23.kisa.yer, k23.adim.istasyonId, k23.satirlar], [null, 4, ['OP 20: emirde makine seçilmemiş, öyle kaldı']]);
    const istasyonlu = birlestir({ kaynak: null, istasyonId: 4 }, { kaynak: null, istasyonId: 4 }, { kaynak: M(2) });
    assert.deepEqual([istasyonlu.kisa.yer, istasyonlu.satirlar, istasyonlu.kaynakKorundu], ['makine 2', [], true]);
  });

  test('K12, K24: kuralı bozan yer rotadakine döner; ilgisiz korunan yer kalır; dönülecek yer kalmayınca biter', () => {
    type A = { op: number; korundu: boolean };
    const kur = (...op: number[]): A[] => op.map((x) => ({ op, korundu: x > 0 })).map((_, i) => ({ op: Math.abs(op[i]!), korundu: op[i]! > 0 }));
    const dene = (l: A[], ihlal: (l: readonly A[]) => string | null) => yerleriUydur(l, (a) => a.korundu, (a) => ({ ...a, korundu: false }), ihlal).filter((a) => a.korundu).map((a) => a.op);
    assert.deepEqual(dene(kur(10, 20, 30), () => null), [10, 20, 30]);
    assert.deepEqual(dene(kur(10, 20, 30), (l) => (l.some((a) => a.op === 20 && a.korundu) ? 'OP 20' : null)), [10, 30]);
    // İki ayrı ihlal ardı ardına giderilir.
    assert.deepEqual(dene(kur(10, 20, 30), (l) => l.filter((a) => a.op !== 20 && a.korundu).map((a) => a.op).join() || null), [20]);
    // İkisi birlikte bozuyorsa sondan başlanır.
    assert.deepEqual(dene(kur(10, 20, 30), (l) => (l.some((a) => a.op < 30 && a.korundu) ? 'ihlal' : null)), []);
    assert.deepEqual(dene(kur(-10, -20), () => 'kalıcı'), []);
  });

  test('K28: 2.000 rastgele adım: revizyonlar aynıysa emirdeki her alan kalır; emirde değişiklik yoksa sonuç yeni rotadır', () => {
    let x = 5541;
    const rast = (n: number) => { x = (x * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((x / 2_147_483_648) * n); };
    const hal = (): AdimHali => {
      const fason = rast(4) === 0, ana = 1 + rast(3);
      return rota({
        ad: `Ad ${String(rast(2))}`, operasyonTipiId: 1 + rast(2),
        ...(fason ? { ...FASON, kaynak: F(7 + rast(2)), terminGun: 3 + rast(3) } : {
          kaynak: rast(6) === 0 ? null : M(ana), istasyonId: 4, birimSureDk: String(10 + rast(4)), ayarSuresiDk: String(30 + rast(2)),
          adaylar: [1, 2, 3].filter((m) => m !== ana && rast(2) === 0).map((m) => aday(m, String(15 + rast(3)))),
        }),
      });
    };
    for (let i = 0; i < 2000; i += 1) {
      const a = hal(), b = hal(), emir = hal();
      const ayniRota = adimBirlestir({ eski: a, yeni: a, emir, siparisli: false });
      const secili = emir.kaynak;
      // Makine değişince aday listesinde birincil kalmaz; emirde zaten yoktur.
      assert.deepEqual({ ...ayniRota.adim, istasyonId: emir.istasyonId }, emir, JSON.stringify({ a, emir, secili }));
      const degismemis = adimBirlestir({ eski: a, yeni: b, emir: a, siparisli: false });
      assert.deepEqual({ ...degismemis.adim, istasyonId: b.istasyonId }, b, JSON.stringify({ a, b }));
      assert.deepEqual([degismemis.satirlar, degismemis.kaynakKorundu], [[], false]);
    }
  });
});

describe('elle verilmişken rotadakiyle değişen değerler (5693)', () => {
  const ezilen = (eski: Partial<AdimHali>, yeni: Partial<AdimHali>, emir: Partial<AdimHali>) => {
    const g = { eski: rota(eski), yeni: rota(yeni), emir: rota({ istasyonId: 4, ...emir }) };
    return ezilenDegerler({ ...g, son: adimBirlestir({ ...g, siparisli: false }).adim });
  };
  const HICBIRI = { yer: false, hazirlik: null, sure: null, termin: null };
  test('hem elle hem rotada değişen hazırlık, süre, yer ve termin ayrı ayrı söylenir', () => {
    assert.deepEqual(ezilen({}, { ayarSuresiDk: '45' }, { ayarSuresiDk: '40' }), { ...HICBIRI, hazirlik: ['40 dk', '45 dk'] });
    assert.deepEqual(ezilen({}, { birimSureDk: '5' }, { birimSureDk: '9.50' }), { ...HICBIRI, sure: ['9,5 dk', '5 dk'] });
    assert.deepEqual(ezilen({}, { kaynak: M(3) }, { kaynak: M(2) }), { ...HICBIRI, yer: true });
    assert.deepEqual(ezilen(FASON, { ...FASON, terminGun: 8 }, { ...FASON, terminGun: 6 }), { ...HICBIRI, termin: ['6 gün', '8 gün'] });
  });
  test('rotada tezgâh değişince yalnız elle değişmiş süre de söylenir', () => {
    assert.deepEqual(ezilen({}, { kaynak: M(3) }, { birimSureDk: '9' }), { ...HICBIRI, sure: ['9 dk', '12 dk'] });
  });
  test('elle dokunulmamış, korunmuş ya da rotadakiyle aynı olmuş değer söylenmez', () => {
    assert.equal(ezilen({}, { kaynak: M(3), ayarSuresiDk: '45', birimSureDk: '5' }, {}), null);
    assert.equal(ezilen({}, { ayarSuresiDk: '45' }, { kaynak: M(2), birimSureDk: '9' }), null);
    assert.equal(ezilen({}, { kaynak: M(2), birimSureDk: '9' }, { kaynak: M(2), birimSureDk: '9.0' }), null);
    assert.equal(ezilen(FASON, { ...FASON, terminGun: 8 }, FASON), null);
  });
});
