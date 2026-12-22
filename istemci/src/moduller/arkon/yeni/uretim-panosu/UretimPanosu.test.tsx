import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { depoModulu } from '../veri/depo.ts';
import { ornekCevap } from './ornek.ts';

// 4714: Üretim > Tablo ekranı. Sayılar sunucudan gelir; ekran yalnız okur. Veri uydurmadır (ornek.ts).
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const ac = async (c: UretimPanosuCevabi = ornekCevap(), adres = '/arkon/uretim?bolum=tablo', sunucu: Parameters<typeof sunucuKur>[1] = {}) => {
  const istekler = sunucuKur(YONETICI, { ...sunucu, uclar: { 'GET /arkon/uretim-panosu': c } });
  arkonAc(adres);
  const b = await screen.findByRole('region', { name: 'Üretim tablosu' }, { timeout: 15000 });
  const tablo = await within(b).findByRole('table', { name: 'Üretim' }, { timeout: 15000 });
  return { b, tablo, istekler };
};
// İlk sütun ortak tablonun aç/kapa düğmesidir ("Ayrıntı").
const basliklar = (t: HTMLElement) => within(t).getAllByRole('columnheader').map((h) => h.textContent.trim()).slice(1);
// Satırın ilk hücresi: dalın kodu ya da işin emri.
const satirAdlari = (t: HTMLElement) => [...t.querySelectorAll('.tc-up-ad')].map((x) => x.textContent);
const kutu = (b: HTMLElement, ad: RegExp) => within(within(b).getByRole('group', { name: 'Üretim özeti' })).getByRole('button', { name: ad });

describe('Üretim tablosu (4714)', () => {
  it('Üretim ilk sekmesiyle açılır: makineler, altlarında işleri; yalnız okur', async () => {
    const { b, tablo, istekler } = await ac(ornekCevap(), '/arkon/uretim');
    expect(satirAdlari(tablo)).toEqual([
      'ORN-M1ORN Makine 1', '1ORN-UE-1OP 10 · Freze', '2ORN-UE-2OP 10 · Freze', '3ORN-UE-1OP 20 · Torna',
      'ORN-M2ORN Makine 2', '1ORN-UE-1OP 20 · Torna', 'ORN-M3ORN Makine 3', 'ORN-S2Makinesi belli değil', '1ORN-UE-3OP 10 · Freze',
    ]);
    expect(basliklar(tablo)).toEqual(['Makine / iş', 'Durum', 'Dikkat', 'Parça', 'Hedef', 'Yapılan', 'Plana göre', 'Hazırlık']);
    expect(kutu(b, /Çalışan makine/).textContent).toBe('Çalışan makine1 / 3OEE %50');
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/arkon/uretim'))).toEqual([]);
  }, 30000);

  it('kutu tabloyu kendi kümesine süzer, ikinci basış geri açar', async () => {
    const { b, tablo } = await ac();
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', '2ORN-UE-2OP 10 · Freze']);
    expect(kutu(b, /Hazırlığı eksik iş/).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toHaveLength(9);
  }, 30000);

  it('Emir bakışında iş bir kez yazılır, emir satırında hedef ve yapılan boştur; seçim adreste kalır', async () => {
    const { b, tablo } = await ac();
    fireEvent.click(within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Emir' }));
    await waitFor(() => expect(basliklar(tablo)[0]).toBe('Emir / iş'));
    expect(satirAdlari(tablo)).toEqual(['ORN-UE-1ORN Flanş · ORN-P-1', 'OP 10 · FrezeORN-M1', 'OP 20 · TornaORN-M1, ORN-M2', 'ORN-UE-2ORN Mil · ORN-P-1', 'OP 10 · FrezeORN-M1', 'ORN-UE-3ORN Flanş · ORN-P-1', 'OP 10 · FrezeORN-S2']);
    const hucre = (metin: string, sutun: string) => { const tr = [...tablo.querySelectorAll('tbody tr')].find((r) => r.querySelector('.tc-up-ad')?.textContent.startsWith(metin))!; return tr.querySelectorAll('th, td')[basliklar(tablo).indexOf(sutun) + 1]!.textContent; };
    expect([hucre('ORN-UE-1', 'Hedef'), hucre('ORN-UE-1', 'Yapılan')]).toEqual(['—', '—']);
    expect([hucre('OP 20', 'Hedef'), hucre('OP 20', 'Yapılan')]).toEqual(['50', '10']);
  }, 30000);

  it('art arda iki seçimde ilki kaybolmaz: bakış ve sütunlar birlikte değişir', async () => {
    const { b, tablo } = await ac();
    act(() => {
      within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Kişi' }).click();
      const kutusu = within(b).getByRole<HTMLSelectElement>('combobox', { name: 'Sütunlar' });
      kutusu.value = 'plan';
      kutusu.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => expect(basliklar(tablo)).toEqual(expect.arrayContaining(['Kişi / iş', 'Termin'])));
  }, 30000);

  it('bağlantıdaki seçim açılır', async () => {
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=bakim');
    expect(basliklar(tablo)).toEqual(expect.arrayContaining(['Emir / iş', 'Sonraki bakım']));
  }, 30000);

  it('sütun kümesi seçilir: hazırlıkta yalnız bir işte gereken madde sütun açar', async () => {
    const { b, tablo } = await ac();
    fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: 'hazirlik' } });
    await waitFor(() => expect(basliklar(tablo)).toContain('Paket'));
    expect(basliklar(tablo).filter((x) => !['Makine / iş', 'Durum'].includes(x))).toEqual(['Hazırlık', 'Malzeme', 'Kontrol planı', 'İlk parça', 'Paket']);
  }, 30000);

  it('plan kümesinde terminden sonra biten iş işaretlidir, termini tutan iş işaretsiz', async () => {
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=plan');
    const isaret = within(tablo).getAllByTitle('Plan bitişi terminden sonra');
    expect(isaret).toHaveLength(1);
    expect(isaret[0]!.closest('tr')!.textContent).toContain('ORN Mil');
    expect(within(tablo).getAllByText('24.12.2026')).toHaveLength(4);
  }, 30000);

  it('işlemi olmayan kişide kapalı bölümün kutusu, kümesi ve sütunu çizilmez', async () => {
    const { b, tablo } = await ac(ornekCevap(['hazirlik', 'bakim', 'hedef', 'sapma']));
    expect(within(within(b).getByRole('group', { name: 'Üretim özeti' })).getAllByRole('button').map((x) => x.querySelector('span')?.textContent)).toEqual(['Çalışan makine', 'Plansız duruş', 'Açık çağrı']);
    expect(basliklar(tablo)).toEqual(['Makine / iş', 'Durum', 'Dikkat', 'Parça']);
    expect(within(tablo).getAllByText('Yetki dışı: arıza ve bakım, sapma').length).toBeGreaterThan(0);
    expect(within(b).getAllByRole('option').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Özet', 'Plan', 'Bütün sütunlar']));
    expect(within(b).queryByRole('option', { name: 'Hazırlık' })).toBeNull();
    expect(within(b).queryByRole('option', { name: 'Bakım' })).toBeNull();
  }, 30000);

  it('telefonda iki seçim tek düğmededir; işler kapalı gelir, kutu seçilince aranan iş açılır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const { b, tablo } = await ac();
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', 'ORN-M2ORN Makine 2', 'ORN-M3ORN Makine 3', 'ORN-S2Makinesi belli değil']);
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', '2ORN-UE-2OP 10 · Freze']);
    fireEvent.click(within(b).getByRole('button', { name: /Satırlar ve sütunlar/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sütunlar: Bakım' }));
    await waitFor(() => expect(basliklar(tablo)).toContain('Sonraki bakım'));
  }, 30000);

  it('terminal iletisi tabloyu tazeler; art arda iletiler tek okumadır, ilgisiz ileti okutmaz', async () => {
    const { istekler } = await ac();
    const okuma = () => istekler.filter((i) => i.yol === '/arkon/uretim-panosu').length;
    const { Bus } = (await depoModulu()) as unknown as { Bus: { yerel(m: { type: string }): void } };
    const ilk = okuma();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => { Bus.yerel({ type: 'messages' }); await vi.advanceTimersByTimeAsync(12_000); });
    expect(okuma()).toBe(ilk);
    await act(async () => { for (let i = 0; i < 5; i++) Bus.yerel({ type: 'progress' }); await vi.advanceTimersByTimeAsync(12_000); });
    expect(okuma()).toBe(ilk + 1);
  }, 30000);
});
