import { describe, expect, it } from 'vitest';
import { gunlukTuketim } from './toplu-talep.ts';
import { alimPlani, malzemePlani, motorGirdisi, tabanMs, tahsisEt, type AcikAlim, type MotorGirdisiKaynagi, type PlanIslemi } from './kurallar.ts';
import type { KalanMalzeme } from './kalan.ts';
import { malzemeListesi } from './liste.ts';
import type { PlanVerisi, Siparis } from '../tipler.ts';

// 5195: ekranın eksiği işe verilmemiş malzemeden hesaplanır. Veriler uydurmadır; birim ihtiyaç 1, başka yazmadıkça iş 100 adettir.
const taban = tabanMs('2026-01-05')!; const G = 24; const SIMDI = 5 * G + 8;
const is = (id: string, ek: Partial<Siparis> = {}): Siparis => ({ id, urun: 'U', adet: 100, termin: null, malzeme: [{ kod: '1', miktar: 1, adim: 'A' }], ...ek });
const op = (job: string, k: string, S: number, ek: Partial<PlanIslemi> = {}): PlanIslemi => ({ id: `${job}.${k}`, job, S, C: S + 8, done: false, ...ek });
const kal = (kalan: number, opNo = 10, dugum: string | null = null, kod = '1') => ({ kod, dugum, opNo, kalan });
interface Durum { isler: Siparis[]; ops: PlanIslemi[]; kalan: KalanMalzeme | null; stok?: number; alim?: number; biten?: string[]; bitenIs?: string[]; fire?: number }
function hesap({ isler, ops, kalan, stok = 0, alim = 0, biten = [], bitenIs = [], fire = 0 }: Durum) {
  const D: PlanVerisi = {
    tezgahlar: [], siparisler: isler, urunler: [{ id: 'U', rota: [{ k: 'A', bag: [] }, { k: 'B', bag: [['A', 'b']] }] }],
    malzemeler: [{ kod: '1', stok, fire, tedarikGun: 0, muayeneGun: 0 }],
  } as unknown as PlanVerisi;
  const alimlar: AcikAlim[] = alim > 0 ? [{ kod: '1', miktar: alim, soz: 6 * G, tedarikci: null, gecikme: 0 }] : [];
  const kaynak: MotorGirdisiKaynagi = { D, malzemeler: D.malzemeler ?? [], alimlar, islemler: ops, biten: { siparis: new Set(bitenIs), adim: new Set(biten) }, simdi: SIMDI, taban, kalan };
  const g = motorGirdisi(kaynak); const t = tahsisEt(g, taban); const plan = malzemePlani(g, taban, t);
  const liste = malzemeListesi(alimPlani(g, taban, t), plan.satirlar, SIMDI);
  const satir = liste.find((x) => x.kod === '1');
  const gunluk = gunlukTuketim({ satirlar: plan.satirlar, taban, simdi: SIMDI, bas: 5 * G, bit: 60 * G, stok: () => stok, talep: () => 0 }).satirlar[0];
  const yeni = plan.satirlar.filter((s) => s.tur === 'yeni');
  return { liste: satir?.eksik ?? 0, toplu: gunluk?.eksik ?? 0, butce: yeni.reduce((a, s) => a + s.q, 0), plansiz: plan.plansiz, gunler: [...(gunluk?.gunler ?? [])].map(([t0, h]) => [t0 / G, h.eksik]), isler: satir?.isler ?? [], ilk: satir?.ilkIhtiyac, gerekli: satir?.alimlar.map((r) => r.gerekli) };
}
const her = (d: Durum): number => { const h = hesap(d); expect(h.toplu).toBeCloseTo(h.liste); expect(h.butce).toBeCloseTo(h.liste); return h.liste; };

describe('işin verilmemiş malzemesi (5195)', () => {
  it('K1, K2, K8: başlamış işte yalnız kalan istenir; hepsi verilmişse eksik yok; verilenin fazlası başka işin eksiğini kapatmaz', () => {
    const basladi = [op('1', 'A', 4 * G)];
    expect(her({ isler: [is('1')], ops: basladi, kalan: { 1: [kal(60)] } })).toBe(60);
    expect(hesap({ isler: [is('1')], ops: basladi, kalan: { 1: [kal(60)] } })).toMatchObject({ gunler: [[5, 60]], ilk: SIMDI, gerekli: [SIMDI] });
    expect(her({ isler: [is('1')], ops: basladi, kalan: { 1: [kal(0)] } })).toBe(0);
    expect(her({ isler: [is('1'), is('2', { adet: 5 })], ops: [...basladi, op('2', 'A', 8 * G)], kalan: { 1: [kal(0)], 2: [kal(5)] } })).toBe(5);
  });

  it('K3, K5: başlamış ve başlamamış işin kalanı toplanır, stok ve açık siparişin kalanı bir kez düşer', () => {
    const d = { isler: [is('1'), is('2')], ops: [op('1', 'A', 4 * G), op('2', 'A', 9 * G)], kalan: { 1: [kal(60)], 2: [kal(100)] }, stok: 50 };
    expect(her(d)).toBe(110); expect(her({ ...d, alim: 30 })).toBe(80);
  });

  it('K4, K7: hiç verilmemiş, başlamamış iş bugünkü sayıyı verir; kalan fireyi içerir, ikinci kez eklenmez', () => {
    const d = { isler: [is('1')], ops: [op('1', 'A', 9 * G)], stok: 20, fire: 10 };
    expect(her({ ...d, kalan: null })).toBeCloseTo(90); expect(her({ ...d, kalan: { 1: [kal(110)] } })).toBeCloseTo(90);
  });

  it('alt düğümün malzemesinin hepsi verilmişse satırı gelmez, ihtiyacı sıfırdır', () => {
    expect(her({ isler: [is('1'), is('1-Y1')], ops: [op('1', 'A', 20 * G), op('1-Y1', 'A', 9 * G)], kalan: { 1: [kal(3)] } })).toBe(3);
  });

  it('K10: planda olup emri sunucuda olmayan iş (acil iş) kendi satırıyla sayılır; planda işlemi olmayan ve biten iş sayılmaz', () => {
    const d = { isler: [is('SP-1', { adet: 7 }), is('2'), is('3')], ops: [op('SP-1', 'A', 9 * G), op('3', 'A', 9 * G)], kalan: { 2: [kal(100)], 3: [kal(100)] }, bitenIs: ['3'] };
    expect(her(d)).toBe(7); expect(hesap(d).plansiz).toBe(1); expect(hesap(d).isler).toEqual(['SP-1']);
  });

  it('K13: iki adımda aynı malzeme kendi adımının gününe yazılır; başlamış ya da biten adımın kalanı bugüne', () => {
    const isler = [is('1', { malzeme: [{ kod: '1', miktar: 1, adim: 'A' }, { kod: '1', miktar: 1, adim: 'B' }] })];
    const bitti = { isler, ops: [op('1', 'B', 20 * G), op('1', 'B', 22 * G, { id: '1.B~2' })], biten: ['1.A'] };
    expect(hesap({ ...bitti, kalan: { 1: [kal(0), kal(100, 30)] } })).toMatchObject({ gunler: [[20, 100]], gerekli: [20 * G] });
    expect(hesap({ isler, ops: [op('1', 'A', 8 * G), op('1', 'B', 20 * G)], kalan: { 1: [kal(0), kal(100, 30)] } })).toMatchObject({ gunler: [[20, 100]], gerekli: [20 * G] });
    expect(hesap({ ...bitti, kalan: { 1: [kal(100), kal(100, 30)] } }).gunler).toEqual([[5, 100], [20, 100]]);
    expect(hesap({ isler, ops: [op('1', 'A', 4 * G), op('1', 'B', 20 * G)], kalan: { 1: [kal(40), kal(100, 30)] } }).gunler).toEqual([[5, 40], [20, 100]]);
    // Emrin adımı rotadakinden azsa (eski rotayla açılmış) eşleme uydurulmaz: miktar kalan, gün işin planda kalan ilk işlemi.
    expect(hesap({ ...bitti, kalan: { 1: [kal(100, 30)] } }).gunler).toEqual([[20, 100]]);
    expect(hesap({ isler, ops: [op('1', 'A', 8 * G), op('1', 'B', 20 * G)], kalan: { 1: [kal(100, 30)] } }).gunler).toEqual([[8, 100]]);
  });

  it('günü girilmemiş açık sipariş, malzemeyi tüketen adımın gününe beklenir', () => {
    const D = { tezgahlar: [], siparisler: [is('1', { malzeme: [{ kod: '1', miktar: 1, adim: 'A' }, { kod: '1', miktar: 1, adim: 'B' }] })], urunler: [{ id: 'U', rota: [{ k: 'A', bag: [] }, { k: 'B', bag: [['A', 'b']] }] }], malzemeler: [{ kod: '1', stok: 0, fire: 0, tedarikGun: 0, muayeneGun: 0 }] } as unknown as PlanVerisi;
    const g = motorGirdisi({ D, malzemeler: D.malzemeler ?? [], alimlar: [{ kod: '1', miktar: 100, soz: null, tedarikci: null, gecikme: 0 }], islemler: [op('1', 'A', 8 * G), op('1', 'B', 20 * G)], biten: { siparis: new Set(), adim: new Set() }, simdi: SIMDI, taban, kalan: { 1: [kal(0), kal(100, 30)] } });
    expect(g.alimlar[0]).toMatchObject({ soz: 20 * G, tb: true });
  });

  it('Test 1: malzemesini üst emir çekmiş partiden istenmez; başlamadan bölünen partiler kendi kalanını ister', () => {
    const parti = { isler: [is('4', { adet: 4 }), is('6', { adet: 6 })], ops: [op('4', 'B', 9 * G), op('6', 'B', 9 * G)] };
    expect(her({ ...parti, kalan: { 4: [kal(0)], 6: [kal(0)] } })).toBe(0);
    expect(her({ ...parti, kalan: { 4: [kal(4)], 6: [kal(6)] } })).toBe(10);
  });

  it('çok katmanlı emrin alt düğümü kendi işinin gününde ister; kök ve düğüm ayrı satırdır', () => {
    const d = { isler: [is('1'), is('1-Y1'), is('1-Y1-Y2')], ops: [op('1', 'A', 20 * G), op('1-Y1', 'A', 9 * G), op('1-Y1-Y2', 'A', 7 * G)], kalan: { 1: [kal(3), kal(5, 20, '0.1'), kal(7, 30, '0.1.2')] } };
    expect(hesap(d).gunler).toEqual([[7, 7], [9, 5], [20, 3]]);
  });

  it('K14: 200 rastgele örnekte liste, toplu talep ve bütçe koddan bağımsız sayımla aynıdır; eksi değer yoktur', () => {
    let tohum = 5195; const r = (n: number): number => { tohum = (tohum * 48271) % 2147483647; return tohum % n; };
    for (let i = 0; i < 200; i++) {
      const isler: Siparis[] = []; const ops: PlanIslemi[] = []; const kalan: Record<string, ReturnType<typeof kal>[]> = {}; let ihtiyac = 0;
      for (let j = 1; j <= 1 + r(5); j++) {
        const id = String(j); const adet = 1 + r(20); const iki = r(2) === 1; const plansiz = r(6) === 0;
        isler.push(is(id, { adet, malzeme: [{ kod: '1', miktar: 2, adim: 'A' }, ...(iki ? [{ kod: '1', miktar: 1, adim: 'B' }] : [])] }));
        // Verilen ihtiyacı aşabilir; partinin ihtiyacını üst emir karşılamış olabilir (sunucu kalanı 0 verir).
        let verilen = r(3) === 0 ? 0 : r(adet * 4); const l: ReturnType<typeof kal>[] = [];
        for (const [n, b] of [[10, adet * 2], ...(iki ? [[20, adet]] : [])] as [number, number][]) { const d = Math.min(verilen, b); verilen -= d; l.push(kal(b - d, n)); if (!plansiz) ihtiyac += b - d; }
        kalan[id] = l;
        if (!plansiz) ops.push(op(id, 'A', (2 + r(12)) * G), op(id, 'B', (15 + r(12)) * G));
      }
      const stok = r(40); const alim = r(2) * r(30); const beklenen = Math.max(0, ihtiyac - stok - alim);
      const h = hesap({ isler, ops, kalan, stok, alim });
      expect([h.liste, h.toplu, h.butce].map((x) => Math.round(x * 1000) / 1000), JSON.stringify({ i, stok, alim, ihtiyac })).toEqual([beklenen, beklenen, beklenen]);
      expect(h.gunler.every(([, q]) => q! >= 0)).toBe(true);
    }
  });
});
