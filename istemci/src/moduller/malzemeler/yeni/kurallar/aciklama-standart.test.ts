import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import type { KartKaydi } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { aciklamaSigmayan, cekirdek, finalAc, finalStd, kuralBaglami, newDraft, optStatus, type KuralBaglami } from './index.ts';

// 4279: Açıklama 3, föy/katalog "Standart" satırı ve {std} jetonu seçilen kimyasal ve mekanik standardı aynı değerle yazar.

function baglam(): KuralBaglami {
  const ortam = ortamKur(ORNEK_AYAR);
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}
function kart(b: KuralBaglami, ek: Partial<KartKaydi> = {}, opts: Record<string, unknown> = {}): KartKaydi {
  const d = newDraft(b) as KartKaydi;
  return { ...d, fam: 'metal', cls: 'islah', grade: 'C45', form: 'cubuk', dims: { d: 50, l: 1000 }, ...ek, opts: { ...d.opts, kimstd: 'EN ISO 683-1', mekstd: 'EN ISO 683-1', ...opts } } as KartKaydi;
}
const ac3 = (d: KartKaydi, b: KuralBaglami) => finalAc(d, 2, b);

describe('4279 açıklamada seçilen standart', () => {
  test('kimyasal ve mekanik aynıysa bir kez; ayrıysa ikisi; kalitenin eski adı yazılmaz', () => {
    const b = baglam();
    expect(ac3(kart(b), b)).toBe('EN ISO 683-1');
    expect(ac3(kart(b, {}, { mekstd: 'EN 10277' }), b)).toBe('EN ISO 683-1 / EN 10277');
  });

  test('kalite adımında standart seçiliyse o önce gelir; kendiliğinden dolan kimyasal/mekanik onu ezmez', () => {
    const b = baglam();
    const d = kart(b, { stds: ['ASTM A29/A29M'] });
    expect(ac3(d, b)).toBe('ASTM A29/A29M');
    expect(finalStd(d, b)).toBe('ASTM A29/A29M');
  });

  test('{std} jetonu, katalog/föy "Standart" (finalStd) ve Açıklama 3 aynı değer', () => {
    const b = baglam();
    const d = kart(b, {}, { mekstd: 'EN 10277' });
    expect(finalStd(d, b)).toBe('EN ISO 683-1 / EN 10277');
    expect(cekirdek(b).kalipUygula('{std}', d as never)).toBe('EN ISO 683-1 / EN 10277');
  });

  test('ölçü standardı sona eklenir; toleransta geçiyorsa eklenmez; kaplama standardı en sonda', () => {
    const b = baglam();
    expect(ac3(kart(b, {}, { olcustd: 'EN 10278', kaplamastd: 'ISO 2081' }), b)).toBe('EN ISO 683-1; EN 10278; ISO 2081');
    expect(ac3(kart(b, { tol: 'EN 10278 h9' }, { olcustd: 'EN 10278' }), b)).toBe('EN ISO 683-1; EN 10278 h9');
  });

  test('uzun seçimde sona eklenen standartlar sığmayan listesine düşer', () => {
    const b = baglam();
    const d = kart(b, { com: { ...newDraft(b).com, sertifika: ['EN 10204 3.1'] } as KartKaydi['com'] }, { ut: 'EN 10308 Kalite 4', test: ['Temizlik derecesi ISO 4967 / EN 10247'], kaplamastd: 'MIL-DTL-5541 Sınıf 1A' });
    const s = aciklamaSigmayan(d, b)[2] ?? [];
    expect(s).toContain('MIL-DTL-5541 Sınıf 1A');
  });

  test('seçim kaldırılınca kalitenin ana normu döner', () => {
    const b = baglam();
    expect(ac3(kart(b, {}, { kimstd: '', mekstd: '' }), b)).toBe('EN 10083-2');
  });

  test('elle yazılmış açıklama değişmez; otomatik kayıtlı kart yeni adı gösterir', () => {
    const b = baglam();
    const elle = kart(b, { id: 'm-1', acManual: [false, false, true], com: { ...newDraft(b).com, ac3: 'ELLE STANDART' } as KartKaydi['com'] });
    expect(ac3(elle, b)).toBe('ELLE STANDART');
    expect(ac3(kart(b, { id: 'm-2' }), b)).toBe('EN ISO 683-1');
  });
});

const YENI = [
  ['Temizlik derecesi ISO 4967 / EN 10247', 'islah', 'C45', 'cubuk', 'aluminyum', '6082', 'cubuk'],
  ['Uçak kalitesi temizlik AMS 2301', 'paslanmaz', '304', 'cubuk', 'titanyum', 'GR5', 'cubuk'],
  ['Premium uçak kalitesi AMS 2300', 'islah', 'C45', 'cubuk', 'aluminyum', '6082', 'levha'],
  ['Yüzey kusuru EN 10163 (levha)', 'karbon', 'S355', 'levha', 'islah', 'C45', 'cubuk'],
  ['Yüzey kusuru EN 10221 (çubuk)', 'islah', 'C45', 'cubuk', 'karbon', 'S355', 'levha'],
  ['Sertleşebilirlik (Jominy) EN ISO 642 / ASTM A255', 'islah', 'C45', 'cubuk', 'paslanmaz', '304', 'cubuk'],
] as const;

describe('4279 muayene ve test listesinde yeni standart değerleri', () => {
  test.each(YENI)('%s: listede, uygun yerde izinli, uygunsuz yerde uyumsuz', (v, c1, g1, f1, c2, g2, f2) => {
    const b = baglam();
    expect(b.t.FAMS['metal']?.opts.find((o) => o.k === 'test')?.opts).toContain(v);
    expect(optStatus('test', v, kart(b, { cls: c1, grade: g1, form: f1 }), b).s).not.toBe('no');
    expect(optStatus('test', v, kart(b, { cls: c2, grade: g2, form: f2 }), b).s).toBe('no');
  });

  test('AMS 2300 ve AMS 2301 havacılık kalitesinde (4340) yaygın, sıradan çelikte (C45) yalnız izinli', () => {
    const b = baglam();
    for (const v of ['Uçak kalitesi temizlik AMS 2301', 'Premium uçak kalitesi AMS 2300']) {
      expect(optStatus('test', v, kart(b, { cls: 'islah', grade: '4340', form: 'cubuk' }), b).s).toBe('rec');
      expect(optStatus('test', v, kart(b, { cls: 'islah', grade: 'C45', form: 'cubuk' }), b).s).toBe('ok');
    }
  });

  test('EN 10221 tel ve altıgende de izinli; EN 10163 lama ve köşebentte izinli', () => {
    const b = baglam();
    for (const f of ['tel', 'altigen']) expect(optStatus('test', 'Yüzey kusuru EN 10221 (çubuk)', kart(b, { cls: 'islah', grade: 'C45', form: f }), b).s).not.toBe('no');
    for (const f of ['lama', 'kosebent']) expect(optStatus('test', 'Yüzey kusuru EN 10163 (levha)', kart(b, { cls: 'karbon', grade: 'S355', form: f }), b).s).not.toBe('no');
  });

  test('tane boyutu her metalde izinli', () => {
    const b = baglam();
    expect(b.t.FAMS['metal']?.opts.find((o) => o.k === 'test')?.opts).toContain('Tane boyutu ASTM E112 / ISO 643');
    expect(optStatus('test', 'Tane boyutu ASTM E112 / ISO 643', kart(b, { cls: 'aluminyum', grade: '6082', form: 'levha' }), b).s).not.toBe('no');
  });
});
