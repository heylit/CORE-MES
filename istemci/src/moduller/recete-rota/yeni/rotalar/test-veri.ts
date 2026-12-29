import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { ornekDurum } from '../test-ortak.tsx';
import { tabloKatalogu, type TabloKatalogu } from './tabloCozum.ts';

// R1 testlerinin uydurma durumu: örnek mamulün (11) yürürlükteki Rev A rotası tek adım (OP 10 Tornalama, giren ham madde 12).
type RotaAdimi = NonNullable<DurumCevabi['routeRevs']>[number]['data']['steps'][number];
type RotaRevizyonu = NonNullable<DurumCevabi['routeRevs']>[number];

export const adimOrnegi = (ek: Partial<RotaAdimi> = {}): RotaAdimi => ({
  id: 'o10', seq: 10, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 30, proc: 5, chg: null, cycle: 5, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: true,
  alts: [], altTimes: {}, digerAdaylar: [], ins: [{ itemId: '12', qty: 2, scrap: 0 }], outs: [], ...ek,
});

export const revizyonOrnegi = (id: string, no: string, status: RotaRevizyonu['status'], surum: number, steps: RotaAdimi[] = [adimOrnegi()]): RotaRevizyonu => ({
  id, itemId: '11', no, status, surum, note: '', created: Date.UTC(2026, 9, 1) + Number(id), approvedAt: status === 'yururlukte' ? Date.UTC(2026, 9, 2) : null,
  data: { base: null, steps },
});

export function rotaDurumu(revler: RotaRevizyonu[] = [revizyonOrnegi('71', 'A', 'yururlukte', 3)]): DurumCevabi {
  const d = ornekDurum();
  const yururlukte = revler.find((r) => r.status === 'yururlukte');
  return {
    ...d,
    items: [...(d.items ?? []), { id: '12', kayitNo: 12, code: 'HM-0012', name: 'Örnek çubuk', type: 'ham', unit: 'kg', cost: null, stock: null, min: null,
      aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }],
    routes: yururlukte ? { 11: yururlukte.data } : {},
    routeRevs: revler,
  };
}

/* ---------------- rota tablosu ---------------- */

type Durum = DurumCevabi;
const op = (id: string, code: string, abbr: string | null, name: string, ek: Partial<NonNullable<Durum['opdefs']>[number]> = {}): NonNullable<Durum['opdefs']>[number] =>
  ({ id, code, abbr, name, group: 'TAL', groupName: 'Talaşlı imalat', stationId: '31', setup: 30, cycle: 5, aktif: true, ...ek });
const istasyon = (id: string, code: string, name: string, aktif = true): NonNullable<Durum['stations']>[number] =>
  ({ id, code, name, wcId: '41', eff: null, opPer: null, count: 1, cost: null, aktif });
const kart = (id: string, code: string, name: string, type: 'mamul' | 'yari' | 'ham' | 'hizmet'): NonNullable<Durum['items']>[number] =>
  ({ id, kayitNo: Number(id), code, name, type, unit: 'adet', cost: null, stock: null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: type !== 'hizmet' });

// Eşlemesi güç olan kayıtlar bilerek vardır: kodu başkasının kimliği olan istasyon, noktalaması farklı iki kod, aynı adlı iki istasyon, kapalı kayıtlar.
export const TABLO_KATALOGU = {
  opdefs: [
    op('21', 'TRN', null, 'Tornalama'), op('22', 'FRZ', null, 'Frezeleme', { stationId: '32', setup: 20, cycle: 8 }), op('23', 'ISI', null, 'Isıl işlem', { group: 'ISL', groupName: 'Isıl işlem', stationId: null, setup: null, cycle: null }),
    op('24', 'GKK', null, 'Giriş kalite kontrol', { group: 'KAL', groupName: 'Kalite kontrol', stationId: null, setup: 5, cycle: 1 }), op('25', 'ESKI', null, 'Eski işlem', { aktif: false }),
    op('27', 'TAS', 'T2', 'Taşlama'), op('28', 'T2', null, 'Tel erezyon'),
  ],
  stations: [istasyon('31', '32', 'Torna 1'), istasyon('32', 'FR1', 'Freze 1'), istasyon('33', 'T1-1', 'Torna 2'), istasyon('34', 'CNC-5', 'İşleme merkezi'), istasyon('35', 'KAPALI', 'Eski torna', false),
    istasyon('36', 'AY1', 'Aynı ad'), istasyon('37', 'AY2', 'Aynı ad')],
  fasonFirms: [{ id: '41', code: 'F-01', name: 'Örnek ısıl işlem' }, { id: '42', code: null, name: 'Örnek kaplama' }],
  items: [kart('11', 'MM-0001', 'Örnek mil', 'mamul'), kart('12', 'HM-0012', 'Örnek çubuk', 'ham'), kart('13', 'ORN-YM-13', 'Örnek burç', 'yari'), kart('14', 'ORN-YM-14', 'Örnek ara parça', 'yari'), kart('15', 'HZ-1', 'Örnek hizmet', 'hizmet'),
    kart('16', 'HM-0016', 'Örnek lama', 'ham')],
} satisfies Partial<Durum>;

const harita = <T extends { id: string }>(l: readonly T[]) => new Map(l.map((x) => [x.id, x]));
export const tabloKatalogOrnegi = (rotali: readonly string[] = ['11', '13']): TabloKatalogu => tabloKatalogu({
  op: harita(TABLO_KATALOGU.opdefs), istasyon: harita(TABLO_KATALOGU.stations), malzeme: harita(TABLO_KATALOGU.items), firmalar: TABLO_KATALOGU.fasonFirms, rotali: (id) => rotali.includes(id),
});
