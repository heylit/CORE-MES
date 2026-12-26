import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { ApiHatasi, api } from '../../../ortak/veri/api.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { AcikEmirMalzemeleri } from './Mrp.tsx';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.mocked(csvIndir).mockClear(); });

// Uydurma rapor (1560).
const RAPOR: MrpIhtiyaciCevabi = {
  hesaplanan: '2026-11-01T09:00:00.000Z', stokGorunur: true, satinAlmaGorunur: true, urunsuzEmir: 1,
  satirlar: [
    { malzeme: { id: 1, kod: 'YM-1', ad: 'Gövde', tur: 'yarimamul', birim: 'adet' }, brut: 24, serbest: 8, disarida: 0, acikSiparis: 0, net: 16, emniyetPayi: null, fasondan: 0,
      ihtiyacTarihi: '2026-11-04', eksikTarihi: '2026-11-04', emirler: ['E-1', 'E-2'], acilanlar: [], acildi: true,
      revizyon: { yururlukte: 'C', farkli: 4, farkliRevizyonlar: ['B'], bilinmiyor: 2 }, hazirLotlar: [] },
    { malzeme: { id: 2, kod: 'HM-1', ad: 'Çubuk', tur: 'hammadde', birim: 'kg' }, brut: 186.5, serbest: 42, disarida: 0, acikSiparis: 100, net: 44.5, emniyetPayi: 0, fasondan: 0,
      ihtiyacTarihi: '2026-11-03', eksikTarihi: '2026-11-05', emirler: ['E-1'], acilanlar: [{ id: 1, kod: 'YM-1' }], acildi: false, revizyon: null, hazirLotlar: [] },
    { malzeme: { id: 3, kod: 'TM-1', ad: 'Rulman', tur: 'ticari_mal', birim: 'adet' }, brut: 4, serbest: 10, disarida: 0, acikSiparis: 0, net: 0, emniyetPayi: null, fasondan: 0,
      ihtiyacTarihi: null, eksikTarihi: null, emirler: ['E-3'], acilanlar: [], acildi: false, revizyon: null, hazirLotlar: [] },
  ],
};

// 1545 a: sunucu görmeyene alanları null yollar.
const gizle = (stok: boolean, sa: boolean): MrpIhtiyaciCevabi => ({ ...RAPOR, stokGorunur: stok, satinAlmaGorunur: sa, satirlar: RAPOR.satirlar.map((s) => ({
  ...s, serbest: stok ? s.serbest : null, disarida: stok ? s.disarida : null, emniyetPayi: stok ? s.emniyetPayi : null, acikSiparis: sa ? s.acikSiparis : null,
  net: stok && sa ? s.net : null, fasondan: stok && sa ? s.fasondan : null, eksikTarihi: stok && sa ? s.eksikTarihi : null, revizyon: stok ? s.revizyon : null,
})) });

function ciz(cevap: MrpIhtiyaciCevabi | Error) {
  const get = vi.spyOn(api, 'get').mockImplementation(() => (cevap instanceof Error ? Promise.reject(cevap) : Promise.resolve(cevap)) as never);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AcikEmirMalzemeleri /></QueryClientProvider></MemoryRouter>);
  return get;
}
async function ac() { fireEvent.click(await screen.findByRole('button', { name: /Tüm açık emirler/ })); }
const basliklar = () => within(screen.getByRole('table', { name: 'Malzeme ihtiyacı' })).getAllByRole('columnheader').map((h) => h.textContent);

describe('malzeme ihtiyacı ekranı', () => {
  it('yalnız MRP ucunu okur; tam yetkide bütün sütunlar, sayı kartları, ağaç ve eksik işaretleri', async () => {
    const get = ciz(RAPOR);
    expect(await screen.findByText(/1 açık emrin ürünü yok/)).toBeTruthy(); // katlı bölümde de görünür
    await ac();
    expect(await screen.findByText('HM-1')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/plan/mrp-ihtiyaci');
    expect(basliklar()).toEqual(['Malzeme', 'Brüt', 'Serbest stok', 'Açık sipariş', 'Emniyet payı', 'Net ihtiyaç', 'İhtiyaç günü', 'Eksik günü', 'Emirler']);
    expect(screen.getByText('Ağaçla açıldı')).toBeTruthy();
    expect(screen.getByText('Ağaçtan: YM-1')).toBeTruthy();
    expect(screen.getByText('Üretilecek')).toBeTruthy();
    expect(screen.getByText('Eksik', { selector: '.tc-rozet' })).toBeTruthy();
    expect(screen.getByText('Yeterli')).toBeTruthy();
    expect(screen.getByText('planda değil')).toBeTruthy();
    expect(screen.getAllByText('05.11.2026').length).toBe(2); // ilk eksik günü kartı ve satır; ağaçla açılan yarı mamulün günü sayılmaz
    expect(screen.getByText(/1 açık emrin ürünü yok/)).toBeTruthy();
    expect(screen.queryByText(/okuma yetkiniz yok/)).toBeNull();
  });

  it('4620 D7d2a: hazır lot notu brüt altında, yalnız lotlu satırda', async () => {
    const lot = { lotNo: 'UL-ORN-1', emirId: 1, emirNo: 'E-1', emirAdet: 100, opNo: 20, adet: 40, dusulen: 40, neden: null, dugum: null };
    ciz({ ...RAPOR, satirlar: RAPOR.satirlar.map((s, i) => (i === 1 ? { ...s, hazirLotlar: [lot] } : s)) });
    await ac();
    await screen.findByText('HM-1');
    const not = screen.getByText(/UL-ORN-1 OP20'de 40 adet hazır, brütten düşüldü/).closest('.tc-mrp-sayi-not')!;
    expect(not.querySelector('.tc-mrp-sayi-not-ek')?.textContent).toBe('E-1');
    expect(screen.getAllByText(/UL-ORN-1/).length).toBe(1);
    expect(document.querySelectorAll('.tc-mrp-sayi-not').length).toBe(3);
  });

  it('5221: fasondan dönecek miktar net altında yazar, "Yeterli" denmez, Eksik süzgecinde durur, sayaç ayrı söyler', async () => {
    ciz({ ...RAPOR, satirlar: RAPOR.satirlar.map((s) => (s.malzeme.id === 3 ? { ...s, fasondan: 4 } : s)) });
    await ac();
    await screen.findByText('TM-1');
    const satir = screen.getByText('4 adet fasondan gelecek, günü belirsiz').closest('tr')!;
    expect(within(satir).getByText('TM-1')).toBeTruthy();
    expect(screen.queryByText('Yeterli')).toBeNull();
    expect(screen.getByText('1 malzeme fasondan bekleniyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Eksik' }));
    expect(screen.getByText('TM-1')).toBeTruthy();
    expect(screen.getByText('HM-1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklari, csvSatirlari] = vi.mocked(csvIndir).mock.calls[0]!;
    const yeri = basliklari.indexOf('Fasondan gelecek (günü belirsiz)');
    expect(csvSatirlari.map((s) => [s[0], s[yeri]])).toEqual([['YM-1 Gövde', 0], ['HM-1 Çubuk', 0], ['TM-1 Rulman', 4]]);
  });

  it('4889 F31: işlerin fasonda duran malzemesi serbestin altında "Ayrıca fasonda 10" yazar; stok görmeyende yok', async () => {
    const r = { ...RAPOR, satirlar: RAPOR.satirlar.map((s, i) => (i === 1 ? { ...s, disarida: 10 } : s)) };
    ciz(r);
    await ac();
    await screen.findByText('HM-1');
    expect(screen.getByText('Ayrıca fasonda 10')).toBeTruthy();
    expect(document.querySelectorAll('.tc-mrp-sayi-not').length).toBe(3);
  });

  it('4620 D7d2b: ağaçta düşen (emirsiz) lot notu "ağaçta (YM)" der; emir no ya da bağlantı uydurmaz', async () => {
    const lot = { lotNo: 'UL-ORN-5', emirId: null, emirNo: null, emirAdet: null, opNo: 20, adet: 6, dusulen: 6, neden: null, dugum: { id: 99, kod: 'YM-1' } };
    ciz({ ...RAPOR, satirlar: RAPOR.satirlar.map((s, i) => (i === 0 ? { ...s, hazirLotlar: [lot] } : s)) });
    await ac();
    await screen.findByText('HM-1');
    const not = screen.getByText(/UL-ORN-5 OP20'de 6 adet hazır, brütten düşüldü/).closest('.tc-mrp-sayi-not')!;
    expect(not.querySelector('.tc-mrp-sayi-not-ek')?.textContent).toBe('ağaçta (YM-1)');
    expect(not.querySelector('a')).toBeNull();
  });

  it('4620 D7d1: yarı mamulün serbest stoğu altında farklı revizyon "sayılmadı", bilinmeyen "sayıldı"; revizyonsuz satırda not yok', async () => {
    ciz(RAPOR);
    await ac();
    await screen.findByText('HM-1');
    expect(screen.getByText('Rev farklı (B) 4, sayılmadı')).toBeTruthy();
    expect(screen.getByText('Rev bilinmiyor 2, sayıldı')).toBeTruthy();
    expect(document.querySelectorAll('.tc-mrp-sayi-not').length).toBe(2);
  });

  it('süzgeç ve arama listeyi daraltır', async () => {
    ciz(RAPOR);
    await ac();
    await screen.findByText('HM-1');
    fireEvent.click(screen.getByRole('button', { name: 'Eksik' }));
    expect(screen.queryByText('TM-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    fireEvent.change(screen.getByLabelText('Malzeme ara'), { target: { value: 'rulman' } });
    expect(screen.getByText('TM-1')).toBeTruthy();
    expect(screen.queryByText('HM-1')).toBeNull();
    fireEvent.change(screen.getByLabelText('Malzeme ara'), { target: { value: 'yok-boyle' } });
    expect(screen.getByText('Süzgece uyan malzeme yok.')).toBeTruthy();
  });

  it('1545 a: yalnız planlama okuyan net, stok ve sipariş sütunlarını görmez; kart "Veri yok", eksik süzgeci yok', async () => {
    ciz(gizle(false, false));
    await ac();
    await screen.findByText('HM-1');
    expect(basliklar()).toEqual(['Malzeme', 'Brüt', 'İhtiyaç günü', 'Emirler']);
    expect(screen.getByText('Stok ve satın alma okuma yetkiniz yok.')).toBeTruthy();
    expect(screen.getAllByText('Veri yok').length).toBe(2);
    expect(screen.queryByRole('button', { name: 'Eksik' })).toBeNull();
  });

  it('1545 a: satın alma görünmeyince açık sipariş ve net çıkar, stok kalır', async () => {
    ciz(gizle(true, false));
    await ac();
    await screen.findByText('HM-1');
    expect(basliklar()).toEqual(['Malzeme', 'Brüt', 'Serbest stok', 'Emniyet payı', 'İhtiyaç günü', 'Emirler']);
    expect(screen.getByText('Satın alma okuma yetkiniz yok.')).toBeTruthy();
  });

  it('boş rapor ve hata durumu', async () => {
    ciz({ ...RAPOR, urunsuzEmir: 0, satirlar: [] });
    await ac();
    expect(await screen.findByText('Açık emirlerde malzeme ihtiyacı yok.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    ciz(new Error('ağ'));
    expect(await screen.findByText('Açık emirlerin malzeme ihtiyacı alınamadı')).toBeTruthy();
    cleanup();
    // B-2495-5: yetki reddi genel metinle değil sunucunun iletisiyle görünür; yeniden denemek aynı sonucu verir, düğme yok.
    ciz(new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }));
    expect(await screen.findByText(/Bu işlem için yetkiniz yok\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
  });
});
