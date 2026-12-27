import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { EntegrasyonAkisi, EntegrasyonGunlukCevabi, EntegrasyonKomutCevabi, EntegrasyonYonetimiCevabi } from '#paylasilan/sozlesme/entegrasyon.ts';
import { BildirimSaglayici, EntegrasyonYonetimi } from './index.ts';

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['ayarlar.yaz'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: [] };

const akis = (ek: Partial<EntegrasyonAkisi> & Pick<EntegrasyonAkisi, 'anahtar' | 'ad' | 'yon'>): EntegrasyonAkisi => ({
  ne: 'ORN belge', acikAyari: `logo.${ek.anahtar}-okumasi`, acik: true, siklikAyari: null, siklik: null, siklikSecenekleri: [], simdiOkunabilir: false,
  okunuyor: false, sonrakiTur: null, son: null, bekleyen: null, ...ek,
});

// Sunucunun 3445 cevabı biçiminde (sözleşme tipine uyar); ORN- sentetik.
const YONETIM: EntegrasyonYonetimiCevabi = {
  baglanti: { anaAyar: 'logo.baglanti', acik: true, tanimli: true, karsiUc: 'Logo yardımcısı (127.0.0.1)', sonTest: null },
  akislar: [
    akis({
      anahtar: 'mal-kabul', ad: 'Mal kabul', yon: 'okuma', siklikAyari: 'logo.mal-kabul-sikligi', siklik: '15dk', siklikSecenekleri: ['elle', '5dk', '15dk', '60dk'],
      simdiOkunabilir: true, sonrakiTur: '2026-11-19T08:15:00.000Z', son: { zaman: '2026-11-19T08:00:00.000Z', sonuc: 'tamam', ileti: null },
    }),
    akis({ anahtar: 'fatura', ad: 'Faturalar', yon: 'okuma', acik: false, siklikAyari: 'logo.fatura-sikligi', siklik: '15dk', siklikSecenekleri: ['elle', '15dk'] }),
    akis({ anahtar: 'satin-alma', ad: 'Satın alma', yon: 'yazma', bekleyen: 2, son: { zaman: '2026-11-19T07:00:00.000Z', sonuc: 'hata', ileti: 'Belge 7: Reddedildi' } }),
  ],
  gunluk: [],
  bugunHata: 1,
};
const GUNLUK: EntegrasyonGunlukCevabi = {
  satirlar: [{ id: 9, zaman: '2026-11-19T08:00:00.000Z', akis: 'mal-kabul', akisAdi: 'Mal kabul', yon: 'okuma', sonuc: 'tamam', sayi: 4, ileti: null }],
  dahaVar: false,
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; yontem: string; govde: unknown }

function sunucuKur(kullanici: Kullanici, yonetim: EntegrasyonYonetimiCevabi = YONETIM, gunluk: EntegrasyonGunlukCevabi = GUNLUK) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/logo/yonetim') return json(200, yonetim);
    if (yol.startsWith('/logo/yonetim/gunluk')) return json(200, gunluk);
    if (yol === '/logo/yonetim/akislar/mal-kabul/simdi-oku') return json(200, { sonuc: 'tamam', ileti: 'Mal kabul bir dakika içinde okunacak.' } satisfies EntegrasyonKomutCevabi);
    if (yol === '/logo/yonetim/baglanti-testi') return json(200, { sonuc: 'tamam', ileti: 'Yardımcı bu paketin kaynağından derlenmiş.' } satisfies EntegrasyonKomutCevabi);
    if (yol.startsWith('/ayarlar/') && yontem === 'POST') return json(200, {});
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return cagrilar;
}

const Adres = () => <output aria-label="adres">{useLocation().search}</output>;
function ac(adres = '/logo') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><EntegrasyonYonetimi ad="Logo" kok="/logo" /><Adres /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const satirlar = () => within(screen.getByRole('table', { name: 'Akışlar' })).getAllByRole('row');
const satirMetinleri = () => satirlar().map((r) => r.textContent ?? '');

describe('Entegrasyon yönetimi (3445, 4091 a)', () => {
  it('bağlantı tek şeritte; adres yerine yalnız "tanımlı" yazar; ilk akışın ayrıntısı ve günlüğü açılır', async () => {
    sunucuKur(YONETICI);
    ac();
    const serit = await screen.findByRole('region', { name: 'Logo bağlantısı' });
    expect(within(serit).getByText(/Sunucu ayarında tanımlı/)).toBeTruthy();
    const ozet = within(serit).getByRole('status');
    expect(ozet.textContent).toContain('1/2 okuma açık');
    expect(ozet.textContent).toContain('2 gönderim bekliyor');
    // Hatalı akış (Satın alma) en üstte olduğu için ilk açılan ayrıntı onundur.
    const ayrinti = screen.getByRole('region', { name: 'Satın alma ayrıntısı' });
    expect(within(ayrinti).getByText(/Belge 7: Reddedildi/)).toBeTruthy();
    expect(screen.queryByText('Bütün akışlar')).toBeNull();
  });

  it('hatalı akış yönüne bakılmaksızın tablonun en üstünde "Hatalı" grubundadır', async () => {
    sunucuKur(YONETICI);
    ac();
    await screen.findByRole('table', { name: 'Akışlar' });
    const metin = satirMetinleri();
    const hatali = metin.findIndex((m) => m.startsWith('Hatalı'));
    const satin = metin.findIndex((m) => m.includes('Satın alma'));
    const okumalar = metin.findIndex((m) => m.startsWith('Okumalar'));
    expect(hatali).toBeGreaterThanOrEqual(0);
    expect(hatali).toBeLessThan(satin);
    expect(satin).toBeLessThan(okumalar);
  });

  it('sıklık, aç/kapat ve "Şimdi oku" satırdadır; ayar genel uçtan ekranın gördüğü değerle, okuma yönetim ucundan gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac();
    fireEvent.change(await screen.findByLabelText('Mal kabul sıklığı'), { target: { value: '5dk' } });
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/ayarlar/logo.mal-kabul-sikligi/degistir')?.govde).toEqual({ deger: '5dk', beklenen: '15dk' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Mal kabul açık' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/ayarlar/logo.mal-kabul-okumasi/degistir')?.govde).toEqual({ deger: false, beklenen: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Şimdi oku: Mal kabul' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/logo/yonetim/akislar/mal-kabul/simdi-oku' && c.yontem === 'POST')).toBe(true));
    // Satırdaki denetime basmak o akışın ayrıntısını da açar (sonucu günlükte görülür).
    expect(screen.getByRole('region', { name: 'Mal kabul ayrıntısı' })).toBeTruthy();
  });

  it('akış araması adreste durur: adresle açılınca süzülü gelir, yazılan adrese girer (5237)', async () => {
    sunucuKur(YONETICI);
    ac('/logo?akis-ara=mal');
    await screen.findByRole('table', { name: 'Akışlar' });
    expect([satirMetinleri().some((m) => m.includes('Mal kabul')), satirMetinleri().some((m) => m.includes('Satın alma'))]).toEqual([true, false]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Akış ara' }), { target: { value: 'satın' } });
    await waitFor(() => { expect(new URLSearchParams(screen.getByLabelText('adres').textContent ?? '').get('akis-ara')).toBe('satın'); });
    expect([satirMetinleri().some((m) => m.includes('Mal kabul')), satirMetinleri().some((m) => m.includes('Satın alma'))]).toEqual([false, true]);
  });

  it('kapalı okumada sıklık ve "Şimdi oku" pasif; yazma akışında sıklık seçimi ve "Şimdi oku" yoktur; satıra basınca ayrıntı değişir', async () => {
    sunucuKur(YONETICI);
    ac();
    expect(((await screen.findByLabelText('Faturalar sıklığı')) as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Şimdi oku: Faturalar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Satın alma sıklığı')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Şimdi oku: Satın alma' })).toBeNull();
    fireEvent.click(within(screen.getByRole('table', { name: 'Akışlar' })).getByText('Faturalar'));
    const ayrinti = screen.getByRole('region', { name: 'Faturalar ayrıntısı' });
    expect(within(ayrinti).getByText(/önce açınca çalışır/)).toBeTruthy();
  });

  it('4154: ucu yardımcıda olmayan okuma "Yardımcıda yok" rozetiyle görünür, "Şimdi oku" pasif; ayrıntıda neden yazar', async () => {
    sunucuKur(YONETICI, {
      ...YONETIM,
      akislar: [
        ...YONETIM.akislar,
        akis({ anahtar: 'fatura-listesi', ad: 'Fatura listesi', yon: 'okuma', siklikAyari: 'logo.fatura-listesi-sikligi', siklik: '15dk', siklikSecenekleri: ['elle', '15dk'], yardimcidaYok: true }),
      ],
    });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Akışlar' });
    const satir = within(tablo).getByText('Fatura listesi').closest('tr')!;
    expect(within(satir).getByText('Yardımcıda yok')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Şimdi oku: Fatura listesi' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(within(tablo).getByText('Mal kabul').closest('tr')!).queryByText('Yardımcıda yok')).toBeNull();
    fireEvent.click(within(tablo).getByText('Fatura listesi'));
    const ayrinti = screen.getByRole('region', { name: 'Fatura listesi ayrıntısı' });
    expect(within(ayrinti).getByText(/yardımcıda henüz yok/)).toBeTruthy();
  });

  it('4619: sunucu uyarı verdiyse satırda uyarı metni ve "Dikkat" rozeti, ayrıntıda uyarı; uyarısız satırda yok', async () => {
    const uyari = 'Adetler kendiliğinden gelmez; sıklığı 5 dk yapın.';
    sunucuKur(YONETICI, {
      ...YONETIM,
      akislar: [...YONETIM.akislar, akis({ anahtar: 'is-emri-durumu', ad: 'Üretim sayıları', yon: 'okuma', siklikAyari: 'smartes.is-emri-durumu-sikligi', siklik: 'elle', siklikSecenekleri: ['elle', '5dk'], uyari })],
    });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Akışlar' });
    const satir = within(tablo).getByText('Üretim sayıları').closest('tr')!;
    expect(within(satir).getByText(uyari)).toBeTruthy();
    expect(within(satir).getByText('Dikkat')).toBeTruthy();
    expect(within(within(tablo).getByText('Mal kabul').closest('tr')!).queryByText(uyari)).toBeNull();
    fireEvent.click(within(tablo).getByText('Üretim sayıları'));
    expect(within(screen.getByRole('region', { name: 'Üretim sayıları ayrıntısı' })).getByRole('alert').textContent).toBe(uyari);
  });

  it('arama ve süzgeç tabloyu daraltır; "Bütün günlük" düğmesiyle açılır', async () => {
    sunucuKur(YONETICI);
    ac();
    await screen.findByRole('table', { name: 'Akışlar' });
    fireEvent.click(screen.getByRole('button', { name: /Kapalı 1/ }));
    await waitFor(() => expect(satirMetinleri().some((m) => m.includes('Mal kabul'))).toBe(false));
    expect(satirMetinleri().some((m) => m.includes('Faturalar'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Hepsi 3/ }));
    fireEvent.change(screen.getByLabelText('Akış ara'), { target: { value: 'satın' } });
    await waitFor(() => expect(satirMetinleri().some((m) => m.includes('Faturalar'))).toBe(false));
    expect(satirMetinleri().some((m) => m.includes('Satın alma'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Bütün günlük/ }));
    expect(await screen.findByText('Bütün akışlar')).toBeTruthy();
  });

  it('Hatalı yalnız açık akıştır; kapalı akış Kapalı süzgecindedir; boş süzgeç çizilmez; hatalı okumada "Şimdi oku" birincildir; arama açıklamada da arar', async () => {
    const hataSon = { zaman: '2026-11-19T08:00:00.000Z', sonuc: 'hata' as const, ileti: 'ORN hata' };
    sunucuKur(YONETICI, {
      ...YONETIM,
      akislar: [
        akis({ anahtar: 'mal-kabul', ad: 'Mal kabul', yon: 'okuma', simdiOkunabilir: true, son: { zaman: '2026-11-19T08:00:00.000Z', sonuc: 'tamam', ileti: null } }),
        akis({ anahtar: 'irsaliye', ad: 'İrsaliyeler', yon: 'okuma', simdiOkunabilir: true, son: hataSon }),
        akis({ anahtar: 'cari-aramasi', ad: 'Cari arama', ne: 'ORN firma kartında arama', yon: 'istek', acik: false, son: hataSon }),
      ],
    });
    ac();
    await screen.findByRole('table', { name: 'Akışlar' });
    const cip = () => within(screen.getByRole('group', { name: 'Akış süzgeci' }));
    // Boş süzgeç (yazma akışı yok) çizilmez.
    expect(cip().queryByRole('button', { name: /^Yazma/ })).toBeNull();
    expect(cip().getByRole('button', { name: 'Hatalı 1' })).toBeTruthy();
    expect(cip().getByRole('button', { name: 'Kapalı 1' })).toBeTruthy();
    // Kapalı akışın son sonucu hata olsa da Hatalı grubunda değil, kendi yönünün grubundadır.
    const metin = satirMetinleri();
    expect(metin.findIndex((m) => m.includes('Cari arama'))).toBeGreaterThan(metin.findIndex((m) => m.startsWith('Tıklayınca gidenler')));
    expect(screen.getByRole('button', { name: 'Şimdi oku: İrsaliyeler' }).className).toContain('tc-dugme-birincil');
    expect(screen.getByRole('button', { name: 'Şimdi oku: Mal kabul' }).className).toContain('tc-dugme-ikincil');
    fireEvent.click(cip().getByRole('button', { name: 'Hatalı 1' }));
    await waitFor(() => expect(satirMetinleri().some((m) => m.includes('Cari arama'))).toBe(false));
    expect(satirMetinleri().some((m) => m.includes('İrsaliyeler'))).toBe(true);
    fireEvent.click(cip().getByRole('button', { name: 'Kapalı 1' }));
    await waitFor(() => expect(satirMetinleri().some((m) => m.includes('Cari arama'))).toBe(true));
    fireEvent.click(cip().getByRole('button', { name: /Hepsi 3/ }));
    fireEvent.change(screen.getByLabelText('Akış ara'), { target: { value: 'firma kartında' } });
    await waitFor(() => expect(satirMetinleri().some((m) => m.includes('Mal kabul'))).toBe(false));
    expect(satirMetinleri().some((m) => m.includes('Cari arama'))).toBe(true);
  });

  it('"Bağlantıyı kes" önce onay ister; onaylanınca ana anahtar kapanır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Bağlantıyı kes/ }));
    expect(cagrilar.some((c) => c.yol === '/ayarlar/logo.baglanti/degistir')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, kes' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/ayarlar/logo.baglanti/degistir')?.govde).toEqual({ deger: false, beklenen: true }));
  });

  it('(ret) ayar yazamayan kişi durumu görür; test, kes ve "Şimdi oku" düğmeleri çıkmaz, anahtarlar pasiftir', async () => {
    sunucuKur(IZLEYICI);
    ac();
    const anahtar = await screen.findByRole('switch', { name: 'Mal kabul açık' });
    expect((anahtar as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Bağlantıyı test et/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Bağlantıyı kes/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Şimdi oku/ })).toBeNull();
    expect((screen.getByLabelText('Mal kabul sıklığı') as HTMLSelectElement).disabled).toBe(true);
  });

  it('4092: art arda aynı bağlantı hatası tek satırda "20 belge" görünür; satır açılınca belgeler listelenir', async () => {
    const belgeler = Array.from({ length: 20 }, (_, i) => `Belge ${900 + i}`);
    sunucuKur(YONETICI, YONETIM, {
      satirlar: [{
        id: 5, zaman: '2026-12-01T11:32:00.000Z', akis: 'mal-kabul', akisAdi: 'Mal kabul', yon: 'yazma', sonuc: 'hata', sayi: null,
        ileti: "Logo lisansı dolu. Logo'da boş kullanıcı lisansı yok; okuma sürüyor, yazmalar bekliyor.",
        tekrar: { ilk: '2026-12-01T10:01:00.000Z', deneme: 50, belgeler },
      }],
      dahaVar: false,
    });
    ac();
    // Hangi akışın seçili açıldığına bağlı değil (4091 tek tabloda hatalı akış öne gelir): günlük satırı aranır.
    const ozet = (await screen.findAllByText(/20 belge · 50 deneme · ilk/))[0]!;
    const satir = ozet.closest('details')!;
    expect(satir.textContent).toContain('Logo lisansı dolu');
    expect(satir.open).toBe(false);
    fireEvent.click(satir.querySelector('summary')!);
    expect(satir.open).toBe(true);
    const liste = within(satir).getByRole('list', { name: 'Etkilenen belgeler' });
    expect(within(liste).getAllByRole('listitem')).toHaveLength(20);
    expect(within(liste).getByText('Belge 919')).toBeTruthy();
  });
});
