import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { aramaliSec, json, sunucuKur, yeniEmirAc, YONETICI } from '../test-ortak.tsx';

// 3657: yeni emir formunda miktar (kalan adet) ve teslim (satır termini) sipariş satırından önerilir; değiştirilebilir. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const satir = (id: number, no: number, adet: string, acik: string, termin: string) => ({ id, siparisNo: 'ORN-S-0042', satirNo: no, adet, acikEmirAdedi: acik, termin });
const secenek = (satirlar: ReturnType<typeof satir>[]) => ({ projeZorunlu: true, rotasizAcik: true, projeler: [{ id: 7, kod: 'ORN-P-0007', ad: 'ORN proje', satirlar }] });

async function formAc(cevap: unknown) {
  sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, cevap) } });
  yeniEmirAc('11', undefined, null);
  return screen.findByRole('dialog', { name: 'Yeni üretim emri' });
}

describe('emir önerisi (3657)', () => {
  it('tek aday satırda miktar kalan adet, teslim satır termini gelir; elle değişince öneri ezmez', async () => {
    const form = await formAc(secenek([satir(1, 1, '500', '180', '2030-12-18')]));
    await waitFor(() => { expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('320'); });
    expect((within(form).getByLabelText('Teslim *') as HTMLInputElement).value).toBe('2030-12-18');
    expect(within(form).getByText(/kalan 320 \(satır 500, açık emirlerde 180\)/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Teslim *'), { target: { value: '2030-12-30' } });
    expect(within(form).getByText(/bağsız açılır/)).toBeTruthy();
    expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('320');
  });

  // 4283: öneri kartları ve "Seçmeden devam" kalktı; proje ve satır formda seçilir, öneri seçilen satırdan gelir.
  it('birden çok satırda satır seçilene kadar öneri yok; satır seçilince dolar; öneri kartları yok', async () => {
    const form = await formAc(secenek([satir(1, 1, '500', '180', '2030-12-18'), satir(2, 2, '200', '0', '2031-01-08')]));
    const miktar = () => (within(form).getByLabelText('Miktar *') as HTMLInputElement).value;
    await within(form).findByRole('button', { name: 'Sipariş satırı' });
    expect(within(form).queryByText('Seçmeden devam')).toBeNull();
    expect(within(form).queryByText(/Öneri kaynağı/)).toBeNull();
    expect(within(form).queryAllByRole('radio')).toEqual([]);
    expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toContain('ORN-P-0007');
    expect(miktar()).toBe('');
    await aramaliSec(form, 'Sipariş satırı', 'Satır 1 · kalan 320 · 18.12.2030');
    await waitFor(() => { expect(miktar()).toBe('320'); });
    await aramaliSec(form, 'Sipariş satırı', 'Satır 2');
    await waitFor(() => { expect(miktar()).toBe('200'); });
    expect((within(form).getByLabelText('Teslim *') as HTMLInputElement).value).toBe('2031-01-08');
    // Önerinin nereden geldiği alanın altında ve özette yazar.
    expect(within(form).getByText('Siparişten: kalan 200 (satır 200, açık emirlerde 0)')).toBeTruthy();
    expect(within(form).getByText('Siparişten: satır termini 08.01.2031')).toBeTruthy();
    expect(within(form).getAllByText('siparişten')).toHaveLength(2);
  });

  it('proje ya da satır seçilmeden emir açılmaz; hata alanın altında, imleç orada', async () => {
    const iki = { projeZorunlu: true, rotasizAcik: true, projeler: [
      { id: 7, kod: 'ORN-P-0007', ad: 'ORN proje', satirlar: [satir(1, 1, '500', '0', '2030-12-18'), satir(2, 2, '200', '0', '2031-01-08')] },
      { id: 8, kod: 'ORN-P-0008', ad: 'ORN proje iki', satirlar: [satir(3, 1, '50', '0', '2031-02-01')] },
    ] };
    const istekler = sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, iki) } });
    yeniEmirAc();
    const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    await within(form).findByRole('button', { name: 'Proje' });
    const olustur = within(form).getByRole('button', { name: /^Emri oluştur/ });
    await waitFor(() => { expect(olustur.textContent).toBe('Emri oluştur (1 eksik)'); });
    fireEvent.click(olustur);
    const secici = (ad: string) => within(form).getByRole('button', { name: ad });
    expect(within(form).getByText('Proje seçin.')).toBeTruthy();
    expect(secici('Proje').getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => { expect(document.activeElement).toBe(secici('Proje')); });
    await aramaliSec(form, 'Proje', 'ORN-P-0007');
    fireEvent.click(olustur);
    expect(within(form).queryByText('Proje seçin.')).toBeNull();
    expect(within(form).getByText('Sipariş satırını seçin.')).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(secici('Sipariş satırı')); });
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
  });

  // 5463: siparişi olmayan projede öneri yoktur; elle yazılan kalır, önceki projenin önerisi kalmaz.
  it('satırsız projeye geçince elle yazılan miktar ve teslim kalır, öneriden gelen silinir; siparişliye geçince öneri gelir', async () => {
    const form = await formAc({ projeZorunlu: true, rotasizAcik: true, projeler: [
      { id: 7, kod: 'ORN-P-0007', ad: 'ORN proje', satirlar: [satir(1, 1, '12', '0', '2030-12-18')] },
      { id: 8, kod: 'ORN-P-0008', ad: 'ORN siparişsiz', satirlar: [] },
    ] });
    const deger = (ad: string) => (within(form).getByLabelText(ad) as HTMLInputElement).value;
    await within(form).findByRole('button', { name: 'Proje' });
    const ilkTeslim = deger('Teslim *');
    await aramaliSec(form, 'Proje', 'ORN-P-0007');
    await waitFor(() => { expect([deger('Miktar *'), deger('Teslim *')]).toEqual(['12', '2030-12-18']); });
    await aramaliSec(form, 'Proje', 'ORN-P-0008');
    await waitFor(() => { expect([deger('Miktar *'), deger('Teslim *')]).toEqual(['', ilkTeslim]); });
    await aramaliSec(form, 'Proje', 'ORN-P-0007');
    await waitFor(() => { expect(deger('Miktar *')).toBe('12'); });
    fireEvent.change(within(form).getByLabelText('Miktar *'), { target: { value: '7' } });
    fireEvent.change(within(form).getByLabelText('Teslim *'), { target: { value: '2030-12-30' } });
    await aramaliSec(form, 'Proje', 'ORN-P-0008');
    expect([deger('Miktar *'), deger('Teslim *')]).toEqual(['7', '2030-12-30']);
    await aramaliSec(form, 'Proje', 'ORN-P-0007');
    await waitFor(() => { expect([deger('Miktar *'), deger('Teslim *')]).toEqual(['12', '2030-12-18']); });
  });

  it('aday yoksa miktar boş kalır (4924)', async () => {
    const form = await formAc({ projeZorunlu: false, rotasizAcik: true, projeler: [] });
    await waitFor(() => { expect(within(form).getByLabelText('Miktar *')).toBeTruthy(); });
    expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('');
  });
});
