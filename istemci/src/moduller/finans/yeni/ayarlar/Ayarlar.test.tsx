import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { CAKISMA_YOLLARI, cakismaSunucusu } from '../../../../ortak/veri/cakisma-test-ortak.ts';
import '../test-bolumler.ts';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import { finansAc, json, sunucuKur, type Istek } from '../test-ortak.tsx';

// Ayarlar finans.ayar ya da tanım eylemlerinden birini ister (menü işlemi); kur ve faiz girişi finans.kur-yaz. Kişiler uydurmadır.
const kisi = (id: number, islemler: string[]): Kullanici => ({ id, ad: `Deneme ${id}`, islemler: islemler as Kullanici['islemler'] });
const YONETICI = kisi(10, ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.maliyet-yaz', 'finans.duzenli-odeme', 'finans.ayar', 'finans.kur-yaz', 'musteri-tedarikci.oku']);
const KURSUZ = kisi(11, ['sayfa.finans', 'finans.oku', 'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.maliyet-yaz', 'finans.duzenli-odeme', 'finans.ayar']);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-20T09:00:00'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const tamam = (govde: unknown = {}) => () => json(200, govde);
// Günlük skor kaydı açılışta kendiliğinden gider (F0); ayar yazmalarından ayrı sayılır.
const postlar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem === 'POST');
const ac = async (kullanici: Kullanici, sekme: string, yazmalar: Record<string, () => Response> = {}) => {
  const istekler = sunucuKur(kullanici, yazmalar);
  finansAc(`/finans/ayarlar?sekme=${sekme}`);
  await screen.findByRole('tablist', { name: 'Ayar bölümleri' });
  return istekler;
};

describe('F4 ayarlar', () => {
  it('on sekme prototipteki sırayla (3972 a: Onay eşikleri Sabit kıymetlerden sonra); kurulum yapılmışsa Şirket açılır', async () => {
    sunucuKur(YONETICI);
    finansAc('/finans/ayarlar');
    const serit = await screen.findByRole('tablist', { name: 'Ayar bölümleri' });
    expect(within(serit).getAllByRole('tab').map((s) => s.textContent)).toEqual([
      'Şirket', 'Nakit ve düzenli ödemeler', 'Analiz ayarları', 'Veri aktarımı', 'Hesaplar', 'KDV oranları', 'Kurlar ve faiz', 'Sabit kıymetler', 'Onay eşikleri', 'İlk kurulum',
    ]);
    expect(within(serit).getByRole('tab', { selected: true }).textContent).toBe('Şirket');
    // Şirket adının esası satın almadır: alan salt okunur.
    expect((screen.getByLabelText('Şirket adı') as HTMLInputElement).readOnly).toBe(true);
  });

  it('analiz ayarı değişince ayar ucuna sürümle tek istek gider', async () => {
    const istekler = await ac(YONETICI, 'danisman', { 'POST /finans/ayar/guncelle': tamam({ ayar: {} }) });
    fireEvent.change(screen.getByLabelText('Nakit risk toleransı'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Batık sayılma süresi'), { target: { value: '365' } });
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1), { timeout: 2000 });
    expect(postlar(istekler)[0]).toMatchObject({
      yol: '/finans/ayar/guncelle', govde: { riskToleransi: 10, batikGunu: 365, sirketAdi: 'Deneme Sirketi', surum: 3, kurulumTamam: true },
    });
  });

  it.each(CAKISMA_YOLLARI)('alan kendiliğinden kaydedilirken ayarı başkası değiştirir, %s: ekrana onun değeri gelir, eski değer geri yazılmaz', async (yol) => {
    sunucuKur(YONETICI);
    const { ayar } = ornekHamVeri();
    const d = cakismaSunucusu<{ surum: number }>({
      oku: (y) => y === '/finans/ayar', yeni: { ayar: { ...ayar, nakitEsigi: '77777.00', surum: ayar.surum + 1 } }, yaz: /\/finans\/ayar\/guncelle$/, yeniSurum: ayar.surum + 1, cevap: () => ({ ayar: {} }),
    });
    finansAc('/finans/ayarlar?sekme=nakit');
    const esik = () => screen.getByLabelText<HTMLInputElement>(/^Güvenlik eşiği/);
    await waitFor(esik);
    d.baskasiYazar();
    if (yol === 'arkada yenilendi') {
      act(() => { onlineManager.setOnline(false); });
      act(() => { onlineManager.setOnline(true); });
    } else {
      fireEvent.blur(esik());
      await waitFor(() => { expect(d.istekler.map((x) => x.durum)).toEqual([409]); }, { timeout: 2000 });
    }
    await waitFor(() => { expect(esik().value).toBe('77777'); }, { timeout: 2000 });
    fireEvent.blur(esik());
    await waitFor(() => { expect(d.istekler.at(-1)).toMatchObject({ durum: 200, govde: { nakitEsigi: 77777 } }); }, { timeout: 2000 });
  });

  it('düzenli ödeme kaldırılırken sorulur; onayda pasif olarak güncellenir', async () => {
    const istekler = await ac(YONETICI, 'nakit', { 'POST /finans/duzenli-odemeler/1/guncelle': tamam({ duzenli: {} }) });
    expect(screen.getAllByLabelText('Ad').map((x) => (x as HTMLInputElement).value)).toEqual(['Kira']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Düzenli ödemeyi kaldır' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toMatchObject({ ad: 'Kira', kategori: 'kira', aktif: false, surum: 1 });
  });

  it.each([['hesaplar', 'Hesaplar', 'Örnek Hesapçı'], ['kdv', 'KDV oranları', 'Örnek Oran'], ['sabit', 'Sabit kıymetler', 'Örnek Kıymet']])(
    '5047: %s sekmesinde açan ve son düzenleyen', async (sekme, tablo, ad) => {
      const iz = (acan: string) => ({ acan: { ad: `${acan} Açan`, zaman: '2026-10-01T07:00:00.000Z' }, duzenleyen: { ad: `${acan} Düzenleyen`, zaman: '2026-10-02T07:00:00.000Z' } });
      const ham = ornekHamVeri();
      sunucuKur(YONETICI, {}, {
        ...ham, hesaplar: ham.hesaplar.map((h) => ({ ...h, iz: iz('Örnek Hesapçı') })), kdvOranlari: ham.kdvOranlari.map((o) => ({ ...o, iz: iz('Örnek Oran') })),
        sabitKiymetler: [{ id: 1, ad: 'ORN tezgah', makineKodu: null, paraBirimi: 'TRY', bedel: '1200.00', kur: '1.000000', alisTarihi: '2026-01-01', omurAy: 12, yontem: 'normal', kalintiDegeri: '0.00',
          devirTarihi: null, devirBirikmisTl: null, pasifTarihi: null, aciklama: null, surum: 1, olusturma: '2026-01-01T07:00:00.000Z', makineId: null,
          bedelTl: '1200.00', buAyTl: '100.00', birikmisTl: '900.00', netTl: '300.00', iz: iz('Örnek Kıymet') }],
      });
      finansAc(`/finans/ayarlar?sekme=${sekme}`);
      const hucreler = within(await screen.findByRole('table', { name: tablo })).getAllByRole('row').slice(1).map((r) => r.querySelector('[data-baslik="Açan / düzenleyen"]')?.textContent ?? '');
      expect(hucreler[0]).toContain(`${ad} Açan`);
      expect(hucreler[0]).toContain(`${ad} Düzenleyen`);
    });

  it('yeni hesap formu hesap ekleme ucuna gider', async () => {
    const istekler = await ac(YONETICI, 'hesaplar', { 'POST /finans/hesaplar/ekle': tamam({ hesap: {} }) });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni hesap' }));
    const form = await screen.findByRole('dialog', { name: 'Yeni hesap' });
    fireEvent.change(within(form).getByLabelText(/^Ad/), { target: { value: 'Ikinci banka' } });
    fireEvent.change(within(form).getByLabelText(/^Açılış bakiyesi/), { target: { value: '250.5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toEqual({
      ad: 'Ikinci banka', tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 250.5, acilisTarihi: '2026-10-20', bankaAdi: null, logoKodu: null,
    });
  });

  it('5707: açılış bakiyesi boşken hesap kaydedilmez, 0 yazılınca kaydedilir', async () => {
    const istekler = await ac(YONETICI, 'hesaplar', { 'POST /finans/hesaplar/ekle': tamam({ hesap: {} }) });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni hesap' }));
    const form = await screen.findByRole('dialog', { name: 'Yeni hesap' });
    const bakiye = () => within(form).getByLabelText(/^Açılış bakiyesi/);
    fireEvent.change(within(form).getByLabelText(/^Ad/), { target: { value: 'İkinci kasa' } });
    fireEvent.change(bakiye(), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(bakiye().getAttribute('aria-invalid')).toBe('true');
    expect(postlar(istekler)).toEqual([]);
    fireEvent.change(bakiye(), { target: { value: '0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toMatchObject({ acilisBakiyesi: 0 });
  });

  it('5707: sabit kıymette devir tarihi ile birikmiş amortisman birlikte istenir; yazılan 0 gider', async () => {
    const istekler = await ac(YONETICI, 'sabit', { 'POST /finans/sabit-kiymetler/ekle': tamam({ sabitKiymet: {} }) });
    const form = await screen.findByRole('form', { name: 'Sabit kıymet ekle' });
    const yaz = (ad: RegExp, value: string) => { fireEvent.change(within(form).getByLabelText(ad), { target: { value } }); };
    const ekle = () => { fireEvent.click(within(form).getByRole('button', { name: 'Sabit kıymet ekle' })); };
    yaz(/^Ad/, 'ORN tezgah'); yaz(/^Bedel/, '1200'); yaz(/^Devir tarihi/, '2026-10-01');
    ekle();
    yaz(/^Devir tarihi/, ''); yaz(/^Devirde birikmiş/, '300');
    ekle();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(postlar(istekler)).toEqual([]);
    yaz(/^Devir tarihi/, '2026-10-01'); yaz(/^Devirde birikmiş/, '0');
    ekle();
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toMatchObject({ devirTarihi: '2026-10-01', devirBirikmisTl: 0 });
  });

  it.each([['nakit', /^Güvenlik eşiği/, 'nakitEsigi'], ['danisman', /^Çek karşılıksız/, 'cekKarsiliksizOlasiligi'], ['danisman', /^Likidite/, null]] as const)(
    '5707: %s sekmesinde boşaltılan %s kaydedilmez, 0 yazılınca kaydedilir', async (sekme, etiket, alan) => {
      const istekler = await ac(YONETICI, sekme, { 'POST /finans/ayar/guncelle': tamam({ ayar: {} }) });
      const kutu = await screen.findByLabelText(etiket);
      fireEvent.change(kutu, { target: { value: '' } });
      fireEvent.blur(kutu);
      expect(kutu.getAttribute('aria-invalid')).toBe('true');
      await new Promise((r) => { setTimeout(r, 600); });
      expect(postlar(istekler)).toEqual([]);
      fireEvent.change(kutu, { target: { value: '0' } });
      fireEvent.blur(kutu);
      expect(kutu.getAttribute('aria-invalid')).toBeNull();
      await waitFor(() => expect(postlar(istekler)).toHaveLength(1), { timeout: 2000 });
      if (alan) expect(postlar(istekler)[0]!.govde).toMatchObject({ [alan]: 0 });
    });

  it.each([['Ayın günü', '12', { ayinGunu: 12 }], ['Tutar (KDV dahil)', '9000', { tutar: 9000 }]] as const)('5707: düzenli ödemede boşaltılan "%s" kaydedilmez', async (etiket, yeni, govde) => {
    const istekler = await ac(YONETICI, 'nakit', { 'POST /finans/duzenli-odemeler/1/guncelle': tamam({ duzenli: {} }) });
    const kutu = await screen.findByLabelText(etiket);
    fireEvent.change(kutu, { target: { value: '' } });
    fireEvent.blur(kutu);
    expect(kutu.getAttribute('aria-invalid')).toBe('true');
    await new Promise((r) => { setTimeout(r, 0); });
    expect(postlar(istekler)).toEqual([]);
    fireEvent.change(kutu, { target: { value: yeni } });
    fireEvent.blur(kutu);
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toMatchObject(govde);
  });

  it.each([/^Altına düşmek/, /^Bugünkü banka bakiyesi/, /^Bugünkü kasa/])('5707: ilk kurulumda %s boşken kurulum tamamlanmaz', async (etiket) => {
    const ham = ornekHamVeri();
    const istekler = sunucuKur(YONETICI, { 'POST /finans/ayar/guncelle': tamam({ ayar: {} }) }, { ...ham, ayar: { ...ham.ayar, kurulumTamam: false } });
    finansAc('/finans/ayarlar?sekme=kurulum');
    const form = await screen.findByRole('form', { name: 'İlk kurulum' });
    const kutu = within(form).getByLabelText<HTMLInputElement>(etiket), ilk = kutu.value;
    const tamamla = () => { fireEvent.click(within(form).getByRole('button', { name: 'Kurulumu tamamla' })); };
    fireEvent.change(kutu, { target: { value: '' } });
    tamamla();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(postlar(istekler)).toEqual([]);
    fireEvent.change(kutu, { target: { value: ilk } });
    tamamla();
    await waitFor(() => expect(postlar(istekler).map((i) => i.yol)).toEqual(['/finans/ayar/guncelle']));
  });

  it('2238: matris kartı alış, satış ve tür başına yıllık faizi gösterir; 30 günden eski oran uyarılır; kullanım kuralı salt okunur', async () => {
    await ac(YONETICI, 'kurlar');
    const matris = await screen.findByRole('table', { name: 'Güncel oranlar' });
    const satir = (ad: string) => within(matris).getByText(ad).closest('tr')!.textContent;
    await waitFor(() => expect(satir('Kur alış (TL)')).toContain('36'));
    expect(satir('Kur satış (TL)')).toContain('36,2');
    expect(satir('Kredi faizi yıllık %')).toContain('42');
    expect(satir('Mevduat faizi yıllık %')).toContain('eski');
    expect(screen.getByText('1 oran 30 günden eski')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Oranların kullanım yeri' }).textContent).toContain('Kredi faizi (borçlu) ve mevduat faizi (nakit fazlası) yan yana');
    expect(screen.queryByLabelText('Hesaplarda kullanılan faiz')).toBeNull();
  });

  it('5047: kur ve faiz listeleri kaydı açanı ve düzenleyeni gösterir', async () => {
    await ac(YONETICI, 'kurlar');
    const kurlar = within(await screen.findByRole('table', { name: 'Kurlar' }));
    expect(await kurlar.findByText('Örnek Kur Açan')).toBeTruthy();
    expect(kurlar.getByText('Örnek Kur Düzenleyen')).toBeTruthy();
    expect(await within(await screen.findByRole('table', { name: 'Faiz oranları' })).findByText('Örnek Faiz Açan')).toBeTruthy();
  });

  it('aynı günün kur çifti düzeltme ucuna sürümle gider; faiz tür ve yıllık yüzdeyle eklenir; toplu yükleme sekmede', async () => {
    const istekler = await ac(YONETICI, 'kurlar', { 'POST /finans/kur-ciftleri/guncelle': tamam({}), 'POST /finans/oranlar/ekle': tamam({ id: 3 }) });
    expect(screen.getByLabelText('Kur ve faiz dosyası')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Kur ekle' });
    fireEvent.change(within(form).getByLabelText(/^Tarih/), { target: { value: '2026-10-01' } });
    fireEvent.change(within(form).getByLabelText(/^Alış/), { target: { value: '36.5' } });
    fireEvent.change(within(form).getByLabelText(/^Satış/), { target: { value: '36.7' } });
    fireEvent.click(await within(form).findByRole('button', { name: 'Kuru düzelt' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]).toMatchObject({ yol: '/finans/kur-ciftleri/guncelle', govde: { paraBirimi: 'EUR', tarih: '2026-10-01', alis: 36.5, satis: 36.7, surum: 1 } });
    const faiz = screen.getByRole('form', { name: 'Faiz ekle' });
    fireEvent.change(within(faiz).getByLabelText(/^Tür/), { target: { value: 'politika' } });
    fireEvent.change(within(faiz).getByLabelText(/^Yıllık faiz/), { target: { value: '40' } });
    fireEvent.click(within(faiz).getByRole('button', { name: 'Faiz ekle' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(2));
    expect(postlar(istekler)[1]).toMatchObject({ yol: '/finans/oranlar/ekle', govde: { tur: 'politika', paraBirimi: 'TRY', gecerlilikBaslangic: '2026-10-20', yillikYuzde: 40, not: null } });
  });

  it('finans.kur-yaz yoksa kur ve faiz girişi ve toplu yükleme gizli; çapraz kur payı yönetimde kalır', async () => {
    await ac(KURSUZ, 'kurlar');
    expect(screen.queryByRole('form', { name: 'Kur ekle' })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Faiz ekle' })).toBeNull();
    expect(screen.queryByLabelText('Kur ve faiz dosyası')).toBeNull();
    expect(screen.getByRole('form', { name: 'Çapraz kur payı' })).toBeTruthy();
  });

  it('CSV dosyası önizlenir, onayla toplu aktarım ucuna gider', async () => {
    const istekler = await ac(YONETICI, 'veri', { 'POST /finans/toplu-ice-aktar': tamam({ eklenen: 1 }) });
    const dosya = new File(['Tarih;Tür;Cari;KDV hariç;KDV %\n01.10.2026;gelir;Deneme Musteri · M1;1000;20\nx;gelir;A;1;20'], 'a.csv', { type: 'text/csv' });
    await act(async () => { fireEvent.change(screen.getByLabelText('CSV dosyası seç'), { target: { files: [dosya] } }); });
    expect(await screen.findByText(/1 kayıt okunmaya hazır, 1 satır atlanacak/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 kaydı içe aktar' }));
    await waitFor(() => expect(postlar(istekler)).toHaveLength(1));
    expect(postlar(istekler)[0]!.govde).toEqual({ satirlar: [{
      belgeTarihi: '2026-10-01', yon: 'gelir', kategori: 'urun_satisi', firma: 'Deneme Musteri · M1', aciklama: 'Satış', tutar: 1000, kdvOrani: 20, vade: '2026-10-01',
    }] });
    expect((await screen.findAllByText('1 belge aktarıldı.')).length).toBeGreaterThan(0);
  });
});

// 3972 a: onay eşikleri. Ayar örnekleri uydurmadır.
describe('3972 onay eşikleri', () => {
  const ESIK_YAZAN = kisi(12, ['sayfa.finans', 'finans.oku', 'finans.ayar', 'finans.onay-ayar']);
  const ayar = { esikOdeme: '1500.00', esikIptal: null, esikEsitleme: '250.50', surum: 4, guncelleyenAdi: 'Deneme 12', guncelleme: '2026-10-19T07:00:00.000Z' };
  const okuma = { 'GET /finans/onay-ayari': () => json(200, { ayar }) };

  it('yönetici eşikleri değiştirir: Türkçe yazım sunucu biçimiyle, boş alan null olarak sürümle gider', async () => {
    const istekler = await ac(ESIK_YAZAN, 'onay', { ...okuma, 'POST /finans/onay-ayari': () => json(200, { ayar: { ...ayar, surum: 5 } }) });
    const form = await screen.findByRole('form', { name: 'Onay eşikleri' });
    expect((within(form).getByLabelText('Ödeme eşiği (TL)') as HTMLInputElement).value).toBe('1500');
    expect((within(form).getByLabelText('İptal eşiği (TL)') as HTMLInputElement).value).toBe('');
    fireEvent.change(within(form).getByLabelText('İptal eşiği (TL)'), { target: { value: '2.000,50' } });
    fireEvent.change(within(form).getByLabelText('Bakiye eşitleme eşiği (TL)'), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(postlar(istekler).find((i) => i.yol === '/finans/onay-ayari')?.govde).toEqual({ surum: 4, esikOdeme: '1500', esikIptal: '2000.50', esikEsitleme: null }));
  });

  it('geçersiz eşik gitmez, alanın altında hata görünür', async () => {
    const istekler = await ac(ESIK_YAZAN, 'onay', okuma);
    const form = await screen.findByRole('form', { name: 'Onay eşikleri' });
    fireEvent.change(within(form).getByLabelText('Ödeme eşiği (TL)'), { target: { value: '0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByText(/Eşik sıfırdan büyük bir tutardır/)).toBeTruthy();
    expect(postlar(istekler).some((i) => i.yol === '/finans/onay-ayari')).toBe(false);
  });

  it('finans.onay-ayar yoksa eşikler salt okunur, Kaydet yok; son değişikliği yapan görünür', async () => {
    await ac(YONETICI, 'onay', okuma);
    const form = await screen.findByRole('form', { name: 'Onay eşikleri' });
    expect((within(form).getByLabelText('Ödeme eşiği (TL)') as HTMLInputElement).readOnly).toBe(true);
    expect(within(form).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(within(form).getByText(/Eşikleri yalnız yönetici değiştirir/)).toBeTruthy();
    expect(within(form).getByText(/Son değişiklik: Deneme 12/)).toBeTruthy();
  });
});
