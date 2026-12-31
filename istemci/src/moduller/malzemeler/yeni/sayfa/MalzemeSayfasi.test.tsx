import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, adreseGit, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// 3839 a: malzeme sayfasında her sekme kendi modülünün okuma yetkisiyle görünür; ekran yalnız gizler, uç denetler.
const STOKCU: Kullanici = { ...OKUYAN, id: 21, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
const HEPSI: Kullanici = { ...OKUYAN, id: 22, islemler: [...OKUYAN.islemler, 'sayfa.stok', 'sayfa.recete-rota', 'sayfa.degisiklik-yonetimi'] };

const SATISCI: Kullanici = { ...OKUYAN, id: 23, islemler: [...OKUYAN.islemler, 'siparisler.oku'] };
const liste = (satirlar: unknown[], toplam = satirlar.length) => ({ satirlar, toplam, sayfa: 1, sayfaBoyu: 20 });
const SIPARIS = {
  id: 7, no: 'ORN-SS-0007', durum: 'onayli', firmaId: 3, firmaAd: 'ORN Müşteri A', firmaKodu: null, musteriSiparisNo: null, siparisTarihi: '2026-11-20', termin: '2026-12-15',
  paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, araToplam: null, kdvTutari: null, genelToplam: null,
};
const TEKLIF = {
  id: 4, no: 'ORN-TK-0004', durum: 'verildi', firmaId: 3, firmaAd: 'ORN Müşteri A', firmaKodu: null, baslik: 'ORN flanş talebi', paraBirimi: 'TRY',
  istenenTarih: null, olusturma: '2026-11-18T09:00:00.000Z',
};
const STOK = {
  satir: { malzemeId: 1, ad: 'Örnek çubuk', stokKodu: 'HM-MET-C45-0001', tur: 'hammadde', birim: 'kg', toplam: '12.5', serbest: '10', statude: '2.5', rezerve: '0', kritikSeviye: null, durum: 'yeterli', konumSayisi: 1, raflar: null },
  bakiyeler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
};
// 3201 a biçimi; ambar ve kod uydurmadır (ORN-).
const LOGO_BOLUMU = {
  parcalar: { stok: true, hareket: false, fiyat: false }, logoKodu: 'HM-MET-C45-0001',
  stok: { sonOkuma: '2026-11-13T10:00:00.000Z', ambarlar: [{ ambarNo: 0, ambarAdi: 'ORN merkez', logo: '10', depo: { kod: 'ANA', ad: 'ORN ana depo' }, core: '10', fark: '0' }], eslenen: { logo: '10', core: '10', fark: '0' }, eslenmemis: '0' },
};
const tekKart = (kimlik: string, kod: string, tur: string): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik, no: kimlik === 'h1' ? 9 : 1, kayit: ornekKayit(kimlik, kod, `Örnek ${kod}`, tur), surum: 1 }], toplam: 1 }),
  'GET /cizimler/kucuk-resimler': () => json(200, { resimler: [] }),
});
const TEMEL = ['Özet', 'Teknik ve alternatifler', 'Dosyalar', 'Geçmiş'];
const sayfa = () => screen.findByRole('region', { name: 'Malzeme sayfası' });
const sekmeAdlari = () => (screen.queryByRole('tablist', { name: 'Malzeme sayfası' }) ? screen.getAllByRole('tab').map((t) => t.textContent?.trim()) : []);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3839 malzeme sayfası: sekmeler ve yetki', () => {
  test('yalnız katalog okuyan kartın kendi sekmelerini görür; stok ucu çağrılmaz', async () => {
    const istekler = sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1');
    expect(within(await sayfa()).getByRole('heading', { name: /Örnek çubuk C45/ })).toBeTruthy();
    expect(sekmeAdlari()).toEqual(TEMEL);
    expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler/'))).toBe(false);
  });

  test('stok okuyan Stok ve ihtiyaç sekmesini görür; Özet ile sekme aynı okumayı paylaşır', async () => {
    const istekler = sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Özet', 'Stok ve ihtiyaç', ...TEMEL.slice(1)]);
    expect(await screen.findByRole('region', { name: 'Nerede duruyor' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Stok ve ihtiyaç' }));
    // Okuma hazırdır: sekme beklemeden dolu açılır.
    expect(screen.getByText('12,5 ADET')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/malzemeler/1')).toBe(true);
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=stok');
  });

  // 3854: Satış sekmesi siparisler ucunu kendi malzeme süzgeciyle okur; fiyatı görmeyene tutar boş çizgidir, sıfır yazılmaz.
  test('satılan kartta sipariş okuyan Satış sekmesini görür; sekme seçilince teklif ve sipariş kart no ile süzülerek okunur', async () => {
    const istekler = sunucuKur(SATISCI, {
      ...tekKart('mornek1', 'TC-ORN-1', 'ticari_mal'),
      'GET /siparisler': () => json(200, liste([SIPARIS], 45)),
      'GET /siparisler/teklifler': () => json(200, liste([TEKLIF])),
    });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Özet', 'Satış', 'Teknik ve alternatifler', 'Dosyalar', 'Geçmiş']);
    expect(istekler.some((i) => /^\/siparisler.*sayfaBoyu=20$/.test(i.yol))).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Satış' }));
    const siparisler = within(await screen.findByRole('table', { name: 'Satış siparişleri' }));
    expect(siparisler.getByText('ORN-SS-0007')).toBeTruthy();
    expect(siparisler.getByText('Onaylı')).toBeTruthy();
    expect(siparisler.getByText('—')).toBeTruthy();
    expect(screen.getByText('Son 1 kayıt; toplam 45.')).toBeTruthy();
    const teklifler = within(await screen.findByRole('table', { name: 'Teklifler' }));
    expect(teklifler.getByText('ORN-TK-0004')).toBeTruthy();
    expect(teklifler.getByText('Müşteride')).toBeTruthy();
    expect(istekler.map((i) => i.yol).filter((y) => /^\/siparisler.*sayfaBoyu=20$/.test(y)).sort()).toEqual([
      '/siparisler/teklifler?malzemeNo=1&sayfaBoyu=20', '/siparisler?malzemeNo=1&sayfaBoyu=20',
    ]);
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=islem');
  });

  test('satılmayan türde Satış yalnız siparişi ya da teklifi olan kartta çıkar; bilinene kadar eski adres neden yazmaz', async () => {
    let coz: (r: Response) => void = () => undefined;
    // Sahte sunucu cevabı bekler; türü yalnız hazır cevabı tanıdığı için söz (Promise) dönüştürülür.
    sunucuKur(SATISCI, { 'GET /siparisler': () => new Promise<Response>((r) => { coz = r; }) as unknown as Response, 'GET /siparisler/teklifler': () => json(200, liste([])) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=satis');
    await sayfa();
    expect(sekmeAdlari()).toEqual(TEMEL);
    expect(screen.queryByText(/sekmesi yok/)).toBeNull();
    coz(json(200, liste([])));
    expect(await screen.findByText('Bu kartta Satış sekmesi yok; Özet açıldı.')).toBeTruthy();
    cleanup();
    sunucuKur(SATISCI, { 'GET /siparisler': () => json(200, liste([])), 'GET /siparisler/teklifler': () => json(200, liste([TEKLIF])) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=satis');
    expect(await screen.findByText('ORN-TK-0004')).toBeTruthy();
    expect(sekmeAdlari()).toContain('Satış');
    cleanup();
    // Okunamayan sayı "kayıt yok" demek değildir: sekme kaybolmaz.
    sunucuKur(SATISCI, { 'GET /siparisler': () => json(500, { kod: 'IC_HATA', mesaj: 'ORN okuma hatası' }), 'GET /siparisler/teklifler': () => json(200, liste([])) });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await waitFor(() => { expect(sekmeAdlari()).toContain('Satış'); });
  });

  test.each([
    ['kart', 'Özet'], ['uretim', 'Üretim ve satış'], ['satis', 'Üretim ve satış'], ['alternatifler', 'Teknik ve alternatifler'], ['degisiklik', 'Geçmiş'],
  ])('birleşen sekmenin eski adresi ?sekme=%s "%s" sekmesini nedensiz açar', async (eski, yeni) => {
    sunucuKur({ ...HEPSI, islemler: [...HEPSI.islemler, 'siparisler.oku'] }, {
      ...tekKart('mornek1', 'MM-ORN-1', 'mamul'), 'GET /rota/urunler/1': () => json(200, { rotalar: [], revizyonlar: [] }),
      'GET /siparisler': () => json(200, liste([])), 'GET /siparisler/teklifler': () => json(200, liste([])), 'GET /stok/malzemeler/1': () => json(200, STOK),
    });
    yeniEkranAc(`/malzemeler/kart/mornek1?sekme=${eski}`);
    expect(await screen.findByRole('tabpanel', { name: yeni })).toBeTruthy();
    expect(screen.queryByText(/Özet açıldı/)).toBeNull();
  });

  test('üretilmeyen kartta eski Üretim adresi Satış açmaz, nedenini söyler', async () => {
    sunucuKur({ ...SATISCI, islemler: [...SATISCI.islemler, 'sayfa.recete-rota'] }, { 'GET /siparisler': () => json(200, liste([SIPARIS])), 'GET /siparisler/teklifler': () => json(200, liste([])) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Bu kartta Üretim sekmesi yok; Özet açıldı.')).toBeTruthy();
    await waitFor(() => { expect(sekmeAdlari()).toContain('Satış'); });
    expect(screen.getByRole('tabpanel', { name: 'Özet' })).toBeTruthy();
  });

  test('Satış sekmesinde kayıt yoksa boş mesaj, uç hata verirse yeniden dene çıkar', async () => {
    sunucuKur(SATISCI, {
      ...tekKart('mornek1', 'TC-ORN-1', 'ticari_mal'),
      'GET /siparisler': () => json(200, liste([])),
      'GET /siparisler/teklifler': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }),
    });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=satis');
    expect(await screen.findByText('Bu malzemenin satış siparişi yok.')).toBeTruthy();
    expect(await screen.findByText('Bu işlem için yetkiniz yok.')).toBeTruthy();
  });

  test('Özet sekmesine dönünce adreste sekme kalmaz', async () => {
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    await sayfa();
    fireEvent.click(screen.getByRole('tab', { name: 'Özet' }));
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.getByRole('tabpanel', { name: 'Özet' })).toBeTruthy();
  });

  test('her okuma yetkisi olan bütün sekmeleri görür; hizmet kartında Özet, Dosyalar ve Geçmiş kalır', async () => {
    sunucuKur(HEPSI, tekKart('mornek1', 'MM-ORN-1', 'mamul'));
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Özet', 'Stok ve ihtiyaç', 'Üretim', 'Teknik ve alternatifler', 'Dosyalar', 'Geçmiş']);
    cleanup();
    sunucuKur(HEPSI, {
      ...tekKart('h1', 'HZ-ISL-00001', 'hizmet'),
    });
    yeniEkranAc('/malzemeler/kart/h1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Özet', 'Dosyalar', 'Geçmiş']);
  });

  test('Stok ve ihtiyaç sekmesi stok ya da gelecek okumasından biri olana çıkar; ayrı Malzeme 360 düğmesi yok, hizmet kartında sekme yok', async () => {
    const izli: Kullanici = { ...OKUYAN, id: 24, islemler: [...OKUYAN.islemler, 'sayfa.malzeme-izi'] };
    sunucuKur(izli);
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toContain('Stok ve ihtiyaç');
    expect(screen.queryByRole('button', { name: 'Malzeme 360' })).toBeNull();
    cleanup();
    sunucuKur(izli, {
      ...tekKart('h1', 'HZ-ISL-00001', 'hizmet'),
    });
    yeniEkranAc('/malzemeler/kart/h1');
    await sayfa();
    expect(sekmeAdlari()).not.toContain('Stok ve ihtiyaç');
  });

  test('birleşen sekmenin görülmeyen yarısı istenirse öteki yarı açılmaz, nedeni yazılır', async () => {
    const mamul = tekKart('m1', 'MM-ORN-1', 'mamul');
    const rotaci: Kullanici = { ...OKUYAN, id: 25, islemler: [...OKUYAN.islemler, 'sayfa.recete-rota'] };
    for (const [k, sekme] of [[SATISCI, 'uretim'], [rotaci, 'satis']] as const) {
      sunucuKur(k, mamul);
      yeniEkranAc(`/malzemeler/kart/m1?sekme=${sekme}`);
      expect(await screen.findByText('Bu sekmeyi görme yetkin yok; Özet açıldı.')).toBeTruthy();
      expect(screen.getByRole('tabpanel', { name: 'Özet' })).toBeTruthy();
      cleanup();
    }
  });

  test('görmediği sekmenin adresi Özet açar ve nedenini yazar; olmayan sekme de', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    expect(await screen.findByText('Bu sekmeyi görme yetkin yok; Özet açıldı.')).toBeTruthy();
    expect(screen.getByRole('tabpanel', { name: 'Özet' })).toBeTruthy();
    cleanup();
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=yok');
    expect(await screen.findByText('Böyle bir sekme yok; Özet açıldı.')).toBeTruthy();
    cleanup();
    sunucuKur(HEPSI, {
      ...tekKart('h1', 'HZ-ISL-00001', 'hizmet'),
    });
    yeniEkranAc('/malzemeler/kart/h1?sekme=teknik');
    expect(await screen.findByText('Bu kartta Teknik sekmesi yok; Özet açıldı.')).toBeTruthy();
  });

  test('katalogda olmayan malzeme bulunamadı der; geri bağlantısı kataloga döner', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/yok1');
    expect(await screen.findByText(/Bu malzeme katalogda yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme Kataloğu' }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler'); });
  });
});

describe('3839 malzeme sayfası: kataloga dönüş', () => {
  // Kartta ayrı geri bağı yoktur: Katalog sekmesi ve üst çubuktaki Geri aynı aramayla döner.
  test('katalog araması adreste durur: adresle açılan katalog süzülü gelir, Katalog sekmesi aynı adrese döner (5237)', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler?ara=C45');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('C45');
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    adreseGit('/malzemeler');
    await waitFor(() => { expect([screen.getByTestId('adres').textContent, screen.getByTestId('arama').textContent]).toEqual(['/malzemeler', '?ara=C45']); });
  });

  test('karttan dönen katalog aynı aramayla açılır; başka sayfadan gelen temiz açılır', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    const ara = await screen.findByRole('searchbox', { name: 'Katalogda ara' });
    fireEvent.change(ara, { target: { value: 'C45' } });
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    adreseGit('/malzemeler');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('C45');
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    adreseGit('/baska');
    expect(await screen.findByText('Başka sayfa')).toBeTruthy();
    adreseGit('/malzemeler');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('');
  });

  test('saklanan katalog durumu karttan gelinmeden okunmaz', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: 'C45' } });
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    cleanup();
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('');
  });
});

// Özet'te föy başı (kod, ad) tekrar etmez ve teknik bölümler yoktur; Stok sekmesinde "Depoda göster" haritayı kart koduyla açar.
describe('malzeme sayfası sekmeleri', () => {
  // Taşınan bilgi kaybolmaz: karttaki değişiklikler değişiklik yönetimini görmeyende de Geçmiş'te; Logo stoğu Stok'u görende Stok'ta, görmeyende Özet'te.
  test('değişiklik yönetimini görmeyen okuyan karttaki değişiklikleri Geçmiş sekmesinde görür; ilk beşi açık, gerisi düğmede', async () => {
    const kayit = { ...ornekKayit('r1', 'HM-ORN-00077', 'Örnek revizyonlu çubuk'), rev: [
      { t: 1765900000000, by: 3, byAd: 'Örnek Kişi', yeni: true }, ...[1, 2, 3, 4, 5].map((n) => ({ t: 1765900000000 + n * 1000, by: n === 5 ? 0 : 4, ch: [{ f: `ORN alan ${String(n)}`, a: '', b: 'yeni' }] })),
    ] };
    sunucuKur(OKUYAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'r1', no: 7, kayit, surum: 1 }], toplam: 1 }) });
    yeniEkranAc('/malzemeler/kart/r1');
    await sayfa();
    expect(screen.queryByText('Kaydı oluşturdu')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Geçmiş' }));
    const panel = within(await screen.findByRole('tabpanel', { name: 'Geçmiş' }));
    expect(panel.getAllByText('1 alanı değiştirdi')).toHaveLength(5);
    expect(panel.getByText(/^ORN alan 5: /).textContent).toBe('ORN alan 5: boş → yeni');
    expect(panel.getAllByText(/Bir kullanıcı$/)).toHaveLength(4);
    expect(panel.getByText(/Bu tarayıcı$/)).toBeTruthy();
    expect(panel.queryByText('Kaydı oluşturdu')).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: '1 kayıt daha' }));
    expect(panel.getByText(/Örnek Kişi$/)).toBeTruthy();
    expect(panel.queryByRole('link', { name: 'Ayrıntılı kayıt' })).toBeNull();
  });

  test('Logo stoğu: Stok\'u gören Stok sekmesinde görür (Özet\'te yok); görmeyen Özet\'te görür', async () => {
    const logo = { 'GET /logo/malzeme-karti/HM-MET-C45-0001': () => json(200, LOGO_BOLUMU) };
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK), ...logo });
    yeniEkranAc('/malzemeler/kart/mornek1');
    const genel = await screen.findByRole('tabpanel', { name: 'Özet' });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(within(genel).queryByText('Stok · ambar ambar')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Stok ve ihtiyaç' }));
    expect(await within(await screen.findByRole('tabpanel', { name: 'Stok ve ihtiyaç' })).findByText('Stok · ambar ambar')).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    sunucuKur(OKUYAN, logo);
    yeniEkranAc('/malzemeler/kart/mornek1');
    expect(await within(await screen.findByRole('tabpanel', { name: 'Özet' })).findByText('Stok · ambar ambar')).toBeTruthy();
  });

  test('Özet föy başını tekrar etmez, teknik bölümler Teknik sekmesindedir', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1');
    const genel = await screen.findByRole('tabpanel', { name: 'Özet' });
    expect(genel.querySelector('.tc-foy-bas')).toBeNull();
    expect(within(genel).getByRole('region', { name: 'Tanım' })).toBeTruthy();
    expect(within(genel).queryByRole('region', { name: 'Teknik özellikler' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Teknik ve alternatifler' }));
    const teknik = await screen.findByRole('tabpanel', { name: 'Teknik ve alternatifler' });
    expect(within(teknik).getByRole('region', { name: 'Teknik özellikler' })).toBeTruthy();
    expect(within(teknik).queryByRole('region', { name: 'Tanım' })).toBeNull();
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=teknik');
  });

  test('Stok sekmesinde "Depoda göster" haritayı kart koduyla açar', async () => {
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    const bag = await within(await screen.findByRole('tabpanel', { name: 'Stok ve ihtiyaç' })).findByRole('link', { name: /Depoda göster/ });
    expect(bag.getAttribute('href')).toBe('/atolye?ara=HM-MET-C45-0001');
  });
});

