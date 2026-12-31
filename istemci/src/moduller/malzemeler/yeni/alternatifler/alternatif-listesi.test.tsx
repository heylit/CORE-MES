import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AlternatifListesiCevabi, AlternatifTanimlariCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { OKUYAN, YONETICI, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';
import { kabulParcalari } from './AlternatifListesi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4629: İkame ve alternatifler sayfası iki sekme; Alternatifler tek listesi (ORN- örnek veri).
const ADRES = '/malzemeler/alternatifler';
const TANIMLAR: AlternatifTanimlariCevabi = { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] };
const n = (nitelik: 'kalite' | 'durum' | 'd', degerler: string[] | null, kip: 'birebir' | 'aralik' | null = null, alt: number | null = null, ust: number | null = null) =>
  ({ nitelik, kip, degerler, alt, ust, payAlt: null, payUst: null });
const LISTE: AlternatifListesiCevabi = {
  alternatifler: [
    {
      anahtar: 'set-1', setId: 1, ortakKartId: null, ad: 'ORN 6082/6061', tur: 'tam', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], uyanSayisi: 3,
      nitelikler: [n('kalite', ['6082', '6061']), n('durum', ['T6', 'T651']), n('d', null, 'aralik', 42, 48)],
      malzemeler: [{ no: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk C45 Ø50', aktif: true }],
    },
    {
      anahtar: 'ortak-5', setId: null, ortakKartId: 5, ad: 'ORN ortak', tur: 'sartli', kullanimYerleri: ['uretim'], uyanSayisi: 4,
      nitelikler: [n('kalite', ['7075']), n('d', null, 'birebir')],
      malzemeler: [{ no: 7, kod: 'ORN-HM-0700', ad: null, aktif: true }, { no: 8, kod: 'ORN-HM-0800', ad: null, aktif: false }],
    },
  ],
};
const yollar = { 'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/liste': () => json(200, LISTE),
  'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, { kartlar: [] }) };

describe('İkame ve alternatifler listesi (4629)', () => {
  test('kabul metni: liste değerleri, aynı ölçü ve aralık', () => {
    expect(kabulParcalari(LISTE.alternatifler[0]!.nitelikler)).toEqual([
      { ad: 'Kalite', deger: '6082, 6061' }, { ad: 'Durum', deger: 'T6, T651' }, { ad: 'Çap', deger: '42 – 48 mm' },
    ]);
    expect(kabulParcalari([n('d', null, 'birebir')])).toEqual([{ ad: 'Çap', deger: 'aynı' }]);
  });

  test('açılışta Alternatifler sekmesi: satırlar kabul edilenle, ortak kart malzeme sayısıyla, pasif kart işaretli; arama süzer', async () => {
    sunucuKur(OKUYAN, yollar);
    yeniEkranAc(ADRES);
    expect(await screen.findByRole('tab', { name: /Alternatifler/, selected: true })).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'Alternatifler' });
    expect(within(tablo).getByText('42 – 48 mm')).toBeTruthy();
    expect(within(tablo).getByText('2 malzeme')).toBeTruthy();
    expect(within(tablo).getByText('Pasif kart var')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Alternatif ara' }), { target: { value: '7075' } });
    await waitFor(() => expect(within(tablo).queryByText('42 – 48 mm')).toBeNull());
    expect(within(tablo).getByText('2 malzeme')).toBeTruthy();
  });

  test('boş liste: ekleme yolunu söyleyen mesaj; uyan kartı olmayan satır soluk "uyan yok"', async () => {
    sunucuKur(YONETICI, { ...yollar, 'GET /malzeme-alternatifleri/liste': () => json(200, { alternatifler: [] }) });
    yeniEkranAc(ADRES);
    expect(await screen.findByText(/Henüz alternatif yok\. Alternatif ekle ile/)).toBeTruthy();
    cleanup();
    sunucuKur(OKUYAN, { ...yollar, 'GET /malzeme-alternatifleri/liste': () => json(200, { alternatifler: [] }) });
    yeniEkranAc(ADRES);
    expect(await screen.findByText('Henüz alternatif yok.')).toBeTruthy();
    cleanup();
    const bos = { alternatifler: [{ ...LISTE.alternatifler[0]!, uyanSayisi: 0 }] };
    sunucuKur(OKUYAN, { ...yollar, 'GET /malzeme-alternatifleri/liste': () => json(200, bos) });
    yeniEkranAc(ADRES);
    expect(await screen.findByText('0 · uyan yok')).toBeTruthy();
  });

  test('malzemenin kendi satırı malzeme sayfasının Teknik ve alternatifler sekmesini, ortak kart Genel kurallar > Ortak kartlar görünümünü açar', async () => {
    sunucuKur(OKUYAN, yollar);
    yeniEkranAc(ADRES);
    fireEvent.click(await screen.findByText('2 malzeme'));
    expect(await screen.findByRole('tab', { name: /Ortak kartlar/, selected: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Alternatifler/ }));
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/mornek1'));
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=teknik');
  });
});
