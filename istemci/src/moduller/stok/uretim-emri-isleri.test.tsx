import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { EmirYoluSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4655 T8: Üretim emri işleri ekranı (sürüm 3 a): emir satırı + operasyon alt satırları, çipler, arama, eylem. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const op = (x: Partial<EmirYoluSatiri['operasyonlar'][number]> & { opNo: number }): EmirYoluSatiri['operasyonlar'][number] => ({
  isEmriId: x.opNo * 10, ad: `ORN adım ${x.opNo}`, fason: false, yer: 'ORN-IST-1', durum: 'Bekliyor', ton: 'pasif', hazir: null, hurda: null, konumlar: [], malzeme: null, ...x,
});
const satir = (x: Partial<EmirYoluSatiri> & { emirId: number }): EmirYoluSatiri => ({
  emirNo: `ORN-UE-${x.emirId}`, urun: 'ORN Flanş', firma: null, adet: 10, uretilen: null,
  asama: { tur: 'uretim', metin: 'Üretimde', ton: 'bilgi' }, siradaki: null, konumlar: [], malzeme: null, sevk: null, operasyonlar: [], ...x,
});
const MALZEMELI = satir({
  emirId: 101, firma: 'ORN Müşteri', asama: { tur: 'malzeme', metin: 'Malzeme: Malzeme bekliyor', ton: 'bilgi' }, siradaki: { anahtar: 'malzeme-hazirla', kayitId: 101 },
  malzeme: { opNo: 10, istasyon: 'ORN-IST-1', durum: 'Malzeme bekliyor', ton: 'bilgi', kalemler: [{ ad: 'ORN çubuk', birim: 'kg', ihtiyac: '12.5', verilen: '0', rezerve: '0' }],
    rezerveFisNo: null, istek: null, siparis: { no: 'ORN-SA-7', durum: 'Sipariş verildi', termin: '2099-02-01' } },
  operasyonlar: [op({ opNo: 10, malzeme: 'ORN çubuk' }), op({ opNo: 20, hurda: 2, hazir: 3, konumlar: [{ yer: 'ORN-IST-2', adet: 3 }] })],
  konumlar: [{ yer: 'ORN-IST-2', adet: 3 }],
});
const FASONLU = satir({
  emirId: 102, asama: { tur: 'fason', metin: 'Fason: Fasonda', ton: 'uyari' }, uretilen: 4,
  operasyonlar: [op({ opNo: 10, durum: 'Bitti', ton: 'tamam', hazir: 10 }), op({ opNo: 20, fason: true, yer: 'ORN Kaplama', durum: 'Fasonda', ton: 'uyari', hazir: 4, hurda: 1 })],
});
const cevap = (satirlar: EmirYoluSatiri[], okunamayanlar: UretimEmriIsleriCevabi['okunamayanlar'] = []): UretimEmriIsleriCevabi => ({ satirlar, okunamayanlar });
const tablo = () => screen.getByRole('table', { name: 'Üretim emri işleri' });
const hucre = (tr: Element, ad: string) => tr.querySelector(`td[data-sutun="${ad}"]`)?.textContent ?? '';

describe('4655 Üretim emri işleri ekranı', () => {
  it('T8: emir satırı (aşama, firma, hazır/adet, hurda toplamı, malzeme), açınca operasyon satırları; OP satırında düğme yok', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI, FASONLU])) });
    ac('/stok/uretim-emri-isleri');
    const ana = (await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-101')).closest('tr')!;
    expect(hucre(ana, 'durum')).toBe('Malzeme: Malzeme bekliyor');
    expect(hucre(ana, 'yer')).toBe('ORN Müşteri');
    expect(hucre(ana, 'hazir')).toBe('— / 10');
    expect(hucre(ana, 'hurda')).toBe('2');
    expect(hucre(ana, 'malzeme')).toBe('ORN çubuk · Malzeme bekliyor');
    expect(hucre(ana, 'verilen')).toBe('0 / 12,5 kg');
    expect(hucre(ana, 'siparis')).toBe('ORN-SA-7 · Sipariş verildi · 2099-02-01');
    expect(hucre(ana, 'konum')).toBe('ORN-IST-2 3');
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const op20 = (await within(tablo()).findByText('OP 20 · ORN adım 20')).closest('tr')!;
    expect(hucre(op20, 'hazir')).toBe('3 / 10');
    expect(hucre(op20, 'konum')).toBe('ORN-IST-2 3');
    expect(within(op20).queryByRole('button', { name: 'Malzeme hazırla' })).toBeNull();
    // Malzeme bilgisi yalnız ilk HM adımının satırında (tekrar yok).
    const op10 = within(tablo()).getByText('OP 10 · ORN adım 10').closest('tr')!;
    expect(hucre(op10, 'verilen')).toBe('0 / 12,5 kg');
    expect(hucre(op20, 'verilen')).toBe('');
    const fason = within(tablo()).getByText('ORN-UE-102').closest('tr')!;
    fireEvent.click(within(fason).getByRole('button', { name: /^Aç: / }));
    expect(hucre((await within(tablo()).findAllByText('OP 20 · ORN adım 20'))[1]!.closest('tr')!, 'yer')).toBe('Fason · ORN Kaplama');
  });
  it('T8: çip sayıları ve süzme; arama firma ile bulur; boş liste metni', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI, FASONLU])) });
    ac('/stok/uretim-emri-isleri');
    await screen.findByText('ORN-UE-101');
    const cipler = screen.getByRole('group', { name: 'Üretim emri işleri süzgeci' });
    expect(within(cipler).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hepsi (2)', 'Malzeme bekleyen (1)', 'Fason (1)', 'Sevk bekleyen (0)']);
    fireEvent.click(within(cipler).getByRole('button', { name: 'Fason (1)' }));
    await waitFor(() => expect(within(tablo()).queryByText('ORN-UE-101')).toBeNull());
    expect(within(tablo()).getByText('ORN-UE-102')).toBeTruthy();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Sevk bekleyen (0)' }));
    expect(await screen.findByText('Aramaya ya da süzgece uyan emir yok.')).toBeTruthy();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Hepsi (2)' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ORN Müşteri' } });
    await waitFor(() => expect(within(tablo()).queryByText('ORN-UE-102')).toBeNull());
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([])) });
    ac('/stok/uretim-emri-isleri');
    expect(await screen.findByText('Açık üretim emri yok.')).toBeTruthy();
  });
  it('T5: Malzeme hazırla komutu kimlikle gider, açılan isteğin teslim penceresi gelir; okuyucuda düğme yok', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI])),
      'POST /stok/uretim-emirleri/101/malzeme-hazirla': () => json(200, { istekler: [{ id: 41, no: 'ORN-MI-41', malzemeId: 3 }] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-101')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: 'Malzeme hazırla' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/uretim-emirleri/101/malzeme-hazirla')).toBe(true));
    expect((istekler.find((i) => i.yol === '/stok/uretim-emirleri/101/malzeme-hazirla')!.govde as { kaynakKimligi: string }).kaynakKimligi.length).toBeGreaterThan(8);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/stok/malzeme-istekleri/41')).toBe(true));
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI])) });
    ac('/stok/uretim-emri-isleri');
    const satir = (await screen.findByText('ORN-UE-101')).closest('tr')!;
    expect(within(satir).queryByRole('button', { name: 'Malzeme hazırla' })).toBeNull();
  });
  it('V6: okunamayan kaynak uyarısı, emirler yine listelenir', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([FASONLU], ['sevk', 'konum'])) });
    ac('/stok/uretim-emri-isleri');
    expect((await screen.findByRole('alert')).textContent).toBe('Okunamadı: sevk, adetlerin yeri. Emirler aşağıda.');
    expect(screen.getByText('ORN-UE-102')).toBeTruthy();
  });
});
