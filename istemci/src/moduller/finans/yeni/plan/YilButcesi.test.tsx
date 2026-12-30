import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { YilButcesi, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { json } from '../test-ortak.tsx';
import type { FinansYetkisi } from '../veri.ts';
import { Butce } from './index.tsx';
import { ekranAc, OKUR, tuvalsiz } from './test-yardim.tsx';
import { aylaraBol, birimTutarlari, KALEMLER, kalemToplami, okunmayanlar, ozetToplamlari, tutarOku, yilSecenekleri } from './yil-butcesi.ts';

beforeEach(tuvalsiz);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const GIREN: FinansYetkisi = { ...OKUR, butceYaz: true };
const ONAYLAYAN: FinansYetkisi = { ...OKUR, butceOnayla: true };
const KISI = { id: 1, ad: 'Deneme Giren' };
const h = (birimNo: number | null, kalem: YilButcesi['hucreler'][number]['kalem'], ay: number, tutar: string) => ({ birimNo, kalem, ay, tutar });
const butce = (y: Partial<YilButcesi> = {}): YilButcesi => ({
  id: 5, yil: 2027, surumNo: 1, durum: 'taslak', tur: 'ilk', baslangicAyi: null, onceki: null, surum: 3, hazirlayan: KISI, olusturma: '2026-10-01T07:00:00.000Z', olaylar: [],
  hucreler: [h(null, 'personel', 1, '1000.00'), h(null, 'personel', 2, '0.00'), h(4, 'personel', 1, '250.50'), h(4, 'gelir', 1, '9000.00')], ...y,
});
const cevap = (b: YilButcesi | null, ek: Partial<YilButcesiCevabi> = {}): YilButcesiCevabi => ({
  yil: 2027, butce: b, kullanilan: [], degisebilenIlkAy: 1, surumler: b === null ? [] : [{ surumNo: b.surumNo, durum: b.durum, tur: b.tur, baslangicAyi: b.baslangicAyi }], gecerliSurumNo: b?.durum === 'onayli' ? b.surumNo : null,
  birimler: [{ no: 4, ad: 'Deneme Birim', kapali: false }], eskidenDolacak: 0, ...ek,
});

function sunucu(ilk: YilButcesiCevabi, yazma: (yol: string, govde: unknown) => { durum?: number; govde?: object; sonra?: YilButcesiCevabi } = () => ({})) {
  let simdiki = ilk;
  const yazmalar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api/finans/yil-butcesi', '');
    if ((secenek?.method ?? 'GET') === 'GET') return json(200, simdiki);
    const govde = JSON.parse(String(secenek?.body)) as unknown;
    yazmalar.push({ yol, govde });
    const c = yazma(yol, govde);
    if (c.sonra) simdiki = c.sonra;
    return json(c.durum ?? 200, c.govde ?? { id: 5, surum: 4 });
  }));
  return yazmalar;
}
const ac = async (yetki: FinansYetkisi) => {
  ekranAc(Butce, yetki);
  fireEvent.click(screen.getByRole('button', { name: 'Yıl bütçesi' }));
  await screen.findByRole('group', { name: 'Kalemler' });
};
const kutu = (ad: string) => screen.getByLabelText<HTMLInputElement>(ad);

describe('Yıl bütçesi ekranı (4947 madde 22)', () => {
  it('yetkisi olmayan yıl bütçesini görmez, tutarı da istenmez; aylık bütçe bugünkü gibi durur', () => {
    const yazmalar = sunucu(cevap(butce()));
    ekranAc(Butce, OKUR);
    expect(screen.queryByRole('button', { name: 'Yıl bütçesi' })).toBeNull();
    expect(screen.getByRole('table', { name: /Bütçe ve gerçekleşen/ })).toBeTruthy();
    expect(yazmalar).toEqual([]);
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(['/api/finans/butce-raporu/kapsam']);
  });

  it('yılın bütçesi yoksa giren açar; onaylayan yalnız boş olduğunu okur', async () => {
    const yazmalar = sunucu(cevap(null), () => ({ sonra: cevap(butce({ hucreler: [] })) }));
    ekranAc(Butce, GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Yıl bütçesi' }));
    fireEvent.click(await screen.findByRole('button', { name: '2027 bütçesini aç' }));
    await screen.findByRole('group', { name: 'Kalemler' });
    expect(yazmalar).toEqual([{ yol: '/ac', govde: { yil: 2027 } }]);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    cleanup();
    sunucu(cevap(null));
    ekranAc(Butce, ONAYLAYAN);
    fireEvent.click(screen.getByRole('button', { name: 'Yıl bütçesi' }));
    expect(await screen.findByText('2027 bütçesi henüz açılmadı.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /bütçesini aç/ })).toBeNull();
  });

  it('girilmemiş ay boş, sıfır girilen ay 0 görünür; yalnız değişen hücreler okunan sürümle gider; silinen hücre null olur', async () => {
    const yazmalar = sunucu(cevap(butce(), { eskidenDolacak: 3 }));
    await ac(GIREN);
    expect([kutu('Personel, Oca').value, kutu('Personel, Şub').value, kutu('Personel, Mar').value]).toEqual(['1.000', '0', '']);
    fireEvent.change(kutu('Personel, Oca'), { target: { value: '' } });
    fireEvent.change(kutu('Personel, Mar'), { target: { value: '12.500,50' } });
    fireEvent.change(kutu('Personel, Şub'), { target: { value: '5' } });
    fireEvent.change(kutu('Personel, Şub'), { target: { value: '0' } });
    expect(screen.getByText('2 tutar kaydedilmedi')).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Birim').disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Eski tutarlardan doldur' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByText(/kaydedilmedi/)).toBeNull());
    expect(yazmalar).toEqual([{ yol: '/5/tutarlar', govde: { surum: 3, birimNo: null, hucreler: [{ kalem: 'personel', ay: 1, tutar: null }, { kalem: 'personel', ay: 3, tutar: 12500.5 }] } }]);
  });

  it('okunamayan tutar kaydedilmez; başkası araya girince yazılan silinmez, değişen tutar yanında görünür', async () => {
    sunucu(cevap(butce()), () => ({ durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Kayıt değişti.' }, sonra: cevap(butce({ surum: 4, hucreler: [h(null, 'personel', 1, '7000.00')] })) }));
    await ac(GIREN);
    fireEvent.change(kutu('Personel, Oca'), { target: { value: '12.5' } });
    expect(screen.getByText('Örnek: 12.500,50')).toBeTruthy();
    expect(screen.getByText('Okunamayan tutar: Personel, Oca')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true);
    fireEvent.change(kutu('Personel, Oca'), { target: { value: '1200' } });
    expect(screen.queryByText(/Okunamayan tutar/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Değişmiş: 7.000')).toBeTruthy();
    expect(kutu('Personel, Oca').value).toBe('1200');
  });

  it('kaydedilmemiş tutar varken aylık görünüme geçilmez, sayfa kapanırken tarayıcı sorar; vazgeçince ikisi de açılır', async () => {
    sunucu(cevap(butce()));
    await ac(GIREN);
    const kapat = () => { const olay = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(olay); return olay.defaultPrevented; };
    const aylik = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Aylık bütçe' });
    expect([aylik().disabled, kapat()]).toEqual([false, false]);
    fireEvent.change(kutu('Personel, Oca'), { target: { value: '5' } });
    expect([aylik().disabled, kapat()]).toEqual([true, true]);
    fireEvent.click(aylik());
    expect(kutu('Personel, Oca').value).toBe('5');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([aylik().disabled, kapat()]).toEqual([false, false]);
  });

  it('yıllık tutar aylara bölünür ve Kaydet beklenir; toplam görünümü birimleri toplar ve yazılmaz', async () => {
    const yazmalar = sunucu(cevap(butce()));
    await ac(GIREN);
    fireEvent.click(screen.getAllByRole('button', { name: 'Yıllık tutarı aylara böl' })[3]!);
    const pencere = within(screen.getByRole('dialog'));
    fireEvent.change(pencere.getByLabelText('Eğitim'), { target: { value: '1000' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Aylara böl' }));
    expect([kutu('Eğitim, Oca').value, kutu('Eğitim, Ara').value]).toEqual(['83', '87']);
    expect(yazmalar).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kutu('Eğitim, Oca').value).toBe('');
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: 'toplam' } });
    expect(screen.queryByLabelText('Personel, Oca')).toBeNull();
    expect(screen.getByText('1.250,50')).toBeTruthy();
  });

  it('onaydaki bütçe kilitlidir: giren geri çeker; onaylayan nedenle geri gönderir', async () => {
    const onayda = cevap(butce({ durum: 'onayda', olaylar: [{ islem: 'gonder', kisi: KISI, zaman: '2026-10-02T22:30:00.000Z', neden: null }] }));
    sunucu(onayda);
    await ac(GIREN);
    expect(screen.queryByLabelText('Personel, Oca')).toBeNull();
    expect(screen.getByRole('button', { name: 'Geri çek' })).toBeTruthy();
    expect(screen.getByText('Deneme Giren onaya gönderdi, 3 Eki 2026')).toBeTruthy();
    for (const d of ['Geri gönder', 'Onayla']) expect(screen.queryByRole('button', { name: d })).toBeNull();
    cleanup();
    const yazmalar = sunucu(onayda, () => ({ sonra: cevap(butce({ olaylar: [{ islem: 'geri_gonder', kisi: { id: 2, ad: 'Deneme Müdür' }, zaman: '2026-10-03T07:00:00.000Z', neden: 'Personel eksik' }] })) }));
    await ac(ONAYLAYAN);
    expect(screen.getByText(/Onaylanana kadar bugünkü bütçe tutarları geçerlidir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Geri çek' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Geri gönder' }));
    const pencere = within(screen.getByRole('dialog'));
    expect(pencere.getByRole<HTMLButtonElement>('button', { name: 'Geri gönder' }).disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/Neden/), { target: { value: 'Personel eksik' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Geri gönder' }));
    expect(await screen.findByText('Bütçe geri gönderildi', { selector: 'strong' })).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/5/geri-gonder', govde: { surum: 3, neden: 'Personel eksik' } }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([['onayli', 'onayla', 'Onaylı', /onayladı/, null], ['geri_alindi', 'onay_geri_al', 'Onayı geri alındı', /onayı geri aldı/, 'Deneme neden']] as const)('%s bütçe yalnız okunur: durumu yazar, tutar ve işlem düğmesi yoktur', async (durum, islem, ad, olay, neden) => {
    sunucu(cevap(butce({ durum, olaylar: [{ islem, kisi: { id: 2, ad: 'Deneme Müdür' }, zaman: '2026-10-02T07:00:00.000Z', neden }] }), { eskidenDolacak: 3 }));
    await ac({ ...GIREN, butceOnayla: true });
    expect(screen.getAllByText(ad).length).toBeGreaterThan(0);
    expect(screen.getAllByText(olay).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Personel, Oca')).toBeNull();
    for (const d of [/Onaya gönder/, 'Geri çek', 'Geri gönder', /doldur/i]) expect(screen.queryByRole('button', { name: d })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Onayı geri al' }) !== null).toBe(durum === 'onayli');
  });

  const olayli = (durum: YilButcesi['durum'], islem: YilButcesi['olaylar'][number]['islem'], neden: string | null) =>
    cevap(butce({ durum, olaylar: [{ islem, kisi: { id: 2, ad: 'Deneme Müdür' }, zaman: '2026-10-03T07:00:00.000Z', neden }] }));

  it('onaylayan toplamı görerek, isteğe bağlı notla onaylar; bütün finans verisi yeniden okunur', async () => {
    const yazmalar = sunucu(olayli('onayda', 'gonder', null), () => ({ sonra: olayli('onayli', 'onayla', null) }));
    await ac(ONAYLAYAN);
    const yenile = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    const pencere = within(screen.getByRole('dialog', { name: '2027 bütçesi onaylansın mı?' }));
    expect(pencere.getByText(/Satın Alma birimleri ve İK departmanları/)).toBeTruthy();
    const onayla = pencere.getByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    expect(onayla.disabled).toBe(false);
    fireEvent.change(pencere.getByLabelText(/^Not/), { target: { value: ' x ' } });
    expect(onayla.disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/^Not/), { target: { value: '  ' } });
    fireEvent.click(onayla);
    expect(await screen.findByRole('button', { name: 'Onayı geri al' })).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/5/onayla', govde: { surum: 3, not: null } }]);
    expect(yenile).toHaveBeenCalledWith({ queryKey: ['finans'] });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('onay nedenle geri alınır; ekran nedeni ve eski bütçenin geçerli olduğunu yazar; giren yeni sürüm açar', async () => {
    let yazmalar = sunucu(olayli('onayli', 'onayla', null), () => ({ sonra: olayli('geri_alindi', 'onay_geri_al', 'Yatırım eksik') }));
    await ac(ONAYLAYAN);
    fireEvent.click(screen.getByRole('button', { name: 'Onayı geri al' }));
    const pencere = within(screen.getByRole('dialog'));
    const dugme = pencere.getByRole<HTMLButtonElement>('button', { name: 'Onayı geri al' });
    expect(dugme.disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/^Neden/), { target: { value: 'Yatırım eksik' } });
    fireEvent.click(dugme);
    expect(await screen.findByText('Deneme Müdür: Yatırım eksik', { selector: 'div' })).toBeTruthy();
    expect(screen.getByText(/Şimdi eski bütçe tutarları geçerli/)).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/5/onay-geri-al', govde: { surum: 3, neden: 'Yatırım eksik' } }]);
    expect(screen.queryByRole('button', { name: 'Yeni sürüm aç' })).toBeNull();
    cleanup();
    yazmalar = sunucu(olayli('geri_alindi', 'onay_geri_al', 'Yatırım eksik'), () => ({ sonra: cevap(butce({ id: 6, surumNo: 2 })) }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni sürüm aç' }));
    expect(await screen.findByLabelText('Personel, Oca')).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/ac', govde: { yil: 2027 } }]);
  });

  it('eski tutarlardan doldurma yalnız Şirket geneli taslağında ve boş ay varken çıkar', async () => {
    const yazmalar = sunucu(cevap(butce(), { eskidenDolacak: 9 }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Eski tutarlardan doldur' }));
    expect(screen.getByText(/9 boş ayına yazılır/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Doldur' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/5/eskiden-doldur', govde: { surum: 3 } }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: '4' } });
    expect(screen.queryByRole('button', { name: 'Eski tutarlardan doldur' })).toBeNull();
  });
});

describe('Onaylı bütçeyi değiştirme (4947 dilim 7)', () => {
  const SURUM1 = { surumNo: 1, durum: 'onayli', tur: 'ilk', baslangicAyi: null } as const;
  const ONCEKI = { surumNo: 1, hucreler: [h(null, 'personel', 1, '1000.00'), h(null, 'personel', 8, '1000.00'), h(4, 'egitim', 9, '500.00')] };
  const degisen = (y: Partial<YilButcesi> = {}, ek: Partial<YilButcesiCevabi> = {}) => {
    const b = butce({ id: 6, surumNo: 2, tur: 'revizyon', baslangicAyi: 7, onceki: ONCEKI, hucreler: [h(null, 'personel', 1, '1000.00'), h(null, 'personel', 8, '1200.50'), h(4, 'egitim', 9, '300.00')], ...y });
    return cevap(b, { surumler: [{ surumNo: 2, durum: b.durum, tur: b.tur, baslangicAyi: b.baslangicAyi }, SURUM1], gecerliSurumNo: 1, ...ek });
  };
  const onayli = (ek: Partial<YilButcesiCevabi> = {}) => cevap(butce({ durum: 'onayli' }), ek);

  it('giren başlangıç ayını seçip değişiklik açar; onaylayan açamaz', async () => {
    const yazmalar = sunucu(onayli(), () => ({ sonra: degisen() }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Bütçeyi değiştir' }));
    const pencere = within(screen.getByRole('dialog'));
    fireEvent.change(pencere.getByLabelText('Hangi aydan itibaren'), { target: { value: '7' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Yeni sürüm aç' }));
    expect(await screen.findByText('Ara dönem revizyonu, Temmuz ayından itibaren')).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/degisiklik', govde: { yil: 2027, tur: 'revizyon', baslangicAyi: 7 } }]);
    cleanup();
    sunucu(onayli());
    await ac(ONAYLAYAN);
    expect(screen.queryByRole('button', { name: 'Bütçeyi değiştir' })).toBeNull();
  });

  it('değişikliğin türü seçilir; aktarımda tutar elle yazılmaz, yalnız Aktar ile taşınır; ek ödenekte Aktar yoktur', async () => {
    const yazmalar = sunucu(onayli(), () => ({ sonra: degisen({ tur: 'aktarim' }) }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Bütçeyi değiştir' }));
    fireEvent.change(screen.getByLabelText('Ne yapılacak'), { target: { value: 'aktarim' } });
    expect(within(screen.getByRole('dialog')).getByText(/her ayın toplamı aynı kalır/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni sürüm aç' }));
    expect(await screen.findByRole('button', { name: 'Aktar' })).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/degisiklik', govde: { yil: 2027, tur: 'aktarim', baslangicAyi: 1 } }]);
    expect(screen.queryByLabelText('Personel, Ağu')).toBeNull();
    cleanup();
    sunucu(degisen({ tur: 'ek_odenek' }));
    await ac(GIREN);
    expect(kutu('Personel, Ağu').value).toBe('1.200,50');
    expect(screen.queryByLabelText('Gelir, Ağu')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Tutarı kalan aylara böl' })).toHaveLength(KALEMLER.length - 1);
    expect(screen.queryByText('Ek ödenekte azaltılmaz')).toBeNull();
    for (const t of ['999,99', '']) {
      fireEvent.change(kutu('Personel, Ağu'), { target: { value: t } });
      expect(screen.getByText('Ek ödenekte azaltılmaz')).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.queryByRole('button', { name: 'Aktar' })).toBeNull();
    cleanup();
    sunucu(degisen({ tur: 'aktarim', durum: 'onayda' }));
    await ac(ONAYLAYAN);
    expect(screen.queryByRole('button', { name: 'Aktar' })).toBeNull();
  });

  it('aktarım kaynağın seçilen aylardaki bütçesini gösterir; aşan tutar ve aynı taraf aktarılmaz; kapatılmış birim yalnız kaynaktır', async () => {
    const yazmalar = sunucu(degisen({ hucreler: [h(null, 'personel', 8, '1200.50'), h(null, 'personel', 9, '100.00'), h(9, 'egitim', 9, '300.00')] }, { birimler: [{ no: 4, ad: 'Deneme Birim', kapali: false }, { no: 9, ad: 'Kapalı Birim', kapali: true }] }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Aktar' }));
    const p = within(screen.getByRole('dialog'));
    const sec = (ad: string, value: string) => fireEvent.change(p.getByLabelText(new RegExp(`^${ad}`)), { target: { value } });
    const aktarDugmesi = () => p.getByRole<HTMLButtonElement>('button', { name: /^Aktar/ });
    expect([...p.getByLabelText<HTMLSelectElement>('Nereden, birim').options].map((o) => o.text)).toEqual(['Şirket geneli', 'Deneme Birim', 'Kapalı Birim']);
    expect([...p.getByLabelText<HTMLSelectElement>('Nereye, birim').options].map((o) => o.text)).toEqual(['Şirket geneli', 'Deneme Birim']);
    expect([...p.getByLabelText<HTMLSelectElement>('İlk ay').options][0]!.text).toBe('Temmuz');
    fireEvent.click(aktarDugmesi());
    for (const ileti of ['Kaynak kalemi seçin.', 'Hedef kalemi seçin.', 'Tutarı yazın.']) expect(p.getByText(ileti)).toBeTruthy();
    sec('Nereden, kalem', 'personel');
    expect(p.getByText(/Bu aylarda ₺1.300,50 bütçe var/)).toBeTruthy();
    sec('Son ay', '8');
    sec('Nereye, kalem', 'personel');
    sec('Toplam tutar', '1200,51');
    expect(p.getByText('Aynı birim ve kaleme aktarılmaz.')).toBeTruthy();
    expect(p.getByText('Bu aylarda ₺1.200,50 bütçe var.')).toBeTruthy();
    sec('Nereye, birim', '4');
    expect(p.queryByText('Aynı birim ve kaleme aktarılmaz.')).toBeNull();
    for (const [t, ileti] of [['1200,51', 'Bu aylarda ₺1.200,50 bütçe var.'], ['0', 'Tutar sıfırdan büyük olmalı.'], ['', 'Tutarı yazın.'], ['x', 'Örnek: 12.500,50'], ['-5', 'Örnek: 12.500,50'], ['1,234', 'Örnek: 12.500,50']] as const) {
      sec('Toplam tutar', t);
      fireEvent.click(aktarDugmesi());
      expect(p.getByText(ileti), t).toBeTruthy();
    }
    expect(yazmalar).toEqual([]);
    sec('Toplam tutar', '1200,50');
    fireEvent.click(aktarDugmesi());
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/6/aktar', govde: { surum: 3, kaynak: { birimNo: null, kalem: 'personel' }, hedef: { birimNo: 4, kalem: 'personel' }, tutar: 1200.5, aylar: [7, 8] } }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('aktarma reddi yalnız pencerede yazar, ayrıca bildirim çıkmaz', async () => {
    sunucu(degisen({ hucreler: [h(null, 'personel', 8, '1200.50')] }), () => ({ durum: 409, govde: { kod: 'CAKISMA', mesaj: 'ORN bütçe onaya gönderildi.' } }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Aktar' }));
    const p = within(screen.getByRole('dialog'));
    for (const [ad, value] of [['Nereden, kalem', 'personel'], ['Nereye, birim', '4'], ['Nereye, kalem', 'personel'], ['Toplam tutar', '1']] as const) fireEvent.change(p.getByLabelText(new RegExp(`^${ad}`)), { target: { value } });
    fireEvent.click(p.getByRole('button', { name: /^Aktar/ }));
    expect(await p.findByText('ORN bütçe onaya gönderildi.')).toBeTruthy();
    expect(screen.getAllByText('ORN bütçe onaya gönderildi.')).toHaveLength(1);
  });

  it('başlangıçtan önceki ay yazılmaz, değişen kutunun altında önceki tutar durur; aylara bölme yalnız kalan aylara yazar', async () => {
    sunucu(degisen());
    await ac(GIREN);
    expect(screen.queryByLabelText('Personel, Haz')).toBeNull();
    expect(kutu('Personel, Ağu').value).toBe('1.200,50');
    const onceki = () => [...document.querySelectorAll('.tc-fc-yb-ay .tc-fc-yb-onceki')].map((x) => x.textContent);
    expect(onceki()).toEqual(['Önce 1.000']);
    fireEvent.change(kutu('Personel, Tem'), { target: { value: '5' } });
    expect(onceki()).toEqual(['Önce boş', 'Önce 1.000']);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Tutarı kalan aylara böl' })[1]!);
    const pencere = within(screen.getByRole('dialog'));
    fireEvent.change(pencere.getAllByRole('textbox')[0]!, { target: { value: '605' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Aylara böl' }));
    expect(screen.getByText('6 tutar kaydedilmedi')).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Sürüm').disabled).toBe(true);
  });

  it('ne değiştiğini, farkı ve kullanılan tutarın altına inen kalemi yazar; gerekçesiz gönderilmez', async () => {
    const yazmalar = sunucu(degisen({}, { kullanilan: [{ birimNo: 4, kalem: 'egitim', tutar: '400.00' }, { birimNo: null, kalem: 'personel', tutar: '10.00' }] }));
    await ac(GIREN);
    const fark = within(screen.getByRole('region', { name: 'Ne değişiyor' })).getAllByRole('listitem').map((x) => x.textContent);
    expect(fark).toEqual(['Şirket geneli, Personel₺2.200,50önce ₺2.000; +₺200,50', 'Deneme Birim, EğitimKullanılan tutarın altında: ₺400 kullanıldı₺300önce ₺500; -₺200']);
    fireEvent.click(screen.getByRole('button', { name: 'Onaya gönder' }));
    const pencere = within(screen.getByRole('dialog'));
    expect(pencere.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/^Gerekçe/), { target: { value: 'Yeni işe alım' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/6/gonder', govde: { surum: 3, gerekce: 'Yeni işe alım' } }]));
  });

  it('değişmemiş sürüm gönderilmez; yılın aynı toplamı aylar arasında kayarsa bu da yazar', async () => {
    sunucu(degisen({ hucreler: ONCEKI.hucreler }));
    await ac(GIREN);
    expect(screen.getByText('Tutarlar sürüm 1 ile aynı.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    cleanup();
    sunucu(degisen({ hucreler: [h(null, 'personel', 1, '1000.00'), h(null, 'personel', 9, '1000.00'), h(4, 'egitim', 9, '500.00')] }));
    await ac(GIREN);
    expect(screen.getByText(/yıl toplamı aynı, aylar değişti/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(false);
  });

  it('değişiklikten vazgeçilir; bunun adı kaydedilmemiş tutarı bırakmaktan ayrıdır', async () => {
    const yazmalar = sunucu(degisen(), () => ({ sonra: onayli() }));
    await ac(GIREN);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikten vazgeç' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Değişiklikten vazgeç' }));
    expect(await screen.findByRole('button', { name: 'Bütçeyi değiştir' })).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/6/vazgec', govde: { surum: 3 } }]);
  });

  it('onaylayan pencerede farkı ve gerekçeyi görür; onaylanınca hangi sürüme dönüleceği yazar', async () => {
    const yazmalar = sunucu(degisen({ durum: 'onayda', olaylar: [{ islem: 'gonder', kisi: KISI, zaman: '2026-10-02T07:00:00.000Z', neden: 'Yeni işe alım' }] }));
    await ac(ONAYLAYAN);
    expect(screen.getByText(/Onaylanana kadar sürüm 1 geçerlidir/)).toBeTruthy();
    expect(screen.getByText('Ara dönem revizyonu, Temmuz ayından itibaren')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    const pencere = within(screen.getByRole('dialog', { name: '2027 bütçesinin değişikliği onaylansın mı?' }));
    expect(pencere.getAllByRole('listitem')).toHaveLength(2);
    expect(pencere.getByText('Ara dönem revizyonu, Temmuz ayından itibaren')).toBeTruthy();
    expect(pencere.getByText('Gerekçe: Yeni işe alım')).toBeTruthy();
    expect(pencere.getByText(/sürüm 1 yeniden geçerli olur/)).toBeTruthy();
    expect(pencere.queryByText(/Eski bütçe tutarları kilitlenir/)).toBeNull();
    fireEvent.click(pencere.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/6/onayla', govde: { surum: 3, not: null } }]));
  });

  it('sürüm seçilince o sürüm istenir; açık değişiklik varken geçerli sürümün onayı geri alınmaz ve ikinci değişiklik açılmaz', async () => {
    sunucu(degisen());
    await ac({ ...GIREN, butceOnayla: true });
    sunucu(onayli({ surumler: degisen().surumler }));
    fireEvent.change(screen.getByLabelText('Sürüm'), { target: { value: '1' } });
    expect(await screen.findByText('Sürüm 2, taslak')).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toContain('/api/finans/yil-butcesi?yil=2027&surumNo=1');
    expect(screen.getAllByRole('option').map((o) => o.textContent).filter((x) => /^\d:/.test(x ?? ''))).toEqual(['2: taslak, ara dönem revizyonu', '1: geçerli']);
    for (const d of ['Bütçeyi değiştir', 'Onayı geri al']) expect(screen.queryByRole('button', { name: d })).toBeNull();
  });

  it('eski sürüm yalnız okunur; onayı geri alınan değişiklikten sonra önceki sürümün geçerli olduğu yazar', async () => {
    const surumler = [{ surumNo: 2, durum: 'geri_alindi', tur: 'revizyon', baslangicAyi: 7 }, SURUM1] as const;
    sunucu(degisen({ durum: 'geri_alindi', olaylar: [{ islem: 'onay_geri_al', kisi: KISI, zaman: '2026-10-02T07:00:00.000Z', neden: 'Deneme neden' }] }, { surumler: [...surumler] }));
    await ac({ ...GIREN, butceOnayla: true });
    expect(screen.getByText('Şimdi sürüm 1 geçerli.')).toBeTruthy();
    for (const d of ['Yeni sürüm aç', 'Bütçeyi değiştir', 'Onayı geri al', 'Onaya gönder']) expect(screen.queryByRole('button', { name: d })).toBeNull();
    cleanup();
    sunucu(cevap(butce({ durum: 'onayli', surumNo: 2, tur: 'revizyon', baslangicAyi: 7, onceki: ONCEKI }), { surumler: [{ ...surumler[0], durum: 'onayli' }, SURUM1] }));
    await ac(ONAYLAYAN);
    fireEvent.click(screen.getByRole('button', { name: 'Onayı geri al' }));
    expect(screen.getByText(/Ekranlar sürüm 1 tutarlarına döner/)).toBeTruthy();
  });
});

describe('Yıl bütçesi değişikliğinde ay ve yıl dönümü', () => {
  const acik = (durum: 'taslak' | 'onayda', degisebilenIlkAy: number | null) => {
    const b = butce({ id: 6, surumNo: 2, durum, tur: 'revizyon', baslangicAyi: 6, onceki: { surumNo: 1, hucreler: [] } });
    return cevap(b, { surumler: [{ surumNo: 2, durum, tur: 'revizyon', baslangicAyi: 6 }, { surumNo: 1, durum: 'onayli', tur: 'ilk', baslangicAyi: null }], gecerliSurumNo: 1, degisebilenIlkAy });
  };
  it('ay dönünce gönderilmez, başlangıç içinde bulunulan aya alınır', async () => {
    const yazmalar = sunucu(acik('taslak', 8));
    await ac(GIREN);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Başlangıcı Ağustos ayına al' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/6/baslangic', govde: { surum: 3 } }]));
  });
  it('5053: onay beklerken biten ayın tutarı değişiyorsa onaylanmaz, geri gönderilir; değişmiyorsa onaylanır', async () => {
    const v = acik('onayda', 8);
    sunucu(v);
    await ac(ONAYLAYAN);
    expect(screen.getByText(/o ayın tutarını değiştiriyor; onaylanmaz/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Geri gönder' }).disabled).toBe(false);
    cleanup();
    // Yalnız içinde bulunulan ay değişmiş: bitmiş aylar aynı.
    sunucu({ ...v, butce: { ...v.butce!, onceki: { surumNo: 1, hucreler: v.butce!.hucreler }, hucreler: [...v.butce!.hucreler, h(null, 'personel', 8, '5.00')] } });
    await ac(ONAYLAYAN);
    expect(screen.getByText(/aynı olduğu için onaylanabilir/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla' }).disabled).toBe(false);
  });
  it('5053: geri alınınca bitmiş ayın bütçesi değişecekse onay geri alınmaz: revizyonda ve ilk bütçede', async () => {
    const onayli = (degisebilenIlkAy: number) => { const v = acik('taslak', degisebilenIlkAy), hucreler = [h(null, 'personel', 7, '5.00')]; return { ...v, gecerliSurumNo: 2, butce: { ...v.butce!, durum: 'onayli' as const, hucreler }, surumler: v.surumler.map((s) => ({ ...s, durum: 'onayli' as const })) }; };
    sunucu(onayli(8));
    await ac(ONAYLAYAN);
    expect(screen.queryByRole('button', { name: 'Onayı geri al' })).toBeNull();
    expect(screen.getByText(/onay geri alınmaz/)).toBeTruthy();
    cleanup();
    sunucu(onayli(7));
    await ac(ONAYLAYAN);
    expect(screen.getByRole('button', { name: 'Onayı geri al' })).toBeTruthy();
    expect(screen.queryByText(/onay geri alınmaz/)).toBeNull();
    // Yılın ilk bütçesi: geri alınsa yıl bütçesiz kalırdı.
    for (const [ilkAcikAy, sayi] of [[1, 1], [2, 0]] as const) {
      cleanup();
      sunucu(cevap(butce({ durum: 'onayli' }), { degisebilenIlkAy: ilkAcikAy }));
      await ac(ONAYLAYAN);
      expect(screen.queryAllByRole('button', { name: 'Onayı geri al' })).toHaveLength(sayi);
      expect(screen.queryAllByText(/onay geri alınmaz/)).toHaveLength(1 - sayi);
    }
    // Onaylayan, geri dönüşü olmayan onayı pencerede okur.
    for (const [ilkAcikAy, metin] of [[1, /ocak bitmeden onayı geri alırsanız/], [2, /bitmiş ay olduğu için bu onay geri alınmaz/]] as const) {
      cleanup();
      sunucu(cevap(butce({ durum: 'onayda' }), { degisebilenIlkAy: ilkAcikAy }));
      await ac(ONAYLAYAN);
      fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
      expect(within(screen.getByRole('dialog')).getByText(metin)).toBeTruthy();
    }
  });
  it('5053: onayı geri alınan yılın yeni bütçesinde bitmiş ay yazılmaz; ay dönünce başlangıç alınır, yıl bitince yeni sürüm açılmaz', async () => {
    const yeni = (degisebilenIlkAy: number) => cevap(butce({ id: 6, surumNo: 2, baslangicAyi: 6, onceki: { surumNo: 1, hucreler: butce().hucreler } }), { surumler: [{ surumNo: 2, durum: 'taslak', tur: 'ilk', baslangicAyi: 6 }, { surumNo: 1, durum: 'geri_alindi', tur: 'ilk', baslangicAyi: null }], degisebilenIlkAy });
    sunucu(yeni(6));
    await ac(GIREN);
    expect(screen.getByText('Onaylanmış bitmiş ayların tutarı değişmez.')).toBeTruthy();
    expect(screen.queryByLabelText('Personel, May')).toBeNull();
    expect(kutu('Personel, Haz')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Değişiklikten vazgeç' })).toBeNull();
    cleanup();
    const yazmalar = sunucu(yeni(8));
    await ac(GIREN);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onaya gönder' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Başlangıcı Ağustos ayına al' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/6/baslangic', govde: { surum: 3 } }]));
    for (const [ilkAy, sayi] of [[6, 1], [null, 0]] as const) {
      cleanup();
      sunucu(cevap(butce({ durum: 'geri_alindi' }), { degisebilenIlkAy: ilkAy }));
      await ac(GIREN);
      expect(screen.queryAllByRole('button', { name: 'Yeni sürüm aç' })).toHaveLength(sayi);
      expect(screen.queryAllByText(/taşınır\. Bitmiş ayların tutarı değişmez/)).toHaveLength(sayi);
      expect(screen.queryAllByText(/Bitmiş yıla yeni sürüm açılmaz/)).toHaveLength(1 - sayi);
    }
  });
  it('bitmiş yılda değişiklik açılmaz, açık kalandan yalnız vazgeçilir', async () => {
    sunucu(acik('taslak', null));
    await ac(GIREN);
    expect(screen.getByText(/bu değişiklikten vazgeçin/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Başlangıcı/ })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Değişiklikten vazgeç' }).disabled).toBe(false);
    cleanup();
    sunucu(cevap(butce({ durum: 'onayli' }), { degisebilenIlkAy: null }));
    await ac(GIREN);
    expect(screen.queryByRole('button', { name: 'Bütçeyi değiştir' })).toBeNull();
  });
});

describe('Yıl bütçesi hesapları', () => {
  it('tutar okuma: virgül ondalık, nokta binlik; boş silme, sıfır tutardır', () => {
    expect(['', ' ', '0', '1.250', '12.500,5', '12500,50', '12.5', 'abc', '-5', '1,234'].map(tutarOku)).toEqual([null, null, 0, 1250, 12500.5, 12500.5, undefined, undefined, undefined, undefined]);
  });
  it('okunamayan kutular adıyla yazılır, ikiden fazlası sayıyla', () => {
    const t = (...a: string[]) => new Map(a.map((x) => [x, { metin: '1.2' }] as const));
    expect(okunmayanlar(new Map([['personel:1', { metin: '' }], ['personel:2', { metin: '0' }]]))).toBeNull();
    expect(okunmayanlar(t('egitim:12', 'personel:1'))).toBe('Personel, Oca; Eğitim, Ara');
    expect(okunmayanlar(t('personel:1', 'egitim:1', 'yatirim:2', 'yatirim:3'))).toBe('Personel, Oca; Eğitim, Oca ve 2 tutar daha');
  });
  it('aylara bölme toplamı korur, kuruş aralığa kalır', () => {
    for (const t of [0, 7, 1000, 1200, 999999.99]) {
      const a = aylaraBol(t).map((x) => x.tutar);
      expect(a).toHaveLength(12);
      expect(Math.round(a.reduce((x, y) => x + y, 0) * 100)).toBe(Math.round(t * 100));
      expect(a.every((x) => x >= 0)).toBe(true);
    }
  });
  it('kalan aylara bölme başlangıçtan önceye yazmaz', () => {
    expect(aylaraBol(605, 7).map((x) => [x.ay, x.tutar])).toEqual([[7, 100], [8, 100], [9, 100], [10, 100], [11, 100], [12, 105]]);
    expect(aylaraBol(9.5, 12)).toEqual([{ ay: 12, tutar: 9.5 }]);
  });
  it('toplam birimleri toplar; hiç tutarı olmayan kalem ve özet boştur', () => {
    const t = birimTutarlari(butce().hucreler, 'toplam');
    expect([kalemToplami(t, 'personel'), kalemToplami(t, 'yatirim'), ozetToplamlari(t)]).toEqual([1250.5, null, { gelir: 9000, gider: 1250.5, yatirim: null }]);
    expect(kalemToplami(birimTutarlari(butce().hucreler, '4'), 'personel')).toBe(250.5);
    expect(ozetToplamlari(birimTutarlari([...butce().hucreler, h(4, 'yatirim', 1, '500.00')], 'toplam'))).toEqual({ gelir: 9000, gider: 1250.5, yatirim: 500 });
  });
  it('yıl seçimi eylülden sonra gelecek yılı açar, 2027 öncesini göstermez', () => {
    expect([yilSecenekleri('2026-03-15'), yilSecenekleri('2026-10-15'), yilSecenekleri('2027-03-01')]).toEqual([{ yillar: [2027], ilk: 2027 }, { yillar: [2027], ilk: 2027 }, { yillar: [2027, 2028], ilk: 2027 }]);
  });
});
