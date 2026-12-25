import { describe, expect, it } from 'vitest';
import { maliyetBaglami } from '../maliyet/kurallar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { bitisGecmisi, emirAdimlari } from './adimlar.ts';
import type { SatisKaydi } from './kurallar.ts';
import { eksikYazisi, satisMaliyeti, satisYazilari, type MaliyetKaydi } from './maliyet.ts';
import { bag, calismaDegeri, calismaKur, calismaninKayitlari, emir, girdi, termin, type Is, type Kurulum } from './test-veri.ts';

// Uydurma birim maliyetler: tezgâh saati 100 TL, fason parça başı 5 TL, genel gider saat başı 10 TL.
const PARA = { tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', ucret: 100, verim: 1 }], fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2, fiyat: 5 }], planTL: { genelGider: 10 } };
// Plandaki iç adımların işleme süresi (saat).
function kur(isler: readonly Is[], ek: Record<string, unknown> = {}, saat: Record<string, number> = {}): PlanlamaCalismasi {
  const d = calismaDegeri(isler, { ...PARA, ...ek }) as { plan: { ops: Record<string, { run?: number; su?: number }> } };
  for (const [id, h] of Object.entries(saat)) Object.assign(d.plan.ops[id]!, { run: h, su: 0 });
  // Arıza tamponu kapalı: süreler olduğu gibi sayılsın.
  return Object.assign(calismaKur(isler, { ...PARA, ...ek }), { plan: d.plan, param: { tampon: false } }) as PlanlamaCalismasi;
}
function hesap(c: PlanlamaCalismasi, k: Kurulum = {}): { x: SatisKaydi; m: MaliyetKaydi }[] {
  const b = maliyetBaglami(c, k.emirler ?? girdi(c, k).emirler); if (b === null) throw new Error('bağlam yok');
  return calismaninKayitlari(c, k).map((x) => ({ x, m: satisMaliyeti(b, x) }));
}
const tl = (n: number): string => String(Math.round(n));
const yazi = (r: { x: SatisKaydi; m: MaliyetKaydi }, gorur = true) => { const y = satisYazilari(r.x, r.m, gorur, tl); return [y.tutar.yazi, y.maliyet.yazi, y.gec.yazi, y.kar.yazi]; };
const IKI: Is[] = [{ id: '1', urun: 'U2', C: 30, termin: termin(30, 100), gelir: 5000 }, { id: '2', urun: 'U2', C: 40, termin: termin(40, 100), gelir: 3000 }];
const BAG = { bag: { 1: bag('7'), 2: bag('7') } };

describe('satış siparişinin maliyeti', () => {
  it('iki emrin satışı ve maliyeti toplanır; kâr satıştan maliyet, gecikme, vade ve bekleme düşülünce kalandır', () => {
    const [r] = hesap(kur(IKI, {}, { '1.b1': 10, '2.b1': 4 }), BAG);
    // 14 saat × (100 + 10) TL.
    expect(r!.m).toMatchObject({ tutar: 8000, gec: 0, eksik: [], emir: 2 }); expect(r!.m.maliyet).toBeCloseTo(1540);
    expect(r!.m.kalem).toMatchObject({ isl: 1400, gg: 140, mal: 0, fas: 0 });
    expect(r!.m.kar).toBeCloseTo(8000 - 1540 - r!.m.bek);
  });

  it('bir emrin fiyatı eksikse kısmi satış ve kâr yazılmaz, maliyet yazılır; fiyatı görmeyene eksik denmez', () => {
    const [r] = hesap(kur(IKI.map((x) => (x.id === '2' ? { ...x, gelir: null } : x)), {}, { '1.b1': 10, '2.b1': 4 }), BAG);
    expect(yazi(r!)).toEqual(['Fiyat eksik', '1540', 'yok', '—']);
    expect(yazi(r!, false)[0]).toBe('Fiyat görme yetkiniz yok');
  });

  it('sıfır tutarlı emir (siparişten pay almayan telafi) eksik sayılmaz', () => {
    const [r] = hesap(kur(IKI.map((x) => (x.id === '2' ? { ...x, gelir: 0 } : x)), {}, { '1.b1': 10, '2.b1': 4 }), BAG);
    expect(r!.m.tutar).toBe(5000); expect(r!.m.kar).not.toBeNull();
  });

  it('plana alınmamış ya da planda yeri olmayan emir varsa maliyet, gecikme ve kâr yazılmaz; satış toplamı durur', () => {
    for (const eksik of [{ havuz: true }, { C: null }] as Partial<Is>[]) {
      const [r] = hesap(kur(IKI.map((x) => (x.id === '2' ? { ...x, ...eksik } : x))), BAG);
      expect(yazi(r!)).toEqual(['8000', 'Plan dışı iş var', '—', '—']);
    }
  });

  it('saat maliyeti bilinmeyen tezgâhta "Maliyet eksik" ve eksik kalem yazar, sıfır sayılmaz', () => {
    const [r] = hesap(kur(IKI, { tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', ucret: null, verim: 1 }] }), BAG);
    expect(yazi(r!)).toEqual(['8000', 'Maliyet eksik', 'yok', '—']);
    expect(eksikYazisi([...r!.m.eksik, 'fason fiyatı'], () => 'ORN-T1')).toBe('Girilmemiş: fason fiyatı; saat maliyeti (ORN-T1).');
  });

  it('genel gider gizliyse kâr "gizli"; girilmemişse kâr ve maliyet "genel gider hariç" notuyla yazılır', () => {
    const [g] = hesap(kur(IKI, { planTL: { genelGider: null, genelGiderGizli: true } }, { '1.b1': 10 }), BAG);
    expect(yazi(g!)).toEqual(['8000', '1000', 'yok', 'gizli']); expect(g!.m.kar).toBeNull();
    const [y] = hesap(kur(IKI, { planTL: {} }, { '1.b1': 10 }), BAG); const z = satisYazilari(y!.x, y!.m, true, tl);
    expect([z.maliyet.not, z.kar.not]).toEqual(['genel gider hariç', 'genel gider hariç']);
  });

  it('besleyen emrin maliyeti ana siparişe girer, satış fiyatı aranmaz', () => {
    const isler: Is[] = [IKI[0]!, { id: '2', urun: 'U2', C: 20, termin: null, gelir: null }];
    const [r] = hesap(kur(isler, {}, { '1.b1': 10, '2.b1': 4 }), { emirler: { orders: [emir('1'), emir('2', 'ORN-2', { besleme: { ust: '1' } })], opStatus: {} }, bag: { 1: bag('7') } });
    expect(r!.x.besleyen).toHaveLength(1); expect(r!.m.tutar).toBe(5000); expect(r!.m.maliyet).toBeCloseTo(1540); expect(r!.m.kar).not.toBeNull();
  });

  it('alt parçanın fiyatı aranmaz; adımları bitmiş alt parçanın maliyeti de toplamdadır', () => {
    const isler: Is[] = [IKI[0]!, { id: '1-Y1', urun: 'U2', dugum: 'Y1', C: 8, termin: null, gelir: null, adet: 3 }];
    const acik = kur(isler, {}, { '1.b1': 10, '1-Y1.b1': 3 });
    const [a] = hesap(acik, { bag: { 1: bag('7') } });
    expect(a!.m).toMatchObject({ tutar: 5000, eksik: [] }); expect(a!.m.maliyet).toBeCloseTo(1430);
    // Biten parça planda değildir: süresi rotadan (3 adet × 60 dk).
    const c = kur(isler, {}, { '1.b1': 10 }); const p = c.plan as unknown as { ops: Record<string, unknown> }; delete p.ops['1-Y1.b1'];
    const [b] = hesap(Object.assign(c, { bitti: { '1-Y1.b1': true } }), { bag: { 1: bag('7') } });
    expect(b!.m.eksik).toEqual([]); expect(b!.m.maliyet).toBeCloseTo(1430);
  });

  it('siparişsiz emirde satış ve kâr "—"; fiyatsız geç emirde gecikme bedeli uydurulmaz', () => {
    const c = kur([{ id: '1', urun: 'U2', C: 30, termin: termin(30, -10), gelir: null }], {}, { '1.b1': 10 });
    expect(yazi(hesap(c, { bag: {} })[0]!)).toEqual(['—', '1100', '—', '—']);
    expect(yazi(hesap(c, { bag: { 1: bag('7') } })[0]!)).toEqual(['Fiyat eksik', '1100', '—', '—']);
  });

  // Beklenen sayılar elle hesaplanmıştır. Finansman günde %1; gecikme bedeli yalnız sözleşme cezasıdır.
  const ORAN = { planAgirlik: { fin: 1, bil: { ceza: 1, fin: 0, kar: 0, sinif: 0, elle: 0 } } };
  const SURE = { '1.a1': 10, '1.a3': 4 };
  it('vadeli ve geç emrin kârı: satıştan maliyet, gecikme bedeli, vade ve bekleme gideri düşülür', () => {
    const c = kur([{ id: '1', C: 80, termin: termin(80, -24), gelir: 100_000, vade: 30, cezaOran: 1 }], ORAN, SURE);
    // Fason 28'de döner, son adım 76'da başlar: yarı mamul 48 saat bekler.
    const { ops } = c.plan as unknown as { ops: Record<string, Record<string, unknown>> }; ops['1.a2']!['C'] = 28; ops['1.a3']!['S'] = 76;
    const [r] = hesap(c, { bag: { 1: bag('7') } }); const m = r!.m;
    expect(m.kalem).toEqual({ mal: 0, talas: 0, isl: 1400, ayar: 0, gg: 140, mes: 0, fas: 50 }); // 14 saat × 100, 14 × 10, 10 parça × 5
    expect(m.maliyet).toBeCloseTo(1590);
    expect(m.gec).toBeCloseTo(1000); // 1 gün × %1 × 100.000
    expect(m.fin).toBeCloseTo(30_000); // 30 gün × %1 × 100.000
    expect(m.bek).toBeCloseTo(21); // 2 gün × %1 × (ilk adım 1.000 + fason 50)
    expect(m.kar).toBeCloseTo(67_389); // 100.000 − 1.590 − 1.000 − 30.000 − 21
  });

  it('fasonlu ve ek mesaili emirde kalemlerin toplamı maliyettir; geç kalan besleyen gecikme bedeli ve vade gideri eklemez', () => {
    const isler: Is[] = [{ id: '1', C: 80, termin: termin(80, 0), gelir: 100_000 }, { id: '2', urun: 'U2', C: 40, termin: termin(40, -24), gelir: 1000, vade: 10, cezaOran: 1 }];
    const mesai = { vardiyalar: [{ id: 'V1', ad: 'V1', bas: '08:00', bit: '16:00' }], mesaiSis: { kisiBazli: false }, ayarlar: { mesaiUcret: 50 }, planTL: { genelGider: 10, mesaiCarpan: 2 } };
    const c = Object.assign(kur(isler, { ...ORAN, ...mesai }, { ...SURE, '2.b1': 2 }), { ekMesai: [{ m: 'M1', gun: 0, vardiya: 'V1' }] });
    const [r] = hesap(c, { emirler: { orders: [emir('1'), emir('2', 'ORN-2', { besleme: { ust: '1' } })], opStatus: {} }, bag: { 1: bag('7') } }); const m = r!.m; const k = m.kalem!;
    expect(r!.x.besleyen).toHaveLength(1);
    expect(k).toEqual({ mal: 0, talas: 0, isl: 1600, ayar: 0, gg: 160, mes: 800, fas: 50 }); // ek mesai: 8 saat × 50 × 2
    expect(m.maliyet).toBeCloseTo(2610); expect(k.mal - k.talas + k.isl + k.ayar + k.gg + k.mes + k.fas).toBeCloseTo(m.maliyet!);
    expect([m.tutar, m.gec, m.fin]).toEqual([100_000, 0, 0]);
    expect(m.kar).toBeCloseTo(97_389.125); // 100.000 − 2.610 − 2 saatlik bekleme 0,875
  });

  it('biten emir toplamda değildir; hepsi bittiyse "Açık iş yok"', () => {
    const c = kur(IKI, {}, { '1.b1': 10, '2.b1': 4 });
    const k = (biten: string[]): Kurulum => ({ ...BAG, emirler: { orders: [emir('1'), emir('2')], opStatus: Object.fromEntries(biten.map((id) => [`${id}|root|1`, 'tamam'])) } });
    const [r] = hesap(c, k(['2'])); expect(r!.m).toMatchObject({ emir: 1, tutar: 5000 }); expect(r!.m.maliyet).toBeCloseTo(1100);
    expect(yazi(hesap(c, k(['1', '2']))[0]!)).toEqual(['—', 'Açık iş yok', '—', '—']);
  });
});

describe('ayrıntının adımları ve bitiş geçmişi', () => {
  const yer = (m: string): string => ({ M1: 'ORN-T1', '@F1': 'ORNEK Fason' })[m] ?? m;
  it('adımlar rota sırasıyla: biten, süren, sıradaki ve planda olmayan ayrılır', () => {
    const c = kur([{ id: '1', C: 80 }]); const p = c.plan as unknown as { ops: Record<string, Record<string, unknown>> };
    p.ops['1.a2']!['act'] = true; delete p.ops['1.a3'];
    const g = girdi(c, { emirler: { orders: [emir('1')], opStatus: { '1|root|1': 'tamam' } } }); const [x] = calismaninKayitlari(c);
    const [l] = emirAdimlari(c, g.biten, x!.agir, yer);
    expect(l!.adimlar.map((a) => [a.ad, a.hal])).toEqual([['Torna', 'bitti'], ['Kaplama', 'suruyor'], ['Taşlama', 'yok']]);
    expect(l!.adimlar[1]!.yer).toBe('ORNEK Fason (fason)'); expect(l!.adimlar[1]!.zaman).toMatch(/^sürüyor, \d\d\.\d\d/);
  });

  it('alt parçanın adımları kendi adıyla ve önce gelir', () => {
    const c = kur([{ id: '1', urun: 'U2', C: 80 }, { id: '1-Y1', urun: 'U3', dugum: 'Y1', C: 60 }]); const [x] = calismaninKayitlari(c);
    expect(emirAdimlari(c, girdi(c).biten, x!.agir, yer).map((g) => [g.parca, g.adimlar.length])).toEqual([['ORNEK Flanş', 2], [null, 1]]);
  });

  it('bitiş geçmişi en yenisi üstte, farkı gün olarak yazar; tek kayıtta boştur', () => {
    const k = (C: number, t: number) => ({ C, t, kaynak: 'Planı kur', kim: 'ORNEK' });
    const c = Object.assign(kur([{ id: '1', C: 80 }]), { sevkIz: { 1: [k(80, 1), k(128, 2), k(104, 3)], 2: [k(80, 1)] } }) as PlanlamaCalismasi;
    expect(bitisGecmisi(c, '1').map((x) => x.fark)).toEqual(['1 gün öne geldi', '2 gün geriye kaydı', null]);
    expect(bitisGecmisi(c, '2')).toEqual([]);
  });
});
