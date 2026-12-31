import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { BakiyeSatiri, MalzemeAyrintiCevabi, MalzemeStokSatiri } from '#paylasilan/sozlesme/stok.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { eksininIsleri } from './MalzemeAyrinti.tsx';

// 5812: malzeme kartı eksinin hangi işlerin olduğunu söyler. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const is = (n: number, durum: 'acik' | 'bitti' | 'iptal', miktar: string) => ({ uretimEmriId: n, emirNo: `ORN-UE-${String(n)}`, durum, miktar });

describe('malzeme kartında eksinin işleri (5812)', () => {
  it('her iş kendi satırında, durumuyla; başka işin malzemesi eksiyi azaltıyorsa nedeni de yazılır', () => {
    expect(eksininIsleri({ miktar: '-5.000', eksiIsler: [is(1, 'bitti', '3'), is(2, 'acik', '2')] }, 'kg')).toEqual(['ORN-UE-1 (bitti): 3 kg eksik', 'ORN-UE-2 (sürüyor): 2 kg eksik']);
    expect(eksininIsleri({ miktar: '-5', eksiIsler: [is(1, 'iptal', '10.125')] }, 'kg')).toEqual(['ORN-UE-1 (iptal edildi): 10,125 kg eksik', 'Toplam eksik 10,125 kg. Burada başka işin 5,125 kg malzemesi durduğu için -5 kg görünüyor.']);
    // İşi bilinmeyen kısım varsa neden yazılmaz.
    expect(eksininIsleri({ miktar: '-7', eksiIsler: [is(1, 'bitti', '3')] }, null)).toEqual(['ORN-UE-1 (bitti): 3 eksik']);
    expect([eksininIsleri({ miktar: '-7' }, 'kg'), eksininIsleri({ miktar: '40' }, 'kg')]).toEqual([[], []]);
  });
  it('bakiye tablosunun altında yeriyle görünür; hücrede yalnız miktar durur, eksisi olmayan yer yazılmaz', async () => {
    const satir: MalzemeStokSatiri = { malzemeId: 901, ad: 'ORN sac', stokKodu: 'HM-001', tur: 'hammadde', birim: 'kg', toplam: '-3', serbest: '-3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'eksi', konumSayisi: 1, konumlar: [{ kod: 'IST-1', katNo: null, miktar: '-3' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null };
    const bakiye = { id: 13, malzemeId: 901, malzemeAd: 'ORN sac', konumId: 9, konumKod: 'IST-1', partiId: null, partiEtiketi: null, miktar: '-3.000', ilkGiris: '2026-12-10T08:00:00+03:00', ambalaj: null, statuId: null, eksiIsler: [is(7, 'bitti', '3')] } satisfies BakiyeSatiri;
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler/901': () => json(200, { satir, bakiyeler: [bakiye, { ...bakiye, id: 14, konumKod: 'ORN-R1', miktar: '40.000', eksiIsler: undefined }], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
      statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [] } satisfies MalzemeAyrintiCevabi) });
    ac('/stok/malzemeler/901');
    const isi = await screen.findByText('ORN-UE-7 (bitti): 3 kg eksik');
    expect(isi.closest('td')).toBeNull();
    expect(within(isi.closest('div')!).getByText('IST-1: eksinin işleri')).toBeTruthy();
    expect(screen.getAllByText(/eksinin işleri/)).toHaveLength(1);
    expect(screen.getByText('-3').closest('td')!.textContent).toBe('-3');
  });
});
