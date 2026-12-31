import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakilacakIs, BakilacakIslerCevabi, DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { zamanMetni } from './gorunum.ts';
import { ac, json, sunucuKur } from './test-ortak.tsx';

// 5515: Defter farkları'ndaki "Bakılacak işler" kartı. Kalite Merkezi'ndeki sekmesi kalite-merkezi/yeni/bakilacak.test.tsx'tedir. Örnek işler uydurmadır.
const DENETCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.eksi-onayla'] };
const DEFTER: DefterFarklariCevabi = { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: null, farklar: [], stokSatiri: 0 };
const is = (ek: Partial<BakilacakIs>): BakilacakIs => ({
  anahtar: 'x', neden: 'karismis', once: true, emirId: 501, emirNo: 'ORN-IS-1', opNo: 10, miktar: '3.00', birim: null, malzemeId: null, sevkEdildi: false, elde: true, ayrinti: ['OP 10 sonrasında serbest görünen 16, kırmızı 1; üründe kırmızı 0'], ...ek,
});
const LISTE: BakilacakIslerCevabi = {
  zaman: '2026-12-29T02:10:00+03:00', guncel: true, satirSayisi: 7,
  satirlar: [
    is({ anahtar: 'a' }),
    is({ anahtar: 'b', neden: 'gecmis', emirId: 502, emirNo: 'ORN-IS-2', sevkEdildi: true, elde: false, miktar: '2', ayrinti: ['2 ret, 0 sağlam sayılmış', 'Sevk edildi: 2 adet, lot ORN-LT-1, son sevk 22.12.2026'] }),
    is({ anahtar: 'c', neden: 'gecmis', emirId: 503, emirNo: 'ORN-IS-3', sevkEdildi: true, elde: true, miktar: '4', ayrinti: [] }),
    is({ anahtar: 'd', neden: 'alis-lotu', emirId: 504, emirNo: 'ORN-IS-4', opNo: null, miktar: '12.500', birim: 'kg', malzemeId: 921, ayrinti: ['Üretim lotu ORN-UL-1'] }),
    is({ anahtar: 'e', neden: 'girmeyen', once: false, emirId: 505, emirNo: 'ORN-IS-5', opNo: null, miktar: null, ayrinti: ['Sayılan bilinmiyor, ürüne giren 0'] }),
    is({ anahtar: 'f', neden: 'eksik-teslim', once: false, emirId: 506, emirNo: 'ORN-IS-6', opNo: null, miktar: null, birim: 'kg', malzemeId: 921, ayrinti: ['Lot ORN-UL-2, malzemenin durduğu yer ORN-A1 (stokta 0 görünüyor), gittiği sanılan yer ORN-IST', 'fark kendiliğinden yazılmaz, yerinde sayılır'] }),
    is({ anahtar: 'g', neden: 'donen-malzeme', once: false, emirId: 507, emirNo: 'ORN-IS-7', opNo: null, miktar: '3.000', birim: 'adet', malzemeId: 921, ayrinti: ['Teslim ORN-TS-1'] }),
  ],
};
const goster = (liste: () => Response) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, DEFTER), 'GET /stok/bakilacak-isler': liste }); ac('/stok/defter-farklari'); };
const satirlar = (tablo: HTMLElement) => within(tablo).getAllByRole('row').slice(1).map((s) => s.textContent);

describe('Bakılacak işler kartı (5515)', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('ne olduğunu, yapılacak işi, en çok adedi ve önceliği yazar; iş numarası işi açar', async () => {
    goster(() => json(200, LISTE));
    const tablo = await screen.findByRole('table', { name: 'Bakılacak işler' });
    expect(screen.getByText(`Bakılacak işler · ${zamanMetni(LISTE.zaman!)}`)).toBeTruthy();
    expect(screen.getByText(/Kesin sonuç değildir: önce parçaya bakın/)).toBeTruthy();
    expect(within(tablo).getByRole('link', { name: 'ORN-IS-1' }).getAttribute('href')).toBe('/uretim-emirleri/501');
    const [a, b, c, d, e, f, g] = satirlar(tablo);
    for (const x of ['OP 10', '3 adet', 'Reddedilen parça serbest görünüyor', 'serbest görünen 16', 'Yapılacak: Sonraki sayımları 0 yapın', 'Önce bakın']) expect(a).toContain(x);
    expect(b).toContain('Yapılacak: Sevk edileni kalite değerlendirsin.');
    expect(b).not.toContain('uygunsuzluk açın');
    expect(c).toContain('Yapılacak: Parçanın durduğu lot için uygunsuzluk açın. Sevk edileni kalite değerlendirsin.');
    for (const x of ['Ham malzeme', '12,5 kg', 'parça no ham malzemenin kodu, miktar boş']) expect(d).toContain(x);
    for (const x of ['Son operasyon', 'Bilinmiyor', 'Bekleyebilir']) expect(e).toContain(x);
    for (const x of ['Ham malzeme', 'Bilinmiyor', 'Bekleyebilir', 'Yerinde kalan ham malzeme stoktan düşülmüş', "Sayım düzeltme ve onaylar'dan önce malzemenin durduğu yeri, sonra gittiği sanılan yeri", 'yerinde sayılır']) expect(f).toContain(x);
    for (const x of ['Ham malzeme', '3 adet', 'Geri dönen ham malzeme işin eksisini kapatmamış', 'sonra eksinin olduğu yeri sayın', 'Teslim ORN-TS-1']) expect(g).toContain(x);
    expect(screen.queryByText('Bakılacak iş yok.')).toBeNull();
  });

  it('süzgeç önce bakılacakları ve sevk edilmişleri ayırır', async () => {
    goster(() => json(200, LISTE));
    await screen.findByRole('table', { name: 'Bakılacak işler' });
    fireEvent.click(screen.getByRole('button', { name: /^Sevk edilmiş/ }));
    await waitFor(() => { expect(satirlar(screen.getByRole('table', { name: 'Bakılacak işler' }))).toHaveLength(2); });
    fireEvent.click(screen.getByRole('button', { name: /^Önce bakın/ }));
    await waitFor(() => { expect(satirlar(screen.getByRole('table', { name: 'Bakılacak işler' }))).toHaveLength(4); });
  });

  it('kesilmiş listede kaç satırın göründüğünü söyler', async () => {
    goster(() => json(200, { ...LISTE, satirSayisi: 612 }));
    expect(await screen.findByText('612 satırın ilk 7 tanesi görünüyor.')).toBeTruthy();
  });

  it.each([
    ['hesap yapılmadıysa', { zaman: null, guncel: false }, 'Bakılacak işler · henüz hesaplanmadı', 'Henüz hesaplanmadı. Liste gece hesaplanır.'],
    ['son gece düştüyse', { zaman: LISTE.zaman, guncel: false }, 'Son gecenin hesabı yapılamadı, liste eski', 'Son gecenin hesabı yapılamadı. Önceki hesapta satır yoktu.'],
  ])('%s boş liste temiz gibi görünmez', async (_ad, hal, baslik, bos) => {
    goster(() => json(200, { ...hal, satirSayisi: 0, satirlar: [] }));
    expect(await screen.findByText(baslik)).toBeTruthy();
    expect(screen.getByText(bos)).toBeTruthy();
    expect(screen.queryByText('Bakılacak iş yok.')).toBeNull();
  });

  it('liste alınamazsa neyin alınamadığını kendi kartında söyler', async () => {
    goster(() => json(500, { hata: 'Sunucu hatası' }));
    expect((await screen.findByText(/^Bakılacak işler listesi alınamadı\./)).closest('section')!.textContent).toContain('Bakılacak işler');
  });

  it('hesap tamam ve satır yoksa "Bakılacak iş yok" yazar', async () => {
    goster(() => json(200, { zaman: LISTE.zaman, guncel: true, satirSayisi: 0, satirlar: [] }));
    expect(await screen.findByText('Bakılacak iş yok.')).toBeTruthy();
  });

  it('5623: eksik bitmiş öteki dal, yapılacak işi ve bilerek eksik kapatılan işi anlatır', async () => {
    goster(() => json(200, { ...LISTE, satirSayisi: 1, satirlar: [is({ neden: 'eksik-dal', once: false, opNo: 27, miktar: '4', ayrinti: ['Sayılan 5, gereken 9', 'Ayrı ilerleyen parti: ORN-IS-1/1'] })] }));
    const [a] = satirlar(await screen.findByRole('table', { name: 'Bakılacak işler' }));
    for (const x of ['OP 27', '4 adet', 'Bekleyebilir', 'Operasyon eksik adetle bitmiş', 'Sayılan 5, gereken 9', 'Ayrı ilerleyen parti: ORN-IS-1/1', 'Yapılacak: Bilerek eksik kapatılmadıysa Üretim Terminali\'nde bu operasyonu açın', 'sırayla aynısını yapın']) expect(a).toContain(x);
  });

  it('5771: teslim alınmadan sayılan kırmızı parça bekletilmez ve ürünün lotuna uygunsuzluk açtırır', async () => {
    goster(() => json(200, { ...LISTE, satirSayisi: 1, satirlar: [is({ neden: 'atlanan-kirmizi', once: true, opNo: 20, miktar: '3', ayrinti: ['Lot ORN-UL-3, kırmızı parçanın durduğu yer ORN-IST'] })] }));
    const [a] = satirlar(await screen.findByRole('table', { name: 'Bakılacak işler' }));
    for (const x of ['OP 20', '3 adet', 'Kırmızı parça teslim alınmadan sayılmış', 'Lot ORN-UL-3', 'ürünün lotu) uygunsuzluk açın']) expect(a?.textContent).toContain(x);
  });
});
