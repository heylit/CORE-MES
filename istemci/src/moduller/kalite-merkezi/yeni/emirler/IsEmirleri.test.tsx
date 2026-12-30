import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmEmirKaynagi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { MUAYENECI, OKUYAN, kayitYazmalari, kmAc, kmAdresi, kmAramasi, menudenSec, siparisleriAc, type TestKayitlari } from '../test-ortak.tsx';
import { emirSatirlari } from './kaynak.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const kaynak = (k: Partial<KmEmirKaynagi> & Pick<KmEmirKaynagi, 'kimlik' | 'no' | 'tip'>): KmEmirKaynagi => ({
  acik: true, malzemeNo: null, parcaNo: null, parcaAdi: null, miktar: null, termin: null, firmaId: null, firmaAd: null, ...k,
});
const EMIRLER = [
  kaynak({ kimlik: 'ue-1', no: 'UE-1', tip: 'İş emri', malzemeNo: 12, parcaNo: 'P-1', parcaAdi: 'Deneme Mil', miktar: 10 }),
  kaynak({ kimlik: 'ue-2', no: 'UE-2', tip: 'İş emri', acik: false, malzemeNo: null, parcaNo: 'P-2' }),
  kaynak({ kimlik: 'sa-3', no: 'SP-3', tip: 'Satınalma siparişi', parcaNo: 'P-3', firmaId: 7, firmaAd: 'Deneme Tedarik' }),
  kaynak({ kimlik: 'ms-4', no: 'MS-4', tip: 'Müşteri siparişi', firmaId: 8, firmaAd: 'Deneme Müşteri', termin: '2026-12-01' }),
];
const KAYITLAR: TestKayitlari = {
  emir: [
    { _id: 'e1', no: 'UE-1', tip: 'İş emri', durum: 'Açık', proje: 'Deneme proje' },
    { _id: 'e9', no: 'ESKI-9', tip: 'İş emri', durum: 'Açık', parcaNo: 'P-9' },
  ],
  lot: [{ _id: 'l1', no: 'LOT-2026-0001', emir: 'UE-1', tarih: '2026-01-03', karar: 'Kabul', N: 10 }],
  belge: [{ _id: 'b1', ad: 'eski-coc.pdf', tur: 'Uygunluk sertifikası (CoC)', bagli: { col: 'emir', id: 'e1', no: 'UE-1' } }],
};

const emriAc = async () => { fireEvent.click(await screen.findByText('UE-1')); await screen.findByRole('heading', { name: 'UE-1 kalite kontrolü' }); };

describe('Üretim emirleri ve siparişler (592 B1 c, 5682)', () => {
  it('üretim emirleri ile siparişler ayrı listededir; eklenmez, aktarılmaz; eşleşmeyen eski kayıt ayrı ve salt okunur', async () => {
    kmAc('is-emirleri', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    expect(await screen.findByText('UE-1')).toBeTruthy();
    expect(screen.queryByText('SP-3')).toBeNull();
    await siparisleriAc();
    expect(await screen.findByText('SP-3')).toBeTruthy();
    expect(screen.getByText('MS-4')).toBeTruthy();
    expect(screen.queryByText('UE-1')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ekle$/ })).toBeNull();
    expect(screen.queryByText("CSV'den aktar")).toBeNull();
    const eski = screen.getByRole('table', { name: 'Eşleşmeyen eski kayıtlar' });
    expect(within(eski).getByText('ESKI-9')).toBeTruthy();
    expect(within(eski).queryByText('UE-1')).toBeNull();
  });

  it('emirde izlenebilirlik, eski kayda bağlı CoC ve yazana lot kabul kaydı; düzenleme yok', async () => {
    kmAc('is-emirleri', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    await emriAc();
    expect(await screen.findByText('LOT-2026-0001')).toBeTruthy();
    expect(screen.getByText(/Deneme Mil/)).toBeTruthy();
    expect(screen.getByTitle(/eski-coc\.pdf/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    expect(screen.getByRole('menuitem', { name: 'Lot kabul kaydı' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  it('Resim ve ölçüler, parçanın resmini bu emirle açar', async () => {
    kmAc('is-emirleri', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    await emriAc();
    await menudenSec(/^UE-1 kalite kontrolü/, 'Resim ve ölçüler');
    await waitFor(() => { expect([kmAdresi(), kmAramasi()]).toEqual(['/kalite-merkezi/resimler', '?parca=12&emir=ue-1']); });
  });

  it('4877 D4a: elle muayenede üretim emri seçilince kaydedilmez, nereden girileceği yazar', async () => {
    const { yazmalar } = kmAc('muayeneler', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    const uretim = await screen.findByRole('region', { name: 'Üretimden' });
    const alan = within(uretim).getByLabelText<HTMLInputElement>(/İş emri/);
    expect([...(alan.list?.options ?? [])].map((x) => x.value)).toEqual(['SP-3', 'MS-4']);
    fireEvent.change(alan, { target: { value: 'UE-1' } });
    expect(within(uretim).getByText(/Üretim emirleri sayfasında emri açıp girin/)).toBeTruthy();
    expect(within(uretim).queryByText('İş emri seçildi')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(/^Parça no/).value).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect((await screen.findAllByText(/Üretim emirleri sayfasında emri açıp girin/)).length).toBeGreaterThan(1);
    expect(kayitYazmalari(yazmalar, 'insp')).toHaveLength(0);
  });

  it('4877 D4a: engelli emre geçince önceki siparişten dolan alanlar boşalır', async () => {
    kmAc('muayeneler', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    const alan = within(await screen.findByRole('region', { name: 'Üretimden' })).getByLabelText<HTMLInputElement>(/İş emri/);
    const parca = screen.getByLabelText<HTMLInputElement>(/^Parça no/);
    fireEvent.change(alan, { target: { value: 'SP-3' } });
    expect(parca.value).toBe('P-3');
    fireEvent.change(alan, { target: { value: 'UE-1' } });
    expect(parca.value).toBe('');
  });

  it('4877 D4a: tek tek sor kipinde engel iş emri sorusunda yazar', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    kmAc('muayeneler', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Özet' }));
    fireEvent.click(screen.getByRole('button', { name: /^İş emri/ }));
    const alan = screen.getByLabelText<HTMLInputElement>(/^İş emri/);
    fireEvent.change(alan, { target: { value: 'UE-1' } });
    expect(alan.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText(/Üretim emirleri sayfasında emri açıp girin/).length).toBeGreaterThan(0);
  });

  it('4877 D4a: boş izlenebilirlik üretim emrinde operasyonlara, siparişte numaraya yöneltir', async () => {
    kmAc('is-emirleri', MUAYENECI, {}, { emirler: EMIRLER });
    await emriAc();
    expect(screen.getByText(/Operasyonlarda girilen ölçümler yukarıdaki tablodadır/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Üretim emirleri' }));
    await siparisleriAc();
    fireEvent.click(await screen.findByText('SP-3'));
    expect(await screen.findByText(/alanına bu numarayı yazın/)).toBeTruthy();
  });

  it('4060: siparişte yazana Muayene başlat formu numarayla açar; bilgisi forma dolar', async () => {
    kmAc('is-emirleri', MUAYENECI, KAYITLAR, { emirler: EMIRLER });
    await siparisleriAc();
    fireEvent.click(await screen.findByText('SP-3'));
    fireEvent.click(await screen.findByRole('button', { name: /Muayene başlat/ }));
    const uretim = await screen.findByRole('region', { name: 'Üretimden' });
    await waitFor(() => { expect((within(uretim).getByLabelText(/İş emri/) as HTMLInputElement).value).toBe('SP-3'); });
    await waitFor(() => { expect((screen.getByLabelText(/^Parça no/) as HTMLInputElement).value).toBe('P-3'); });
  });

  it('4060: Uygunsuzluk bildir de emri taşır', async () => {
    kmAc('is-emirleri', MUAYENECI, { ...KAYITLAR, spc: [{ _id: 'sp1', parcaNo: 'ORN-BASKA' }] }, { emirler: EMIRLER });
    await emriAc();
    await menudenSec(/^UE-1 kalite kontrolü/, 'Uygunsuzluk bildir');
    const form = within(await screen.findByRole('dialog', { name: 'Uygunsuzluk bildir' }));
    await waitFor(() => { expect(form.getByLabelText<HTMLInputElement>(/^İş emri \/ sipariş/).value).toBe('UE-1'); });
    // Hazır gelen iş emri elle yazılmış sayılmaz: başka parça seçilince kalmaz.
    fireEvent.click(form.getByRole('button', { name: 'İş emri, lot ya da parça' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'İş emri, lot ya da parça ara' }), { target: { value: 'ORN-BASKA' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN-BASKA/ }));
    expect(form.getByLabelText<HTMLInputElement>(/^Parça no/).value).toBe('ORN-BASKA');
    expect(form.getByLabelText<HTMLInputElement>(/^İş emri \/ sipariş/).value).toBe('');
  });

  it('okuyan emirde kayıt açamaz, raporları görür', async () => {
    kmAc('is-emirleri', OKUYAN, KAYITLAR, { emirler: EMIRLER });
    await emriAc();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    const adlar = screen.getAllByRole('menuitem').map((m) => m.textContent);
    expect(adlar).toEqual(['Üretim emrini aç', 'Parçanın kalite sayfası', 'Resim ve ölçüler', 'Ölçüm raporu', 'İlk parça raporu', 'Uygunluk belgesi']);
  });

  it('kaynak okunamazsa iletisini gösterir, öteki görünümler çalışır', async () => {
    kmAc('is-emirleri', MUAYENECI, KAYITLAR, { emirler: null });
    await siparisleriAc();
    expect(await screen.findByText(/Deneme hata/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('lot-kabul', MUAYENECI, KAYITLAR, { emirler: null });
    expect(await screen.findByText('LOT-2026-0001')).toBeTruthy();
  });
});

describe('sahip satırının eşlemesi', () => {
  it('satın almada firması kayıtlı tedarikçiyi bağlar, müşteri siparişinde müşteriyi yazar; eski kaydın kimliği ve projesi taşınır', () => {
    const { emir, eskiEmir } = emirSatirlari(
      EMIRLER,
      [{ _id: 'e1', no: 'UE-1', proje: 'Deneme proje' }, { _id: 'e9', no: 'ESKI-9' }],
      [{ _id: 's1', firmaId: 7, ad: 'Deneme Tedarik' }],
    );
    expect(emir.find((e) => e._id === 'ue-1')).toMatchObject({ durum: 'Açık', proje: 'Deneme proje', eskiKimlikler: ['e1'], kaynak: true });
    expect(emir.find((e) => e._id === 'ue-2')?.durum).toBe('Kapalı');
    expect(emir.find((e) => e._id === 'sa-3')?.tedarikci).toBe('s1');
    expect(emir.find((e) => e._id === 'ms-4')).toMatchObject({ musteri: 'Deneme Müşteri', termin: '2026-12-01' });
    expect(eskiEmir.map((e) => e._id)).toEqual(['e9']);
  });
});
