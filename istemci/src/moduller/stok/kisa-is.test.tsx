import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { IsKutusuCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { ekranOlsun, kisaKayitFarki } from '../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// Zaman metni bu yılın yılını yazmaz; sonuç koşulan güne bağlı olmasın.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-26T09:00:00Z') }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const ISTEK = isSatiri({
  anahtar: 'istek:5', tur: 'istek', no: 'MI-000005', ozet: 'Malzeme isteği', malzeme: 'ORN sac', malzemeKod: 'ORN-K-1', kalite: 'S235', olcu: '10×1500', miktar: '51.000', birim: 'kg', lotKalite: 'serbest',
  nereden: 'Depo', nereye: 'ORN Torna 2', aciklama: 'ORN not', durum: 'Açık', zaman: '2026-06-02T08:07:00Z', kimden: 'ORN Operatör',
  emir: { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 30 }, proje: { id: 4, kod: 'ORN-P4', ad: 'ORN proje' } as IsSatiri['proje'], etiket: { partiId: 3, no: 'ORN-L3' },
  eylemler: [{ anahtar: 'teslim-et', kayitId: 5 }, { anahtar: 'uretime-ver', kayitId: 5 }],
});
const SATIRLAR: IsSatiri[] = [
  ISTEK,
  // Düğmesi "Aç" olan iş, birimsiz miktar, karantinadaki lot.
  isSatiri({ anahtar: 'toplama:6', tur: 'transfer', no: 'TL-000006', ozet: 'Toplama listesi', malzeme: 'ORN mil', miktar: '3', nereden: 'ORN raf', lotKalite: 'karar_bekliyor', aciklama: '', durum: 'Topluyor',
    zaman: '2026-06-02T09:00:00Z', eylemler: [{ anahtar: 'incele', kayitId: 6 }] }),
  // Malzemesiz iş: başlık numara; numarası Nereden'de de yazıyor.
  isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', ozet: 'Hizmet kabulü', nereden: 'SA-000007', nereye: 'Mal kabul', durum: 'Gecikti', ton: 'uyari', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] }),
  isSatiri({ anahtar: 'sayim:3', tur: 'sayim', no: 'ORN-A-01', ozet: 'Konum sayılacak', zaman: '2026-06-01T08:00:00Z', durum: 'Süresi geçti', ton: 'uyari', eylemler: [{ anahtar: 'say', kayitId: 3 }] }),
  isSatiri({ anahtar: 'pano:eksi', tur: 'uyari', no: '2', ozet: '2 malzeme eksi bakiyede', durum: 'Bakılacak', ton: 'hata', eylemler: [{ anahtar: 'incele', kayitId: null }] }),
  // Sipariş ve firma yok: yapılacak düğme de yok.
  isSatiri({ anahtar: 'fasona:78', tur: 'fason', no: 'ORN-UE-10', ozet: 'Fasona gidecek', malzeme: 'ORN kapak', malzemeKod: 'ORN-K-2', miktar: '2', birim: 'adet', nereden: 'Depo', aciklama: 'Sipariş yok', durum: 'Firma seçilmedi', ton: 'uyari', kimden: 'ORN Freze' }),
];
const sayfa = async (satirlar = SATIRLAR) => {
  sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi(satirlar)), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
  ac('/stok');
  await screen.findByRole('table', { name: 'Bekleyen depo işleri' });
};
const satir = (k: string) => document.querySelector<HTMLElement>(`tr[data-satir="${k}"]`)!;
const oku = (k: string) => {
  const y = (s: string) => [...satir(k).querySelectorAll(s)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
  return { baslik: y('.tc-kisa-baslik')[0], alt: y('.tc-kisa-alt')[0], rozet: y('.tc-kisa-rozet')[0], satirlar: y('.tc-kisa-satir'), not: y('.tc-kisa-not')[0] };
};
const acilan = (k: string) => {
  fireEvent.click(within(satir(k)).getByRole('button', { name: /^Ayrıntı: / }));
  return [...satir(k).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
};

describe('Depo işleri, telefonda kısa kayıt (5238)', () => {
  it('"Ayrıntı" açılınca geniş ekranda yazan her şey telefonda da yazar; uyarılar ve düğmeler kapalıyken de görünür', async () => {
    expect(await kisaKayitFarki(() => sayfa())).toEqual({ yazmayan: [], gizliUyari: [], eksikEylem: [], kaybolan: [] });
  });

  it('kapalı kayıt: ne, ne kadar, nereden nereye, ne zaman, kimden ve düğme; kod, emir, proje "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku('istek:5')).toEqual({ baslik: 'ORN sac', alt: 'S235Açık · 10×1500 · MI-000005', rozet: 'Açık', satirlar: ['51 kg · Depo → ORN Torna 2', '02.06 11:07 · ORN Operatör'], not: 'ORN not' });
    expect(within(satir('istek:5')).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
    expect(acilan('istek:5')).toEqual(['proje', 'tur', 'malzeme', 'lotKalite', 'emir', 'isEmri', 'ozet', 'bekleme', 'etiket', 'islem']);
  });

  it('düğmesi işi söylemeyen satırda iş türü, serbest olmayan lotta durumu kapalıyken yazar; birimsiz miktar adıyla', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku('toplama:6')).toMatchObject({ baslik: 'ORN mil', alt: 'TransferTopluyor · TL-000006', satirlar: ['Karantina · Miktar 3 · Nereden: ORN raf', '02.06 12:00'] });
    expect(acilan('toplama:6')).not.toContain('lotKalite');
  });

  it('5812: bitmiş işin eksisi: tür yerine kendi satırında kimin eksisi olduğu, altında gönderilememe nedeni kapalıyken de yazar', async () => {
    ekranOlsun(true);
    await sayfa([isSatiri({ anahtar: 'kapali-eksi:7:3:21:0', tur: 'uyari', no: 'ORN-UE-7', ozet: 'Bitmiş işin malzemesi verilmemiş', malzeme: 'ORN mil', malzemeKod: 'ORN-K-3', miktar: '3', birim: 'kg', nereye: 'ORN Torna 1',
      aciklama: 'Depoda bu malzemeden yok. Raf sayılmalı ya da kabul yazılmalı.', neden: 'Depoda bu malzemeden yok.', durum: 'Eksi', ton: 'hata', eylemler: [{ anahtar: 'incele', kayitId: 3 }] })]);
    expect(oku('kapali-eksi:7:3:21:0')).toMatchObject({ baslik: 'ORN mil', alt: 'ORN-UE-7Eksi', satirlar: ['Bitmiş işin malzemesi verilmemiş', '3 kg · Nereye: ORN Torna 1'], not: 'Depoda bu malzemeden yok.' });
  });

  it('malzemesiz işte başlık numara, altında konu; aynı numara Nereden diye yinelenmez. Özet satırının sayısı numara sayılmaz', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku('siparis:7')).toMatchObject({ baslik: 'SA-000007', alt: 'Hizmet kabulüGecikti', satirlar: ['Nereye: Mal kabul'] });
    expect(oku('sayim:3')).toMatchObject({ baslik: 'ORN-A-01', satirlar: ['01.06 11:00 · Sayım süresi doldu'] });
    expect(oku('pano:eksi')).toMatchObject({ baslik: '2 malzeme eksi bakiyede', alt: 'UyarıBakılacak', satirlar: [] });
  });

  it('yapılacak işi olmayan satırda düğmenin yeri boş kalır, tarihi bilinmeyen iş "Ayrıntı"da "Tarihi yok" der', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(satir('fasona:78').querySelector('td[data-sutun="islem"], .tc-tablo-kisa-sag')).toBeNull();
    expect(oku('fasona:78')).toMatchObject({ rozet: 'Firma seçilmedi', satirlar: ['2 adet · Nereden: Depo', 'ORN Freze'], not: 'Sipariş yok' });
    expect(acilan('fasona:78')).toEqual(expect.arrayContaining(['zaman', 'islem']));
    expect(satir('fasona:78').querySelector('td[data-sutun="zaman"]')?.textContent).toContain('Tarihi yok');
  });

  it('telefonda sayılar tek sırada: işi olan uyarı türleri önde, sayısı 0 olanlar sonda; geniş ekranda sıra değişmez', async () => {
    const adlar = () => within(screen.getByRole('group', { name: 'Depo işleri özeti' })).getAllByRole('button').map((d) => d.querySelector('.tc-sayi-baslik')?.textContent);
    ekranOlsun(true);
    const satirlar = SATIRLAR.filter((s) => s.tur !== 'transfer');
    await sayfa(satirlar);
    expect(adlar()).toEqual(['Uyarı', 'Sayım', 'Fason', 'Malzeme isteği', 'Mal kabul', 'Sevk', 'Transfer']);
    cleanup();
    ekranOlsun(false);
    await sayfa(satirlar);
    expect(adlar()).toEqual(['Malzeme isteği', 'Mal kabul', 'Sevk', 'Transfer', 'Sayım', 'Fason', 'Uyarı']);
  });

  it('okunamayan tür işi varmış gibi durur: sayısı bilinmeyen tür, 0 olanların arkasına atılmaz', async () => {
    ekranOlsun(true);
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ISTEK], ['transfer'])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByRole('table', { name: 'Bekleyen depo işleri' });
    const adlar = within(screen.getByRole('group', { name: 'Depo işleri özeti' })).getAllByRole('button').map((d) => d.querySelector('.tc-sayi-baslik')?.textContent);
    expect(adlar).toEqual(['Malzeme isteği', 'Transfer', 'Mal kabul', 'Sevk']);
  });
});
