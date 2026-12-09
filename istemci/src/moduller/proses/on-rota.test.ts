import { describe, expect, it } from 'vitest';
import { disariVarsayilan, karttanTanim, talasliMi, tiptenDisTur, tiptenSinif, type TipOzeti } from './on-rota.ts';
import { tipIstasyonu } from './on-rota-taslak.ts';

// Ön rota satırının tipten türeyen değerleri (4183): kaydedilen sınıf ve dış işlem türü bunlardan gelir.
const t = (kod: string, grup: TipOzeti['grup']): TipOzeti => ({ kod, grup });

describe('ön rota tip eşlemesi (4183)', () => {
  it('talaşlı kodlar tezgâh sınıfına, eşlemesiz talaşlı kod diğer\'e; diğer gruplar ölçüm, çapak ya da diğer', () => {
    expect([
      tiptenSinif(t('TRN', 'TAL'), false), tiptenSinif(t('KTR', 'TAL'), false), tiptenSinif(t('FRZ', 'TAL'), false), tiptenSinif(t('KLV', 'TAL'), false),
      tiptenSinif(t('IMM', 'TAL'), false), tiptenSinif(t('TSL', 'TAL'), false), tiptenSinif(t('HON', 'TAL'), false), tiptenSinif(t('ORN', 'TAL'), false),
    ]).toEqual(['torna', 'torna', 'freze', 'freze', 'bes-eksen', 'taslama', 'taslama', 'diger']);
    expect([tiptenSinif(t('SKK', 'KAL'), false), tiptenSinif(t('CPK', 'YZY'), false), tiptenSinif(t('VBR', 'YZY'), false), tiptenSinif(t('KUM', 'YZY'), false), tiptenSinif(t('TIG', 'KYN'), false)])
      .toEqual(['olcum', 'capak', 'capak', 'diger', 'diger']);
    expect(tiptenSinif(undefined, false)).toBe('diger');
  });

  it('dışarıda her tip dış sınıftır', () => {
    expect([tiptenSinif(t('TRN', 'TAL'), true), tiptenSinif(t('ELX', 'KAP'), true), tiptenSinif(undefined, true)]).toEqual(['dis', 'dis', 'dis']);
  });

  it('dış işlem türü: ısıl işlem; kaplama, boya ve yüzey hazırlık yüzey/kaplama; diğerleri diğer', () => {
    expect([t('ISI', 'ISL'), t('ELX', 'KAP'), t('TBY', 'BOY'), t('KUM', 'YZY'), t('FSN', 'FAS'), t('MNT', 'MON')].map(tiptenDisTur))
      .toEqual(['isil-islem', 'yuzey-kaplama', 'yuzey-kaplama', 'yuzey-kaplama', 'diger', 'diger']);
    expect(tiptenDisTur(undefined)).toBe('diger');
  });

  it('4298: dışarıda GKK dış kontrol (GKK), KYM kaynağında muayene; kalite grubunun öteki tipleri diğer', () => {
    expect([t('GKK', 'KAL'), t('KYM', 'KAL'), t('BM', 'KAL')].map(tiptenDisTur)).toEqual(['gkk', 'kaynaginda-muayene', 'diger']);
  });

  it('ısıl işlem, kaplama ve fason dışarıda başlar; diğer gruplar içeride', () => {
    expect([t('ISI', 'ISL'), t('ELX', 'KAP'), t('FSN', 'FAS'), t('TBY', 'BOY'), t('TRN', 'TAL'), t('SKK', 'KAL')].map(disariVarsayilan))
      .toEqual([true, true, true, false, false, false]);
  });

  it('talaşlılık: tip varsa grubu, tipsiz satırda sınıfı belirler', () => {
    expect(talasliMi(t('ORN', 'TAL'), 'diger')).toBe(true);
    expect(talasliMi(t('TIG', 'KYN'), 'torna')).toBe(false);
    expect((['torna', 'freze', 'bes-eksen', 'taslama', 'diger', 'olcum', 'capak'] as const).map((s) => talasliMi(undefined, s)))
      .toEqual([true, true, true, true, false, false, false]);
  });

  it('karttan parça adı: ad, boşsa kod; 200 karakterde kesilir', () => {
    expect(karttanTanim({ kod: 'ORN-PRC-1', ad: ' ORN flanş ' })).toBe('ORN flanş');
    expect(karttanTanim({ kod: 'ORN-PRC-1', ad: '  ' })).toBe('ORN-PRC-1');
    expect(karttanTanim({ kod: 'K', ad: 'x'.repeat(250) })).toHaveLength(200);
  });
});

describe('tip seçilince istasyon (4313-8)', () => {
  const ist = [{ id: 1 }, { id: 2 }];
  const bos = { istasyonId: '', makineIdleri: [] as number[], otoIstasyon: false };
  it('yalnız seçeneklerdeki istasyon yazılır; listede olmayan varsayılan boş bırakır (m3)', () => {
    expect(tipIstasyonu(bos, 1, ist, false)).toEqual({ istasyonId: '1', makineIdleri: [], otoIstasyon: true });
    expect(tipIstasyonu(bos, 99, ist, false)).toEqual({});
    expect(tipIstasyonu(bos, null, ist, false)).toEqual({});
  });
  it('elle seçilen ya da makinesi seçili satır ezilmez; kendiliğinden dolan yenilenir, dışarıda boşalır (m1, m2)', () => {
    expect(tipIstasyonu({ istasyonId: '2', makineIdleri: [], otoIstasyon: false }, 1, ist, false)).toEqual({});
    expect(tipIstasyonu({ istasyonId: '', makineIdleri: [5], otoIstasyon: false }, 1, ist, false)).toEqual({});
    expect(tipIstasyonu({ istasyonId: '1', makineIdleri: [5], otoIstasyon: true }, 2, ist, false)).toEqual({ istasyonId: '2', makineIdleri: [], otoIstasyon: true });
    expect(tipIstasyonu({ istasyonId: '1', makineIdleri: [5], otoIstasyon: true }, 1, ist, false)).toEqual({ istasyonId: '1', makineIdleri: [5], otoIstasyon: true });
    expect(tipIstasyonu({ istasyonId: '1', makineIdleri: [], otoIstasyon: true }, 1, ist, true)).toEqual({ istasyonId: '', makineIdleri: [], otoIstasyon: false });
  });
});
