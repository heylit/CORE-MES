import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ILETILER, talepOnayiHali } from './kurallar.ts';
import {
  beklemedenOnayReddi, bekleyenOnay, cizimPlanlamayiGeriAlirMi, kategoriPlanlamayiAtlarMi, onayAdimlari, onaySirasiReddi, planlamaOnayi, type OnayAsamasi,
} from './planlama-onayi-kurallar.ts';

const [ACAN, PLANLAMA, ONAYCI] = [1, 2, 3];
const AD: Record<number, string> = { 1: 'ORN Acan', 2: 'ORN Planlama', 3: 'ORN Onayci' };
let saat = 0;
const satir = (tur: 'gonder' | 'onay' | 'ret', kisiId: number, asama?: OnayAsamasi, ek: { onayKaldirma?: 'kaldirma' | 'duzenleme'; vekaletenAdi?: string } = {}) =>
  ({ tur, kisiId, kisiAdi: AD[kisiId]!, zaman: `2026-12-28T08:${String((saat += 1) % 60).padStart(2, '0')}:00.000Z`, ...(asama === undefined ? {} : { asama }), ...ek });
const haller = (l: Parameters<typeof onayAdimlari>[0]) => { const a = onayAdimlari(l); return a === null ? null : [a.planlama.hal, a.onay.hal]; };

const bekler = () => satir('gonder', ACAN, 'planlama_bekliyor');
const verildi = () => satir('gonder', PLANLAMA, 'planlama');

describe('talebin 1. onayı (planlama) ve 2. onayı', () => {
  test('defterin her hâlinde bekleyen onay ve iki adımın hâli', () => {
    const durumlar: [string, ReturnType<typeof satir>[], ReturnType<typeof bekleyenOnay>, string[] | null][] = [
      ['kayıt yok', [], null, null],
      ['1. onay istenmeyen (göçten önceki) gönderim', [satir('gonder', ACAN)], 'onay', ['gerekmedi', 'bekliyor']],
      ['1. onay istenmeyen talep onaylandı', [satir('gonder', ACAN), satir('onay', ONAYCI)], null, ['gerekmedi', 'verildi']],
      ['gönderildi', [bekler()], 'planlama', ['bekliyor', 'sirada']],
      ['1. onay verildi', [bekler(), verildi()], 'onay', ['verildi', 'bekliyor']],
      ['iki onay da verildi', [bekler(), verildi(), satir('onay', ONAYCI)], null, ['verildi', 'verildi']],
      ['1. onay beklenmeden onaylandı', [bekler(), satir('onay', ONAYCI)], null, ['beklenmedi', 'verildi']],
      ['1. onayda reddedildi', [bekler(), satir('ret', PLANLAMA, 'planlama')], null, ['ret', 'sirada']],
      ['1. onay beklenirken 2. onaycı reddetti', [bekler(), satir('ret', ONAYCI)], null, ['beklenmedi', 'ret']],
      ['2. onayda reddedildi', [bekler(), verildi(), satir('ret', ONAYCI)], null, ['verildi', 'ret']],
      ['ret sonrası yeniden gönderildi', [bekler(), verildi(), satir('ret', ONAYCI), bekler()], 'planlama', ['bekliyor', 'sirada']],
      ['çizim eklenince 1. onay yeniden bekliyor', [bekler(), verildi(), bekler()], 'planlama', ['bekliyor', 'sirada']],
      ['onayı kaldırıldı', [bekler(), verildi(), satir('onay', ONAYCI), satir('ret', ONAYCI, undefined, { onayKaldirma: 'kaldirma' })], null, ['kaldirildi', 'kaldirildi']],
      ['onayı kaldırılıp düzenlendi', [bekler(), verildi(), satir('onay', ONAYCI), satir('ret', ONAYCI, undefined, { onayKaldirma: 'kaldirma' }),
        satir('ret', ACAN, undefined, { onayKaldirma: 'duzenleme' })], null, ['kaldirildi', 'kaldirildi']],
      ['1. onay istenmeyen talebin onayı kaldırıldı', [satir('gonder', ACAN), satir('onay', ONAYCI), satir('ret', ONAYCI, undefined, { onayKaldirma: 'kaldirma' })], null, ['gerekmedi', 'kaldirildi']],
    ];
    for (const [ad, defter, bekleyen, beklenen] of durumlar) {
      assert.equal(bekleyenOnay(defter), bekleyen, ad);
      assert.deepEqual(haller(defter), beklenen, ad);
      // 1. onay talebi onaylı göstermez: defterin son satırına bakan her yer 2. onaya kadar bekliyor okur.
      if (bekleyen !== null) assert.equal(talepOnayiHali(defter), 'bekliyor', ad);
    }
  });

  test('1. onayın kişisi, zamanı ve vekaleti görünür; yalnız gönderimle aynı anda yazılmış eski onay "açan" işaretlidir', () => {
    const vekaletli = satir('gonder', PLANLAMA, 'planlama', { vekaletenAdi: 'ORN Mudur' });
    assert.deepEqual(onayAdimlari([bekler(), vekaletli])!.planlama, { hal: 'verildi', kisiAdi: 'ORN Planlama', zaman: vekaletli.zaman, vekaletenAdi: 'ORN Mudur', acan: false });
    const kendi = satir('gonder', PLANLAMA, 'planlama_bekliyor');
    const eski = [kendi, { ...verildi(), zaman: kendi.zaman }];
    assert.equal(onayAdimlari(eski)!.planlama.acan, true);
    assert.equal(onayAdimlari([...eski, satir('onay', ONAYCI)])!.planlama.acan, true, '2. onay işareti kaldırmaz');
    assert.equal(onayAdimlari([bekler(), verildi(), ...eski])!.planlama.acan, true, 'çizimle yinelenen turda son onaya bakılır');
    assert.equal(onayAdimlari([kendi, verildi()])!.planlama.acan, false, 'düğmeyle verilen onay ayrı andadır');
    assert.equal(onayAdimlari([...eski, bekler(), verildi()])!.planlama.acan, false, 'eski onaydan sonra düğmeyle verilen onay');
    assert.equal(onayAdimlari([kendi, { ...satir('gonder', ACAN, 'planlama'), zaman: kendi.zaman }])!.planlama.acan, false, 'başkasının onayı');
    assert.equal(onayAdimlari([bekler(), verildi()])!.planlama.acan, false);
    assert.equal(planlamaOnayi([bekler(), verildi(), satir('onay', ONAYCI)])?.kisiId, PLANLAMA);
    assert.equal(planlamaOnayi([bekler(), verildi(), bekler()]), null, 'yeniden beklenen 1. onay yürürlükte değildir');
  });

  test('aşamasız istek 1. onayı bekleyen talepte hiçbir onayı vermez', () => {
    assert.equal(onaySirasiReddi(undefined, 'planlama'), ILETILER.planlamaBekliyor);
    assert.equal(onaySirasiReddi(undefined, 'onay'), null, 'göçten önceki talep eski sekmeden de onaylanır');
    assert.equal(onaySirasiReddi('planlama', 'planlama'), null);
    assert.equal(onaySirasiReddi('planlama', 'onay'), ILETILER.planlamaSirasi);
    assert.equal(onaySirasiReddi('onay', 'planlama'), null);
  });

  test('1. onay beklenmeden 2. onay yalnız gerekçeyle', () => {
    const g = { sira: 'onay', bekleyen: 'planlama', sonuc: 'onay', notlar: '' } as const;
    assert.equal(beklemedenOnayReddi(g), ILETILER.beklemedenGerekce);
    assert.equal(beklemedenOnayReddi({ ...g, notlar: 'ORN acil' }), null);
    assert.equal(beklemedenOnayReddi({ ...g, bekleyen: 'onay' }), null);
    assert.equal(beklemedenOnayReddi({ ...g, sira: 'planlama' }), null);
  });

  test('1. onaydan sonra eklenen çizim 1. onayı geri alır; 1. onayı kendisi verdiyse almaz', () => {
    assert.equal(cizimPlanlamayiGeriAlirMi([bekler(), verildi()], ACAN), true);
    assert.equal(cizimPlanlamayiGeriAlirMi([satir('gonder', PLANLAMA, 'planlama_bekliyor'), verildi()], PLANLAMA), false);
    assert.equal(cizimPlanlamayiGeriAlirMi([bekler()], ACAN), false);
    assert.equal(cizimPlanlamayiGeriAlirMi([satir('gonder', ACAN)], ACAN), false);
  });

  test('planlama onayı istemeyen kategoride onaylanan talep, isteyen kategoriye geçemez', () => {
    const g = { onayli: true, planlamaVerildi: false, eskiIster: false, yeniIster: true };
    assert.equal(kategoriPlanlamayiAtlarMi(g), true);
    assert.equal(kategoriPlanlamayiAtlarMi({ ...g, onayli: false }), false);
    assert.equal(kategoriPlanlamayiAtlarMi({ ...g, planlamaVerildi: true }), false);
    assert.equal(kategoriPlanlamayiAtlarMi({ ...g, eskiIster: true }), false);
    assert.equal(kategoriPlanlamayiAtlarMi({ ...g, yeniIster: false }), false);
  });
});
