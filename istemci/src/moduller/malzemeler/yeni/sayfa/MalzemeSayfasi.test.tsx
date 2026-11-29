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
const sayfa = () => screen.findByRole('region', { name: 'Malzeme sayfası' });
const sekmeAdlari = () => (screen.queryByRole('tablist', { name: 'Malzeme sayfası' }) ? screen.getAllByRole('tab').map((t) => t.textContent?.trim()) : []);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3839 malzeme sayfası: sekmeler ve yetki', () => {
  test('yalnız katalog okuyan Kart sekmesini görür; sekme şeridi çizilmez, stok ucu çağrılmaz', async () => {
    const istekler = sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1');
    expect(within(await sayfa()).getByRole('heading', { name: /Örnek çubuk C45/ })).toBeTruthy();
    expect(sekmeAdlari()).toEqual([]);
    expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler/'))).toBe(false);
  });

  test('stok okuyan Stok sekmesini görür; sekme seçilince stok ucu kart no ile okunur', async () => {
    const istekler = sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Kart', 'Stok']);
    expect(istekler.some((i) => i.yol === '/stok/malzemeler/1')).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Stok' }));
    expect(await screen.findByText('12,5 kg')).toBeTruthy();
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
    expect(sekmeAdlari()).toEqual(['Kart', 'Satış']);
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

  test('Kart sekmesine dönünce adreste sekme kalmaz', async () => {
    sunucuKur(STOKCU, { 'GET /stok/malzemeler/1': () => json(200, STOK) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    await sayfa();
    fireEvent.click(screen.getByRole('tab', { name: 'Kart' }));
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.getByRole('tabpanel', { name: 'Kart' })).toBeTruthy();
  });

  test('her okuma yetkisi olan dört sekmeyi görür; hizmet kartında yalnız Kart kalır', async () => {
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1');
    await sayfa();
    expect(sekmeAdlari()).toEqual(['Kart', 'Stok', 'Üretim', 'Değişiklikler']);
    cleanup();
    sunucuKur(HEPSI, {
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'h1', no: 9, kayit: ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'), surum: 1 }], toplam: 1 }),
    });
    yeniEkranAc('/malzemeler/kart/h1');
    await sayfa();
    expect(sekmeAdlari()).toEqual([]);
  });

  test('görmediği sekmenin adresi Kart açar ve nedenini yazar; olmayan sekme de', async () => {
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=stok');
    expect(await screen.findByText('Bu sekmeyi görme yetkin yok; Kart açıldı.')).toBeTruthy();
    expect(screen.getByRole('tabpanel', { name: 'Kart' })).toBeTruthy();
    cleanup();
    sunucuKur(HEPSI);
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=yok');
    expect(await screen.findByText('Böyle bir sekme yok; Kart açıldı.')).toBeTruthy();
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
