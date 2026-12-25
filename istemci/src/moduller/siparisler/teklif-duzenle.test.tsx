import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BirimSecenekleriCevabi, MalzemeSecenekleriCevabi, OdemeSecenekleriCevabi, SiparisBirimleriCevabi, TeklifAyrintisi, TeklifProjeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// 4687 D2: verilmiş teklif tek formda düzenlenir, sonuç yeni sürümdür. Veriler ORN- örnektir.
const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz'];
const FIYATCI: Kullanici = { id: 3, ad: 'Deneme Fiyatçı', islemler: [...KOK, 'siparisler.fiyat-oku'] };
const YAZAR: Kullanici = { id: 4, ad: 'Deneme Yazar', islemler: KOK };
const OKUYAN: Kullanici = { id: 5, ad: 'Deneme Okuyan', islemler: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.fiyat-oku'] };

const SATIR = {
  id: 11, sira: 1, malzemeNo: 51, malzemeKodu: 'ORN-051', malzemeAdi: 'ORN Mil', aciklamalar: [] as string[], tanim: 'ORN Mil', birim: 'adet', miktar: '40.000', yerlilikOrani: null,
  siparisBirimi: null, proje: { id: 31, kod: '26-ORN-001', ad: 'ORN set' },
};
const SATIR_2 = { ...SATIR, id: 12, sira: 2, malzemeNo: null, malzemeKodu: null, malzemeAdi: null, tanim: 'ORN Burc', miktar: '5.000', proje: { id: 32, kod: '26-ORN-002', ad: 'ORN ayri is' } };
const fiyat = (satirId: number, f: string, tutar: string) => ({ satirId, birimFiyat: f, iskontoluFiyat: f, tutar, birimFiyati: null });
const SURUM_1 = {
  surumNo: 1, iskontoOrani: '10.00', teslimGun: 30, terminTarihi: '2027-01-15', odemeKosulu: null, gecerlilik: '2099-01-01', aciklama: 'ORN not', olusturma: '2026-12-01T09:00:00+03:00',
  fiyatlar: [fiyat(11, '10.0000', '400.00'), fiyat(12, '20.0000', '100.00')], toplam: '500.00', kdvOrani: '20.00', kdvTutari: '100.00', genelToplam: '600.00', iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null },
} satisfies TeklifAyrintisi['surumler'][number];
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'verildi', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, baslik: 'ORN set talebi', paraBirimi: 'TRY',
  istenenTarih: '2027-01-20', aciklama: 'ORN aciklama', not: null, kabulSurumu: null, siparisId: null, sonSurumNo: 1,
  olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  siparisteSurumNo: null, kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' }, satirlar: [SATIR, SATIR_2], surumler: [SURUM_1],
  proje: { id: 31, kod: '26-ORN-001', ad: 'ORN set' },
} satisfies TeklifAyrintisi;
const SONRA = { ...TEKLIF, surum: 5, sonSurumNo: 2, surumler: [SURUM_1, { ...SURUM_1, surumNo: 2 }] } satisfies TeklifAyrintisi;

const odemeSecenegi = (id: number, tur: 'cesit' | 'yontem', ad: string, vadeli = false) => ({ id, tur, ad, vadeli, aktif: true, sira: id, surum: 1 });
const ODEME = { secenekler: [odemeSecenegi(1, 'cesit', 'Şimdi peşin'), odemeSecenegi(5, 'yontem', 'Açık hesap')] } satisfies OdemeSecenekleriCevabi;
const DUZENLE = '/siparisler/teklifler/21/duzenle';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown; kimlik: string | null }
function sunucuKur(kullanici: Kullanici, ayrinti: () => TeklifAyrintisi, yaz: () => Response = () => json(200, SONRA)) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined, kimlik: new Headers(secenek?.headers).get('istek-kimligi') });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, ayrinti());
    if (yontem === 'GET' && yol === '/siparisler/birim-secenekleri') return json(200, { birimler: [{ kod: 'adet', logo: 'ADET' }] } satisfies BirimSecenekleriCevabi);
    if (yontem === 'GET' && yol === '/siparisler/siparis-birimleri') return json(200, { birimler: [], temelBirimler: ['adet'] } satisfies SiparisBirimleriCevabi);
    if (yontem === 'GET' && yol === '/siparisler/odeme-secenekleri') return json(200, ODEME);
    if (yontem === 'GET' && yol.startsWith('/siparisler/teklifler/proje-secenekleri')) return json(200, { projeler: [] } satisfies TeklifProjeSecenekleriCevabi);
    if (yontem === 'GET' && yol.startsWith('/siparisler/malzeme-secenekleri')) {
      const uyar = 'ORN-A100'.includes(new URLSearchParams(yol.split('?')[1]).get('ara') ?? '');
      return json(200, { satirlar: uyar ? [{ no: 100, kod: 'ORN-A100', ad: 'ORN kart', tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null }] : [], toplam: uyar ? 1 : 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemeSecenekleriCevabi);
    }
    if (yontem === 'POST' && yol === DUZENLE) return yaz();
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

function ac(adres: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const deger = (ad: RegExp | string): string => (screen.getByLabelText(ad) as HTMLInputElement).value;
const yazVe = (ad: RegExp | string, value: string) => { fireEvent.change(screen.getByLabelText(ad), { target: { value } }); };
const verDugmesi = () => screen.findByRole('button', { name: 'Sürüm 2 olarak ver' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4687: verilmiş teklifi düzenleme formu', () => {
  it('T34: form son sürümün kalem, fiyat ve koşullarıyla dolu açılır; müşteri, konu, para birimi ve proje salt okunur', async () => {
    const istekler = sunucuKur(FIYATCI, () => TEKLIF);
    ac(DUZENLE);
    await verDugmesi();
    expect(screen.getByText('Sürüm 1 ile aynı.')).toBeTruthy();
    expect([deger(/^Kalem 1 miktar/), deger(/^Kalem 1 birim fiyat/), deger(/^Kalem 2 tanım/), deger(/^Kalem 2 miktar/), deger(/^Kalem 2 birim fiyat/)]).toEqual(['40', '10', 'ORN Burc', '5', '20']);
    expect([deger(/^İskonto/), deger(/^KDV oranı/), deger('Teslim süresi (gün)'), deger('İstenen teslim tarihi'), deger('Açıklama')]).toEqual(['10', '20.00', '30', '2027-01-20', 'ORN aciklama']);
    for (const [ad, d] of [['Müşteri', 'ORN Musteri A'], ['Konu', 'ORN set talebi'], ['Para birimi', 'TRY'], ['Proje', '26-ORN-001 · ORN set']] as const) {
      const kutu = screen.getByLabelText(ad) as HTMLInputElement;
      expect([ad, kutu.readOnly, kutu.value]).toEqual([ad, true, d]);
    }
    expect(screen.queryByLabelText('Proje adı')).toBeNull();
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    // Gövde tam eşittir: uç tanımadığı alanı (plan taslağı, müşteri, proje) reddeder.
    expect(yazmalar(istekler)[0]?.govde).toEqual({
      surum: 4, istenenTarih: '2027-01-20', aciklama: 'ORN aciklama',
      satirlar: [
        { malzemeNo: 51, tanim: 'ORN Mil', miktar: '40', birim: null, yerlilikOrani: null, siparisBirimiId: null, aciklama: null, musteriKodu: null, birimFiyat: '10' },
        { malzemeNo: null, tanim: 'ORN Burc', miktar: '5', birim: 'adet', yerlilikOrani: null, siparisBirimiId: null, aciklama: null, musteriKodu: null, projeId: 32, birimFiyat: '20' },
      ],
      kosullar: { iskontoOrani: '10', kdvOrani: '20.00', teslimGun: 30, odemeKosulu: null, gecerlilik: '2099-01-01', aciklama: 'ORN not', terminTarihi: '2027-01-15' },
    });
    // Uç tekrar korumalıdır: kimliksiz istek reddedilir.
    expect(yazmalar(istekler)[0]?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole('heading', { name: 'Teklif verildi' })).toBeTruthy();
  });

  it('5044: kayıtlı açıklama ve müşteri kodu forma dolar, kart aranmaz; kart seçilince kod kalır, kutu boşaltılınca silinir', async () => {
    const yazili = { ...SATIR_2, aciklama: 'Sert eloksal', musteriKodu: 'ORN-MK-1' };
    const istekler = sunucuKur(FIYATCI, () => ({ ...TEKLIF, satirlar: [SATIR, yazili] }), () => json(409, { kod: 'CAKISMA', mesaj: 'deneme' }));
    ac(DUZENLE);
    await verDugmesi();
    const kod = () => screen.getByRole('combobox', { name: /^Kalem 2 malzeme kodu/ }) as HTMLInputElement;
    expect([kod().value, deger(/^Kalem 2 açıklama/)]).toEqual(['ORN-MK-1', 'Sert eloksal']);
    expect(screen.getByText('Sürüm 1 ile aynı.')).toBeTruthy();
    fireEvent.focus(kod()); fireEvent.blur(kod());
    // Arama yazım durunca gider; gitmediği ancak o süre geçince söylenir.
    await act(() => new Promise((r) => { setTimeout(r, 600); }));
    expect(istekler.filter((i) => i.yol.startsWith('/siparisler/malzeme-secenekleri') && i.yol.includes('ORN-MK-1'))).toEqual([]);
    const gonder = async (n: number) => {
      fireEvent.click(await verDugmesi());
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(n));
      return (yazmalar(istekler)[n - 1]?.govde as { satirlar: Record<string, unknown>[] }).satirlar[1];
    };
    expect(await gonder(1)).toMatchObject({ malzemeNo: null, aciklama: 'Sert eloksal', musteriKodu: 'ORN-MK-1' });

    fireEvent.focus(kod()); fireEvent.change(kod(), { target: { value: 'ORN-A100' } }); fireEvent.blur(kod());
    expect(await screen.findByText(/Müşteri kodu: ORN-MK-1/)).toBeTruthy();
    expect(screen.getByText(/1 kalemde bilgi değişti/)).toBeTruthy();
    expect(await gonder(2)).toMatchObject({ malzemeNo: 100, musteriKodu: 'ORN-MK-1' });

    // Kart bırakılınca kutu müşteri kodunu yeniden gösterir; ikinci boşaltma onu siler.
    for (const kalan of ['ORN-MK-1', '']) {
      fireEvent.focus(kod()); fireEvent.change(kod(), { target: { value: '' } }); fireEvent.blur(kod());
      await waitFor(() => expect(kod().value).toBe(kalan));
    }
    expect(await gonder(3)).toMatchObject({ malzemeNo: null, tanim: 'ORN Burc', musteriKodu: null });
  });

  it('T34: satış birimli kalem satış biriminin miktarı ve fiyatıyla açılır ve öyle gönderilir', async () => {
    // 4 set x 10 adet; set fiyatı 100, adet fiyatı 10.
    const setli = { ...SATIR, siparisBirimi: { id: 4, ad: 'ORN Set (10)', katsayi: '10.000000', miktar: '4.000' } };
    const surum = { ...SURUM_1, fiyatlar: [{ ...fiyat(11, '10.0000', '400.00'), birimFiyati: '100.0000' }, fiyat(12, '20.0000', '100.00')] };
    const istekler = sunucuKur(FIYATCI, () => ({ ...TEKLIF, satirlar: [setli, SATIR_2], surumler: [surum] }));
    ac(DUZENLE);
    await verDugmesi();
    expect([deger(/^Kalem 1 miktar/), deger(/^Kalem 1 birim fiyat/)]).toEqual(['4', '100']);
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ siparisBirimiId: 4, miktar: '4', birimFiyat: '100' }, { siparisBirimiId: null, birimFiyat: '20' }] });
  });

  it('4935 SIP-2: sıfır fiyat ya da geçmiş geçerlilikte uyarı çıkar, gerekçe yazılmadan gönderilmez; düzeltilince alan kapanır', async () => {
    const istekler = sunucuKur(FIYATCI, () => TEKLIF);
    ac(DUZENLE);
    await verDugmesi();
    expect(screen.queryByLabelText(/^Devam gerekçesi/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '0,00' } });
    expect(screen.getByText(/1 kalemin birim fiyatı 0\./)).toBeTruthy();
    fireEvent.click(await verDugmesi());
    expect((await screen.findAllByText('Devam etmek için gerekçe yazın.')).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Geçerlilik tarihi'), { target: { value: '2020-01-31' } });
    expect(screen.queryByText(/birim fiyatı 0\./)).toBeNull();
    expect(screen.getByText(/Geçerlilik tarihi geçmiş\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Devam gerekçesi/), { target: { value: ' ORN gerekçe ' } });
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ kosullar: { gecerlilik: '2020-01-31', gerekce: 'ORN gerekçe' } });
  });

  it('çıkan kalem, değişen kalem bilgisi ve istenen tarih çubukta yazar; onay bekleyen sürüm "verildi" denmez', async () => {
    sunucuKur(FIYATCI, () => TEKLIF, () => json(200, { ...SONRA, durum: 'onay-bekliyor' } satisfies TeklifAyrintisi));
    ac(DUZENLE);
    await verDugmesi();
    fireEvent.change(screen.getByRole('combobox', { name: /^Kalem 1 tanım/ }), { target: { value: 'ORN Mil uzun' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 2 sil' }));
    yazVe('İstenen teslim tarihi', '2027-02-01');
    expect(screen.getByText('1 kalem çıkarıldı, 1 kalemde bilgi değişti, istenen tarih değişti. Sürüm 1 kalemleri ve tutarıyla aynen kalır.')).toBeTruthy();
    fireEvent.click(await verDugmesi());
    expect(await screen.findByText('Sürüm 2 onay bekliyor.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('kartı seçili kalem açılışta aranmaz, tanımı kart adından farklı olsa da; tanım değişince ya da kart bırakılınca aranır', async () => {
    const istekler = sunucuKur(FIYATCI, () => ({ ...TEKLIF, satirlar: [{ ...SATIR, tanim: 'ORN ozel mil' }, SATIR_2] }));
    const aranan = () => istekler.filter((i) => i.yol.startsWith('/siparisler/malzeme-secenekleri')).map((i) => new URLSearchParams(i.yol.split('?')[1]).get('ara'));
    ac(DUZENLE);
    await verDugmesi();
    await waitFor(() => expect(aranan()).toEqual(['ORN Burc']));
    const tanimYaz = (value: string) => { fireEvent.change(screen.getByRole('combobox', { name: /^Kalem 1 tanım/ }), { target: { value } }); };
    tanimYaz('ORN baska mil');
    await waitFor(() => expect(aranan()).toEqual(['ORN Burc', 'ORN baska mil']));
    tanimYaz('ORN ozel mil');
    const kod = screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    fireEvent.change(kod, { target: { value: '' } });
    fireEvent.blur(kod);
    fireEvent.focus(screen.getByRole('combobox', { name: /^Kalem 1 tanım/ }));
    await waitFor(() => expect(aranan()).toEqual(['ORN Burc', 'ORN baska mil', 'ORN ozel mil']));
  });

  it('değişenler gönderim çubuğunda yazar; tutar KDV hariç olarak adlandırılır; fiyatsız kalemle sürüm verilmez', async () => {
    const istekler = sunucuKur(FIYATCI, () => TEKLIF);
    ac(DUZENLE);
    const dugme = await verDugmesi() as HTMLButtonElement;
    // Aynı sayının başka yazımı değişiklik sayılmaz.
    yazVe(/^Kalem 1 miktar/, '40,0');
    expect(screen.getByText('Sürüm 1 ile aynı.')).toBeTruthy();
    yazVe(/^Kalem 1 miktar/, '60');
    yazVe(/^Kalem 1 birim fiyat/, '9');
    yazVe(/^İskonto/, '0');
    yazVe('Açıklama', 'ORN yeni aciklama');
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect(screen.getByText('1 kalem eklendi, 1 kalemde miktar değişti, 1 kalemde fiyat değişti, koşullar değişti, açıklama değişti. Sürüm 1 kalemleri ve tutarıyla aynen kalır.')).toBeTruthy();
    expect(screen.getByText('1 kalemin birim fiyatı yok; fiyat girilince sürüm verilir.')).toBeTruthy();
    expect(dugme.disabled).toBe(true);
    yazVe(/^Kalem 3 tanım/, 'ORN Pul');
    yazVe(/^Kalem 3 miktar/, '2');
    yazVe(/^Kalem 3 birim fiyat/, '30');
    // 60 x 9 + 5 x 20 + 2 x 30.
    const tutar = screen.getByLabelText('Tutar');
    expect([within(tutar).getByText('Teklif tutarı, KDV hariç').nextElementSibling?.textContent, dugme.disabled]).toEqual(['700,00 TRY', false]);
    fireEvent.click(dugme);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ aciklama: 'ORN yeni aciklama', satirlar: [{ miktar: '60', birimFiyat: '9' }, {}, { malzemeNo: null, tanim: 'ORN Pul', miktar: '2', birimFiyat: '30' }] });
  });

  it('T36: başkası araya girince (409) form açık kalır, yazılanlar durur ve ileti görünür; yeniden gönderim de açılıştaki sürümle gider, araya girenin değişikliğini ezmez', async () => {
    let kayit: TeklifAyrintisi = TEKLIF;
    const istekler = sunucuKur(FIYATCI, () => kayit, () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.', ayrinti: { neden: 'eski-surum' } }));
    ac(DUZENLE);
    await verDugmesi();
    yazVe(/^Kalem 1 miktar/, '60');
    kayit = { ...TEKLIF, surum: 9 };
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'GET' && i.yol === '/siparisler/teklifler/21').length).toBeGreaterThan(1));
    expect(await screen.findByText('Kayıt başkası tarafından değişti, yeniden yükleyin.')).toBeTruthy();
    await new Promise((coz) => { setTimeout(coz, 30); });
    expect(deger(/^Kalem 1 miktar/)).toBe('60');
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler).map((i) => (i.govde as { surum: number }).surum)).toEqual([4, 4]);
  });

  it('sunucunun koşul reddi kendi alanında yazar', async () => {
    sunucuKur(FIYATCI, () => TEKLIF, () => json(400, { kod: 'DOGRULAMA', mesaj: 'Teslim süresi en az 1 gün olmalı.', alan: 'kosullar.teslimGun', alanlar: [{ alan: 'kosullar.teslimGun', mesaj: 'Teslim süresi en az 1 gün olmalı.' }] }));
    ac(DUZENLE);
    fireEvent.click(await verDugmesi());
    await waitFor(() => expect(screen.getByLabelText('Teslim süresi (gün)').getAttribute('aria-invalid')).toBe('true'));
  });

  it('düzenlenemeyen teklifte adresle açılan sayfa nedeni yazar', async () => {
    const kapali: [Kullanici, Partial<TeklifAyrintisi>, string][] = [
      [FIYATCI, { durum: 'kabul', kabulSurumu: 1 }, 'Kabul edilmiş, siparişe dönmüş ya da reddedilmiş teklif düzenlenmez.'],
      [FIYATCI, { arsiv: { an: '2026-12-10T09:00:00+03:00', kisi: 'ORN', neden: 'diger', not: null } }, 'Arşivdeki teklif düzenlenmez.'],
      [YAZAR, {}, 'Verilmiş teklifi teklif yazma ve satış fiyatı görme yetkisi birlikte olan düzenler.'],
    ];
    for (const [kisi, fark, ileti] of kapali) {
      sunucuKur(kisi, () => ({ ...TEKLIF, ...fark }));
      ac(DUZENLE);
      expect(await screen.findByText(ileti)).toBeTruthy();
      cleanup();
    }
  });
});

describe('4687: teklif sayfasında "Düzenle"', () => {
  const menu = async (kisi: Kullanici, fark: Partial<TeklifAyrintisi>): Promise<string[]> => {
    const istekler = sunucuKur(kisi, () => ({ ...TEKLIF, ...fark }));
    ac('/siparisler/teklifler/21');
    await screen.findByRole('heading', { name: /TK-2026-0021/ });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    await new Promise((coz) => { setTimeout(coz, 60); });
    const dugme = screen.queryByRole('button', { name: /: diğer işlemler$/ });
    if (dugme !== null) fireEvent.click(dugme);
    const ogeler = [...screen.queryAllByRole('menuitem').map((x) => x.textContent ?? ''), ...screen.queryAllByRole('button').map((x) => x.textContent ?? '')];
    cleanup();
    return ogeler.filter((x) => ['Düzenle', 'Teklif ver', 'Yeni sürüm ver', 'Malzeme kartını değiştir'].includes(x)).sort();
  };
  const ARSIV: Partial<TeklifAyrintisi> = { arsiv: { an: '2026-12-10T09:00:00+03:00', kisi: 'ORN', neden: 'diger', not: null } };

  it('T35: onay bekleyen, verilen ve revizyon istenen teklifte yalnız "Düzenle"; kabulden sonra yalnız "Yeni sürüm ver"; redde, arşivde ve yetkisizde ikisi de yok', async () => {
    const KART = 'Malzeme kartını değiştir';
    const beklenen: [Kullanici, Partial<TeklifAyrintisi>, string[]][] = [
      [FIYATCI, { durum: 'yeni', surumler: [], sonSurumNo: null }, ['Düzenle', 'Teklif ver']],
      [FIYATCI, { durum: 'onay-bekliyor' }, ['Düzenle', KART]],
      [FIYATCI, { durum: 'verildi' }, ['Düzenle', KART]],
      [FIYATCI, { durum: 'revizyon' }, ['Düzenle', KART]],
      [FIYATCI, { durum: 'kabul', kabulSurumu: 1 }, [KART, 'Yeni sürüm ver']],
      [FIYATCI, { durum: 'siparis', kabulSurumu: 1, siparisId: 6 }, ['Yeni sürüm ver']],
      [FIYATCI, { durum: 'red' }, []],
      [YAZAR, {}, [KART]],
      [OKUYAN, {}, []],
    ];
    for (const [kisi, fark, sonuc] of beklenen) expect([fark.durum ?? kisi.ad, await menu(kisi, fark)]).toEqual([fark.durum ?? kisi.ad, sonuc]);
  });

  it('T39: arşivdeki teklifte düzenleme, kart değiştirme ve satırda malzeme araması yok', async () => {
    expect(await menu(FIYATCI, ARSIV)).toEqual([]);
    sunucuKur(FIYATCI, () => ({ ...TEKLIF, ...ARSIV }));
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('ORN Burc');
    await new Promise((coz) => { setTimeout(coz, 60); });
    expect(screen.queryByRole('button', { name: /için malzeme seç$/ })).toBeNull();
  });
});
