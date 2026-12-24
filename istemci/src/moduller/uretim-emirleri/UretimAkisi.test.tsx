import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { URETIM_AKISI_ASAMALARI } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { UretimAkisi } from './UretimAkisi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

// 4809: Üretim ekle'de emir numarası elle yazılınca (listeden seçmeden) emir bağlanır ve adımları gelir.
const adim = (id: number, opNo: number, ad: string) => ({ id, opNo, ad, makineId: null, makineler: [], operatorIdleri: [2], giren: 40, girilen: 0, tur: 'uretim', fason: null, fasonFirma: null });
// Emir 12'nin iç kimliği, öteki emrin numarasıyla aynı rakamlardır: yazılan numara iç kimlikle eşlenmez.
const EMIRLER = [
  { id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 50, siparis: null, adimlar: [adim(31, 30, 'ORN Taşlama'), adim(32, 40, 'ORN Çapak')] },
  { id: 12, no: '4500', parca: 'ORN Mil', adet: 5, siparis: null, adimlar: [adim(41, 10, 'ORN Torna'), adim(42, 20, 'ORN Freze')] },
  { id: 4500, no: '12', parca: 'ORN Pim', adet: 8, siparis: null, adimlar: [adim(51, 10, 'ORN Kesme'), adim(52, 20, 'ORN Delme')] },
];
const ASAMALAR = Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }]));
const SECENEKLER = { emirler: EMIRLER, operatorler: [{ id: 2, ad: 'ORN Operatör' }], hurdaNedenleri: [] };
function kur(secenekler: () => Response = () => json(200, SECENEKLER)) {
  sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.uretim-ekle'] }, {
    'GET /akis/uretim-akisi': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, asamalar: ASAMALAR }),
    'GET /adimli-emirler/elle-hareket/secenekler': secenekler,
  });
  return ac([{ yol: '/', ekran: () => <UretimAkisi ara="" /> }], '/');
}
const emirYaz = async (metin: string, liste = 3) => {
  fireEvent.click(await screen.findByRole('button', { name: /Üretim ekle/ }));
  const g = await screen.findByRole('combobox', { name: 'Yeni üretim Emir' });
  await waitFor(() => { expect(document.querySelectorAll('datalist option')).toHaveLength(liste); });
  fireEvent.change(g, { target: { value: metin } });
  fireEvent.keyDown(g, { key: 'Tab' });
};
const adimlar = () => Array.from((screen.getByRole('combobox', { name: 'Yeni üretim Adım' }) as HTMLSelectElement).options).map((o) => o.textContent);

describe('Üretim ekle: emir numarası elle yazılır (4809)', () => {
  it('yalnız numara yazılınca emir bağlanır ve adımları gelir', async () => {
    kur();
    await emirYaz('orn-ue-7');
    expect(adimlar()).toEqual(['—', 'OP 30 ORN Taşlama', 'OP 40 ORN Çapak']);
  });
  it('yazılan rakam başka emrin iç kimliğiyle eşlenmez', async () => {
    kur();
    await emirYaz('12');
    expect(adimlar()).toEqual(['—', 'OP 10 ORN Kesme', 'OP 20 ORN Delme']);
  });
  it('listeden seçilen başlık bugünkü gibi bağlanır', async () => {
    kur();
    await emirYaz('ORN-UE-7 · ORN Flanş · 50 adet');
    expect(adimlar()).toEqual(['—', 'OP 30 ORN Taşlama', 'OP 40 ORN Çapak']);
  });
  it('listede olmayan numara hücrede durur, nedenini yazar ve kaydedilmez', async () => {
    kur();
    await emirYaz('ORN-UE-99');
    expect(adimlar()).toEqual(['—']);
    const hucre = screen.getByRole('button', { name: /^Yeni üretim Emir: ORN-UE-99/ });
    expect(hucre.textContent).toContain('Listede yok; listeden seçin');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1)' }));
    expect(await screen.findByText(/hücre eksik; işaretli hücreleri doldurun/)).toBeTruthy();
    // Numara düzeltilince uyarı kalkar.
    fireEvent.click(hucre);
    const g = await screen.findByRole('combobox', { name: 'Yeni üretim Emir' });
    fireEvent.change(g, { target: { value: 'ORN-UE-7' } });
    fireEvent.keyDown(g, { key: 'Tab' });
    expect(adimlar()).toHaveLength(3);
    expect(screen.queryByText('Listede yok; listeden seçin')).toBeNull();
  });
  it('liste okunmadan yazılan numara liste gelince bağlanır; beklerken "yok" denmez', async () => {
    let ver: (r: Response) => void = () => undefined;
    kur(() => new Promise<Response>((r) => { ver = r; }) as unknown as Response);
    await emirYaz('ORN-UE-7', 0);
    expect(screen.queryByText('Listede yok; listeden seçin')).toBeNull();
    ver(json(200, SECENEKLER));
    expect(await screen.findByRole('button', { name: 'Yeni üretim Emir: ORN-UE-7 · ORN Flanş · 50 adet' })).toBeTruthy();
    await waitFor(() => { expect(adimlar()).toHaveLength(3); });
  });
  it('eşleşmeyen numara satırın başka hücresi yazılınca silinmez', async () => {
    kur();
    await emirYaz('ORN-UE-99');
    fireEvent.click(screen.getByRole('button', { name: /^Yeni üretim Sağlam/ }));
    const g = await screen.findByRole('textbox', { name: 'Yeni üretim Sağlam' });
    fireEvent.change(g, { target: { value: '4' } });
    fireEvent.keyDown(g, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: /^Yeni üretim Sağlam: 4/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Yeni üretim Emir: ORN-UE-99/ }).textContent).toContain('Listede yok; listeden seçin');
  });
  it('seçilen emir listeden düşünce (kapandı) hücre nedenini yazar', async () => {
    let emirler = EMIRLER;
    const istemci = kur(() => json(200, { ...SECENEKLER, emirler }));
    await emirYaz('ORN-UE-7');
    emirler = EMIRLER.slice(1);
    await istemci.invalidateQueries();
    await waitFor(() => { expect(screen.getByRole('button', { name: /^Yeni üretim Emir/ }).textContent).toContain('Listede yok; listeden seçin'); });
  });
  it('emir değişince önceki emrin adımı bırakılır', async () => {
    kur();
    await emirYaz('ORN-UE-7');
    const a = screen.getByRole('combobox', { name: 'Yeni üretim Adım' });
    fireEvent.change(a, { target: { value: 'OP 30 ORN Taşlama' } });
    fireEvent.keyDown(a, { key: 'Tab' });
    expect(await screen.findByRole('button', { name: 'Yeni üretim Adım: OP 30 ORN Taşlama' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Yeni üretim Emir: ORN-UE-7/ }));
    const g = await screen.findByRole('combobox', { name: 'Yeni üretim Emir' });
    fireEvent.change(g, { target: { value: '4500' } });
    fireEvent.keyDown(g, { key: 'Tab' });
    // Adım hücresi dokunulmadan geçilir: önceki emrin adımı satırda kalmaz.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Yeni üretim Adım' }), { key: 'Tab' });
    expect(await screen.findByRole('button', { name: /^Yeni üretim Adım: boş/ })).toBeTruthy();
  });
});
