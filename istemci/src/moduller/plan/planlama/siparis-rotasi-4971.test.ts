import { describe, expect, it } from 'vitest';
import { bitenAdimMaliyeti, isTanimlari, maliyetBaglami, takvimKur } from './maliyet/kurallar.ts';
import { ornekCalisma } from './maliyet/test-verisi.ts';
import { pgNedenler } from './motor/atolye/kurallar.ts';
import { adaySureleri } from './motor/cizelge/kurallar.ts';
import { derle, girdiKur, planOku } from './motor/kurallar.ts';
import { darbogaz, fasonSatirlari, kayitliPlan, partiKurali } from './siparis/kurallar.ts';
import { siparisRotasi, type PlanlamaCalismasi, type RotaAdimi, type Siparis } from './tipler.ts';
import { ufukVerisi, zamanKur } from './ufuk/kurallar.ts';

// 4971: emirde yeri değişen adım (siparişin adimYeri'ndeki fark) her hesapta, reçetesi baştan öyle olan siparişle aynı sonucu verir.
type Yer = NonNullable<Siparis['adimYeri']>;
const FASONA: Yer = { 10: { tezgahlar: null, fason: 'F1', fasonGun: 6 } };
const TEZGAHI: Yer = { 10: { tezgahlar: [{ id: 'T2', cevrim: 30, ayar: 90 }, { id: 'T3', cevrim: 45, ayar: 30 }] } };
const ICERI: Yer = { 20: { tezgahlar: [{ id: 'T2', cevrim: 15, ayar: 60 }], fason: null } };

const ROTA = [{ k: '10', ad: 'Tornalama', tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 12 }] }, { k: '20', ad: 'Kaplama', fason: 'F1', fasonGun: 3, bag: [['10']] }];
const TEZGAHLAR = [{ id: 'T1', ad: 'Deneme torna', grup: 'TORNA', ucret: 100, verim: 1 }, { id: 'T2', ad: 'Deneme freze', grup: 'FREZE', ucret: 300, verim: 1 }, { id: 'T3', ad: 'Deneme freze 2', grup: 'FREZE', ucret: 200, verim: 1 }];

function calisma(yer: Yer, kaynak: 'emir' | 'recete', ek: Record<string, unknown> = {}): PlanlamaCalismasi {
  const op = (k: string, S: number, C: number) => {
    const f = yer[k] && 'fason' in yer[k] ? yer[k].fason : k === '20' ? 'F1' : null, m = f ? `@${f}` : yer[k]?.tezgahlar?.[0]?.id ?? 'T1';
    return { id: `S1.${k}`, job: 'S1', m, S, C, su: 0, run: f ? 0 : 2, ...(f ? { fas: true } : {}) };
  };
  const c = ornekCalisma({ D: { tezgahlar: TEZGAHLAR, urunler: [{ id: 'U1', ad: 'Deneme mil', netKg: 1, rota: ROTA }] }, plan: { dataVer: 1, ops: { 'S1.10': op('10', 8, 10), 'S1.20': op('20', 34, 80) }, J: { S1: { C: 80, T: 0 } }, ozet: {} } });
  const s = { ...c.D.siparisler[0]!, adimYeri: yer }, u = c.D.urunler[0]!;
  const D = kaynak === 'emir' ? { ...c.D, siparisler: [s] } : { ...c.D, urunler: [{ ...u, rota: siparisRotasi(s, u) }] };
  return { ...c, ...ek, D } as PlanlamaCalismasi;
}

const HESAPLAR: Record<string, (c: PlanlamaCalismasi) => unknown> = {
  'maliyetin iş tanımı': (c) => [...isTanimlari(c, takvimKur(c))],
  'biten adımın maliyeti': (c) => bitenAdimMaliyeti({ ...c, bitti: { 'S1.10': 1, 'S1.20': 1 } } as PlanlamaCalismasi, c.D.siparisler[0]!),
  'maliyetteki biten işler': (c) => maliyetBaglami({ ...c, bitti: { 'S1.10': 1, 'S1.20': 1 }, plan: { ...c.plan!, ops: {} } } as PlanlamaCalismasi, null)?.biten,
  'derlenen adaylar': (c) => derle(girdiKur(c)).byId,
  'aday süreleri': (c) => { const cx = derle(girdiKur(c)); return ['S1.10', 'S1.20'].map((id) => adaySureleri(c, cx, id)); },
  'gecikme nedenleri': (c) => {
    const g = { ...c, gercek: Object.fromEntries(['S1.10', 'S1.20'].map((id) => [id, { S: 8, C: 15.5 }])) } as unknown as PlanlamaCalismasi, p = planOku(g)!;
    return pgNedenler(g, p, { canli: {}, taban: {} } as never, derle(girdiKur(g)), {}, 'S1');
  },
  'fason dönüş tahmini': (c) => fasonSatirlari(c, kayitliPlan(c)!).map((x) => [x.id, x.tahmini]),
  'darboğaz ve öteki tezgâhları': (c) => darbogaz(c.D, kayitliPlan(c)!, 'S1', 7),
  'en küçük parti': (c) => ['10', '20'].map((k) => partiKurali(c.D, 'S1', { k, m: 'T1', alt: [] })),
  // Cevap siparişin kendisini de taşır; farkın kendisi karşılaştırılmaz.
  'ufukta plan dışı sipariş': (c) => JSON.stringify(ufukVerisi({ ...c, plan: { ...c.plan!, ops: {} } } as PlanlamaCalismasi, zamanKur(c.D)!, false), (k, v: unknown) => (k === 'adimYeri' ? undefined : v)),
};

describe('4971: emirdeki yer hesaplarda reçete gibi okunur', () => {
  for (const [ad, hesap] of Object.entries(HESAPLAR)) it(ad, () => {
    for (const yer of [FASONA, TEZGAHI, ICERI]) expect(hesap(calisma(yer, 'emir'))).toEqual(hesap(calisma(yer, 'recete')));
    // Hesap yere duyarlıdır: en az bir değişiklik sonucu değiştirir.
    expect([FASONA, TEZGAHI, ICERI].some((yer) => JSON.stringify(hesap(calisma(yer, 'emir'))) !== JSON.stringify(hesap(calisma({}, 'emir'))))).toBe(true);
  });

  it('null alan yok demektir: içeri alınan adımın firması kalmaz, ürünün rotası değişmez', () => {
    const u = { rota: ROTA as unknown as RotaAdimi[] };
    expect(siparisRotasi({ adimYeri: ICERI }, u)[1]!.fason).toBeUndefined();
    expect(u.rota[1]!.fason).toBe('F1');
  });
});
