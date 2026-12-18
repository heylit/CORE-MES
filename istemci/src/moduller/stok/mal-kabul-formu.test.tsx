import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatirlariCevabi, KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';
import type * as BelgeMerkezi from '../belge-merkezi/disari.ts';

const yukle = vi.hoisted(() => ({ sonuc: 'basarili' as 'basarili' | 'hata', cagri: 0 }));
vi.mock('../belge-merkezi/disari.ts', async (asil) => {
  const m = await asil<typeof BelgeMerkezi>();
  return {
    ...m,
    dosyaYukle: async () => {
      yukle.cagri += 1;
      if (yukle.sonuc === 'hata') throw new m.DosyaHatasi('ORN dosya reddedildi.');
      return 'ozet-orn-1';
    },
  };
});

// 4094: Yeni mal kabul formu ortak form düzeninde (4088): numaralı bölümler, zorunlu notu kart başlığında, "Kalem N" başlıkları,
// sertifika dosyası için Türkçe düğme. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); yukle.sonuc = 'basarili'; yukle.cagri = 0; });

function kur() {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  return sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
  });
}
const bolumler = (form: HTMLElement) => [...form.querySelectorAll('section.tc-fbolum')].map((b) => b.querySelector('h3')!.textContent);

describe('4094 mal kabul formu ortak düzende', () => {
  it('4601: bölümler İrsaliye ve Kalemler; satın almada Kalemler arama kutusuyla başlar, kalem yoktur, Kabul et pasiftir; zorunlu notu kart başlığında', async () => {
    kur();
    ac('/stok/mal-kabul');
    const tur = await screen.findByLabelText('Tür');
    const form = tur.closest('form')!;
    expect(bolumler(form)).toEqual(['İrsaliye', 'Kalemler']);
    const belge = within(form).getByRole('region', { name: 'İrsaliye' });
    expect(within(belge).getByLabelText('İrsaliye no')).toBeTruthy();
    expect(within(belge).getByLabelText('İrsaliye tarihi')).toBeTruthy();
    const kalemler = within(form).getByRole('region', { name: 'Kalemler' });
    expect(within(kalemler).getByLabelText('Sipariş ya da malzeme ara')).toBeTruthy();
    expect(kalemler.querySelectorAll('legend')).toHaveLength(0);
    expect(within(kalemler).queryByRole('button', { name: 'Kalem ekle' })).toBeNull();
    expect((within(form).getByRole('button', { name: 'Kabul et' }) as HTMLButtonElement).disabled).toBe(true);
    const kart = form.closest('.tc-kart')!;
    expect(kart.querySelector('.tc-fzorunlu-not')).toBeTruthy();
    expect(form.querySelector('.tc-fzorunlu-not')).toBeNull();
    fireEvent.change(tur, { target: { value: 'diger' } });
    expect(within(kalemler).queryByLabelText('Sipariş ya da malzeme ara')).toBeNull();
    await waitFor(() => expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']));
  });

  it('siparişsiz türde kalemler "Kalem N" başlıklı; Kalem ekle ikinciyi açar, kaldırma düğmesi kalemi adıyla anar', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    await waitFor(() => expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']));
    fireEvent.click(within(kalemler).getByRole('button', { name: 'Kalem ekle' }));
    expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1', 'Kalem 2']);
    fireEvent.click(within(kalemler).getByRole('button', { name: 'Kalem 1: kaldır' }));
    expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']);
  });

  it('sertifika dosyası tarayıcı kutusu değil: etiketli Türkçe "Dosya seç" düğmesi, dosya girdisi gizli', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    const girdi = await within(kalemler).findByLabelText<HTMLInputElement>('Sertifika dosyası');
    expect(girdi.type).toBe('file');
    expect(girdi.hidden).toBe(true);
    const alan = girdi.closest('.tc-alan') as HTMLElement;
    expect(within(alan).getByText('Sertifika dosyası')).toBeTruthy();
    expect(within(alan).getByRole('button', { name: 'Dosya seç' })).toBeTruthy();
  });
  it('Dosya seç gizli girdiyi açar; seçilen dosya yüklenir, düğme "Değiştir" olur; yükleme hatası alanın altında', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    const girdi = await within(kalemler).findByLabelText<HTMLInputElement>('Sertifika dosyası');
    const alan = girdi.closest('.tc-alan') as HTMLElement;
    const tik = vi.spyOn(girdi, 'click').mockImplementation(() => undefined);
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosya seç' }));
    expect(tik).toHaveBeenCalledTimes(1);
    const dosya = new File(['ORN'], 'orn-sertifika.pdf', { type: 'application/pdf' });
    // jsdom'un File'ında arrayBuffer yok.
    Object.defineProperty(dosya, 'arrayBuffer', { value: async () => new ArrayBuffer(3) });
    fireEvent.change(girdi, { target: { files: [dosya] } });
    expect(await within(alan).findByRole('button', { name: 'Değiştir' })).toBeTruthy();
    expect(yukle.cagri).toBe(1);
    expect(within(alan).getByText(/orn-sertifika\.pdf yüklendi/)).toBeTruthy();
    yukle.sonuc = 'hata';
    fireEvent.change(girdi, { target: { files: [dosya] } });
    const hata = await within(alan).findByRole('alert');
    expect(hata.textContent).toBe('ORN dosya reddedildi.');
    await waitFor(() => expect(alan.classList.contains('tc-alan-hatali')).toBe(true));
  });
});
