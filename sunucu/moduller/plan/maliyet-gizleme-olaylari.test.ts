import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlanlamaCalismasi } from '../../../istemci/src/moduller/plan/planlama/tipler.ts';
import { ornekCalisma } from '../../../istemci/src/moduller/plan/planlama/maliyet/test-verisi.ts';
import * as Y from '../../../istemci/src/moduller/plan/planlama/maliyet/yazmalar.ts';
import { IZ_PARA_OLAYLARI } from './maliyet-gizleme.ts';

// Ayrıntı süzmesi olay adına bakar (maliyet-gizleme.ts IZ_PARA_OLAYLARI); adları istemcinin maliyet yazmaları verir ve liste elle tutulur.
// Her yazma, para alanları 777 olan çalışmada yeni değer 778 ile koşar: ayrıntıda tutar görünen her olayın adı listededir.
const ESKI = 777;
const YENI = 778;
const TUTAR = /(?<!\d)77[78](?!\d)/;

const calisma = (): PlanlamaCalismasi => ornekCalisma({ D: {
  tezgahlar: [{ id: 'T1', ad: 'Deneme torna', grup: 'TORNA', ucret: ESKI, verim: 1 }],
  siparisler: [{ id: 'S1', urun: 'U1', adet: 2, termin: '2026-01-09 16:00', gelir: ESKI, vade: 30, malzeme: [] }],
  fasoncular: [{ id: 'F1', ad: 'Deneme kaplama', fiyat: ESKI, tasima: ESKI, sureGun: 2, kapasite: 1 }],
  talasFiyat: [{ kalite: 'ORN-K1', cins: 'Deneme celik', fiyat: ESKI }],
  kgFiyat: [{ id: 'KG-1', cins: 'Deneme celik', kalite: 'ORN-K1', form: 'Cubuk', fiyat: ESKI, fire: 5 }],
  ayarlar: { mesaiUcret: ESKI, ayarciUcret: ESKI },
  planTL: { operatorUcret: ESKI },
  maliyetSis: {
    verim: 85, kwh: ESKI, tez: { T1: { bedel: ESKI, omur: 10, hurda: ESKI, kw: 15, yuk: 0.5, alan: 20, sarf: ESKI, bakim: ESKI } },
    kalemler: [{ id: 'K1', ad: 'Deneme gider', tur: 'sabit', aylik: ESKI, anahtar: 'alan', kapsam: '' }], dolayli: [{ id: 'G1', gorev: 'Deneme gorev' }],
  },
  mesaiSis: { ucret: { P1: { yil: 2 } } },
  fasonKarar: { S1: { karar: 'fason' } },
}, ekMesai: [{ m: 'T1', gun: 1, vardiya: 'V1' }] });

// Modülün bütün yazmaları; yeni yazma buraya girmeden test kırmızıdır (aşağıdaki kapsam testi).
const YAZMALAR: Record<string, (y: Y.Yaz, D: PlanlamaCalismasi['D']) => void> = {
  tezUcretYaz: (y, D) => { Y.tezUcretYaz(y, D, 'T1', YENI); },
  maliyetAyariYaz: (y, D) => { Y.maliyetAyariYaz(y, D, 'operatorUcret', YENI); },
  ucretYaz: (y, D) => { Y.ucretYaz(y, D, 'mesaiUcret', YENI); Y.ucretYaz(y, D, 'ayarciUcret', YENI); },
  kgAlanYaz: (y, D) => { Y.kgAlanYaz(y, D, 'KG-1', 6, 'ORN'); },
  kgSilYaz: (y, D) => { Y.kgSilYaz(y, D, 'KG-1'); },
  kgEkleYaz: (y) => { Y.kgEkleYaz(y, { cins: 'Deneme celik', kalite: 'ORN-K2', form: 'Lama', fire: 4 }, 'ORN'); },
  fasonAlanYaz: (y, D) => { for (const k of ['saatFiyat', 'fiyat', 'tasima'] as const) Y.fasonAlanYaz(y, D, 'F1', k, YENI); },
  talasYaz: (y, D) => { Y.talasYaz(y, D, 'ORN-K1', YENI, 'ORN'); },
  beklemeAcikYaz: (y) => { Y.beklemeAcikYaz(y, true); },
  vadeBasYaz: (y) => { Y.vadeBasYaz(y, 'bitis'); },
  erkenSevkYaz: (y, D) => { Y.erkenSevkYaz(y, D, 'S1', true); },
  netKgYaz: (y, D) => { Y.netKgYaz(y, D, 'U1', 3); },
  siparisFiyatYaz: (y, D) => { Y.siparisFiyatYaz(y, D, 'S1', YENI, 45); },
  verimYaz: (y, D) => { Y.verimYaz(y, D, 90); },
  kwhYaz: (y, D) => { Y.kwhYaz(y, D, YENI); },
  kalemYaz: (y, D) => {
    Y.kalemYaz(y, D, 'K1', 'aylik', YENI); Y.kalemYaz(y, D, 'K1', 'ad', 'Deneme gider 2'); Y.kalemYaz(y, D, 'K1', 'tur', 'degisken');
    Y.kalemYaz(y, D, 'K1', 'anahtar', 'kw'); Y.kalemYaz(y, D, 'K1', 'kapsam', 'TORNA');
  },
  kalemSilYaz: (y, D) => { Y.kalemSilYaz(y, D, 'K1'); },
  kalemEkleYaz: (y) => { Y.kalemEkleYaz(y, { ad: 'Deneme gider 3', tur: 'sabit', aylik: YENI, anahtar: 'alan' }); },
  dolayliYaz: (y, D) => { Y.dolayliYaz(y, D, 'G1', 'Deneme gorev 2'); },
  dolayliSilYaz: (y, D) => { Y.dolayliSilYaz(y, D, 'G1'); },
  dolayliEkleYaz: (y) => { Y.dolayliEkleYaz(y, 'Deneme gorev 3'); },
  tezGiderYaz: (y, D) => { for (const k of ['bedel', 'hurda', 'sarf', 'bakim', 'kw'] as const) Y.tezGiderYaz(y, D, 'T1', k, YENI); },
  makineyeYaz: (y) => { Y.makineyeYaz(y, [{ id: 'T1', eski: ESKI, yeni: YENI }]); },
  kisiYilYaz: (y, D) => { Y.kisiYilYaz(y, D, 'P1', 3); },
  kisiBazliYaz: (y) => { Y.kisiBazliYaz(y, true); Y.kisiBazliYaz(y, false); },
  mesaiKuralYaz: (y, D) => { for (const k of ['aylikSaat', 'sgk', 'yanHak', 'gunlukSinir', 'geceSinir', 'yillikSinir'] as const) Y.mesaiKuralYaz(y, D, k, 12); Y.mesaiKuralYaz(y, D, 'kisiEk', YENI); },
  carpanYaz: (y, D) => { Y.carpanYaz(y, D, 'cmt', 1.5); },
  ekMesaiKaldirYaz: (y) => { Y.ekMesaiKaldirYaz(y, 0, 'T1 1 V1'); },
  fasonKararKaldirYaz: (y) => { Y.fasonKararKaldirYaz(y, 'S1'); },
  fasonTerminYaz: (y) => { Y.fasonTerminYaz(y, 'S1', '2026-01-05', null); Y.fasonTerminYaz(y, 'S1', '', null); },
};
// Tutar yazan ama listede olmayan olay: 'Mesai kuralı' kisiEk'i (yemek ve servis TL/kişi) yazar. Alanın kendisi de süzülmez
// (IC_PARA_ALANLARI mesaiSis yalnız ucret); süzülüp süzülmeyeceği ayrı karardır. Liste ya da alan değişince bu satır düşer.
const BILINEN = new Set(['Mesai kuralı']);
// Çalışmanın içini yazan yardımcılar; değişiklik açmaz.
const YARDIMCI = new Set(['dYaz', 'msYaz', 'mesYaz']);

function kosu(): { ad: string; ne: string; ayrinti: string }[] {
  const l: { ad: string; ne: string; ayrinti: string }[] = [];
  for (const [ad, f] of Object.entries(YAZMALAR)) {
    const c = calisma();
    f((ne, ayrinti, fn) => { if (fn(c) === false) return false; l.push({ ad, ne, ayrinti }); return true; }, c.D);
  }
  return l;
}

test('3967: maliyet yazmalarının hepsi denenir', () => {
  const yazmalar = Object.entries(Y).filter(([k, v]) => typeof v === 'function' && /Yaz$/.test(k) && !YARDIMCI.has(k)).map(([k]) => k).sort();
  assert.deepEqual(yazmalar, Object.keys(YAZMALAR).sort());
  const yazan = new Set(kosu().map((x) => x.ad));
  assert.deepEqual(Object.keys(YAZMALAR).filter((k) => !yazan.has(k)), [], 'değişiklik yazmayan deneme: veri eksik');
});

test('3967: ayrıntısında tutar görünen her olay para olayları listesindedir', () => {
  const l = kosu();
  assert.ok(l.some((x) => TUTAR.test(x.ayrinti)), 'tutar ayrıntısı hiç görülmedi');
  const eksik = l.filter((x) => TUTAR.test(x.ayrinti) && !IZ_PARA_OLAYLARI.includes(x.ne) && !BILINEN.has(x.ne)).map((x) => `${x.ad}: ${x.ne} (${x.ayrinti})`);
  assert.deepEqual(eksik, []);
  for (const ne of BILINEN) assert.ok(!IZ_PARA_OLAYLARI.includes(ne) && l.some((x) => x.ne === ne && TUTAR.test(x.ayrinti)), `${ne} artık bilinen boşluk değil; BILINEN'den çıkar`);
});
