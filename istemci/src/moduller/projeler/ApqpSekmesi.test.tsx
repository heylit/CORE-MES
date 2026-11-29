import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Proje, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { ApqpCevabi, Teslimat } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ProjeAyrinti } from './ProjeAyrinti.tsx';

const KALITE: Kullanici = { id: 4, ad: 'ORN- Kalite', islemler: ['sayfa.projeler', 'projeler.apqp-yaz', 'projeler.apqp-kapi'] };
const PLANLAMA: Kullanici = { id: 3, ad: 'ORN- Planlama', islemler: ['sayfa.projeler', 'projeler.yaz', 'projeler.apqp-yaz'] };
const OKUR: Kullanici = { id: 2, ad: 'ORN- Okur', islemler: ['sayfa.projeler'] };

const PROJE: Proje = {
  id: 1, kod: 'ORN.APQP', ad: 'ORN- APQP projesi', durum: 'aktif', firmaId: null, firmaAd: null, firmaKodu: null, siparisId: 9, baslangic: null, bitis: null,
  bitisBagli: false, aciklama: null, olusturma: '2026-11-29T09:00:00+03:00', guncelleme: null, surum: 1, statu: null, ilerleme: null,
};
const YONETIM: ProjeYonetimiCevabi = { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler: [], ilerleme: null, statuler: [], serbestStatu: false, gizliGorevVar: false };
const t = (anahtar: string, faz: number, ad: string, durum: Teslimat['durum'], ek: Partial<Teslimat> = {}): Teslimat => ({
  anahtar, faz, ad, ppapOge: null, kaynak: 'elle', durum, ozet: null, yol: null, yolAdi: null, ...ek,
});
const apqp = (ek: Partial<ApqpCevabi> = {}): ApqpCevabi => ({
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: 'ORN- Kalite', acilis: '2026-11-29T09:00:00+03:00', surum: 4 },
  kapilar: [{
    id: 1, faz: 1, karar: 'gec', aciklama: null, kararVerenAd: 'ORN- Müdür', kararAn: '2026-11-29T10:00:00+03:00', sartlar: [],
    yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  }],
  ogeler: Array.from({ length: 18 }, (_, i) => ({ oge: i + 1, durum: null, aciklama: null, guncelleyenAd: null, guncelleme: null })),
  parcalar: [{ no: 5, kod: 'ORN-P-001', ad: 'ORN- flanş', parcaRevizyonu: 'C', rotaRevizyonu: 'B' }],
  teslimatlar: [
    t('siparis', 1, 'Müşteri siparişi', 'tamam', { kaynak: 'proje' }),
    t('ppap-1', 2, 'Tasarım kayıtları (teknik resim)', 'tamam', { ppapOge: 1, kaynak: 'proses', ozet: 'Rev C alındı', yol: '/kalite-merkezi/parcalar', yolAdi: 'Çizimi aç' }),
    t('ppap-3', 2, 'Müşteri mühendislik onayı', null, { ppapOge: 3 }),
  ],
  acikKapiTaslari: [2],
  ...ek,
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici, kayit: ApqpCevabi) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/1') return json(200, PROJE);
    if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/projeler/1/apqp') return json(200, kayit);
    if (yontem === 'GET' && yol === '/projeler/sorumlu-secenekleri') return json(200, { kisiler: [{ id: 7, ad: 'ORN- Proses' }] });
    if (yontem === 'POST' && yol.startsWith('/projeler/1/apqp')) return json(200, kayit);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/projeler/1']}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="/projeler/:id" element={<ProjeAyrinti />} /></Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('APQP sekmesi (3845 dilim 2)', () => {
  it('APQP açılmamış projede sekme yok; yazan "APQP aç" ile seviye seçmeden açamaz, seçince gider', async () => {
    const cagrilar = sunucuKur(PLANLAMA, { apqp: null, kapilar: [], ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [] });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'APQP aç' }));
    expect(screen.queryByRole('tab', { name: /APQP/ })).toBeNull();
    const pencere = await screen.findByRole('dialog');
    const dugme = within(pencere).getByRole('button', { name: 'APQP aç' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/PPAP sunum seviyesi/), { target: { value: '3' } });
    fireEvent.click(dugme);
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/apqp/ac', govde: { seviye: 3 } });
  });

  it('kapı yetkisi olan açık maddede "Geç" göremez, şartlı geçişte madde başına sorumlu ve son gün gider', async () => {
    const cagrilar = sunucuKur(KALITE, apqp());
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText(/ORN-P-001 · Çizim Rev C · Rota Rev B/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Çizimi aç' })).toBeTruthy();
    expect(screen.getByText('1 açık madde')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ver' }));
    const pencere = await screen.findByRole('dialog');
    const karar = within(pencere).getByLabelText(/^Karar/);
    expect(within(karar).queryByRole('option', { name: 'Geç' })).toBeNull();
    fireEvent.change(karar, { target: { value: 'sartli' } });
    fireEvent.change(within(pencere).getByLabelText(/Açıklama/), { target: { value: 'ORN- müşteri onayı yolda' } });
    await within(pencere).findByRole('option', { name: 'ORN- Proses' });
    fireEvent.change(within(pencere).getByLabelText(/Sorumlu/), { target: { value: '7' } });
    fireEvent.change(within(pencere).getByLabelText(/Son gün/), { target: { value: '2026-12-15' } });
    expect(within(pencere).getByText(/Kapı 2 taşı kapanır ve Faz 3 başlar; 1 açık madde/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({
      yol: '/projeler/1/apqp/kapilar/2/karar',
      govde: { karar: 'sartli', aciklama: 'ORN- müşteri onayı yolda', surum: 4, sartlar: [{ metin: 'Müşteri mühendislik onayı', sorumluKisiId: 7, sonGun: '2026-12-15' }] },
    });
  });

  it('okuyan kapı düğmesi ve öğe seçimi görmez; kapının kimde olduğu yazar; bilinmeyen durum "—"', async () => {
    sunucuKur(OKUR, apqp());
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText("Karar Müdür ya da Kalite'de")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karar ver' })).toBeNull();
    expect(screen.queryByLabelText(/durumu$/)).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'APQP aç' })).toBeNull();
  });
});
