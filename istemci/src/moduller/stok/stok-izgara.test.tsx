import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { MalzemelerCevabi, MalzemeStokSatiri, TurListesiCevabi, TurListesiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { sahteHesap, yanit } from '../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3911 b: Stok Merkezi listeleri Malzeme Kataloğu ızgarasıyla: her genişlikte tablo, görünüm sekmeleri (ekranın süzgeci,
// sayısıyla), başlık menüsünde sütun süzgeci, kayıtlı görünüm.
const SATIR: MalzemeStokSatiri = {
  malzemeId: 901, ad: 'ORN sac', stokKodu: 'ORN-HM-001', tur: 'hammadde', birim: 'kg', toplam: '12', serbest: '7', statude: '3', rezerve: '1', kritikSeviye: '5',
  durum: 'yeterli', konumSayisi: 1, konumlar: [{ kod: 'A-01-02', katNo: 2, miktar: '12' }],
  kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null,
};
const PANEL = { malzemeCesidi: 4, kritik: 2, eksi: 0, kabulde: 1 };
const cevap = (satirlar: MalzemeStokSatiri[]): MalzemelerCevabi => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });
const kimyasal = (malzemeId: number, ad: string, ek: Partial<TurListesiSatiri> = {}): TurListesiSatiri => ({
  malzemeId, ad, stokKodu: `ORN-KIM-${malzemeId}`, tur: 'sarf', birim: 'lt', toplam: '10', serbest: '10', statude: '0', rezerve: '0', kritikSeviye: null,
  durum: 'tanimsiz', konumSayisi: 1, konumlar: [{ kod: 'A-01-1', katNo: 1, miktar: '10' }], alanlar: {}, kategoriAdi: null, kartDurumu: null,
  varsayilanKonum: null, sonHareket: null, sktTakipli: false, enYakinSkt: null, sktGecmisMiktar: '0', ...ek,
});
const KIMYASAL: TurListesiCevabi = { bugun: '2026-11-04', satirlar: [kimyasal(1, 'ORN bor yağı'), kimyasal(2, 'ORN temizleyici'), kimyasal(3, 'ORN gres')] };
const gorunumler = (etiket: string) => screen.getByRole('group', { name: `${etiket} görünümleri` });

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Stok Merkezi ızgarası (3911 b)', () => {
  it('Malzemeler: durum süzgeci sayılı görünüm sekmesidir, sunucuya gider; sayfalı listede süzgeç satırı yok', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, cevap([SATIR])), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler');
    const tablo = await screen.findByRole('table', { name: 'Malzeme stokları' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    const sekmeler = gorunumler('Malzeme stokları');
    await waitFor(() => expect(within(sekmeler).getByRole('button', { name: /^Kritik/ }).textContent).toContain('2'));
    expect(within(sekmeler).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(sekmeler).getByRole('button', { name: /^Kritik/ }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/malzemeler') && i.yol.includes('durum=kritik'))).toBe(true));
    expect(within(sekmeler).getByRole('button', { name: /^Kritik/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Durum' })).toBeNull();
  });

  it('Malzemeler: adresten gelen süzgecin sekmesi seçili görünür', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, cevap([SATIR])), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler?durum=kabulde');
    await screen.findByRole('table', { name: 'Malzeme stokları' });
    const sekmeler = gorunumler('Malzeme stokları');
    expect(within(sekmeler).getByRole('button', { name: /^Rafa yerleşmemiş/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(sekmeler).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('tür listesi: başlık menüsündeki süzgeç sütunla süzer, temizlenir; görünüm kaydedilir ve geri kurulur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/tur-listeleri/kimyasal': () => json(200, KIMYASAL) });
    const hesap = sahteHesap();
    hesap.kur(fetch);
    ac('/stok/malzemeler/kimyasallar');
    const tablo = await screen.findByRole('table', { name: 'Kimyasallar' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Malzeme sütunu' }));
    const malzemeSuzgeci = await screen.findByRole('searchbox', { name: 'Malzeme süzgeci' });
    fireEvent.change(malzemeSuzgeci, { target: { value: 'gres' } });
    fireEvent.keyDown(malzemeSuzgeci, { key: 'Enter' });
    await waitFor(() => expect(within(tablo).queryByText('ORN bor yağı')).toBeNull());
    expect(within(tablo).getByText('ORN gres')).toBeTruthy();

    const sekmeler = gorunumler('Kimyasallar');
    fireEvent.click(within(sekmeler).getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Gresler' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await within(sekmeler).findByRole('button', { name: 'Gresler' })).toBeTruthy();

    fireEvent.click(within(tablo).getByRole('button', { name: 'Malzeme sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    await waitFor(() => expect(within(tablo).getByText('ORN bor yağı')).toBeTruthy());
    fireEvent.click(within(sekmeler).getByRole('button', { name: 'Gresler' }));
    await waitFor(() => expect(within(tablo).queryByText('ORN bor yağı')).toBeNull());
    expect(within(sekmeler).getByRole('button', { name: 'Gresler' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(sekmeler).getByRole('button', { name: /^Tümü/ }));
    await waitFor(() => expect(within(tablo).getByText('ORN bor yağı')).toBeTruthy());

    // 5240: kayıt hesaptadır; yazılamayan sekme olmaz, silinemeyen sekme ve seçimi yerinde kalır.
    expect(hesap.adlar('stok:tur:kimyasal')).toEqual(['Gresler']);
    fireEvent.click(within(sekmeler).getByRole('button', { name: 'Gresler' }));
    hesap.red = (i) => (i.uc === 'oku' ? null : yanit(422, { kod: 'GECERSIZ', mesaj: 'Yazılamadı.' }));
    fireEvent.click(within(sekmeler).getByRole('button', { name: 'Görünümü sil: Gresler' }));
    expect((await within(sekmeler).findByRole('alert')).textContent).toBe('Gresler: Yazılamadı.');
    expect(within(sekmeler).getByRole('button', { name: 'Gresler' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(sekmeler).getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Yağlar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await within(sekmeler).findByText('Yazılamadı.')).getAttribute('role')).toBe('alert');
    expect(within(sekmeler).queryByRole('button', { name: 'Yağlar' })).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Görünüm adı' }).value).toBe('Yağlar');
  });

  it('seçili kayıtlı görünüm başka cihazda silinmişse seçim hazır görünüme döner, süzgeç yerinde kalır (5240)', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/tur-listeleri/kimyasal': () => json(200, KIMYASAL) });
    const gorunum = (ad: string, malzeme: string) => ({ ad, deger: { sutunSuzgeci: { malzeme } } });
    const hesap = sahteHesap({ 'stok:tur:kimyasal': [gorunum('Gresler', 'gres'), gorunum('Yağlar', 'yağ')] });
    hesap.kur(fetch);
    ac('/stok/malzemeler/kimyasallar');
    const tablo = await screen.findByRole('table', { name: 'Kimyasallar' });
    const sekmeler = gorunumler('Kimyasallar');
    fireEvent.click(await within(sekmeler).findByRole('button', { name: 'Gresler' }));
    await waitFor(() => expect(within(tablo).queryByText('ORN bor yağı')).toBeNull());
    expect(within(sekmeler).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('false');
    hesap.listeler.set('stok:tur:kimyasal', [gorunum('Yağlar', 'yağ')]);
    fireEvent.click(within(sekmeler).getByRole('button', { name: 'Görünümü sil: Yağlar' }));
    await waitFor(() => expect(within(sekmeler).queryByRole('button', { name: 'Gresler' })).toBeNull());
    expect(within(sekmeler).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(tablo).queryByText('ORN bor yağı')).toBeNull();
  });

  it('sütun süzgeci hiçbir satıra uymazsa "kayıt yok" değil süzgeç iletisi ve temizleme düğmesi çıkar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/tur-listeleri/kimyasal': () => json(200, KIMYASAL) });
    ac('/stok/malzemeler/kimyasallar');
    const tablo = await screen.findByRole('table', { name: 'Kimyasallar' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Malzeme sütunu' }));
    const girdi = await screen.findByRole('searchbox', { name: 'Malzeme süzgeci' });
    fireEvent.change(girdi, { target: { value: 'ZZZ' } });
    fireEvent.keyDown(girdi, { key: 'Escape' });
    expect(await screen.findByText('Sütun süzgecine uyan kayıt yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    const yeni = await screen.findByRole('table', { name: 'Kimyasallar' });
    expect(within(yeni).getByText('ORN bor yağı')).toBeTruthy();
    fireEvent.click(within(yeni).getByRole('button', { name: 'Malzeme sütunu' }));
    expect(screen.getByRole('searchbox', { name: 'Malzeme süzgeci' })).toHaveProperty('value', '');
  });

  it('Yapılanlar (4600): iş görünümü sunucuya gider, kaynak seçimi yok, günler tek tablonun grup başlığıdır', async () => {
    const HAREKET = {
      id: 41, zaman: '2026-10-20T09:15:00+03:00', tur: 'cikis', malzemeId: 9, malzemeAd: 'ORN mil', partiId: null, partiEtiketi: null, kaynakKonumId: 2, kaynakKonumKod: 'A-01',
      hedefKonumId: null, hedefKonumKod: null, miktar: '2.000', onayliEksi: false, girisKaynagi: null, cikisNedeni: 'diger', uretimEmriId: null, emirNo: null, geriAlinanId: null,
      geriAlindi: false, fisId: null, fisNo: null, kisiAd: 'ORN Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null,
    };
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/hareketler': () => json(200, { satirlar: [HAREKET], toplam: 1, sayfa: 1, sayfaBoyu: 50 }), 'GET /uretim-emirleri': () => json(200, { emirler: [] }) });
    ac('/stok/hareketler');
    const tablo = await screen.findByRole('table', { name: 'Yapılan depo işleri' });
    expect(within(tablo).getByText('ORN mil')).toBeTruthy();
    expect(screen.getAllByRole('table', { name: 'Yapılan depo işleri' })).toHaveLength(1);
    const sekmeler = gorunumler('Yapılan depo işleri');
    fireEvent.click(within(sekmeler).getByRole('button', { name: 'Sevk' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/hareketler') && i.yol.includes('gorunum=sevk'))).toBe(true));
    expect(within(sekmeler).getByRole('button', { name: 'Sevk' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('tablist', { name: 'Tür' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Kaynak' })).toBeNull();
  });
});
