import assert from 'node:assert/strict';
import { test } from 'node:test';
import { motorYukle, type MotorDurumu } from './plan-motoru.ts';

// 4864: aynı vardiya, grup ve ayar yetkisindeki kişiler motorda birlikte toplanır. Birlikte derlenen kapasite, her kişinin tek başına
// derlenen kapasitesinin toplamına eşittir; izinli günde yalnız izinli düşer. Veriler uydurmadır; başlangıç 2026-01-05 pazartesi.
type Kisi = { id: string; vardiya: string; gruplar: string[]; makineler: string[]; ayar?: boolean };
const k = (id: string, vardiya: string, gruplar: string[], makineler: string[], ayar?: boolean): Kisi => ({ id, vardiya, gruplar, makineler, ...(ayar ? { ayar } : {}) });
const KISILER: Kisi[] = [
  k('P1', 'V1', ['G'], ['T1']), k('P2', 'V1', ['G'], ['T1']), k('P3', 'V1', ['G'], ['T2'], true), k('P4', 'V1', ['G', 'H'], ['T1', 'T2']),
  k('P5', 'V3', ['G'], ['T1']), k('P6', 'V3', ['G'], ['T1'], true), k('P7', 'V1', [], [], true), k('P8', 'V1', ['YOK'], ['T9']), k('P9', 'V9', ['G'], ['T1']),
];
const veri = (personel: Kisi[]) => ({
  meta: { baslangic: '2026-01-05' }, ayarlar: {},
  vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }, { id: 'V3', bas: '22:00', bit: '06:00' }],
  calismaGunleri: { pzt: ['V1', 'V3'], sal: ['V1', 'V3'], car: ['V1'], per: ['V1', 'V3'], cum: ['V1'], cmt: [], paz: [] },
  tatiller: ['2026-01-14'],
  devamsizlik: [{ personel: 'P1', gun: '2026-01-06' }, { personel: 'P3', gun: '2026-01-06' }, { personel: 'P6', gun: '2026-01-08' }],
  tezgahlar: [{ id: 'T1', grup: 'G' }, { id: 'T2', grup: 'H' }],
  personel,
  urunler: [{ id: 'U', rota: [{ k: 10, ad: 'Torna', tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }] }] }],
  siparisler: [{ id: 'S1', adet: 1, termin: '2026-01-20', urun: 'U' }],
});
type Derleme = { capTot: Float32Array; capAyar: Float32Array; ayarTanim: Uint8Array; capG: Record<string, Float32Array>; PK: { id: string; av: Float32Array }[]; M: Record<string, { kav?: Uint8Array }> };
const m = motorYukle();
const derle = (personel: Kisi[]): Derleme => m.compile({
  D: veri(personel), now: 0, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, w: { ...m.W0, tampon: false },
} as unknown as MotorDurumu) as unknown as Derleme;
const topla = (diziler: ArrayLike<number>[]): number[] => Array.from({ length: diziler[0]!.length }, (_, i) => diziler.reduce((t, d) => t + d[i]!, 0));

test('4864-3: kişiler birlikte toplanınca kapasite tek tek hesapla aynıdır, izinli yalnız kendi gününde düşer', () => {
  const hep = derle(KISILER), tek = KISILER.map((x) => derle([x]));
  assert.deepEqual(Array.from(hep.capTot), topla(tek.map((x) => x.capTot)));
  assert.deepEqual(Array.from(hep.capAyar), topla(tek.map((x) => x.capAyar)));
  assert.deepEqual(Array.from(hep.ayarTanim), topla(tek.map((x) => x.ayarTanim)));
  for (const g of ['G', 'H']) assert.deepEqual(Array.from(hep.capG[g]!), topla(tek.map((x) => x.capG[g]!)), g);
  for (const p of hep.PK) assert.deepEqual(Array.from(p.av), Array.from(tek.flatMap((x) => x.PK).find((x) => x.id === p.id)!.av), p.id);
  // Salı 10:00 (P1 ve P3 izinli): gruptaki dört V1 kişisinden ikisi kalır; ayarcı tanımı izinden etkilenmez.
  const sali = (24 + 10) * 4, car = (48 + 10) * 4;
  assert.deepEqual([hep.capTot[sali], hep.capAyar[sali], hep.ayarTanim[sali]], [2, 1, 2]);
  assert.deepEqual([hep.capTot[car], hep.capAyar[car], hep.ayarTanim[car]], [4, 2, 2]);
});
