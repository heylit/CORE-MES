import { describe, expect, it } from 'vitest';
import type { Istasyon, Makine, YetkinliklerCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { topluIstasyon, topluMakine } from './topluYetkinlik.ts';

type Yetkinlik = YetkinliklerCevabi['yetkinlikler'][number];
const ayrinti = (istasyonId: number, gecerlilikBitis: string | null, dayanak: string | null, duzey: number | null = null) => ({ istasyonId, verenKisiId: 1, verilme: null, gecerlilikBitis, dayanak, gecerli: true, duzey, gozetimle: false, surum: 1 });
const kisi = (kisiId: number, ayrintilar: Yetkinlik['ayrintilar'], makineIdleri: number[] = []): [number, Yetkinlik] =>
  [kisiId, { kisiId, istasyonIdleri: ayrintilar.map((a) => a.istasyonId), ayrintilar, makineIdleri, enCok: null, ayar: [] }];
const istasyon = (id: number) => ({ id, kod: `T-0${String(id)}`, ad: 'Deneme' }) as Istasyon;
const makine = (id: number, istasyonId: number, aktif = true) => ({ id, kod: `M-0${String(id)}`, ad: 'Deneme', istasyonId, aktif }) as Makine;

const KISILER = [{ id: 5, ad: 'Deneme Usta' }, { id: 6, ad: 'Deneme Kalfa' }, { id: 7, ad: 'Deneme Yeni' }];
const YETKINLIKLER = new Map([kisi(5, [ayrinti(1, '2099-01-31', 'Eğitim 12', 4), ayrinti(2, null, null)], [21, 22, 23]), kisi(6, [ayrinti(1, null, null)])]);
const MAKINELER = [makine(21, 1), makine(22, 1, false), makine(23, 2)];

describe('4964 toplu yetkinlik', () => {
  it('verirken yalnız yetkin olmayanlar değişir; geri alma yalnız onları kaldırır', () => {
    const t = topluIstasyon({ konu: 'T-02 Deneme', satir: false, kisiler: KISILER, istasyonlar: [istasyon(2)], makineler: MAKINELER, yetkinlikler: YETKINLIKLER, yetkin: true });
    expect([t.soru, t.kimler, t.sonuc]).toEqual(['T-02 Deneme: 2 kişiye yetkinlik verilsin mi?', 'Deneme Kalfa, Deneme Yeni', 'T-02 Deneme: 2 kişiye yetkinlik verildi.']);
    expect(t.govde).toEqual({ degisiklikler: [{ kisiId: 6, istasyonId: 2, yetkin: true }, { kisiId: 7, istasyonId: 2, yetkin: true }] });
    expect(t.geri).toEqual({ degisiklikler: [{ kisiId: 6, istasyonId: 2, yetkin: false }, { kisiId: 7, istasyonId: 2, yetkin: false }], makineler: [] });
  });

  it('kaldırırken makine yetkinliğinin de kalkacağı yazar; geri alma bitişi, dayanağı, düzeyi ve aktif makineyi geri verir', () => {
    const t = topluIstasyon({ konu: 'T-01 Deneme', satir: false, kisiler: KISILER, istasyonlar: [istasyon(1)], makineler: MAKINELER, yetkinlikler: YETKINLIKLER, yetkin: false });
    expect(t.soru).toBe('T-01 Deneme: 2 kişinin yetkinliği kaldırılsın mı?');
    expect(t.etkisi).toContain('Buna bağlı 2 makine yetkinliği de kalkar.');
    expect(t.geri).toEqual({
      degisiklikler: [
        { kisiId: 5, istasyonId: 1, yetkin: true, gecerlilikBitis: '2099-01-31', dayanak: 'Eğitim 12', duzey: 4 },
        { kisiId: 6, istasyonId: 1, yetkin: true, gecerlilikBitis: null, dayanak: null, duzey: null },
      ],
      makineler: [{ kisiId: 5, makineId: 21, yetkin: true }],
    });
  });

  it('birden çok istasyonda kişi bir kez sayılır ve bir kez yazılır', () => {
    const t = topluIstasyon({ konu: '2 istasyon', satir: false, kisiler: KISILER, istasyonlar: [istasyon(1), istasyon(2)], makineler: MAKINELER, yetkinlikler: YETKINLIKLER, yetkin: true });
    expect([t.soru, t.kimler, t.govde.degisiklikler?.length]).toEqual(['2 istasyon: 2 kişiye yetkinlik verilsin mi?', 'Deneme Kalfa, Deneme Yeni', 3]);
  });

  it('satır kutusu kişinin istasyonlarını sayar', () => {
    const t = topluIstasyon({ konu: 'Deneme Kalfa', satir: true, kisiler: [KISILER[1]!], istasyonlar: [istasyon(1), istasyon(2)], makineler: [], yetkinlikler: YETKINLIKLER, yetkin: true });
    expect([t.soru, t.kimler]).toEqual(['Deneme Kalfa: 1 istasyonda yetkinlik verilsin mi?', 'T-02 Deneme']);
  });

  it('makine sütunu yalnız değişen kişileri yazar ve aynı kişilerle geri döner', () => {
    const t = topluMakine({ makine: makine(21, 1), kisiler: KISILER.slice(0, 2), yetkinlikler: YETKINLIKLER, yetkin: true });
    expect(t.soru).toBe('M-021 Deneme: 1 kişiye makine yetkinliği verilsin mi?');
    expect([t.govde, t.geri]).toEqual([{ makineler: [{ kisiId: 6, makineId: 21, yetkin: true }] }, { makineler: [{ kisiId: 6, makineId: 21, yetkin: false }] }]);
  });
});
