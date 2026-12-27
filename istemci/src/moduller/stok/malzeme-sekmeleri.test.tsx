import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { MalzemeAyrintiCevabi, MalzemeFisiListeSatiri, MalzemeStokSatiri, RefakatKartlariSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4470 D4 (T12): malzeme içi sekmeler; sayım, malzeme akışı ve belgeler uçtan malzemeye süzülmüş istenir.
const SATIR: MalzemeStokSatiri = { malzemeId: 901, ad: 'Deneme sac', stokKodu: 'HM-001', tur: 'hammadde', birim: 'kg', toplam: '3', serbest: '3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1, konumlar: [{ kod: 'A-01-02', katNo: 2, miktar: '3' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null };
const AYRINTI = {
  satir: SATIR, bakiyeler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} satisfies MalzemeAyrintiCevabi;
const bosListe = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const temel = { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/konumlar': () => json(200, bosListe) };
const sekmeAdlari = async () => (await screen.findAllByRole('tab')).map((t) => t.textContent);

describe('Malzeme içi sekmeler (4470 D4, T12)', () => {
  it('özet şeridi: kritik seviye tanımsızsa "—", sıfır uydurulmaz', async () => {
    sunucuKur(OKUYUCU, temel);
    ac('/stok/malzemeler/901');
    const serit = (await screen.findByText('Kritik seviye')).closest('div')!;
    expect(within(serit).getByText('—')).toBeTruthy();
  });
  it('Malzeme 360 bağlantısı sayfanın yetkisiyle çıkar; hizmette yok', async () => {
    const izli = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.malzeme-izi' as const] };
    sunucuKur(izli, temel);
    ac('/stok/malzemeler/901');
    expect((await screen.findByRole('link', { name: 'Malzeme 360' })).getAttribute('href')).toBe('/malzeme-izi/901');
    cleanup();
    sunucuKur(izli, { ...temel, 'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, satir: { ...SATIR, tur: 'hizmet' } }) });
    ac('/stok/malzemeler/901');
    await screen.findByText('Kritik seviye');
    expect(screen.queryByRole('link', { name: 'Malzeme 360' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, temel);
    ac('/stok/malzemeler/901');
    await screen.findByText('Kritik seviye');
    expect(screen.queryByRole('link', { name: 'Malzeme 360' })).toBeNull();
  });
  it('Sayım sekmesi yalnız sayım işlemiyle; okuyucuya yok ve adresle gelse Özet açılır, uç istenmez', async () => {
    const istekler = sunucuKur(OKUYUCU, temel);
    ac('/stok/malzemeler/901?bolum=sayim');
    const adlar = await sekmeAdlari();
    expect(adlar.some((a) => a?.startsWith('Sayım'))).toBe(false);
    expect(adlar.some((a) => a?.startsWith('Malzeme akışı'))).toBe(true);
    expect(screen.getByRole('tab', { name: /Özet/ }).getAttribute('aria-selected')).toBe('true');
    expect(istekler.some((i) => i.yol.startsWith('/stok/sayim-duzeltmeleri'))).toBe(false);
  });
  it('Sayım sekmesi adresten açılır, uca malzemeyle gider; boşsa söyler', async () => {
    const istekler = sunucuKur(DEPOCU, { ...temel, 'GET /stok/sayim-duzeltmeleri': () => json(200, { satirlar: [], kesildi: false }) });
    ac('/stok/malzemeler/901?bolum=sayim');
    expect(await screen.findByText('Son 90 günde bu malzemede sayım düzeltmesi yok.')).toBeTruthy();
    expect(istekler.map((i) => i.yol)).toContain('/stok/sayim-duzeltmeleri?gun=90&malzemeId=901');
  });
  it('4745 Sayım sekmesi tek kişinin onayını rozetle gösterir', async () => {
    const satir = { hareketId: 70, fisNo: null, zaman: '2026-11-18T10:00:00+03:00', konumId: 41, konumKod: 'A-01-1', malzemeId: 901, malzemeAd: 'Deneme sac', partiEtiketi: null, fark: '-1', kaynak: 'sayim', neden: null, sayanAd: 'Deneme Müdür', onaylayanAd: 'Deneme Müdür', geriAlindi: false, dortGozsuz: true };
    sunucuKur(DEPOCU, { ...temel, 'GET /stok/sayim-duzeltmeleri': () => json(200, { satirlar: [satir, { ...satir, hareketId: 71, dortGozsuz: false }], kesildi: false }) });
    ac('/stok/malzemeler/901?bolum=sayim');
    expect(await screen.findAllByText('Tek kişi onayladı')).toHaveLength(1);
  });
  it('Malzeme akışı sekmesi malzemenin kartlarını ister ve kart sayfasına bağlar', async () => {
    const kart = {
      refakat: { id: 12, qr: 'RP:12', etiket: 'UE-000012-P1', uretimEmriId: 12, emirNo: 'UE-000012', sira: 1, malzemeId: 901, malzemeKod: 'HM-001', malzemeAd: 'Deneme sac', birim: 'kg',
        partiId: 4, lotNo: 'ORN-L1', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '2.000', adet: 5, durum: 'acik', surum: 1,
        kayitZamani: '2026-12-14T08:00:00Z', ust: null, birlestigi: null, birlesmeZamani: null },
      emir: 'tamam', urun: null, adet: 5, teslim: null, adimSayisi: 2,
    } as unknown as RefakatKartlariSatiri;
    const istekler = sunucuKur(OKUYUCU, { ...temel, 'GET /stok/refakat-kartlari': () => json(200, { kartlar: [kart], sinirda: false }) });
    ac('/stok/malzemeler/901?bolum=akis');
    const bag = await screen.findByRole('link', { name: 'UE-000012-P1' });
    expect(bag.getAttribute('href')).toBe('/stok?bolum=yapilanlar&liste=akis&kart=12');
    expect(istekler.map((i) => i.yol)).toContain('/stok/refakat-kartlari?durum=tumu&malzemeId=901');
  });
  it('Belgeler sekmesi fişleri malzemeyle ister; mal kabul kendi tablosunda kaldığından fiş listesinde yinelenmez', async () => {
    const fis = (tur: MalzemeFisiListeSatiri['tur'], id: number, no: string) => ({ id, no, tur, acilis: '2026-12-14T08:00:00Z', satirSayisi: 1 }) as unknown as MalzemeFisiListeSatiri;
    const istekler = sunucuKur(OKUYUCU, { ...temel, 'GET /stok/mal-kabuller': () => json(200, bosListe),
      'GET /stok/malzeme-fisleri': () => json(200, { satirlar: [fis('mal_kabul', 3, 'MK-000003'), fis('teslim_fisi', 4, 'TF-000004')], toplam: 2, sayfa: 1, sayfaBoyu: 50 }) });
    ac('/stok/malzemeler/901?bolum=belgeler');
    const tablo = await screen.findByRole('table', { name: 'Fişler ve belgeler' });
    await waitFor(() => expect(within(tablo).getByText('TF-000004')).toBeTruthy());
    expect(within(tablo).queryByText('MK-000003')).toBeNull();
    expect(istekler.map((i) => i.yol)).toContain('/stok/malzeme-fisleri?malzemeId=901&sayfaBoyu=50');
  });
  it('yalnız sayım onayı (stok.sayim-onayla) taşıyan da Sayım sekmesini görür', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: ['sayfa.stok', 'stok.sayim-onayla'] }, { ...temel, 'GET /stok/sayim-duzeltmeleri': () => json(200, { satirlar: [], kesildi: false }) });
    ac('/stok/malzemeler/901?bolum=sayim');
    expect((await sekmeAdlari()).some((a) => a?.startsWith('Sayım'))).toBe(true);
    expect(await screen.findByText('Son 90 günde bu malzemede sayım düzeltmesi yok.')).toBeTruthy();
    expect(istekler.map((i) => i.yol)).toContain('/stok/sayim-duzeltmeleri?gun=90&malzemeId=901');
  });
  it('boş Malzeme akışı ve boş fiş listesi sıfır satır uydurmaz, boş metnini söyler', async () => {
    sunucuKur(OKUYUCU, { ...temel, 'GET /stok/refakat-kartlari': () => json(200, { kartlar: [], sinirda: false }),
      'GET /stok/mal-kabuller': () => json(200, bosListe), 'GET /stok/malzeme-fisleri': () => json(200, bosListe) });
    ac('/stok/malzemeler/901?bolum=akis');
    expect(await screen.findByText('Bu malzemeyle açılmış refakat kartı yok.')).toBeTruthy();
    cleanup();
    ac('/stok/malzemeler/901?bolum=belgeler');
    expect(await screen.findByText('Bu malzemenin fişi yok.')).toBeTruthy();
  });
});
