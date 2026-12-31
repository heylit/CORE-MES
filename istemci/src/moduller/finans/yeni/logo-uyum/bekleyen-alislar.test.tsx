import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BekleyenAlisFaturasi } from '#paylasilan/sozlesme/logo.ts';
import { akisKomutu, bosDegerler, type AkisDegerleri } from '../akislar.ts';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import '../test-bolumler.ts';
import { finansAc, json, OKUYAN, sunucuKur, YAZAN } from '../test-ortak.tsx';
import { finansiKur } from '../veri.ts';
import { kayitDegerleri, kayitEngeli, kdvOraniBul, numarasizMetni } from './kurallar.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-20T09:00:00'));
  // Ana sayfanın grafik tuvali test ortamında çizilmez.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const HAM = ornekHamVeri();
const TEDARIKCI = HAM.firmalar.find((f) => f.aktif && f.tur === 'tedarikci')!;
const V = finansiKur(HAM, '2026-10-20').V;
const motor = finansiKur(HAM, '2026-10-20').motor;
const fatura = (ek: Partial<BekleyenAlisFaturasi> = {}): BekleyenAlisFaturasi => ({
  faturaNo: 'ORN-LG-1', tarih: '2026-10-12', cariKodu: 'ORN-C-1', firmaId: TEDARIKCI.id, firmaAdi: TEDARIKCI.ad, net: '1000', kdv: '200', toplam: '1200', paraBirimi: 'TRY', numarasizBelgeId: null, ...ek,
});
const UC = 'GET /logo/bekleyen-alis-faturalari';
// Karşılaştırma listesi bu testlerin konusu değildir: boş gelir.
const KARSILASTIRMA = {
  'GET /logo/fatura-eslesme': () => json(200, {
    satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, durumlar: [], baglanamayan: 0, baslangic: '2025-10-20', okuma: { acik: true, sonOkuma: '2026-10-20T05:00:00.000Z' },
  }),
};
const cevap = (...satirlar: BekleyenAlisFaturasi[]) => ({ ...KARSILASTIRMA, [UC]: () => json(200, { satirlar, okumaAcik: true }) });
const formDegerleri = (f: BekleyenAlisFaturasi, ek: Partial<AkisDegerleri> = {}): AkisDegerleri => ({ ...bosDegerler('alis', '2026-10-20'), ...kayitDegerleri(f, V), ...ek });

describe('Logo alış faturasından form değerleri', () => {
  it('firma, no, tarih, net ve oran dolar; vade boştur ve yazılmadan kaydedilmez', () => {
    const d = formDegerleri(fatura());
    expect([d.party, d.fno, d.date, d.amount, d.kdv, d.pb, d.due, d.method]).toEqual([V.etiket.get(TEDARIKCI.id), 'ORN-LG-1', '2026-10-12', '1000', '20', 'TRY', '', 'vadeli']);
    expect(akisKomutu('alis', d, V, motor)).toEqual({ hata: 'Vade tarihini yazın.', alan: 'due' });
    const s = akisKomutu('alis', { ...d, due: '2026-11-30' }, V, motor);
    expect('komutlar' in s ? s.komutlar[0]!.govde : s).toMatchObject({ yon: 'gider', firmaId: TEDARIKCI.id, belgeNo: 'ORN-LG-1', belgeTarihi: '2026-10-12', vade: '2026-11-30', tutar: 1000, kdvOrani: 20 });
  });
  it('karma ya da belirsiz KDV boş kalır ve seçilmeden kaydedilmez; bir kuruşluk yuvarlama tek oran sayılır', () => {
    expect(kdvOraniBul('1000', '150', [20, 10, 1, 0])).toBe('');
    expect(kdvOraniBul('0.02', '0', [20, 10, 1, 0])).toBe('');
    expect(kdvOraniBul('33.33', '6.66', [20, 10, 1, 0])).toBe('20');
    expect(kdvOraniBul('500', '0', [20, 10, 1, 0])).toBe('0');
    expect(akisKomutu('alis', formDegerleri(fatura({ kdv: '150', toplam: '1150' }), { due: '2026-11-30' }), V, motor)).toEqual({ hata: 'KDV oranını seçin.', alan: 'kdv' });
  });
  it('dövizde kur yalnız fatura gününün kaydından gelir; başka günün kuru konmaz ve boş kurla kaydedilmez', () => {
    const kurlu = finansiKur({ ...ornekHamVeri(), kurlar: [{ ...HAM.kurlar[0]!, paraBirimi: 'EUR', tarih: '2026-10-12', kur: '41.500000' }] }, '2026-10-20').V;
    expect(kayitDegerleri(fatura({ paraBirimi: 'EUR' }), kurlu).pbKur).toBe('41,5');
    const d = { ...bosDegerler('alis', '2026-10-20'), ...kayitDegerleri(fatura({ paraBirimi: 'EUR', tarih: '2026-10-13' }), kurlu), due: '2026-11-30' };
    expect(d.pbKur).toBe('');
    expect(akisKomutu('alis', d, kurlu, motor)).toEqual({ hata: 'Kuru yazın.', alan: 'pbKur' });
  });
  it('16 karakterden uzun numara ve tanınmayan para birimi formu açmaz, nedenini söyler', () => {
    expect(kayitEngeli(fatura(), V)).toBeNull();
    expect(kayitEngeli(fatura({ faturaNo: 'ORN-12345678901234' }), V)).toMatch(/16 karakterden uzun/);
    expect(kayitEngeli(fatura({ paraBirimi: 'D99' }), V)).toMatch(/D99/);
  });
});

describe('Kayıt bekleyen alış faturaları', () => {
  const liste = async () => within(await screen.findByRole('list', { name: 'Kayıt bekleyen alış faturaları' })).getAllByRole('listitem');

  it('Yapılacaklar sayıyı yazar, "Listeyi aç" aynı sayıda satırı olan listeye götürür', async () => {
    sunucuKur(YAZAN, cevap(fatura(), fatura({ faturaNo: 'ORN-LG-2' })));
    finansAc();
    expect(await screen.findByText('2 Logo alış faturası kayıt bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Listeyi aç' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/finans/logo-uyum'));
    expect(await liste()).toHaveLength(2);
  });
  it('bekleyen yoksa ya da uç okunamazsa Ana sayfada satır çıkmaz', async () => {
    const istekler = sunucuKur(YAZAN, cevap());
    finansAc();
    await screen.findByText('Yapılacaklar');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/logo/bekleyen-alis-faturalari')).toBe(true));
    expect(screen.queryByText(/kayıt bekliyor/)).toBeNull();
    cleanup();
    const hatali = sunucuKur(YAZAN, { ...KARSILASTIRMA, [UC]: () => json(500, { kod: 'SUNUCU', mesaj: 'Okunamadı.' }) });
    finansAc();
    await screen.findByText('Yapılacaklar');
    await waitFor(() => expect(hatali.some((i) => i.yol === '/logo/bekleyen-alis-faturalari')).toBe(true));
    expect(screen.queryByText(/kayıt bekliyor/)).toBeNull();
  });
  it('"Kayıt aç" formu dolu açar: numara kilitli, vade boş ve firma kartından dolmaz; kaydedilince liste yeniden okunur', async () => {
    let satirlar = [fatura()];
    const istekler = sunucuKur(YAZAN, {
      ...KARSILASTIRMA,
      [UC]: () => json(200, { satirlar, okumaAcik: true }),
      [`GET /musteri-tedarikci/firmalar/${TEDARIKCI.id}`]: () => json(200, { firma: { ...TEDARIKCI, vadeGunu: 45 } }),
      'POST /finans/belgeler/ekle': () => { satirlar = []; return json(200, { belge: {} }); },
    });
    finansAc('/finans/logo-uyum');
    const dugme = await screen.findByRole('button', { name: 'ORN-LG-1 için kayıt aç' });
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    const form = await screen.findByRole('dialog', { name: /Alış|aldım/ });
    await waitFor(() => expect(istekler.some((i) => i.yol === `/musteri-tedarikci/firmalar/${TEDARIKCI.id}`)).toBe(true));
    const deger = (etiket: RegExp) => within(form).getByLabelText(etiket) as HTMLInputElement;
    expect([deger(/^Fatura no/).value, deger(/^Fatura no/).disabled, deger(/^Tutar/).value, deger(/^KDV/).value]).toEqual(['ORN-LG-1', true, '1000', '20']);
    expect(within(form).getByText(/Vade Logo'dan gelmez/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 40));
    expect(deger(/^Vade tarihi/).value).toBe('');
    expect(within(form).getByRole('button', { name: 'Fatura günü' })).toBeTruthy();
    fireEvent.change(deger(/^Tutar/), { target: { value: '900' } });
    expect(within(form).getByText('Logo toplamından farklı')).toBeTruthy();
    expect(within(form).getByText(/Form Logo'dan ₺120,00 eksik/)).toBeTruthy();
    fireEvent.change(deger(/^Tutar/), { target: { value: '1000' } });
    expect(within(form).queryByText('Logo toplamından farklı')).toBeNull();
    // Logo toplamı KDV dahildir: tevkifat düşülmüş tutarla karşılaştırılmaz.
    fireEvent.change(deger(/^Tevkifat/), { target: { value: '5/10' } });
    expect(within(form).getByText(/Tevkifat −₺100,00/)).toBeTruthy();
    expect(within(form).queryByText('Logo toplamından farklı')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Alışı kaydet (1 eksik)' }));
    expect(await within(form).findByText('Vade tarihini yazın.')).toBeTruthy();
    // İleti alanın hatasıdır: form oraya kayar ve odak oraya gider.
    expect(deger(/^Vade tarihi/).getAttribute('aria-invalid')).toBe('true');
    expect(deger(/^Vade tarihi/).required).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(deger(/^Vade tarihi/)));
    fireEvent.change(deger(/^Vade tarihi/), { target: { value: '2026-11-30' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Alışı kaydet' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ belgeNo: 'ORN-LG-1', vade: '2026-11-30', kdvOrani: 20 }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kayıt bekleyen alış faturaları' })).toBeNull());
  });
  it('yazma yetkisi yoksa düğme yoktur; firması olmayan satır nedenini yazar ve form firmasız açılır', async () => {
    sunucuKur(OKUYAN, cevap(fatura()));
    finansAc('/finans/logo-uyum');
    expect(await liste()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /kayıt aç/ })).toBeNull();
    cleanup();
    sunucuKur(YAZAN, cevap(fatura({ firmaId: null, firmaAdi: null })));
    finansAc('/finans/logo-uyum');
    expect(within((await liste())[0]!).getByText(/hiçbir firmada yok/)).toBeTruthy();
    const dugme = screen.getByRole('button', { name: /kayıt aç/ });
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    expect((within(await screen.findByRole('dialog')).getByLabelText(/^Tedarikçi/) as HTMLInputElement).value).toBe('');
  });
  it('numarasız kayıt varsa "Numarasını yaz" o kaydı numara dolu açar', async () => {
    const ham = ornekHamVeri();
    const b = ham.belgeler.find((x) => x.yon === 'gider' && x.tur === 'fatura' && x.durum === 'acik' && Number(x.kapanan) === 0)!;
    ham.belgeler = ham.belgeler.map((x) => (x.id === b.id ? { ...x, belgeNo: null, logoEsleme: null } as typeof x : x));
    sunucuKur(YAZAN, cevap(fatura({ numarasizBelgeId: b.id })), ham);
    finansAc('/finans/logo-uyum');
    fireEvent.click(await screen.findByRole('button', { name: 'Numarasını yaz' }));
    const p = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    expect((within(p).getByLabelText(/^Fatura no/) as HTMLInputElement).value).toBe('ORN-LG-1');
    expect(within(p).getByText('Logo\'daki numara; kaydedince yazılır.')).toBeTruthy();
  });
  it('ödenmiş düzenli ödeme kaydı önerilir: adı, günü, tutarı ve farkı yazar; "Numarasını yaz" önde durur ve numara kaydedilir', async () => {
    const ham = ornekHamVeri();
    const b = ham.belgeler.find((x) => x.yon === 'gider' && x.tur === 'fatura' && x.paraBirimi === 'TRY')!;
    const kira = { ...b, belgeNo: null, logoEsleme: null, kaynak: 'elle' as const, durum: 'kapandi' as const, belgeTarihi: '2026-10-01', aciklama: 'ORN elektrik', toplam: '1100.00', kapanan: '1100.00', duzenliOdemeId: 1 };
    ham.belgeler = ham.belgeler.map((x) => (x.id === b.id ? kira : x));
    const istekler = sunucuKur(YAZAN, { ...cevap(fatura({ numarasizBelgeId: b.id })), [`POST /finans/belgeler/${String(b.id)}/duzelt`]: () => json(200, { belge: {} }) }, ham);
    finansAc('/finans/logo-uyum');
    const satir = within((await liste())[0]!);
    expect(await satir.findByText('Aynı ay numarasız düzenli ödeme kaydı var: ORN elektrik, 01.10.2026, 1.100,00 ₺. Bu fatura o olabilir; tutarı kayıttan 100,00 ₺ fazla.')).toBeTruthy();
    expect(satir.getAllByRole('button').map((x) => x.textContent)).toEqual(['Numarasını yaz', 'Kayıt aç']);
    fireEvent.click(satir.getByRole('button', { name: 'Numarasını yaz' }));
    const p = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    expect((within(p).getByLabelText(/^Fatura no/) as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ belgeNo: 'ORN-LG-1', belgeTarihi: '2026-10-01' }));
    const f = fatura();
    expect(numarasizMetni({ ...f, toplam: '1100' }, kira)).toMatch(/Bu fatura o olabilir\.$/);
    expect(numarasizMetni({ ...f, toplam: '1000' }, kira)).toMatch(/100,00 ₺ eksik\.$/);
    expect(numarasizMetni({ ...f, tarih: '2026-10-01', toplam: '1100' }, kira)).toMatch(/^Aynı gün ve tutarda/);
  });
  it('ondan çok satırda gerisi düğmeyle açılır, başlıkta tam sayı yazar; okunamazsa yeniden denenir', async () => {
    sunucuKur(YAZAN, cevap(...Array.from({ length: 12 }, (_, i) => fatura({ faturaNo: `ORN-LG-${i}` }))));
    finansAc('/finans/logo-uyum');
    expect(await liste()).toHaveLength(10);
    expect(screen.getByText('12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2 fatura daha göster' }));
    expect(await liste()).toHaveLength(12);
    cleanup();
    let bozuk = true;
    sunucuKur(YAZAN, { ...KARSILASTIRMA, [UC]: () => (bozuk ? json(500, { kod: 'SUNUCU', mesaj: 'Okunamadı.' }) : json(200, { satirlar: [fatura()], okumaAcik: true })) });
    finansAc('/finans/logo-uyum');
    const bant = within((await screen.findByText('Kayıt bekleyen alış faturaları okunamadı.')).closest('[role="alert"]') as HTMLElement);
    bozuk = false;
    fireEvent.click(bant.getByRole('button', { name: 'Yeniden oku' }));
    expect(await liste()).toHaveLength(1);
  });
  it('finansa yazılamayan satırda "Kayıt aç" yoktur, nedeni yazar; Logo ile eşleşmiş numarasız kayda "Numarasını yaz" çıkmaz', async () => {
    const ham = ornekHamVeri();
    const b = ham.belgeler.find((x) => x.yon === 'gider' && x.tur === 'fatura' && x.paraBirimi === 'TRY')!;
    ham.belgeler = ham.belgeler.map((x) => (x.id === b.id ? { ...x, belgeNo: null, logoEsleme: 'eslesti' } as typeof x : x));
    sunucuKur(YAZAN, cevap(fatura({ faturaNo: 'ORN-12345678901234' }), fatura({ faturaNo: 'ORN-LG-2', paraBirimi: 'D99' }), fatura({ faturaNo: 'ORN-LG-3', numarasizBelgeId: b.id })), ham);
    finansAc('/finans/logo-uyum');
    const [uzun, birim, kilitli] = (await liste()).map((x) => within(x));
    expect(await uzun!.findByText(/16 karakterden uzun/)).toBeTruthy();
    expect(birim!.getByText(/D99\) finansta tanımlı değil/)).toBeTruthy();
    expect([uzun!.queryAllByRole('button').length, birim!.queryAllByRole('button').length]).toEqual([0, 0]);
    expect(kilitli!.getByText(/eşleşen belgenin numarası değişmez/)).toBeTruthy();
    expect(kilitli!.getAllByRole('button').map((x) => x.textContent)).toEqual(['Kayıt aç']);
  });
  it('KDV oranları fatura gününün oranlarıdır; oran seçilmeden toplam satırı yazmaz', async () => {
    const ham = ornekHamVeri();
    ham.kdvOranlari = [{ ...ham.kdvOranlari[0]!, oran: '18', gecerlilikBaslangic: '2020-01-01', gecerlilikBitis: '2026-10-15' }, { ...ham.kdvOranlari[0]!, oran: '20', gecerlilikBaslangic: '2026-10-15', gecerlilikBitis: null }];
    sunucuKur(YAZAN, cevap(fatura({ kdv: '150', toplam: '1150' })), ham);
    finansAc('/finans/logo-uyum');
    const dugme = await screen.findByRole('button', { name: 'ORN-LG-1 için kayıt aç' });
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    const form = within(await screen.findByRole('dialog', { name: /Alış|aldım/ }));
    const kdv = form.getByLabelText(/^KDV/) as HTMLSelectElement;
    expect([...kdv.options].map((x) => x.value)).toEqual(['', '18']);
    expect(form.queryByText(/KDV hariç .* KDV dahil/)).toBeNull();
    fireEvent.change(kdv, { target: { value: '18' } });
    expect(form.getByText(/KDV hariç .* KDV dahil/)).toBeTruthy();
  });
});
