import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { KmKaliteBilgisiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { KaliteBilgileri } from './KaliteBilgileri.tsx';
import { KALITE_FIRMA_PARCALARI } from './parcalar.ts';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const DOLU: KmKaliteBilgisiCevabi = {
  bilgi: {
    kritiklik: 'Kritik', yetkiliDistributor: 'Evet', sertifikalar: ['ISO 9001', 'ORN-SERT'], sertifikaBitisi: '2027-03-01', sonDenetim: null,
    kaliteIrtibati: 'ORN irtibat', flowDownNotu: null, kaynak: 'gecis', kisiId: 3, kisiAdi: 'Deneme Kalite', zaman: '2026-12-16T10:00:00+03:00', surum: 4,
  },
  eskiKayitlar: [{ kimlik: 's1', ad: 'ORN-TED-9' }],
  yazabilir: true,
};

function kur(cevap: KmKaliteBilgisiCevabi, islemler: string[] = []) {
  const gonderilen: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (secenek?.method === 'POST' && yol === '/kalite-merkezi/firmalar/7/kalite-bilgisi/kaydet') {
      const g = JSON.parse(String(secenek.body)) as Record<string, unknown>;
      gonderilen.push(g);
      return json(200, { ...cevap, bilgi: { ...DOLU.bilgi!, kritiklik: g.kritiklik, surum: 5 } });
    }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Deneme', islemler } });
    if (yol === '/kalite-merkezi/firmalar/7/kalite-bilgisi') return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Yok' });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><KaliteBilgileri firmaId={7} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return gonderilen;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Firma kartı Kalite bilgileri (4524 D3)', () => {
  it('kalite bilgisi, kaynak ve Kalite Merkezi kaydı görünür; boş alan "—"', async () => {
    kur(DOLU);
    expect(await screen.findByText('Kritik')).toBeTruthy();
    expect(screen.getByText('ISO 9001, ORN-SERT')).toBeTruthy();
    expect(screen.getByText(/eski Kalite kaydından/)).toBeTruthy();
    expect(screen.getByText(/Kalite Merkezi kaydı: ORN-TED-9/)).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('Kalite Merkezi kaydına bağlantı yalnız o sayfayı açabilen kişide (4877 D5)', async () => {
    kur(DOLU, ['sayfa.kalite-merkezi']);
    expect((await screen.findByRole('link', { name: 'ORN-TED-9' })).getAttribute('href')).toBe('/kalite-merkezi/tedarikciler?ac=s1');
    cleanup();
    kur(DOLU);
    expect(await screen.findByText(/ORN-TED-9/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('düzenle: değişen alan ve okunan sürüm gider; bilinmeyen sertifika seçenekte kalır', async () => {
    const gonderilen = kur(DOLU);
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByLabelText('ORN-SERT')).toHaveProperty('checked', true);
    fireEvent.change(within(pencere).getByLabelText('Kritiklik'), { target: { value: 'Standart' } });
    fireEvent.click(within(pencere).getByLabelText('AS9100'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ kritiklik: 'Standart', sertifikalar: ['ISO 9001', 'ORN-SERT', 'AS9100'], sonDenetim: null, surum: 4 });
  });

  it('kayıt yoksa ilk giriş sürümsüz; yazamayan düğme görmez', async () => {
    const gonderilen = kur({ bilgi: null, eskiKayitlar: [], yazabilir: true });
    fireEvent.click(await screen.findByRole('button', { name: /Kalite bilgisi gir/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ kritiklik: null, sertifikalar: [], surum: null });
    cleanup();
    kur({ ...DOLU, yazabilir: false });
    await screen.findByText('Kritik');
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  acikFormSinavi('kalite bilgisi formu', {
    ac: async () => {
      kur(DOLU);
      const yeni = { ...DOLU, bilgi: { ...DOLU.bilgi!, kaliteIrtibati: 'ORN başka irtibat', surum: 5 } };
      const d = cakismaSunucusu({ oku: (y) => y === '/kalite-merkezi/firmalar/7/kalite-bilgisi', yeni, yaz: /\/kalite-bilgisi\/kaydet$/, yeniSurum: 5 });
      fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
      await screen.findByRole('dialog');
      return d;
    },
    yaz: () => { fireEvent.change(screen.getByLabelText('Kritiklik'), { target: { value: 'Standart' } }); },
    kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); },
    gorur: () => { expect(screen.getByLabelText<HTMLInputElement>('Kalite irtibatı').value).toBe('ORN başka irtibat'); },
  });

  it('sekme yalnız Kalite Merkezi okuyana ve tedarikçi/iki yönlü firmaya', () => {
    const s = KALITE_FIRMA_PARCALARI.sekmeler![0]!;
    expect(s.turler).toEqual(['tedarikci', 'ikisi']);
    expect(s.gorur(['kalite-merkezi.oku'])).toBe(true);
    expect(s.gorur(['musteri-tedarikci.oku', 'kalite-merkezi.tedarikci-gor'])).toBe(false);
  });
});
