import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimBeklemesiGun, baslatilabilirAdimlar, beklemeBitisi, beklemeBitmediMetni, beklemeKalaniSaat, fasonBeklemesi, motorFasonBeklemesi, muayeneBeklemesi,
} from './kurallar.ts';

// 4366 a: adımdan sonraki bekleme (kuruma, soğuma) ardıl adımın beklemesine eklenir; bitmiş adımda bitişinden bu yana geçen düşülür.
// Motor rota adımının beklemesini kendisi kurar: motora giden payda yalnız ek adımınki kalır (iki kez beklenmez). Saat sabit (simdi parametre).
describe('uretim-emirleri adımdan sonraki bekleme (4366 a; saf)', () => {
  const simdi = Date.parse('2026-12-09T12:00:00Z');
  const once = (saat: number) => new Date(simdi - saat * 3_600_000).toISOString();
  const ic = (sira: number, ek: { beklemeDk?: string | null; durum?: string; bitis?: string | null; tur?: string } = {}) =>
    ({ id: sira, sira, fasonFirmaId: null, terminGun: null, durum: 'bekliyor', tur: 'rota', ...ek });
  const saat = (gun: number) => Math.round(gun * 24 * 1e6) / 1e6;
  const fason = (sira: number, ek: { beklemeDk?: string | null } = {}) => ({ id: sira, sira, fasonFirmaId: 7, terminGun: 3, durum: 'bekliyor', tur: 'rota', ...ek });

  test('ardıl öncülün beklemesini bekler; beklemesiz rotada 0; ilk adım beklemez', () => {
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360.0000' }), ic(2)], 2, undefined, simdi), 0.25);
    assert.equal(fasonBeklemesi([ic(1), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 1, undefined, simdi), 0);
  });

  test('fasondan önceki ve sonraki bekleme fason termine eklenir', () => {
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '720' }), fason(2, { beklemeDk: '1440' }), ic(3)], 3, undefined, simdi), 0.5 + 3 + 1);
  });

  test('bitmiş adımda geçen düşülür; süresi geçmişse 0; bitişi bilinmiyorsa beklemez; şimdi verilmezse tam', () => {
    assert.equal(saat(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(2) }), ic(2)], 2, undefined, simdi)), 4);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(8) }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: null }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(2) }), ic(2)], 2), 0.25);
  });

  test('motora giden pay: rota adımının beklemesi yok (motor kurar), ek adımınki var; muayene payında hiç yok', () => {
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '720' }), fason(2), ic(3)], 3, undefined, simdi), 3, 'fason termini kalır');
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '360', tur: 'ek' }), ic(2)], 2, undefined, simdi), 0.25);
    assert.equal(muayeneBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 2, simdi), 0);
  });

  test('adimBeklemesiGun ve beklemeKalaniSaat: kalan saat yalnız bitmiş adımda; bitmemiş adımda tamamı gün olarak', () => {
    assert.equal(adimBeklemesiGun({ beklemeDk: '90', durum: 'calisiyor' }, simdi), 90 / 1440);
    assert.equal(adimBeklemesiGun({ beklemeDk: null, durum: 'bekliyor' }, simdi), 0);
    assert.equal(saat(beklemeKalaniSaat({ beklemeDk: '360', durum: 'tamam', bitis: once(2) }, simdi)! / 24), 4);
    assert.equal(beklemeKalaniSaat({ beklemeDk: '360', durum: 'tamam', bitis: once(6) }, simdi), null);
    assert.equal(beklemeKalaniSaat({ beklemeDk: '360', durum: 'calisiyor', bitis: null }, simdi), null);
    assert.equal(beklemeKalaniSaat({ beklemeDk: null, durum: 'tamam', bitis: once(1) }, simdi), null);
  });
});

// 4366 a (D3): terminal, öncülün beklemesi bitmeden ardılı "şimdi başlatılabilir" saymaz; başlatma kural geçişiyle sorulur.
describe('uretim-emirleri bekleme bitişi ve başlatılabilir adımlar (4366 a D3; saf, saat sabit)', () => {
  const simdi = Date.parse('2026-12-09T12:00:00Z');
  const once = (saat: number) => new Date(simdi - saat * 3_600_000).toISOString();
  const a = (id: number, ek: { durum?: 'bekliyor' | 'tamam' | 'calisiyor'; beklemeDk?: string | null; bitis?: string | null; bagimlilik?: 'bekleyen' | 'akisli' | 'bagimsiz' } = {}) => ({
    id, sira: id, opNo: id * 10, durum: ek.durum ?? 'bekliyor', bagimlilik: ek.bagimlilik ?? 'bekleyen', devirAdedi: null,
    istasyonId: 1, fasonFirmaId: null, beklemeDk: ek.beklemeDk ?? null, bitis: ek.bitis ?? null,
  } as const);

  test('bitiş öncülün bitişi + beklemesidir; bitmemiş, beklemesiz ya da bitişsiz öncülde yoktur', () => {
    const l = [a(1, { durum: 'tamam', bitis: once(2), beklemeDk: '360.0000' }), a(2)];
    const b = beklemeBitisi(l, l[1]!);
    assert.equal(b?.an, simdi + 4 * 3_600_000);
    assert.equal(b?.oncul.id, 1);
    assert.equal(beklemeBitisi([a(1, { durum: 'calisiyor', beklemeDk: '360' }), a(2)], a(2)), null);
    assert.equal(beklemeBitisi([a(1, { durum: 'tamam', bitis: once(1) }), a(2)], a(2)), null);
    assert.equal(beklemeBitisi([a(1, { durum: 'tamam', bitis: null, beklemeDk: '360' }), a(2)], a(2)), null);
    assert.equal(beklemeBitisi([a(1, { durum: 'tamam', bitis: once(1), beklemeDk: '0' }), a(2)], a(2)), null);
    assert.equal(beklemeBitisi(l, l[0]!), null, 'ilk adımın öncülü yok');
  });

  test('iki öncülde (dal birleşmesi) en geç biten bekleme seçilir; sıradan bağımsız', () => {
    const birlesen = { ...a(3), onculler: [{ id: 1, tur: 'bekleyen' as const, devirAdedi: null }, { id: 2, tur: 'bekleyen' as const, devirAdedi: null }] };
    const erken = a(1, { durum: 'tamam', bitis: once(3), beklemeDk: '240' });
    const gec = a(2, { durum: 'tamam', bitis: once(2), beklemeDk: '360' });
    for (const l of [[erken, gec, birlesen], [gec, erken, birlesen]]) {
      const b = beklemeBitisi(l, birlesen);
      assert.equal(b?.oncul.id, 2);
      assert.equal(b?.an, simdi + 4 * 3_600_000);
    }
    const kisa = a(2, { durum: 'tamam', bitis: once(2), beklemeDk: '60' });
    assert.equal(beklemeBitisi([erken, kisa, birlesen], birlesen)?.oncul.id, 1, 'öteki öncülün beklemesi daha geç biter');
  });

  test('beklemesi süren adım başlatılabilir değildir; bekleme bitince ya da simdi verilmezse yine listededir', () => {
    const suruyor = [a(1, { durum: 'tamam', bitis: once(2), beklemeDk: '360' }), a(2)];
    assert.deepEqual(baslatilabilirAdimlar(suruyor, () => 10, simdi), []);
    assert.deepEqual(baslatilabilirAdimlar(suruyor, () => 10), [2], 'simdi yoksa bugünkü davranış');
    const bitti = [a(1, { durum: 'tamam', bitis: once(7), beklemeDk: '360' }), a(2)];
    assert.deepEqual(baslatilabilirAdimlar(bitti, () => 10, simdi), [2]);
    const tam = [a(1, { durum: 'tamam', bitis: once(6), beklemeDk: '360' }), a(2)];
    assert.deepEqual(baslatilabilirAdimlar(tam, () => 10, simdi), [2], 'bitiş anı geçmiş sayılır');
  });

  test('ileti öncülü, bitişi tesis saatiyle ve erken başlayan adımı söyler', () => {
    assert.equal(beklemeBitmediMetni({ opNo: 10 }, { opNo: 20 }, Date.parse('2026-12-09T13:30:00Z')), 'OP 10 sonrası bekleme bitmedi (bitiş 2026-12-09 16:30); OP 20 erken başlatılıyor.');
  });
});
