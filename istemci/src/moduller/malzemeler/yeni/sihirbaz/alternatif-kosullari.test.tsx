import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { AlternatifSeti, KartAlternatifleriCevabi, SetOnizlemeCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import { YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import { alternatifEksigi, type AlternatifBag } from './alternatif.tsx';
import { BOS_KOSUL, kosulDurumu, kosulEksigi, kosulOzeti, kosulYazimi } from './kosullar.tsx';

// 4280 D3 (M1 a, M2 b): sihirbazın Koşullar adımı ve müşteri onayı (ORN- örnek veri; ana kart mornek1).
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ac = (adres: string, state?: unknown) => render(
  <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici>
    <MemoryRouter initialEntries={[{ pathname: '/malzemeler/yeni', search: adres, state }]}>
      <Routes>
        {rotalar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}
        <Route path="*" element={<p>Başka sayfa</p>} />
      </Routes>
    </MemoryRouter>
  </BildirimSaglayici></QueryClientProvider>,
);
const bos = { degerler: null, alt: null, ust: null, payAlt: null, payUst: null };
const ONIZLEME: SetOnizlemeCevabi = { uyanSayisi: 0, sartli: false, hesap: '2026-12-08T07:00:00Z', uyanlar: [], yakinlar: [] };
const KOSULSUZ = { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null };
const SET: AlternatifSeti = {
  id: 7, ad: 'ORN Koşullu', tur: 'sartli', sira: 0, kullanimYerleri: ['talep'], notu: null, genisOnay: false, ortakKart: null, surum: 3,
  uyanSayisi: 0, uyanlar: [], guncelleme: '2026-12-08T07:00:00Z', nitelikler: [{ nitelik: 'kalite', kip: 'birebir', ...bos }],
  kosul: { kosullar: [{ tur: 'musteri', mamulNo: null, firmaId: 31, operasyon: null, ad: 'ORN Musteri A' }], ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null },
  onaylar: [{
    id: 5, setId: 7, firmaId: 31, firmaAd: 'ORN Musteri A', mamulNo: null, mamulKod: null, onayNo: 'ORN-ONAY-0012', baslangic: '2026-12-01', bitis: null,
    miktarSiniri: 500, ozet: 'ORN Koşullu: kalite aynı', ozetDegisti: true, iptalZamani: null, surum: 1,
  }],
};
const yollar = (setler: AlternatifSeti[] = []) => ({
  'GET /malzeme-alternatifleri/kart/1': () => json(200, { siniri: [], esdegerler: [], setler, secili: [], genisEsik: 50, hesap: '2026-12-08T07:00:00Z' } satisfies KartAlternatifleriCevabi),
  'GET /malzeme-alternatifleri/kart/1/set-onizleme': () => json(200, ONIZLEME),
  'GET /malzeme-alternatifleri/kosul-secenekleri': () => json(200, { musteriler: [{ id: 31, ad: 'ORN Musteri A', kod: 'ORN-M1' }], operasyonlar: ['Kaba tornalama', 'Taşlama'] }),
  'POST /malzeme-alternatifleri/setler/kaydet': () => json(200, { id: 8, tur: 'sartli', uyanSayisi: 0 }),
  'POST /malzeme-alternatifleri/setler/7/onay-ekle': () => json(200, { id: 6 }),
  'POST /malzeme-alternatifleri/onaylar/5/iptal': () => json(200, { tamam: true }),
});
const sihirbaz = () => screen.getByRole('navigation', { name: 'Sihirbaz' });
const ileri = () => { fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'İleri' })); };
const kipSec = (alan: string, kip: string) => {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: `${alan} kipi` })).getByRole('radio', { name: kip }));
};

describe('Alternatif koşulları (saf)', () => {
  test('okunan koşul sihirbaz durumuna ve geri yazıma döner; Hepsinde seçilen tür yazılmaz', () => {
    const okuma = {
      kosullar: [
        { tur: 'mamul' as const, mamulNo: 9, firmaId: null, operasyon: null, ad: 'ORN-MM-0009' },
        { tur: 'musteri' as const, mamulNo: null, firmaId: 31, operasyon: null, ad: 'ORN Musteri A' },
        { tur: 'operasyon' as const, mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama', ad: 'Kaba tornalama' },
      ],
      ekIslem: 'ORN ek', onayGerekir: true, bitis: '2027-01-31', miktarSiniri: 500,
    };
    const d = kosulDurumu(okuma);
    expect(d).toMatchObject({ mamulKip: 'bunlar', musteriKip: 'bunlar', adimKip: 'bunlar', sureKip: 'sinirli', miktar: '500' });
    expect(kosulYazimi(d)).toEqual({ ...okuma, kosullar: okuma.kosullar.map(({ ad: _ad, ...k }) => k) });
    expect(kosulYazimi({ ...d, musteriKip: 'hepsi', sureKip: 'suresiz' })).toMatchObject({ bitis: null, miktarSiniri: null });
    expect(kosulYazimi({ ...d, musteriKip: 'hepsi' }).kosullar.map((k) => k.tur)).toEqual(['mamul', 'operasyon']);
    expect(kosulYazimi({ ...BOS_KOSUL, ekIslem: '  ' })).toEqual({ kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null });
    expect(kosulDurumu(KOSULSUZ)).toEqual(BOS_KOSUL);
    expect(kosulOzeti(d)).toEqual(['yalnız ORN-MM-0009', 'müşteri ORN Musteri A', 'adım Kaba tornalama', 'ek işlem: ORN ek', 'müşteri onayıyla', '31.01.2027 tarihine kadar', 'en çok 500 kg']);
  });

  test('boş "Yalnız bunlarda", sınırsız "sınırlı" ve sıfır miktar ileri geçmez', () => {
    expect(kosulEksigi({ ...BOS_KOSUL, musteriKip: 'bunlar' })).toBe('Yalnız bunlarda seçilen müşteri listesi boş.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli' })).toBe('Sınırlı geçerlilikte bitiş tarihi ya da toplam miktar girin.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli', miktar: '0' })).toBe('Toplam miktar sıfırdan büyük bir sayı olmalı.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli', bitis: '2027-01-31' })).toBeNull();
    const bag: AlternatifBag = {
      anaKimlik: 'mornek1', anaKod: 'ORN-HM-0001', anaNo: 1, ad: '', tur: 'tam', yerler: ['talep'],
      kipler: { kalite: { kip: 'ayni', degerler: [], alt: '', ust: '' } }, kosul: { ...BOS_KOSUL, adimKip: 'bunlar' },
    };
    expect(alternatifEksigi(bag)).toBe('Yalnız bu adımlarda seçilen üretim adımı listesi boş.');
    expect(alternatifEksigi({ ...bag, kosul: undefined })).toBeNull();
  });
});

describe('Alternatif koşulları: sihirbaz (4280 D3)', () => {
  test('yeni alternatifte müşteri ve üretim adımı seçilir, onay kayıttan sonra istenir; Özet koşulu gösterir; kayıt koşulu gönderir', async () => {
    const istekler = sunucuKur(YONETICI, yollar());
    ac('?alternatif=mornek1');
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    for (let i = 0; i < 4; i += 1) ileri();
    expect(await screen.findByRole('heading', { name: 'Koşullar ve kullanım' })).toBeTruthy();
    kipSec('Müşteri', 'Yalnız bunlarda');
    const musteri = await screen.findByRole('option', { name: 'ORN-M1 · ORN Musteri A' });
    fireEvent.change(musteri.closest('select')!, { target: { value: '31' } });
    expect(screen.getByRole('button', { name: 'ORN Musteri A' }).getAttribute('aria-pressed')).toBe('true');
    kipSec('Üretim adımı', 'Yalnız bu adımlarda');
    fireEvent.change(await screen.findByLabelText('Adım seç'), { target: { value: 'Kaba tornalama' } });
    expect(screen.getByRole('button', { name: 'Kaba tornalama' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByLabelText('Müşteri onayı gerekir'));
    expect(screen.getByText(/Onaylar alternatif kaydedildikten sonra/)).toBeTruthy();
    ileri();
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByText('Koşul: müşteri ORN Musteri A · adım Kaba tornalama · müşteri onayıyla')).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Alternatifi kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')).toBe(true));
    expect((istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')!.govde as { kosul: unknown }).kosul).toEqual({
      kosullar: [{ tur: 'musteri', mamulNo: null, firmaId: 31, operasyon: null }, { tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama' }],
      ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null,
    });
  });

  test('Düzenle: onaylar listelenir, iptal sürümle gider; yeni onay formu eksikte kaydetmez, tamamda onay ucuna gider', async () => {
    const istekler = sunucuKur(YONETICI, yollar([SET]));
    ac('?alternatif=mornek1&set=7', { alternatifSeti: SET });
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByText('Koşul: müşteri ORN Musteri A · müşteri onayıyla')).toBeTruthy();
    fireEvent.click(within(sihirbaz()).getByRole('button', { name: 'Geri' }));
    const liste = await screen.findByRole('list', { name: 'Müşteri onayları' });
    expect(within(liste).getByText(/ORN Musteri A · bütün mamuller · 01\.12\.2026 – süresiz · en çok 500 kg/)).toBeTruthy();
    expect(within(liste).getByText('Kapsam değişti: onay eski özete göre (ORN Koşullu: kalite aynı)')).toBeTruthy();
    fireEvent.click(within(liste).getByRole('button', { name: 'ORN-ONAY-0012 iptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/onaylar/5/iptal')?.govde).toEqual({ surum: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Onay ekle' }));
    const form = screen.getByRole('group', { name: 'Yeni müşteri onayı' });
    expect(within(form).getByText('Onay no girin.')).toBeTruthy();
    expect((within(form).getByRole('button', { name: 'Onayı kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText('Onay no'), { target: { value: 'ORN-ONAY-0013' } });
    fireEvent.change(within(form).getByLabelText('Başlangıç'), { target: { value: '2026-12-01' } });
    fireEvent.change(within(form).getByLabelText('Bitiş (o gün dahil)'), { target: { value: '2026-11-30' } });
    expect(within(form).getByText('Bitiş başlangıçtan önce olamaz.')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Bitiş (o gün dahil)'), { target: { value: '2027-01-31' } });
    fireEvent.change(within(form).getByLabelText('İzin verilen miktar (kg)'), { target: { value: '120' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Onayı kaydet' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/7/onay-ekle')?.govde).toEqual({
      onayNo: 'ORN-ONAY-0013', firmaId: 31, mamulNo: null, baslangic: '2026-12-01', bitis: '2027-01-31', miktarSiniri: 120,
    }));
  });
});
