import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { AlternatifSeti, KartAlternatifleriCevabi, SetOnizlemeCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import { AlternatifFormu } from './AlternatifFormu.tsx';

// 4280 D3 (M1 a, M2 b) koşullar ve müşteri onayı; 4629 D3: sihirbazın Koşullar adımı tek ekran formun Koşullar bölümüne taşındı
// (ORN- örnek veri; ana kart mornek1).
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ac = (setId?: number) => render(
  <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici>
    <AlternatifFormu anaNo={1} setId={setId} kapat={vi.fn()} />
  </BildirimSaglayici></QueryClientProvider>,
);
const bos = { degerler: null, alt: null, ust: null, payAlt: null, payUst: null };
const ONIZLEME: SetOnizlemeCevabi = { uyanSayisi: 0, sartli: false, hesap: '2026-12-08T07:00:00Z', uyanlar: [], yakinlar: [] };
const SET: AlternatifSeti = {
  id: 7, ad: 'ORN Koşullu', tur: 'sartli', sira: 0, kullanimYerleri: ['talep'], notu: null, genisOnay: false, ortakKart: null, surum: 3, onaySayisi: 1,
  uyanSayisi: 0, uyanlar: [], guncelleme: '2026-12-08T07:00:00Z', nitelikler: [{ nitelik: 'kalite', kip: 'birebir', ...bos }],
  kosul: { kosullar: [{ tur: 'musteri', mamulNo: null, firmaId: 31, operasyon: null, ad: 'ORN Musteri A' }], ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null },
  onaylar: [{
    id: 5, setId: 7, firmaId: 31, firmaAd: 'ORN Musteri A', mamulNo: null, mamulKod: null, onayNo: 'ORN-ONAY-0012', baslangic: '2026-12-01', bitis: null,
    miktarSiniri: 500, ozet: 'ORN Koşullu: kalite aynı', ozetDegisti: true, iptalZamani: null, surum: 1,
  }],
};
const yollar = (setler: AlternatifSeti[] = []) => ({
  'GET /malzeme-alternatifleri': () => json(200, { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] }),
  'GET /malzeme-alternatifleri/kart/1': () => json(200, { siniri: [], esdegerler: [], setler, secili: [], genisEsik: 50, hesap: '2026-12-08T07:00:00Z' } satisfies KartAlternatifleriCevabi),
  'GET /malzeme-alternatifleri/kart/1/set-onizleme': () => json(200, ONIZLEME),
  'GET /malzeme-alternatifleri/kosul-secenekleri': () => json(200, { musteriler: [{ id: 31, ad: 'ORN Musteri A', kod: 'ORN-M1' }], operasyonlar: ['Kaba tornalama', 'Taşlama'] }),
  'POST /malzeme-alternatifleri/setler/kaydet': () => json(200, { id: 8, tur: 'sartli', uyanSayisi: 0 }),
  'POST /malzeme-alternatifleri/setler/7/onay-ekle': () => json(200, { id: 6 }),
  'POST /malzeme-alternatifleri/onaylar/5/iptal': () => json(200, { tamam: true }),
});
// Koşullar bölümü açılır bölümdür; açınca sihirbazdaki adımla aynı alanlar.
const kosulOzeti_ = () => [...document.querySelectorAll('summary')].find((x) => x.textContent?.startsWith('Koşullar'));
const kosullar = async () => { await screen.findByRole('group', { name: 'Kalite' }); fireEvent.click(kosulOzeti_()!); };
const kipSec = (alan: string, kip: string) => {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: `${alan} kipi` })).getByRole('radio', { name: kip }));
};

describe('Alternatif koşulları: tek ekran form (4280 D3, 4629 D3)', () => {
  test('yeni alternatifte müşteri ve üretim adımı seçilir, onay kayıttan sonra istenir; bölüm koşul sayısını gösterir; kayıt koşulu gönderir', async () => {
    const istekler = sunucuKur(YONETICI, yollar());
    ac();
    await kosullar();
    kipSec('Müşteri', 'Yalnız bunlarda');
    const musteri = await screen.findByRole('option', { name: 'ORN-M1 · ORN Musteri A' });
    fireEvent.change(musteri.closest('select')!, { target: { value: '31' } });
    expect(screen.getByRole('button', { name: 'ORN Musteri A' }).getAttribute('aria-pressed')).toBe('true');
    kipSec('Üretim adımı', 'Yalnız bu adımlarda');
    fireEvent.change(await screen.findByLabelText('Adım seç'), { target: { value: 'Kaba tornalama' } });
    expect(screen.getByRole('button', { name: 'Kaba tornalama' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByLabelText('Müşteri onayı gerekir'));
    expect(screen.getByText(/Onaylar alternatif kaydedildikten sonra/)).toBeTruthy();
    expect(within(kosulOzeti_()!).getByText('3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')).toBe(true));
    expect((istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/kaydet')!.govde as { kosul: unknown }).kosul).toEqual({
      kosullar: [{ tur: 'musteri', mamulNo: null, firmaId: 31, operasyon: null }, { tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama' }],
      ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null,
    });
  });

  test('Düzenle: onaylar listelenir, iptal sürümle gider; yeni onay formu eksikte kaydetmez, tamamda onay ucuna gider', async () => {
    const istekler = sunucuKur(YONETICI, yollar([SET]));
    ac(7);
    await kosullar();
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

  test('mamul seçeneği yalnız katalogdaki mamul kartlarıdır; seçilen mamul çipe düşer', async () => {
    const kartlar = { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, { kimlik: 'mornek9', no: 9, kayit: ornekKayit('mornek9', 'MM-ORN-0009', 'Örnek mamul', 'mamul'), surum: 1 }] };
    sunucuKur(YONETICI, { ...yollar(), 'GET /malzeme-katalogu-kartlari': () => json(200, kartlar) });
    ac();
    await kosullar();
    kipSec('Mamul', 'Yalnız bunlarda');
    const secim = screen.getByLabelText('Mamul ekle') as HTMLSelectElement;
    expect([...secim.options].map((o) => o.textContent)).toEqual(['Mamul seçin', 'MM-ORN-0009']);
    fireEvent.change(secim, { target: { value: '9' } });
    expect(screen.getByRole('button', { name: 'MM-ORN-0009' }).getAttribute('aria-pressed')).toBe('true');
  });

  test('süresi biten onay çizili ve "Süresi bitti"; iptal edilen onayda kapsam uyarısı ve İptal et yok; onay formu müşterisiz ve sıfır miktarla kaydetmez', async () => {
    const onay = SET.onaylar[0]!;
    const set: AlternatifSeti = { ...SET, onaylar: [
      { ...onay, id: 11, onayNo: 'ORN-ONAY-0020', baslangic: '2019-12-01', bitis: '2020-01-31' },
      { ...onay, id: 12, onayNo: 'ORN-ONAY-0021', iptalZamani: '2026-12-02T08:00:00Z', surum: 2 },
    ] };
    const istekler = sunucuKur(YONETICI, yollar([set]));
    ac(7);
    await kosullar();
    const liste = await screen.findByRole('list', { name: 'Müşteri onayları' });
    const [bitti, iptal] = within(liste).getAllByRole('listitem');
    expect(within(bitti!).getByText('Süresi bitti')).toBeTruthy();
    expect(within(bitti!).getByText('ORN-ONAY-0020').className).toContain('tc-kalt-cizili');
    expect(within(iptal!).getByText('İptal')).toBeTruthy();
    expect(within(iptal!).getByText('ORN-ONAY-0021').className).toContain('tc-kalt-cizili');
    expect(within(iptal!).queryByRole('button', { name: 'ORN-ONAY-0021 iptal et' })).toBeNull();
    expect(within(liste).queryByText(/Kapsam değişti/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Onay ekle' }));
    const form = screen.getByRole('group', { name: 'Yeni müşteri onayı' });
    const kaydetDugmesi = () => within(form).getByRole('button', { name: 'Onayı kaydet' }) as HTMLButtonElement;
    fireEvent.change(within(form).getByLabelText('Onay no'), { target: { value: 'ORN-ONAY-0022' } });
    fireEvent.change(within(form).getByLabelText('Müşteri'), { target: { value: '' } });
    expect(within(form).getByText('Müşteri seçin.')).toBeTruthy();
    expect(kaydetDugmesi().disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText('Müşteri'), { target: { value: '31' } });
    fireEvent.change(within(form).getByLabelText('İzin verilen miktar (kg)'), { target: { value: '0' } });
    expect(within(form).getByText('Miktar sıfırdan büyük olmalı.')).toBeTruthy();
    expect(kaydetDugmesi().disabled).toBe(true);
    fireEvent.click(kaydetDugmesi());
    fireEvent.change(within(form).getByLabelText('İzin verilen miktar (kg)'), { target: { value: '' } });
    expect(kaydetDugmesi().disabled).toBe(false);
    expect(istekler.some((i) => i.yol === '/malzeme-alternatifleri/setler/7/onay-ekle')).toBe(false);
  });
  test('formda girilen onay kayıttan sonra listede görünür; formun diğer alanları sabit kalır (4629 D4)', async () => {
    let setler: AlternatifSeti[] = [SET];
    const onay = SET.onaylar[0]!;
    const istekler = sunucuKur(YONETICI, {
      ...yollar(),
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { siniri: [], esdegerler: [], setler, secili: [], genisEsik: 50, hesap: '2026-12-08T07:00:00Z' } satisfies KartAlternatifleriCevabi),
      'POST /malzeme-alternatifleri/setler/7/onay-ekle': () => {
        setler = [{ ...SET, ad: 'ORN sunucuda değişti', onaylar: [...SET.onaylar, { ...onay, id: 6, onayNo: 'ORN-ONAY-0013', ozetDegisti: false }] }];
        return json(200, { id: 6 });
      },
    });
    ac(7);
    await kosullar();
    fireEvent.click(screen.getByRole('button', { name: 'Onay ekle' }));
    const form = screen.getByRole('group', { name: 'Yeni müşteri onayı' });
    fireEvent.change(within(form).getByLabelText('Onay no'), { target: { value: 'ORN-ONAY-0013' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Onayı kaydet' }));
    const liste = screen.getByRole('list', { name: 'Müşteri onayları' });
    expect(await within(liste).findByText('ORN-ONAY-0013')).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/malzeme-alternatifleri/kart/1').length).toBeGreaterThan(1);
    expect(screen.getByDisplayValue('ORN Koşullu')).toBeTruthy();
    expect(screen.queryByDisplayValue('ORN sunucuda değişti')).toBeNull();
  });
});
