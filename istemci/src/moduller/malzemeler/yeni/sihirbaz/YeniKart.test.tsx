import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';
import type { KatalogKartlariCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { bolumAc, OKUYAN, YAZAN, YONETICI, json, sunucuKur, yeniEkranAc, yeniIstemci, type Yanit } from '../test-ortak.tsx';
import { anahtar } from '../veri.ts';

// Çizim merkezinin paneli kendi testlerinde sınanır; burada yalnız hangi kart no ile ve nerede açıldığı ölçülür.
const yukleme = vi.hoisted(() => ({ cagrilar: [] as { no: number; ad: string; g: unknown }[] }));
vi.mock('../../../cizimler/disari.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  ResimPaneli: ({ malzemeNo }: { malzemeNo: number }) => <div data-testid="resim-paneli">{malzemeNo}</div>,
  // 3242 d: yükleme Çizim Merkezi'nin işidir; burada hangi kart no, tür, teknik resim no ve revizyonla çağrıldığı ölçülür.
  malzemeBelgesiYukle: vi.fn(async (no: number, dosya: File, g: { tur: string }) => {
    yukleme.cagrilar.push({ no, ad: dosya.name, g });
    if (dosya.name.startsWith('BOZUK')) throw new Error('Sunucuya ulaşılamadı.');
    // 4343 a: açılışta iki tür de yayına girer; sunucu taslak bırakırsa (adı TASLAK ile başlayan) raf onu gösterir.
    const durum = dosya.name.startsWith('TASLAK') ? 'taslak' : 'yayinda';
    return { cevap: { belgeler: [{ id: 40 + yukleme.cagrilar.length, tur: g.tur, revizyonlar: [{ durum }] }] }, kareHatasi: null };
  }),
}));

// jsdom kaydırma yapmaz; adım değişince sayfanın başına dönülmesi burada sınanmaz.
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ac = (sorgu = '') => yeniEkranAc(`/malzemeler/yeni${sorgu}`);

// Uydurma kartlar: örnek listenin üstüne, testin istediği kart eklenir.
function kartlarYaniti(...ek: { kimlik: string; kayit: Record<string, unknown> }[]): Yanit {
  const c: KatalogKartlariCevabi = {
    ...ORNEK_KARTLAR,
    satirlar: [...ORNEK_KARTLAR.satirlar, ...ek.map((x, i) => ({ kimlik: x.kimlik, no: 100 + i, kayit: x.kayit, surum: 1 }))],
    toplam: ORNEK_KARTLAR.satirlar.length + ek.length,
  };
  return () => json(200, c);
}

const sarfKarti = (kimlik: string, ek: Record<string, unknown> = {}) => ({
  ...ornekKayit(kimlik, 'SF-DNM-00001', 'Deneme sarf', 'sarf'), fam: null, cls: null, grade: null, form: null, dims: {},
  g: { kat: 'kaynak', tur: 'Gazaltı teli (MIG/MAG)', sinif: 'AWS A5.18 ER70S-6', marka: 'Deneme marka' }, onay: { durum: 'taslak' }, ...ek,
});

describe('M1 yeni kart sihirbazı', () => {
  test('yazan sihirbazı adresinden açar: yalnız ilk bölüm ve hızlı arama; tür seçilmeden Kaydet yok (izinli)', async () => {
    sunucuKur(YAZAN);
    ac();
    expect(await screen.findByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Kart bölümleri' })).getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByRole('searchbox', { name: "Katalogda ve Logo'da ara" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /kaydet/i })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Kart özeti' })).toBeNull();
  });

  test('ilk adımda "Seçerek süz ve kart bul": seçim yokken yol gösterir, seçilince kart listelenir', async () => {
    sunucuKur(YAZAN);
    ac();
    const suz = (await screen.findByText('Seçerek süz ve kart bul')).closest('details') as HTMLDetailsElement;
    expect(suz.open).toBe(false);
    fireEvent.click(within(suz).getByText('Seçerek süz ve kart bul'));
    expect(within(suz).getByText(/Sol taraftan özellik seçerek/)).toBeTruthy();
    fireEvent.click(within(suz).getAllByRole('checkbox')[0]!);
    expect(await within(suz).findAllByRole('button', { name: 'Aç' })).not.toHaveLength(0);
  });

  test('yalnız okuyan sihirbazı açamaz; kart isteği gitmez (reddedilen)', async () => {
    const istekler = sunucuKur(OKUYAN);
    ac();
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Tür ve aile' })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  test('4364: yalnız okuyan ?kopya= adresiyle de sihirbazı açamaz; kopya kurulmaz, istek gitmez', async () => {
    const istekler = sunucuKur(OKUYAN);
    ac('?kopya=mornek1');
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
    expect(screen.queryByText(/Kopya oluşturuldu/)).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  test('kayıtlı kart son adımdan açılır; kod alanı salt okunurdur ve "Otomatik" düğmesi yoktur (kart #234 madde 10)', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Değişiklikleri kaydet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ticari ve sertifika/ }));
    const kod = await screen.findByLabelText('Malzeme kodu') as HTMLInputElement;
    expect(kod.readOnly).toBe(true);
    expect(kod.value).toBe('HM-MET-C45-0001');
    expect(kod.closest('.tc-my-alan')?.querySelector('button')).toBeNull();
  });

  test('MLZ-7 a (G8): teknik özellikler adımı kaliteden dolan değeri "tipik" diye işaretler ve sertifika değeri olmadığını söyler', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('heading', { name: 'Özet ve kayıt' });
    fireEvent.click(screen.getByRole('button', { name: /Teknik/ }));
    expect(await screen.findByText(/sertifika değeri değildir/)).toBeTruthy();
    expect(screen.getAllByText('Tipik · kaliteden').length).toBeGreaterThan(0);
    expect(screen.queryByText('Kaliteden')).toBeNull();
  });

  test('3400-3: mamul kartında yerlilik oranı Ticari bilgilerde girilir ve kayda sayı olarak gider; sarf kartında alan yok', async () => {
    const mamul = { ...ornekKayit('mdnm3', 'MM-DNM-00001', 'Deneme mamul', 'mamul'), g: { ad: 'Deneme mamul', yerlilik: 62.5 }, onay: { durum: 'taslak' } };
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm3', kayit: mamul }, { kimlik: 'mdnm4', kayit: sarfKarti('mdnm4') }),
      'POST /malzeme-katalogu-kartlari/mdnm3/kaydet': () => json(200, { id: 'mdnm3', stok_kodu: 'MM-DNM-00001', surum: 2 }),
    });
    ac('?kart=mdnm3');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    bolumAc(/Ticari/);
    const alan = await screen.findByLabelText('Yerlilik oranı') as HTMLInputElement;
    expect(alan.value).toBe('62,5');
    fireEvent.change(alan, { target: { value: '70' } });
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    const govde = istekler.find((i) => i.yontem === 'POST')?.govde as { kayit: { g: { yerlilik: unknown } } };
    expect(govde.kayit.g.yerlilik).toBe(70);
    cleanup();
    ac('?kart=mdnm4');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    bolumAc(/Ticari/);
    await screen.findByRole('textbox', { name: 'Marka' });
    expect(screen.queryByLabelText('Yerlilik oranı')).toBeNull();
  });

  test('onaylı kartta değişiklik yoksa istek gitmez, "Kartta değişiklik yok." denir', async () => {
    const istekler = sunucuKur(YAZAN);
    ac('?kart=mornek1');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText('Kartta değişiklik yok.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  test('onaylı kartta yazanın değişikliği talep olarak gider; bant "kaydedildi" değil "talep onaya gönderildi" der', async () => {
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm2', kayit: sarfKarti('mdnm2', { onay: { durum: 'aktif' } }) }),
      'POST /malzeme-katalogu-kartlari/mdnm2/kaydet': () => json(200, { id: 'mdnm2', stok_kodu: 'SF-DNM-00001', surum: 2 }),
    });
    ac('?kart=mdnm2');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    bolumAc(/Ticari/);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Marka' }), { target: { value: 'Başka marka' } });
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText(/^Değişiklik talebi onaya gönderildi/)).toBeTruthy();
    expect(screen.queryByText('Kataloğa kaydedildi.')).toBeNull();
    const govde = istekler.find((i) => i.yontem === 'POST')?.govde as { kayit: { talep?: { durum: string }; onay: { durum: string } } };
    expect(govde.kayit.talep?.durum).toBe('beklemede');
    expect(govde.kayit.onay.durum).toBe('aktif');
  });

  test('onaylı mamulde yalnız yerlilik oranı değişirse de talep gider, "değişiklik yok" denmez', async () => {
    const mamul = { ...ornekKayit('mdnm5', 'MM-DNM-00005', 'Deneme mamul', 'mamul'), g: { ad: 'Deneme mamul', yerlilik: 62.5 }, onay: { durum: 'aktif' } };
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm5', kayit: mamul }),
      'POST /malzeme-katalogu-kartlari/mdnm5/kaydet': () => json(200, { id: 'mdnm5', stok_kodu: 'MM-DNM-00005', surum: 2 }),
    });
    ac('?kart=mdnm5');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    bolumAc(/Ticari/);
    fireEvent.change(await screen.findByLabelText('Yerlilik oranı'), { target: { value: '100' } });
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText(/^Değişiklik talebi onaya gönderildi/)).toBeTruthy();
    expect(screen.queryByText('Kartta değişiklik yok.')).toBeNull();
    const govde = istekler.find((i) => i.yontem === 'POST')?.govde as { kayit: { talep?: { yeni: { g: { yerlilik: unknown } } } } };
    expect(govde.kayit.talep?.yeni.g.yerlilik).toBe(100);
  });

  // Sunucunun yazdığı kısa kart (yalnız tur, g, com ve onay) adımları geçecek kadar doludur; düzenleme taslağı eksik alanları varsayılanla açar.
  test.each([
    ['Logo\'dan alınan kısa kart', 'mlogo1', 'SF-LGO-00001'],
    ['dolgu kartı', 'mdlg1', 'SF-DLG-00001'],
  ])('%s dokunmadan kaydedilirse değişiklik yok denir, talep gitmez', async (_ad, kimlik, kod) => {
    const kayit = {
      id: kimlik, tur: 'sarf', onay: { durum: 'aktif' },
      g: { kat: 'kaynak', tur: 'Gazaltı teli (MIG/MAG)', sinif: 'AWS A5.18 ER70S-6', marka: 'ORN marka' },
      com: { kod, ad: 'ORN kısa kart', birim: 'adet' },
    };
    const istekler = sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik, kayit }) });
    ac(`?kart=${kimlik}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText('Kartta değişiklik yok.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  test('kayıt kartı ve özeti gönderir; sunucunun ret iletisi olduğu gibi gösterilir (madde 18)', async () => {
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm1', kayit: sarfKarti('mdnm1') }),
      'POST /malzeme-katalogu-kartlari/mdnm1/kaydet': () => json(409, { kod: 'CAKISMA', mesaj: 'Kart arada değişti; yenileyip tekrar dene.' }),
    });
    ac('?kart=mdnm1');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText('Kart arada değişti; yenileyip tekrar dene.')).toBeTruthy();
    const yazma = istekler.find((i) => i.yontem === 'POST');
    expect(yazma?.yol).toBe('/malzeme-katalogu-kartlari/mdnm1/kaydet');
    const govde = yazma?.govde as { kayit: { id: string; tur: string }; ozet: { tur: string; stok_kodu: string | null }; surum: number | null };
    expect(govde.kayit.id).toBe('mdnm1');
    expect(govde.ozet.tur).toBe('sarf');
    expect(govde.surum).toBe(1);
  });

  test('4927 MLZ-2: aynı adlı ürün kartı onay kutusu ve gerekçe olmadan kaydedilmez; gerekçe kayda yazılır', async () => {
    const govdeler: { kayit: { mukerrerOnay?: { neden: string; kartlar: string[] } }; ozet: { mukerrer_gerekcesi: string | null } }[] = [];
    const taslak = {
      ...ornekKayit('', '', '', 'mamul'), id: undefined, fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'DENEME Kapak' }, ops: [], onay: { durum: 'taslak' }, com: { kod: '', ad: '', std: '', ted: '', birim: 'ADET', sertifika: [], not: '' },
    };
    localStorage.setItem('tmi-malzemeler-yarim-taslak', JSON.stringify({ d: taslak, adim: 5 }));
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm9', kayit: { ...ornekKayit('mdnm9', 'MM-DNM-00009', 'Deneme Kapak', 'mamul'), g: { ad: 'Deneme Kapak' }, onay: { durum: 'aktif' } } }) });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (/\/malzeme-katalogu-kartlari\/[^/]+\/kaydet$/.test(adres) && secenek?.method === 'POST') {
        govdeler.push(JSON.parse(String(secenek.body)) as (typeof govdeler)[number]);
        return json(200, { id: 'yeni', stok_kodu: 'MM-DNM-00010', surum: 1 });
      }
      return asil(adres, secenek);
    }));
    ac();
    const kaydet = await screen.findByRole('button', { name: 'Kataloğa kaydet' });
    fireEvent.click(kaydet);
    expect(await screen.findByText(/Aynı kart katalogda var: MM-DNM-00009/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bu farklı bir malzeme/ }));
    fireEvent.click(kaydet);
    expect(await screen.findByText('Mükerrer kaydetmek için gerekçe yaz.')).toBeTruthy();
    expect(govdeler).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/Gerekçe \(zorunlu\)/), { target: { value: 'Müşteriye özel ayrı kapak' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(govdeler).toHaveLength(1); });
    expect(govdeler[0]!.ozet.mukerrer_gerekcesi).toBe('Müşteriye özel ayrı kapak');
    expect(govdeler[0]!.kayit.mukerrerOnay?.kartlar).toEqual(['MM-DNM-00009']);
  });

  test('kategori reddi: ayar yazabilen "Kategorileri aç" görür (izinli), yazamayan yetkili kişiye yönlendirilir (reddedilen)', async () => {
    const red: Yanit = () => json(400, { kod: 'GECERSIZ', mesaj: 'Kategori listede yok.', alan: 'kayit.g.kat' });
    for (const [ayarYazabilir, beklenen] of [[true, 'Kategorileri aç'], [false, 'Kategori açmak için yetkili kişiye başvurun.']] as const) {
      sunucuKur(YONETICI, {
        'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, ayarYazabilir }),
        'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm2', kayit: sarfKarti('mdnm2') }),
        'POST /malzeme-katalogu-kartlari/mdnm2/kaydet': red,
      });
      ac('?kart=mdnm2');
      fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
      if (ayarYazabilir) expect(await screen.findByRole('button', { name: beklenen })).toBeTruthy();
      else expect(await screen.findByText(beklenen, { exact: false })).toBeTruthy();
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  test('birimi boş kayıtlı kartta stok birimi varsayılanla doldurulmaz, "Birim seçin" istenir; kayıt birimsiz gitmez', async () => {
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mdnm3', kayit: sarfKarti('mdnm3', { com: { kod: 'SF-DNM-00003', ad: 'Birimsiz', std: '', ted: '', birim: '', sertifika: [], not: '' } }) }),
    });
    ac('?kart=mdnm3');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText('Bu kartın birimi yok; stok birimini seçip kaydedin.')).toBeTruthy();
    const secim = await screen.findByLabelText('Stok birimi') as HTMLSelectElement;
    expect(secim.value).toBe('');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  test('tedarikçi: 2 harften azda istek yok; bulunan firma seçilince kimlik ve ad yazılır, "Değiştir" ikisini siler', async () => {
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-firma-secenekleri': () => json(200, { firmalar: [{ id: 17, ad: 'ORNEK Firma A.Ş.', kod: 'F-1' }] }),
    });
    ac('?kart=mornek1');
    fireEvent.click(await screen.findByRole('button', { name: /Ticari ve sertifika/ }));
    const ara = await screen.findByRole('searchbox', { name: /Tedarikçi/ });
    fireEvent.change(ara, { target: { value: 'o' } });
    await new Promise((r) => { setTimeout(r, 350); });
    expect(istekler.some((i) => i.yol.startsWith('/malzeme-firma-secenekleri'))).toBe(false);
    fireEvent.change(ara, { target: { value: ' ornek ' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORNEK Firma A\.Ş\./ }));
    expect(istekler.find((i) => i.yol.startsWith('/malzeme-firma-secenekleri'))?.yol).toBe('/malzeme-firma-secenekleri?ara=ornek');
    const kilitli = await screen.findByDisplayValue('ORNEK Firma A.Ş.') as HTMLInputElement;
    expect(kilitli.readOnly).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Değiştir' }));
    expect(await screen.findByRole('searchbox', { name: /Tedarikçi/ })).toBeTruthy();
  });

  test('kopya: ileti verilir, kimlik ve kod kopyaya geçmez, sorgu adresten silinir', async () => {
    sunucuKur(YAZAN);
    ac('?kopya=mornek1');
    expect(await screen.findByText('Kopya oluşturuldu; ERP kodu boş. Teknik resim no ve revizyon aynı kalırsa kayıtta mükerrer uyarısı çıkar.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
  });

  // 4364 kararsız CI: adresten sorgu silinmesi (geçiş içinde) gecikirken veri değişince açılış ikinci kez kurulup ikinci ileti çıkıyordu.
  // Rotalar sabit adresle çizilir: sorgu silinse de ekran ?kopya= görür; veri değişince açılış yeniden uygulanmamalı.
  test('kopya: sorgu adresten silinmeden veri değişse de açılış bir kez uygulanır, ileti tek', async () => {
    sunucuKur(YAZAN);
    const istemci = yeniIstemci();
    const adres = '/malzemeler/yeni?kopya=mornek1';
    render(
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <MemoryRouter initialEntries={[adres]}>
            <Routes location={adres}>{rotalar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}</Routes>
          </MemoryRouter>
        </BildirimSaglayici>
      </QueryClientProvider>,
    );
    const ileti = /^Kopya oluşturuldu; ERP kodu boş\./;
    expect(await screen.findByText(ileti)).toBeTruthy();
    await waitFor(() => { expect(istemci.getQueryData(anahtar.sablonlar)).toBeDefined(); });
    istemci.setQueryData(anahtar.sablonlar, { sablonlar: [{ id: 'orn-yeni', ad: 'ORN şablon' }], kaldirabilir: new Set<string>(), surumler: new Map<string, number>() });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(screen.getAllByText(ileti)).toHaveLength(1);
  });

  test('kg fiyatı yalnız fiyat görene sorulur; yalnız satin-alma.oku (planlama) sormaz (195 a, 3401-1 a)', async () => {
    const PLANLAMA: typeof YAZAN = { ...YAZAN, islemler: [...YAZAN.islemler, 'satin-alma.oku'] };
    for (const [kullanici, sorulur] of [[YONETICI, true], [YAZAN, false], [PLANLAMA, false]] as const) {
      const istekler = sunucuKur(kullanici, {
        'GET /satin-alma-kg-fiyatlari/malzemeler': () => json(200, { malzemeler: [] }),
      });
      ac('?kart=mornek1');
      await screen.findByRole('heading', { name: 'Özet ve kayıt' });
      if (sorulur) await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/satin-alma-kg-fiyatlari'))).toBe(true); });
      else expect(istekler.some((i) => i.yol.startsWith('/satin-alma-kg-fiyatlari'))).toBe(false);
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  test('açılış yarım taslak yazmaz; ilk değişiklikten sonra sayfa yenilenince taslak sürer', async () => {
    sunucuKur(YAZAN);
    ac('?kopya=mornek1');
    await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' });
    expect(localStorage.length).toBe(0);
    bolumAc(/Kalite ve standart/);
    await screen.findByRole('heading', { name: 'Kalite ve standart' });
    cleanup();
    ac();
    expect(await screen.findByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
  });

  test('rotası olan kartta operasyonlar salt okunur ve Reçete ve Rota bağlantısı; rotasız kartta düzenleyici (233 a)', async () => {
    const ymKarti = (kimlik: string) => ({
      ...ornekKayit(kimlik, 'YM-DNM-00001', 'Deneme yarı mamul', 'yarimamul'), fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme mil', tip: 'Talaşlı işlenmiş parça' }, ops: [{ no: 10, kod: 'TOR', ad: 'Tornalama' }], onay: { durum: 'taslak' },
    });
    for (const [kimlik, rotali] of [['mym1', true], ['mym2', false]] as const) {
      sunucuKur(YAZAN, {
        'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik, kayit: ymKarti(kimlik) }),
        [`GET /malzeme-katalogu-kartlari/${kimlik}/rota`]: () => json(200, { rotali }),
      });
      ac(`?kart=${kimlik}`);
      fireEvent.click(await screen.findByRole('button', { name: /Operasyon/ }));
      if (rotali) {
        expect(await screen.findByRole('button', { name: "Reçete ve Rota'da düzenle" })).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'TOR' })).toBeTruthy();
        expect(screen.queryByRole('searchbox', { name: 'Operasyon ara' })).toBeNull();
      } else {
        expect(await screen.findByRole('searchbox', { name: 'Operasyon ara' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: "Reçete ve Rota'da düzenle" })).toBeNull();
      }
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  test.each([
    { cevap: { durum: 'bekliyor', revizyon: null }, ileti: /Kart onaylanınca MM-DNM-00007 · Deneme ürün reçete ve rotası/, ton: 'tamam' },
    // 5312 B: gelmeyen şartname kart kaydedilirken de uyarı olarak söylenir.
    { cevap: { durum: 'acildi', revizyon: { id: 101, durum: 'taslak', surum: 1, sartnameKopyasi: { gelen: 1, gelmeyen: [{ opNo: 20, adim: 'Fason işlem', sartname: 'Belge istekleri', neden: 'kullanımda değil' }] } } },
      ileti: /taslak olarak açıldı\. 1 şartname gelmedi; adları rotanın notunda\./, ton: 'uyari' },
  ])('$cevap.durum: reçete ve rota var olan üründen alınır: seçim karta yazılmaz, kayıttan sonra kopya isteği Rota\'ya gider (306 a, 307 b)', async ({ cevap, ileti, ton }) => {
    const ymKarti = {
      ...ornekKayit('mym3', 'YM-DNM-00003', 'Deneme yarı mamul', 'yarimamul'), fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme mil', tip: 'Talaşlı işlenmiş parça' }, ops: [], onay: { durum: 'taslak' },
    };
    const rotalar = { rotalar: [
      { urun: { id: 7, stokKodu: 'MM-DNM-00007', ad: 'Deneme ürün', tur: 'mamul', stokBirimi: null, onayDurumu: 'aktif' }, yururlukte: { id: 70, harf: 'A' }, acik: null, revizyonSayisi: 1 },
      { urun: { id: 8, stokKodu: 'MM-DNM-00008', ad: 'Rotasız ürün', tur: 'mamul', stokBirimi: null, onayDurumu: 'aktif' }, yururlukte: null, acik: null, revizyonSayisi: 0 },
      { urun: { id: 9, stokKodu: 'MM-DNM-00009', ad: 'Örnek kapak', tur: 'mamul', stokBirimi: null, onayDurumu: 'aktif' }, yururlukte: { id: 90, harf: 'A' }, acik: null, revizyonSayisi: 1 },
    ] };
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mym3', kayit: ymKarti }),
      'GET /malzeme-katalogu-kartlari/mym3/rota': () => json(200, { rotali: false }),
      'GET /rota/urunler': () => json(200, rotalar),
      'POST /malzeme-katalogu-kartlari/mym3/kaydet': () => json(200, { id: 'mym3', stok_kodu: 'YM-DNM-00003', surum: 2 }),
      'POST /rota/urunler/100/kopya-iste': () => json(200, cevap),
    });
    ac('?kart=mym3');
    fireEvent.click(await screen.findByRole('button', { name: /Operasyon/ }));
    // 3273 a, 5088: rotası boş kartta benzer ürün kartı; "Başka ürün" aranır ve yalnız rotası yürürlükte olan ürünleri listeler.
    const benzer = await screen.findByRole('group', { name: 'Benzer ürün' });
    fireEvent.click(within(benzer).getByRole('button', { name: 'Başka ürün' }));
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.queryByRole('option', { name: /Rotasız ürün/ })).toBeNull();
    const ara = () => screen.getByRole('combobox', { name: 'Başka ürün ara' });
    fireEvent.change(ara(), { target: { value: 'kapak' } });
    fireEvent.click(screen.getByRole('option'));
    expect(within(benzer).getByText(/^Örnek kapak ·/)).toBeTruthy();
    fireEvent.click(within(benzer).getByRole('button', { name: 'Başka ürün' }));
    fireEvent.change(ara(), { target: { value: '00007' } });
    fireEvent.click(screen.getByRole('option'));
    fireEvent.click(within(benzer).getByRole('button', { name: 'Kopyala' }));
    expect(await screen.findByText(/Reçete ve rota MM-DNM-00007 · Deneme ürün ürününden alınacak/)).toBeTruthy();
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect((await screen.findByText(ileti)).closest(`.tc-bildirim-${ton}`)).not.toBeNull();
    const kayit = istekler.find((i) => i.yol === '/malzeme-katalogu-kartlari/mym3/kaydet');
    expect((kayit?.govde as { kayit: Record<string, unknown> }).kayit['_receteKaynagi']).toBeUndefined();
    const kopya = istekler.find((i) => i.yol === '/rota/urunler/100/kopya-iste');
    expect(kopya?.govde).toEqual({ kaynakUrunId: 7 });
    expect(istekler.indexOf(kopya!)).toBeGreaterThan(istekler.indexOf(kayit!));
  });

  test('3438 a: Revizyon ekle yürürlükteki kartı kopyalar, çizim revizyonu boş açılır; revizyonsuz kayıt gitmez, kayıttan sonra ana karta bağlanır', async () => {
    const mamul = (kimlik: string, kod: string, rev: string) => ({
      ...ornekKayit(kimlik, kod, 'Deneme mamul', 'mamul'), g: { ad: 'Deneme mamul', resim: 'ORN-DWG-1', rev }, onay: { durum: 'aktif' },
    });
    const istekler = sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mana', kayit: mamul('mana', 'MM-DNM-00011', 'R01') }, { kimlik: 'mr2', kayit: mamul('mr2', 'MM-DNM-00012', 'R02') }),
    });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const m = /\/malzeme-katalogu-kartlari\/([^/]+)\/(kaydet|revizyon-olarak-bagla)$/.exec(adres);
      if (m && secenek?.method === 'POST') {
        istekler.push({ yontem: 'POST', yol: adres.replace('/api', ''), govde: JSON.parse(String(secenek.body)) as unknown });
        return json(200, m[2] === 'kaydet' ? { id: decodeURIComponent(m[1]!), stok_kodu: 'MM-DNM-00013', surum: 1 } : { id: decodeURIComponent(m[1]!) });
      }
      return asil(adres, secenek);
    }));
    const kayit = () => istekler.filter((i) => i.yontem === 'POST' && i.yol.endsWith('/kaydet'));
    const bag = () => istekler.filter((i) => i.yol.endsWith('/revizyon-olarak-bagla'));
    ac('?revizyon=mr2&ana=mana');
    expect(await screen.findByText(/MM-DNM-00011 için yeni revizyon/)).toBeTruthy();
    bolumAc(/Tanım/);
    const rev = await screen.findByLabelText('Revizyon') as HTMLInputElement;
    expect(rev.value).toBe('');
    expect((screen.getByLabelText('Teknik resim no') as HTMLInputElement).value).toBe('ORN-DWG-1');
    bolumAc(/Operasyon/);
    expect(await screen.findByText(/Reçete ve rota MM-DNM-00012 Deneme mamul ürününden alınacak/)).toBeTruthy();
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Kataloğa kaydet' }));
    expect(await screen.findByText(/Yeni revizyonun çizim revizyonunu/)).toBeTruthy();
    expect(kayit()).toHaveLength(0);
    bolumAc(/Tanım/);
    fireEvent.change(await screen.findByLabelText('Revizyon'), { target: { value: 'R03' } });
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Kataloğa kaydet' }));
    await waitFor(() => expect(kayit()).toHaveLength(1));
    const k = kayit()[0]!;
    expect((k.govde as { kayit: Record<string, unknown> }).kayit['_altBag']).toBeUndefined();
    expect((k.govde as { kayit: { g: { rev: unknown } } }).kayit.g.rev).toBe('R03');
    await waitFor(() => expect(bag()).toHaveLength(1));
    expect(bag()[0]!.govde).toEqual({ anaKimlik: 'mana', etiket: 'R03' });
    expect(istekler.indexOf(bag()[0]!)).toBeGreaterThan(istekler.indexOf(k));
  });

  test('resim paneli (688): kayıtlı yarı mamulde Tanım adımında ve kayıttan sonra Özet adımında kart no ile; teknik resim alanı olmayan hammaddenin Tanım adımında yok', async () => {
    const ymKarti = {
      ...ornekKayit('mym5', 'YM-DNM-00005', 'Deneme yarı mamul', 'yarimamul'), fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme mil', tip: 'Talaşlı işlenmiş parça', resim: 'TR-1', rev: 'A' }, ops: [], onay: { durum: 'taslak' },
    };
    sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mym5', kayit: ymKarti }),
      'GET /malzeme-katalogu-kartlari/mym5/rota': () => json(200, { rotali: false }),
      'POST /malzeme-katalogu-kartlari/mym5/kaydet': () => json(200, { id: 'mym5', stok_kodu: 'YM-DNM-00005', surum: 2 }),
    });
    ac('?kart=mym5');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    expect(screen.queryByTestId('resim-paneli')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tanım/ }));
    expect((await screen.findByTestId('resim-paneli')).textContent).toBe('100');
    fireEvent.click(screen.getByRole('button', { name: /Özet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    await screen.findByText(/^Kataloğa kaydedildi/);
    expect(screen.getByTestId('resim-paneli').textContent).toBe('100');
    cleanup();
    vi.unstubAllGlobals();
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    expect(screen.queryByTestId('resim-paneli')).toBeNull();
  });

  test('kopya isteği reddedilirse kart kayıtlı kalır ve sunucunun iletisi gösterilir; hammadde kartında seçim yok', async () => {
    const ymKarti = {
      ...ornekKayit('mym4', 'YM-DNM-00004', 'Deneme yarı mamul', 'yarimamul'), fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme mil', tip: 'Talaşlı işlenmiş parça' }, ops: [], onay: { durum: 'taslak' }, _receteKaynagi: { no: 7, ad: 'Deneme ürün' },
    };
    sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mym4', kayit: ymKarti }),
      'GET /malzeme-katalogu-kartlari/mym4/rota': () => json(200, { rotali: false }),
      'POST /malzeme-katalogu-kartlari/mym4/kaydet': () => json(200, { id: 'mym4', stok_kodu: 'YM-DNM-00004', surum: 2 }),
      'POST /rota/urunler/100/kopya-iste': () => json(409, { kod: 'CAKISMA', mesaj: 'Bu ürünün rotası var.' }),
    });
    ac('?kart=mym4');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText(/Kart kaydedildi; reçete ve rota kopyası istenemedi: Bu ürünün rotası var\./)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    const istekler = sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    expect(screen.queryByRole('button', { name: /Operasyon/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Reçete ve rotası alınacak ürün' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/rota/urunler')).toBe(false);
  });

  test('alış birimi ve katsayısı stok biriminin arkasında, kayıtlı değerle dolu gelir (323 b)', async () => {
    sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({
        kimlik: 'mdnm4',
        kayit: sarfKarti('mdnm4', { com: { kod: 'SF-DNM-00004', ad: 'Alışlı', std: '', ted: '', birim: 'adet', alisBirimi: 'kutu', alisKatsayisi: '12,5', sertifika: [], not: '' } }),
      }),
    });
    ac('?kart=mdnm4');
    fireEvent.click(await screen.findByRole('button', { name: /Ticari bilgiler/ }));
    expect(((await screen.findByLabelText('Alış birimi')) as HTMLSelectElement).value).toBe('kutu');
    expect((screen.getByLabelText('1 alış birimi = kaç adet') as HTMLInputElement).value).toBe('12,5');
  });
});

// 1882: düz "Yeni kart" adresi kayıtlı kartın kimliğini taşıyan taslağı sürdürmez; sürdürürse yeni malzeme o karta değişiklik talebi olarak gider.
describe('1882 yeni kart kayıtlı kartın kimliğini taşımaz', () => {
  const yarimTaslak = () => JSON.parse(localStorage.getItem('tmi-malzemeler-yarim-taslak') ?? 'null') as { d: { id?: string; tur?: string } } | null;
  const sihirbazdaAdim = bolumAc;

  test('kart düzenlenirken bırakılır, "Yeni kart" açılınca boş kart başlar; aynı kartın düzenlemesi kendi adresinde sürer', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Ticari/);
    await waitFor(() => { expect(yarimTaslak()?.d.id).toBe('mornek1'); });
    cleanup();
    ac();
    expect(await screen.findByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
    expect(screen.queryByText('HM-MET-C45-0001')).toBeNull();
    cleanup();
    ac('?kart=mornek1');
    expect(await screen.findByRole('heading', { name: 'Ticari ve sertifika' })).toBeTruthy();
  });

  test('düzenleme bırakıldıktan sonra "Yeni kart"ta seçilen mamul kimlik taşımaz (bildirilen hata)', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Ticari/);
    await waitFor(() => { expect(yarimTaslak()?.d.id).toBe('mornek1'); });
    cleanup();
    ac();
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    expect(screen.queryByRole('button', { name: 'Değişiklikleri kaydet' })).toBeNull();
    fireEvent.click(document.querySelector('[data-tur="mamul"]')!);
    await waitFor(() => { expect(yarimTaslak()?.d.tur).toBe('mamul'); });
    expect(yarimTaslak()?.d.id).toBeUndefined();
  });

  test('sihirbaz açıkken menüdeki "Yeni kart" düzenlenen kartı bırakır, boş kart açar', async () => {
    sunucuKur(YAZAN);
    render(
      <QueryClientProvider client={yeniIstemci()}>
        <BildirimSaglayici>
          <MemoryRouter initialEntries={['/malzemeler/yeni?kart=mornek1']}>
            <Link to="/malzemeler/yeni">Menü: Yeni kart</Link>
            <Routes>{rotalar.map((e) => <Route key={e.yol} path={e.yol} element={<e.ekran />} />)}</Routes>
          </MemoryRouter>
        </BildirimSaglayici>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    fireEvent.click(screen.getByRole('link', { name: 'Menü: Yeni kart' }));
    expect(await screen.findByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
    fireEvent.click(document.querySelector('[data-tur="mamul"]')!);
    await waitFor(() => { expect(yarimTaslak()?.d.tur).toBe('mamul'); });
    expect(yarimTaslak()?.d.id).toBeUndefined();
  });

  test('1882 a: kayıtlı kart düzenlenirken tür değişirse kimlik düşer, kayıt yeni kart olur', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Tür ve aile/);
    fireEvent.click(await waitFor(() => document.querySelector('[data-tur="mamul"]')!));
    await waitFor(() => { expect(yarimTaslak()?.d.tur).toBe('mamul'); });
    expect(yarimTaslak()?.d.id).toBeUndefined();
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni'); });
  });

  // Logo'dan alınan hammadde kartında aile yoktur; düzenlerken aile seçilince taslak yeniden kurulur, ERP kodu düşmemeli (bildirilen hata).
  test('Logo\'dan alınan kartta aile seçilince ERP kodu, kimlik, tedarikçi ve not kalır', async () => {
    const logoKarti = { id: 'mlogo1', tur: 'hammadde', com: { kod: 'HM-ORN-00001', ad: 'ORN Logo kartı', birim: 'kg', eskiKod: 'ORN-LOGO-1', ted: 'ORN Tedarikçi', not: 'ORN not', sertifika: ['EN 10204 3.1'] }, onay: { durum: 'taslak' } };
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mlogo1', kayit: logoKarti }) });
    ac('?kart=mlogo1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Tür ve aile/);
    fireEvent.click(await waitFor(() => document.querySelector('button.tc-my-kart[data-aile="metal"]')!));
    await waitFor(() => { expect((yarimTaslak()?.d as { fam?: string } | undefined)?.fam).toBe('metal'); });
    const d = yarimTaslak()?.d as { id?: string; com: Record<string, unknown> };
    expect(d.id).toBe('mlogo1');
    expect(d.com['eskiKod']).toBe('ORN-LOGO-1');
    expect(d.com['ted']).toBe('ORN Tedarikçi');
    expect(d.com['not']).toBe('ORN not');
    expect(d.com['birim'], 'kayıtlı kartın birimi değişmez').toBe('kg');
    expect(d.com['sertifika'], 'aileye bağlı ticari alan boşalır').toEqual([]);
  });

  test('Logo\'dan alınan kartta sık kullanılan kalite (başka aile) seçilince de ERP kodu ve kimlik kalır', async () => {
    const logoKarti = { id: 'mlogo2', tur: 'hammadde', com: { kod: 'HM-ORN-00002', ad: 'ORN Logo kartı 2', birim: 'kg', eskiKod: 'ORN-LOGO-2', sertifika: ['EN 10204 3.1'] }, onay: { durum: 'taslak' } };
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mlogo2', kayit: logoKarti }) });
    ac('?kart=mlogo2');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Tür ve aile/);
    fireEvent.click(within(await screen.findByRole('group', { name: 'Sık kullanılan kaliteler' })).getByRole('button', { name: /C45/ }));
    await waitFor(() => { expect((yarimTaslak()?.d as { grade?: string } | undefined)?.grade).toBe('C45'); });
    const d = yarimTaslak()?.d as { id?: string; com: Record<string, unknown> };
    expect(d.id).toBe('mlogo2');
    expect(d.com['eskiKod']).toBe('ORN-LOGO-2');
    expect(d.com['birim'], 'kayıtlı kartın birimi değişmez').toBe('kg');
    expect(d.com['sertifika'], 'aileye bağlı ticari alan boşalır').toEqual([]);
  });

  // 5547: Logo'daki kartın birimi sunucuda kilitlidir; ekranın kendiliğinden değiştirdiği birim kaydı reddettirirdi.
  test.each(['kg', 'm', 'adet'])('kayıtlı %s kartında aile, kalite ve form seçilince kayıt aynı birimle gider', async (birim) => {
    const logoKarti = { id: 'mlogo3', tur: 'hammadde', com: { kod: 'HM-ORN-00003', ad: 'ORN Logo kartı 3', birim, eskiKod: 'ORN-LOGO-3', sertifika: [] }, onay: { durum: 'taslak' } };
    const giden: { com: { birim: string }; form: string }[] = [];
    sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': kartlarYaniti({ kimlik: 'mlogo3', kayit: logoKarti }),
      'POST /malzeme-katalogu-kartlari/mlogo3/kaydet': (g) => { giden.push((g as { kayit: { com: { birim: string }; form: string } }).kayit); return json(400, { kod: 'GECERSIZ', mesaj: 'ORN yeter' }); },
    });
    ac('?kart=mlogo3');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    sihirbazdaAdim(/Tür ve aile/);
    fireEvent.click(within(await screen.findByRole('group', { name: 'Sık kullanılan kaliteler' })).getByRole('button', { name: /C45/ }));
    const form = (ad: string) => { fireEvent.click(screen.getAllByRole('button').find((x) => x.textContent?.trim().startsWith(ad))!); };
    await waitFor(() => { form('Levha / sac'); });
    form('Yuvarlak çubuk');
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => { expect(giden).toHaveLength(1); });
    expect(giden[0]).toMatchObject({ form: 'cubuk', com: { birim } });
  });

  test('3242 d: yeni yarı mamulde föydeki rafa PDF, STEP ve IGES seçilir; kayıtta kartın numarası, teknik resim no ve revizyonuyla Çizim Merkezi\'ne gider', async () => {
    yukleme.cagrilar.length = 0;
    const taslak = {
      ...ornekKayit('', '', '', 'yarimamul'), id: undefined, fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme braket', tip: 'Talaşlı işlenmiş parça', resim: 'ORN-2045-01', rev: 'B' }, ops: [], onay: { durum: 'taslak' },
      com: { kod: '', ad: '', std: '', ted: '', birim: 'ADET', sertifika: [], not: '' },
    };
    localStorage.setItem('tmi-malzemeler-yarim-taslak', JSON.stringify({ d: taslak, adim: 5 }));
    let yeni: { kimlik: string; kayit: Record<string, unknown> } | null = null;
    sunucuKur(YAZAN, {
      'GET /malzeme-katalogu-kartlari': () => kartlarYaniti(...(yeni ? [yeni] : []))(undefined, ''),
    });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const m = /\/malzeme-katalogu-kartlari\/([^/]+)\/kaydet$/.exec(adres);
      if (m && secenek?.method === 'POST') {
        const kimlik = decodeURIComponent(m[1]!);
        yeni = { kimlik, kayit: (JSON.parse(String(secenek.body)) as { kayit: Record<string, unknown> }).kayit };
        return json(200, { id: kimlik, stok_kodu: 'YM-DNM-00042', surum: 1 });
      }
      return asil(adres, secenek);
    }));
    ac();
    // 4158 a: föy paneli yok; raf adımın altında tek yerdedir.
    const raf = await screen.findByRole('region', { name: 'Çizimler' });
    expect(screen.queryByRole('complementary', { name: 'Canlı föy önizlemesi' })).toBeNull();
    expect(within(raf).getByText(/Kayıtta kartın teknik resim no ve revizyonuyla \(ORN-2045-01 · Rev B\) Çizim Merkezi'ne gider/)).toBeTruthy();
    // 3305 a: iki grup; PDF 3B model alanına bırakılsa da teknik resim grubuna geçer.
    const modelGrubu = within(raf).getByRole('region', { name: '3B model' });
    const resimGrubu = within(raf).getByRole('region', { name: 'Teknik resim' });
    const girdi = within(modelGrubu).getByLabelText('3B model seç (STEP, IGES)') as HTMLInputElement;
    expect(girdi.accept).toBe('.step,.stp,.iges,.igs');
    // 4951 a: teknik resmi yalnız yayınlayabilen kişi hemen yayına alır.
    expect(within(raf).getByText(/3B model hemen yayında olur; teknik resmi çizim yayınlama yetkisi olan biri yayınlar\./)).toBeTruthy();
    expect((within(resimGrubu).getByLabelText('Teknik resim seç (PDF)') as HTMLInputElement).accept).toBe('.pdf');
    fireEvent.change(girdi, { target: { files: [new File(['x'], 'ORN-2045-01_Rev-B.pdf'), new File(['y'], 'ORN-2045-01_Rev-B.step'), new File(['z'], 'kroki.dxf')] } });
    expect(await screen.findByText('Yalnız PDF, STEP ve IGES eklenir: kroki.dxf.')).toBeTruthy();
    expect(await screen.findByText('ORN-2045-01_Rev-B.pdf teknik resim olarak alındı.')).toBeTruthy();
    expect(within(resimGrubu).getByRole('listitem', { name: 'ORN-2045-01_Rev-B.pdf' }).className).toContain('tc-my-cz-tasindi');
    expect(within(modelGrubu).getByRole('listitem', { name: 'ORN-2045-01_Rev-B.step' })).toBeTruthy();
    expect(within(raf).getAllByText('Kayıtta gönderilir')).toHaveLength(2);
    expect(within(raf).getAllByText('ORN-2045-01 · Rev B')).toHaveLength(2);
    expect(yukleme.cagrilar).toHaveLength(0);
    fireEvent.click(within(raf).getByRole('button', { name: 'ORN-2045-01_Rev-B.step kaldır' }));
    // 5824: IGES önce seçilse de STEP önce gider. 4343 a: ikinci modeli (5817: IGES) sunucu taslak bırakır (ilk model yayında); raf onu Taslak gösterir.
    fireEvent.change(girdi, { target: { files: [new File(['t'], 'TASLAK-ORN-2045-02.igs'), new File(['y'], 'ORN-2045-01_Rev-B.step')] } });
    // 3479: dosya başına no ve revizyon karttan dolu açılır; düzenlenen yalnız o dosyayla gider, "Karttan al" geri döndürür.
    const pdfKare = within(resimGrubu).getByRole('listitem', { name: 'ORN-2045-01_Rev-B.pdf' });
    fireEvent.click(within(pdfKare).getByRole('button', { name: 'ORN-2045-01_Rev-B.pdf teknik resim no ve revizyonu düzenle' }));
    expect(within(pdfKare).getByLabelText<HTMLInputElement>('Teknik resim no').value).toBe('ORN-2045-01');
    expect(within(pdfKare).queryByRole('button', { name: 'ORN-2045-01_Rev-B.pdf kaldır' })).toBeNull();
    expect(within(pdfKare).queryByText('Kayıtta gönderilir')).toBeNull();
    fireEvent.change(within(pdfKare).getByLabelText('Revizyon kodu'), { target: { value: 'X' } });
    fireEvent.click(within(pdfKare).getByRole('button', { name: 'Karttan al' }));
    expect(within(pdfKare).getByLabelText<HTMLInputElement>('Revizyon kodu').value).toBe('B');
    fireEvent.change(within(pdfKare).getByLabelText('Revizyon kodu'), { target: { value: 'C' } });
    fireEvent.click(within(pdfKare).getByRole('button', { name: 'Tamam' }));
    expect(within(pdfKare).getByText('ORN-2045-01 · Rev C')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Kataloğa kaydet' }));
    await waitFor(() => { expect(yukleme.cagrilar).toHaveLength(3); });
    expect(yukleme.cagrilar.slice(0, 2).map((c) => [c.no, c.ad, c.g])).toEqual([
      [100, 'ORN-2045-01_Rev-B.pdf', { tur: 'teknik-resim', resimNo: 'ORN-2045-01', antetRev: 'C', acilis: true }],
      [100, 'ORN-2045-01_Rev-B.step', { tur: '3b-model', resimNo: 'ORN-2045-01', antetRev: 'B', acilis: true }],
    ]);
    expect(yukleme.cagrilar[2]).toMatchObject({ ad: 'TASLAK-ORN-2045-02.igs', g: { tur: '3b-model', resimNo: 'ORN-2045-01', antetRev: 'B', acilis: true } });
    // 4343 a: açılışta STEP de PDF gibi yayına girer; rozet sunucunun durumudur (taslak bırakılan Taslak).
    expect(await within(raf).findAllByText('Yayında')).toHaveLength(2);
    expect(within(within(raf).getByRole('listitem', { name: 'TASLAK-ORN-2045-02.igs' })).getByText('Taslak')).toBeTruthy();
    expect(within(raf).getAllByText('Taslak')).toHaveLength(1);
    expect(within(raf).queryByRole('button', { name: /kaldır/ })).toBeNull();
    expect(within(raf).queryByLabelText(/ seç \(/)).toBeNull();
  });

  test('3242 d: yükleme hata verirse kart kayıtlı kalır, raf "Gönderilemedi" ve yeniden dener; hammaddede ve kayıtlı kartta raf yok', async () => {
    yukleme.cagrilar.length = 0;
    const taslak = {
      ...ornekKayit('', '', '', 'yarimamul'), id: undefined, fam: null, cls: null, grade: null, form: null, dims: {},
      g: { ad: 'Deneme braket 2', tip: 'Talaşlı işlenmiş parça', resim: 'ORN-2046-01' }, ops: [], onay: { durum: 'taslak' },
      com: { kod: '', ad: '', std: '', ted: '', birim: 'ADET', sertifika: [], not: '' },
    };
    localStorage.setItem('tmi-malzemeler-yarim-taslak', JSON.stringify({ d: taslak, adim: 5 }));
    let yeni: { kimlik: string; kayit: Record<string, unknown> } | null = null;
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': () => kartlarYaniti(...(yeni ? [yeni] : []))(undefined, '') });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const m = /\/malzeme-katalogu-kartlari\/([^/]+)\/kaydet$/.exec(adres);
      if (m && secenek?.method === 'POST') {
        const kimlik = decodeURIComponent(m[1]!);
        yeni = { kimlik, kayit: (JSON.parse(String(secenek.body)) as { kayit: Record<string, unknown> }).kayit };
        return json(200, { id: kimlik, stok_kodu: 'YM-DNM-00043', surum: 1 });
      }
      return asil(adres, secenek);
    }));
    ac();
    const raf = await screen.findByRole('region', { name: 'Çizimler' });
    expect(within(raf).getByText(/ORN-2046-01 · Rev —/)).toBeTruthy();
    fireEvent.change(within(raf).getByLabelText('Teknik resim seç (PDF)'), { target: { files: [new File(['x'], 'BOZUK.pdf')] } });
    // 3305 a: kendi grubuna bırakılan dosya taşınmaz; ileti ve vurgu yok.
    const pdf = within(within(raf).getByRole('region', { name: 'Teknik resim' })).getByRole('listitem', { name: 'BOZUK.pdf' });
    expect(pdf.className).not.toContain('tc-my-cz-tasindi');
    expect(screen.queryByText(/olarak alındı\.$/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kataloğa kaydet' }));
    expect(await within(raf).findByText('Gönderilemedi')).toBeTruthy();
    // Kayıtlı kartta yalnız dosyası olan grup kalır.
    expect(within(raf).queryByRole('region', { name: '3B model' })).toBeNull();
    expect(within(raf).getByRole('region', { name: 'Teknik resim' })).toBeTruthy();
    expect(within(raf).getByRole('alert').textContent).toBe("Dosya Çizim Merkezi'ne gönderilemedi; kart kaydedildi.");
    expect(await screen.findByText(/^Kataloğa kaydedildi/)).toBeTruthy();
    fireEvent.click(within(raf).getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() => { expect(yukleme.cagrilar).toHaveLength(2); });
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    expect(screen.queryByRole('region', { name: 'Çizimler' })).toBeNull();
  });
});

describe('Tek sayfada eksikler, Kaydet ve ölçülü hızlı arama (4281, 4715)', () => {
  const yan = () => within(screen.getByRole('complementary', { name: 'Kart özeti' }));
  const kaydetDugmesi = (ad: string) => within(screen.getByRole('group', { name: 'Kayıt' })).getByRole('button', { name: ad });
  const dugme = (bas: string) => screen.getAllByRole('button').find((x) => x.textContent?.trim().startsWith(bas))!;
  const hizliYaz = async (metin: string) => {
    const ara = await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" });
    fireEvent.change(ara, { target: { value: metin } });
    return ara;
  };

  test('eksikler listesi zorunluları bölüm sırasıyla yazar, tamamlandıkça azalır; özet açılmadan Kaydet görünür', async () => {
    sunucuKur(YAZAN);
    ac();
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('button.tc-my-kart[data-aile="metal"]')!);
    const eksikler = () => within(yan().getByRole('region', { name: 'Eksikler' })).getAllByRole('listitem').map((x) => x.textContent);
    expect(eksikler()).toEqual(['Kalite ve standartBir kalite seç.', 'Form, ölçü, toleransÜstteki bölüm tamamlanınca açılır.']);
    expect(kaydetDugmesi('Kataloğa kaydet')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
    fireEvent.click(dugme('C45'));
    expect(eksikler()).toHaveLength(1);
    fireEvent.click(yan().getByRole('button', { name: 'Form, ölçü, tolerans' }));
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    fireEvent.click(dugme('Yuvarlak çubuk'));
    expect(yan().queryByRole('region', { name: 'Eksikler' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Özet ve kayıt' })).toBeNull();
  });

  test('"Sonraki bölüm" sıradakini açar; eksik zorunluda ilerlemez, nedenini söyler; özet bölümünde yoktur', async () => {
    sunucuKur(YAZAN);
    ac();
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('button.tc-my-kart[data-aile="metal"]')!);
    const sonraki = () => screen.getByRole('button', { name: 'Sonraki bölüm' });
    fireEvent.click(sonraki());
    expect((await screen.findAllByRole('status')).some((x) => x.textContent?.includes('Bir kalite seç.'))).toBe(true);
    expect(screen.getByRole('heading', { name: 'Kalite ve standart' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
    fireEvent.click(dugme('C45'));
    bolumAc(/Kalite ve standart/);
    fireEvent.click(sonraki());
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    fireEvent.click(dugme('Yuvarlak çubuk'));
    bolumAc(/Özet ve kayıt/);
    expect(screen.queryByRole('button', { name: 'Sonraki bölüm' })).toBeNull();
  });

  test('kayıtlı kart düzenlenirken Kaydet açık bölümden bağımsız görünür: "Değişiklikleri kaydet"', async () => {
    sunucuKur(YAZAN);
    ac('?kart=mornek1');
    await screen.findByRole('button', { name: 'Değişiklikleri kaydet' });
    bolumAc(/Kondisyon, üretim, yüzey/);
    await screen.findByRole('heading', { name: 'Kondisyon, üretim, yüzey' });
    expect(kaydetDugmesi('Değişiklikleri kaydet')).toBeTruthy();
  });

  test('yazma yetkisi olmayan kayıtlı kartı sihirbazda açamaz', async () => {
    sunucuKur(OKUYAN);
    ac('?kart=mornek1');
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Kart bölümleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: /kaydet/i })).toBeNull();
  });

  test('ölçülü metinde Enter kartı doğrudan Özet\'te dolu açar; bildirim çıkmaz', async () => {
    sunucuKur(YAZAN);
    ac();
    const ara = await hizliYaz('42CrMo4 Ø50x1000 ıslah');
    await screen.findByRole('button', { name: 'Bu bilgilerle yeni kart aç' });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getAllByText(/42CrMo4 yuvarlak çubuk Ø50×1000 mm/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Bilgiler dolduruldu/)).toBeNull();
  });

  test('"Bu bilgilerle yeni kart aç" düğmesi de Özet\'e götürür', async () => {
    sunucuKur(YAZAN);
    ac();
    await hizliYaz('42CrMo4 Ø50x1000 ıslah');
    fireEvent.click(await screen.findByRole('button', { name: 'Bu bilgilerle yeni kart aç' }));
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
  });

  test('ölçünün bir kısmı varsayılandan gelirse Form adımı açılır ve bildirim söyler', async () => {
    sunucuKur(YAZAN);
    ac();
    const ara = await hizliYaz('42CrMo4 Ø50');
    await screen.findByRole('button', { name: 'Bu bilgilerle yeni kart aç' });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    expect(await screen.findByText(/Bilgiler dolduruldu; varsayılan ölçüleri kontrol et/)).toBeTruthy();
  });

  test('ölçüsüz (formsuz) metinde Enter Özet\'e değil Form adımına gider', async () => {
    sunucuKur(YAZAN);
    ac();
    const ara = await hizliYaz('42CrMo4');
    await screen.findByRole('button', { name: 'Bu kaliteyle yeni kart aç' });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Özet ve kayıt' })).toBeNull();
  });

  test('kalitesi tanınmayan metinde Enter kart açmaz', async () => {
    sunucuKur(YAZAN);
    ac();
    const ara = await hizliYaz('ORN-tanimsiz 40x40');
    await waitFor(() => { expect(screen.queryByRole('button', { name: /yeni kart aç/ })).toBeNull(); });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(screen.getByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
  });

  test('katalogda aynı kart varken Enter kart açmaz; "Bu malzeme katalogda var" görünür', async () => {
    sunucuKur(YAZAN);
    ac();
    const ara = await hizliYaz('C45 Ø50x1000');
    expect(await screen.findByText('Bu malzeme katalogda var')).toBeTruthy();
    await screen.findByRole('button', { name: 'Yine de yeni kart aç' });
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(screen.getByRole('heading', { name: 'Tür ve aile' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Özet ve kayıt' })).toBeNull();
  });
});
