import { describe, expect, it } from 'vitest';
import { etkilenenMiktarHatasi, hataParetosu, ncrSayisi, ncrSorunlari, ncrSuz, serbestMiktarHatasi, tespitYerleri, yetkiGereken } from './ncr-kurallari.ts';
import type { Ncr } from '../tipler.ts';

describe('NCR kuralları', () => {
  it('MRB kararı olmadan kapanmaz; müşteri onaylı kararda referans ister', () => {
    expect(ncrSorunlari({ durum: 'Kapalı', mrb: 'Karar bekliyor' })[0]?.metin).toMatch(/MRB kararı/);
    expect(ncrSorunlari({ durum: 'Kapalı' })).toHaveLength(1);
    expect(ncrSorunlari({ durum: 'Açık', mrb: 'Tamir (müşteri onaylı)' })[0]?.metin).toMatch(/onay referansı/);
    expect(ncrSorunlari({ durum: 'Kapalı', mrb: 'Hurda' })).toEqual([]);
  });

  it('kapama ve karar değişikliği onay yetkisi ister; değişmeyen karar istemez', () => {
    expect(yetkiGereken({ durum: 'Kapalı' }, { durum: 'Açık' })).toBe(true);
    expect(yetkiGereken({ mrb: 'Hurda' }, null)).toBe(true);
    expect(yetkiGereken({ mrb: 'Hurda', durum: 'Açık' }, { mrb: 'Hurda' })).toBe(false);
    expect(yetkiGereken({ mrb: 'Karar bekliyor' }, null)).toBe(false);
  });

  it('süzgeç: varsayılan kapalı olmayanlar, arşiv gizli, aramada Türkçe küçük harf', () => {
    const L = [
      { no: 'NCR-1', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'IŞIK' },
      { no: 'NCR-2', tarih: '2026-10-02', durum: 'Kapalı' },
      { no: 'NCR-3', tarih: '2026-10-03', durum: 'Açık', arsiv: true },
    ];
    expect(ncrSuz(L, { q: '', d: 'açık', s: '' }, false).map((x) => x.no)).toEqual(['NCR-1']);
    expect(ncrSuz(L, { q: '', d: '', s: '' }, true).map((x) => x.no)).toEqual(['NCR-3', 'NCR-2', 'NCR-1']);
    expect(ncrSuz(L, { q: 'ışık', d: '', s: '' }, false).map((x) => x.no)).toEqual(['NCR-1']);
  });

  it('sayaç kritik açık kaydı kötü sayar', () => {
    expect(ncrSayisi([{ durum: 'Açık', ciddiyet: 'Kritik' }, { durum: 'Kapalı', ciddiyet: 'Kritik' }])).toEqual({ n: 1, kotu: true });
    expect(ncrSayisi([])).toEqual({ n: 0, kotu: false });
  });

  it('pareto ve tespit yeri', () => {
    const L = [{ hataTipi: 'Boyutsal' }, { hataTipi: 'Boyutsal' }, { hataTipi: 'Özel proses (ısıl işlem)', kaynak: 'Müşteri şikâyeti' }];
    expect(hataParetosu(L)).toEqual([{ etiket: 'Boyutsal', deger: 2, kumulatif: 67 }, { etiket: 'Özel proses', deger: 1, kumulatif: 100 }]);
    expect(tespitYerleri(L)).toEqual([{ etiket: '—', deger: 2 }, { etiket: 'Müşteri şikâyeti', deger: 1, ton: 'hata' }]);
  });

  it('5399: etkilenen miktar 0 ya da daha büyük ve en çok üç ondalıklıdır; eski kayıtta duran yanlış miktar yalnız stok yeniden aranacaksa sorulur', () => {
    const hata = (d: Record<string, unknown>, onceki: Record<string, unknown> | null) => etkilenenMiktarHatasi(d as Partial<Ncr>, onceki as Partial<Ncr> | null);
    const ILETI = 'Miktar 0 ya da daha büyük olmalı, en çok üç ondalıkla yazılır.';
    for (const miktar of [undefined, '', '0', 0, 5, '5', '5,125', '12.5']) expect(hata({ lot: 'L-1', miktar }, null), String(miktar)).toBeUndefined();
    for (const miktar of ['-3', -3, '5.1234', '5 adet', '1e1']) expect(hata({ miktar }, null), String(miktar)).toBe(ILETI);
    const eski = { durum: 'Açık', lot: 'L-1', emir: '', parcaNo: 'P-1', miktar: '-3' };
    for (const d of [{ miktar: '-4' }, { lot: 'L-2' }, { emir: 'E-7' }, { parcaNo: 'P-2' }]) expect(hata({ ...eski, ...d }, eski), JSON.stringify(d)).toBe(ILETI);
    for (const d of [{}, { tanim: 'çizik' }, { durum: 'DÖF açıldı' }, { lot: '' }, { durum: 'Kapalı', lot: 'L-2' }]) expect(hata({ ...eski, ...d }, eski), JSON.stringify(d)).toBeUndefined();
  });

  it('serbest bırakılan miktar sıfır olabilir (5383), redden az ya da eşit, en çok üç ondalıklıdır', () => {
    for (const v of ['0', '2,5', '3', '3.000']) expect(serbestMiktarHatasi(v, '3'), v).toBeNull();
    for (const v of ['', '-1', '3.001', '4', '1.2345', 'iki', '1e1']) expect(serbestMiktarHatasi(v, '3'), v).toBe('Miktarı 0 ile 3 arasında, en çok üç ondalıkla yazın.');
  });
});
