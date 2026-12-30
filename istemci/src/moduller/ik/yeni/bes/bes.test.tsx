import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { IK_OKUYAN, ikAc } from '../test-ortak.tsx';
import type { BesCevabi } from './veri.ts';

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Uydurma örnek: ornekVeri'deki kişiler (emp_a, emp_b; emp_c işten ayrılmış).
const hareket = (id: number, personel: string, tur: string, tarih: string, ek: Record<string, unknown> = {}) =>
  ({ id, personel, tur, tarih, oran: null, sirket: null, aciklama: null, iptal: false, surum: 1, yazan: 'Deneme Yonetici', ...ek });
const BES = { hareketler: [
  hareket(1, 'emp_a', 'otomatik_katilim', '2020-01-06', { oran: 3 }),
  hareket(2, 'emp_b', 'otomatik_katilim', '2023-03-01', { oran: 3 }),
  hareket(3, 'emp_b', 'ayrilma', '2024-01-10'),
] } as BesCevabi;
const okumalar = { '/ik/bes': () => BES };

describe('BES takibi', () => {
  it('BES\'te olanları ve çıkanları tarihleriyle listeler, durumla süzer', async () => {
    ikAc('/ik/bes', { okumalar });
    expect(await screen.findByRole('heading', { name: 'BES' })).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'BES durumu' });
    expect(await within(tablo).findByText('Ayşe Örnek')).toBeTruthy();
    expect(within(tablo).getByText('Mehmet Deneme')).toBeTruthy();
    expect(within(tablo).getByText('10.01.2024')).toBeTruthy();
    expect(within(tablo).queryByText('Can Sınama')).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Durum' })).getByRole('button', { name: "BES'ten çıkanlar" }));
    expect(within(tablo).queryByText('Ayşe Örnek')).toBeNull();
    expect(within(tablo).getByText('Mehmet Deneme')).toBeTruthy();
  });

  it('yazma yetkisi olan hareket girer; gövdede zaman ve yazan yoktur', async () => {
    const { yazmalar } = ikAc('/ik/bes', { okumalar });
    fireEvent.click(await screen.findByRole('button', { name: 'BES hareketi gir' }));
    const form = await screen.findByRole('dialog', { name: 'BES hareketi gir' });
    fireEvent.change(within(form).getByLabelText(/Personel/), { target: { value: 'emp_b' } });
    fireEvent.change(within(form).getByLabelText(/Hareket/), { target: { value: 'gonullu_katilim' } });
    fireEvent.change(within(form).getByLabelText(/Tarih/), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yazmalar.map((y) => y.yol)).toContain('/ik/bes/hareket'); });
    expect(yazmalar.find((y) => y.yol === '/ik/bes/hareket')?.govde).toEqual({
      personel: 'emp_b', tur: 'gonullu_katilim', tarih: '2026-10-01', oran: 3, sirket: null, aciklama: null,
    });
  });

  const formAc = async (kisi: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'BES hareketi gir' }));
    const p = await screen.findByRole('dialog', { name: 'BES hareketi gir' });
    const yaz = (ad: RegExp, value: string) => { fireEvent.change(within(p).getByLabelText(ad), { target: { value } }); };
    yaz(/Personel/, kisi);
    return { p, yaz, kaydet: () => { fireEvent.click(within(p).getByRole('button', { name: /^Kaydet/ })); } };
  };

  it('çıkışa dönünce gizlenen şirketin hatası kaydı durdurmaz, değeri gitmez; eksikler birlikte yazar', async () => {
    const { yazmalar } = ikAc('/ik/bes', { okumalar });
    await screen.findByText('Ayşe Örnek');
    const f = await formAc('emp_b');
    f.yaz(/Hareket/, 'gonullu_katilim'); f.yaz(/Emeklilik şirketi/, 'x'.repeat(121)); f.yaz(/Katkı oranı/, '1.250'); f.kaydet();
    expect(within(f.p).getByText('En çok 120 karakter.')).toBeTruthy();
    expect(within(f.p).getByText('Oran 0 ile 100 arasında olmalı.')).toBeTruthy();
    f.yaz(/Personel/, 'emp_a');
    expect(within(f.p).getByText("Bugünkü durum: BES'te, giriş 06.01.2020")).toBeTruthy();
    f.yaz(/Hareket/, 'ayrilma'); f.yaz(/Tarih/, '2026-10-01'); f.kaydet();
    await vi.waitFor(() => { expect(yazmalar.find((y) => y.yol === '/ik/bes/hareket')?.govde).toEqual({ personel: 'emp_a', tur: 'ayrilma', tarih: '2026-10-01', oran: null, sirket: null, aciklama: null }); });
  });

  it('hareketler okunmadan durum söylenmez, hareket seçilmez, kayıt gitmez', async () => {
    const { yazmalar } = ikAc('/ik/bes', { okumalar });
    const asil = globalThis.fetch;
    let hata = false;
    vi.stubGlobal('fetch', (a: string, i?: RequestInit) => (a.endsWith('/ik/bes') ? hata ? Promise.resolve(new Response('{}', { status: 500 })) : new Promise(() => { /* asılı */ }) : asil(a, i)));
    for (const [h, ileti] of [[false, 'BES durumu okunuyor.'], [true, 'BES durumu okunamadı; sayfayı yenileyin.']] as const) {
      hata = h;
      if (h) { cleanup(); ikAc('/ik/bes', { okumalar }); const s = globalThis.fetch; vi.stubGlobal('fetch', (a: string, i?: RequestInit) => (a.endsWith('/ik/bes') ? Promise.resolve(new Response('{}', { status: 500 })) : s(a, i))); await screen.findByText('BES kayıtları alınamadı.'); }
      const f = await formAc('emp_a');
      expect(within(f.p).getByText(ileti)).toBeTruthy();
      expect(within(f.p).queryByText(/Hiç girmedi/)).toBeNull();
      expect((within(f.p).getByLabelText(/Hareket/) as HTMLSelectElement).disabled).toBe(true);
      f.kaydet();
    }
    expect(yazmalar).toEqual([]);
  });

  it('yazma yetkisi olmayan düğmeyi görmez', async () => {
    ikAc('/ik/bes', { kullanici: IK_OKUYAN, okumalar });
    expect(await screen.findByRole('table', { name: 'BES durumu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'BES hareketi gir' })).toBeNull();
  });
});
