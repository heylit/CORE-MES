import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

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
const sayfa = () => screen.findByRole('region', { name: 'Malzeme sayfası' });
const sekmeAdlari = () => (screen.queryByRole('tablist', { name: 'Malzeme sayfası' }) ? screen.getAllByRole('tab').map((t) => t.textContent?.trim()) : []);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3839 malzeme sayfası: sekmeler ve yetki', () => {
  test('yalnız katalog okuyan kartın kendi sekmelerini görür (4520 a: Genel, Teknik, Dosyalar, Alternatifler); stok ucu çağrılmaz', async () => {
    const istekler = sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1');
    expect(within(await sayfa()).getByRole('heading', { name: /Örnek çubuk C45/ })).toBeTruthy();
    expect(sekmeAdlari()).toEqual(['Genel', 'Teknik', 'Dosyalar', 'Alternatifler']);
    expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler/'))).toBe(false);
  });

  test('stok okuyan Stok ve ihtiyaç sekmesini görür; Genel ile sekme aynı okumayı paylaşır', async () => {
    const istekler = sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Genel', 'Stok ve ihtiyaç', 'Teknik', 'Dosyalar', 'Alternatifler']);
    expect(await screen.findByText('Hiçbir açık işe ayrılmamış.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Stok ve ihtiyaç' }));
    // Okuma hazırdır: sekme beklemeden dolu açılır.
    expect(screen.getByText('12,5 kg')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/malzemeler/1')).toBe(true);
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=stok');
  });

  // 3854: Satış sekmesi siparisler ucunu kendi malzeme süzgeciyle okur; fiyatı görmeyene tutar boş çizgidir, sıfır yazılmaz.
  test('sipariş okuyan Satış sekmesini görür; sekme seçilince teklif ve sipariş kart no ile süzülerek okunur', async () => {
    const istekler = sunucuKur(SATISCI, {
      'GET /siparisler': () => json(200, liste([SIPARIS], 45)),
      'GET /siparisler/teklifler': () => json(200, liste([TEKLIF])),
    });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Genel', 'Satış', 'Teknik', 'Dosyalar', 'Alternatifler']);
    expect(istekler.some((i) => i.yol.startsWith('/siparisler'))).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Satış' }));
    const siparisler = within(await screen.findByRole('table', { name: 'Satış siparişleri' }));
    expect(siparisler.getByText('ORN-SS-0007')).toBeTruthy();
    expect(siparisler.getByText('Onaylı')).toBeTruthy();
    expect(siparisler.getByText('—')).toBeTruthy();
    expect(screen.getByText('Son 1 kayıt; toplam 45.')).toBeTruthy();
    const teklifler = within(await screen.findByRole('table', { name: 'Teklifler' }));
    expect(teklifler.getByText('ORN-TK-0004')).toBeTruthy();
    expect(teklifler.getByText('Müşteride')).toBeTruthy();
    expect(istekler.map((i) => i.yol).filter((y) => y.startsWith('/siparisler')).sort()).toEqual([
      '/siparisler/teklifler?malzemeNo=1&sayfaBoyu=20', '/siparisler?malzemeNo=1&sayfaBoyu=20',
    ]);
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=satis');
  });

  test('Satış sekmesinde kayıt yoksa boş mesaj, uç hata verirse yeniden dene çıkar', async () => {
    sunucuKur(SATISCI, {
      'GET /siparisler': () => json(200, liste([])),
      'GET /siparisler/teklifler': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }),
    });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=satis');
    expect(await screen.findByText('Bu malzemenin satış siparişi yok.')).toBeTruthy();
    expect(await screen.findByText('Bu işlem için yetkiniz yok.')).toBeTruthy();
  });

  test('Genel sekmesine dönünce adreste sekme kalmaz', async () => {
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    await sayfa();
    fireEvent.click(screen.getByRole('tab', { name: 'Genel' }));
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.getByRole('tabpanel', { name: 'Genel' })).toBeTruthy();
  });

  test('her okuma yetkisi olan bütün sekmeleri görür; hizmet kartında Genel ve Dosyalar kalır', async () => {
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Genel', 'Stok ve ihtiyaç', 'Üretim', 'Teknik', 'Dosyalar', 'Alternatifler', 'Değişiklikler']);
    cleanup();
    sunucuKur(HEPSI, {
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'h1', no: 9, kayit: ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'), surum: 1 }], toplam: 1 }),
    });
    yeniEkranAc('/malzemeler/kart/h1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Genel', 'Dosyalar']);
  });

  test('Malzeme 360 düğmesi sayfanın yetkisiyle çıkar ve o malzemeyi açar; hizmet kartında yok', async () => {
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(screen.queryByRole('button', { name: 'Malzeme 360' })).toBeNull();
    cleanup();
    const izli: Kullanici = { ...HEPSI, id: 24, islemler: [...HEPSI.islemler, 'sayfa.malzeme-izi'] };
    sunucuKur(izli);
    yeniEkranAc('/malzemeler/kart/mornek1');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzeme 360' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzeme-izi/1'));
    cleanup();
    sunucuKur(izli, {
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'h1', no: 9, kayit: ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'), surum: 1 }], toplam: 1 }),
    });
    yeniEkranAc('/malzemeler/kart/h1');
    await sayfa();
    expect(screen.queryByRole('button', { name: 'Malzeme 360' })).toBeNull();
  });

  test('görmediği sekmenin adresi Genel açar ve nedenini yazar; olmayan sekme de', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    expect(await screen.findByText('Bu sekmeyi görme yetkin yok; Genel açıldı.')).toBeTruthy();
    expect(screen.getByRole('tabpanel', { name: 'Genel' })).toBeTruthy();
    cleanup();
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=yok');
    expect(await screen.findByText('Böyle bir sekme yok; Genel açıldı.')).toBeTruthy();
    cleanup();
    sunucuKur(HEPSI, {
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'h1', no: 9, kayit: ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'), surum: 1 }], toplam: 1 }),
    });
    yeniEkranAc('/malzemeler/kart/h1?sekme=teknik');
    expect(await screen.findByText('Bu kartta Teknik sekmesi yok; Genel açıldı.')).toBeTruthy();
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
  test('katalog araması adreste durur: adresle açılan katalog süzülü gelir, geri bağlantısı aynı adrese döner (5237)', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler?ara=C45');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('C45');
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme Kataloğu' }));
    await waitFor(() => { expect([screen.getByTestId('adres').textContent, screen.getByTestId('arama').textContent]).toEqual(['/malzemeler', '?ara=C45']); });
  });

  test('geri bağlantısı katalogu aynı aramayla açar; menüden gelen katalog temiz açılır', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    const ara = await screen.findByRole('searchbox', { name: 'Katalogda ara' });
    fireEvent.change(ara, { target: { value: 'C45' } });
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    await sayfa();
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme Kataloğu' }));
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('C45');
    cleanup();
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('');
  });

  test('saklanan katalog durumu geri bağlantısı olmadan okunmaz', async () => {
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

// 4520 a: eski uzun Kart sekmesi bölündü: Genel'de föy başı (kod, ad, künye) tekrar etmez ve teknik bölümler yoktur; Teknik'te yalnız
// eşdeğer, teknik ve ek özellikler; Stok sekmesinde "Depoda göster" haritayı kart koduyla açar.
describe('4520 a: malzeme sayfası sekmeleri', () => {
  // Taşınan bilgi kaybolmaz: revizyon geçmişi değişiklik yönetimini görmeyende de Değişiklikler'de; Logo stoğu Stok'u görende Stok'ta, görmeyende Genel'de.
  test('değişiklik yönetimini görmeyen okuyan revizyonlu kartta revizyonları Değişiklikler sekmesinde görür', async () => {
    const kayit = { ...ornekKayit('r1', 'HM-ORN-00077', 'Örnek revizyonlu çubuk'), rev: [{ t: 1765900000000, by: 3, byAd: 'Örnek Kişi', yeni: true }] };
    sunucuKur(OKUYAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'r1', no: 7, kayit, surum: 1 }], toplam: 1 }) });
    yeniEkranAc('/malzemeler/kart/r1');
    await sayfa();
    expect(sekmeAdlari()).toContain('Değişiklikler');
    expect(screen.queryByText(/Revizyon geçmişi/)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Değişiklikler' }));
    const panel = await screen.findByRole('tabpanel', { name: 'Değişiklikler' });
    expect(within(panel).getByText('Revizyon geçmişi (1)')).toBeTruthy();
  });

  test('Logo stoğu: Stok\'u gören Stok sekmesinde görür (Genel\'de yok); görmeyen Genel\'de görür', async () => {
    const logo = { 'GET /logo/malzeme-karti/HM-MET-C45-0001': () => json(200, LOGO_BOLUMU) };
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK), ...logo });
    yeniEkranAc('/malzemeler/kart/mornek1');
    const genel = await screen.findByRole('tabpanel', { name: 'Genel' });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(within(genel).queryByText('Stok · ambar ambar')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Stok ve ihtiyaç' }));
    expect(await within(await screen.findByRole('tabpanel', { name: 'Stok ve ihtiyaç' })).findByText('Stok · ambar ambar')).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    sunucuKur(OKUYAN, logo);
    yeniEkranAc('/malzemeler/kart/mornek1');
    expect(await within(await screen.findByRole('tabpanel', { name: 'Genel' })).findByText('Stok · ambar ambar')).toBeTruthy();
  });

  test('Genel föy başını tekrar etmez, teknik bölümler Teknik sekmesindedir', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1');
    const genel = await screen.findByRole('tabpanel', { name: 'Genel' });
    expect(genel.querySelector('.tc-foy-bas')).toBeNull();
    expect(within(genel).getByRole('region', { name: 'Tanım' })).toBeTruthy();
    expect(within(genel).queryByRole('region', { name: 'Teknik özellikler' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Teknik' }));
    const teknik = await screen.findByRole('tabpanel', { name: 'Teknik' });
    expect(within(teknik).getByRole('region', { name: 'Teknik özellikler' })).toBeTruthy();
    expect(within(teknik).queryByRole('region', { name: 'Tanım' })).toBeNull();
    expect(screen.getByTestId('arama').textContent).toBe('?sekme=teknik');
  });

  test.each([['Genel', ''], ['Stok ve ihtiyaç', '?sekme=stok']])('%s sekmesinde "Depoda göster" haritayı kart koduyla açar', async (sekme, sorgu) => {
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc(`/malzemeler/kart/mornek1${sorgu}`);
    const bag = await within(await screen.findByRole('tabpanel', { name: sekme })).findByRole('link', { name: /Depoda göster/ });
    expect(bag.getAttribute('href')).toBe('/atolye?ara=HM-MET-C45-0001');
  });
});

