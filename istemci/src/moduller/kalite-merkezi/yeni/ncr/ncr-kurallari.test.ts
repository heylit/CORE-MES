import { describe, expect, it } from 'vitest';
import { etkilenenMiktarHatasi, serbestMiktarHatasi, tespitYerleri } from './ncr-kurallari.ts';
import type { Ncr } from '../tipler.ts';

describe('NCR kuralları', () => {
  it('tespit yeri: çok olan önde, müşteride bulunan kötü tonla', () => {
    const L = [{ hataTipi: 'Boyutsal' }, { hataTipi: 'Boyutsal' }, { hataTipi: 'Özel proses (ısıl işlem)', kaynak: 'Müşteri şikâyeti' }];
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
