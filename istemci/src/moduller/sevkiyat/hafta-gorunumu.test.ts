import { describe, expect, it } from 'vitest';
import type { HaftaGunu, HaftaOgesi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { haftaGorunumu } from './hafta-gorunumu.ts';

const GUNLER: HaftaGunu[] = Array.from({ length: 7 }, (_, i) => ({ tarih: `2026-12-${String(7 + i).padStart(2, '0')}`, plan: 'yok', aracSayisi: 0 }));
let no = 0;
const oge = (o: Partial<HaftaOgesi>): HaftaOgesi => ({
  anahtar: `k:${++no}`, kalemId: no, isId: null, gun: '2026-12-09', yon: 'gidis', kaynak: null, durum: 'planda', tasima: 'biz',
  firmaAd: 'ORN Firma', parca: 'ORN-P1', adet: '10', birim: 'adet', belge: null, istenenTarih: null, gecikti: false, ...o,
});
const IKI: ReadonlySet<KalemYonu> = new Set<KalemYonu>(['gidis', 'gelis']);

describe('haftaGorunumu', () => {
  it('her öğe tek yerde: plana alınacak şeritte, gecikmiş ayrı, kalanı kendi gününde yönüne göre', () => {
    const serit = oge({ durum: 'plana-alinacak', gun: '2026-12-08' });
    const gecikmis = oge({ gun: '2026-12-07', gecikti: true });
    const gidis = oge({ gun: '2026-12-09' });
    const gelis = oge({ gun: '2026-12-09', yon: 'gelis', durum: 'yolda' });
    const g = haftaGorunumu([serit, gecikmis, gidis, gelis], GUNLER, IKI);
    expect(g.serit).toEqual([serit]);
    expect(g.gecikmis).toEqual([gecikmis]);
    expect(g.gunler).toHaveLength(7);
    expect(g.gunler[2]).toMatchObject({ gidis: [gidis], gelis: [gelis] });
    expect(g.gunler.flatMap((x) => [...x.gidis, ...x.gelis])).toHaveLength(2);
  });

  it('gecikmiş plana-alınacak öğe şeritte kalır, Gecikmiş listesine düşmez', () => {
    const o = oge({ durum: 'plana-alinacak', gecikti: true });
    const g = haftaGorunumu([o], GUNLER, IKI);
    expect(g.serit).toEqual([o]);
    expect(g.gecikmis).toEqual([]);
  });

  it('yön süzgeci kapalı yönü her listeden çıkarır', () => {
    const g = haftaGorunumu([oge({}), oge({ yon: 'gelis' }), oge({ yon: 'gelis', durum: 'plana-alinacak' })], GUNLER, new Set<KalemYonu>(['gidis']));
    expect(g.serit).toEqual([]);
    expect(g.gunler[2]!.gelis).toEqual([]);
    expect(g.gunler[2]!.gidis).toHaveLength(1);
  });

  it('şerit istenen güne göre sıralı, istenen günü olmayan sonda', () => {
    const a = oge({ durum: 'plana-alinacak', istenenTarih: null });
    const b = oge({ durum: 'plana-alinacak', istenenTarih: '2026-12-10' });
    const c = oge({ durum: 'plana-alinacak', istenenTarih: '2026-12-08' });
    expect(haftaGorunumu([a, b, c], GUNLER, IKI).serit).toEqual([c, b, a]);
  });

  it('hafta dışındaki günü olan ve günü olmayan açık öğe gün sütununa girmez', () => {
    const g = haftaGorunumu([oge({ gun: '2026-12-20' }), oge({ gun: null })], GUNLER, IKI);
    expect(g.gunler.every((x) => x.gidis.length + x.gelis.length === 0)).toBe(true);
  });

  it('boş hafta: yedi boş gün', () => {
    const g = haftaGorunumu([], GUNLER, IKI);
    expect(g).toEqual({ serit: [], gecikmis: [], gunler: GUNLER.map((gun) => ({ gun, gidis: [], gelis: [] })) });
  });
});
