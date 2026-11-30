import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakiyeSatiri, MalzemeAyrintiCevabi, MalzemeStokSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3999 b: depo statülü satırı Stok ayrıntısından serbeste çevirir; statülü satırda taşıma ve çıkış yine kapalıdır (STK-S3). Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SATIR: MalzemeStokSatiri = {
  malzemeId: 901, ad: 'Deneme gövde', stokKodu: 'YM-001', tur: 'yarimamul', birim: 'adet', toplam: '5', serbest: '2', statude: '3', rezerve: '0',
  kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1, konumlar: [{ kod: 'IST-01', katNo: null, miktar: '5' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null,
};
const STATULER = { statuler: [{ id: 7, malzemeNo: 'YM-001', ad: 'OP 10 Torna', kaynakAdim: '901-o10', urunKodu: 'MM-950', revizyon: 'A', renk: '#336699', tur: 'YM', zaman: '2026-10-05T08:00:00+03:00' }] };
const bakiye = (id: number, x: Partial<BakiyeSatiri>): BakiyeSatiri => ({
  id, malzemeId: 901, malzemeAd: 'Deneme gövde', konumId: 3, konumKod: 'IST-01', partiId: 4, partiEtiketi: 'LT-4',
  miktar: '2.000', ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null, ...x,
});
const AYRINTI = {
  satir: SATIR, bakiyeler: [bakiye(31, {}), bakiye(32, { statuId: 7, miktar: '3.000' })],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
  statuKirilimi: [{ statuId: 7, miktar: '3.000', ilkGiris: '2026-10-01T08:00:00+03:00' }], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} satisfies MalzemeAyrintiCevabi;
const DEPO_STATU: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.statu-degistir'] };

async function bakiyeSatirlari() {
  const tablo = await screen.findByRole('table', { name: 'Bakiye satırları' });
  return within(tablo).getAllByText('IST-01').map((x) => x.closest('tr')!) as [HTMLTableRowElement, HTMLTableRowElement];
}

describe('Serbeste çevir (3999 b)', () => {
  it('statülü satırda yalnız "Serbeste çevir" görünür; serbest satırda taşıma ve çıkış durur', async () => {
    sunucuKur(DEPO_STATU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [serbest, statulu] = await bakiyeSatirlari();
    expect(within(statulu).getByRole('button', { name: 'Serbeste çevir' })).toBeTruthy();
    expect(within(statulu).queryByRole('button', { name: 'Taşı' })).toBeNull();
    expect(within(statulu).queryByRole('button', { name: 'Çıkış' })).toBeNull();
    expect(within(serbest).getByRole('button', { name: 'Taşı' })).toBeTruthy();
    expect(within(serbest).queryByRole('button', { name: 'Serbeste çevir' })).toBeNull();
  });

  it('pencere statülü miktarı önerir ve statü değiştirme komutunu hedef statüsüz gönderir', async () => {
    const istekler = sunucuKur(DEPO_STATU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER),
      'POST /stok/statu-degistir': () => json(201, { hareketIdler: [77], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    const [, statulu] = await bakiyeSatirlari();
    fireEvent.click(within(statulu).getByRole('button', { name: 'Serbeste çevir' }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.querySelector('.tc-stok-not')?.textContent).toMatch(/OP 10 Torna\) statüsünde 3 adet · parti LT-4/);
    expect((within(pencere).getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('3');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Serbeste çevir' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/statu-degistir')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/statu-degistir')?.govde).toEqual({
      malzemeId: 901, konumId: 3, partiId: 4, kaynakStatuId: 7, hedefStatuId: null, miktar: '3', aciklama: null,
    });
  });

  it('stok.statu-degistir yoksa statülü satırda düğme yoktur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [, statulu] = await bakiyeSatirlari();
    expect(within(statulu).queryByRole('button')).toBeNull();
  });
});
