import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link } from 'react-router-dom';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IptalOnizlemesiCevabi, IstasyonAcikIsleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Istasyonlar } from './Istasyonlar.tsx';
import {
  adres, bitti, cip, csvYakala, EKIPLER, goster, gruplar, hucre, hucreAc, hucreDugmesi, hucreYaz, IS_MERKEZLERI, ISTASYONLAR, MAKINELER, menu, OKUYUCU,
  POSTLAR, reddet, satir, satirBul, satirlar, sec, seciciSec, sunucuKur, YONETICI,
} from './test-ortak.tsx';
import { ESKI_SURUM_UYARISI } from './tesisVerisi.ts';

vi.mock('../../ortak/excel/ExcelPenceresi.tsx', () => ({
  ExcelPenceresi: ({ yaz }: { yaz: (satirlar: [], kimlik: string) => Promise<unknown> }) => <button type="button" onClick={() => { void yaz([], 'k'); }}>Dosyayı yaz</button>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ILK_ISTASYON = ISTASYONLAR.istasyonlar[0]!;
const MAKINELER_ADRESI = '/istasyonlar?suzgec=makine';
const ISTASYON = '/istasyonlar?pasifler=true';
const FREZE = { id: 3, kod: 'FREZE', ad: 'Freze Hattı', aciklama: null, aktif: true, surum: 4 };
const FREZELI = { '/is-merkezleri?pasifler=true': { isMerkezleri: [...IS_MERKEZLERI.isMerkezleri, FREZE] } };

const tablo = () => screen.findByRole('table', { name: 'Tesis' });
const ara = (deger: string) => { fireEvent.change(screen.getByLabelText('Tesis içinde ara'), { target: { value: deger } }); };
const duzenle = async () => { await tablo(); fireEvent.click(screen.getByRole('button', { name: 'Düzenle' })); };
const topluIslem = (ad: string) => { fireEvent.click(within(screen.getByRole('toolbar', { name: 'Tesis: toplu işlem' })).getByRole('button', { name: ad })); };
const pencereAc = async (k: string) => { fireEvent.click(await satirBul(k)); return screen.findByRole('dialog'); };

describe('tek tesis tablosu (5359)', () => {
  it('iş merkezi grup başlığı, istasyon satır, makineleri altında; istasyonsuz makine ayrı grupta; pasif istasyon süzgecinde', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    expect(satirlar()).toEqual(['ist:10', 'alt:20']);
    expect(gruplar()[0]).toContain('TORNA Torna Hattı · vardiya alınamadı · 1 kişi · 1 istasyon');
    expect(gruplar()[1]).toContain('İstasyona bağlı olmayan makineler · 1 makine');
    expect(hucre('ist:10', 'calisma').textContent).toBe('1 makine1 arıza');
    expect(hucre('ist:10', 'kisi').textContent).toBe('Deneme Usta +2');
    expect(hucre('ist:10', 'verim').textContent).toBe('85');
    expect(hucre('ist:10', 'operator').textContent).toBe('1 / 2 tezgâh');
    expect(within(hucre('ist:10', 'operator')).getByTitle('1 operatör 2 tezgâha bakar')).toBeTruthy();
    expect(screen.queryByText('Arızalı Tezgah')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aç: T-01' }));
    expect(satir('ist:10/alt:21')?.textContent).toContain('Arızalı Tezgah');
    // Arızanın nedeni açılan satırda, Eksik sütununun yerinde yazar; markası yalnız pencerededir.
    expect(hucre('ist:10/alt:21', 'eksik').textContent).toBe('Mil arızası');
    expect(document.body.textContent).not.toContain('Deneme Model');
    expect(screen.getByText('Deneme Yeni %20 (başlayacak)')).toBeTruthy();
    expect(screen.getByText('Sabah Ekibi, 3 üye')).toBeTruthy();
    fireEvent.click(cip(/Pasif istasyon 2/)!);
    expect(satirlar()).toEqual(['ist:11', 'bos:2']);
    expect(gruplar()[1]).toContain('ESKI Eski Hat (pasif)');
    expect(adres()).toBe('/istasyonlar?suzgec=pasif-istasyon');
  });

  it('özet şeridi sayıları yazar; okunamayan kişi ve vardiya sıfır değil "Alınamadı" olur', async () => {
    sunucuKur(OKUYUCU);
    reddet('/makine-kisileri', {}, 500);
    goster(<Istasyonlar />);
    await tablo();
    const ozet = screen.getByRole('group', { name: 'Özet' });
    expect(ozet.textContent).toContain('İş merkezi11 istasyon');
    expect(ozet.textContent).toContain('0 çalışır, 1 arızada, 0 bakımda, 1 girilmemiş');
    expect(within(ozet).getAllByText('Alınamadı').length).toBeGreaterThan(0);
    expect(gruplar()[0]).toContain('kişi sayısı alınamadı');
    expect(hucre('ist:10', 'kisi').textContent).toBe('Alınamadı');
  });

  it('eksikler rozetle yazar, süzgeç onları ayırır; sayısı sıfır olan süzgeç görünmez', async () => {
    sunucuKur(OKUYUCU, { ...FREZELI, [ISTASYON]: { istasyonlar: [...ISTASYONLAR.istasyonlar, { ...ILK_ISTASYON, id: 12, kod: 'T-02', ad: 'Torna İki', sorumluKisiId: 5, sorumluAd: 'Deneme Usta', kapasiteKaynagi: null }] } });
    goster(<Istasyonlar />);
    await satirBul('ist:12');
    expect(hucre('ist:10', 'eksik').textContent).toBe('Sorumlu');
    expect(hucre('ist:12', 'eksik').textContent).toBe('MakineKapasiteKişi');
    // İstasyonu olmayan iş merkezi de satırdır; okuyucuya ekleme önerilmez.
    expect(satir('bos:3')?.textContent).toContain('İstasyon yok');
    expect(satir('bos:3')?.textContent).not.toContain('ekle');
    expect(cip(/Bakımda/)).toBeNull();
    expect(cip(/Pasif makine/)).toBeNull();
    fireEvent.click(cip(/Eksiği var/)!);
    expect(satirlar()).toEqual(['ist:10', 'ist:12', 'alt:20']);
  });

  it('T37: süzgeçteki son satır düzelince seçili süzgeç şeritte kalır, kaldırılınca bütün liste gelir; tanınmayan süzgeç Hepsi sayılır', async () => {
    const durumlar = { durumlar: [{ makineId: 21, durum: 'ariza', aciklama: null, surum: 3 }] };
    sunucuKur(YONETICI, { '/makine-durumlari': durumlar });
    goster(<Istasyonlar />, '/istasyonlar?suzgec=ariza');
    await satirBul('mak:21');
    durumlar.durumlar[0]!.durum = 'calisir';
    await duzenle();
    hucreYaz('M-02 Makine durumu', 'Çalışır');
    await waitFor(() => { expect(cip(/Arızalı 0/)?.getAttribute('aria-pressed')).toBe('true'); });
    bitti();
    expect(satirlar()).toEqual([]);
    expect(screen.getByText('Aramaya ve süzgece uyan kayıt yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(satirlar()).toEqual(['ist:10', 'alt:20']);
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar?suzgec=olmayan');
    await satirBul('ist:10');
    expect(cip(/Hepsi/)?.getAttribute('aria-pressed')).toBe('true');
  });

  it('T38: aramaya makine uyunca istasyonu açık gelir ve makine işaretlenir; arama silinince eski hâline döner', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    ara('deneme model');
    expect(satirlar()).toEqual(['ist:10']);
    expect(satir('ist:10/alt:21')?.dataset['tur']).toBe('tc-ist-uyan');
    expect(satir('ist:10')?.dataset['tur']).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat: T-01' }));
    expect(satir('ist:10/alt:21')).toBeNull();
    ara('');
    expect(satir('ist:10/alt:21')).toBeNull();
    ara('mil');
    expect(satir('ist:10/alt:21')).toBeNull();
    ara('yok böyle');
    expect(screen.getByText('Aramaya ve süzgece uyan kayıt yok.')).toBeTruthy();
  });

  it('makine süzgecinde satır makinenin kendisidir, iş merkezi ve istasyona göre gruplanır; gruplama kapanabilir; durum okunamazsa "Alınamadı"', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:21');
    expect(satirlar()).toEqual(['mak:21', 'mak:20']);
    expect(gruplar().map((g) => g?.replace(/ · vardiya.*kişi/, ''))).toEqual([
      expect.stringContaining('TORNA Torna Hattı · 1 makine'), expect.stringContaining('T-01 Torna Bir · 1 makine'), expect.stringContaining('İstasyona bağlı olmayan makineler · 1 makine')]);
    expect(hucre('mak:21', 'calisma').textContent).toBe('Arıza');
    expect(hucre('mak:21', 'not').textContent).toBe('Mil arızası');
    expect(hucre('mak:20', 'calisma').textContent).toBe('Girilmemiş');
    fireEvent.click(menu('Gruplamayı kaldır')!);
    expect(gruplar()).toEqual([]);
    fireEvent.click(cip(/Durumu girilmemiş 1/)!);
    expect(satirlar()).toEqual(['mak:20']);
    fireEvent.click(cip(/İstasyonsuz 1/)!);
    expect(satirlar()).toEqual(['mak:20']);
    cleanup();
    sunucuKur(OKUYUCU);
    reddet('/makine-durumlari', {}, 500);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:21');
    expect(hucre('mak:21', 'calisma').textContent).toBe('Alınamadı');
    expect(cip(/Arızalı \(alınamadı\)/)).toBeTruthy();
    expect(cip(/Durumu girilmemiş \(alınamadı\)/)).toBeTruthy();
  });

  it('IST-2: pasif iş merkezinde ya da pasif istasyonda kalmış aktif makine listeden düşmez, yerini yazar', async () => {
    const makine = (id: number, kod: string, istasyonId: number) => ({ ...MAKINELER.makineler[0]!, id, kod, ad: `Deneme ${kod}`, istasyonId });
    sunucuKur(OKUYUCU, {
      [ISTASYON]: { istasyonlar: [...ISTASYONLAR.istasyonlar, { ...ILK_ISTASYON, id: 12, kod: 'E-01', ad: 'Eski Tezgah Yeri', isMerkeziId: 2 }] },
      '/makineler?pasifler=true': { makineler: [...MAKINELER.makineler, makine(22, 'M-03', 12), makine(23, 'M-04', 11)] },
    });
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:22');
    expect(satirlar()).toEqual(['mak:21', 'mak:23', 'mak:22', 'mak:20']);
    expect(gruplar().some((g) => g?.includes('ESKI Eski Hat (pasif)'))).toBe(true);
    expect(cip(/Makineler 4/)).toBeTruthy();
  });

  it('CSV görünen satırları plan ayarı ve makine künyesiyle aktarır', async () => {
    sunucuKur(OKUYUCU);
    const oku = csvYakala();
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('CSV dışa aktar')!);
    const satir_ = (await oku()).map((s) => s.replace('\uFEFF', '').split(';').map((h) => h.replaceAll('"', '')));
    const deger = (sutun: string) => satir_[1]?.[satir_[0]!.indexOf(sutun)];
    expect(['Kod', 'İstasyon', 'İş merkezi', 'Verim %', 'Operatör / makine', 'Durum'].map(deger)).toEqual(['T-01', 'Torna Bir', 'TORNA Torna Hattı', '85', '0,5', 'Aktif']);
    expect(deger('Makine durumu')).toBe('M-02 Arızalı Tezgah Deneme Model: Arıza');
    expect(deger('Kişi')).toContain('Deneme Yeni');
  });

  it('5047: istasyon ve makine satırı açanı ve son düzenleyeni yazar; izi olmayanda çizgi kalır', async () => {
    const iz = { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } };
    sunucuKur(OKUYUCU, { [ISTASYON]: { istasyonlar: [{ ...ILK_ISTASYON, iz }] }, '/makineler?pasifler=true': { makineler: MAKINELER.makineler.map((m) => (m.id === 21 ? { ...m, iz } : m)) } });
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    expect(within(hucre('ist:10', 'kayitIzi')).getByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).toBeTruthy();
    fireEvent.click(cip(/Makineler/)!);
    expect(within(hucre('mak:21', 'kayitIzi')).getByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30')).toBeTruthy();
    expect(hucre('mak:20', 'kayitIzi').textContent).toBe('—');
  });

  it('2166: bağlı sayfa bağlantısı istasyon tipinden gelir ve yalnız o sayfayı açabilene görünür; satırın penceresini açmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.cnc-kurulum'] });
    goster(<Istasyonlar />);
    const baglanti = await screen.findByRole('link', { name: 'T-01 bağlı sayfa: CNC Kurulum' });
    expect(baglanti.getAttribute('href')).toBe('/cnc-kurulum');
    fireEvent.click(baglanti);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    expect(screen.queryByRole('link', { name: /bağlı sayfa/ })).toBeNull();
  });
});

describe('eski adresler (5359)', () => {
  it('T27: kalkan iki sayfanın adresi tabloya gider; arama korunur, sekme düşer', async () => {
    for (const [eski, yeni] of [
      ['/istasyonlar/is-merkezleri', '/istasyonlar'], ['/istasyonlar/is-merkezleri?sekme=is-merkezleri', '/istasyonlar'],
      ['/istasyonlar/makineler', '/istasyonlar?suzgec=makine'], ['/istasyonlar/makineler?ara=M-02', '/istasyonlar?ara=M-02&suzgec=makine'],
      ['/istasyonlar/is-merkezleri?sekme=is-merkezleri&istasyon=10', '/istasyonlar?istasyon=10'],
      ['/istasyonlar/is-merkezleri?istasyon=11', '/istasyonlar?istasyon=11&suzgec=pasif-istasyon'],
      ['/istasyonlar/is-merkezleri?istasyon=999', '/istasyonlar'], ['/istasyonlar/is-merkezleri?istasyon=abc', '/istasyonlar'],
    ] as const) {
      sunucuKur(OKUYUCU);
      goster(<Istasyonlar />, eski);
      await tablo();
      expect(adres(), eski).toBe(yeni);
      cleanup();
    }
  });

  it('5377 T5: ?makine satırı kimliğiyle işaretler; pasif ve istasyonsuz makine de bulunur, bilinmeyen kimlik adresten düşer', async () => {
    const ilk = MAKINELER.makineler[0]!;
    const makineler = [{ ...ilk, id: 900, kod: 'ORN-1' }, { ...ilk, id: 901, kod: 'ORN-10' }, { ...ilk, id: 902, kod: 'ORN-2', aktif: false }, { ...ilk, id: 903, kod: 'ORN-3', istasyonId: null }];
    const isaretli = () => [...document.querySelectorAll<HTMLElement>('[data-tur~="tc-ist-hedef"]')].map((s) => s.dataset['satir']);
    for (const [gelen, satir, sonra] of [
      ['900', 'mak:900', '/istasyonlar?makine=900&suzgec=makine'], ['902', 'mak:902', '/istasyonlar?makine=902&suzgec=pasif-makine'], ['903', 'mak:903', '/istasyonlar?makine=903&suzgec=makine'],
      ['999', null, '/istasyonlar'], ['ORN-1', null, '/istasyonlar'],
    ] as const) {
      sunucuKur(OKUYUCU, { '/makineler?pasifler=true': { makineler } });
      goster(<Istasyonlar />, `/istasyonlar?makine=${gelen}`);
      if (satir === null) await tablo(); else await satirBul(satir);
      expect([adres(), isaretli()], gelen).toEqual([sonra, satir === null ? [] : [satir]]);
      cleanup();
    }
    sunucuKur(OKUYUCU, { '/makineler?pasifler=true': { makineler } });
    goster(<Istasyonlar />, '/istasyonlar?makine=900');
    await satirBul('mak:900');
    fireEvent.click(cip(/^Hepsi/)!);
    expect(adres(), 'süzgeç değişince makine adresten düşer').toBe('/istasyonlar');
  });

  it('5377: makineler geç gelirse ?makine adresten düşmez, cevap gelince satır işaretlenir', async () => {
    const ilk = MAKINELER.makineler[0]!;
    sunucuKur(OKUYUCU);
    const asil = globalThis.fetch;
    let ver: () => void = () => {};
    vi.stubGlobal('fetch', vi.fn((yol: string, secenek?: RequestInit) => (yol.includes('/makineler?')
      ? new Promise<Response>((coz) => { ver = () => { coz(new Response(JSON.stringify({ makineler: [{ ...ilk, id: 900, kod: 'ORN-1' }] }))); }; })
      : asil(yol, secenek))));
    goster(<Istasyonlar />, '/istasyonlar?makine=900');
    await waitFor(() => { expect(vi.mocked(globalThis.fetch).mock.calls.some(([yol]) => String(yol).includes('/makineler?'))).toBe(true); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(adres()).toBe('/istasyonlar?makine=900');
    await act(async () => { ver(); });
    await satirBul('mak:900');
    expect(adres()).toBe('/istasyonlar?makine=900&suzgec=makine');
  });

  it('5377 E3-E5: sayfa açıkken bağlantıyla gelinen kayıt görünür; önceki arama ve süzgeç onu gizlemez, aynı bağlantıya ikinci basış da gösterir', async () => {
    const ilk = MAKINELER.makineler[0]!;
    sunucuKur(OKUYUCU, { '/makineler?pasifler=true': { makineler: [{ ...ilk, id: 900, kod: 'ORN-1' }, { ...ilk, id: 902, kod: 'ORN-2', aktif: false }] } });
    goster(<>
      <Istasyonlar />
      {['makine=900', 'makine=902', 'istasyon=10'].map((x) => <Link key={x} to={`/istasyonlar?${x}`}>{x}</Link>)}
    </>);
    await satirBul('ist:10');
    const git = (x: string) => { fireEvent.click(screen.getByRole('link', { name: x })); };
    const gizle = async () => {
      ara('yok böyle kayıt');
      await waitFor(() => { expect(satirlar()).toEqual([]); });
    };
    const isaretli = () => [...document.querySelectorAll<HTMLElement>('[data-tur~="tc-ist-hedef"]')].map((s) => s.dataset['satir']);
    for (const [x, satir] of [['makine=900', 'mak:900'], ['makine=900', 'mak:900'], ['makine=902', 'mak:902'], ['istasyon=10', 'ist:10'], ['istasyon=10', 'ist:10']] as const) {
      await gizle();
      git(x);
      await satirBul(satir);
      expect(isaretli(), x).toEqual([satir]);
      expect(new URLSearchParams(adres().split('?')[1]).get('ara'), x).toBeNull();
    }
    // Kişinin kendi süzgeci ve araması tabloyu baştan kurmaz.
    fireEvent.click(cip(/Makineler/)!);
    const kutu = screen.getByLabelText('Tesis içinde ara');
    ara('ORN');
    await waitFor(() => { expect(adres()).toContain('ara=ORN'); });
    expect(screen.getByLabelText('Tesis içinde ara')).toBe(kutu);
  });

  it('T36: ?istasyon satırı kimliğiyle işaretler, kodu benzeyeni işaretlemez; süzgeç değişince adresten düşer', async () => {
    sunucuKur(OKUYUCU, { [ISTASYON]: { istasyonlar: [...ISTASYONLAR.istasyonlar, { ...ILK_ISTASYON, id: 100, kod: 'T-010', ad: 'Torna On' }] } });
    goster(<Istasyonlar />, '/istasyonlar?istasyon=10');
    await satirBul('ist:10');
    expect([...document.querySelectorAll<HTMLElement>('[data-tur~="tc-ist-hedef"]')].map((s) => s.dataset['satir'])).toEqual(['ist:10']);
    expect(satirlar()).toContain('ist:100');
    fireEvent.click(cip(/Makineler/)!);
    expect(adres()).toBe(MAKINELER_ADRESI);
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar?istasyon=11');
    expect((await satirBul('ist:11')).dataset['tur']).toBe('tc-ist-hedef');
  });
});

describe('hücrede düzenleme (5359)', () => {
  it('okuyucuda düzenleme, seçim, yeni kayıt ve yazan menü yoktur; satır pencere açmaz, kişi listesi istenmez', async () => {
    const cagrilar = sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    fireEvent.click(await satirBul('ist:10'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Seç/ })).toBeNull();
    for (const ad of ['Düzenle', 'İstasyon']) expect(within(await tablo()).queryByRole('button', { name: ad }) ?? null).toEqual(ad === 'İstasyon' ? expect.anything() : null);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /iş merkezini düzenle/ })).toBeNull();
    for (const ad of ['Yeni iş merkezi', 'Yeni makine', 'Çoklu istasyon ekle', 'Çoklu makine ekle', 'Excel ile toplu giriş', 'Hazır şablonu uygula', 'Haritada göster']) expect(menu(ad), ad).toBeNull();
    expect(cagrilar.map((c) => c.yol)).not.toContain('/kisi-secenekleri');
  });

  it('hücreden çıkınca tam kayıt okunan sürümle gider; değişmeyen gitmez, Escape vazgeçer, boş ad nedenini hücrede yazar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    expect(screen.queryByRole('button', { name: /^T-01 İstasyon:/ })).toBeNull();
    await duzenle();
    hucreYaz('T-01 İstasyon', 'Torna Bir');
    const kod = hucreAc('T-01 Kod');
    fireEvent.change(kod, { target: { value: 'T-99' } });
    fireEvent.keyDown(kod, { key: 'Escape' });
    expect(hucre('ist:10', 'kod').textContent).toBe('T-01');
    hucreYaz('T-01 İstasyon', '   ');
    expect(hucre('ist:10', 'ad').textContent).toBe('Torna BirAd boş olamaz.');
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz('T-01 İstasyon', ' Torna Bir Yeni ');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/istasyonlar/10/guncelle',
      govde: { kod: 'T-01', ad: 'Torna Bir Yeni', isMerkeziId: 1, tip: 'talasli', aktif: true, kapasiteKaynagi: 'makine', uretimAlani: false, sorumluKisiId: null, surum: 1 },
    });
    await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe('Torna Bir'); });
    hucreYaz('T-01 Sorumlu', 'Deneme Usta');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toMatchObject({ ad: 'Torna Bir', sorumluKisiId: 5, surum: 1 });
    hucreYaz('T-01 Sorumlu', 'Deneme Ayrılan');
    await waitFor(() => { expect(hucre('ist:10', 'sorumlu').textContent).toContain('Listeden seçin; yazdığınız kayıt bulunamadı.'); });
    expect(POSTLAR(cagrilar)).toHaveLength(2);
  });

  it('T39: iş merkezi hücreden değişen istasyon "Bitti"ye kadar yerinde kalır, sonra yeni grubuna geçer; pasif merkez seçenekte yoktur', async () => {
    const liste = { istasyonlar: [{ ...ILK_ISTASYON }, { ...ILK_ISTASYON, id: 12, kod: 'T-02', ad: 'Torna İki' }] };
    const cagrilar = sunucuKur(YONETICI, { ...FREZELI, [ISTASYON]: liste });
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    await duzenle();
    const secim = hucreAc('T-01 İş merkezi');
    expect(within(secim).queryByRole('option', { name: /ESKI/ })).toBeNull();
    liste.istasyonlar[0]!.isMerkeziId = 3;
    fireEvent.change(secim, { target: { value: 'FREZE Freze Hattı' } });
    fireEvent.blur(secim);
    await waitFor(() => { expect(hucre('ist:10', 'merkez').textContent).toBe('FREZE Freze Hattı'); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/istasyonlar/10/guncelle', govde: { kod: 'T-01', isMerkeziId: 3, surum: 1 } });
    expect(satirlar().slice(0, 2)).toEqual(['ist:10', 'ist:12']);
    bitti();
    expect(satirlar().slice(0, 2)).toEqual(['ist:12', 'ist:10']);
  });

  it('IS9: eski sürüm reddi hücrede yazar, güncel kayıt yüklenir, üstüne yazılmaz; düzenleme kapanınca ileti tablonun üstüne iner', async () => {
    const cagrilar = sunucuKur(YONETICI);
    reddet('/istasyonlar/10/guncelle', { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 İstasyon', 'Torna Bir Yeni');
    await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe(`Torna Bir${ESKI_SURUM_UYARISI}`); });
    expect(POSTLAR(cagrilar)).toHaveLength(1);
    bitti();
    expect(screen.getByText(`T-01: ${ESKI_SURUM_UYARISI}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByText(`T-01: ${ESKI_SURUM_UYARISI}`)).toBeNull();
  });

  it('T5: sırada bekleyen hücre, önündeki yazma eski sürümle reddedilince gitmez; başkasının değişikliğini görmeden üstüne yazılmaz', async () => {
    const cagrilar = sunucuKur(YONETICI);
    reddet('/istasyonlar/10/guncelle', { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }, 409, 1);
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 Kod', 'T-05');
    hucreYaz('T-01 İstasyon', 'Torna Beş');
    await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe(`Torna Bir${ESKI_SURUM_UYARISI}`); });
    expect(hucre('ist:10', 'kod').textContent).toContain(ESKI_SURUM_UYARISI);
    expect(POSTLAR(cagrilar).map((c) => c.govde)).toEqual([expect.objectContaining({ kod: 'T-05' })]);
  });

  it('T4: art arda iki hücre sırayla gider; ikincisi ilkinin getirdiği sürümü taşır, kişi kendi yazdığına uyarı almaz', async () => {
    const liste = { istasyonlar: [{ ...ILK_ISTASYON }] };
    const cagrilar = sunucuKur(YONETICI, { [ISTASYON]: liste });
    const asil = vi.mocked(fetch).getMockImplementation()!;
    let birak: (() => void) | undefined;
    vi.mocked(fetch).mockImplementation(async (a, s) => {
      if (String(a).endsWith('/istasyonlar/10/guncelle') && birak === undefined) await new Promise<void>((r) => { birak = () => { liste.istasyonlar[0]!.surum = 2; r(); }; });
      return asil(a, s);
    });
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 Kod', 'T-05');
    hucreYaz('T-01 İstasyon', 'Torna Beş');
    await waitFor(() => { expect(birak).toBeDefined(); });
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    birak!();
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar).map((c) => (c.govde as { surum: number }).surum)).toEqual([1, 2]);
  });

  describe('hücre açıkken ya da sırada beklerken kayıt yenilenince', () => {
    // İlk yazma `birak` çağrılınca cevaplanır; aynı anda başka birinin değişikliği (`arada`) da listeye iner.
    const yavasIlkYazma = async (arada: { kod?: string; ad?: string; sorumluKisiId?: number } = {}) => {
      const liste: { istasyonlar: { surum: number }[] } = { istasyonlar: [{ ...ILK_ISTASYON }] };
      const cagrilar = sunucuKur(YONETICI, { [ISTASYON]: liste });
      const asil = vi.mocked(fetch).getMockImplementation()!;
      let birak: (() => void) | undefined;
      vi.mocked(fetch).mockImplementation(async (a, s) => {
        if (String(a).endsWith('/istasyonlar/10/guncelle') && s?.method === 'POST') {
          const { surum: _surum, ...yazilan } = JSON.parse(String(s.body)) as typeof ILK_ISTASYON;
          const ilk = birak === undefined;
          if (ilk) await new Promise<void>((r) => { birak = r; });
          liste.istasyonlar = [{ ...liste.istasyonlar[0]!, ...yazilan, ...(ilk ? arada : {}), surum: liste.istasyonlar[0]!.surum + 1 }];
        }
        return asil(a, s);
      });
      goster(<Istasyonlar />);
      await duzenle();
      return {
        govdeler: () => POSTLAR(cagrilar).map((c) => (c.govde as { kod: string; ad: string })),
        cevapla: async (sutun: string, metin: string) => {
          await waitFor(() => { expect(birak).toBeDefined(); });
          birak!();
          await waitFor(() => { expect(hucre('ist:10', sutun).textContent).toContain(metin); });
        },
      };
    };
    const gec = (girdi: HTMLElement) => { fireEvent.keyDown(girdi, { key: 'Enter' }); };

    it('hiçbir şey yazmadan geçen kişi, başkasının o arada yazdığını eskisine döndürmez', async () => {
      const t = await yavasIlkYazma({ ad: 'Meslektaşın Yazdığı' });
      hucreYaz('T-01 Kod', 'T-05');
      const girdi = hucreAc('T-01 İstasyon');
      await t.cevapla('kod', 'T-05');
      gec(girdi);
      await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe('Meslektaşın Yazdığı'); });
      expect(t.govdeler()).toHaveLength(1);
    });

    it('kendi yazdığı hücreye dönen kişi, cevap geldikten sonra dokunmadan geçince yazdığını eskisine döndürmez', async () => {
      const t = await yavasIlkYazma({ kod: 'T-07' });
      hucreYaz('T-01 İstasyon', 'Torna Beş');
      const girdi = hucreAc('T-01 İstasyon');
      await t.cevapla('kod', 'T-07');
      gec(girdi);
      await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe('Torna Beş'); });
      expect(t.govdeler()).toHaveLength(1);
    });

    it('kendi yazdığına cevap gelmeden hücreye dönüp geçen kişi yazdığını eskisine döndürmez; dönüp yeniden yazarsa uyarı almaz', async () => {
      const t = await yavasIlkYazma();
      hucreYaz('T-01 İstasyon', 'Torna Beş');
      const girdi = hucreAc('T-01 Kod');
      gec(girdi);
      const donus = hucreAc('T-01 İstasyon');
      expect(donus.value).toBe('Torna Bir');
      gec(donus);
      const ikinci = hucreAc('T-01 İstasyon');
      fireEvent.change(ikinci, { target: { value: 'Torna Altı' } });
      gec(ikinci);
      await t.cevapla('ad', 'Torna Altı');
      expect(t.govdeler().map((g) => g.ad)).toEqual(['Torna Beş', 'Torna Altı']);
      expect(hucre('ist:10', 'ad').textContent).toBe('Torna Altı');
    });

    it('hücre açıkken aynı alanı başkası değiştirdiyse yazılan gitmez, uyarı çıkar', async () => {
      const t = await yavasIlkYazma({ ad: 'Meslektaşın Yazdığı' });
      hucreYaz('T-01 Kod', 'T-05');
      const girdi = hucreAc('T-01 İstasyon');
      await t.cevapla('kod', 'T-05');
      fireEvent.change(girdi, { target: { value: 'Torna Altı' } });
      gec(girdi);
      await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe(`Meslektaşın Yazdığı${ESKI_SURUM_UYARISI}`); });
      expect(t.govdeler()).toHaveLength(1);
      // Kişi yenisini gördü; yeniden yazınca gider.
      hucreYaz('T-05 İstasyon', 'Torna Altı');
      await waitFor(() => { expect(t.govdeler()).toHaveLength(2); });
    });

    it('sırada beklerken aynı alanı başkası değiştirdiyse yazılan gitmez, uyarı çıkar; başka alandaki değişiklik engellemez', async () => {
      const t = await yavasIlkYazma({ ad: 'Meslektaşın Yazdığı' });
      hucreYaz('T-01 Kod', 'T-05');
      hucreYaz('T-01 İstasyon', 'Torna Altı');
      await t.cevapla('ad', ESKI_SURUM_UYARISI);
      expect([t.govdeler().length, hucre('ist:10', 'ad').textContent]).toEqual([1, `Meslektaşın Yazdığı${ESKI_SURUM_UYARISI}`]);
      cleanup();
      const b = await yavasIlkYazma({ sorumluKisiId: 6 });
      hucreYaz('T-01 Kod', 'T-05');
      hucreYaz('T-01 İstasyon', 'Torna Altı');
      await b.cevapla('ad', 'Torna Altı');
      expect(b.govdeler()).toMatchObject([{ kod: 'T-05', ad: 'Torna Bir' }, { kod: 'T-05', ad: 'Torna Altı', sorumluKisiId: 6 }]);
    });
  });

  it('T40: istek yoldayken süzgeç değişirse ret kendi kaydının koduyla tablonun üstünde yazar', async () => {
    sunucuKur(YONETICI);
    const asil = vi.mocked(fetch).getMockImplementation()!;
    let birak: (() => void) | undefined;
    vi.mocked(fetch).mockImplementation(async (a, s) => {
      if (!String(a).endsWith('/istasyonlar/10/guncelle')) return asil(a, s);
      await new Promise<void>((r) => { birak = r; });
      return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Bu kod kullanılıyor.' }), { status: 409 });
    });
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 Kod', 'M-01');
    await waitFor(() => { expect(birak).toBeDefined(); });
    fireEvent.click(cip(/Makineler/)!);
    await satirBul('mak:20');
    birak!();
    expect(await screen.findByText('T-01: Bu kod kullanılıyor.')).toBeTruthy();
  });

  it('plan ayarı: ondalık virgül, operatör seçimi ve okunan sürüm; ayarı olmayanda varsayılan ve sürüm 0; sınır dışı gitmez', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 Verim %', '300');
    expect(hucre('ist:10', 'verim').textContent).toContain('Verim 1 ile 200 arasında bir sayı olmalı.');
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz('T-01 Verim %', '90,5');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/plan-ayari', govde: { verimYuzde: 90.5, operatorIhtiyaci: 0.5, surum: 2 } });
    fireEvent.click(cip(/Pasif istasyon/)!);
    await satirBul('ist:11');
    expect(hucreDugmesi('K-01 Verim %').textContent).toBe('100');
    const secim = hucreAc('K-01 Operatör / makine');
    // 561 1 b: "bir operatör en çok N tezgâh" 1/N yazar, aşağı yuvarlanır (3 tezgâh 0,33)
    expect(within(secim).getAllByRole('option').map((o) => o.textContent).slice(1, 4)).toEqual(['Operatör gerekmez', '1 operatör 10 tezgâha bakar', '1 operatör 9 tezgâha bakar']);
    fireEvent.change(secim, { target: { value: '1 operatör 3 tezgâha bakar' } });
    fireEvent.blur(secim);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/istasyonlar/11/plan-ayari', govde: { verimYuzde: 100, operatorIhtiyaci: 0.33, surum: 0 } });
  });

  it('çalışma durumu ayrı komutla, not ve okunan sürümle gider; girilmemişte sürüm 0; not durumsuz yazılamaz', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await duzenle();
    expect(screen.queryByRole('button', { name: /^M-01 Not:/ })).toBeNull();
    hucreYaz('M-02 Makine durumu', 'Bakımda');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/durum', govde: { durum: 'bakim', aciklama: 'Mil arızası', surum: 3 } });
    hucreYaz('M-02 Not', 'Periyodik bakım');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ durum: 'ariza', aciklama: 'Periyodik bakım', surum: 3 });
    hucreYaz('M-01 Makine durumu', 'Çalışır');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/makineler/20/durum', govde: { durum: 'calisir', aciklama: null, surum: 0 } });
  });

  it('263 a: yalnız durum yazabilen durumu ve notu açar; tanım, seçim ve ekleme ona yok; istasyon satırında da makineyi açıp yazar', async () => {
    const cagrilar = sunucuKur({ id: 3, ad: 'Deneme Bakımcı', islemler: ['sayfa.istasyonlar', 'istasyonlar.makine-durumu'] });
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await duzenle();
    expect(screen.queryByRole('button', { name: /^M-02 Kod:/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Seç/ })).toBeNull();
    expect(menu('Yeni makine')).toBeNull();
    hucreYaz('M-02 Makine durumu', 'Çalışır');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/durum', govde: { durum: 'calisir', aciklama: 'Mil arızası', surum: 3 } });
    fireEvent.click(cip(/Hepsi/)!);
    await satirBul('ist:10');
    fireEvent.click(screen.getByRole('button', { name: 'Aç: T-01' }));
    await duzenle();
    expect(screen.queryByRole('button', { name: /^T-01 Kod:/ })).toBeNull();
    expect(hucreDugmesi('M-02 Makine durumu')).toBeTruthy();
  });

  it('makine hücreden başka istasyona taşınır (tam kayıt, okunan sürüm); pasif istasyon seçenekte yok', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await duzenle();
    hucreYaz('M-01 İstasyon', 'K-01 Kalite Masası');
    expect(hucre('mak:20', 'istasyon').textContent).toContain('Listeden seçin');
    hucreYaz('M-01 İstasyon', 'T-01 Torna Bir');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/makineler/20/guncelle',
      govde: { kod: 'M-01', ad: 'Deneme Tezgahı', tur: null, markaModel: null, seriNo: null, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1, istasyonId: 10 },
    });
  });
});

describe('pasife alma (4967)', () => {
  const ACIK_ISLER = {
    toplam: 6,
    isler: [{ istasyonId: 10, emirNo: 'ORN-UE-1', opNo: 20, ad: 'Tornalama', suruyor: true }, { istasyonId: 10, emirNo: 'ORN-UE-2', opNo: null, ad: null, suruyor: false }],
  } satisfies IstasyonAcikIsleriCevabi;
  const ACIK_IS_YOLU = '/istasyonlar/acik-isler?idler=10';

  it('hücreden kapatılırken açık işler gösterilir; vazgeçince yazılmaz, onaylayınca kapanır', async () => {
    const cagrilar = sunucuKur(YONETICI, { [ACIK_IS_YOLU]: ACIK_ISLER });
    goster(<Istasyonlar />);
    await duzenle();
    hucreYaz('T-01 Durum', 'Pasif');
    const pencere = await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' });
    expect(within(pencere).getByText('6 açık iş var.')).toBeTruthy();
    expect(within(pencere).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-UE-1OP 20 TornalamaSürüyor', 'ORN-UE-2Tek adım']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    hucreYaz('T-01 Durum', 'Pasif');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' })).getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/istasyonlar/10/guncelle', govde: { aktif: false } });
  });

  it('toplu kapatmada da sorulur; açık işler okunamazsa pencereden de sessizce kapanmaz', async () => {
    const cagrilar = sunucuKur(YONETICI, { [ACIK_IS_YOLU]: ACIK_ISLER });
    goster(<Istasyonlar />);
    await sec('ist:10');
    topluIslem('Pasife al');
    expect(await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' })).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    cleanup();
    const ikinci = sunucuKur(YONETICI);
    reddet(ACIK_IS_YOLU, { kod: 'SUNUCU', mesaj: 'Hata' }, 500);
    goster(<Istasyonlar />);
    const form = await pencereAc('ist:10');
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Aktif' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/Açık işler okunamadı/)).toBeTruthy();
    expect(POSTLAR(ikinci)).toHaveLength(0);
  });

  it('pasif istasyonlar seçiliyken "Pasife al" yazmaz, nedenini söyler; "Aktif yap" gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar?suzgec=pasif-istasyon');
    await sec('ist:11');
    topluIslem('Pasife al');
    expect(await screen.findByText('Seçilen istasyonlar zaten pasif.')).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    topluIslem('Aktif yap');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/toplu-aktiflik', govde: { aktif: true, kayitlar: [{ id: 11, surum: 1 }] } });
  });

  it('kapatılan istasyon "Hepsi" süzgecinde Pasif rozetiyle yerinde kalır; süzgeç değişince düşer', async () => {
    const liste = structuredClone(ISTASYONLAR);
    const cagrilar = sunucuKur(YONETICI, { [ISTASYON]: liste });
    goster(<Istasyonlar />);
    await sec('ist:10');
    liste.istasyonlar[0]!.aktif = false;
    topluIslem('Pasife al');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    await waitFor(() => { expect(hucre('ist:10', 'ad').textContent).toBe('Torna Bir Pasif'); });
    expect(satir('ist:11')).toBeNull();
    fireEvent.click(cip(/Makineler/)!);
    fireEvent.click(cip(/Hepsi/)!);
    expect(satir('ist:10')).toBeNull();
  });
});

describe('toplu işlem (#1296)', () => {
  it('seçilen istasyonlar tek komutla iş merkezine taşınır; makine ve boş merkez satırı seçilmez, nedenini söyler', async () => {
    const cagrilar = sunucuKur(YONETICI, FREZELI);
    goster(<Istasyonlar />);
    await sec('alt:20');
    expect(await screen.findByText('Makineleri birlikte işlemek için "Makineler" süzgecini seçin.')).toBeTruthy();
    await sec('ist:10');
    expect(screen.getByRole('toolbar', { name: 'Tesis: toplu işlem' }).textContent).toContain('1 seçili');
    topluIslem('İş merkezine taşı');
    const pencere = await screen.findByRole('dialog', { name: '1 istasyonu taşı' });
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Taşı' }).disabled).toBe(true);
    await seciciSec('Yeni iş merkezi', /FREZE/, pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taşı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/toplu-tasi', govde: { isMerkeziId: 3, kayitlar: [{ id: 10, surum: 1 }] } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('makineler: taşıma, durum ve pasife alma tek komutla okunan sürümlerle gider; durum sürümü durum satırından, girilmemişte 0', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await sec('mak:20');
    await sec('mak:21');
    topluIslem('İstasyona taşı');
    let pencere = await screen.findByRole('dialog', { name: '2 makineyi taşı' });
    await seciciSec('Yeni istasyon', /T-01/, pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taşı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/toplu-tasi', govde: { istasyonId: 10, kayitlar: [{ id: 21, surum: 1 }, { id: 20, surum: 1 }] } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    topluIslem('Durum ver');
    pencere = await screen.findByRole('dialog', { name: '2 makineye durum ver' });
    fireEvent.change(within(pencere).getByLabelText('Çalışma durumu'), { target: { value: 'bakim' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Durumu uygula' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/makineler/toplu-durum', govde: { durum: 'bakim', kayitlar: [{ id: 21, surum: 3 }, { id: 20, surum: 0 }] } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await sec('mak:20');
    topluIslem('Pasife al');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/makineler/toplu-aktiflik', govde: { aktif: false, kayitlar: [{ id: 21, surum: 1 }] } });
  });

  it('makine istasyonsuz bırakılabilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await sec('mak:21');
    topluIslem('İstasyona taşı');
    const pencere = await screen.findByRole('dialog', { name: '1 makineyi taşı' });
    await seciciSec('Yeni istasyon', 'İstasyonsuz bırak', pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taşı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)[0]?.govde).toEqual({ istasyonId: null, kayitlar: [{ id: 21, surum: 1 }] }); });
  });

  it('T28: süzgeç değişince seçim boşalır; istasyon seçimi makine komutuna taşınmaz', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await sec('ist:10');
    expect(screen.getByRole('toolbar', { name: 'Tesis: toplu işlem' }).textContent).toContain('1 seçili');
    fireEvent.click(cip(/Makineler/)!);
    await satirBul('mak:21');
    expect(screen.queryByRole('toolbar', { name: 'Tesis: toplu işlem' })).toBeNull();
    await sec('mak:21');
    expect(screen.getByRole('toolbar', { name: 'Tesis: toplu işlem' }).textContent).toContain('1 seçili');
    topluIslem('Pasife al');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/toplu-aktiflik', govde: { aktif: false, kayitlar: [{ id: 21, surum: 1 }] } });
  });

  it('ret, hiçbir kaydın değişmediğini nedeniyle yazar ve seçim kalır; pencereden gelen ret pencerede durur', async () => {
    const neden = 'M-02: Kayıt başkası tarafından değiştirildi.';
    const ret = { kod: 'CAKISMA', mesaj: neden, ayrinti: { kayitId: 21 } };
    sunucuKur(YONETICI);
    reddet('/makineler/toplu-aktiflik', ret);
    reddet('/makineler/toplu-durum', ret);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await sec('mak:20');
    await sec('mak:21');
    topluIslem('Pasife al');
    expect(await screen.findByText(`${neden} Hiçbir kayıt değişmedi.`)).toBeTruthy();
    expect(screen.getByRole('toolbar', { name: 'Tesis: toplu işlem' }).textContent).toContain('2 seçili');
    topluIslem('Durum ver');
    const pencere = await screen.findByRole('dialog', { name: '2 makineye durum ver' });
    expect(screen.queryByText(`${neden} Hiçbir kayıt değişmedi.`)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('Çalışma durumu'), { target: { value: 'bakim' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Durumu uygula' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe(`${neden} Hiçbir kayıt değişmedi.`);
  });
});

describe('yeni kayıt ve tablo seçenekleri (5359)', () => {
  it('3165 a: her düğme kendi eylemine bağlıdır', async () => {
    const yetkili = (ek: readonly Kullanici['islemler'][number][]): Kullanici => ({ id: 4, ad: 'Deneme Kişi', islemler: ['sayfa.istasyonlar', ...ek] });
    const YAZANLAR = ['Yeni iş merkezi', 'Yeni makine', 'Çoklu istasyon ekle', 'Çoklu makine ekle', 'Hazır şablonu uygula', 'Excel ile toplu giriş'];
    for (const [ek, gorunen, istasyonAcar] of [
      [['istasyonlar.istasyon-yaz'], ['Çoklu istasyon ekle', 'Excel ile toplu giriş'], true],
      [['istasyonlar.is-merkezi-yaz'], ['Yeni iş merkezi', 'Excel ile toplu giriş'], false],
      [['istasyonlar.makine-yaz'], ['Yeni makine', 'Çoklu makine ekle', 'Excel ile toplu giriş'], false],
      [['istasyonlar.istasyon-yaz', 'istasyonlar.is-merkezi-yaz', 'istasyonlar.tanim-yaz'], ['Yeni iş merkezi', 'Çoklu istasyon ekle', 'Hazır şablonu uygula', 'Excel ile toplu giriş'], true],
    ] as const) {
      sunucuKur(yetkili(ek));
      goster(<Istasyonlar />);
      await satirBul('ist:10');
      expect(YAZANLAR.filter((ad) => menu(ad) !== null), ek.join()).toEqual(YAZANLAR.filter((ad) => (gorunen as readonly string[]).includes(ad)));
      expect(screen.queryByRole('button', { name: 'TORNA iş merkezini düzenle' }) !== null).toBe((ek as readonly string[]).includes('istasyonlar.is-merkezi-yaz'));
      if (istasyonAcar) expect(await pencereAc('ist:10')).toBeTruthy();
      else {
        fireEvent.click(satir('ist:10')!);
        expect(screen.queryByRole('dialog')).toBeNull();
      }
      cleanup();
    }
  });

  it('yeni istasyon görünen iş merkezi ve sıradaki kodla açılır; boş iş merkezinin satırı kendi merkeziyle açar', async () => {
    const cagrilar = sunucuKur(YONETICI, FREZELI);
    goster(<Istasyonlar />);
    fireEvent.click(await satirBul('bos:3'));
    let pencere = await screen.findByRole('dialog', { name: 'Yeni istasyon' });
    expect(within(pencere).getByLabelText<HTMLInputElement>(/Kod/).value).toBe('FREZE-1');
    expect(within(pencere).getByLabelText<HTMLSelectElement>(/İş merkezi/).value).toBe('3');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    ara('T-01');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni istasyon' }));
    pencere = await screen.findByRole('dialog', { name: 'Yeni istasyon' });
    expect(within(pencere).getByLabelText<HTMLSelectElement>(/İş merkezi/).value).toBe('1');
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Torna Yeni' } });
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: 'makine' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/istasyonlar', govde: { kod: 'TORNA-1', ad: 'Torna Yeni', isMerkeziId: 1, kapasiteKaynagi: 'makine' } });
  });

  it('yeni iş merkezi menüden önerilen kodla açılır; var olan iş merkezi grup başlığından düzenlenir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('Yeni iş merkezi')!);
    let pencere = await screen.findByRole('dialog', { name: 'Yeni iş merkezi' });
    expect(within(pencere).getByLabelText<HTMLInputElement>(/Kod/).value).toBe('IM-1');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'TORNA iş merkezini düzenle' }));
    pencere = await screen.findByRole('dialog', { name: 'İş merkezi düzenle' });
    expect(within(pencere).getByText('Açan / düzenleyen')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Torna Hattı Yeni' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/is-merkezleri/1/guncelle', govde: { ad: 'Torna Hattı Yeni', surum: 1 } });
  });

  it('B6: pasif iş merkezi "Pasif istasyon" süzgecindeki başlığından geri açılır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar?suzgec=pasif-istasyon');
    await satirBul('bos:2');
    fireEvent.click(screen.getByRole('button', { name: 'ESKI iş merkezini düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'İş merkezi düzenle' });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Aktif' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/is-merkezleri/2/guncelle', govde: { aktif: true } }); });
  });

  it('çoklu istasyon ekle seçilen iş merkezi ve kapasiteyle tek komut gönderir; kapasite seçilmeden gitmez; ret pencerede kalır', async () => {
    const neden = 'TORNA-02: Bu kod kullanılıyor.';
    const cagrilar = sunucuKur(YONETICI, FREZELI);
    reddet('/istasyonlar/coklu-ekle', { kod: 'CAKISMA', mesaj: neden }, 409, 1);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('Çoklu istasyon ekle')!);
    const pencere = await screen.findByRole('dialog', { name: 'Çoklu istasyon ekle' });
    fireEvent.change(within(pencere).getByLabelText(/İş merkezi/), { target: { value: '3' } });
    expect(within(pencere).getByLabelText<HTMLInputElement>('İlk kod').value).toBe('FREZE-01');
    fireEvent.change(within(pencere).getByLabelText(/İş merkezi/), { target: { value: '1' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: '' } });
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: '2 kayıt ekle' }).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: 'insan' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe(neden);
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/istasyonlar/coklu-ekle',
      govde: { kayitlar: [{ kod: 'TORNA-01', ad: 'Torna Hattı hücresi 1' }, { kod: 'TORNA-02', ad: 'Torna Hattı hücresi 2' }], isMerkeziId: 1, kapasiteKaynagi: 'insan' },
    });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('yeni makine görünen istasyonla dolu gelir; istasyonsuz kaydedilmez, istasyon seçilince tek komut gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:21');
    ara('M-02');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni makine' }));
    let pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    expect(within(pencere).getByRole('button', { name: 'Yeni makinenin istasyonu' }).textContent).toContain('T-01');
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Torna Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler', govde: { kod: 'T-01-M-1', ad: 'Torna Tezgahı', tur: null, istasyonId: 10 } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    ara('');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni makine' }));
    pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Freze Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Bu makine için yeni istasyon aç' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText(/İstasyon seçin; istasyonsuz makine plana iş almaz/)).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(1);
    await seciciSec('Yeni makinenin istasyonu', /T-01/, pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/makineler', govde: { kod: 'MK-1', ad: 'Freze Tezgahı', tur: null, istasyonId: 10 } });
  });

  it('2902 madde 6: istasyonu belli olmayan yeni makine kendi istasyonuyla açılır; iş merkezi tekse seçili gelir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('Yeni makine')!);
    const pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    expect(within(pencere).getByRole<HTMLInputElement>('checkbox', { name: 'Bu makine için yeni istasyon aç' }).checked).toBe(true);
    expect(within(pencere).queryByRole('button', { name: 'Yeni makinenin istasyonu' })).toBeNull();
    const merkez = within(pencere).getByLabelText<HTMLSelectElement>(/Yeni istasyonun iş merkezi/);
    expect(merkez.value).toBe('1');
    fireEvent.change(merkez, { target: { value: '' } });
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Freze Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(merkez.validity.valid).toBe(false);
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    fireEvent.change(merkez, { target: { value: '1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler', govde: { kod: 'MK-1', ad: 'Freze Tezgahı', tur: null, istasyonId: null, yeniIstasyonIsMerkeziId: 1 } });
  });

  it('çoklu makine ekle kodları ilk koddan üretir, kullanılanı işaretler; varsayılan olarak her makineye istasyon açar, istenirse var olana bağlar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('Çoklu makine ekle')!);
    let pencere = await screen.findByRole('dialog', { name: 'Çoklu makine ekle' });
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'M-01' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '3' } });
    expect(within(pencere).getByText('2 kod kullanılıyor; ilk kodu değiştirin.')).toBeTruthy();
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: '3 kayıt ekle' }).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'CNC-09' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: 'Dik işleme' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    const kayitlar = [{ kod: 'CNC-09', ad: 'Dik işleme 1' }, { kod: 'CNC-10', ad: 'Dik işleme 2' }];
    await waitFor(() => { expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/coklu-ekle', govde: { kayitlar, tur: null, istasyonId: null, yeniIstasyonIsMerkeziId: 1 } }); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(menu('Çoklu makine ekle')!);
    pencere = await screen.findByRole('dialog', { name: 'Çoklu makine ekle' });
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'CNC-09' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: 'Dik işleme' } });
    fireEvent.change(within(pencere).getByLabelText('Tür'), { target: { value: 'CNC dik' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Bu makine için yeni istasyon aç' }));
    await seciciSec('Eklenecek makinelerin istasyonu', /T-01/, pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ kayitlar, tur: 'CNC dik', istasyonId: 10 }); });
  });

  it('2166: hazır şablon menüden uygulanır, sonucu yazar', async () => {
    const cagrilar = sunucuKur(YONETICI, {
      '/tesis-sablonu/uygula': { acilanMerkezler: ['KALITE'], acilanIstasyonlar: ['KAL-GKK', 'KAL-SON'], atlananlar: [{ kod: 'DEPO', neden: 'var' }] },
    });
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('Hazır şablonu uygula')!);
    expect(await screen.findByText('1 iş merkezi ve 2 istasyon açıldı. 1 kayıt zaten vardı ya da pasif merkezdeydi, dokunulmadı.')).toBeTruthy();
    expect(POSTLAR(cagrilar).map((c) => c.yol)).toEqual(['/tesis-sablonu/uygula']);
  });

  it('EM-6: Etiket Merkezi\'ni gören, aktif istasyonların etiketini menüden açar; görmeyende seçenek yoktur', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] });
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    fireEvent.click(menu('İstasyon etiketleri (1)')!);
    expect(adres()).toBe('/etiket-merkezi?tur=istasyon&id=10');
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await satirBul('ist:10');
    expect(menu('İstasyon etiketleri (1)')).toBeNull();
  });

  it('"Haritada göster" yalnız Fabrika Haritası yetkisiyle görünür; görünen tek istasyon adreste gider', async () => {
    const haritaci = { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.atolye'] } satisfies Kullanici;
    sunucuKur(haritaci);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:20');
    fireEvent.click(menu('Haritada göster')!);
    expect(adres()).toBe('/atolye?suzgec=yerlesmemis');
    cleanup();
    sunucuKur(haritaci);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    await satirBul('mak:21');
    ara('M-02');
    fireEvent.click(menu('Haritada göster')!);
    expect(adres()).toBe('/atolye?suzgec=yerlesmemis&istasyon=10');
  });
});

describe('istasyon ve makine penceresi', () => {
  it('kapasite kaynağı seçilmeden kayıt gitmez (IK4); pasif kişi sorumlu olamaz; üretim alanı gövdeye girer', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar?suzgec=pasif-istasyon');
    const pencere = await pencereAc('ist:11');
    expect(within(pencere).getByText('İstasyon düzenle')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(POSTLAR(cagrilar)).toEqual([]);
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: 'insan' } });
    const sorumlu = within(pencere).getByLabelText('Sorumlu');
    await waitFor(() => { expect(within(sorumlu).getByRole('option', { name: 'Deneme Usta' })).toBeTruthy(); });
    expect(within(sorumlu).queryByRole('option', { name: /Deneme Ayrılan/ })).toBeNull();
    fireEvent.change(sorumlu, { target: { value: '5' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Üretim alanı' }));
    // 4248 K: üretim kaynağı formda kendi Değiştir penceresiyle yazılır (geçiş komutu); istasyon gövdesine girmez.
    expect(within(pencere).getByText('Üretim kaynağı').closest('.tc-ist-kaynak')?.textContent).toBe('Üretim kaynağıTerminal');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({
      yol: '/istasyonlar/11/guncelle', govde: { kod: 'K-01', kapasiteKaynagi: 'insan', uretimAlani: true, sorumluKisiId: 5, aktif: false, surum: 1 },
    });
    expect((POSTLAR(cagrilar)[0]?.govde as Record<string, unknown>)['sayimKaynagi']).toBeUndefined();
  });

  it('kişi paneli: atamalar yüzde ve tarihle listelenir; atama sözleşme gövdesiyle gider, aşım iletisi gösterilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    const asim = "Kişinin toplam yüzdesi 100'ü geçemez; bu atama için en çok %30 verilebilir.";
    reddet('/istasyonlar/10/kisiler/ata', { kod: 'CAKISMA', mesaj: asim });
    goster(<Istasyonlar />);
    await pencereAc('ist:10');
    const panel = await screen.findByRole('region', { name: 'Kişiler' });
    const liste = await within(panel).findByRole('list', { name: 'Kişiler' });
    const kisi = (ad: string) => within(liste).getAllByRole('listitem').find((r) => within(r).queryByText(ad))!;
    expect(kisi('Deneme Usta').textContent).toContain('%40 · 01.10.2026');
    expect(within(kisi('Deneme Usta')).queryByText('Başlayacak')).toBeNull();
    // IS20: ileri tarihli atama "Başlayacak" diye görünür ve çıkarılabilir.
    expect(within(kisi('Deneme Yeni')).getByText('Başlayacak')).toBeTruthy();
    expect(kisi('Deneme Yeni').textContent).toContain('%20 · 01.12.2026');
    expect(within(liste).getByRole('button', { name: 'Deneme Yeni çıkar' })).toBeTruthy();
    const ata = within(panel).getByRole<HTMLButtonElement>('button', { name: 'Ata' });
    expect(ata.disabled).toBe(true);
    expect(within(panel).queryByRole('option', { name: /Deneme Ayrılan/ })).toBeNull();
    fireEvent.change(within(panel).getByLabelText('Kişi'), { target: { value: '5' } });
    fireEvent.change(within(panel).getByLabelText('Yüzde'), { target: { value: '12,5' } });
    fireEvent.change(within(panel).getByLabelText(/Başlangıç/), { target: { value: '2026-11-01' } });
    fireEvent.click(ata);
    expect((await within(panel).findByRole('alert')).textContent).toBe(asim);
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/ata', govde: { kisiId: 5, yuzde: '12.5', baslangic: '2026-11-01' } });
  });

  it('E3k: çıkarmadan önce kaç ileri tarihli atamanın iptal olacağı gösterilir; onayla çıkış tarihi gider', async () => {
    const cagrilar = sunucuKur(YONETICI, {
      '/atama-iptalleri?tur=istasyon&hedefId=10&kisiId=5&baslangic=2026-10-20': {
        satirlar: [{ baslangic: '2026-11-01', yuzde: '30.00' }, { baslangic: '2026-12-01', yuzde: null }],
      } satisfies IptalOnizlemesiCevabi,
    });
    goster(<Istasyonlar />);
    await pencereAc('ist:10');
    const panel = await screen.findByRole('region', { name: 'Kişiler' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Deneme Usta çıkar' }));
    const onay = await screen.findByRole('dialog', { name: 'Deneme Usta çıkarılsın mı?' });
    expect(await within(onay).findByText('İleri tarihli planlı atama yok.')).toBeTruthy();
    fireEvent.change(within(onay).getByLabelText(/Çıkış tarihi/), { target: { value: '2026-10-20' } });
    expect(await within(onay).findByText('2 ileri tarihli planlı atama iptal edilecek.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/5/cikar', govde: { baslangic: '2026-10-20' } });
  });

  it('plan ayarını salt okunur gösterir; ayarı olmayan istasyonda varsayılan yazar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await pencereAc('ist:10');
    const plan = await screen.findByRole('region', { name: 'Plan ayarı' });
    expect(plan.textContent).toContain('%85');
    expect(plan.textContent).toContain('01.10.2026 10:30, Deneme Planlamacı');
    expect(within(plan).queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(cip(/Pasif istasyon/)!);
    await pencereAc('ist:11');
    expect((await screen.findByRole('region', { name: 'Plan ayarı' })).textContent).toContain('%100 (varsayılan)');
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('kullanımdaki kaydın silinmesi sunucu iletisiyle reddedilir ve pencerede gösterilir', async () => {
    sunucuKur(YONETICI);
    reddet('/sil', { kod: 'BAGIMLI_KAYIT', mesaj: 'Kullanımdaki kayıt silinemez; pasife alın.' });
    goster(<Istasyonlar />);
    await pencereAc('ist:10');
    fireEvent.click(await screen.findByRole('button', { name: 'Sil' }));
    const onay = await screen.findByRole('dialog', { name: 'İstasyon silinsin mi?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Kullanımdaki kayıt silinemez; pasife alın.');
  });

  it('4248 K: makine formu kendi kaynağını ve elle seçimini gösterir', async () => {
    for (const [elle, metin] of [[null, 'Üretim kaynağıSmartES'], [true, 'Üretim kaynağıSmartES + Elle']] as const) {
      sunucuKur(YONETICI, { '/makineler?pasifler=true': { makineler: MAKINELER.makineler.map((m) => (m.id === 21 ? { ...m, uretimElle: elle } : m)) } });
      goster(<Istasyonlar />, MAKINELER_ADRESI);
      expect((await pencereAc('mak:21')).querySelector('.tc-ist-kaynak')?.textContent).toBe(metin);
      cleanup();
    }
  });

  it('makine penceresi: bağlantı türü seçilmeden adres girilemez, tür kalkınca adres temizlenir; durumu girenle ve zamanıyla yazar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, MAKINELER_ADRESI);
    let pencere = await pencereAc('mak:21');
    const panel = await screen.findByRole('region', { name: 'Çalışma durumu' });
    expect(within(panel).getByText('Şu an').nextElementSibling?.textContent).toBe('Arıza');
    expect(within(panel).getByText('02.10.2026 11:00, Deneme Bakımcı')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    pencere = await pencereAc('mak:20');
    const alan = within(pencere).getByLabelText<HTMLInputElement>('Bağlantı adresi');
    const turu = within(pencere).getByLabelText('Bağlantı türü');
    expect(alan.disabled).toBe(true);
    fireEvent.change(turu, { target: { value: 'opcua' } });
    expect(alan.disabled).toBe(false);
    fireEvent.change(alan, { target: { value: 'opc.tcp://sunucu:4840' } });
    fireEvent.change(turu, { target: { value: '' } });
    expect(alan.value).toBe('');
    fireEvent.change(turu, { target: { value: 'focas' } });
    fireEvent.change(alan, { target: { value: '192.0.2.5' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/makineler/20/guncelle', govde: { kod: 'M-01', istasyonId: null, baglantiTuru: 'focas', baglantiAdresi: '192.0.2.5', surum: 1 } });
  });

  it('5047: ekip ve operasyon tipi listesi de açanı ve son düzenleyeni yazar', async () => {
    const iz = { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } };
    const tip = { id: 1, kod: 'TRN', ad: 'Torna', grup: 'TAL', aktif: true, surum: 1, kisaltma: null, varsayilanAyarDk: null, varsayilanBirimDk: null, varsayilanIstasyonId: null, iz };
    for (const [yol, cevaplar] of [
      ['/istasyonlar/personel?sekme=ekipler', { '/ekipler?pasifler=true': { ekipler: EKIPLER.ekipler.map((e) => ({ ...e, iz })) } }],
      ['/istasyonlar/operasyon-tipleri', { '/operasyon-tipleri?pasifler=true': { operasyonTipleri: [tip] } }],
    ] as const) {
      sunucuKur(OKUYUCU, cevaplar);
      goster(<Istasyonlar />, yol);
      expect((await screen.findAllByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).length, yol).toBeGreaterThan(0);
      expect(screen.getAllByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30').length, yol).toBeGreaterThan(0);
      cleanup();
    }
  });
});
