import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalKabulTaslagiCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, DepoSevkCevabi, EmirTamamlamaCevabi, KonumlarCevabi, MalKabulCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { sorguIstemcisi } from '../../ortak/veri/sorgu-istemcisi.ts';
import { MalKabul } from './MalKabul.tsx';
import { DEPOCU, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 3087 a, 3091 a: yarım kalan mal kabul taslağı. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SATIR = {
  anahtar: 1, kart: '', miktar: '10', konumId: '', tedarikciPartiNo: 'ORN-TP-1', dokumNo: '', sertifikaNo: '', ambalajTur: '', ambalajOlcu: '', ozelL: '', ozelW: '', ozelH: '',
  ambalajSayisi: '', ambalajIci: '', elleMiktar: true, siparisSatirId: '', siparisEtiketi: '', siparisRevizyonu: '', yururlukRevizyonu: '', revizyonUyusmuyor: false,
  hizmetKarti: '', donus: 'fason', gidenKart: '', fasonKonumId: '', gidenMiktar: '', gidenParti: '', fasonIsEmriId: '', fasonIsEtiketi: '', bekleyenFasonIsi: '',
  sertifikaOzet: '', sertifikaAdi: '', sertifikaYukleniyor: false, sevkKalemiId: '', sevkEtiketi: '', sonKullanma: '',
};
const TASLAK: MalKabulTaslagiCevabi = { taslak: { govde: { tur: 'diger', irsaliye: 'ORN-IRS-12', satirlar: [SATIR] }, surum: 3, guncellendi: '2026-11-12T09:41:00+03:00' } };
const BELGE = { belge: { id: 5, no: 'MK-000005' }, hareketIdler: [] } as unknown as MalKabulCevabi;

function kur(
  taslak: MalKabulTaslagiCevabi,
  kaydet: () => Response | Promise<Response> = () => json(200, { surum: 4, guncellendi: '2026-11-12T09:45:00+03:00' }),
  teslim: () => Response | Promise<Response> = () => json(200, BELGE),
): Istek[] {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  return sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [{ id: 41, siparisNo: 'ORN-SIP-41', talepNo: '', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 901, malzemeTur: 'hammadde', kalemAdi: 'Deneme sac', miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: null, stokBirimi: 'adet', donusum: null }] }),
    'GET /stok/mal-kabul-taslagi': () => json(200, taslak),
    'POST /stok/mal-kabul-taslagi/kaydet': kaydet,
    'POST /stok/mal-kabul-taslagi/sil': () => json(200, { silindi: true }),
    'POST /stok/mal-kabul': teslim,
  });
}
const gecikmeli = (ms: number, cevap: () => Response) => () => new Promise<Response>((r) => setTimeout(() => r(cevap()), ms));
// Kalemsiz form gönderilmez (5502): açık siparişten bir kalem eklenir.
const kalemliGonder = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Kabul et' }));
};
const irsaliyeAlani = () => screen.getByLabelText('İrsaliye no') as HTMLInputElement;

describe('Yarım kalan mal kabul (3087, 3091)', () => {
  it('kutu taslağı özetler; "Devam et" formu doldurur, değişiklik sürümle kaydedilir, teslimde taslak silinir', async () => {
    const istekler = kur({ taslak: { ...TASLAK.taslak!, govde: { ...TASLAK.taslak!.govde, satirlar: [{ ...SATIR, kart: '901' }] } } });
    ac('/stok/mal-kabul');
    const kutu = await screen.findByRole('status', { name: 'Yarım kalan mal kabul' });
    expect(kutu.textContent).toContain('İrsaliye ORN-IRS-12');
    expect(kutu.textContent).toContain('1 satır');
    expect(istekler.some((i) => i.yol.startsWith('/stok/mal-kabul-taslagi/kaydet'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Devam et' }));
    await waitFor(() => expect(irsaliyeAlani().value).toBe('ORN-IRS-12'));
    expect(screen.queryByRole('status', { name: 'Yarım kalan mal kabul' })).toBeNull();
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-13' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet')).toBe(true), { timeout: 4000 });
    const k = istekler.find((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet')!;
    expect(k.govde).toMatchObject({ surum: 3, govde: { tur: 'diger', irsaliye: 'ORN-IRS-13' } });
    expect(await screen.findByText(/Taslak kaydedildi/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ taslakSil: true, irsaliyeNo: 'ORN-IRS-13' });
  }, 10000);

  it('G5: değişmeyen form yeniden kaydedilmez; değişince bir kez daha kaydedilir', async () => {
    const istekler = kur({ taslak: null });
    ac('/stok/mal-kabul');
    const kayitlar = () => istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet');
    fireEvent.change(await screen.findByLabelText('İrsaliye no'), { target: { value: 'ORN-IRS-21' } });
    await waitFor(() => expect(kayitlar()).toHaveLength(1), { timeout: 4000 });
    await new Promise((r) => { setTimeout(r, 4500); });
    expect(kayitlar()).toHaveLength(1);
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-22' } });
    await waitFor(() => expect(kayitlar()).toHaveLength(2), { timeout: 4000 });
    expect(kayitlar()[1]!.govde).toMatchObject({ surum: 4, govde: { irsaliye: 'ORN-IRS-22' } });
  }, 15000);

  it('4828: siparişe bağlanamayan dönüşün nedeni kabulden sonra uyarı olarak çıkar', async () => {
    const UYARI = "ORN çubuk: siparişe bağlanmadı. Mal kabul > Sipariş bağı bekliyor'dan bağlayın.";
    sunucuKur(DEPOCU, {
      'GET /stok/mal-kabuller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalKabullerCevabi),
      'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { ...TASLAK.taslak!, govde: { ...TASLAK.taslak!.govde, satirlar: [{ ...SATIR, kart: '901' }] } } }),
      'POST /stok/mal-kabul': () => json(200, { ...BELGE, uyarilar: [UYARI] }),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByText(UYARI)).toBeTruthy();
  });

  it('5502: uyarı form ekrandayken bir kez yazar; kayıt sürerken formdan çıkılmışsa bildirimle çıkar', async () => {
    const UYARI = 'ORN çubuk: siparişe bağlanmadı.';
    for (const cikildi of [false, true]) {
      let bitir = (): void => {};
      const bekle = new Promise<void>((r) => { bitir = r; });
      const istekler = sunucuKur(DEPOCU, {
        'GET /stok/mal-kabuller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalKabullerCevabi),
        'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { ...TASLAK.taslak!, govde: { ...TASLAK.taslak!.govde, satirlar: [{ ...SATIR, kart: '901' }] } } }),
        'POST /stok/mal-kabul': async () => { await bekle; return json(200, { ...BELGE, uyarilar: [UYARI] }); },
      });
      ac('/stok/mal-kabul');
      fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Kabul et' }));
      await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
      if (cikildi) fireEvent.click(screen.getByRole('tab', { name: 'Mal kabulü yapılanlar' }));
      bitir();
      await screen.findByText('Mal kabul kaydedildi.');
      expect(await screen.findAllByText(UYARI)).toHaveLength(1);
      cleanup();
    }
  });

  it("4682: GKK'lı taslak satırında seçilmiş karantina konumu, karantina listesi geç gelse de korunur", async () => {
    let listeyiVer = (): void => {};
    const gecikenListe = new Promise<void>((r) => { listeyiVer = r; });
    const krn = (id: number, kod: string) => ({ id, kod, ad: null, tur: 'karantina', satirSayisi: 0 });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': async () => { await gecikenListe; return json(200, { satirlar: [krn(50, 'ORN-KRN-1'), krn(51, 'ORN-KRN-2')], toplam: 2 }); },
      'GET /stok/mal-kabuller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalKabullerCevabi),
      'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { ...TASLAK.taslak!, govde: { ...TASLAK.taslak!.govde, satirlar: [{ ...SATIR, kart: '901', konumId: '51' }] } } }),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk: true } }),
      'POST /stok/mal-kabul': () => json(200, BELGE),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await screen.findByText("GKK'ya gider:");
    listeyiVer();
    await waitFor(() => expect((screen.getByLabelText('Karantina konumu') as HTMLSelectElement).value).toBe('51'));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')?.govde).toMatchObject({ satirlar: [{ malzemeId: 901, konumId: 51 }] }));
  });

  // 4682 b: taslak açılırken kartın GKK bilgisi ve konumun türü sonradan gelir; seçimler o arada yer değiştirmez, kaybolmaz.
  it.each([
    ['karantina ve hedef raf ayrı kalır', { konumId: '51', hedefKonumId: '61' }, { konumId: 51, hedefKonumId: 61 }],
    ['önceden seçilen raf hedefe geçer', { konumId: '61' }, { hedefKonumId: 61 }],
    ['seçili hedef, konumda kalan rafla ezilmez', { konumId: '62', hedefKonumId: '61' }, { hedefKonumId: 61 }],
  ])("4682 b: GKK'lı taslak satırında %s", async (_ad, secim, beklenen) => {
    const krn = (id: number, kod: string) => ({ id, kod, ad: null, tur: 'karantina', satirSayisi: 0 });
    let ozetiVer = (): void => {};
    let konumuVer = (): void => {};
    const gecikenOzet = new Promise<void>((r) => { ozetiVer = r; });
    const gecikenKonum = new Promise<void>((r) => { konumuVer = r; });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [krn(50, 'ORN-KRN-1'), krn(51, 'ORN-KRN-2')], toplam: 2 }),
      'GET /stok/konumlar/61': async () => { await gecikenKonum; return json(200, { konum: { id: 61, kod: 'ORN-R-61', ad: null, tur: 'raf_gozu', satirSayisi: 0, aktif: true, yer: null }, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }); },
      'GET /stok/konumlar/62': () => json(200, { konum: { id: 62, kod: 'ORN-R-62', ad: null, tur: 'raf_gozu', satirSayisi: 0, aktif: true, yer: null }, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/mal-kabuller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalKabullerCevabi),
      'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { ...TASLAK.taslak!, govde: { ...TASLAK.taslak!.govde, satirlar: [{ ...SATIR, kart: '901', ...secim }] } } }),
      'GET /stok/malzemeler/901/ozet': async () => { await gecikenOzet; return json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk: true } }); },
      'POST /stok/mal-kabul': () => json(200, BELGE),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await screen.findByLabelText('Konum');
    ozetiVer();
    await screen.findByLabelText('Karantina konumu');
    konumuVer();
    await waitFor(() => expect((screen.getByLabelText('Hedef raf') as HTMLInputElement).value).toBe('ORN-R-61'));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    const [satir] = (istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde as { satirlar: Record<string, unknown>[] }).satirlar;
    expect({ konumId: satir!.konumId, hedefKonumId: satir!.hedefKonumId }).toEqual({ konumId: undefined, ...beklenen });
  });

  it('kutuya dokunmadan yeni form yazılırsa taslak ezilmez ve teslimde silinmez', async () => {
    const istekler = kur(TASLAK);
    ac('/stok/mal-kabul');
    await screen.findByRole('status', { name: 'Yarım kalan mal kabul' });
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-20' } });
    await new Promise((r) => setTimeout(r, 2500));
    expect(istekler.some((i) => i.yol.startsWith('/stok/mal-kabul-taslagi/'))).toBe(false);
    await kalemliGonder();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ taslakSil: false });
  }, 10000);

  it('teslim sürerken taslak kaydedilmez: 2 sn dolmadan basılan yavaş teslimden sonra taslak oluşmaz', async () => {
    const istekler = kur({ taslak: null }, undefined, gecikmeli(3500, () => json(200, BELGE)));
    ac('/stok/mal-kabul');
    await screen.findByLabelText('İrsaliye no');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul-taslagi')).toBe(true));
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-40' } });
    await new Promise((r) => setTimeout(r, 500));
    await kalemliGonder();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ taslakSil: false });
    await new Promise((r) => setTimeout(r, 4500));
    expect(istekler.some((i) => i.yol.startsWith('/stok/mal-kabul-taslagi/'))).toBe(false);
  }, 12000);

  it('yolda kayıt varken teslim edilirse taslak teslimle silinir; teslimden sonra yazılan kayıt kendi sürümüyle silinir', async () => {
    const istekler = kur({ taslak: null }, gecikmeli(1500, () => json(200, { surum: 1, guncellendi: '2026-11-12T09:45:00+03:00' })));
    ac('/stok/mal-kabul');
    await screen.findByLabelText('İrsaliye no');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul-taslagi')).toBe(true));
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-41' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet')).toBe(true), { timeout: 4000 });
    await kalemliGonder();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ taslakSil: true });
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/mal-kabul-taslagi/sil')?.govde).toEqual({ surum: 1 }), { timeout: 4000 });
    expect(screen.queryByText(/Taslak kaydedildi/)).toBeNull();
  }, 12000);

  it('"Sil, yeni başla" taslağı okunan sürümle siler', async () => {
    const istekler = kur(TASLAK);
    ac('/stok/mal-kabul');
    await screen.findByRole('status', { name: 'Yarım kalan mal kabul' });
    fireEvent.click(screen.getByRole('button', { name: 'Sil, yeni başla' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/mal-kabul-taslagi/sil')?.govde).toEqual({ surum: 3 }));
  });

  it('başka cihaz değiştirdiyse "Taslak başka cihazda değişti" çıkar, kayıt durur; "Oradakini aç" kutuyu yeniden gösterir', async () => {
    const istekler = kur({ taslak: null }, () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka biri tarafından değiştirildi.' }));
    ac('/stok/mal-kabul');
    await screen.findByLabelText('İrsaliye no');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul-taslagi')).toBe(true));
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-30' } });
    expect(await screen.findByText(/Taslak başka cihazda değişti/, undefined, { timeout: 4000 })).toBeTruthy();
    const sayi = istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet').length;
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-31' } });
    await new Promise((r) => setTimeout(r, 2500));
    expect(istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet').length).toBe(sayi);
    fireEvent.click(screen.getByRole('button', { name: 'Oradakini aç' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi').length).toBeGreaterThan(1));
  }, 12000);
});

// 4683: taslağı sürümüyle tutan sunucu ve uygulamanın kendi sorgu istemcisi (30 sn tazelik); form İşler'deki gibi pencerede açılır.
const siparisSatiri = (id: number): AcikSiparisSatiri => ({ id, siparisNo: `ORN-SIP-${String(id)}`, talepNo: 'ORN-TLP-1', tedarikciAdi: 'Deneme tedarikçi', malzemeId: 900 + id,
  malzemeTur: 'hammadde', kalemAdi: `Deneme kalem ${String(id)}`, miktar: '5', kalanMiktar: '5', birim: 'adet', beklenenTeslim: null });
type Saklanan = NonNullable<MalKabulTaslagiCevabi['taslak']>;
// Formu kendiliğinden dolduran öteki iki kaynak: sevk kalemi ve emrin eksikleri.
const SEVK: DepoSevkCevabi = { satirlar: [{ kalemId: 32, is: 'kabul', kaynak: 'fason', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: 922, malzemeAd: 'Deneme çubuk', adet: '5',
  kabulAdet: null, firmaId: 9, firmaAd: 'Örnek Firma B', tasima: 'biz', tetiklendi: '2026-11-12T09:00:00+03:00', erken: false, siparisSatirId: null }] };
const TAMAMLAMA = {
  emir: { id: 12, emirNo: 'ORN-UE-12', durum: 'acik', adet: 5, malzemeId: 950, malzemeAd: 'Deneme parça' }, cikti: { girilen: '0', kalan: '5' },
  bilesenler: [{ malzemeId: 911, malzemeAd: 'Deneme sac', hizmet: false, brut: '5', verilen: '0', kalan: '5', mevcut: '0', eksik: '5' }],
} as unknown as EmirTamamlamaCevabi;
function taslakTutanSunucu(ilk: Saklanan | null = null, kayitSuresi = 0, doldurmaSuresi = 0) {
  let taslak = ilk, okumaBozuk = false;
  const zaman = '2026-11-12T09:45:00+03:00', bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  let cakisan = 0;
  const cakisma = () => { cakisan += 1; return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka biri tarafından değiştirildi.' }); };
  const istekler = sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': gecikmeli(doldurmaSuresi, () => json(200, { satirlar: [siparisSatiri(41), siparisSatiri(42)] } satisfies AcikSiparisSatirlariCevabi)),
    'GET /stok/depo-sevk': gecikmeli(doldurmaSuresi, () => json(200, SEVK)),
    'GET /stok/uretim-emirleri/12/tamamlama': gecikmeli(doldurmaSuresi, () => json(200, TAMAMLAMA)),
    'GET /stok/mal-kabul-taslagi': () => (okumaBozuk ? json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Okunamadı.' }) : json(200, { taslak } satisfies MalKabulTaslagiCevabi)),
    'POST /stok/mal-kabul-taslagi/kaydet': async (g) => {
      const { govde, surum } = g as { govde: Saklanan['govde']; surum: number | null };
      await new Promise((r) => { setTimeout(r, kayitSuresi); });
      if ((taslak?.surum ?? null) !== surum) return cakisma();
      taslak = { govde, surum: (surum ?? 0) + 1, guncellendi: zaman };
      return json(200, { surum: taslak.surum, guncellendi: zaman });
    },
    'POST /stok/mal-kabul-taslagi/sil': (g) => {
      const { surum } = g as { surum: number | null };
      // Sunucudaki gibi: sürümsüz silme hangi taslak varsa onu siler.
      if (taslak && surum !== null && surum !== taslak.surum) return cakisma();
      const silindi = taslak !== null;
      taslak = null;
      return json(200, { silindi });
    },
  });
  return { istekler, taslak: () => taslak, cakisan: () => cakisan, okumaBozuk: (b: boolean) => { okumaBozuk = b; }, baskaCihazYazar: (irsaliye: string) => { taslak = { govde: { tur: 'diger', irsaliye, satirlar: [SATIR] }, surum: (taslak?.surum ?? 0) + 1, guncellendi: zaman }; } };
}
const pencereAc = (istemci: QueryClient, siparisSatirId?: number, adres = '/stok') => render(
  <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><MalKabul gomulu {...(siparisSatirId === undefined ? {} : { siparisSatirId })} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>,
);
const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const kutu = () => screen.findByRole('status', { name: 'Yarım kalan mal kabul' });
// Oturum gelene kadar form çizilmez; taslak okunmadan yazılan değişiklik beklenen sırayı ölçmez.
const formHazir = async (l: Istek[]) => {
  await screen.findByLabelText('İrsaliye no');
  await waitFor(() => expect(l.some((i) => i.yol === '/stok/mal-kabul-taslagi')).toBe(true));
};

describe('Taslak ne zaman oluşur ve kalkar (4683)', () => {
  it('siparişten kendiliğinden dolan form taslak olmaz; kişi bir şey değiştirince olur', async () => {
    const s = taslakTutanSunucu();
    pencereAc(sorguIstemcisi(), 41);
    expect(await screen.findByText(/ORN-SIP-41/)).toBeTruthy();
    await bekle(2800);
    expect(s.taslak()).toBeNull();
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-50' } });
    await waitFor(() => expect(s.taslak()?.govde).toMatchObject({ irsaliye: 'ORN-IRS-50', satirlar: [{ siparisSatirId: '41' }] }), { timeout: 4000 });
  }, 12000);

  it.each([
    ['sipariş satırı', 41, '/stok'],
    ['sevk kalemi', undefined, '/stok?sevkKalemi=32'],
    ['fason siparişi', undefined, '/stok?fasonIsEmri=5&siparisSatiri=41'],
    ['emir eksikleri', undefined, '/stok?emir=12'],
  ])('satır gelmeden ekrana basmak, sonradan dolan satırı taslak yapmaz: %s', async (_ad, siparisSatirId, adres) => {
    const s = taslakTutanSunucu(null, 0, 600);
    pencereAc(sorguIstemcisi(), siparisSatirId, adres);
    await formHazir(s.istekler);
    fireEvent.click(irsaliyeAlani());
    expect(screen.queryByLabelText(/Sayılan miktar/)).toBeNull();
    expect(await screen.findByLabelText(/Sayılan miktar/, undefined, { timeout: 3000 })).toBeTruthy();
    await bekle(2800);
    expect(s.taslak()).toBeNull();
  }, 12000);

  it('"Sil, yeni başla" sonrası formda duran kendiliğinden dolmuş satır taslak olmaz', async () => {
    const s = taslakTutanSunucu(TASLAK.taslak);
    pencereAc(sorguIstemcisi(), 41);
    await kutu();
    expect(await screen.findByText(/ORN-SIP-41/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sil, yeni başla' }));
    await waitFor(() => expect(s.taslak()).toBeNull());
    await bekle(2800);
    expect(s.taslak()).toBeNull();
  }, 12000);

  it('aynı oturumda yeniden açılan form taslağı sunucudan okur: kutu çıkar, "başka cihazda değişti" çıkmaz', async () => {
    const s = taslakTutanSunucu();
    const istemci = sorguIstemcisi();
    const ilk = pencereAc(istemci);
    await formHazir(s.istekler);
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-51' } });
    expect(await screen.findByText(/Taslak kaydedildi/, undefined, { timeout: 4000 })).toBeTruthy();
    ilk.unmount();
    pencereAc(istemci);
    expect((await kutu()).textContent).toContain('İrsaliye ORN-IRS-51');
    fireEvent.click(screen.getByRole('button', { name: 'Devam et' }));
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-52' } });
    await waitFor(() => expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-52'), { timeout: 4000 });
    expect(screen.queryByText(/başka cihazda değişti/)).toBeNull();
  }, 15000);

  it('başka cihaz gerçekten değiştirdiyse "Oradakini aç" oradaki taslağın kutusunu açar', async () => {
    const s = taslakTutanSunucu();
    pencereAc(sorguIstemcisi());
    await formHazir(s.istekler);
    await bekle(100);
    s.baskaCihazYazar('ORN-IRS-60');
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-61' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Oradakini aç' }, { timeout: 4000 }));
    expect((await kutu()).textContent).toContain('İrsaliye ORN-IRS-60');
    await bekle(2500);
    expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-60');
    fireEvent.click(screen.getByRole('button', { name: 'Devam et' }));
    await waitFor(() => expect(irsaliyeAlani().value).toBe('ORN-IRS-60'));
  }, 15000);

  it('"Oradakini aç" okuyamazsa yazı kalır ve form yazmaz; okununca kutu açılır', async () => {
    const s = taslakTutanSunucu();
    pencereAc(sorguIstemcisi());
    await formHazir(s.istekler);
    await bekle(100);
    s.baskaCihazYazar('ORN-IRS-62');
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-63' } });
    const oradaki = await screen.findByRole('button', { name: 'Oradakini aç' }, { timeout: 4000 });
    const kayit = () => s.istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi/kaydet').length;
    const okuma = () => s.istekler.filter((i) => i.yol === '/stok/mal-kabul-taslagi').length;
    const onceKayit = kayit(), onceOkuma = okuma();
    s.okumaBozuk(true);
    fireEvent.click(oradaki);
    await waitFor(() => expect(okuma()).toBeGreaterThan(onceOkuma));
    await bekle(2500);
    expect(screen.getByText(/Taslak başka cihazda değişti/)).toBeTruthy();
    expect(kayit()).toBe(onceKayit);
    s.okumaBozuk(false);
    fireEvent.click(screen.getByRole('button', { name: 'Oradakini aç' }));
    expect((await kutu()).textContent).toContain('İrsaliye ORN-IRS-62');
  }, 15000);

  it('boşaltılan formun taslağı silinir; yeniden yazılınca çakışmadan yeniden oluşur', async () => {
    const s = taslakTutanSunucu();
    pencereAc(sorguIstemcisi());
    await formHazir(s.istekler);
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-70' } });
    await waitFor(() => expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-70'), { timeout: 4000 });
    await screen.findByText(/Taslak kaydedildi/);
    fireEvent.change(irsaliyeAlani(), { target: { value: '' } });
    await waitFor(() => expect(s.taslak()).toBeNull());
    await waitFor(() => expect(screen.queryByText(/Taslak kaydedildi/)).toBeNull());
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-71' } });
    await waitFor(() => expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-71'), { timeout: 4000 });
    expect(screen.queryByText(/başka cihazda değişti/)).toBeNull();
  }, 15000);

  it('kutudaki taslağa karar verilmeden boş form onu silmez', async () => {
    const s = taslakTutanSunucu(TASLAK.taslak);
    pencereAc(sorguIstemcisi());
    await kutu();
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-80' } });
    fireEvent.change(irsaliyeAlani(), { target: { value: '' } });
    await bekle(2500);
    expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-12');
  }, 10000);

  it('yavaş kayıt sürerken yazılan değişiklik kaydın bitmesini bekler; kendi kaydıyla çakışmaz', async () => {
    const s = taslakTutanSunucu(null, 3000);
    pencereAc(sorguIstemcisi());
    await formHazir(s.istekler);
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-90' } });
    await screen.findByText(/Taslak kaydediliyor/, undefined, { timeout: 4000 });
    fireEvent.change(irsaliyeAlani(), { target: { value: 'ORN-IRS-91' } });
    await waitFor(() => expect(s.taslak()?.govde.irsaliye).toBe('ORN-IRS-91'), { timeout: 12000 });
    expect(s.cakisan()).toBe(0);
  }, 20000);
});
