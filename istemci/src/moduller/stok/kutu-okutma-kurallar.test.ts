import { describe, expect, it } from 'vitest';
import type { OkutYeri } from '#paylasilan/sozlesme/stok.ts';
import { ayniYer, kutuKomutu, onayIpucu, yerKarari, type OnaySatiri } from './kutu-okutma-kurallar.ts';
import { DEPO_RAFA_KOYSUN } from './son-adim-yeri.ts';

const yer = (konumId: number, istasyonId: number | null, ad: string): OkutYeri => ({ konumId, kod: `ORN-${String(konumId)}`, ad, tur: istasyonId === null ? 'depo_zemini' : 'istasyon', istasyonId });
const satir = (anahtar: string, nereye: string, hedefYer: OnaySatiri['hedefYer']): OnaySatiri => ({ anahtar, ad: anahtar, nereye, hedefYer });
const FREZE = satir('a', 'Freze', { istasyonId: 3 }), DEPO = satir('b', 'Depo', { konumId: 40 }), SECILMEDI = satir('c', 'Yer seçilmedi', null);

describe('4868 yer etiketiyle onay', () => {
  it('yalnız hedefi okutulan yer olan satırlar onaylanır; istasyon istasyonla, depo konumla eşleşir', () => {
    expect(yerKarari(yer(23, 3, 'Freze'), [FREZE, DEPO, SECILMEDI])).toEqual({ tur: 'onayla', anahtarlar: new Set(['a']) });
    expect(yerKarari(yer(40, null, 'Depo'), [FREZE, DEPO])).toEqual({ tur: 'onayla', anahtarlar: new Set(['b']) });
    expect(ayniYer({ konumId: 3 }, { istasyonId: 3, konumId: 23 }), 'konum kimliği istasyon kimliğiyle karışmaz').toBe(false);
  });

  it('yanlış yerde doğru yer, yer seçilmediyse o söylenir', () => {
    expect(yerKarari(yer(24, 4, 'Taşlama'), [FREZE, DEPO])).toEqual({ tur: 'yanlis', ileti: 'Kaydedilmedi: Taşlama yanlış yer. Gideceği yer: Freze, Depo.' });
    expect(yerKarari(yer(24, 4, 'Taşlama'), [SECILMEDI])).toMatchObject({ ileti: 'Kaydedilmedi: önce nereye gideceğini seç.' });
  });

  it('EVET yalnız her satır bu istasyona geliyorsa onaylar', () => {
    expect(kutuKomutu({ ad: 'EVET' }, [FREZE], 3)).toBe('onayla');
    expect([kutuKomutu({ ad: 'EVET' }, [FREZE, DEPO], 3), kutuKomutu({ ad: 'EVET' }, [FREZE], null), kutuKomutu({ ad: 'EVET' }, [SECILMEDI], 3)]).toEqual([
      { ileti: 'Kaydedilmedi: EVET kartı yeri göstermez. Depo etiketini okut ya da düğmeye bas.' }, { ileti: expect.stringContaining('Freze etiketini') }, { ileti: 'Kaydedilmedi: önce nereye gideceğini seç.' },
    ]);
    expect(kutuKomutu({ ad: 'VAZGEC' }, [DEPO], 3)).toBe('kapat');
  });

  it('ipucu tek yerde adını, çok yerde kuralı yazar', () => {
    expect([onayIpucu([FREZE]), onayIpucu([SECILMEDI])]).toEqual(['Onay: düğmeye bas ya da Freze yer etiketini okut.', null]);
    expect(onayIpucu([FREZE, DEPO])).toContain('yalnız oraya gidenler');
    expect(onayIpucu([satir('d', DEPO_RAFA_KOYSUN, { konumId: 40 })]), 'depo girişinin çalışana gösterilen etiketi yok').toBe('Onay: düğmeye bas.');
  });
});
