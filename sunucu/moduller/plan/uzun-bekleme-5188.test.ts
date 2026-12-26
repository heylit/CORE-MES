import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';

// 5188: kişi ya da aparat haftalarca doluysa iş boşaldığı ana yerleşir; hiç kişisi olmayan ya da kişinin aralıksız süresine sığmayan iş yerleşmez
// ve nedeni kişidir. Eksen pazartesi 00:00, dilim 15 dakika, hazırlık yok, parça başına 1 saat. Veriler uydurmadır.
type Kayit = Record<string, unknown>;
interface Is { m: string; S: number; C: number }
interface Plan { ops: Record<string, Is>; fail: string[]; failNeden: Record<string, { kod: string; tani?: { alt: string; gerek: number | null; mevcut: number | null } }>; gun: number }
interface Kisi { id: string; vardiya: string; gruplar?: string[] }
interface Kurgu {
  vardiyalar?: Kayit[]; gunler?: number; kisiler: Kisi[]; adetler: number[]; aparat?: number; devamsizlik?: { personel: string; gun: string }[]; kapali?: string[]; oran?: number;
}
const GUNDUZ = { id: 'V1', bas: '08:00', bit: '18:00', molalar: [{ bas: '12:00', bit: '13:00' }] };
const GECE = { id: 'G', bas: '20:00', bit: '06:00', molalar: [] };
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
// Her iş ayrı makinededir: M0, M1, ... Makineler atölyenin bütün vardiyalarında açıktır.
function planla(k: Kurgu): Plan {
  const v = k.vardiyalar ?? [GUNDUZ], b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  const m = vm.runInContext(degerlendirmeKodu(), b) as { degerlendir: (...a: unknown[]) => { sonuc: { plan: Plan } } };
  const D = {
    meta: { ad: 'Ornek', baslangic: '2027-01-04' }, vardiyalar: v, calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < (k.gunler ?? 5) ? v.map((x) => x['id']) : []])), tatiller: [],
    tezgahlar: k.adetler.map((_, i) => ({ id: `M${String(i)}`, ad: `M${String(i)}`, grup: 'G1', verim: 1, ucret: 100, opOran: k.oran ?? 1 })),
    personel: k.kisiler.map((p) => ({ id: p.id, ad: p.id, vardiya: p.vardiya, gruplar: p.gruplar ?? ['G1'], ayar: true })), devamsizlik: k.devamsizlik ?? [],
    urunler: k.adetler.map((_, i) => ({ id: `U${String(i)}`, rota: [{ k: '10', bag: [], tezgahlar: [{ id: `M${String(i)}`, ayar: 0, cevrim: 60 }], ...(k.aparat === undefined ? {} : { aparat: 'AP1' }) }] })),
    siparisler: k.adetler.map((adet, i) => ({ id: `S${String(i)}`, urun: `U${String(i)}`, adet, termin: '2027-03-01 23:59', oncelik: 2 })),
    aparatlar: k.aparat === undefined ? [] : [{ id: 'AP1', adet: k.aparat }], malzemeler: [], satinalma: [], tedarikciler: [], fasoncular: [], ayarMatrisi: [], ikincilKaynaklar: [], musteriler: [], opAdet: {}, planDenge: 25,
    ayarlar: { tasimaSaat: 0, transferOran: 0.25, faiSaat: 0, programSaat: 0, ayarciUcret: null, mesaiUcret: null },
  };
  const calisma = {
    surum: 2, setId: 'tmi', D, down: [], ekMesai: [], locks: {}, pref: {}, gercek: {}, w: { dondurma: 0, famK: 0.3, mat: 'karma', sure: 1, rule: 'atcs' }, param: { tampon: false, tamponZ: 1.28, acilPay: 0, bolmeKip: 'kapali', bolmeMaks: 3 },
    kapali: k.kapali ?? [], kisitSurum: 2, bedel: null, olaylar: [], plan: null, dataVer: 1, senaryolar: [], canli: null, canliSurum: 0, tabanSurum: 0, iz: [], rrSavedAt: 0, karar1650: 1,
  };
  const r = m.degerlendir(calisma, null, null, '2027-01-04', Date.UTC(2027, 0, 4, 5), { tur: 'plan-kur' });
  return JSON.parse(JSON.stringify({ ...r.sonuc.plan, gun: vm.runInContext('takvimGunu()', b) as number })) as Plan;
}
const sirali = (p: Plan) => Object.values(p.ops).sort((a, b) => a.S - b.S);
const enCokBirlikte = (l: Is[]) => Math.max(...l.map((a) => l.filter((b) => b.S <= a.S + 1e-6 && b.C > a.S + 1e-6).length));
const neden = (p: Plan, id: string) => { const t = p.failNeden[id]?.tani; return t ? [t.alt, t.gerek, t.mevcut] : null; };
const OPERATOR: Kisi[] = [{ id: 'P1', vardiya: 'V1' }];

describe('plan motoru: uzun süre dolu kişi ve aparat (5188)', () => {
  test('tek operatör, on makinede yirmişer saatlik on iş: hepsi art arda yerleşir, takvim büyümez', () => {
    const p = planla({ kisiler: OPERATOR, adetler: Array<number>(10).fill(20) }), l = sirali(p);
    assert.deepEqual([p.fail, l.length, enCokBirlikte(l), p.gun], [[], 10, 1, 240]);
  });
  test('tek aparat, kırkar saatlik altı iş: hepsi yerleşir', () => {
    const p = planla({ kisiler: OPERATOR, kapali: ['personel', 'yetkin'], aparat: 1, adetler: Array<number>(6).fill(40) }), l = sirali(p);
    assert.deepEqual([p.fail, l.length, enCokBirlikte(l), p.gun], [[], 6, 1, 240]);
  });
  test('kişi ve aparat birlikte: iki aparatta tek operatör sınırlar; iki operatörde tek aparat sınırlar', () => {
    const iki: Kisi[] = [...OPERATOR, { id: 'P2', vardiya: 'V1' }];
    for (const k of [{ kisiler: OPERATOR, aparat: 2, en: 1 }, { kisiler: iki, aparat: 1, en: 1 }, { kisiler: iki, aparat: 2, en: 2 }]) {
      const p = planla({ kisiler: k.kisiler, aparat: k.aparat, adetler: Array<number>(10).fill(20) });
      assert.deepEqual([p.fail, enCokBirlikte(sirali(p))], [[], k.en]);
    }
  });
  test('grubunda kişi olmayan iş yerleşmez, nedeni kişidir; gece yarısını aşan vardiyada da ileri tarih almaz', () => {
    for (const vardiyalar of [[GUNDUZ], [GUNDUZ, GECE], [GECE]]) {
      const p = planla({ vardiyalar, gunler: 7, kisiler: [{ id: 'P1', vardiya: 'V1', gruplar: ['G2'] }], adetler: [2] });
      assert.deepEqual([p.fail, neden(p, 'S0.10')], [['S0.10'], ['kisi', null, null]]);
    }
  });
  test('kişisi makinenin çalışmadığı vardiyada olan iş yerleşmez, nedeni kişidir', () => {
    const p = planla({ vardiyalar: [GUNDUZ], kisiler: [{ id: 'P1', vardiya: 'YOK' }], adetler: [2] });
    assert.deepEqual([p.fail, neden(p, 'S0.10')?.[0]], [['S0.10'], 'kisi']);
  });
  test('tek operatörü gece vardiyasında olan iş geceye yerleşir', () => {
    const p = planla({ vardiyalar: [GUNDUZ, GECE], gunler: 7, kisiler: [{ id: 'P1', vardiya: 'G' }], adetler: [2] });
    assert.deepEqual([p.fail, p.ops['S0.10']?.S, p.ops['S0.10']?.C], [[], 20, 22]);
  });
  test('operatör izindeyken iş dönüş gününe gider', () => {
    const p = planla({ kisiler: OPERATOR, adetler: [2], devamsizlik: ['2027-01-04', '2027-01-05', '2027-01-06'].map((gun) => ({ personel: 'P1', gun })) });
    assert.deepEqual([p.fail, p.ops['S0.10']?.S], [[], 3 * 24 + 8]);
  });
  test('kişinin aralıksız süresinden uzun iş yerleşmez; nedeni dolu makine değil kişidir', () => {
    const k = { vardiyalar: [GUNDUZ, GECE], gunler: 7, kisiler: OPERATOR };
    assert.deepEqual(planla({ ...k, adetler: [9] }).fail, []);
    const p = planla({ ...k, adetler: [12] });
    assert.deepEqual([p.fail, neden(p, 'S0.10')], [['S0.10'], ['kisi', 12, 9]]);
  });
});
