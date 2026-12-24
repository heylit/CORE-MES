import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { YilButcesi, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { json } from '../test-ortak.tsx';
import type { FinansYetkisi } from '../veri.ts';
import { Butce } from './index.tsx';
import { ekranAc, OKUR, tuvalsiz } from './test-yardim.tsx';
import { aylaraBol, birimTutarlari, kalemToplami, okunmayanlar, ozetToplamlari, tutarOku, yilSecenekleri } from './yil-butcesi.ts';

beforeEach(tuvalsiz);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const GIREN: FinansYetkisi = { ...OKUR, butceYaz: true };
const ONAYLAYAN: FinansYetkisi = { ...OKUR, butceOnayla: true };
const KISI = { id: 1, ad: 'Deneme Giren' };
const h = (birimNo: number | null, kalem: YilButcesi['hucreler'][number]['kalem'], ay: number, tutar: string) => ({ birimNo, kalem, ay, tutar });
const butce = (y: Partial<YilButcesi> = {}): YilButcesi => ({
  id: 5, yil: 2027, surumNo: 1, durum: 'taslak', surum: 3, hazirlayan: KISI, olusturma: '2026-10-01T07:00:00.000Z', olaylar: [],
  hucreler: [h(null, 'personel', 1, '1000.00'), h(null, 'personel', 2, '0.00'), h(4, 'personel', 1, '250.50'), h(4, 'gelir', 1, '9000.00')], ...y,
});
const cevap = (b: YilButcesi | null, ek: Partial<YilButcesiCevabi> = {}): YilButcesiCevabi => ({ yil: 2027, butce: b, birimler: [{ no: 4, ad: 'Deneme Birim', kapali: false }], eskidenDolacak: 0, ...ek });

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
      const a = aylaraBol(t);
      expect(a).toHaveLength(12);
      expect(Math.round(a.reduce((x, y) => x + y, 0) * 100)).toBe(Math.round(t * 100));
      expect(a.every((x) => x >= 0)).toBe(true);
    }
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
