import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakiyeSatiri, MalzemeAyrintiCevabi, MalzemeStokSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3999 b, 4105 a: depo Stok ayrıntısında statülü satırı başka statüye ya da serbeste, serbest satırı bir statüye geçirir; statülü satırda taşıma
// ve çıkış yine kapalıdır (STK-S3). Veriler uydurmadır.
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

describe('Statü değiştir (3999 b, 4105 a)', () => {
  it('statülü satırda yalnız "Statü değiştir" görünür; serbest satırda taşıma, çıkış ve "Statüye al" durur', async () => {
    sunucuKur(DEPO_STATU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [serbest, statulu] = await bakiyeSatirlari();
    expect(within(statulu).getByRole('button', { name: 'Statü değiştir' })).toBeTruthy();
    expect(within(statulu).queryByRole('button', { name: 'Statüye al' })).toBeNull();
    expect(within(statulu).queryByRole('button', { name: 'Taşı' })).toBeNull();
    expect(within(statulu).queryByRole('button', { name: 'Çıkış' })).toBeNull();
    expect(within(serbest).getByRole('button', { name: 'Taşı' })).toBeTruthy();
    // Serbest satırın dördüncü düğmesi simgedir: yazılı olunca 1280'de sabit eylem sütunu Miktar'ı kapatıyordu (4105 Arayüz 2).
    expect(within(serbest).getByRole('button', { name: 'Statüye al' }).textContent?.trim()).toBe('');
    const basliklar = within(screen.getByRole('table', { name: 'Bakiye satırları' })).getAllByRole('columnheader').map((h) => h.textContent);
    expect(basliklar.slice(0, 2)).toEqual(['Konum', 'Miktar']);
    expect(within(serbest).queryByRole('button', { name: 'Statü değiştir' })).toBeNull();
  });

  it('statülü satırın penceresi miktarı önerir; hedef Serbest seçiliyken komut hedef statüsüz gider', async () => {
    const istekler = sunucuKur(DEPO_STATU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER),
      'POST /stok/statu-degistir': () => json(201, { hareketIdler: [77], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    const [, statulu] = await bakiyeSatirlari();
    fireEvent.click(within(statulu).getByRole('button', { name: 'Statü değiştir' }));
    const pencere = await screen.findByRole('dialog');
    expect([...(within(pencere).getByLabelText(/^Nereye/) as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Serbest']);
    expect(pencere.querySelector('.tc-stok-not')?.textContent).toMatch(/^OP 10 ✓ Torna bitti · MM-950 için statüsünde 3 adet · parti LT-4/);
    expect((within(pencere).getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('3');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Statü değiştir' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/statu-degistir')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/statu-degistir')?.govde).toEqual({
      malzemeId: 901, konumId: 3, partiId: 4, kaynakStatuId: 7, hedefStatuId: null, miktar: '3', aciklama: null,
    });
  });

  it('serbest satır "Statüye al" ile bu malzemenin statüsüne geçer; komut kaynak statüsüz, hedef statüyle gider', async () => {
    const istekler = sunucuKur(DEPO_STATU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER),
      'POST /stok/statu-degistir': () => json(201, { hareketIdler: [78], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    const [serbest] = await bakiyeSatirlari();
    fireEvent.click(within(serbest).getByRole('button', { name: 'Statüye al' }));
    const pencere = await screen.findByRole('dialog');
    const nereye = within(pencere).getByLabelText(/^Nereye/) as HTMLSelectElement;
    expect([...nereye.options].map((o) => o.value)).toEqual(['7']);
    fireEvent.change(within(pencere).getByLabelText(/^Miktar/), { target: { value: '1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Statüye al' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/statu-degistir')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/statu-degistir')?.govde).toEqual({
      malzemeId: 901, konumId: 3, partiId: 4, kaynakStatuId: null, hedefStatuId: 7, miktar: '1', aciklama: null,
    });
  });

  it('malzemenin statüsü yoksa serbest satırda "Statüye al" yoktur', async () => {
    sunucuKur(DEPO_STATU, { 'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [bakiye(31, {})], statuKirilimi: [] }), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const tablo = await screen.findByRole('table', { name: 'Bakiye satırları' });
    expect(within(tablo).getByRole('button', { name: 'Taşı' })).toBeTruthy();
    expect(within(tablo).queryByRole('button', { name: 'Statüye al' })).toBeNull();
  });

  it('tanımlı ama stoğu olmayan statü Nereye\'de çıkar; yazılan açıklama komuta gider', async () => {
    const statuler = { statuler: [...STATULER.statuler, { ...STATULER.statuler[0]!, id: 8, ad: 'OP 20 Freze', kaynakAdim: '901-o20' }] };
    const istekler = sunucuKur(DEPO_STATU, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, tanimliStatuler: [{ statuId: 8 }] }), 'GET /stok/statuler': () => json(200, statuler),
      'POST /stok/statu-degistir': () => json(201, { hareketIdler: [79], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    const [serbest] = await bakiyeSatirlari();
    fireEvent.click(within(serbest).getByRole('button', { name: 'Statüye al' }));
    const pencere = await screen.findByRole('dialog');
    const nereye = within(pencere).getByLabelText(/^Nereye/) as HTMLSelectElement;
    expect([...nereye.options].map((o) => o.value)).toEqual(['7', '8']);
    fireEvent.change(nereye, { target: { value: '8' } });
    fireEvent.change(within(pencere).getByLabelText(/^Miktar/), { target: { value: '1' } });
    fireEvent.change(within(pencere).getByLabelText(/^Açıklama/), { target: { value: 'ORN düzeltme' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Statüye al' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/statu-degistir')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/statu-degistir')?.govde).toMatchObject({ kaynakStatuId: null, hedefStatuId: 8, miktar: '1', aciklama: 'ORN düzeltme' });
  });

  it('eksi serbest satırda "Statüye al" yoktur', async () => {
    sunucuKur(DEPO_STATU, { 'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [bakiye(31, { miktar: '-1.000' }), bakiye(32, { statuId: 7, miktar: '3.000' })] }), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [serbest] = await bakiyeSatirlari();
    expect(within(serbest).queryByRole('button', { name: 'Statüye al' })).toBeNull();
  });

  it('stok.statu-degistir yoksa serbest satırda "Statüye al" yoktur, taşıma durur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [serbest] = await bakiyeSatirlari();
    expect(within(serbest).getByRole('button', { name: 'Taşı' })).toBeTruthy();
    expect(within(serbest).queryByRole('button', { name: 'Statüye al' })).toBeNull();
  });

  it('stok.statu-degistir yoksa statülü satırda düğme yoktur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [, statulu] = await bakiyeSatirlari();
    expect(within(statulu).queryByRole('button')).toBeNull();
  });
});
