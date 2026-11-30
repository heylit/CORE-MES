import { describe, expect, it } from 'vitest';
import type { Ncr } from '../tipler.ts';
import { enBuyukSapma, gonderilmisIcerikDegisti, ncrKarari, olcuMetni, sinirMetni, sapma, sapmaMetni, virOnDegerleri, virSayisi, virSorunlari, yetkiGerekir } from './vir-kurallari.ts';

// Kayıtlar sentetiktir (ORN- veri).
const NCR: Ncr = { _id: 'n1', no: 'NCR-2026-0001', parcaNo: 'ORN-P-1', rev: 'C', lot: 'ORN-L-1', miktar: 6, kaynak: 'Final muayene', durum: 'Açık', mrb: 'Karar bekliyor' };

describe('VIR kuralları', () => {
  it('sapma tolerans dışında kalan miktardır; virgül okunur, eksik değerde null', () => {
    expect(sapma('25,024', '24.985', '25.015')).toBeCloseTo(0.009, 6);
    expect(sapma('24.980', '24.985', '25.015')).toBeCloseTo(-0.005, 6);
    expect(sapma('25.000', '24.985', '25.015')).toBe(0);
    expect(sapma('', '24.985', '25.015')).toBeNull();
    expect(sapma('25', null, '25.015')).toBeNull();
    expect(sapmaMetni(0.009)).toBe('+0,009');
    expect(sapmaMetni(-0.005)).toBe('−0,005');
    expect(sapmaMetni(null)).toBe('—');
    expect(sapmaMetni(0.01, 'mm')).toBe('+0,010 mm');
    expect(olcuMetni('20.03')).toBe('20,03');
    expect(olcuMetni(null)).toBe('');
    expect(sinirMetni({ alt: '-0.02', ust: '0.02', birim: 'mm' })).toBe('-0,02 … 0,02 mm');
    expect(sinirMetni({})).toBe('');
    expect(enBuyukSapma({ alt: '24.985', ust: '25.015', olcumler: [{ olcum: '25.02' }, { olcum: '25.024' }, { olcum: '24.981' }] })).toBeCloseTo(0.009, 6);
  });

  it('NCR\'den açılınca ürün, miktar ve bağlı DÖF gelir', () => {
    const on = virOnDegerleri(NCR, [{ _id: 'c1', ncrRef: 'n1' }], 'ORN Kişi');
    expect(on).toMatchObject({ ncrRef: 'n1', parcaNo: 'ORN-P-1', rev: 'C', lot: 'ORN-L-1', etkilenen: 6, tespit: 'Final muayene', dofRef: 'c1', karantina: true });
    expect(virOnDegerleri(NCR, [], 'ORN Kişi').dofRef).toBeUndefined();
  });

  it('gönderme talep ve gerekçe ister; karar yetkili ve tarih ister', () => {
    expect(virSorunlari({ durum: 'Taslak' })).toEqual([]);
    expect(virSorunlari({ durum: 'Müşteride', talep: 'Tamir', gerekce: 'x' }).map((s) => s.metin)).toEqual(['Tamir talebinde tamir adımları yazılmalı']);
    expect(virSorunlari({ durum: 'Kapalı', talep: 'Olduğu gibi kullan', gerekce: 'x' })[0]?.adim).toBe(6);
    expect(virSorunlari({ durum: 'Karar geldi', talep: 'Olduğu gibi kullan', gerekce: 'x', musteriKarari: 'Tamir onaylandı' })[0]?.metin).toMatch(/yetkilisi/);
  });

  it('taslak düzenlemesi yetki istemez; gönderme ve müşteri alanı ister', () => {
    expect(yetkiGerekir({ durum: 'Taslak', gerekce: 'a' }, null)).toBe(false);
    expect(yetkiGerekir({ durum: 'Müşteride' }, { durum: 'Taslak' })).toBe(true);
    expect(yetkiGerekir({ durum: 'Müşteride', gerekce: 'b' }, { durum: 'Müşteride' })).toBe(false);
    expect(yetkiGerekir({ musteriKarari: 'Tamir onaylandı' }, {})).toBe(true);
  });

  it('müşteri kararı NCR MRB kararına çevrilir; başka karar ya da kapalı NCR\'nin üzerine yazılmaz', () => {
    const v = { no: 'VIR-2026-0001', musteriKarari: 'Onaylandı (olduğu gibi kullan)', ozelSartlar: 'Kutuya VIR no' };
    expect(ncrKarari(NCR, v)).toMatchObject({ mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'VIR VIR-2026-0001. Şart: Kutuya VIR no', durum: 'MRB değerlendirmesinde' });
    expect(ncrKarari({ ...NCR, mrb: 'Hurda' }, v)).toBeNull();
    expect(ncrKarari({ ...NCR, durum: 'Kapalı' }, v)).toBeNull();
    expect(ncrKarari(NCR, { no: 'VIR-1' })).toBeNull();
    expect(ncrKarari(NCR, { no: 'VIR-1', musteriKarari: 'Reddedildi (hurda)' })?.mrb).toBe('Hurda');
    expect(ncrKarari(undefined, v)).toBeNull();
  });

  it('gönderilmiş VIR\'in içeriği değişmez; müşteri alanı ve Taslak\'a dönüş serbest', () => {
    const g = { durum: 'Müşteride', gerekce: 'a', heat: '' };
    expect(gonderilmisIcerikDegisti({ ...g, gerekce: 'b' }, g)).toBe(true);
    expect(gonderilmisIcerikDegisti({ ...g, gerekce: 'b', durum: 'Taslak' }, g)).toBe(false);
    expect(gonderilmisIcerikDegisti({ ...g, musteriKarari: 'Tamir onaylandı', durum: 'Karar geldi' }, g)).toBe(false);
    expect(gonderilmisIcerikDegisti({ durum: 'Müşteride', gerekce: 'a' }, g)).toBe(false);
    expect(gonderilmisIcerikDegisti({ durum: 'Taslak', gerekce: 'b' }, { durum: 'Taslak', gerekce: 'a' })).toBe(false);
  });

  it('rozet müşteride bekleyenleri sayar; 14 günü geçen kötü', () => {
    expect(virSayisi([{ _id: 'a', durum: 'Taslak' }], '2026-11-30')).toBeNull();
    expect(virSayisi([{ _id: 'a', durum: 'Müşteride', gonderim: '2026-11-25' }], '2026-11-30')).toEqual({ n: 1, kotu: false });
    expect(virSayisi([{ _id: 'a', durum: 'Müşteride', gonderim: '2026-11-01' }], '2026-11-30')).toEqual({ n: 1, kotu: true });
  });
});
