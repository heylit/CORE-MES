import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { acikFormSinavi, baskaYerSinavi, baskasiYazarkenKaydet, cakismaSunucusu, type AcikForm } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { ikAc, ornekVeri } from './test-ortak.tsx';

// İK ayarları tek kayıttır; her ekran yalnız bir parçasını düzenler ama kaydın tamamını yazar.
beforeAll(async () => { await Promise.all([import('./IkYeni.tsx'), import('./bordro/index.tsx'), import('./isealim/index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DONEM = (ad: string, asgariBrut: number) => ({ id: 'd_ilk', ad, baslangic: '2020-01-01', params: { asgariBrut } });
const SETLER = (ilk: string, ikinci = 'İkinci set') => [
  { id: 'q-1', ad: ilk, kategori: 'Genel', odak: '', sorular: 'Neden bu iş?' },
  { id: 'q-2', ad: ikinci, kategori: 'Genel', odak: '', sorular: 'Vardiya uygun mu?' },
];
const AYARLAR = {
  cumartesiIsGunu: false, donemler: [DONEM('İlk dönem', 20000)], soruSetleri: SETLER('Tanışma'),
  maliyetPlani: { yil: 2027, zam1: 25, zam2: 10, acik: true, ekler: [] },
};

const kur = (adres: string, baskasi: Record<string, unknown>) => {
  const v: IkVeriCevabi = { ...ornekVeri(), ayarlar: { govde: AYARLAR, surum: 7 } };
  const yeni: IkVeriCevabi = { ...v, ayarlar: { govde: { ...AYARLAR, ...baskasi }, surum: 8 } };
  ikAc(adres, { veri: v });
  return cakismaSunucusu({
    oku: (y) => y === '/ik/veri', yeni, yaz: /\/ik\/ayarlar\/kaydet$/, yeniSurum: 8,
    cevap: () => ({ ayarlar: { govde: { ...AYARLAR, ...baskasi }, surum: 9 }, gecmis: [] }),
  });
};
const bas = (ad: string) => () => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const pencere = () => screen.getByRole('dialog');

interface Ekran extends Omit<AcikForm, 'ac'> { ad: string; adres: string; hazirla: () => Promise<void>; baskasi: Record<string, unknown>; baskaYer: Record<string, unknown> }
const EKRANLAR: Ekran[] = [
  {
    ad: 'İK ayarları', adres: '/ik/ayarlar', baskasi: { donemler: [DONEM('İlk dönem', 33000)] }, baskaYer: { cumartesiIsGunu: true, soruSetleri: SETLER('Başkasının seti') },
    hazirla: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Ücret, vergi ve SGK' })); await screen.findByRole('spinbutton', { name: /Brüt asgari ücret/ }); },
    yaz: () => { fireEvent.change(screen.getByRole('spinbutton', { name: /Brüt asgari ücret/ }), { target: { value: '21000' } }); },
    kaydet: bas('Ayarları kaydet'), gorur: () => { screen.getByDisplayValue('33000'); },
  },
  {
    ad: 'Parametre dönemlerinin adları', adres: '/ik/ayarlar', baskasi: { donemler: [DONEM('Başkasının adı', 20000)] }, baskaYer: { donemler: [DONEM('İlk dönem', 33000)] },
    hazirla: async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Ücret, vergi ve SGK' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Dönemleri yönet' }));
    },
    yaz: () => { fireEvent.change(within(pencere()).getByRole('textbox', { name: 'Dönem adı' }), { target: { value: 'Benim adım' } }); },
    kaydet: bas('Adları kaydet'), gorur: () => { screen.getByDisplayValue('Başkasının adı'); },
  },
  {
    ad: 'Soru seti', adres: '/ik/ise-alim', baskasi: { soruSetleri: SETLER('Başkasının seti') }, baskaYer: { cumartesiIsGunu: true, soruSetleri: SETLER('Tanışma', 'Başkasının ikinci seti') },
    hazirla: async () => {
      fireEvent.click(await screen.findByRole('tab', { name: 'Soru bankası' }));
      fireEvent.click(within((await screen.findByRole('heading', { name: 'Tanışma' })).closest('section')!).getByRole('button', { name: 'Düzenle' }));
    },
    yaz: () => { fireEvent.change(within(pencere()).getByRole('textbox', { name: 'Set adı' }), { target: { value: 'Benim setim' } }); },
    kaydet: () => { fireEvent.click(within(pencere()).getByRole('button', { name: 'Kaydet' })); }, gorur: () => { within(pencere()).getByDisplayValue('Başkasının seti'); },
  },
  {
    ad: 'Maliyet planı', adres: '/ik/maliyet-plani', baskasi: { maliyetPlani: { ...AYARLAR.maliyetPlani, zam1: 44 } }, baskaYer: { cumartesiIsGunu: true },
    hazirla: async () => { await screen.findByRole('spinbutton', { name: 'Ocak zammı (%)' }); },
    yaz: () => { fireEvent.change(screen.getByRole('spinbutton', { name: 'Temmuz zammı (%)' }), { target: { value: '15' } }); },
    kaydet: bas('Senaryoyu kaydet'), gorur: () => { screen.getByDisplayValue('44'); },
  },
];

for (const { ad, adres, hazirla, baskasi, baskaYer, ...f } of EKRANLAR) {
  acikFormSinavi(ad, { ...f, ac: async () => { const d = kur(adres, baskasi); await hazirla(); return d; } });
  baskaYerSinavi(ad, { ...f, ac: async () => { const d = kur(adres, baskaYer); await hazirla(); return d; } });
}

it('İK ayarlarında "Kaydı yenile" yalnız başkasının değiştirdiği değeri bırakır; öteki yazılan durur ve kaydedilir', async () => {
  const f = EKRANLAR[0]!;
  const d = kur(f.adres, f.baskasi);
  await f.hazirla();
  f.yaz();
  const oteki = screen.getAllByRole('spinbutton').find((x) => !(x.getAttribute('aria-label') ?? (x as HTMLInputElement).labels?.[0]?.textContent ?? '').includes('Brüt asgari ücret'))!;
  fireEvent.change(oteki, { target: { value: '77' } });
  await baskasiYazarkenKaydet('arkada yenilendi', d, f.kaydet);
  fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
  screen.getByDisplayValue('33000');
  screen.getByDisplayValue('77');
  screen.getByText('1 kaydedilmemiş değişiklik');
  f.kaydet();
  await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
});
