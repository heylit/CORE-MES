import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { KaliteDurumu, BakiyeSatiri, IstasyonSepetiCevabi, KodCozCevabi, MalzemeIstegi, OkutCozCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { izli } from './takip-ornek.ts';
import { acEkran, DEPOCU, isleriAc, type Istek, json, kartlari, kontrolKutusu, kontrolSatirlari, onayla, ornekTeslim, sunucuKur } from './test-ortak.tsx';
import { HizliMalKabul } from './HizliMalKabul.tsx';
import { OkutYonlendir } from './OkutYonlendir.tsx';
import { rotalar } from './rotalar.tsx';
import { ustEylemler } from './ust-eylem.tsx';

const SeriListeYeri = () => <p>{useLocation().search === '?pencere=seri-listeler' ? 'Seri listeler açıldı' : 'Sayfa'}</p>;
const SayimAdresi = rotalar.find((r) => r.yol === '/stok/okutarak-sayim')!.ekran;

// Okut sayfasının paneldeki yeri (kart #95, soru 89, 90 a, 93 a, 95 a, 96, 98 a): okutma sonucu, Mal kabul, Sevk, depo sepeti,
// istasyondan iste, okutarak al ve itiraz.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const DEPO: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] };
const BAKIYE = {
  id: 11, malzemeId: 901, malzemeAd: 'Eldiven', konumId: 3, konumKod: 'A-01-02', partiId: 4, partiEtiketi: 'TP-1',
  miktar: '3.000', ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null,
} satisfies BakiyeSatiri;
const OZET = { id: 901, tur: 'sarf', kod: 'SR-001', ad: 'Eldiven', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } as const;
const MLZ = { tur: 'malzeme', ozet: OZET, toplam: '3', bakiyeler: [BAKIYE] } as const;
// Okutma cevabının taşıdığı tam stok çözümü (tek istek); örnek, ekranın okuduğu alanlarla sınırlı.
const stokCozumu = (c: typeof MLZ | typeof LOT): KodCozCevabi => c as unknown as KodCozCevabi;
const LOT = { tur: 'lot', parti: { id: 4, lotNo: 'LT-000123', etiket: 'LT-000123' }, ozet: { ...OZET, tur: 'hammadde', ad: 'Deneme sac' }, toplam: '3', bakiyeler: [BAKIYE] } as const;
const KNM = { tur: 'konum', konum: { id: 7, kod: 'A-02-01', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: 1, bolmeNo: 2, katNo: 1, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1 }, bakiyeler: [] };
const PANEL_MLZ = (tur: 'sarf' | 'mamul' | 'hammadde', ek: Partial<Extract<OkutCozCevabi, { tur: 'malzeme' }>> = {}): OkutCozCevabi => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'SR-001', ad: 'Eldiven', birim: 'adet', tur }, parti: null, yerler: [], digerIstasyonlar: [], ...ek,
});
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], bendenIstenenler: [], okutarakAlinanlar: [],
  istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }],
  hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'F2', ad: 'Freze 2' }],
  depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 2, harita: null, zemin: null,
};
const SIPARIS = (id: number, malzemeId: number) => ({ id, siparisNo: `SA-${id}`, talepNo: `TL-${id}`, tedarikciAdi: 'Deneme Tedarikçi', malzemeId, malzemeTur: 'sarf', kalemAdi: 'Eldiven', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null });
const BELGE = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-07T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };

type Isleyici = (adres: URL, govde: unknown) => Response;
// Yol, sorgusuz eşleşir; işleyici sorguyu adresten okur. Bilinmeyen yol 404.
function ciz(kullanici: Kullanici, yollar: Record<string, Isleyici>, kutu: TeslimKutusuCevabi = KUTU, baslangic = '/') {
  const istekler: Istek[] = [];
  const tum: Record<string, Isleyici> = {
    'GET /stok/teslim-kutusu': () => json(200, kutu),
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 0 }),
    'GET /stok/teslim-kutusu/kisi-kodu': () => json(200, { kod: 'KSI-9-x', gecerlilikSonu: '2026-10-20T10:02:00+03:00' }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }),
    'GET /stok/teslim-kutusu/sepet': () => json(200, { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [] }),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    ...yollar,
  };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const url = new URL(adres.replace('/api', ''), 'http://yerel');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol: `${url.pathname}${url.search}`, govde });
    if (url.pathname === '/oturum') return json(200, { kullanici });
    const isle = tum[`${yontem} ${url.pathname}`];
    return isle ? isle(url, govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const Dugme = ustEylemler[0]!.dugme;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <MemoryRouter initialEntries={[baslangic]}>
        <Dugme />
        <Routes>
          <Route path="/stok/okut" element={<OkutYonlendir />} />
          <Route path="/uretim-terminali" element={<p>Terminal açıldı</p>} />
          <Route path="/etiket-merkezi" element={<p>Etiket Merkezi açıldı</p>} />
          <Route path="/stok" element={<SeriListeYeri />} />
          <Route path="/stok/okutarak-sayim" element={<SayimAdresi />} />
          <Route path="*" element={<p>Sayfa</p>} />
        </Routes>
      </MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
  return istekler;
}

async function panelAc() {
  fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
  return screen.findByRole('dialog', { name: 'Okut' });
}
async function okut(kap: HTMLElement, kod: string) {
  fireEvent.change(within(kap).getAllByLabelText(/^Kod/)[0]!, { target: { value: kod } });
  fireEvent.click(within(kap).getAllByRole('button', { name: 'Bul' })[0]!);
}
const panelKodu = (kodlar: Record<string, OkutCozCevabi>): Isleyici => (u) => {
  const kod = u.searchParams.get('kod')!;
  return json(200, kodlar[kod] ?? { tur: 'bilinmiyor', kod });
};

describe('Okutma sonucu', () => {
  it('stok okuyan gözleri tek istekle görür (655); depo sepetine ekler ve son eklemeyi geri alır (soru 93 a, 95 a)', async () => {
    const istekler = ciz(DEPO, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'MLZ:901': PANEL_MLZ('sarf', { stok: stokCozumu(MLZ) }) }),
      'POST /stok/sepet/satir-ekle': () => json(200, { satirlar: [{ id: 5, malzemeId: 901, malzemeAd: 'Eldiven', malzemeKod: 'SR-001', kaynakKonumId: 3, kaynakKonumKod: 'A-01-02', partiId: 4, partiEtiketi: 'TP-1', miktar: '8', mevcut: '3', eklenme: '2026-10-07T10:00:00+03:00' }] }),
      'POST /stok/sepet/satirlar/5/degistir': () => json(200, { satirlar: [] }),
    });
    const panel = await panelAc();
    await okut(panel, 'MLZ:901');
    const sonuc = await within(panel).findByRole('region', { name: 'Okutma sonucu' });
    expect(await within(sonuc).findByRole('table', { name: 'Malzemenin gözleri' })).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/stok/kod-coz')).map((i) => i.yol)).toEqual([]);
    fireEvent.click(within(sonuc).getByRole('button', { name: 'Depo sepetine ekle' }));
    const pencere = await screen.findByRole('dialog', { name: /Sepete ekle: Eldiven/ });
    fireEvent.click(within(pencere).getByLabelText(/A-01-02/));
    fireEvent.click(within(pencere).getByRole('button', { name: '5' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sepete ekle' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/satir-ekle')?.govde).toMatchObject({ malzemeId: 901, miktar: '5', kaynakKonumId: 3, partiId: 4 }));
    fireEvent.click(await within(sonuc).findByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/satirlar/5/degistir')?.govde).toEqual({ miktar: '3' }));
  });

  it('okutulan lotta en eski giriş seçeneği yoktur; lotun gözü seçili gelir', async () => {
    const istekler = ciz(DEPO, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:LT-000123': PANEL_MLZ('hammadde', { parti: { id: 4, etiket: 'LT-000123', uretimEmriId: null }, stok: stokCozumu(LOT) }) }),
      'POST /stok/sepet/satir-ekle': () => json(200, { satirlar: [] }),
    });
    const panel = await panelAc();
    await okut(panel, 'LOT:LT-000123');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Depo sepetine ekle' }));
    const pencere = await screen.findByRole('dialog', { name: /Sepete ekle: Deneme sac · LT-000123/ });
    expect(within(pencere).queryByText('Otomatik')).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sepete ekle' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/satir-ekle')?.govde).toMatchObject({ malzemeId: 901, kaynakKonumId: 3, partiId: 4 }));
  });

  it('4845: sepet penceresi yalnız serbest satırı sunar; aynı lotun şartlı ve karar bekleyen satırı seçilemez, toplama girmez', async () => {
    const satir = (id: number, kaliteDurumu: KaliteDurumu, miktar: string) => ({ ...BAKIYE, id, konumId: id, konumKod: `B-${String(id)}`, kaliteDurumu, miktar });
    const stok = { ...MLZ, bakiyeler: [satir(81, 'sartli', '7'), satir(82, 'karar_bekliyor', '9'), satir(83, 'serbest', '2')] } as unknown as KodCozCevabi;
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'MLZ:901': PANEL_MLZ('sarf', { stok }) }) });
    const panel = await panelAc();
    await okut(panel, 'MLZ:901');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Depo sepetine ekle' }));
    const pencere = await screen.findByRole('dialog', { name: /Sepete ekle: Eldiven/ });
    expect(within(pencere).getAllByRole('radio').map((r) => r.closest('label')?.querySelector('strong')?.textContent)).toEqual(['Otomatik', 'B-83']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tümü' }));
    expect((within(pencere).getByRole('textbox', { name: /Miktar/ }) as HTMLInputElement).value).toBe('2');
  });

  it('897 b: kabul alanındaki lot okutulunca "Kabulde" ve rafa kaldırılmamış miktar görünür; raftaki lotta görünmez', async () => {
    const kabul = { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', tur: 'kabul', istasyonId: null, partiId: 4, partiEtiketi: 'LT-000123', statuId: null, miktar: '3.000' } as const;
    const raf = { ...kabul, konumId: 3, kod: 'A-01-02', ad: null, tur: 'raf_gozu' } as const;
    const lot = (yer: typeof kabul | typeof raf) => PANEL_MLZ('hammadde', { parti: { id: 4, etiket: 'LT-000123', uretimEmriId: null }, yerler: [yer], stok: stokCozumu(LOT) });
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:LT-000123': lot(kabul) }) });
    const panel = await panelAc();
    await okut(panel, 'LOT:LT-000123');
    const sonuc = await within(panel).findByRole('region', { name: 'Okutma sonucu' });
    expect(await within(sonuc).findByText('Kabulde')).toBeTruthy();
    expect(within(sonuc).getByText(/Rafa kaldırılmadı: Mal kabul 3\. Rafa kaldırmak için depo sepetine ekle\./)).toBeTruthy();
    cleanup();
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:LT-000124': lot(raf) }) });
    const ikinci = await panelAc();
    await okut(ikinci, 'LOT:LT-000124');
    const rafta = await within(ikinci).findByRole('region', { name: 'Okutma sonucu' });
    expect(within(rafta).queryByText('Kabulde')).toBeNull();
    expect(within(rafta).queryByText(/Rafa kaldırılmadı/)).toBeNull();
  });

  it('614 1a tek kart: refakat kartında ana eylem tek düğmedir, akış başlamaz; öteki işler Başka işlem altındadır', async () => {
    const refakat = {
      id: 12, qr: 'RP:12', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'SR-001', malzemeAd: 'Eldiven', birim: 'adet',
      partiId: 4, lotNo: 'LT-000123', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '5', adet: null, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
      ust: null, birlestigi: null, birlesmeZamani: null,
    };
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'RP:12': PANEL_MLZ('hammadde', { parti: { id: 4, etiket: 'UE-000001-P1', uretimEmriId: null }, refakat, gelenler: [], kartSatirlari: [], anaEylem: 'isi-ac' }) }) });
    const panel = await panelAc();
    await okut(panel, 'RP:12');
    const sonuc = await within(panel).findByRole('region', { name: 'Okutma sonucu' });
    expect(within(sonuc).getAllByRole('button', { name: 'İş emrini aç' })).toHaveLength(1);
    expect(within(sonuc).queryByRole('button', { name: 'Mal kabul' })).toBeNull();
    expect(within(panel).queryByRole('list', { name: 'Adımlar' })).toBeNull();
    fireEvent.click(within(sonuc).getByRole('button', { name: 'Başka işlem' }));
    expect(within(sonuc).getByRole('button', { name: 'Mal kabul' })).toBeTruthy();
    expect(within(sonuc).getAllByRole('button', { name: 'İş emrini aç' })).toHaveLength(1);
  });

  it('3744: başlamış adımda ana eylem "İşe geç"tir; "İş emrini aç" hiç görünmez', async () => {
    const refakat = {
      id: 12, qr: 'RP:12', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'SR-001', malzemeAd: 'Eldiven', birim: 'adet',
      partiId: 4, lotNo: 'LT-000123', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '5', adet: null, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
      ust: null, birlestigi: null, birlesmeZamani: null,
    };
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'RP:12': PANEL_MLZ('hammadde', { parti: { id: 4, etiket: 'UE-000001-P1', uretimEmriId: null }, refakat, gelenler: [], kartSatirlari: [], anaEylem: 'ise-git' }) }) });
    const panel = await panelAc();
    await okut(panel, 'RP:12');
    const sonuc = await within(panel).findByRole('region', { name: 'Okutma sonucu' });
    expect(within(sonuc).getAllByRole('button', { name: 'İşe geç' })).toHaveLength(1);
    expect(within(panel).queryByRole('list', { name: 'Adımlar' })).toBeNull();
    fireEvent.click(within(sonuc).getByRole('button', { name: 'Başka işlem' }));
    expect(within(sonuc).queryByRole('button', { name: 'İş emrini aç' })).toBeNull();
    expect(within(sonuc).getAllByRole('button', { name: 'İşe geç' })).toHaveLength(1);
  });

  it('raf etiketi gözleri içerikleriyle verir, seçilen göz kendi etiketiyle çözülür; eski refakat kartı uyarı verir', async () => {
    const goz = (konumId: number, kod: string) => ({ konumId, kod, ad: null, tur: 'raf_gozu' as const, istasyonId: null, satirlar: [] });
    const istekler = ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({
      'RAF:A1': { tur: 'raf', raf: { id: 1, kod: 'A1' }, gozler: [goz(3, 'A1-01-01'), goz(4, 'A1-02-01')] },
      'UE:7': { tur: 'eski-kart', kod: 'UE:7', uretimEmriId: 7 },
    }) });
    const panel = await panelAc();
    await okut(panel, 'RAF:A1');
    expect(await within(panel).findByText('Raf A1: gözü seç ya da gözün etiketini okut.')).toBeTruthy();
    // 1338 a: göz içeriği raf okutulunca görünür; boş göz "Boş" der.
    const goz2 = within(panel).getByRole('region', { name: 'Göz A1-02-01' });
    expect(within(goz2).getByText('Boş')).toBeTruthy();
    fireEvent.click(within(goz2).getByRole('button', { name: 'A1-02-01' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent('LOC:A1-02-01')}`)).toBe(true));
    await okut(panel, 'UE:7');
    expect((await within(panel).findAllByText(/Üretim emri etiketi \(Emir #7/)).length).toBeGreaterThan(0);
    // 1906: son okutmalar şeridi; raf doğru okutmadır, eski kart uyarıdır. Seçilen göz bu örnekte tanımsızdır, yanlıştır.
    const serit = within(panel).getByRole('list', { name: 'Son okutmalar' });
    expect([...serit.querySelectorAll('li')].map((l) => [l.querySelector('b')?.textContent, l.getAttribute('data-ton')])).toEqual([['UE:7', 'uyari'], ['LOC:A1-02-01', 'hata'], ['RAF:A1', 'tamam']]);
  });

  // 4666 (Arayüz): adıma bağlanmamış malzeme etiketi işi açmaz; ışık yeşil onay değil uyarıdır.
  it('adıma bağlanmamış alınmış malzeme etiketi "bekliyor" uyarı tonunda', async () => {
    const teslim: Teslim = {
      id: 912, no: 'TS-000912', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '5.000', partiId: null, statuId: null,
      kaynak: { konumId: 41, kod: 'IST-1', ad: 'Torna 1', istasyonId: 1 }, hedef: { konumId: 49, kod: 'IST-9', ad: 'Depo istasyonu', istasyonId: 9 },
      uretimEmriId: 3, istekId: null, aciklama: null, durum: 'teslim', alinan: '5.000', redNedeni: null, gonderenAd: 'Deneme', kapatanAd: 'Deneme', aliciAd: null,
      gonderim: '2026-12-21T09:10:00Z', kapanis: '2026-12-21T09:20:00Z', surum: 2,
    };
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({
      'TS:912': { tur: 'teslim', kod: 'TS:912', teslim, eylem: 'bekliyor', guncel: null, adim: null, siradaki: { opNo: 20, ad: 'Isıl işlem' } },
    }) });
    const panel = await panelAc();
    await okut(panel, 'TS:912');
    await waitFor(() => expect(within(panel).getAllByText(/sıradaki adım OP 20 Isıl işlem/).length).toBeGreaterThan(0));
    const son = within(within(panel).getByRole('list', { name: 'Son okutmalar' })).getAllByRole('listitem');
    expect(son.map((l) => l.getAttribute('data-ton'))).toEqual(['uyari']);
  });

  it('tanınmayan kodu söyler, sonuç kartı açmaz', async () => {
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({}) });
    const panel = await panelAc();
    await okut(panel, 'XYZ');
    expect(await within(panel).findByText('Kod tanınmadı: XYZ')).toBeTruthy();
    expect(within(panel).queryByRole('region', { name: 'Okutma sonucu' })).toBeNull();
    const son = within(within(panel).getByRole('list', { name: 'Son okutmalar' })).getAllByRole('listitem');
    expect(son.map((l) => l.getAttribute('data-ton'))).toEqual(['hata']);
    expect(son[0]!.textContent).toContain('Kod tanınmadı');
  });

  it('yalnız istek yetkisi olan gözleri görmez, stok çözümü istenmez; başka istasyondaki miktarı görür, kendisi alır (soru 93 a, 96 b)', async () => {
    const istekler = ciz(OPERATOR, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({
        'MLZ:901': PANEL_MLZ('hammadde', { digerIstasyonlar: [{ istasyonId: 1, kod: 'T1', ad: 'Torna 1', miktar: '6.000' }] }),
        'LOC-T1': { tur: 'yer', yer: { konumId: 20, kod: 'T1', ad: 'Torna 1', tur: 'istasyon', istasyonId: 1 }, satirlar: null },
      }),
      'GET /stok/teslim-kutusu/okutarak-al': (u) => json(200, {
        malzeme: { id: 901, kod: 'SR-001', ad: 'Eldiven', birim: 'adet' }, yer: { konumId: 20, istasyonId: 1, kod: u.searchParams.get('yerKodu'), ad: 'Torna 1' },
        satirlar: [{ partiId: 4, partiEtiketi: 'TP-1', statuId: null, uretimEmriId: null, miktar: '6.000' }],
      }),
      'POST /stok/teslim-kutusu/okutarak-al': () => json(200, { teslim: {} }),
    });
    const panel = await panelAc();
    await okut(panel, 'MLZ:901');
    const sonuc = await within(panel).findByRole('region', { name: 'Okutma sonucu' });
    expect(within(within(sonuc).getByRole('list', { name: 'Başka istasyonlarda' })).getByText('Torna 1 (T1)')).toBeTruthy();
    expect(within(sonuc).queryByRole('button', { name: 'Mal kabul' })).toBeNull();
    expect(within(sonuc).queryByRole('button', { name: 'Depo sepetine ekle' })).toBeNull();
    expect(istekler.filter((i) => i.yol.startsWith('/stok/kod-coz')).map((i) => i.yol)).toEqual([]);
    fireEvent.click(within(sonuc).getByRole('button', { name: 'Kendim alıyorum' }));
    expect(screen.getByRole('dialog', { name: 'Malzeme iste' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Kendim alıyorum' }).getAttribute('aria-pressed')).toBe('true');
    const okutulanlar = within(panel).getByRole('form', { name: 'Okutulanlar' });
    // Okutulan malzeme seçili gelir, nerede durduğu altında yazar; yer okutulunca oradakinin tamamı yazılıdır.
    expect(within(okutulanlar).getByText('Eldiven')).toBeTruthy();
    expect(within(okutulanlar).getByText(/Torna 1, 6 adet/)).toBeTruthy();
    await okut(panel, 'LOC-T1');
    const kac = await within(panel).findByLabelText<HTMLInputElement>('Alınan miktar');
    expect(kac.value).toBe('6');
    fireEvent.change(kac, { target: { value: '2' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Al' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Eldiven', null, '2 adet', 'Torna 1 → Freze 2']]);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      kod: 'MLZ:901', yerKodu: 'LOC-T1', istasyonId: 2, partiId: 4, statuId: null, miktar: '2', uretimEmriId: null,
    }));
  });
});

describe('4704: operatörün kart ekranı panelde', () => {
  const refakat = (id: number) => ({
    id, qr: `RP:${id}`, etiket: `UE-00000${id}-P1`, uretimEmriId: id, emirNo: `UE-00000${id}`, sira: 1, malzemeId: 901, malzemeKod: 'SR-001', malzemeAd: 'Eldiven', birim: 'adet',
    partiId: 4, lotNo: 'LT-000123', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '5', adet: 5, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
    ust: null, birlestigi: null, birlesmeZamani: null,
  });
  const kart = (id: number, parcaAd: string) => PANEL_MLZ('hammadde', {
    refakat: refakat(id), gelenler: [], kartSatirlari: [], anaEylem: 'isi-ac',
    kartEmri: {
      uretimEmriId: id, parcaNo: `ORN-${id}`, parcaAd, revizyon: null, adet: 5, durum: 'planli', kartAdedi: 5, hedefAdimlar: [id * 10], engel: null,
      adimlar: [{ isEmriId: id * 10, opNo: 10, ad: 'Frezeleme', istasyon: { id: 2, ad: 'Freze 2' }, fason: false, durum: 'bekliyor', hedef: 5, biten: 0, hatali: 0, kalan: 5, baslatilabilir: true, calisma: null }],
    },
  });
  const okuyucudan = (kod: string) => { for (const key of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key }); };

  it('kart açılınca kod alanı ve modlar yerini karta bırakır; el okuyucu yeni kartı yine okur; "Yeni okut" kod alanını geri getirir', async () => {
    ciz(OPERATOR, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'RP:1': kart(1, 'Örnek mil'), 'RP:2': kart(2, 'Örnek kapak') }) });
    const panel = await panelAc();
    expect(within(panel).queryByRole('button', { name: 'Yeni okut' })).toBeNull();
    await okut(panel, 'RP:1');
    expect(await within(panel).findByRole('heading', { name: 'Örnek mil' })).toBeTruthy();
    expect(within(panel).queryAllByLabelText(/^Kod/)).toHaveLength(0);
    okuyucudan('RP:2');
    expect(await within(panel).findByRole('heading', { name: 'Örnek kapak' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Yeni okut' }));
    await waitFor(() => { expect(within(panel).queryByRole('article', { name: /^Malzeme kartı/ })).toBeNull(); });
    expect(within(panel).getAllByLabelText(/^Kod/).length).toBeGreaterThan(0);
  });

  it('kart açıkken tanınmayan kod okutulursa söylenir', async () => {
    ciz(OPERATOR, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'RP:1': kart(1, 'Örnek mil') }) });
    const panel = await panelAc();
    await okut(panel, 'RP:1');
    await within(panel).findByRole('heading', { name: 'Örnek mil' });
    okuyucudan('YOK-1');
    expect((await screen.findAllByText(/YOK-1/)).length).toBeGreaterThan(0);
  });

  it('kart emri taşımayan cevapta (depocu) eski sonuç ekranı ve kod alanı kalır', async () => {
    const { kartEmri: _emir, ...depo } = kart(1, 'Örnek mil') as Extract<OkutCozCevabi, { tur: 'malzeme' }>;
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'RP:1': depo }) });
    const panel = await panelAc();
    await okut(panel, 'RP:1');
    expect(await within(panel).findByRole('region', { name: 'Okutma sonucu' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Yeni okut' })).toBeNull();
    expect(within(panel).getAllByLabelText(/^Kod/).length).toBeGreaterThan(0);
  });
});

// İşi açan her düğme terminale giderken Okut penceresini de kapatır; açık kalırsa terminal arkada kalır ve düğme çalışmamış görünür.
describe('Okut penceresi: işi açan düğme pencereyi kapatır', () => {
  const uretici: Kullanici = { ...OPERATOR, islemler: ['stok.istek', 'terminal.uret'] };
  const yer = (id: number, ad: string) => ({ konumId: 40 + id, kod: `IST-${String(id)}`, ad, istasyonId: id });
  const yoldaki = ornekTeslim({ id: 501, no: 'TS-000501', malzemeId: 901, miktar: '5', uretimEmriId: 1, partiId: 4, kaynak: yer(1, 'Torna 1'), hedef: yer(2, 'Freze 2'), surum: 1 });
  const refakat = {
    id: 1, qr: 'RP:1', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'SR-001', malzemeAd: 'Eldiven', birim: 'adet',
    partiId: 4, lotNo: 'LT-000123', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '5', adet: 5, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
    ust: null, birlestigi: null, birlesmeZamani: null,
  };
  const kart = (ek: Partial<Extract<OkutCozCevabi, { tur: 'malzeme' }>>) => PANEL_MLZ('hammadde', { refakat, gelenler: [], kartSatirlari: [], ...ek });
  const kartEmri: NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['kartEmri']> = {
    uretimEmriId: 1, parcaNo: 'ORN-1', parcaAd: 'Örnek mil', revizyon: null, adet: 5, durum: 'planli', kartAdedi: 5, hedefAdimlar: [10], engel: null,
    adimlar: [{ isEmriId: 10, opNo: 10, ad: 'Frezeleme', istasyon: { id: 2, ad: 'Freze 2' }, fason: false, durum: 'bekliyor', hedef: 5, biten: 0, hatali: 0, kalan: 5, baslatilabilir: true, calisma: null }],
  };
  const etiket = (eylem: 'teslim-al' | 'isi-ac'): OkutCozCevabi => ({ tur: 'teslim', kod: 'TS:501', teslim: yoldaki, eylem, guncel: null, adim: { opNo: 10, isEmriId: 10 } });
  const secenek = { acik: true, metin: 'Terminalde açılır' };
  it.each<[string, OkutCozCevabi, RegExp]>([
    ['kart ekranı', kart({ anaEylem: 'isi-ac', kartEmri }), /OP 10 · Frezeleme işini aç/],
    ['kart ekranı, önce teslim alarak', kart({ anaEylem: 'teslim-al', gelenler: [yoldaki], kartEmri }), /OP 10 · Frezeleme işini aç/],
    ['eski kart sonucu', kart({ anaEylem: 'isi-ac' }), /^İş emrini aç$/],
    ['eski kart sonucu, önce teslim alarak', kart({ anaEylem: 'teslim-al', gelenler: [yoldaki] }), /^Al ve işi aç$/],
    ['üretim lotu seçenekleri', kart({ anaEylem: 'isi-ac', lotSecenekleri: { isEmri: secenek, teslimEt: secenek, teslimAl: { acik: false, metin: 'Yolda teslim yok' }, onerilen: 'is-emri' } }), /^İş emri/],
    ['malzeme etiketi', etiket('isi-ac'), /^İşi aç/],
    ['malzeme etiketi, önce teslim alarak', etiket('teslim-al'), /^Teslim al ve işi aç/],
  ])('%s', async (ad, cevap, dugme) => {
    ciz(uretici, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ K: cevap }), 'POST /stok/teslimler/501/teslim-al': () => json(200, { teslim: { ...yoldaki, durum: 'teslim' } }) });
    const panel = await panelAc();
    await okut(panel, 'K');
    fireEvent.click(await within(panel).findByRole('button', { name: dugme }));
    if (ad.includes('önce teslim')) await onayla();
    expect(await screen.findByText('Terminal açıldı')).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  const MERKEZLI: Kullanici = { ...DEPO, islemler: [...DEPO.islemler, 'sayfa.etiket-merkezi'] };
  const kapandi = async (gidilen: string) => {
    expect(await screen.findByText(gidilen)).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  };
  const modSec = async (panel: HTMLElement, ad: string) => {
    fireEvent.click(await within(panel).findByRole('button', { name: /^Mod: / }));
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${ad}`) }));
  };

  it.each<[string, OkutCozCevabi]>([
    ['kart ekranı', kart({ anaEylem: 'isi-ac', kartEmri })],
    ['eski kart sonucu', kart({ anaEylem: 'isi-ac' })],
  ])('refakat kartı penceresi (%s): Etiket Merkezi açılınca iki pencere de kapanır', async (_ad, cevap) => {
    ciz(MERKEZLI, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ K: cevap }),
      'GET /stok/refakat-partileri/1/kart': () => json(200, { refakat, kart: { emirId: 1, qr: 'UE:1', emirNo: 'UE-000001', urun: { kod: 'P-1', ad: 'Deneme parça' }, revizyon: null, adet: 5, teslim: null, parti: { ustEmirNo: null, bolunmeSira: null }, adimlar: [] } }),
      'GET /stok/refakat-partileri/1/iz': () => json(200, { refakat, ustler: [], altlar: [], birlesenler: [], ayniLot: [], ciktilar: [], sevkler: [] }),
    });
    const panel = await panelAc();
    await okut(panel, 'K');
    fireEvent.click(await within(panel).findByText(/^(Başka işlem|Kart, lot ve diğer işlemler)$/));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Refakat kartı' }));
    const pencere = await screen.findByRole('dialog', { name: /^Refakat kartı/ });
    fireEvent.click(await within(pencere).findByRole('button', { name: /Etiket Merkezi/ }));
    await kapandi('Etiket Merkezi açıldı');
  });

  it('açılış sayımı: kaydedilen palet Etiket Merkezi\'nde basılırken pencere kapanır', async () => {
    const oturum = { id: 3, yer: 'Raf ORNA', durum: 'acik' };
    ciz(MERKEZLI, {
      'GET /stok/acilis-yerleri': () => json(200, { yerler: [{ tur: 'raf', id: 4, haritaRafi: true, kod: 'ORNA', ad: null, depoId: 1, depoKod: 'ORN-D', gozSayisi: 1, acikSayimId: null }] }),
      'POST /stok/acilis-sayimlari': () => json(200, { oturum, satirlar: [], baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum, satirlar: [], baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3/konumlar': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORNA1', ad: null, satirSayisi: 0 }] }),
      'GET /stok/acilis-kartlari': () => json(200, { kartlar: [{ id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', tur: 'hammadde', onayBekliyor: false }] }),
      'GET /stok/kod-coz': (u) => json(200, u.searchParams.get('kod') === 'ORNA1' ? { tur: 'konum', konum: { id: 5, kod: 'ORNA1' }, bakiyeler: [] }
        : u.searchParams.get('kod') === 'ORN-0001' ? { tur: 'malzeme', ozet: { id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg' }, toplam: '0', bakiyeler: [], kesit: null } : { tur: 'bilinmiyor', kod: '' }),
      'POST /stok/acilis-sayimlari/3/satirlar': () => json(200, { oturum, satir: { id: 11, konumId: 5, konumKod: 'ORNA1', lotNo: 'LT-000011', paletNo: 1, durum: 'yazildi', basildi: false } }),
    });
    const panel = await panelAc();
    await modSec(panel, 'Açılış say');
    const kod = (k: string) => { const alan = within(panel).getAllByLabelText('Kod')[0]!; fireEvent.change(alan, { target: { value: k } }); fireEvent.submit(alan.closest('form')!); };
    await within(panel).findByRole('heading', { name: /Rafı ya da gözü okut/ });
    kod('ORNA');
    await within(panel).findByText(/sayımı başladı/);
    kod('ORNA1');
    await within(panel).findByText(/Malzemeyi okutun/);
    kod('ORN-0001');
    fireEvent.change(await within(panel).findByLabelText('Miktar (kg)'), { target: { value: '5' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet ve bas' }));
    fireEvent.click(await within(panel).findByRole('button', { name: "Etiket Merkezi'nde bas" }));
    await kapandi('Etiket Merkezi açıldı');
  });

  it('mal kabulden sonra "Etiket bas" bağlantısı pencereyi kapatır', async () => {
    ciz(MERKEZLI, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'MLZ:901': PANEL_MLZ('sarf') }), 'GET /stok/kod-coz': () => json(200, MLZ),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }), 'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
    });
    const panel = await panelAc();
    await okut(panel, 'MLZ:901');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Mal kabul' }));
    fireEvent.change(await within(panel).findByLabelText(/^Sayılan miktar/), { target: { value: '12' } });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Mal kabul alanına teslim al' }));
    const bas = await within(panel).findByRole('button', { name: 'Etiket bas' });
    // Yeni sekmeyi tarayıcı açar; jsdom gidemediği için kendi gidişi durdurulur (düğme olayı yukarı bırakmaz, bu yüzden yakalama evresinde).
    document.addEventListener('click', (e) => { e.preventDefault(); }, { once: true, capture: true });
    fireEvent.click(bas, { ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(bas);
    await kapandi('Etiket Merkezi açıldı');
  });

  it('pencere içindeki bağlantı pencereyi kapatır; yeni sekmede açılan bağlantıda pencere kalır', async () => {
    ciz(DEPO, { 'GET /stok/seri-listeler/acik': () => json(200, { liste: null }) });
    const panel = await panelAc();
    await modSec(panel, 'Seri');
    const baglanti = await within(panel).findByRole('link', { name: 'Seri listeler' });
    // Yeni sekmeyi tarayıcı açar; jsdom gidemediği için kendi gidişi burada durdurulur (React'ten sonra çalışır).
    document.addEventListener('click', (e) => { e.preventDefault(); }, { once: true });
    fireEvent.click(baglanti, { ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Okut' })).toBeTruthy();
    fireEvent.click(baglanti);
    await kapandi('Seri listeler açıldı');
  });

  it.each([['bağlantı olmayan öğe', 'span', ''], ['sayfa içi bağlantı', 'a', '#alan']])('kendi işini yapan tıklama (%s) pencereyi kapatmaz', async (_ad, etiket, href) => {
    ciz(DEPO, {});
    const panel = await panelAc();
    const oge = document.createElement(etiket);
    if (href !== '') oge.setAttribute('href', href);
    oge.addEventListener('click', (e) => { e.preventDefault(); });
    within(panel).getByRole('button', { name: /^Mod: / }).parentElement!.append(oge);
    fireEvent.click(oge);
    expect(screen.getByRole('dialog', { name: 'Okut' })).toBeTruthy();
    oge.remove();
  });
});

describe('Teslim al: Mal kabul', () => {
  const kabulBaslat = async (yollar: Record<string, Isleyici>) => {
    const istekler = ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'MLZ:901': PANEL_MLZ('sarf') }), ...yollar });
    const panel = await panelAc();
    await okut(panel, 'MLZ:901');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Mal kabul' }));
    fireEvent.change(await within(panel).findByLabelText(/^Sayılan miktar/), { target: { value: '12' } });
    return { istekler, panel };
  };

  it('ambalaj seçilir, Rafı okut bekler; okutulan konuma ambalajla birlikte girer', async () => {
    let n = 0;
    const { istekler, panel } = await kabulBaslat({
      'GET /stok/kod-coz': () => json(200, n++ === 0 ? MLZ : KNM),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 7, kod: 'A-02-01' } }),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SIPARIS(31, 901)] }),
      'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
    });
    fireEvent.click(within(panel).getByRole('button', { name: /Karton koli/ }));
    fireEvent.change(within(panel).getByLabelText('Ambalaj sayısı'), { target: { value: '2' } });
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Rafı okut' })).toHaveProperty('disabled', false));
    fireEvent.click(within(panel).getByRole('button', { name: 'Rafı okut' }));
    const raf = await screen.findByRole('dialog', { name: 'Rafı okut' });
    expect(await within(raf).findByRole('button', { name: 'Önerilen: A-02-01' })).toBeTruthy();
    await okut(raf, 'LOC:A-02-01');
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/mal-kabul')?.govde).toMatchObject({
      tur: 'satin_alma', satirlar: [{ malzemeId: 901, miktar: '12', konumId: 7, siparisSatirId: 31, ambalaj: { tur: 'koli', olcu: 'm', adet: 2 } }],
    }));
    expect(await within(panel).findByText(/rafa girdi \(MK-000012\)/)).toBeTruthy();
  });

  it('4682: GKK isteyen malzemede raf okutulmaz; karantinaya teslim alınır, konum gönderilmez', async () => {
    const { istekler, panel } = await kabulBaslat({
      'GET /stok/kod-coz': () => json(200, { ...MLZ, ozet: { ...MLZ.ozet, gkk: true } }),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SIPARIS(31, 901)] }),
      'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
    });
    const dugme = await within(panel).findByRole('button', { name: 'Karantinaya teslim al' }) as HTMLButtonElement;
    expect(within(panel).queryByRole('button', { name: 'Rafı okut' })).toBeNull();
    await waitFor(() => expect(dugme.disabled).toBe(false));
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    expect((istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as { satirlar: object[] }).satirlar[0]).not.toHaveProperty('konumId');
  });

  it("4682: raf önceden okutulmuş olsa da GKK'lı malzemenin gövdesinde konum gitmez; GKK'sızda o rafa girer", async () => {
    for (const [gkk, dugme] of [[true, 'Karantinaya teslim al'], [false, 'Aktif konuma teslim al']] as const) {
      const istekler = sunucuKur(DEPOCU, {
        'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }),
        'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
      });
      acEkran(<HizliMalKabul malzeme={{ ...OZET, gkk }} konumId={7} bekleyenAc={() => {}} bitti={() => {}} />);
      fireEvent.change(await screen.findByLabelText(/^Sayılan miktar/), { target: { value: '12' } });
      const d = await screen.findByRole('button', { name: dugme }) as HTMLButtonElement;
      await waitFor(() => expect(d.disabled).toBe(false));
      fireEvent.click(d);
      await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
      const satir = (istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as { satirlar: { konumId?: number }[] }).satirlar[0]!;
      expect(satir.konumId).toBe(gkk ? undefined : 7);
      cleanup();
    }
  });

  it('açık siparişi olmayan malzeme diğer girişi olarak alınır, sipariş satırı gönderilmez (soru 91 a)', async () => {
    const { istekler, panel } = await kabulBaslat({
      'GET /stok/kod-coz': () => json(200, MLZ),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SIPARIS(32, 555)] }),
      'POST /stok/mal-kabul': () => json(200, { belge: { ...BELGE, tur: 'diger' }, hareketIdler: [1] }),
    });
    expect(await within(panel).findByText(/açık siparişi yok/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Mal kabul alanına teslim al' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    const govde = istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as { tur: string; satirlar: Record<string, unknown>[] };
    expect(govde.tur).toBe('diger');
    expect(govde.satirlar[0]).not.toHaveProperty('siparisSatirId');
  });

  it('birden çok açık sipariş satırında seçim yapılmadan gönderilmez; seçilen satırla satın alma teslimi yazılır', async () => {
    const { istekler, panel } = await kabulBaslat({
      'GET /stok/kod-coz': () => json(200, MLZ),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SIPARIS(41, 901), SIPARIS(42, 901), { ...SIPARIS(43, 901), malzemeTur: 'hizmet' }] }),
      'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
    });
    const secim = await within(panel).findByLabelText(/^Sipariş/);
    expect(within(secim).queryByRole('option', { name: /SA-43/ })).toBeNull();
    const dugme = within(panel).getByRole('button', { name: 'Mal kabul alanına teslim al' });
    expect(dugme).toHaveProperty('disabled', true);
    fireEvent.change(secim, { target: { value: '42' } });
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/mal-kabul')?.govde).toMatchObject({ tur: 'satin_alma', satirlar: [{ malzemeId: 901, miktar: '12', siparisSatirId: 42 }] }));
  });
});

describe('Teslim et: Sevk', () => {
  it('siparişsiz malzemede okutulan lot o lottan stok çıkışıyla düşülür (soru 98 a)', async () => {
    const istekler = ciz(DEPO, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:LT-000123': PANEL_MLZ('hammadde', { parti: { id: 4, etiket: 'LT-000123', uretimEmriId: null } }) }),
      'GET /stok/kod-coz': () => json(200, LOT),
      'POST /stok/cikis': () => json(200, { hareketIdler: [77] }),
    });
    const panel = await panelAc();
    await okut(panel, 'LOT:LT-000123');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Sevk' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Stoktan düş' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/cikis')?.govde).toMatchObject({ malzemeId: 901, konumId: 3, partiId: 4, cikisNedeni: 'sevk' }));
    expect(await within(panel).findByText(/LT-000123 × 1 stoktan düşüldü/)).toBeTruthy();
  });

  it('mamulde stoktan elle sevk yok; sevkler emirden okunur (soru 92 b, 97 a)', async () => {
    const istekler = ciz({ ...DEPO, islemler: [...DEPO.islemler, 'sevkiyat.oku'] }, {
      'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:LT-9': PANEL_MLZ('mamul', { parti: { id: 9, etiket: 'LT-9', uretimEmriId: 3 } }) }),
      'GET /stok/kod-coz': () => json(200, { ...LOT, ozet: { ...LOT.ozet, tur: 'mamul' } }),
      'GET /sevkiyat/urun-sevkleri': () => json(200, { sevkler: [] }),
    });
    const panel = await panelAc();
    await okut(panel, 'LOT:LT-9');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Sevk' }));
    expect(await within(panel).findByText('Bu ürünün açık sevki yok.')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/sevkiyat/urun-sevkleri?uretimEmriId=3')).toBe(true);
    expect(within(panel).queryByRole('button', { name: 'Stoktan düş' })).toBeNull();
    expect(within(panel).getByText(/stoktan elle sevk edilmez/)).toBeTruthy();
  });
});

const istek = (ek: Partial<MalzemeIstegi> = {}) => izli<MalzemeIstegi>({
  id: 3, no: 'MI-000003', kaynakKimligi: 'k3', malzemeId: 901, malzemeAd: 'Eldiven', miktar: '4.000', karsilanan: null, istasyonId: 1, istasyonAd: 'Torna 1',
  uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'Deneme İsteyen', kapatanKisiAd: null, surum: 2,
  toplamaId: null, toplamaNo: null, kaynakIstasyonId: 2, kaynakIstasyonAd: 'Freze 2', ...ek,
});
const SEPET: IstasyonSepetiCevabi = {
  istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [],
  satirlar: [
    { malzemeId: 901, kod: 'SR-001', ad: 'Eldiven', partiId: 4, partiEtiketi: 'TP-4', statuId: 7, miktar: '5.000', yolda: '0', uretimEmriId: null, getiren: 'Deneme Usta', gelis: null, koken: 'uretim', sonraki: null, sonrakiYok: 'rota-disi' },
    { malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', partiId: 8, partiEtiketi: 'LT-8', statuId: null, miktar: '6.000', yolda: '0', uretimEmriId: null, getiren: 'Deneme Depocu', gelis: null, koken: 'teslim', sonraki: null, sonrakiYok: 'rota-disi' },
  ],
};

describe('Benden istenenler: istasyonumdan istenenler ve okutarak alınanlar (soru 96)', () => {
  it('istenen kaynak istasyonun sepetindeki partiyle kabul edilir; red nedensiz gönderilmez', async () => {
    const istekler = ciz(OPERATOR, {
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'POST /stok/malzeme-istekleri/3/kabul-et': () => json(200, { istek: istek() }),
      'POST /stok/malzeme-istekleri/3/reddet': () => json(200, { istek: istek() }),
    }, { ...KUTU, bendenIstenenler: [istek()] });
    const panel = await panelAc();
    fireEvent.click(await within(panel).findByRole('button', { name: /^Elimdekiler/ }));
    const kart = (await isleriAc('Benden istenenler')).querySelector<HTMLElement>('.tc-mi-kartlar .tc-mty')!;
    expect(within(kart).getByText('Deneme İsteyen sizden istedi')).toBeTruthy();
    expect(within(kart).getByRole('button', { name: 'Gönder' })).toBeTruthy();
    // Miktarı değiştirme ve reddetme ayrıntıdadır; kartta tek düğme durur.
    expect(within(kart).queryByRole('button', { name: 'Reddet' })).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: /^Eldiven, .*Ayrıntı$/ }));
    const satir = await screen.findByRole('dialog', { name: 'Eldiven ayrıntısı' });
    fireEvent.change(await within(satir).findByLabelText('Gönderilecek miktar'), { target: { value: '3' } });
    fireEvent.click(within(satir).getByRole('button', { name: 'Gönder' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Eldiven', null, '3', 'Freze 2 → Torna 1']]);
    await onayla('Kabul et ve gönder');
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/malzeme-istekleri/3/kabul-et')?.govde).toMatchObject({ surum: 2, miktar: '3', partiId: 4, statuId: 7 }));
    fireEvent.click(within(satir).getByRole('button', { name: 'Reddet' }));
    expect(within(satir).getByRole('button', { name: 'Reddi gönder' })).toHaveProperty('disabled', true);
    fireEvent.change(within(satir).getByLabelText('Red nedeni'), { target: { value: 'Bu emre lazım' } });
    fireEvent.click(within(satir).getByRole('button', { name: 'Reddi gönder' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/malzeme-istekleri/3/reddet')?.govde).toEqual({ surum: 2, neden: 'Bu emre lazım' }));
  });

  it('okutarak alınana süre içinde nedeniyle itiraz edilir; itiraz edilmiş satırda düğme yok', async () => {
    const t: Teslim = {
      id: 51, no: 'TS-000051', malzemeId: 901, malzemeAd: 'Eldiven', miktar: '2.000', partiId: 4, statuId: null,
      kaynak: { konumId: 21, kod: 'F2', ad: 'Freze 2', istasyonId: 2 }, hedef: { konumId: 20, kod: 'T1', ad: 'Torna 1', istasyonId: 1 }, uretimEmriId: null, istekId: null, aciklama: null,
      durum: 'teslim', alinan: '2.000', redNedeni: null, gonderenAd: 'Deneme Alan', kapatanAd: 'Deneme Alan', aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: '2026-10-14T08:00:00+03:00', surum: 1,
      okutarak: true, itirazSonu: '2026-10-14T16:00:00+03:00', itiraz: null,
    };
    const istekler = ciz(OPERATOR, { 'POST /stok/teslimler/51/itiraz': () => json(200, { teslim: t }) }, {
      ...KUTU, okutarakAlinanlar: [t, { ...t, id: 52, no: 'TS-000052', itiraz: { neden: 'Habersiz', kisiAd: 'Deneme Usta', zaman: '2026-10-14T09:00:00+03:00', iadeTeslimId: 60 } }],
    });
    const panel = await panelAc();
    fireEvent.click(await within(panel).findByRole('button', { name: /^Elimdekiler/ }));
    const [acik, itirazli] = within(await within(panel).findByRole('list', { name: 'Okutarak alınanlar' })).getAllByRole('listitem');
    expect(within(itirazli!).getByText(/İtiraz: Habersiz · Deneme Usta · iade teslimi açıldı/)).toBeTruthy();
    expect(within(itirazli!).queryByRole('button', { name: 'İtiraz et' })).toBeNull();
    fireEvent.click(within(acik!).getByRole('button', { name: 'İtiraz et' }));
    fireEvent.change(within(acik!).getByLabelText('İtiraz nedeni'), { target: { value: 'Bize lazımdı' } });
    fireEvent.click(within(acik!).getByRole('button', { name: 'İtirazı gönder' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/51/itiraz')?.govde).toEqual({ surum: 1, neden: 'Bize lazımdı' }));
  });
});

describe('Sepet süzgeçleri (soru 89, 95 a)', () => {
  it('Gönderilecek ve İşlenecek satırı süzer; depo sepeti operatörde de vardır', async () => {
    const [uretilen, alinan] = SEPET.satirlar;
    const istekler = ciz(OPERATOR, { 'GET /stok/teslim-kutusu/sepet': () => json(200, { ...SEPET, satirlar: [uretilen!, { ...alinan!, sonrakiYok: 'son-adim' }] }) });
    const panel = await panelAc();
    fireEvent.click(await within(panel).findByRole('button', { name: /^Elimdekiler/ }));
    const adlar = async () => kartlari(await isleriAc('Freze 2 sepeti')).map((k) => k.querySelector('.tc-stok-kart-ad')?.textContent);
    expect(await adlar()).toEqual(['Eldiven']);
    fireEvent.click(within(panel).getByRole('button', { name: 'İşlenecek 1' }));
    expect(await adlar()).toEqual(['Deneme cubuk']);
    // Herkese sepet (Soru 133): operatör de kendi sepetini görür; taşıma sepeti şeridi (1338 a) her ekranda olduğu için panel açılınca okunur.
    expect(within(panel).getByRole('button', { name: 'Depo sepetim' })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/sepet')).toBe(true);
  });

  it('eski Okut adresi paneli depo sepetinde açar; satır kaldırılır, hepsi bir yere taşınır (soru 90 a)', async () => {
    const SATIR = { id: 5, malzemeId: 901, malzemeAd: 'Eldiven', malzemeKod: 'SR-001', kaynakKonumId: 3, kaynakKonumKod: 'A-01-02', partiId: 4, partiEtiketi: 'TP-1', miktar: '2', mevcut: '3', eklenme: '2026-10-07T10:00:00+03:00' };
    const istekler = ciz(DEPO, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR] }),
      'POST /stok/sepet/satirlar/5/sil': () => json(200, { satirlar: [] }),
    }, KUTU, '/stok/okut?mod=sepet');
    const panel = await screen.findByRole('dialog', { name: 'Okut' });
    expect(await screen.findByText('Sayfa')).toBeTruthy();
    // Depo sepeti isteği kamerayla açılır; Elimdekiler depo sepetiyle açılır. Kutucuk "Sayfa" yazısından sonra yüklenebilir; düğme beklenir.
    fireEvent.click(await within(panel).findByRole('button', { name: /^Elimdekiler/ }));
    expect((await within(panel).findByRole('button', { name: 'Depo sepetim' })).getAttribute('aria-pressed')).toBe('true');
    const satir = within(await within(panel).findByRole('list', { name: 'Sepetim' })).getAllByRole('listitem')[0]!;
    expect(within(satir).getByText(/A-01-02 · TP-1/)).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Hepsini taşı' })).toHaveProperty('disabled', true);
    fireEvent.click(within(satir).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/sepet/satirlar/5/sil')).toBe(true));
  });
});

describe('Malzeme iste: kaynak (soru 96 a)', () => {
  it('malzeme bir istasyondaysa oradan istenir; teslim yeri paneldeki istasyondur (1338 a)', async () => {
    const istekler = ciz(OPERATOR, {
      'GET /stok/istek-malzemeleri': () => json(200, { malzemeler: [{ id: 901, kod: 'SR-001', ad: 'Eldiven', birim: 'adet', kullanilabilir: '0', statuler: [] }] }),
      'GET /stok/teslim-kutusu/malzeme-yerleri': () => json(200, { depo: '0.000', istasyonlar: [
        { istasyonId: 1, kod: 'T1', ad: 'Torna 1', statuId: null, miktar: '6.000' }, { istasyonId: 1, kod: 'T1', ad: 'Torna 1', statuId: 7, miktar: '1.000' },
      ] }),
      'POST /stok/malzeme-istekleri/ac': () => json(200, {}),
    }, { ...KUTU, buradakiIstasyonId: null });
    const panel = await panelAc();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Malzeme iste' }));
    fireEvent.change(await within(panel).findByLabelText('Malzeme ara'), { target: { value: 'eld' } });
    fireEvent.click(await within(panel).findByRole('button', { name: /Eldiven/ }));
    const nereden = await within(panel).findByRole('group', { name: 'Nereden' });
    await waitFor(() => expect(within(nereden).getAllByRole('button')).toHaveLength(2));
    fireEvent.click(within(nereden).getByRole('button', { name: /Torna 1/ }));
    fireEvent.change(within(panel).getByLabelText(/^Miktar/), { target: { value: '2' } });
    expect(within(panel).getByText('Teslim yeri: Freze 2')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'İste' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, miktar: '2', istasyonId: 2, kaynakIstasyonId: 1 }));
  });
});

describe('Okutarak say adresi (2022 b)', () => {
  it('eski adres sayfa açmaz, paneli Say modunda açar ve İş kutusuna döner', async () => {
    ciz(DEPO, {}, KUTU, '/stok/okutarak-sayim');
    const p = await screen.findByRole('dialog', { name: 'Okut' });
    await waitFor(() => expect(within(p).getByRole('button', { name: /^Mod: / }).getAttribute('aria-label')).toBe('Mod: Say'));
    expect(screen.queryByText('Okutarak sayım')).toBeNull();
  });
  it('sayım yetkisi olmayana panel Say modunda açılmaz (reddedilen)', async () => {
    ciz(OPERATOR, {}, KUTU, '/stok/okutarak-sayim');
    const p = await screen.findByRole('dialog', { name: 'Okut' });
    await waitFor(() => expect(within(p).getByRole('button', { name: /^Mod: / }).getAttribute('aria-label')).toBe('Mod: Otomatik'));
    fireEvent.click(within(p).getByRole('button', { name: /^Mod: / }));
    const modlar = screen.getByRole('radiogroup', { name: 'Mod' });
    expect(within(modlar).queryByRole('radio', { name: 'Say' })).toBeNull();
  });
});

describe('Özet kod (CM1, DataMatrix geçişi)', () => {
  it('sunucuya ulaşılamayınca etiketin kendi bilgisi "Çevrimdışı bilgi" başlığıyla, doğrulanamayan alanlar işaretli görünür', async () => {
    ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': () => { throw new TypeError('Failed to fetch'); } });
    const kap = await panelAc();
    await okut(kap, 'CM1/LOT:ORN-LT-2041/TPN:ORN-TPN-77812/SKT:270527/DRM:KBK/BT:261122');
    expect(await within(kap).findByText(/Çevrimdışı bilgi · basım 22\.11\.2026 · güncel olmayabilir/)).toBeTruthy();
    expect(within(kap).getByText('Tedarikçi lotu')).toBeTruthy();
    expect(within(kap).getByText('ORN-TPN-77812')).toBeTruthy();
    expect(within(kap).getByText('27.05.2027')).toBeTruthy();
    expect(within(kap).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(kap).getByText('doğrulanmadı')).toBeTruthy();
  });

  it('sunucu cevap verirken özet kod eski QR gibi çalışır: ilk alanı çözülür, çevrimdışı başlık çıkmaz', async () => {
    const istekler = ciz(DEPO, { 'GET /stok/teslim-kutusu/kod-coz': panelKodu({ 'LOT:ORN-LT-2041': PANEL_MLZ('hammadde') }) });
    const kap = await panelAc();
    await okut(kap, 'CM1/LOT:ORN-LT-2041/TPN:ORN-TPN-77812/BT:261122');
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/kod-coz'))).toBe(true));
    expect(within(kap).queryByText(/Çevrimdışı bilgi/)).toBeNull();
  });
});
