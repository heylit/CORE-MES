import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import type {
  AcikSiparisSatirlariCevabi, FasonIsleriCevabi, PartiIziCevabi, SonPartilerCevabi, BakiyeSatiri, EmirTamamlamaCevabi, KonumAyrintiCevabi, MalKabulAyrintiCevabi, MalKabulCevabi, HareketlerCevabi, IsKutusuCevabi, KonumlarCevabi, MalKabullerCevabi, MalzemeAyrintiCevabi, MalzemelerCevabi, MalzemeOzetiCevabi, MalzemeStokSatiri, PanelCevabi, StokDegeriCevabi, RafMatrisiCevabi, RaflarCevabi, ZeminCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { HARITA_ALAN_TURLERI } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import { KONUM_ETIKETI } from './gorunum.ts';
import { MUSTERIYE_IADE } from './MusteriMali.tsx';
import { DEPOCU, MUDUR, OKUYUCU, ac, acEkran, json, sunucuKur } from './test-ortak.tsx';
import { Ayarlar } from './Ayarlar.tsx';
import { ApiHatasi, ISTEK_KIMLIGI_BASLIGI } from '../../ortak/veri/api.ts';
import { korumaliPost } from './ortak.tsx';
import { gkkGiderMi } from './MalKabul.tsx';
import { isler as isKutusuIsleri } from './IsKutusu.tsx';
import { sonuclar as aramaSonuclari } from './Arama.tsx';
import { ISLER_BOS, islerCevabi, isSatiri } from './isler-ornek.ts';

// Arama seçicide yazıp listeden seçer (konum seçici: liste etiketi "<etiket> için bulunanlar").
async function konumSec(kap: HTMLElement, etiket: string, yaz: string, secenek: string) {
  fireEvent.change(within(kap).getByRole('combobox', { name: new RegExp(etiket) }), { target: { value: yaz } });
  fireEvent.click(await within(await within(kap).findByRole('listbox', { name: `${etiket} için bulunanlar` })).findByRole('option', { name: new RegExp(secenek) }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: null, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const bosListe = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const BAKIYE = {
  id: 11, malzemeId: 901, malzemeAd: 'Deneme sac', konumId: 3, konumKod: 'A-01-02', partiId: 4, partiEtiketi: 'TP-1 · döküm D-7',
  miktar: '3.000', ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null,
} satisfies BakiyeSatiri;
const SATIR: MalzemeStokSatiri = { malzemeId: 901, ad: 'Deneme sac', stokKodu: 'HM-001', tur: 'hammadde', birim: 'kg', toplam: '3', serbest: '3', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 4, konumlar: [{ kod: 'A-01-02', katNo: 2, miktar: '3' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null };
const PANEL = {
  malzemeCesidi: 8, gozDolu: 6, gozToplam: 28, kritik: 1, eksi: 1, kabulde: 2, toplamaBekleyen: 3,
  gunluk: [{ gun: '2026-10-06', giris: 2, cikis: 1 }, { gun: '2026-10-07', giris: 5, cikis: 3 }],
  kritikListe: [{ malzemeId: 5, ad: 'İş eldiveni', kod: 'SR-00002', toplam: '37', kritikSeviye: '50' }],
  raflar: [{ rafId: 1, kod: 'A', tur: 'palet', dolu: 4, toplam: 12 }], sonHareketler: [],
} satisfies PanelCevabi;
const BOS_AYRI = { kalite: null, hurda: null, fason: null, yolda: null, diger: null, toplam: null };
const DEGER = { degerGorunur: true, yontem: 'guncel_kg', stokDegeri: null, fiyatsizKart: 0, ayri: BOS_AYRI } satisfies StokDegeriCevabi;
const AYRINTI = {
  satir: SATIR, bakiyeler: [BAKIYE], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} satisfies MalzemeAyrintiCevabi;

describe('İş kutusu', () => {
  it('4470: bekleyen iş yoksa tablo yerine boş durum; okuyucuya mal kabul yok', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok');
    expect(await screen.findByText('Bekleyen depo işi yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Mal kabul$/ })).toBeNull();
    expect(screen.queryByText('Diğer bekleyenler')).toBeNull();
  });
  it('4548: Depo işleri sayfasında yalnız iş panosu ve tablo; stok değeri, raf doluluğu, grafik, kritik stok ve son hareketler yok, panel okunmaz', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/panel': () => json(200, PANEL),
      'GET /stok/deger': () => json(200, DEGER) });
    ac('/stok');
    expect(await screen.findByText('Bekleyen depo işi yok.')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Depo işleri özeti' })).toBeTruthy();
    for (const eski of ['Malzeme çeşidi', 'Stok değeri', 'Raf doluluğu', 'Kritik stok', 'Son hareketler', 'Son 7 gün işlemler', 'Diğer bekleyenler']) expect(screen.queryByText(eski)).toBeNull();
    expect(screen.queryByRole('img', { name: /Son yedi günün/ })).toBeNull();
    expect(istekler.filter((i) => i.yol === '/stok/panel' || i.yol.startsWith('/stok/deger'))).toHaveLength(0);
  });
  it('1382 d: stok değeri seçilen yöntemle; varsayılan güncel kg; fiyatsız kart sayısı ve ayrı değerlenen gruplar söylenir, sıfır uydurulmaz', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/panel': () => json(200, PANEL),
      'GET /stok/deger?yontem=guncel_kg': () => json(200, { ...DEGER, stokDegeri: '600', fiyatsizKart: 3 } satisfies StokDegeriCevabi),
      'GET /stok/deger?yontem=hareketli_ortalama': () => json(200, { ...DEGER, yontem: 'hareketli_ortalama', stokDegeri: '1234567.50', fiyatsizKart: 0, musteriKarti: 4,
        ayri: { kalite: '30', hurda: '150', fason: null, yolda: '20.5', diger: null, toplam: '800.5' } } satisfies StokDegeriCevabi),
    });
    // 4548: değer kartı Depo işleri'nin "Diğer işlemler > Stok değeri" penceresindedir; ana sayfadaki kart oraya götürür.
    ac('/stok?pencere=deger');
    const kutu = await screen.findByRole('dialog', { name: 'Stok değeri' });
    expect((await within(kutu).findByText('600,00 ₺')).hasAttribute('data-bos')).toBe(false);
    expect(within(kutu).getByText('Yalnız kullanılabilir · 3 kartın fiyatı yok')).toBeTruthy();
    expect(within(kutu).getByText('Kalite bekleyen / red — · Hurda (talaş) — · Fason — · Yolda — · Üretimde ve diğer — · Toplam —')).toBeTruthy();
    const secici = within(kutu).getByRole('combobox', { name: 'Değerleme yöntemi' }) as HTMLSelectElement;
    expect([secici.value, [...secici.options].map((o) => o.textContent)]).toEqual(['guncel_kg', ['Güncel kg fiyatı', 'Son alış fiyatı', 'Hareketli ortalama']]);
    fireEvent.change(secici, { target: { value: 'hareketli_ortalama' } });
    expect(await within(kutu).findByText('1.234.567,50 ₺')).toBeTruthy();
    expect(within(kutu).getByText('Yalnız kullanılabilir · 4 kart müşterinin malı, değere girmez')).toBeTruthy();
    expect(within(kutu).getByText('Kalite bekleyen / red 30,00 ₺ · Hurda (talaş) 150,00 ₺ · Fason — · Yolda 20,50 ₺ · Üretimde ve diğer — · Toplam 800,50 ₺')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/stok/deger')).map((i) => i.yol)).toEqual(['/stok/deger?yontem=guncel_kg', '/stok/deger?yontem=hareketli_ortalama']);
  });
  it('stok değeri finans rakamıdır: değeri görmeyen (degerGorunur false) değeri ve yöntem seçicisini görmez, nedeni yazılır', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/deger': () => json(200, { ...DEGER, degerGorunur: false } satisfies StokDegeriCevabi) });
    ac('/stok?pencere=deger');
    const p = await screen.findByRole('dialog', { name: 'Stok değeri' });
    expect(await within(p).findByText('Stok değeri finans yetkisiyle görünür.')).toBeTruthy();
    expect(within(p).queryByRole('combobox', { name: 'Değerleme yöntemi' })).toBeNull();
  });
  it('4548: eski ?sayim=1 adresi tablodaki sayım işlerini süzer; ana sayfa ve mini pano yeni adrese gider', async () => {
    const SAYIM = isSatiri({ anahtar: 'sayim:9', tur: 'sayim', no: 'A-03-02', ozet: 'Sayım zamanı geldi' });
    const KABUL = isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', ozet: 'Deneme sac kabul' });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([SAYIM, KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok?sayim=1');
    const t = await screen.findByRole('table', { name: 'Bekleyen depo işleri' });
    expect(await within(t).findByText('Sayım zamanı geldi')).toBeTruthy();
    expect(within(t).queryByText('Deneme sac kabul')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Depo işleri özeti' })).getByText('Sayım').closest('button')!.getAttribute('aria-pressed')).toBe('true');
  });
  it('4470: veri olan işler tablo satırıdır; mal kabul düğmesi yalnız giriş işlemiyle', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([isSatiri({ anahtar: 'pano:eksi', tur: 'uyari', ozet: '2 bakiye satırı eksiye düştü', ton: 'hata' })])),
      'GET /stok/is-kutusu': () => json(200, { ...BOS_KUTU, eksiBakiye: 2 } satisfies IsKutusuCevabi) });
    ac('/stok');
    expect(await screen.findByText('2 bakiye satırı eksiye düştü')).toBeTruthy();
    // Tablodaki iş gömülü iş kutusunda yinelenmez.
    expect(screen.getAllByText('2 bakiye satırı eksiye düştü')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Mal kabul' })).toBeTruthy();
    // Okutma üst çubuktadır; sayfada bir kez daha yer almaz (3089: alt kısayol çubuğu kalktı).
    expect(screen.queryAllByRole('button', { name: 'Okut' })).toHaveLength(0);
  });
  it('Akış A provası D1: teslim bekleyen malzeme isteği iş satırıdır ve Hazırlık\'a götürür', () => {
    const l = isKutusuIsleri({ ...BOS_KUTU, teslimBekleyenIstek: 2 });
    expect(l.map((i) => [i.baslik, i.yol])).toEqual([['2 malzeme isteği teslim bekliyor', '/stok?pencere=istekler']]);
  });
  it('fason eksik gönderim satırı sayı varken görünür', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, { ...BOS_KUTU, fasonEksikGonderimi: 2 } satisfies IsKutusuCevabi) });
    ac('/stok');
    const satir = await screen.findByText(/^2 fason gönderiminde parça eksik gitti; istasyonda yeterli parça yoktu\./);
    expect(within(satir).getByRole('link', { name: 'Hareketler' }).getAttribute('href')).toBe('/stok?bolum=yapilanlar');
  });
  it('fason eksik gönderim sıfırken satır yok', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    expect(await screen.findByText('Bekleyen depo işi yok.')).toBeTruthy();
    await screen.findByRole('button', { name: 'Mal kabul' });
    expect(screen.queryByText(/fason gönderiminde parça eksik gitti/)).toBeNull();
    expect(screen.queryByText('Diğer bekleyenler')).toBeNull();
  });
  it('kritik satırı serbest stoğa göre konuşur', () => {
    const [k] = isKutusuIsleri({ ...BOS_KUTU, kritik: 4 });
    expect([k?.baslik, k?.alt]).toEqual(['4 malzeme kritik seviyede', 'Serbest stok tanımlı kritik seviyeye indi.']);
  });
});

describe('Malzemeler', () => {
  it('malzeme başına stoğu ve durumu gösterir; sekme süzgeci sorguya yazılır', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler');
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(screen.getByText('A-01-02')).toBeTruthy();
    expect(screen.getByText('3 kg')).toBeTruthy();
    expect(screen.getByText('+3')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Eksi bakiye 1' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.includes('durum=eksi'))).toBe(true));
  });
  it('uzun malzeme adı kesilmez, sabit sol sütunda satır kırarak tam okunur (4470)', async () => {
    const ad = 'Deneme alüminyum çubuk Ø50, 6082 T6, çekme, üç metre boy';
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, { satirlar: [{ ...SATIR, ad }], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler');
    const hucre = (await screen.findByText(ad)).closest('td');
    expect(hucre?.classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(hucre?.querySelector('.tc-tablo-kes')).toBeNull();
  });
  it('satırın yanında taşı, çıkış, sepete ve QR: ayrıntıya girmeden; tek gözde form doğrudan açılır, satır seçilmez', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler': () => json(200, { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL),
      'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/konumlar': () => json(200, bosListe),
      'POST /stok/cikis': () => json(200, { hareketIdler: [99], onayliEksi: false }),
    });
    ac('/stok/malzemeler');
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme sac: diğer işlemler' }));
    expect(screen.getByRole('menuitem', { name: 'Transfer sepetine ekle' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Çıkış' }));
    expect(await screen.findByText('Çıkış: A-01-02')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Taşı: Deneme sac' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'QR etiketi: Deneme sac' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stoktan düş' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, konumId: 3, miktar: '2' }));
    expect(istekler.some((i) => i.yol === '/stok/malzemeler/901' && i.yontem === 'GET')).toBe(true);
  });
  it('Bütün kartlar sekmesi stoğu olmayan kartları ister (kapsam=kartlar); durum süzgeci kalkar', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, { satirlar: [{ ...SATIR, toplam: '0', serbest: '0', konumSayisi: 0, konumlar: [] }], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler?durum=kritik');
    fireEvent.click(await screen.findByRole('button', { name: 'Bütün kartlar' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.includes('kapsam=kartlar') && !i.yol.includes('durum='))).toBe(true));
    expect(await screen.findByText(/malzeme kartı; stoğu olmayan 0 görünür/)).toBeTruthy();
  });
  it('serbest, statüde, rezerve ve toplam ayrı sütunlardır (2905)', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, { satirlar: [{ ...SATIR, toplam: '5', serbest: '3', statude: '2', rezerve: '1.5' }], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler');
    await screen.findByText('Deneme sac');
    const hucre = (baslik: string) => document.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
    expect(hucre('Serbest')).toBe('3 kg');
    expect(hucre('Statüde')).toBe('2');
    expect(hucre('Rezerve')).toBe('1,5');
    expect(hucre('Toplam')).toBe('5');
  });
  it("çok gözde önce göz sorulur; stoğu olmayan satırda yalnız QR (Etiket Merkezi'nde), okuyucuya taşı ve çıkış yok", async () => {
    const ikinci = { ...BAKIYE, id: 12, konumId: 8, konumKod: 'B-02-01', miktar: '5.000' };
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] }, {
      'GET /stok/malzemeler': () => json(200, { satirlar: [SATIR, { ...SATIR, malzemeId: 902, ad: 'Bos kart', toplam: '0', serbest: '0' }], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi),
      'GET /stok/panel': () => json(200, PANEL), 'GET /stok/konumlar': () => json(200, bosListe),
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [BAKIYE, ikinci] } satisfies MalzemeAyrintiCevabi),
    });
    ac('/stok/malzemeler');
    fireEvent.click(await screen.findByRole('button', { name: 'Taşı: Deneme sac' }));
    fireEvent.click(await screen.findByRole('button', { name: /B-02-01/ }));
    expect(await screen.findByText('Taşı: B-02-01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Taşı: Bos kart' })).toBeNull();
    expect(screen.getByRole('link', { name: 'QR etiketi: Bos kart' }).getAttribute('href')).toBe('/etiket-merkezi?tur=malzeme&id=902');
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler': () => json(200, { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemelerCevabi), 'GET /stok/panel': () => json(200, PANEL) });
    ac('/stok/malzemeler');
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'QR etiketi: Deneme sac' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Çıkış: Deneme sac' })).toBeNull();
  });
});

describe('Üretim emri seçimi', () => {
  it('üretimden girişte emir kimliği yazılmaz, açık emirlerden seçilir; kapalı emir listede yok', async () => {
    const emir = (id: number, durum: string) => ({ id, emirNo: `UE-${id}`, parcaNo: 'P-1', parcaAd: 'Mil', adet: 10, istasyon: { id: 1, ad: 'T1' }, durum, acan: { id: 1, ad: 'A' }, acilma: '2026-10-01T08:00:00+03:00', baslama: null, bitis: null, iptal: null, saglamAdet: null });
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, satir: { ...SATIR, tur: 'mamul' } } satisfies MalzemeAyrintiCevabi),
      'GET /uretim-emirleri': () => json(200, { emirler: [emir(41, 'basladi'), emir(42, 'bitti')] }),
      'POST /stok/uretim-girisi': () => json(200, { hareketIdler: [5], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretimden giriş' }));
    const secim = await screen.findByLabelText(/^Üretim emri/);
    await waitFor(() => expect(within(secim).getByRole('option', { name: /UE-41/ })).toBeTruthy());
    expect(within(secim).queryByRole('option', { name: /UE-42/ })).toBeNull();
    expect((screen.getByRole('button', { name: 'Girişi yaz' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(secim, { target: { value: '41' } });
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Girişi yaz' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, uretimEmriId: 41, miktar: '4' }));
  });
  it('mamulde başka mamulün emri listelenmez; ürünü tanımsız emir kalır, yarı mamulde süzülmez (C kabul G4)', async () => {
    const emir = (id: number, malzemeNo: number | null) => ({ id, emirNo: `UE-${id}`, parcaNo: 'P-1', parcaAd: 'Mil', adet: 10, istasyon: { id: 1, ad: 'T1' }, durum: 'basladi', acan: { id: 1, ad: 'A' }, acilma: '2026-10-01T08:00:00+03:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo });
    const emirler = { emirler: [emir(41, 901), emir(43, 777), emir(44, null)] };
    sunucuKur(MUDUR, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, satir: { ...SATIR, tur: 'mamul' } } satisfies MalzemeAyrintiCevabi),
      'GET /uretim-emirleri': () => json(200, emirler),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretimden giriş' }));
    let secim = await screen.findByLabelText(/^Üretim emri/);
    await waitFor(() => expect(within(secim).getByRole('option', { name: /UE-41/ })).toBeTruthy());
    expect(within(secim).getByRole('option', { name: /UE-44/ })).toBeTruthy();
    expect(within(secim).queryByRole('option', { name: /UE-43/ })).toBeNull();
    cleanup();
    sunucuKur(MUDUR, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, satir: { ...SATIR, tur: 'mamul' } } satisfies MalzemeAyrintiCevabi),
      'GET /uretim-emirleri': () => json(200, { emirler: [emir(43, 777)] }),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretimden giriş' }));
    expect(await screen.findByText('Bu mamulün açık üretim emri yok.')).toBeTruthy();
    cleanup();
    sunucuKur(MUDUR, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, satir: { ...SATIR, tur: 'yarimamul' } } satisfies MalzemeAyrintiCevabi),
      'GET /uretim-emirleri': () => json(200, emirler),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretimden giriş' }));
    secim = await screen.findByLabelText(/^Üretim emri/);
    await waitFor(() => expect(within(secim).getByRole('option', { name: /UE-43/ })).toBeTruthy());
  });
});

describe('Partiler ve sertifikalar', () => {
  it('malzeme ayrıntısı son partileri ve bağlı sertifikayı stok ucundan açılan bağlantıyla gösterir (#1013)', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'GET /stok/malzemeler/901/son-partiler?sinir=50&uretilen=1': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
      'GET /stok/malzemeler/901/son-partiler?sinir=50': () => json(200, { partiler: [
        { partiId: 12, lotNo: 'LT-000012', tedarikciPartiNo: 'TP-1', dokumNo: 'D-77', sertifikaNo: 'S-1', kayitZamani: '2026-10-13T09:00:00+03:00', belgeler: [{ id: 70, ad: 'Sertifika S-1 (HM-001)', tur: 'sertifika', harf: 'A', revKodu: '02' }] },
      ] } satisfies SonPartilerCevabi),
    });
    ac('/stok/malzemeler/901?bolum=partiler');
    // 2138-2: merkezin harfi değil revizyon kodu görünür.
    const baglanti = await screen.findByRole('link', { name: 'Sertifika S-1 (HM-001) (Rev 02)' });
    expect(baglanti.getAttribute('href')).toBe('/api/stok/partiler/12/belgeler/70');
    expect(screen.getByText('D-77')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'LT-000012' }).getAttribute('href')).toBe('/stok?bolum=yapilanlar&partiId=12');
  });
  it('partinin izi emirleri ve o emirlerin sevklerini müşteriyle gösterir; sevk yoksa uydurmaz (bulgu 40)', async () => {
    const iz = (sevkler: PartiIziCevabi['sevkler']) => () => json(200, {
      parti: { id: 12, malzemeId: 901, lotNo: 'LT-000012' }, hareketler: [], emirler: [41], sevkler, kartlar: [], ciktilar: [], sevkCikislari: [],
      yapildigi: null, emirCiktilari: [], emirCiktilariKesildi: false, emirNolari: [{ id: 41, emirNo: 'UE-000041' }],
    } as unknown as PartiIziCevabi);
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'GET /stok/malzemeler/901/son-partiler?sinir=50&uretilen=1': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
      'GET /stok/malzemeler/901/son-partiler?sinir=50': () => json(200, { partiler: [
        { partiId: 12, lotNo: 'LT-000012', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, kayitZamani: '2026-10-13T09:00:00+03:00', belgeler: [] },
      ] } satisfies SonPartilerCevabi),
      'GET /stok/partiler/12/iz': iz([{ emirId: 41, isId: 7, kalemId: 7, gun: '2026-10-15', durum: 'tamamlandi', adet: '10', firmaId: 3, firmaAdi: 'Deneme Müşteri' }]),
    });
    ac('/stok/malzemeler/901?bolum=partiler');
    fireEvent.click(await screen.findByRole('button', { name: 'İz' }));
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    const satir = (await within(pencere).findByText('Deneme Müşteri')).closest('tr')!;
    expect(within(satir).getByText('Teslim edildi')).toBeTruthy();
    expect(within(satir).getByText('10')).toBeTruthy();
    expect(within(satir).getByText('#7')).toBeTruthy();
    // Emir numarasıyla yazar; depocu emir sayfasını açamadığı için bağlantı değildir.
    expect(within(pencere).getAllByText('UE-000041')).toHaveLength(2);
    expect(within(pencere).queryByRole('link', { name: 'UE-000041' })).toBeNull();
  });
  it('partinin emirleri sevk edilmediyse iz penceresi bunu söyler', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'GET /stok/malzemeler/901/son-partiler?sinir=50&uretilen=1': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
      'GET /stok/malzemeler/901/son-partiler?sinir=50': () => json(200, { partiler: [
        { partiId: 12, lotNo: 'LT-000012', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, kayitZamani: '2026-10-13T09:00:00+03:00', belgeler: [] },
      ] } satisfies SonPartilerCevabi),
      'GET /stok/partiler/12/iz': () => json(200, { parti: { id: 12 }, hareketler: [], emirler: [], sevkler: [], kartlar: [], ciktilar: [], sevkCikislari: [], yapildigi: null, emirCiktilari: [], emirCiktilariKesildi: false, emirNolari: [] } as unknown as PartiIziCevabi),
    });
    ac('/stok/malzemeler/901?bolum=partiler');
    fireEvent.click(await screen.findByRole('button', { name: 'İz' }));
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    expect(await within(pencere).findByText('Bu partinin emirleri için sevk yok.')).toBeTruthy();
    expect(within(pencere).getByText('Bu parti bir üretim emrine bağlı değil.')).toBeTruthy();
  });
  it('4927: mamulün üretilen partileri emriyle ayrı listede görünür; hiç parti yoksa sekme boş kalmaz', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'GET /stok/malzemeler/901/son-partiler?sinir=50': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
      'GET /stok/malzemeler/901/son-partiler?sinir=50&uretilen=1': () => json(200, { partiler: [false, true].map((geriAlindi, i) => (
        { partiId: 40 + i, lotNo: `UP-00004${i}`, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, kayitZamani: '2026-10-13T09:00:00+03:00', belgeler: [], uretim: { emirId: 41, emirNo: 'UE-000041', geriAlindi } })) } satisfies SonPartilerCevabi),
    });
    ac('/stok/malzemeler/901?bolum=partiler');
    const tablo = within(await screen.findByRole('table', { name: 'Üretilen partiler' }));
    expect(tablo.getByText('UP-000040').closest('tr')!.textContent).toContain('UE-000041');
    expect(tablo.getByText('UP-000041').closest('tr')!.textContent).toContain('Girişi geri alındı');
    expect(tablo.getAllByRole('button', { name: 'İz' })).toHaveLength(2);
    expect(screen.queryByRole('table', { name: 'Partiler ve sertifikalar' })).toBeNull();
    cleanup();
    // Başka modülün verdiği adres o lotun izini açar; kapatınca adresten düşer.
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/malzemeler/901/son-partiler': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
      'GET /stok/partiler/77/iz': () => json(200, { parti: { id: 77, lotNo: 'LT-000077' }, hareketler: [], emirler: [], sevkler: [], kartlar: [], ciktilar: [], sevkCikislari: [], yapildigi: null, emirCiktilari: [], emirCiktilariKesildi: false, emirNolari: [] } as unknown as PartiIziCevabi) });
    ac('/stok/malzemeler/901?bolum=partiler&iz=77');
    const pencere = await screen.findByRole('dialog', { name: 'LT-000077 izi' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/malzemeler/901/son-partiler': () => json(200, { partiler: [] } satisfies SonPartilerCevabi) });
    ac('/stok/malzemeler/901?bolum=partiler');
    expect(await screen.findByText('Bu malzemenin partisi yok.')).toBeTruthy();
  });
  it('134 a: red ve karar bekleyen bakiye rozetle görünür, taşı ve çıkış yalnız serbest satırda', async () => {
    const red = { ...BAKIYE, id: 13, konumId: 9, konumKod: 'C-01-01', kaliteDurumu: 'red' as const };
    const bekleyen = { ...BAKIYE, id: 14, konumId: 10, konumKod: 'C-01-02', kaliteDurumu: 'karar_bekliyor' as const };
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [BAKIYE, red, bekleyen] } satisfies MalzemeAyrintiCevabi),
      'GET /stok/malzemeler/901/son-partiler': () => json(200, { partiler: [] } satisfies SonPartilerCevabi),
    });
    ac('/stok/malzemeler/901');
    expect(await screen.findByText('Red')).toBeTruthy();
    expect(screen.getByText('Karar bekliyor')).toBeTruthy();
    const satir = (kod: string) => screen.getByRole('link', { name: kod }).closest('tr')!;
    expect(within(satir(BAKIYE.konumKod)).getByRole('button', { name: 'Taşı' })).toBeTruthy();
    expect(within(satir('C-01-01')).queryByRole('button', { name: 'Taşı' })).toBeNull();
    expect(within(satir('C-01-02')).queryByRole('button', { name: 'Çıkış' })).toBeNull();
  });
});

describe('Çıkış ve onaylı eksi', () => {
  it('yetersiz stokta onay ister, mevcut miktarı gösterir; onayla eksiOnay ile yeniden gönderir', async () => {
    let n = 0;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'POST /stok/cikis': () => (n++ === 0
        ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok. Mevcut: 3.000.', ayrinti: { mevcut: '3.000' } })
        : json(200, { hareketIdler: [99], onayliEksi: true })),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Çıkış' }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/Neden/), { target: { value: 'sevk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stoktan düş' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yetersiz stok' });
    expect(within(pencere).getByText('3')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yine de yaz' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/cikis')).toHaveLength(2));
    const son = istekler.filter((i) => i.yol === '/stok/cikis')[1]!.govde as { eksiOnay?: boolean; miktar: string; partiId: number };
    expect(son.eksiOnay).toBe(true);
    expect(son.miktar).toBe('5');
    expect(son.partiId).toBe(4);
  });
  it('5813: çıkışın açıklaması gövdeye yazılır; boşsa gitmez', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'POST /stok/cikis': () => json(200, { hareketIdler: [99], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    const cikis = async (aciklama: string) => {
      fireEvent.click(await screen.findByRole('button', { name: 'Çıkış' }));
      const p = await screen.findByRole('dialog', { name: /^Çıkış: / });
      fireEvent.change(within(p).getByLabelText(/^Miktar/), { target: { value: '5' } });
      fireEvent.change(within(p).getByLabelText(/Neden/), { target: { value: 'diger' } });
      fireEvent.change(within(p).getByLabelText(/^Açıklama/), { target: { value: aciklama } });
      fireEvent.click(within(p).getByRole('button', { name: 'Stoktan düş' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Çıkış: / })).toBeNull());
      return istekler.filter((i) => i.yol === '/stok/cikis').at(-1)!.govde as Record<string, unknown>;
    };
    expect(await cikis(' ORN-IS-7 için ')).toMatchObject({ cikisNedeni: 'diger', aciklama: 'ORN-IS-7 için' });
    expect(await cikis('  ')).not.toHaveProperty('aciklama');
  });
  it('virgülsüz ve noktadan sonra üç rakamlı miktar sunucuya gitmez, uyarıyla durur (soru 71)', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'POST /stok/cikis': () => json(200, { hareketIdler: [99], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Çıkış' }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '1.250' } });
    fireEvent.change(screen.getByLabelText(/Neden/), { target: { value: 'sevk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stoktan düş' }));
    expect(await screen.findByText(/binlik mi ondalık mı belli değil/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/cikis')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '1,250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stoktan düş' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/cikis')).toHaveLength(1));
    expect((istekler.find((i) => i.yol === '/stok/cikis')!.govde as { miktar: string }).miktar).toBe('1.250');
  });
  it('5427: reddedilen parça satırından yalnız fire ile düşülür; hâli ve kalitesi gövdeye yazılır, karar bekleyende düğme yoktur', async () => {
    const b = AYRINTI.bakiyeler[0]!;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [{ ...b, statuId: 7, kaliteDurumu: 'red' }, { ...b, partiId: 77, statuId: 7, kaliteDurumu: 'karar_bekliyor' }] }),
      'POST /stok/cikis': () => json(200, { hareketIdler: [99], onayliEksi: false }),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Çıkış' }));
    expect([...screen.getByLabelText<HTMLSelectElement>(/Neden/).options].map((o) => o.value)).toEqual(['fire']);
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stoktan düş' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, partiId: b.partiId, miktar: '2', cikisNedeni: 'fire', kaliteDurumu: 'red', statuId: 7 }));
  });
  it('DEP-59: stok ayarında varsayılan konum seçilir ve gövdeye yazılır', async () => {
    const konumlar = { satirlar: [{ id: 5, kod: 'D-Z1', ad: null }], toplam: 1, sayfa: 1, sayfaBoyu: 200 } as unknown as KonumlarCevabi;
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI),
      'GET /stok/konumlar': () => json(200, konumlar),
      'POST /stok/malzemeler/901/ayar-duzenle': () => json(200, AYRINTI),
    });
    ac('/stok/malzemeler/901');
    fireEvent.click(await screen.findByRole('button', { name: 'Stok ayarı' }));
    const secim = await screen.findByLabelText(/Varsayılan konum/);
    await screen.findByRole('option', { name: 'D-Z1' });
    fireEvent.change(secim, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/malzemeler/901/ayar-duzenle')).toBe(true));
    expect((istekler.find((i) => i.yol === '/stok/malzemeler/901/ayar-duzenle')!.govde as { varsayilanKonumId: number | null }).varsayilanKonumId).toBe(5);
  });
  it('okuyucu bakiye satırında taşı ve çıkış düğmesi görmez', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI) });
    ac('/stok/malzemeler/901');
    expect(await screen.findByText('A-01-02')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Çıkış' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Taşı' })).toBeNull();
  });
  it('statülü stokta Serbest ve statü kırılımı görünür; statü hangi ürün için olduğunu konumla birlikte söyler; statülü satırda işlem düğmesi yok (STK-S3)', async () => {
    const statulu = { ...BAKIYE, id: 13, konumId: 9, konumKod: 'C-01-01', miktar: '2.000', statuId: 7 };
    sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'stok.statu-degistir'] }, {
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, bakiyeler: [BAKIYE, statulu], statuKirilimi: [
        { statuId: null, miktar: '3.000', ilkGiris: BAKIYE.ilkGiris }, { statuId: 7, miktar: '2.000', ilkGiris: '2026-10-05T08:00:00+03:00' },
      ], rezerveler: [{ statuId: 7, uretimEmriId: 41, emirNo: 'UE-0041', miktar: '1.500' }] } satisfies MalzemeAyrintiCevabi),
      'GET /stok/statuler': () => json(200, { statuler: [{ id: 7, malzemeNo: 'YM-900', ad: 'OP 10 Tornalama', kaynakAdim: '12-o10', urunKodu: 'MM-950', revizyon: 'B', renk: 'x', tur: 'YM', zaman: '2026-10-05T08:00:00+03:00' }] }),
    });
    ac('/stok/malzemeler/901');
    const kirilim = await screen.findByRole('table', { name: 'Statü kırılımı' });
    expect(within(kirilim).getByText('Statüsüz')).toBeTruthy();
    expect(await within(kirilim).findByText('OP 10 ✓ Tornalama bitti · MM-950 için')).toBeTruthy();
    const bakiye = screen.getByRole('table', { name: 'Bakiye satırları' });
    const satir = within(bakiye).getByText('C-01-01').closest('tr')!;
    expect(within(satir).getByText('OP 10 ✓ Tornalama bitti · MM-950 için')).toBeTruthy();
    expect(within(bakiye).getAllByRole('button', { name: 'Çıkış' })).toHaveLength(1);
    expect(within(bakiye).getAllByRole('button', { name: 'Taşı' })).toHaveLength(1);
    // Statüye geçen malzeme emre ayrılır: kırılımda rezerve toplamı, Rezerve kartında emir no ile; müdür kaldırabilir ve ayırabilir.
    const rezerve = screen.getByRole('table', { name: 'Rezerve' });
    expect(within(rezerve).getByText('UE-0041')).toBeTruthy();
    expect(within(rezerve).getByRole('button', { name: 'Rezerveyi kaldır' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rezerve et' })).toBeTruthy();
  });
  it('statüsü yoksa kırılım kartı ve statü sütunu çıkmaz', async () => {
    sunucuKur(MUDUR, { 'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, statuKirilimi: [{ statuId: null, miktar: '3.000', ilkGiris: BAKIYE.ilkGiris }] } satisfies MalzemeAyrintiCevabi) });
    ac('/stok/malzemeler/901');
    expect(await screen.findByText('A-01-02')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Statü kırılımı' })).toBeNull();
  });
});

// 4601: satın alma kabulü boş başlar, kalem sipariş aramasından gelir; elle kalem testleri siparişsiz "Diğer" türündedir.
const digerSec = async (): Promise<void> => { fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } }); };
describe('Mal kabul', () => {
  it('hammadde satırında parti alanlarını gösterir ve gövdeye partiyi yazar', async () => {
    const ozet = { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/901': () => json(200, ayrinti),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 3, kod: 'A-02-01' } }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 1, no: 'MK-000001', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-07T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] }),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    expect(await screen.findByText(/Deneme sac · Hammadde · HM-001 · kg/)).toBeTruthy();
    expect(await screen.findByLabelText(/Sayılan miktar \(kg\)/)).toBeTruthy();
    expect(await screen.findByText('A-02-01')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Plastik kasa/ }));
    fireEvent.change(screen.getByLabelText('Ambalaj sayısı'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Ambalaj başına miktar'), { target: { value: '2,5' } });
    expect((screen.getByLabelText(/Sayılan miktar/) as HTMLInputElement).value).toBe('12,5');
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    fireEvent.change(screen.getByLabelText('Döküm no'), { target: { value: 'D-7' } });
    fireEvent.change(screen.getByLabelText('İrsaliye tarihi'), { target: { value: '2026-11-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    const g = istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde as { irsaliyeTarihi: string | null; satirlar: { malzemeId: number; miktar: string; parti: { dokumNo: string } | null }[] };
    expect(g.irsaliyeTarihi).toBe('2026-11-10');
    expect(g.satirlar[0]).toMatchObject({ malzemeId: 901, miktar: '12.5', konumId: 3, parti: { dokumNo: 'D-7' }, ambalaj: { tur: 'kasa', olcu: 'hop', adet: 5 } });
  });

  it('4638 D2: kayıttan sonra emre ayrılan miktar Rezerve fişi numarasıyla görünür; ayırma yoksa fiş satırı yok', async () => {
    const ozet = { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    const belge = { id: 1, no: 'MK-000001', tur: 'diger', irsaliyeNo: null, zaman: '2026-12-20T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };
    let fis: MalKabulCevabi['rezerveFisi'] = { no: 'RZ-000007', satirlar: [{ uretimEmriId: 5, emirNo: 'ORN-UE-0005', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '3.000', birim: 'kg' }] };
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/901': () => json(200, ayrinti),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 3, kod: 'A-02-01' } }),
      'POST /stok/mal-kabul': () => json(200, { belge, hareketIdler: [1], rezerveFisi: fis }),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    const kabulEt = async (): Promise<void> => {
      fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
      fireEvent.change(await screen.findByLabelText(/Sayılan miktar \(kg\)/), { target: { value: '3' } });
      fireEvent.change(screen.getByLabelText('Döküm no'), { target: { value: 'D-7' } });
      fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
      expect(await screen.findByText('MK-000001 kaydedildi.')).toBeTruthy();
    };
    await kabulEt();
    const satir = await screen.findByText(/Rezerve fişi/);
    expect(satir.textContent).toBe('Rezerve fişi RZ-000007: ORN-UE-0005 · Deneme sac 3 kg');
    fis = null;
    await kabulEt();
    await waitFor(() => expect(screen.queryByText(/Rezerve fişi/)).toBeNull());
  });

  it('4579: ambalaj, parti ve sertifika açılır bölümde; boş kalemde kapalı, kabul reddedilince açılır ve sonra kendiliğinden kapanmaz', async () => {
    const ozet = { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', sktTakipli: false } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    let yanit: 'red' | 'bekle' = 'red';
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/901': () => json(200, ayrinti),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
      // İkinci gönderim yanıtsız bekler: hata kalkar, parti alanları boştur; bölüm yine açık kalmalı.
      'POST /stok/mal-kabul': () => (yanit === 'red' ? json(400, { kod: 'DOGRULAMA', mesaj: 'Bu kart son kullanma takipli; lotun son kullanma tarihini girin.' })
        : new Promise<Response>(() => undefined)),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    expect(await screen.findByText(/Deneme sac · Hammadde · HM-001 · kg/)).toBeTruthy();
    const bolum = (await screen.findByText('Ambalaj, parti ve sertifika')).closest('details')!;
    // Takipsiz kartta bölüm kapalı kalır.
    expect(bolum.open).toBe(false);
    expect(within(bolum).getByLabelText('Son kullanma tarihi')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(bolum.open).toBe(true));
    yanit = 'bekle';
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.filter((x) => x.yontem === 'POST' && x.yol === '/stok/mal-kabul')).toHaveLength(2));
    expect((within(bolum).getByLabelText('Son kullanma tarihi') as HTMLInputElement).value).toBe('');
    expect(bolum.open).toBe(true);
  });
  it('4579: SKT takipli kart seçilince ambalaj, parti ve sertifika bölümü açık gelir (tarih zorunlu)', async () => {
    const ozet = { ozet: { id: 902, tur: 'sarf', kod: 'SR-002', ad: 'Deneme yağ', onayDurumu: 'aktif', kullanilabilir: true, birim: 'lt', sktTakipli: true } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/902/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/902': () => json(200, ayrinti),
      'GET /stok/malzemeler/902/goz-onerisi': () => json(200, { oneri: null }),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    const bolum = (await screen.findByText('Ambalaj, parti ve sertifika')).closest('details')!;
    expect(bolum.open).toBe(false);
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: '902' } });
    await waitFor(() => expect(bolum.open).toBe(true));
    expect((within(bolum).getByLabelText('Son kullanma tarihi') as HTMLInputElement).value).toBe('');
  });
  it('4579: kartın varsayılan ambalajı gelen kalemde ambalaj, parti ve sertifika bölümü açık gelir', async () => {
    const ozet = { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: { tur: 'kasa' as const, olcu: 'hop' }, varsayilanKonum: null, ambalajlar: [], surum: null } };
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/901': () => json(200, ayrinti),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    const bolum = (await screen.findByText('Ambalaj, parti ve sertifika')).closest('details')!;
    expect(bolum.open).toBe(false);
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: '901' } });
    await waitFor(() => expect(bolum.open).toBe(true));
    expect(within(bolum).getByRole('button', { name: /Plastik kasa/ }).getAttribute('aria-pressed')).toBe('true');
  });

  // 4477: kartı GKK isteyen stok satırı satın almada ve "diğer"de karantinaya girer; satır bunu kaydetmeden önce söyler. Müşteri iadesi kartın ayarına bakmaz (4892).
  it('GKK kartlı satırda "GKK\'ya gider" satın almada ve diğerde görünür, GKK\'sız kartta görünmez; müşteri iadesinde ikisinde de görünür (4892)', async () => {
    const ozet = (gkk: boolean) => ({ ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk } } satisfies MalzemeOzetiCevabi);
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    for (const gkk of [true, false]) {
      sunucuKur(DEPOCU, {
        'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
        'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
        'GET /stok/malzemeler/901/ozet': () => json(200, ozet(gkk)),
        'GET /stok/malzemeler/901': () => json(200, ayrinti),
        'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
      });
      ac('/stok/mal-kabul');
      await digerSec();
      fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
      expect(await screen.findByText(/Deneme sac · Hammadde · HM-001 · kg/)).toBeTruthy();
      const gorunur = () => screen.queryByText("GKK'ya gider:") !== null;
      await waitFor(() => expect(gorunur()).toBe(gkk));
      fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'satin_alma' } });
      expect(gorunur()).toBe(gkk);
      fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
      expect(gorunur()).toBe(true);
      cleanup();
    }
  });

  const KONUM_902 = (id: number, kod: string, tur: string, ad: string | null = null) => ({ id, kod, tur, ad, satirSayisi: 0, aktif: true, yer: null });
  const kalemKur = (gkk: boolean, karantinalar: unknown[] = [KONUM_902(50, 'ORN-KRN-1', 'karantina')], ek: Record<string, () => Response> = {}) => sunucuKur(DEPOCU, {
    ...ek,
    'GET /stok/konumlar': () => json(200, { satirlar: karantinalar, toplam: karantinalar.length }),
    'GET /stok/konumlar?metin=r-7&sayfaBoyu=200': () => json(200, { satirlar: [KONUM_902(60, 'ORN-R-70', 'raf_gozu'), KONUM_902(61, 'R-7', 'raf_gozu', 'Üst raf'), KONUM_902(62, 'R-7-HURDA', 'hurda')], toplam: 3 }),
    'GET /stok/konumlar/61': () => json(200, { konum: KONUM_902(61, 'R-7', 'raf_gozu', 'Üst raf'), raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
    'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
    'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk } } satisfies MalzemeOzetiCevabi),
    'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } }),
    'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 3, kod: 'A-02-01' } }),
    'POST /stok/mal-kabul': () => json(200, { belge: { id: 1, no: 'MK-000001', tur: 'diger', irsaliyeNo: null, zaman: '2026-10-07T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] }),
  });
  const kalemAc = async (tur: 'diger' | 'iade' = 'diger'): Promise<void> => {
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: tur } });
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar \(kg\)/), { target: { value: '3' } });
  };
  // 4892: iade müşterisiz, sevk ve neden seçilmeden kabul edilmez.
  const IADE_CEVAPLARI = {
    'GET /musteri-tedarikci/firmalar/secim': () => json(200, { firmalar: [{ id: 4, kod: 'ORN-M4', ad: 'ORN Müşteri' }] }),
    'GET /stok/iade-sevkleri': () => json(200, { satirlar: [], sinirda: false }),
  };
  const iadeyiDoldur = async (): Promise<void> => {
    fireEvent.change(screen.getByRole('combobox', { name: /^Müşteri/ }), { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN Müşteri/ }));
    const sevk = screen.getByLabelText<HTMLSelectElement>(/^Hangi sevkten/);
    await waitFor(() => expect(sevk.disabled).toBe(false));
    fireEvent.change(sevk, { target: { value: 'yok' } });
    fireEvent.change(screen.getByLabelText(/^İade nedeni/), { target: { value: 'hatali' } });
    fireEvent.change(screen.getByLabelText(/^İade açıklaması/), { target: { value: 'etiketsiz geldi' } });
  };
  const kabulSatiri = (istekler: { yontem: string; yol: string; govde?: unknown }[]) =>
    (istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')?.govde as { satirlar: Record<string, unknown>[] } | undefined)?.satirlar[0];

  it('4682: konum yazılarak aranır; tam kod önde, hurda önerilmez, seçilen raf gövdeye yazılır', async () => {
    const istekler = kalemKur(false);
    await kalemAc();
    const konum = screen.getByLabelText('Konum') as HTMLInputElement;
    expect(konum.placeholder).toBe('Kabul alanı');
    expect(await screen.findByRole('button', { name: 'Uygula' })).toBeTruthy();
    fireEvent.change(konum, { target: { value: 'LOC:r-7' } });
    const liste = await screen.findByRole('listbox', { name: 'Konum için bulunanlar' });
    await waitFor(() => expect(within(liste).getAllByRole('option').map((o) => o.querySelector('strong')?.textContent)).toEqual(['R-7 · Üst raf', 'ORN-R-70']));
    fireEvent.keyDown(konum, { key: 'Enter' });
    await waitFor(() => expect(konum.value).toBe('R-7 · Üst raf'));
    expect(screen.getByText('Seçili: R-7 · Üst raf')).toBeTruthy();
    // Seçimden sonra göz önerisi kalkar, başka göz seçilse de.
    expect(screen.queryByRole('button', { name: 'Uygula' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toMatchObject({ malzemeId: 901, konumId: 61 }));
  });

  it('4682: seçilmeden bırakılan konum yazısı silinir, Enter göndermez; kalem mal kabul alanına girer', async () => {
    const istekler = kalemKur(false);
    await kalemAc();
    const konum = screen.getByLabelText('Konum') as HTMLInputElement;
    fireEvent.change(konum, { target: { value: 'r-7' } });
    expect(fireEvent.keyDown(konum, { key: 'Enter' })).toBe(false);
    fireEvent.blur(konum);
    expect(konum.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toBeTruthy());
    expect(kabulSatiri(istekler)).not.toHaveProperty('konumId');
  });

  // GKK'sız kart: raf "diğer"de Konum olarak seçilir, tür müşteri iadesi olunca kalem GKK'ya döner (4892).
  const digerdeRafSec = async (): Promise<void> => {
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar \(kg\)/), { target: { value: '3' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Uygula' }));
    await waitFor(() => expect((screen.getByLabelText('Konum') as HTMLInputElement).value).toMatch(/^A-02-01/));
  };
  const KONUM_3 = (tur: string) => ({ 'GET /stok/konumlar/3': () => json(200, { konum: KONUM_902(3, 'A-02-01', tur), raf: null, bakiyeler: [], haritaYeri: null, zemin: null }) });

  it("4682 b: GKK'ya giden kalemde aranan yer hedef raftır; önce karantina yazar, konum gönderilmez, hedef gövdeye yazılır", async () => {
    const istekler = kalemKur(true, undefined, { ...KONUM_3('raf_gozu'), 'GET /stok/konumlar?metin=krn&sayfaBoyu=200': () => json(200, { satirlar: [KONUM_902(50, 'KRN', 'karantina'), KONUM_902(64, 'KRN-IST', 'istasyon'), KONUM_902(65, 'KRN-RAF', 'raf_gozu')], toplam: 3 }) });
    await kalemAc();
    const hedef = await screen.findByLabelText('Hedef raf') as HTMLInputElement;
    expect(screen.queryByLabelText('Konum')).toBeNull();
    expect(hedef.required).toBe(false);
    expect(await screen.findByText('Önce karantina (ORN-KRN-1). İsteğe bağlı; onaydan sonra.')).toBeTruthy();
    const not = () => document.querySelector('[data-gkk-gider]')?.textContent;
    expect(not()).toContain('Onaylanınca rafa yerleştirilir ya da doğrudan üretime verilir; kendiliğinden taşınmaz.');
    // Rafa yerleştirmenin reddedeceği yer (karantina, istasyon) önerilmez.
    fireEvent.change(hedef, { target: { value: 'krn' } });
    await waitFor(() => expect(screen.getAllByRole('option').filter((o) => o.closest('[role=listbox]')).map((o) => o.querySelector('strong')?.textContent)).toEqual(['KRN-RAF']));
    fireEvent.blur(hedef);
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    await waitFor(() => expect(hedef.value).toBe('A-02-01'));
    expect(screen.queryByRole('button', { name: 'Uygula' })).toBeNull();
    expect(not()).toContain('hedef rafa yerleştirilir');
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toMatchObject({ malzemeId: 901, hedefKonumId: 3 }));
    expect(kabulSatiri(istekler)).not.toHaveProperty('konumId');
  });

  it('4682 b: hedef raf seçilmezse gövdede alan yoktur; kalem yine kabul edilir', async () => {
    const istekler = kalemKur(true);
    await kalemAc();
    await screen.findByLabelText('Hedef raf');
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toBeTruthy());
    expect(kabulSatiri(istekler)).not.toHaveProperty('hedefKonumId');
    expect(kabulSatiri(istekler)).not.toHaveProperty('konumId');
  });

  it("4682 b: kalem GKK'ya dönünce seçilen raf hedefe, GKK'dan çıkınca hedef konuma geçer; ikisi birden gitmez", async () => {
    const istekler = kalemKur(false, undefined, KONUM_3('raf_gozu'));
    await digerdeRafSec();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    await waitFor(() => expect((screen.getByLabelText('Hedef raf') as HTMLInputElement).value).toBe('A-02-01'));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'diger' } });
    await waitFor(() => expect((screen.getByLabelText('Konum') as HTMLInputElement).value).toBe('A-02-01'));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toMatchObject({ konumId: 3 }));
    expect(kabulSatiri(istekler)).not.toHaveProperty('hedefKonumId');
  });

  it("4682 b: GKK'ya dönen kalemde rafa yerleştirmenin reddedeceği yer (istasyon) hedefe geçmez, düşer", async () => {
    const istekler = kalemKur(false, undefined, { ...KONUM_3('istasyon'), ...IADE_CEVAPLARI });
    await digerdeRafSec();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    const hedef = await screen.findByLabelText('Hedef raf') as HTMLInputElement;
    // Alan karantina listesi okunmadan önce de boş görünür; yer ancak liste gelince (kodu ipucunda) düşer.
    expect(await screen.findByText('Önce karantina (ORN-KRN-1). İsteğe bağlı; onaydan sonra.')).toBeTruthy();
    expect(hedef.value).toBe('');
    await iadeyiDoldur();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toBeTruthy());
    expect(kabulSatiri(istekler)).not.toHaveProperty('hedefKonumId');
    expect(kabulSatiri(istekler)).not.toHaveProperty('konumId');
  });

  it("4682: birden çok karantina konumunda GKK'lı kalem karantinayı onlardan seçer, hedef raf ayrıca durur", async () => {
    const istekler = kalemKur(true, [KONUM_902(50, 'ORN-KRN-1', 'karantina'), KONUM_902(51, 'ORN-KRN-2', 'karantina')], KONUM_3('raf_gozu'));
    await kalemAc();
    const k = await screen.findByLabelText('Karantina konumu') as HTMLSelectElement;
    expect(Array.from(k.options, (o) => o.textContent)).toEqual(['İlk karantina konumu', 'ORN-KRN-1', 'ORN-KRN-2']);
    expect(screen.queryByLabelText('Konum')).toBeNull();
    expect(screen.getByText('Önce karantina. İsteğe bağlı; onaydan sonra.')).toBeTruthy();
    fireEvent.change(k, { target: { value: '51' } });
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toMatchObject({ konumId: 51, hedefKonumId: 3 }));
  });

  it.each([
    ['hedef raf seçiliyse konum o olur', true, false, 3],
    ['hedef raf yoksa kalem kabul alanına girer', false, false, undefined],
    ['sonradan elle seçilen karantinaya dokunulmaz', false, true, 51],
  ])("4682 b: GKK'dan çıkan kalemde GKK için seçilen karantina konumu düşer: %s", async (_ad, hedefli, elle, konumId) => {
    const krn = [KONUM_902(50, 'ORN-KRN-1', 'karantina'), KONUM_902(51, 'ORN-KRN-2', 'karantina')];
    const istekler = kalemKur(false, krn, { ...KONUM_3('raf_gozu'),
      'GET /stok/konumlar/51': () => json(200, { konum: krn[1], raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/konumlar?metin=krn-2&sayfaBoyu=200': () => json(200, { satirlar: [krn[1]], toplam: 1 }) });
    await kalemAc('iade');
    fireEvent.change(await screen.findByLabelText('Karantina konumu'), { target: { value: '51' } });
    if (hedefli) fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'diger' } });
    const konum = await screen.findByLabelText('Konum') as HTMLInputElement;
    await waitFor(() => expect(konum.value).toBe(hedefli ? 'A-02-01' : ''));
    if (elle) {
      fireEvent.change(konum, { target: { value: 'krn-2' } });
      await screen.findByRole('listbox', { name: 'Konum için bulunanlar' });
      await waitFor(() => expect(screen.getAllByRole('option', { name: /ORN-KRN-2/ })).toHaveLength(1));
      fireEvent.keyDown(konum, { key: 'Enter' });
      await waitFor(() => expect(konum.value).toBe('ORN-KRN-2'));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(kabulSatiri(istekler)).toBeTruthy());
    const satir = kabulSatiri(istekler)!;
    expect([satir.konumId, satir.hedefKonumId]).toEqual([konumId, undefined]);
  });

  it('4682 b: mal kabul belgesinde hedef raf karantinanın yanında yazar ve düzeltmeye taşınır', async () => {
    const belge = { id: 6, no: 'MK-000006', tur: 'diger', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    const satir = { sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: '6.000', partiId: 12, partiEtiketi: 'LT-1', konumKod: 'KRN', hareketId: 31, siparisSatirId: null,
      fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: true } as const;
    const ayrinti = { belge, satirlar: [{ ...satir, partiBelgeleri: [], hedefKonum: { konumId: 3, kod: 'A-02-01' } }, { ...satir, partiBelgeleri: [], sira: 2, hedefKonum: null }] } satisfies MalKabulAyrintiCevabi;
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/mal-kabuller/6': () => json(200, ayrinti),
      'GET /stok/konumlar': () => json(200, { satirlar: [KONUM_902(50, 'KRN', 'karantina')], toplam: 1 }),
      ...KONUM_3('raf_gozu'),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk: true } } satisfies MalzemeOzetiCevabi),
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } }),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabuller/6/duzelt': () => json(200, { belge: { ...belge, id: 7, no: 'MK-000007', duzeltilenId: 6 }, hareketIdler: [1] }),
    });
    ac('/stok/mal-kabul/6');
    expect(await screen.findByText('KRN, hedef A-02-01')).toBeTruthy();
    expect(screen.getByText('KRN')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    await waitFor(() => expect(screen.getAllByLabelText('Hedef raf').map((x) => (x as HTMLInputElement).value)).toEqual(['A-02-01', '']));
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect((istekler.find((i) => i.yontem === 'POST' && i.yol.endsWith('/duzelt'))?.govde as { satirlar: Record<string, unknown>[] } | undefined)?.satirlar.map((x) => x.hedefKonumId)).toEqual([3, undefined]));
  });

  // 4477: not yalnız stok satırında; hizmet (fason gönderim) ve fason dönüşü satırı GKK'ya gitmez.
  it('gkkGiderMi: GKK kartlı satın alma ve diğer stok satırında var; iadede kartın ayarı ne olursa olsun var (4892); hizmet ve fason dönüşü satırında, GKK\'sız kartta yok', () => {
    const stok = { hizmetKarti: '', fasonIsEmriId: '' };
    expect([gkkGiderMi('satin_alma', true, stok), gkkGiderMi('diger', true, stok)]).toEqual([true, true]);
    expect(gkkGiderMi('satin_alma', true, { ...stok, hizmetKarti: '903' })).toBe(false);
    expect(gkkGiderMi('diger', true, { ...stok, fasonIsEmriId: '41' })).toBe(false);
    expect([gkkGiderMi('iade', true, stok), gkkGiderMi('iade', false, stok), gkkGiderMi('iade', undefined, stok)]).toEqual([true, true, true]);
    expect([gkkGiderMi('diger', false, stok), gkkGiderMi('diger', undefined, stok)]).toEqual([false, false]);
  });

  it('4477: diğer belgesinin düzeltmesinde GKK kartlı satır "GKK\'ya gider" notunu gösterir', async () => {
    const belge = { id: 6, no: 'MK-000006', tur: 'diger', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    const ayrinti = { belge, satirlar: [
      { sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: '6.000', partiId: 12, partiEtiketi: 'LT-1', partiBelgeleri: [], konumKod: 'KRN', hedefKonum: null, hareketId: 31, siparisSatirId: null,
        fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: true },
    ] } satisfies MalKabulAyrintiCevabi;
    sunucuKur(MUDUR, {
      'GET /stok/mal-kabuller/6': () => json(200, ayrinti),
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg', gkk: true } } satisfies MalzemeOzetiCevabi),
      'GET /stok/malzemeler/901': () => json(200, { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } }),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: null }),
    });
    ac('/stok/mal-kabul/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    expect(await screen.findByText("GKK'ya gider:")).toBeTruthy();
  });

  it('STK-7: Teslim al çift tıklamada tek istek ve tek bildirim', async () => {
    const ozet = { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } } satisfies MalzemeOzetiCevabi;
    const ayrinti = { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/malzemeler/901/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/901': () => json(200, ayrinti),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 3, kod: 'A-02-01' } }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 1, no: 'MK-000001', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-07T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] }),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    expect(await screen.findByText(/Deneme sac · Hammadde · HM-001 · kg/)).toBeTruthy();
    expect(await screen.findByLabelText(/Sayılan miktar \(kg\)/)).toBeTruthy();
    expect(await screen.findByText('A-02-01')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Plastik kasa/ }));
    fireEvent.change(screen.getByLabelText('Ambalaj sayısı'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Ambalaj başına miktar'), { target: { value: '2,5' } });
    expect((screen.getByLabelText(/Sayılan miktar/) as HTMLInputElement).value).toBe('12,5');
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    fireEvent.change(screen.getByLabelText('Döküm no'), { target: { value: 'D-7' } });
    const teslim = screen.getByRole('button', { name: 'Kabul et' });
    fireEvent.click(teslim);
    fireEvent.click(teslim);
    expect(await screen.findByText('Mal kabul kaydedildi.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    expect(screen.getAllByText('Mal kabul kaydedildi.')).toHaveLength(1);
  });
  it('soru 104 a: siparişsiz satın alma satırında uyarı çıkar; Diğer türünde çıkmaz', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
    });
    ac('/stok/mal-kabul');
    expect(screen.queryByText(/her satır bir sipariş satırına bağlanır/)).toBeNull();
    await digerSec();
    fireEvent.change(await screen.findByLabelText('Malzeme'), { target: { value: '901' } });
    expect(screen.queryByText(/her satır bir sipariş satırına bağlanır/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'satin_alma' } });
    expect(await screen.findByText(/her satır bir sipariş satırına bağlanır/)).toBeTruthy();
  });
  it('kart adıyla yazılınca katalogda eşleşen kartları listeler; seçilen kartın numarası gövdeye, adı alana yazılır', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'malzeme', malzemeId: 901, ad: 'Deneme sac', kod: 'HM-001', toplam: '3' }] }),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, tur: 'hammadde', kod: 'HM-001', ad: 'Deneme sac', onayDurumu: 'aktif', kullanilabilir: true, birim: null } } satisfies MalzemeOzetiCevabi),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    const alan = await screen.findByLabelText('Malzeme') as HTMLInputElement;
    expect(alan.getAttribute('role')).toBe('combobox');
    fireEvent.change(alan, { target: { value: 'sac' } });
    fireEvent.click(await within(await screen.findByRole('listbox', { name: 'Malzeme için bulunanlar' })).findByRole('option', { name: /Deneme sac/ }));
    expect(await screen.findByText('Deneme sac · Hammadde · HM-001')).toBeTruthy();
    await waitFor(() => expect(alan.value).toBe('Deneme sac · HM-001'));
    expect(screen.queryByRole('listbox', { name: 'Malzeme için bulunanlar' })).toBeNull();
    expect(istekler.some((i) => i.yol.includes('/stok/ara?q=sac'))).toBe(true);
  });
  it('malzeme listesi okla gezilir, Enter formu göndermeden vurgulu kartı seçer; Escape listeyi kapatır', async () => {
    const kart = (malzemeId: number, ad: string) => ({ tur: 'malzeme', malzemeId, ad, kod: `HM-${malzemeId}`, toplam: '0' });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/ara': () => json(200, { sonuclar: [kart(901, 'Deneme sac'), { tur: 'konum', konumId: 9, kod: 'A-03-02', ad: null, satirSayisi: 2 }, kart(902, 'Deneme sac kalın')] }),
      'GET /stok/malzemeler/902/ozet': () => json(200, { ozet: { id: 902, tur: 'hammadde', kod: 'HM-902', ad: 'Deneme sac kalın', onayDurumu: 'aktif', kullanilabilir: true, birim: null } } satisfies MalzemeOzetiCevabi),
    });
    ac('/stok/mal-kabul');
    await digerSec();
    const alan = await screen.findByLabelText('Malzeme') as HTMLInputElement;
    fireEvent.change(alan, { target: { value: 'sac' } });
    const liste = () => screen.queryByRole('listbox', { name: 'Malzeme için bulunanlar' });
    await waitFor(() => expect(liste()).not.toBeNull());
    expect(within(liste()!).getAllByRole('option').map((x) => x.textContent)).toEqual(['Deneme sacHM-901 · #901Stok 0', 'Deneme sac kalınHM-902 · #902Stok 0']);
    fireEvent.keyDown(alan, { key: 'Escape' });
    await waitFor(() => expect(liste()).toBeNull());
    fireEvent.change(alan, { target: { value: 'sac ' } });
    await waitFor(() => expect(liste()).not.toBeNull());
    fireEvent.keyDown(alan, { key: 'ArrowDown' });
    expect(within(liste()!).getByRole('option', { selected: true }).textContent).toContain('Deneme sac kalın');
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(await screen.findByText(/Deneme sac kalın · Hammadde · HM-902/)).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });
  it('satın alma kabulünde açık sipariş satırı eklenince malzeme, kalan miktar ve bağ dolar; bağ gövdeye yazılır, kalem kaldırılabilir', async () => {
    const ozet = { ozet: { id: 902, tur: 'sarf', kod: 'SR-002', ad: 'Deneme eldiven', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi;
    const acik = { satirlar: [{ id: 41, siparisNo: 'SA-A', talepNo: 'ST-2026-001', tedarikciAdi: 'Deneme Tedarik', malzemeId: 902, malzemeTur: null, kalemAdi: 'Eldiven', miktar: '20', kalanMiktar: '12', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/902/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/902': () => json(200, { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } }),
      'GET /stok/malzemeler/902/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 2, no: 'MK-000002', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [2] }),
    });
    ac('/stok/mal-kabul');
    expect(await screen.findByText('12 adet')).toBeTruthy();
    // 5502: kalemsiz gönderim istek yollamaz, imleç aramaya gider.
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et (1 eksik)' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Sipariş ya da malzeme ara'));
    expect(screen.getByText('Gönderilmedi: kalem')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    // 4601: siparişten gelen kalemde malzeme aranmaz; ad, kod, sipariş ve kalan yazı olarak durur, sipariş listesi kapanır.
    expect(await screen.findByText('Deneme eldiven')).toBeTruthy();
    expect(await screen.findByText(/SR-002 · Sipariş SA-A/)).toBeTruthy();
    expect(screen.queryByLabelText('Malzeme')).toBeNull();
    expect(screen.queryByRole('table', { name: 'Açık sipariş satırları' })).toBeNull();
    expect((screen.getByLabelText(/Sayılan miktar/) as HTMLInputElement).value).toBe('12');
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar[0]).toMatchObject({ malzemeId: 902, miktar: '22', siparisSatirId: 41 });
    // Kabulden sonra form boşalır, sipariş listesi yeniden açılır.
    expect(await screen.findByRole('table', { name: 'Açık sipariş satırları' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem 1: kaldır' }));
    await waitFor(() => expect(screen.queryByText('Deneme eldiven')).toBeNull());
  });
  it('emirden açılınca eksik malzemeler satıra dolar (hizmet ve eksiği olmayan dolmaz); kabul olağan mal kabul gövdesiyle gider', async () => {
    const ozet = (id: number, ad: string) => ({ ozet: { id, tur: 'sarf', kod: `SR-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const b = (malzemeId: number, eksik: string, hizmet = false) => ({ malzemeId, malzemeAd: null, hizmet, brut: '5', verilen: '0', kalan: '5', mevcut: '0', eksik });
    const tamamlama = {
      emir: { id: 12, emirNo: 'UE-2026-0012', durum: 'bitti', adet: 5, malzemeId: 950, malzemeAd: 'Deneme mil' },
      cikti: { girilen: '0', kalan: '5' }, bilesenler: [b(911, '2.5'), b(912, '0'), b(913, '1', true)], engel: 'Eksik malzeme var; önce eksikleri teslim alın.',
    } satisfies EmirTamamlamaCevabi;
    let okuma = 0;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      // Kayıttan sonraki okuma değişmiş eksik döner (kısmi teslim): satırlar yine de yeniden dolmamalı.
      'GET /stok/uretim-emirleri/12/tamamlama': () => json(200, (okuma += 1) === 1 ? tamamlama : { ...tamamlama, bilesenler: [b(911, '1')] }),
      'GET /stok/malzemeler/911/ozet': () => json(200, ozet(911, 'Deneme kesme yağı')),
      'GET /stok/malzemeler/911': () => json(200, { ...AYRINTI, ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null } }),
      'GET /stok/malzemeler/911/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 4, no: 'MK-000004', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-10T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [4] }),
    });
    ac('/stok/mal-kabul?emir=12');
    expect(await screen.findByText('1 eksik')).toBeTruthy();
    expect(screen.getByText('UE-2026-0012')).toBeTruthy();
    await waitFor(() => expect((screen.getAllByLabelText('Malzeme') as HTMLInputElement[]).map((k) => k.value)).toEqual(['Deneme kesme yağı · SR-911']));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar).toEqual([expect.objectContaining({ malzemeId: 911, miktar: '2.5' })]);
    // Kayıttan sonra önizleme yeniden okunur; eksikler ikinci kez dolmaz, form boş kalır (satın almada kalemsiz, 4601).
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/uretim-emirleri/12/tamamlama').length).toBeGreaterThan(1));
    await waitFor(() => expect(screen.queryAllByLabelText('Malzeme')).toHaveLength(0));
  });
  it('emir parametresi geçersizse önizleme istenmez; önizleme hata verirse görünür', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/uretim-emirleri/7/tamamlama': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Üretim emri bulunamadı.' }),
    });
    ac('/stok/mal-kabul?emir=abc');
    await screen.findByRole('button', { name: /^Kabul et/ });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/acik-siparis-satirlari')).toBe(true));
    expect(istekler.some((i) => i.yol.includes('/tamamlama'))).toBe(false);
    cleanup();
    ac('/stok/mal-kabul?emir=7');
    expect(await screen.findByText('Üretim emri bulunamadı.')).toBeTruthy();
  });
  it('hizmet siparişi seçilince fason dönüşü sorulur: dönen ve giden kart, fason kutusu gövdeye yazılır; malzeme dönmediyse yalnız hizmet teslimi gider', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/905/ozet': () => json(200, ozet(905, 'yarimamul', 'Deneme mil ham')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    expect(await screen.findByRole('button', { name: 'Fasondan malzeme döndü', pressed: true })).toBeTruthy();
    expect((screen.getByLabelText('Dönen malzeme') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Dönen malzeme'), { target: { value: '904' } });
    fireEvent.change(screen.getByLabelText('Giden malzeme *'), { target: { value: '905' } });
    await screen.findAllByRole('option', { name: /FSN-01/ });
    fireEvent.change(screen.getByLabelText(/^Fason kutusu/), { target: { value: '77' } });
    fireEvent.change(screen.getByLabelText('Giden miktar'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    const postlar = () => istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { satirlar: unknown[] }).satirlar[0]);
    await waitFor(() => expect(postlar()).toHaveLength(1));
    expect(postlar()[0]).toMatchObject({ malzemeId: 904, miktar: '18', siparisSatirId: 51, fason: { malzemeId: 905, konumId: 77, miktar: '20' } });

    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Malzeme dönmedi (yalnız hizmet)' }));
    expect(screen.queryByLabelText(/^Fason kutusu/)).toBeNull();
    expect(screen.queryByLabelText(/Konum/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Teslim alınan miktar/), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(postlar()).toHaveLength(2));
    expect(postlar()[1]).toEqual({ malzemeId: 903, miktar: '20', siparisSatirId: 51 });
  });
  it('3990: fason iş emirli hizmet siparişi seçilince fason işi kutu beklemeden emriyle gelir; kutusuz ve işsiz dönüş gönderilmez', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const satir = { id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null } as const;
    let acik: AcikSiparisSatirlariCevabi = { satirlar: [{ ...satir, isEmriId: 5 }] };
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 0, hurda: 0, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: true, donusYolu: 'gkk' as const }] } satisfies FasonIsleriCevabi;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı \(OP 30 statüsünde\)/)).toBeTruthy();
    expect((screen.getByLabelText('Fason işi') as HTMLSelectElement).value).toBe('5');
    expect(screen.queryByLabelText(/^Fason kutusu/)).toBeNull();
    expect(screen.queryByText(/Fason kutusu yok/)).toBeNull();
    expect(istekler.some((i) => i.yol.includes('/stok/fason-isleri') && i.yol.includes('isEmriId=5'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    const govde = (istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: Record<string, unknown>[] }).satirlar[0]!;
    expect(govde).toMatchObject({ malzemeId: 904, miktar: '20', siparisSatirId: 51, fasonIsi: { isEmriId: 5 } });
    expect(govde.fason).toBeUndefined();

    cleanup();
    acik = { satirlar: [{ ...satir, isEmriId: null }] };
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    await screen.findByLabelText(/^Fason kutusu/);
    const kabul = screen.getByRole('button', { name: 'Kabul et' }) as HTMLButtonElement;
    expect(kabul.disabled).toBe(true);
    expect(document.getElementById(kabul.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Fasondan dönüşte fason kutusunu seçin. Giden malzemeyi seçin.');
  });
  it('2426: dış operasyonlardan gelince hizmet siparişi, fason kutusu ve fason işi bir kez dolar; dönen adet firmada kalandır', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 4, hurda: 1, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'gkk' as const }] } satisfies FasonIsleriCevabi;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum: fasonKutusu, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
    });
    ac('/stok/mal-kabul?fasonIsEmri=5&siparisSatiri=51&konum=77');
    expect(await screen.findByTitle('SA-F · Deneme Kaplama · Kaplama')).toBeTruthy();
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı/)).toBeTruthy();
    expect((screen.getByLabelText(/^Fason kutusu/) as HTMLSelectElement).value).toBe('77');
    expect((screen.getByLabelText('Fason işi') as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText(/Dönen adet/) as HTMLInputElement).value).toBe('15');
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar[0]).toMatchObject({ malzemeId: 904, miktar: '15', siparisSatirId: 51, fasonIsi: { isEmriId: 5 } });
  });
  it('3708: kaynağında muayeneli fason işinde karantina konumu sorulmaz, hasarlı adet gövdeye yazılır', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 4, hurda: 1, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'adet-hasar' as const }] } satisfies FasonIsleriCevabi;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum: fasonKutusu, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
    });
    ac('/stok/mal-kabul?fasonIsEmri=5&siparisSatiri=51&konum=77');
    expect(await screen.findByTitle('SA-F · Deneme Kaplama · Kaplama')).toBeTruthy();
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı/)).toBeTruthy();
    expect((screen.getByLabelText(/^Fason kutusu/) as HTMLSelectElement).value).toBe('77');
    expect((screen.getByLabelText('Fason işi') as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText(/Dönen adet/) as HTMLInputElement).value).toBe('15');
    expect(screen.queryByLabelText('Karantina konumu')).toBeNull();
    expect(screen.queryByLabelText(/Doğrudan sonraki firmaya/)).toBeNull();
    expect(screen.queryByText(/GKK ayırır/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Hasarlı adet/), { target: { value: '99' } });
    // Neden hem alanda hem düğmenin yanında yazar.
    expect(await screen.findAllByText('Hasarlı adet kabul edilen adetten büyük olamaz.')).toHaveLength(2);
    expect((screen.getByRole('button', { name: 'Kabul et' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Hasarlı adet/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar[0]).toMatchObject({ malzemeId: 904, miktar: '15', siparisSatirId: 51, fasonIsi: { isEmriId: 5, hasarAdet: 2 } });
  });
  it('4298: yeni kontrol modelli emirde dönüş sonraki firmaya doğrudan sevk edilir; işaret gövdeye yazılır', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 4, hurda: 1, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'adet-hasar' as const, kontrolModeli: 'rota' as const, dogrudanSevkFirmasi: 'Deneme İkinci Firma' }] } satisfies FasonIsleriCevabi;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum: fasonKutusu, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
    });
    ac('/stok/mal-kabul?fasonIsEmri=5&siparisSatiri=51&konum=77');
    expect(await screen.findByTitle('SA-F · Deneme Kaplama · Kaplama')).toBeTruthy();
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı/)).toBeTruthy();
    expect((screen.getByLabelText(/^Fason kutusu/) as HTMLSelectElement).value).toBe('77');
    expect((screen.getByLabelText('Fason işi') as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText(/Dönen adet/) as HTMLInputElement).value).toBe('15');
    expect(screen.queryByLabelText('Karantina konumu')).toBeNull();
    expect(screen.queryByText(/muayene yapıldı/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Doğrudan sonraki firmaya (Deneme İkinci Firma)'));
    expect(screen.getAllByRole('status').some((x) => x.textContent?.includes('Deneme İkinci Firma'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar[0]).toMatchObject({ malzemeId: 904, miktar: '15', siparisSatirId: 51, fasonIsi: { isEmriId: 5, dogrudanSevk: true } });
  });
  // 4477: karantina modelli emirde de "Yalnız adet ve hasar" dönüşü yeni kontrol yoludur; "kaynağında muayene yapıldı" diye anlatılmaz.
  it('4477: karantina modelli emirde adet-hasar dönüşü karantinasız Kabul\'e girer, muayene yapıldı yazmaz', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 4, hurda: 1, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'adet-hasar' as const, kontrolModeli: 'karantina' as const }] } satisfies FasonIsleriCevabi;
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum: fasonKutusu, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
    });
    ac('/stok/mal-kabul?fasonIsEmri=5&siparisSatiri=51&konum=77');
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı/)).toBeTruthy();
    expect(await screen.findByText(/Parça karantinasız Kabul konumuna girer/)).toBeTruthy();
    expect(screen.queryByText(/muayene yapıldı/)).toBeNull();
  });
  it('3708: aktarım yolundaki fason işinde dönüş yerine sonraki firmaya aktarım formu çıkar ve aktarım ucuna yazar', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const fasonKutusu = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const isler = { isler: [{ isEmriId: 5, emirNo: 'UE-2026-001', opNo: 30, adim: 'Kaplama', gonderilen: 20, donen: 4, hurda: 1, donenKart: { malzemeId: 904, kod: 'K-904', ad: 'Deneme mil kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'aktarim' as const, sonrakiFirma: 'Deneme İkinci Firma' }] } satisfies FasonIsleriCevabi;
    const belge = { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [fasonKutusu], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum: fasonKutusu, raf: null, bakiyeler: [], haritaYeri: null, zemin: null }),
      'GET /stok/fason-isleri': () => json(200, isler),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, belge),
      'POST /stok/fason-aktarimi': () => json(200, { aktarimId: 1 }),
    });
    ac('/stok/mal-kabul?fasonIsEmri=5&siparisSatiri=51&konum=77');
    expect(await screen.findByTitle('SA-F · Deneme Kaplama · Kaplama')).toBeTruthy();
    expect(await screen.findByText(/K-904 · Deneme mil kaplamalı/)).toBeTruthy();
    expect((screen.getByLabelText(/^Fason kutusu/) as HTMLSelectElement).value).toBe('77');
    expect((screen.getByLabelText('Fason işi') as HTMLSelectElement).value).toBe('5');
    expect(screen.queryByLabelText(/Dönen adet/)).toBeNull();
    fireEvent.change(await screen.findByLabelText(/Sağlam adet/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/Hurda adet/), { target: { value: '3' } });
    expect(screen.getByText('Deneme İkinci Firma')).toBeTruthy();
    // Aktarım satırı mal kabule girmez: ana Kabul et kapalı ve nedenini söyler; alanda Enter mal kabul değil aktarım onayını açar.
    const kabul = screen.getByRole('button', { name: 'Kabul et' }) as HTMLButtonElement;
    expect(kabul.disabled).toBe(true);
    expect(document.getElementById(kabul.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/Aktarım satırı mal kabule girmez/);
    fireEvent.keyDown(screen.getByLabelText(/Sağlam adet/), { key: 'Enter' });
    expect(await screen.findByText(/12 sağlam, 3 hurda adet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByText(/12 sağlam, 3 hurda adet/)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Aktarımı kaydet' }));
    expect(await screen.findByText(/12 sağlam, 3 hurda adet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/fason-aktarimi')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/fason-aktarimi')!.govde).toEqual({ isEmriId: 5, saglamAdet: 12, hurdaAdet: 3 });
    expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(false);
  });
  it('fason kutusunda giden kartın birden çok partisi varsa giden parti sorulur ve gövdeye yazılır; tek partide sorulmaz', async () => {
    const ozet = (id: number, tur: 'yarimamul' | 'hizmet', ad: string) => ({ ozet: { id, tur, kod: `K-${id}`, ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi);
    const acik = { satirlar: [{ id: 51, siparisNo: 'SA-F', talepNo: 'ST-2026-009', tedarikciAdi: 'Deneme Kaplama', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'Kaplama', miktar: '20', kalanMiktar: '20', birim: 'adet', beklenenTeslim: null }] } satisfies AcikSiparisSatirlariCevabi;
    const konum = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 3, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 } as const;
    const b = (id: number, malzemeId: number, partiId: number, etiket: string, miktar: string) => ({ ...BAKIYE, id, malzemeId, konumId: 77, konumKod: 'FSN-01', partiId, partiEtiketi: etiket, miktar });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { satirlar: [konum], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi),
      'GET /stok/konumlar/77': () => json(200, { konum, raf: null, bakiyeler: [b(1, 905, 7, 'FP-1', '10.000'), b(2, 905, 8, 'FP-2', '4.000'), b(3, 906, 9, 'FP-3', '1.000')], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90 } satisfies KonumAyrintiCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, acik),
      'GET /stok/malzemeler/903/ozet': () => json(200, ozet(903, 'hizmet', 'Deneme kaplama hizmeti')),
      'GET /stok/malzemeler/904/ozet': () => json(200, ozet(904, 'yarimamul', 'Deneme mil kaplamalı')),
      'GET /stok/malzemeler/905/ozet': () => json(200, ozet(905, 'yarimamul', 'Deneme mil ham')),
      'GET /stok/malzemeler/906/ozet': () => json(200, ozet(906, 'yarimamul', 'Deneme pim ham')),
      'GET /stok/malzemeler/904': () => json(200, AYRINTI),
      'GET /stok/malzemeler/904/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 3, no: 'MK-000003', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [] }),
    });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    fireEvent.change(await screen.findByLabelText('Dönen malzeme'), { target: { value: '904' } });
    await screen.findAllByRole('option', { name: /FSN-01/ });
    fireEvent.change(screen.getByLabelText(/^Fason kutusu/), { target: { value: '77' } });
    fireEvent.change(screen.getByLabelText('Giden malzeme *'), { target: { value: '906' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/konumlar/77')).toBe(true));
    expect(screen.queryByLabelText(/Giden parti/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Giden malzeme *'), { target: { value: '905' } });
    const parti = await screen.findByLabelText(/Giden parti/);
    expect(within(parti).getAllByRole('option').map((x) => x.textContent)).toEqual(['Seçin', 'FP-1 · 10', 'FP-2 · 4']);
    fireEvent.change(parti, { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar[0]).toMatchObject({ malzemeId: 904, fason: { malzemeId: 905, konumId: 77, partiId: 8 } });
  });
  it('fason dönüşü belgesi giden malzemeyi ve fason kutusunu gösterir; düzeltme satırı hizmet bağı, giden kart ve kutuyla yeniden kurar', async () => {
    const belge = { id: 4, no: 'MK-000004', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 2, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    const ayrinti = { belge, satirlar: [
      { sira: 1, malzemeId: 904, malzemeAd: 'Deneme mil kaplamalı', sayilanMiktar: '18.000', partiId: 12, partiEtiketi: 'KP-1', partiBelgeleri: [{ id: 70, ad: 'Sertifika S-1 (HM-001)', tur: 'sertifika', harf: 'A', revKodu: '02' }], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: 51,
        fason: { malzemeId: 905, malzemeAd: 'Deneme mil ham', miktar: '20.000', konumId: 77, konumKod: 'FSN-01', hareketId: 32, hizmetMalzemeId: 903 }, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false },
      { sira: 2, malzemeId: 906, malzemeAd: 'Deneme kalibrasyon', sayilanMiktar: '1.000', partiId: null, partiEtiketi: null, partiBelgeleri: [], konumKod: null, hedefKonum: null, hareketId: null, siparisSatirId: 52,
        fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false },
    ] } satisfies MalKabulAyrintiCevabi;
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/mal-kabuller/4': () => json(200, ayrinti),
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'POST /stok/mal-kabuller/4/duzelt': () => json(200, { belge: { ...belge, id: 5, no: 'MK-000005', duzeltilenId: 4 }, hareketIdler: [] }),
    });
    ac('/stok/mal-kabul/4');
    expect(await screen.findByText('Giden Deneme mil ham × 20 (FSN-01)')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Fasondan dönüş' })).toBeTruthy();
    expect(screen.getByText('Hizmet: stoğa girmez')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sertifika S-1 (HM-001) (Rev 02)' }).getAttribute('href')).toBe('/api/stok/partiler/12/belgeler/70');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    const g = istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] };
    expect(g.satirlar[0]).toMatchObject({ malzemeId: 904, miktar: '18', siparisSatirId: 51, fason: { malzemeId: 905, konumId: 77, miktar: '20' } });
    expect(g.satirlar[1]).toEqual({ malzemeId: 906, miktar: '1', siparisSatirId: 52 });
  });
  it('giriş işlemi olmayan kişi formu görmez, belge listesini görür', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/mal-kabul-satirlari': () => json(200, bosListe), 'GET /stok/konumlar': () => json(200, bosListe) });
    ac('/stok/mal-kabul');
    expect(await screen.findByText('Henüz mal kabul yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kabul et' })).toBeNull();
  });
});

describe('Raf matrisi', () => {
  it('katları üstten alta, bölmeleri soldan sağa dizer; dolu göz malzeme ve miktar gösterir', async () => {
    const raf = { id: 1, depoId: 1, kod: 'A', tur: 'palet', numaralama: 'sirali', ilkBolme: 1, bolmeSayisi: 2, katSayisi: 2, bolmeGenislikM: '2.70', derinlikM: '1.10', katAraligiM: '1.50', aktif: true, doluGoz: 1, toplamGoz: 4, surum: 1 } as const;
    const g = (konumId: number, bolmeNo: number, katNo: number, dolu = false) => ({ konumId, kod: `A-0${bolmeNo}-0${katNo}`, bolmeNo, katNo, aktif: true, satirSayisi: dolu ? 2 : 0, ilkMalzemeAd: dolu ? 'Deneme sac' : null, ilkMiktar: dolu ? '3.000' : null, sonSayim: null, ambalajlar: dolu ? [{ tur: 'palet' as const, olcu: 'eur1', adet: 2 }] : [] });
    sunucuKur(OKUYUCU, {
      'GET /stok/raflar': () => json(200, { satirlar: [raf], toplam: 1, sayfa: 1, sayfaBoyu: 200 } satisfies RaflarCevabi),
      'GET /stok/raflar/1': () => json(200, { raf, gozler: [g(1, 1, 2), g(2, 2, 2), g(3, 1, 1, true), g(4, 2, 1)] } satisfies RafMatrisiCevabi),
    });
    ac('/stok/raflar/1');
    expect(await screen.findByRole('button', { name: /Palet rafı · 2×2/ })).toBeTruthy();
    const satirlar = await screen.findAllByRole('row');
    expect(within(satirlar[1]!).getByText('Kat 2')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('Kat 1')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('Deneme sac')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('3 · +1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Doluluk' }));
    expect(screen.getByText('%66')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Sayım yaşı' }));
    expect(screen.getByText('Sayılmadı')).toBeTruthy();
  });
});

describe('Hareketler', () => {
  const H = {
    id: 5, zaman: '2026-10-07T10:00:00+03:00', tur: 'cikis', malzemeId: 901, malzemeAd: 'Deneme sac', partiId: null, partiEtiketi: null, kaynakKonumKod: 'KABUL',
    hedefKonumKod: null, miktar: '2.000', onayliEksi: true, girisKaynagi: null, cikisNedeni: 'sevk', uretimEmriId: null, geriAlinanId: null, geriAlindi: false, fisId: 4, fisNo: 'TF-000004', kisiAd: 'Deneme Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null,
  } as const;
  it('onaylı eksiyi işaretler; geri al düğmesi yalnız geri alma işlemiyle; süzgeçsiz listede toplam yoksa sayfalama uydurmaz', async () => {
    sunucuKur(MUDUR, { 'GET /stok/hareketler': () => json(200, { satirlar: [H], toplam: null, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    expect(await screen.findByText('Onaylı eksi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Geri al' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'TF-000004' })).toBeTruthy();
    const tablo = screen.getByRole('table', { name: 'Yapılan depo işleri' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    // 4600: satırın ne iş olduğu ilk ve sabit sütunda; belge, lot ve etiket aynı satırda; geri al sağda sabit.
    expect(within(tablo).getByRole('columnheader', { name: 'İş' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(screen.getByRole('button', { name: 'Geri al' }).closest('td')?.classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(['İş', 'Saat', 'Belge', 'Malzeme', 'Miktar', 'Nereden → nereye', 'Lot', 'Kim', 'Not', 'Etiket', 'İşlem']);
  });
  it('emre bağlı hareket notunda emir numarasını yazar; numara yoksa kimliği yedek gösterir', async () => {
    const numarali = { ...H, id: 8, cikisNedeni: 'uretime_sarf', uretimEmriId: 41, emirNo: 'UE-0041' } as const;
    const numarasiz = { ...H, id: 9, cikisNedeni: 'uretime_sarf', uretimEmriId: 42, emirNo: null } as const;
    sunucuKur(MUDUR, { 'GET /stok/hareketler': () => json(200, { satirlar: [numarali, numarasiz], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    expect(await screen.findByText(/Emir UE-0041/)).toBeTruthy();
    expect(screen.getByText(/Emir #42/)).toBeTruthy();
    expect(screen.queryByText(/Emir #41/)).toBeNull();
  });
  it('1388 a: akışın yazdığı harekette geri al düğmesi yok; hareket fişi no ile fişin hareketlerine gider', async () => {
    const otomatik = { ...H, id: 10, onayliEksi: false, fisId: null, fisNo: null, hareketFisiId: 3, hareketFisiNo: 'HF-000003', otomatik: true } as const;
    sunucuKur(MUDUR, { 'GET /stok/hareketler': () => json(200, { satirlar: [otomatik], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    const baglanti = await screen.findByRole('link', { name: 'HF-000003' });
    expect(baglanti.getAttribute('href')).toBe('/stok?bolum=yapilanlar&metin=HF-000003');
    expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull();
  });
  it('geri alma işlemi olmayan kişi düğmeyi görmez', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/hareketler': () => json(200, { satirlar: [H], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    expect(await screen.findByText('Deneme sac')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull();
  });
  it('işaret yönden çıkar: sayım fazlasının geri alınması eksi, çıkışın geri alınması artı görünür', async () => {
    const fazlaGeri = { ...H, id: 6, tur: 'geri_alma', kaynakKonumKod: 'A-01-1', hedefKonumKod: null, miktar: '1.000', onayliEksi: false, cikisNedeni: null, geriAlinanId: 3, fisId: null, fisNo: null } as const;
    const cikisGeri = { ...fazlaGeri, id: 7, kaynakKonumKod: null, hedefKonumKod: 'KABUL', miktar: '4.000', geriAlinanId: 5 } as const;
    sunucuKur(MUDUR, { 'GET /stok/hareketler': () => json(200, { satirlar: [fazlaGeri, cikisGeri], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    expect(await screen.findByText('−1')).toBeTruthy();
    expect(screen.getByText('+4')).toBeTruthy();
  });
  it('statü sütunu değişimi kaynak → hedef gösterir; statü adı okunamazsa kimlikle gösterir', async () => {
    const degisim = { ...H, id: 8, tur: 'transfer', kaynakKonumKod: 'A-01-02', hedefKonumKod: 'A-01-02', onayliEksi: false, cikisNedeni: null, kaynakStatuId: null, hedefStatuId: 7 } as const;
    sunucuKur(MUDUR, { 'GET /stok/hareketler': () => json(200, { satirlar: [degisim], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
    ac('/stok/hareketler');
    expect(await screen.findByText('Serbest → Statü #7')).toBeTruthy();
  });
});

describe('Okut adresi (soru 90 a)', () => {
  it('panel yetkisi olmayan okuyucuya okutmanın panelde olduğunu söyler', async () => {
    sunucuKur(OKUYUCU, {});
    ac('/stok/okut');
    expect(await screen.findByText(/Okutma, üst çubuktaki Okut panelindedir/)).toBeTruthy();
  });
});

describe('Taşı', () => {
  const SATIR_S = { id: 7, malzemeId: 901, malzemeAd: 'Eldiven', malzemeKod: 'SR-001', kaynakKonumId: null, kaynakKonumKod: null, partiId: null, partiEtiketi: null, miktar: '5', mevcut: '3', eklenme: '2026-10-07T10:00:00+03:00' };
  const FIS = { id: 12, no: 'TF-000012', zaman: '2026-10-07T10:00:00+03:00', hedefKonumId: 9, hedefKonumKod: 'D-C4', cikisNedeni: null, uretimEmriId: null, aciklama: null, kisiAd: 'Deneme', satirSayisi: 1 };
  it('3921-6: istek hedefli satırın Nereye ipucu Teslim et yolunu söyler; hedefsiz satırda varsayılan ipucu', async () => {
    const hedefli = { ...SATIR_S, id: 8, malzemeAd: 'Çubuk', hedef: { konumId: 21, kod: 'IST-2', ad: 'Örnek Torna 2', istasyonId: 2 } };
    sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR_S, hedefli] }),
      'GET /stok/fisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 8 }),
    });
    ac('/stok/sepet');
    expect(await screen.findByText("Hedef: Örnek Torna 2 · Sepetim'den Teslim et")).toBeTruthy();
    expect(screen.getAllByText('Konum kodunu ya da adını yazın; okutabilirsiniz.').length).toBeGreaterThan(0);
  });
  it('yetersiz satırı işaretler; hepsi için seçilen yere taşırken onay ister, onayla yeniden gönderir ve fişe gider', async () => {
    let n = 0;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR_S] }),
      'GET /stok/fisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 8 }),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 9, kod: 'D-C4', ad: null, satirSayisi: 0 }, { tur: 'konum', konumId: 10, kod: 'D-C5', ad: 'Hat 2', satirSayisi: 0 }] }),
      'POST /stok/sepet/teslim-et': () => (n++ === 0
        ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '3' } })
        : json(200, { fis: FIS, fisler: [FIS] })),
      'GET /stok/fisler/12': () => json(200, { fis: { ...FIS, satirSayisi: 0 }, hareketler: [] }),
    });
    ac('/stok/sepet');
    expect(await screen.findByText('Yetersiz stok')).toBeTruthy();
    const tasi = screen.getByRole('button', { name: 'Hepsini taşı' }) as HTMLButtonElement;
    expect(tasi.disabled).toBe(true);
    await konumSec(document.body, 'Hepsi nereye', 'D-C', 'D-C4');
    await waitFor(() => expect(tasi.disabled).toBe(false));
    fireEvent.click(tasi);
    const onay = await screen.findByRole('dialog', { name: 'Yetersiz stok' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Yine de yaz' }));
    expect(await screen.findByText('Teslim fişi TF-000012')).toBeTruthy();
    const teslimler = istekler.filter((i) => i.yol === '/stok/sepet/teslim-et');
    expect(teslimler).toHaveLength(2);
    expect(teslimler[1]!.govde).toMatchObject({ hedefKonumId: 9, satirHedefleri: [], eksiOnay: true });
    expect(screen.getByRole('img', { name: 'QR: FIS:TF-000012' })).toBeTruthy();
  });
  it('fiş üretim emrini numarasıyla yazar; numara yoksa kimlikle (borç #419)', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/fisler/12': () => json(200, { fis: { ...FIS, uretimEmriId: 41, emirNo: 'UE-0041', satirSayisi: 0 }, hareketler: [] }),
      'GET /stok/fisler/13': () => json(200, { fis: { ...FIS, id: 13, no: 'TF-000013', uretimEmriId: 42, emirNo: null, satirSayisi: 0 }, hareketler: [] }),
    });
    ac('/stok/fisler/12');
    expect(await screen.findByText('UE-0041')).toBeTruthy();
    cleanup();
    ac('/stok/fisler/13');
    expect(await screen.findByText('#42')).toBeTruthy();
  });
  it('5459: sepetten "Müşteriye iade" yalnız bütün satırlar müşterinin malıysa seçilir; "Diğer" nedeniyle ve notla birlikte yazılır', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR_S] }),
      'GET /stok/musteri-mallari': () => json(200, { mallar: [{ malzemeId: 901, musteri: 'ORN Müşteri' }], partiler: [] }),
      'POST /stok/sepet/stoktan-dus': () => json(200, { fis: { id: 5 }, satirlar: [] }),
    });
    ac('/stok/sepet');
    fireEvent.click(await screen.findByRole('button', { name: 'Stoktan düş' }));
    const p = await screen.findByRole('dialog', { name: 'Stoktan düş' });
    fireEvent.change(await within(p).findByLabelText(/^Çıkış nedeni/), { target: { value: MUSTERIYE_IADE } });
    fireEvent.change(within(p).getByLabelText(/^Not/), { target: { value: 'ORN irsaliye 12' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Stoktan düş' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/stoktan-dus')?.govde).toEqual({ aciklama: 'Müşteriye iade · ORN irsaliye 12', cikisNedeni: 'diger' }));
    cleanup();
    sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR_S, { ...SATIR_S, id: 8, malzemeId: 902, malzemeAd: 'Kesme yağı' }] }),
      'GET /stok/musteri-mallari': () => json(200, { mallar: [{ malzemeId: 901, musteri: 'ORN Müşteri' }], partiler: [] }),
    });
    ac('/stok/sepet');
    expect(await screen.findAllByText('Müşterinin malı: ORN Müşteri')).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Stoktan düş' }));
    expect(within(await screen.findByRole('dialog', { name: 'Stoktan düş' })).queryByRole('option', { name: 'Müşteriye iade' })).toBeNull();
  });
  it('satıra seçilen yer hepsi için seçilenin önüne geçer; iki yere taşıyınca ekranda kalır', async () => {
    const IKINCI = { ...SATIR_S, id: 8, malzemeId: 902, malzemeAd: 'Kesme yağı', miktar: '1' };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [SATIR_S, IKINCI] }),
      'GET /stok/fisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 8 }),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 9, kod: 'D-C4', ad: null, satirSayisi: 0 }, { tur: 'konum', konumId: 10, kod: 'D-C5', ad: 'Hat 2', satirSayisi: 0 }] }),
      'POST /stok/sepet/teslim-et': () => json(200, { fis: FIS, fisler: [FIS, { ...FIS, id: 13, no: 'TF-000013', hedefKonumId: 10, hedefKonumKod: 'D-C5' }] }),
    });
    ac('/stok/sepet');
    expect(await screen.findByText('Kesme yağı')).toBeTruthy();
    await konumSec(document.body, 'Nereye Kesme yağı', 'D-C', 'D-C5 · Hat 2');
    const tasi = screen.getByRole('button', { name: 'Hepsini taşı' }) as HTMLButtonElement;
    expect(tasi.disabled).toBe(true);
    expect(screen.getByText(/1 satırın yeri seçilmedi/)).toBeTruthy();
    await konumSec(document.body, 'Hepsi nereye', 'D-C', 'D-C4');
    fireEvent.click(tasi);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sepet/teslim-et')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/sepet/teslim-et')!.govde).toEqual({ hedefKonumId: 9, satirHedefleri: [{ satirId: 8, hedefKonumId: 10 }], aciklama: '' });
    expect(await screen.findByText('Taşındı; fiş yazıldı.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Transfer' })).toBeTruthy();
  });
});

describe('Hazırlık listesi', () => {
  const T = {
    toplama: { id: 3, no: 'TL-000003', ad: 'Sipariş 7781', durum: 'topluyor', acilis: '2026-10-07T10:00:00+03:00', kapanis: null, kisiAd: 'Deneme', kapatanKisiAd: null, adimSayisi: 2, toplanan: 0, eksikVar: true, surum: 1 },
    kalemler: [{ malzemeId: 901, malzemeAd: 'Eldiven', istenen: '5', eksik: '1' }],
    adimlar: [
      { id: 11, sira: 1, malzemeId: 901, malzemeAd: 'Eldiven', konumId: 3, konumKod: 'A-01-02', partiId: null, partiEtiketi: 'LT-000041', miktar: '2', toplandi: false, hareketId: null, toplanan: null },
      { id: 12, sira: 2, malzemeId: 901, malzemeAd: 'Eldiven', konumId: 4, konumKod: 'A-02-01', partiId: null, partiEtiketi: null, miktar: '2', toplandi: false, hareketId: null, toplanan: null },
    ],
    hedef: { konumId: 20, kod: 'IST-4', ad: 'Torna 1', istasyonId: 4 },
    istekler: [{ id: 31, no: 'MI-000031', malzemeId: 901, miktar: '5', karsilanan: null, durum: 'hazirlaniyor' }],
  } as const;
  it('Toplama adımları tek satırlı kayan tablo: Malzeme ve Parti kesilir, tamamı ipucunda', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/toplamalar/3': () => json(200, T) });
    ac('/stok/hazirlik/3');
    const tablo = await screen.findByRole('table', { name: 'Toplama adımları' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    const hucreler = within(within(tablo).getAllByRole('row')[1]!).getAllByRole('cell');
    expect(hucreler[2]!.querySelector('.tc-tablo-kes')?.getAttribute('title')).toBe('Eldiven');
    expect(hucreler[3]!.querySelector('.tc-tablo-kes')?.getAttribute('title')).toBe('LT-000041');
  });
  it('sıradaki adımı büyük gösterir, eksiği ve teslim yerini söyler; Toplandı sürümle gönderilir', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/toplamalar/3': () => json(200, T), 'POST /stok/toplamalar/3/adimlar/11/topla': () => json(200, T) });
    ac('/stok/hazirlik/3');
    expect(await screen.findByText('Sıradaki adım 1')).toBeTruthy();
    expect(screen.getByText(/Eldiven 1 eksik/)).toBeTruthy();
    expect(screen.getByText('IST-4 · Torna 1')).toBeTruthy();
    expect(screen.getByText('MI-000031')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Toplandı' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/toplamalar/3/adimlar/11/topla')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/toplamalar/3/adimlar/11/topla')!.govde).toEqual({ surum: 1 });
  });
  // 1907 a: okutma isteğe bağlıdır; okutulan göz ve lot denetlenir. Lot etiketi `LOT:` önekiyle gelir ve stok çözümüyle partiye çevrilir.
  const lotCozumu = (partiId: number, lotNo: string, malzemeId = 901) => ({ tur: 'lot', parti: { id: partiId, lotNo, etiket: lotNo }, ozet: { id: malzemeId, tur: 'sarf', kod: 'SR-001', ad: 'Eldiven', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' }, toplam: '2', bakiyeler: [] });
  const lotYolu = (kod: string) => `GET /stok/kod-coz?kod=${encodeURIComponent(kod)}`;
  const lotlar = {
    [lotYolu('LOT:LT-000041')]: () => json(200, lotCozumu(4, 'LT-000041')),
    [lotYolu('LOT:LT-000042')]: () => json(200, lotCozumu(5, 'LT-000042')),
    [lotYolu('LOT:LT-000077')]: () => json(200, lotCozumu(7, 'LT-000077', 902)),
  };
  const okut = (kod: string) => {
    fireEvent.change(screen.getByLabelText('Kod'), { target: { value: kod } });
    fireEvent.submit(screen.getByLabelText('Kod').closest('form')!);
  };
  it('azı kısmi toplamadır ve miktarla gider; okutulan göz eşleşmezse toplanmaz, doğru göz ve lot etiketi (LOT: önekli) toplatır', async () => {
    const LOTLU = { ...T, adimlar: [{ ...T.adimlar[0], partiId: 4 }, T.adimlar[1]] };
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/toplamalar/3': () => json(200, LOTLU), ...lotlar, 'POST /stok/toplamalar/3/adimlar/11/topla': () => json(200, LOTLU) });
    ac('/stok/hazirlik/3');
    const dugme = await screen.findByRole('button', { name: 'Toplandı' }) as HTMLButtonElement;
    const denetim = screen.getByRole('status', { name: 'Okutma denetimi' });
    expect(denetim.textContent).toContain('Göz: okutulmadı');
    okut('LOC:A-09-09');
    expect(screen.getByText(/eşleşmiyor/)).toBeTruthy();
    expect(denetim.textContent).toContain('A-09-09 okutuldu, beklenen A-01-02');
    expect(dugme.disabled).toBe(true);
    okut('loc:a-01-02');
    expect(denetim.textContent).toContain('Göz: A-01-02 doğru');
    expect(dugme.disabled).toBe(false);
    okut('LOT:LT-000041');
    await waitFor(() => expect(denetim.textContent).toContain('Lot: LT-000041 doğru'));
    expect(dugme.disabled).toBe(false);
    expect([...screen.getByRole('list', { name: 'Son okutmalar' }).querySelectorAll('li')].map((l) => l.getAttribute('data-ton'))).toEqual(['tamam', 'tamam', 'hata']);
    fireEvent.change(screen.getByLabelText(/Alınan miktar/), { target: { value: '1,5' } });
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/toplamalar/3/adimlar/11/topla')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/toplamalar/3/adimlar/11/topla')!.govde).toEqual({ surum: 1, miktar: '1.5' });
  });
  it('aynı malzemenin başka lotu ve başka malzemenin lotu toplatmaz; malzeme etiketi lotu denetlemez, uyarır', async () => {
    const LOTLU = { ...T, adimlar: [{ ...T.adimlar[0], partiId: 4 }, T.adimlar[1]] };
    sunucuKur(DEPOCU, { 'GET /stok/toplamalar/3': () => json(200, LOTLU), ...lotlar });
    ac('/stok/hazirlik/3');
    const dugme = await screen.findByRole('button', { name: 'Toplandı' }) as HTMLButtonElement;
    const denetim = screen.getByRole('status', { name: 'Okutma denetimi' });
    okut('LOT:LT-000042');
    await waitFor(() => expect(denetim.textContent).toContain('Aynı malzeme, başka lot: LT-000042'));
    expect(dugme.disabled).toBe(true);
    okut('LOT:LT-000077');
    await waitFor(() => expect(denetim.textContent).toContain('LT-000077 başka malzemenin; beklenen Eldiven'));
    expect(dugme.disabled).toBe(true);
    okut('MLZ:901');
    expect(denetim.textContent).toContain('Malzeme doğru, lot denetlenmedi');
    expect(dugme.disabled).toBe(false);
  });
  it('eski sipariş toplama adresi hazırlığa yönlenir', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/toplamalar/3': () => json(200, T) });
    ac('/stok/toplama/3');
    expect(await screen.findByRole('heading', { name: 'Toplama listesi TL-000003' })).toBeTruthy();
  });
});

// Depo sayfası haritanın depo görünümünü yalnız stok deposu bölümleriyle gösterir (kart #1304).
const harRaf = (id: number, kod: string) => ({ id, kod, ad: `${kod} rafı`, tur: 'palet' as const, bolmeSayisi: 2, katSayisi: 2, gozSayisi: 1, bolmeGenisligi: '2.70', derinlik: '1.10', yukseklik: '4.00', x: '5.00', z: '5.00', donus: '0.0', aktif: true, genislik: '5.40', hucre: 'A1', katYukseklikleri: null, gozGenisligi: null, gozDerinligi: null });
const harBolum = (id: number, kod: string, raflar: ReturnType<typeof harRaf>[]) => ({
  salon: { id, kod, ad: `${kod} bölümü`, genislik: '20.00', derinlik: '10.00', hucreBoyu: '5.00', surum: 1, fabrika: { x: '0.00', z: '0.00', donus: '0.0' }, giris: null, kaydeden: null, kaydedildi: null, sutunlar: ['A'], satirlar: ['1'] },
  istasyonYerleri: [], makineYerleri: [], raflar, alanlar: [], duvarlar: [], gecisler: [],
});
const HARITA_OZETI = (depo: boolean) => ({ bolum: depo ? 1 : 0, goz: 0, alan: 0, eslenmemis: 0, bagsizKonumlar: [], bolumler: [{ salonId: 1, kod: 'URT', gozSayisi: 0, depoKod: null }, { salonId: 2, kod: 'DEP', gozSayisi: 4, depoKod: depo ? 'DEP' : null }] });
const FABRIKA = { bolumler: [harBolum(1, 'URT', [harRaf(10, 'U1')]), harBolum(2, 'DEP', [harRaf(20, 'D1')])] };
describe('Depo', () => {
  const haritaYollari = (depo = true) => ({
    'GET /stok/harita-ozeti': () => json(200, HARITA_OZETI(depo)),
    'GET /atolye/fabrika': () => json(200, FABRIKA),
    'GET /atolye/goz-kalemleri': () => json(200, { kalemler: [] }),
    'GET /atolye/raflar/20/gozler': () => json(200, { raf: { id: 20, kod: 'D1', ad: 'D1 rafı', aktif: true }, satirlar: [{ id: 200, adres: 'D1-01-1-1', bolme: 1, kat: 1, goz: 1 }], toplam: 4, sayfaBoyu: 200 }),
    'GET /atolye/kalem-gorunumleri': () => json(200, { kalemler: [] }),
    'POST /stok/depo-goz-kalemleri/yaz': () => json(200, { id: 1, gozId: 200, adres: 'D1-01-1-1' }),
  });
  it('haritadaki depo bölümünün raflarını gösterir; depo olmayan bölümün rafı görünmez, okuyan düzenleyemez', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.atolye'] }, haritaYollari());
    ac('/stok/depo?bolum=harita');
    const raf = await screen.findByRole('button', { name: /^Raf D1, D1 rafı, / });
    expect(screen.queryByRole('button', { name: /U1/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Raf ekle ve düzenle' })).toBeNull();
    fireEvent.click(raf);
    expect(await screen.findByRole('group', { name: 'D1 bölme 1 önden' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Raf ekle ve düzenle' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/atolye/goz-kalemleri?salonId=2')).toBe(true);
  });
  it('DEP-61 depo gözünün içi Stok\'tan salt okunur gelir (3012 a); elle kalem koyma yok, yazma ucu çağrılmaz', async () => {
    const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sayfa.atolye'] }, {
      ...haritaYollari(),
      'GET /stok/goz-stoklari': () => json(200, { gozler: [{ gozId: 200, konumId: 55, kalemSayisi: 1, ilkMalzemeAd: 'Deneme çubuk' }] }),
      'GET /stok/konumlar/55': () => json(200, { bakiyeler: [{ id: 9, malzemeId: 4, malzemeAd: 'Deneme çubuk', konumId: 55, konumKod: 'D1-01-1-1', partiId: 1, partiEtiketi: 'LT-000001 · S1', miktar: '12.000', ilkGiris: '2026-11-01T08:00:00.000Z', ambalaj: null, statuId: null, kaliteDurumu: 'serbest', sonKullanma: null, konumaGelis: null }] }),
      'GET /stok/malzemeler/4': () => json(200, { id: 4, birim: 'kg' }),
    });
    ac('/stok/depo?bolum=harita&raf=20');
    expect(await screen.findByRole('button', { name: 'Raf ekle ve düzenle' })).toBeTruthy();
    const cephe = await screen.findByRole('group', { name: 'D1 bölme 1 önden' });
    fireEvent.click(await within(cephe).findByRole('button', { name: 'Kat 1 göz 1: stokta 1 kalem' }));
    const panel = await screen.findByRole('region', { name: 'Göz D1-01-1-1' });
    const liste = await within(panel).findByRole('region', { name: 'Stoktaki malzemeler' });
    expect(within(liste).getByText('Deneme çubuk')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Kalem koy' })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST' && /goz-kalemleri\/yaz$/.test(i.yol))).toBe(false);
  });
  it('DEP-61 depo kipinde düzenleyici yalnız raf ekler ve yalnız rafları stok ucuna gönderir', async () => {
    const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sayfa.atolye'] }, {
      ...haritaYollari(),
      'POST /stok/depo-bolumleri/2/raflari-kaydet': () => json(200, { ...FABRIKA.bolumler[1], uyarilar: [], koduDegisenler: [] }),
    });
    ac('/stok/depo?bolum=harita');
    fireEvent.click(await screen.findByRole('button', { name: 'Raf ekle ve düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    expect(within(pencere).queryByRole('button', { name: 'Kroki' })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ekle' }));
    const palet = within(pencere).getByRole('complementary', { name: 'Öğe ekle' });
    expect(within(palet).queryByRole('button', { name: /Duvar/ })).toBeNull();
    fireEvent.click(within(palet).getByRole('button', { name: /Konsol raf/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/depo-bolumleri/2/raflari-kaydet')).toBe(true));
    const govde = istekler.find((i) => i.yol === '/stok/depo-bolumleri/2/raflari-kaydet')!.govde as { surum: number; raflar: { kod: string }[] };
    expect(Object.keys(govde).sort()).toEqual(['raflar', 'surum']);
    expect(govde.raflar.map((r) => r.kod)).toContain('D1');
    expect(govde.raflar).toHaveLength(2);
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol.startsWith('/atolye/'))).toBe(false);
  });
  // 3135 a, 4604: Depo'dan raf kaydı stok konumlarını aynı işlemde eşler; kodu değişen konumlar kayıt cevabında gelir, pencere hemen
  // açılır, stoklu göz ayrıca söylenir. Ekran ayrıca eşleme isteği atmaz.
  async function depoRafiKaydet(islemler: Islem[], koduDegisenler: unknown[]) {
    const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sayfa.atolye', ...islemler] }, {
      ...haritaYollari(),
      'POST /stok/depo-bolumleri/2/raflari-kaydet': () => json(200, { ...FABRIKA.bolumler[1], uyarilar: [], koduDegisenler }),
    });
    ac('/stok/depo?bolum=harita');
    fireEvent.click(await screen.findByRole('button', { name: 'Raf ekle ve düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(within(pencere).getByRole('complementary', { name: 'Öğe ekle' })).getByRole('button', { name: /Konsol raf/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/depo-bolumleri/2/raflari-kaydet')).toBe(true));
    return istekler;
  }
  const degisen = (konumId: number, satirSayisi: number) =>
    ({ konumId, eskiKod: `ORN-R1-01-1-${konumId}`, yeniKod: `ORN-R5-01-1-${konumId}`, satirSayisi });
  it('3135 a Depo raf kaydından sonra kodu değişen konum varsa pencere açılır; Etiket Merkezi olan basar', async () => {
    const istekler = await depoRafiKaydet(['sayfa.etiket-merkezi'], [degisen(7, 3), degisen(8, 0)]);
    const p = await screen.findByRole('dialog', { name: 'Konum kodu değişti' });
    expect(within(p).getByText(/2 konumun kodu değişti; eski etiketler artık okunmaz/)).toBeTruthy();
    expect(within(p).getByText(/Bunlardan 1 konumda stok var; stok yerinde kalır, yalnız etiket değişir/)).toBeTruthy();
    expect(within(p).getAllByLabelText('Stoklu')).toHaveLength(1);
    expect(within(p).getByRole('link', { name: /Etiketleri bas/ }).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=7,8');
    expect(istekler.some((i) => i.yol === '/stok/konumlar/haritadan-esle')).toBe(false);
  });
  it('3135 a Depo raf kaydında kod değişmediyse pencere açılmaz; Etiket Merkezi olmayan listeyi kopyalar', async () => {
    await depoRafiKaydet([], []);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Konum kodu değişti' })).toBeNull();
    cleanup();
    await depoRafiKaydet([], [degisen(7, 0)]);
    const p = await screen.findByRole('dialog', { name: 'Konum kodu değişti' });
    expect(within(p).queryByRole('link', { name: /Etiketleri bas/ })).toBeNull();
    expect(within(p).getByRole('button', { name: 'Listeyi kopyala' })).toBeTruthy();
    expect(within(p).queryByText(/konumda stok var/)).toBeNull();
  });
  it('depo bölümü yoksa söyler ve tanım yetkilisini Sistem Ayarları > Stok\'a gönderir', async () => {
    sunucuKur(MUDUR, { 'GET /stok/harita-ozeti': () => json(200, HARITA_OZETI(false)) });
    ac('/stok/depo?bolum=harita');
    expect(await screen.findByText(/stok deposu yapılmış bölüm yok/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /depo yap/ }).getAttribute('href')).toBe('/ayarlar?bolum=stok&konu=raf');
  });
});

// 4604: eski stok yerleşim düzenleyicisi (Raflar sekmesinin penceresi) kalktı; raf Fabrika Haritası'nda çizilir (pencereye-tasinan.test).
describe('Fabrika Haritası bağı (#686)', () => {
  it("4604: Sistem Ayarları'nda eksik konumlar tamamlanır, eşlenemeyen yer bildirilir; Konumlar'da eşleme düğmesi yok", async () => {
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/harita-ozeti': () => json(200, { bolum: 1, goz: 6, alan: 0, eslenmemis: 1, bagsizKonumlar: [], bolumler: [] }),
      'GET /stok/depolar': () => json(200, { depolar: [] }),
      'POST /stok/konumlar/haritadan-esle': () => json(200, { eklenen: 2, guncellenen: 0, kapatilan: 0, atlanan: ['A1-01-1-1'], koduDegisenler: [] }),
    });
    acEkran(<Ayarlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Eksik konumları tamamla/ }));
    expect(await screen.findByText(/Eşlenemeyen yer: A1-01-1-1/)).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/konumlar/haritadan-esle')).toHaveLength(1);
    expect(await screen.findByText('Kodu değişen konum yok.')).toBeTruthy();
    cleanup();
    sunucuKur(MUDUR, { 'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 200 }) });
    ac('/stok/konumlar');
    await screen.findByLabelText('Konum ara');
    expect(screen.queryByRole('button', { name: /Haritadan eşle|Eksik konumları tamamla/ })).toBeNull();
  });
  it("94 a, 1288: tamamlamada kodu değişen konum varsa uyarı çıkar; Etiket Merkezi'ni açamayan basamaz, Etiket Merkezi sayfası olan açar", async () => {
    const yollar = {
      'GET /stok/harita-ozeti': () => json(200, { bolum: 1, goz: 6, alan: 0, eslenmemis: 2, bagsizKonumlar: [], bolumler: [] }),
      'GET /stok/depolar': () => json(200, { depolar: [] }),
      'POST /stok/konumlar/haritadan-esle': () => json(200, { eklenen: 0, guncellenen: 2, kapatilan: 0, atlanan: [], koduDegisenler: [
        { konumId: 7, eskiKod: 'H1-01-1-1', yeniKod: 'H2-01-1-1', tur: 'raf_gozu', ad: null, bolmeNo: 1, katNo: 1, satirSayisi: 0 },
        { konumId: 8, eskiKod: 'H1-02-1-1', yeniKod: 'H2-02-1-1', tur: 'raf_gozu', ad: null, bolmeNo: 2, katNo: 1, satirSayisi: 0 },
      ] }),
    };
    sunucuKur(MUDUR, yollar);
    acEkran(<Ayarlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Eksik konumları tamamla/ }));
    expect(await screen.findByText(/2 konumun kodu değişti; eski etiketler artık okunmaz/)).toBeTruthy();
    expect(screen.getByText('H2-01-1-1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Etiketleri bas/ })).toBeNull();
    expect(screen.getByText(/Etiketler Etiket Merkezi'nden basılır/)).toBeTruthy();
    cleanup();
    sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sayfa.etiket-merkezi'] }, yollar);
    acEkran(<Ayarlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Eksik konumları tamamla/ }));
    const bas = await screen.findByRole('link', { name: /Etiketleri bas/ });
    expect(bas.getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=7,8');
  });
  it('2884: harita bağı notu eşlemenin bütün alan türlerini sayar ve ANA depo bağını söyler', async () => {
    sunucuKur(MUDUR, { 'GET /stok/harita-ozeti': () => json(200, { bolum: 1, goz: 0, alan: 0, eslenmemis: 0, bagsizKonumlar: [], bolumler: [] }), 'GET /stok/depolar': () => json(200, { depolar: [] }) });
    acEkran(<Ayarlar />);
    const not = (await screen.findByText(/Haritadaki şu alanlar da konum olur/)).textContent ?? '';
    // Konum olan bütün türler ilk cümlede sayılır; ANA depo cümlesi yalnız fabrika geneli türleri tekrar eder.
    const ilk = not.slice(0, not.indexOf('Bölümün deposu açılmadan önce'));
    for (const t of HARITA_ALAN_TURLERI) expect(ilk).toContain(KONUM_ETIKETI[t].toLocaleLowerCase('tr-TR'));
    expect(not).toContain('karantina alanı');
    expect(not).toMatch(/ANA depoya bağlanır/);
  });
  it("1288: Konumlar raf gözü görünümünde bütün raf gözü etiketleri Etiket Merkezi'ne gider; Etiket Merkezi'ni açamayan düğmeyi görmez", async () => {
    const goz = (id: number) => ({ id, kod: `A-0${id}-01`, tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: 1, bolmeNo: id, katNo: 1, sonSayim: null, aktif: true, satirSayisi: 0, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1 }) as const;
    const yollar = { 'GET /stok/konumlar': () => json(200, { satirlar: [goz(1), goz(2)], toplam: 2, sayfa: 1, sayfaBoyu: 200 } satisfies KonumlarCevabi) };
    const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sayfa.etiket-merkezi'] }, yollar);
    ac('/stok/konumlar?tur=raf_gozu');
    fireEvent.click(await screen.findByRole('button', { name: 'Bütün raf gözü etiketleri' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/konumlar?tur=raf_gozu&sayfaBoyu=200')).toBe(true));
    cleanup();
    sunucuKur(MUDUR, yollar);
    ac('/stok/konumlar?tur=raf_gozu');
    await screen.findByLabelText('Konum ara');
    expect(screen.queryByRole('button', { name: 'Bütün raf gözü etiketleri' })).toBeNull();
  });
  it('Stok Merkezi açılınca yazma çağrısı gitmez; eşlenmemiş harita yeri tanım yetkilisine iş olarak söylenir', async () => {
    const ozet = { bolum: 1, goz: 6, alan: 1, eslenmemis: 4, bagsizKonumlar: [], bolumler: [] };
    const yollar = { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/harita-ozeti': () => json(200, ozet) };
    const istekler = sunucuKur(MUDUR, yollar);
    ac('/stok');
    const is = await screen.findByText(/^4 harita yeri stok konumu değil/);
    expect(within(is).getByRole('link', { name: 'Sistem Ayarları' }).getAttribute('href')).toBe('/ayarlar?bolum=stok&konu=raf');
    expect(istekler.filter((i) => i.yontem !== 'GET')).toHaveLength(0);
    cleanup();
    const depocu = sunucuKur(DEPOCU, yollar);
    ac('/stok');
    await screen.findByText('Bekleyen depo işi yok.');
    expect(screen.queryByText(/harita yeri stok konumu değil/)).toBeNull();
    expect(depocu.filter((i) => i.yol === '/stok/harita-ozeti' || i.yontem !== 'GET')).toHaveLength(0);
  });
});

describe('Arama, depocu modu, etiketler', () => {
  it('"/" arama penceresini açar; ilk sonuç Enter ile açılır', async () => {
    sunucuKur(OKUYUCU, {
      'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 9, kod: 'A-03-02', ad: null, satirSayisi: 2 }] }),
      'GET /stok/konumlar/9': () => json(200, { konum: { id: 9, kod: 'A-03-02', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: 1, bolmeNo: 3, katNo: 2, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1 }, raf: null, bakiyeler: [] }),
    });
    ac('/stok');
    await screen.findByText('Bekleyen depo işi yok.');
    fireEvent.keyDown(window, { key: '/' });
    const p = await screen.findByRole('dialog', { name: 'Ara' });
    fireEvent.change(within(p).getByLabelText('Ara'), { target: { value: 'A-03' } });
    expect(await within(p).findByText('A-03-02')).toBeTruthy();
    fireEvent.submit(within(p).getByLabelText('Ara').closest('form')!);
    expect(await screen.findByRole('heading', { name: 'A-03-02' })).toBeTruthy();
  });
  // Karar 102 a: Ctrl K yalnız kabuğun ortak paletidir; stok tuşu almaz.
  it('Ctrl K ve yazı alanındaki "/" stok aramasını açmaz; Ctrl K kabuğa bırakılır', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('Bekleyen depo işi yok.');
    for (const ayar of [{ ctrlKey: true }, { metaKey: true }]) {
      const tus = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...ayar });
      window.dispatchEvent(tus);
      expect(tus.defaultPrevented).toBe(false);
    }
    const kutu = document.createElement('input');
    document.body.append(kutu);
    fireEvent.keyDown(kutu, { key: '/' });
    kutu.remove();
    expect(screen.queryByRole('dialog', { name: 'Ara' })).toBeNull();
  });
  it.each([['depocu', DEPOCU], ['müdür', MUDUR]])('Stok Merkezi %s için de depocu açılışıyla gelir; alt kısayol çubuğu ve mod seçimi yoktur', async (_ad, kisi) => {
    sunucuKur(kisi, { 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/panel': () => json(200, PANEL), 'GET /stok/sepet': () => json(200, { satirlar: [] }), 'GET /stok/toplamalar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 5 }) });
    ac('/stok');
    expect(await screen.findByRole('heading', { level: 2 })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Depocu kısayolları' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Ekran modu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yönetici' })).toBeNull();
  });
  it("raf matrisinden bütün gözlerin etiketleri Etiket Merkezi'nde, bölme ve kat sırasıyla açılır", async () => {
    const raf = { id: 1, depoId: 1, kod: 'A', tur: 'palet', numaralama: 'sirali', ilkBolme: 1, bolmeSayisi: 2, katSayisi: 1, bolmeGenislikM: '2.70', derinlikM: '1.10', katAraligiM: '1.50', aktif: true, doluGoz: 0, toplamGoz: 2, surum: 1 } as const;
    const g = (konumId: number, bolmeNo: number) => ({ konumId, kod: `A-0${bolmeNo}-01`, bolmeNo, katNo: 1, aktif: true, satirSayisi: 0, ilkMalzemeAd: null, ilkMiktar: null, sonSayim: null, ambalajlar: [] });
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] }, { 'GET /stok/raflar': () => json(200, { satirlar: [raf], toplam: 1, sayfa: 1, sayfaBoyu: 200 }), 'GET /stok/raflar/1': () => json(200, { raf, gozler: [g(2, 2), g(1, 1)] }) });
    ac('/stok/raflar/1');
    expect((await screen.findByRole('link', { name: 'Etiketler' })).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=1,2');
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/raflar': () => json(200, { satirlar: [raf], toplam: 1, sayfa: 1, sayfaBoyu: 200 }), 'GET /stok/raflar/1': () => json(200, { raf, gozler: [g(1, 1)] }) });
    ac('/stok/raflar/1');
    expect(await screen.findByRole('link', { name: 'Gözler listesi' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiketler' })).toBeNull();
  });
});

describe('Önizleme ayrıntıları', () => {
  it('taşı ekranı son teslim yerlerini gösterir; dokununca hepsi için yer seçilir', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [{ id: 7, malzemeId: 901, malzemeAd: 'Eldiven', malzemeKod: 'SR-001', kaynakKonumId: null, kaynakKonumKod: null, partiId: null, partiEtiketi: null, miktar: '1', mevcut: '3', eklenme: '2026-10-07T10:00:00+03:00' }] }),
      'GET /stok/fisler': () => json(200, { satirlar: [{ id: 3, no: 'TF-000003', zaman: '2026-10-07T09:00:00+03:00', hedefKonumId: 9, hedefKonumKod: 'D-C4', cikisNedeni: null, uretimEmriId: null, aciklama: null, kisiAd: 'D', satirSayisi: 1 }], toplam: 1, sayfa: 1, sayfaBoyu: 20 }),
    });
    ac('/stok/sepet');
    fireEvent.click(await within(await screen.findByRole('group', { name: 'Son teslim yerleri' })).findByRole('button', { name: 'D-C4' }));
    await waitFor(() => expect((screen.getByRole('combobox', { name: /Hepsi nereye/ }) as HTMLInputElement).value).toBe('D-C4'));
    expect((screen.getByRole('button', { name: 'Hepsini taşı' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('ambalaj kartları önizlemedeki çizim simgeleriyle gelir', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, bosListe), 'GET /stok/mal-kabuller': () => json(200, bosListe) });
    ac('/stok/mal-kabul');
    await digerSec();
    const g = await screen.findByRole('group', { name: 'Ambalaj tipi' });
    expect(g.querySelectorAll('svg.tc-pk')).toHaveLength(6);
  });
});

describe('KD-010 elle yeniden gönderim', () => {
  it('sonucu bilinmeyen hatadan sonra aynı komut aynı istek kimliğiyle gider; başarıdan sonra ya da içerik değişince yeni kimlik', async () => {
    vi.useFakeTimers();
    try {
      const kimlikler: string[] = [];
      let durum = 503;
      vi.stubGlobal('fetch', vi.fn(async (_adres: string, secenek?: RequestInit) => {
        kimlikler.push(new Headers(secenek?.headers).get(ISTEK_KIMLIGI_BASLIGI) ?? '');
        return durum === 200 ? json(200, { tamam: true }) : json(durum, { kod: 'SUNUCU', mesaj: 'Sunucu hatası' });
      }));
      const govde = { malzemeId: 901, miktar: '2' };
      const ilk = korumaliPost('/stok/mal-kabul', govde).catch((h: unknown) => h);
      await vi.runAllTimersAsync();
      expect(await ilk).toBeInstanceOf(ApiHatasi);
      expect(kimlikler).toHaveLength(3);
      durum = 200;
      await korumaliPost('/stok/mal-kabul', govde);
      expect(new Set(kimlikler).size).toBe(1);
      await korumaliPost('/stok/mal-kabul', govde);
      expect(kimlikler.at(-1)).not.toBe(kimlikler[0]);
      durum = 422;
      await korumaliPost('/stok/mal-kabul', { ...govde, miktar: '3' }).catch(() => undefined);
      durum = 200;
      await korumaliPost('/stok/mal-kabul', { ...govde, miktar: '3' });
      expect(kimlikler.at(-1)).not.toBe(kimlikler.at(-2));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Lot etiketi ve LOT okutma (#1060)', () => {

  it("1288: Etiket Merkezi'ni açamayan mal kabulde lot etiketi düğmesi görmez; stokta ayrı basım penceresi yok", async () => {
    const belge = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-13T09:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    sunucuKur(DEPOCU, {
      'GET /stok/mal-kabuller/12': () => json(200, { belge, satirlar: [{ sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: '12.000', partiId: 4, partiEtiketi: 'LT-000123 · döküm D-7', partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: null, fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }] } satisfies MalKabulAyrintiCevabi),
    });
    ac('/stok/mal-kabul/12');
    expect(await screen.findByRole('table', { name: 'Mal kabul satırları' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lot etiketlerini bas' })).toBeNull();
  });
  it("270 a: Etiket Merkezi sayfası olan, mal kabulün bütün lot etiketlerini Etiket Merkezi'nde açar", async () => {
    const belge = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-13T09:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] }, {
      'GET /stok/mal-kabuller/12': () => json(200, { belge, satirlar: [{ sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: '12.000', partiId: 4, partiEtiketi: 'LT-000123 · döküm D-7', partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: null, fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }] } satisfies MalKabulAyrintiCevabi),
    });
    ac('/stok/mal-kabul/12');
    const bas = await screen.findByRole('link', { name: /Lot etiketlerini bas/ });
    expect(bas.getAttribute('href')).toBe('/etiket-merkezi?tur=mal-kabul&id=12');
  });
});

describe('Konum türü (#1304)', () => {
  const konum = (o: Partial<KonumAyrintiCevabi['konum']>): KonumAyrintiCevabi => ({
    konum: { id: 31, kod: 'HRD-01', tur: 'depo_zemini', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 3, ...o },
    raf: null, bakiyeler: [], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
  });
  it('DEP-62: elle açılan konumun türü hurdaya çevrilir ve gövdeye yazılır', async () => {
    const istekler = sunucuKur(MUDUR, { 'GET /stok/konumlar/31': () => json(200, konum({})), 'POST /stok/konumlar/31/duzenle': () => json(200, { konum: konum({ tur: 'hurda' }).konum }) });
    ac('/stok/konumlar/31');
    fireEvent.click(await screen.findByRole('button', { name: /Türü değiştir/ }));
    const p = await screen.findByRole('dialog', { name: 'Konum türü' });
    fireEvent.change(within(p).getByLabelText('Tür'), { target: { value: 'hurda' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/konumlar/31/duzenle')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/konumlar/31/duzenle')!.govde).toEqual({ surum: 3, kod: 'HRD-01', ad: null, tur: 'hurda' });
  });
  it('DEP-62: haritaya bağlı konumda ve tanım yetkisi olmayanda tür düğmesi yok', async () => {
    sunucuKur(MUDUR, { 'GET /stok/konumlar/31': () => json(200, { ...konum({ haritaAlanId: 4 }), haritaYeri: 'Hurda kasası' }) });
    ac('/stok/konumlar/31');
    await screen.findByRole('heading', { name: 'HRD-01' });
    expect(screen.queryByRole('button', { name: /Türü değiştir/ })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/konumlar/31': () => json(200, konum({})) });
    ac('/stok/konumlar/31');
    await screen.findByRole('heading', { name: 'HRD-01' });
    expect(screen.queryByRole('button', { name: /Türü değiştir/ })).toBeNull();
  });
});

describe('Zemin ızgarası (#1304)', () => {
  const ZEMIN = {
    bolumler: [{
      salonId: 4, kod: 'ZM-1', ad: 'Zemin', surum: 6, depoKod: null, sutunlar: ['A', 'B', 'C'], satirlar: ['1', '2'],
      nesneler: [
        { tur: 'alan', id: 9, kod: null, ad: 'Hurda kasası', altTur: 'hurda', hucre: 'B2', kapsam: { sutun0: 1, sutun1: 1, satir0: 1, satir1: 1 } },
        { tur: 'istasyon', id: 3, kod: 'CNC-1', ad: 'Deneme torna', altTur: 'talasli', hucre: 'A1', kapsam: { sutun0: 0, sutun1: 0, satir0: 0, satir1: 0 } },
        // 4604: iki kareyi kaplayan raf (B1-C1) tek öğe olarak iki karede birden çizilir.
        { tur: 'raf', id: 7, kod: 'A', ad: 'Deneme palet rafı', altTur: 'palet', hucre: 'B1', kapsam: { sutun0: 1, sutun1: 2, satir0: 0, satir1: 0 } },
      ],
      konumlar: [{ id: 41, kod: 'ALAN-9', tur: 'hurda', hucre: 'B2', aralik: 'B2', satirSayisi: 2 }, { id: 42, kod: 'A1', tur: 'raf_gozu', hucre: 'B1', aralik: 'B1-C1', satirSayisi: 1 }],
    }],
    istasyonlar: [{ id: 3, kod: 'CNC-1', ad: 'Deneme torna', tip: 'talasli', salonId: 4 }, { id: 5, kod: 'CNC-2', ad: 'Deneme freze', tip: 'talasli', salonId: null }],
  } satisfies ZeminCevabi;
  const yollar = { 'GET /stok/zemin': () => json(200, ZEMIN), 'GET /stok/konumlar': () => json(200, bosListe) };

  it('4604: kareler haritanın harf ve numarasıyla gelir; öğe kapladığı bütün karelerde tek çerçeve; atama ve Konum aç yok', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac('/stok/depo?bolum=zemin');
    const harita = await screen.findByRole('group', { name: 'ZM-1 depo haritası' });
    expect(within(harita).getAllByRole('button', { name: /^Kare / }).map((k) => k.textContent)).toEqual(['A1', 'B1', 'C1', 'A2', 'B2', 'C2']);
    const raf = within(harita).getByRole('button', { name: 'Raf A Deneme palet rafı' });
    expect([raf.dataset.k, raf.dataset.s]).toEqual(['3 / 5', '2 / 3']);
    expect(within(harita).getByRole('button', { name: 'Kare B2, 2 stok satırı' })).toBeTruthy();
    fireEvent.click(within(harita).getByRole('button', { name: /Hurda kasası/ }));
    expect(await screen.findByRole('link', { name: 'ALAN-9' })).toBeTruthy();
    expect(screen.queryByLabelText('Kareye ata')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Konum aç' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Haritadan eşle' })).toBeNull();
  });

  it("4604: seçilen raf kaç gözü olduğunu söyler ve Raflar ve gözler görünümünde açılır", async () => {
    sunucuKur(OKUYUCU, yollar);
    ac('/stok/depo?bolum=zemin');
    fireEvent.click(await screen.findByRole('button', { name: 'Raf A Deneme palet rafı' }));
    expect(await screen.findByText('1 göz · 1 gözde stok')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Raflar ve gözler'de aç" }));
    expect(await screen.findByRole('button', { name: 'Raflar ve gözler', pressed: true })).toBeTruthy();
  });

  it("karedeki konumun stoğu panelde listelenir; Etiket konum etiketini Etiket Merkezi'nde açar", async () => {
    const konum = { id: 41, kod: 'ALAN-9', tur: 'hurda', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 2, haritaGozId: null, haritaAlanId: 9, surum: 1 } as const;
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] }, {
      ...yollar,
      'GET /stok/konumlar/41': () => json(200, { konum, raf: null, bakiyeler: [{ ...BAKIYE, id: 1, konumId: 41, konumKod: 'ALAN-9', miktar: '4.000' }, { ...BAKIYE, id: 2, malzemeAd: 'Deneme mil', konumId: 41, konumKod: 'ALAN-9', miktar: '1.500' }], haritaYeri: 'Hurda kasası', zemin: null, pasif: null, sonHareketId: 90 } satisfies KonumAyrintiCevabi),
    });
    ac('/stok/depo?bolum=zemin');
    fireEvent.click(await screen.findByRole('button', { name: /Kare B2/ }));
    const stok = await screen.findByRole('list', { name: 'ALAN-9 stoğu' });
    expect(within(stok).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Deneme sac'), expect.stringContaining('Deneme mil')]);
    expect(screen.getByRole('link', { name: 'Etiket' }).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=41');
  });

  it('4604 D3: rafa ve stok alanına ait olmayan kare etiketi basılınca konum olur; raf altındaki karede ve stok yazmayanda düğme yok', async () => {
    const istekler = sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] }, {
      ...yollar,
      'POST /stok/zemin-kareleri/konum': () => json(200, { konum: { id: 77, kod: 'ZM1-C2', tur: 'depo_zemini', ad: null, depoId: 2, depoKod: 'ZM1', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1 } }),
    });
    ac('/stok/depo?bolum=zemin');
    fireEvent.click(await screen.findByRole('button', { name: 'Kare C1' }));
    expect(await screen.findByText('Deneme palet rafı')).toBeTruthy();
    expect(screen.queryByText(/Bu kare henüz stok konumu değil/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'C1 karesinin etiketi' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kare C2' }));
    expect(await screen.findByText(/Bu kare henüz stok konumu değil; etiketi ilk basılınca stok konumu olur/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'C2 karesinin etiketi' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/zemin-kareleri/konum')?.govde).toEqual({ salonId: 4, sutun: 2, satir: 1 }));
    // Açılan konumun etiketi Etiket Merkezi'nde açılır (ızgara sayfadan çıkar).
    await waitFor(() => expect(screen.queryByRole('group', { name: 'ZM-1 depo haritası' })).toBeNull());
    cleanup();
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] }, yollar);
    ac('/stok/depo?bolum=zemin');
    fireEvent.click(await screen.findByRole('button', { name: 'Kare C2' }));
    expect(await screen.findByText(/Bu kare henüz stok konumu değil/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'C2 karesinin etiketi' })).toBeNull();
  });

  it("Bütün konumlar listesinde her satırın etiketi ve sayfanın etiketleri Etiket Merkezi'nde açılır", async () => {
    const satir = (id: number, kod: string) => ({ id, kod, tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: 1, bolmeNo: 1, katNo: 1, sonSayim: null, aktif: true, satirSayisi: 0, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1 }) as const;
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] }, { ...yollar, 'GET /stok/konumlar': () => json(200, { satirlar: [satir(1, 'A-01-01'), satir(2, 'A-01-02')], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies KonumlarCevabi) });
    ac('/stok/konumlar');
    fireEvent.click(await screen.findByRole('tab', { name: 'Konumlar' }));
    expect((await screen.findByRole('link', { name: 'A-01-02 etiketi' })).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=2');
    expect(screen.getByRole('link', { name: 'Sayfanın etiketleri' }).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=1,2');
  });

});

// 4470 D8c: Hareketler, Belgeler ve Malzeme akışı Yapılanlar'ın listesi oldu; stok içindeki her bağ yeni adrese gider.
describe('Yapılanlar listelerine giden bağlar (4470 D8c)', () => {
  it('iş kutusu, Arama kısayolu ve parti sonucu', () => {
    const l = isKutusuIsleri({ ...BOS_KUTU, fasonEksikGonderimi: 1, logoHatasi: 2 });
    expect(l.map((i) => [i.eylem, i.yol])).toEqual([['Hareketler', '/stok?bolum=yapilanlar'], ['Hareketler', '/stok?bolum=yapilanlar']]);
    expect(aramaSonuclari(undefined, 'Hareketler').find((x) => x.baslik === 'Hareketler')?.yol).toBe('/stok?bolum=yapilanlar');
    const parti = aramaSonuclari({ sonuclar: [{ tur: 'parti', partiId: 12, etiket: 'LT-000012', malzemeId: 901 }] }, 'LT-000012');
    expect(parti[0]?.yol).toBe('/stok?bolum=yapilanlar&partiId=12');
  });
  const bag = async (ad: string, kart?: string) => {
    const kapsam = kart ? within((await screen.findByText(kart)).closest('.tc-kart') as HTMLElement) : screen;
    return (await kapsam.findByRole('link', { name: ad })).getAttribute('href');
  };
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  it.each([
    ['hareketler', 'CSV ve süzgeç', '/stok?bolum=yapilanlar&malzemeId=901'],
    ['transferler', 'CSV ve süzgeç', '/stok?bolum=yapilanlar&malzemeId=901&tur=transfer'],
    ['akis', 'Bütün kartlar', '/stok?bolum=yapilanlar&liste=akis'],
    ['belgeler', 'Bütün belgeler', '/stok?bolum=yapilanlar&liste=belgeler'],
  ])('malzeme %s sekmesindeki "%s" bağı', async (bolum, ad, hedef) => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/hareketler': () => json(200, bos), 'GET /stok/malzeme-fisleri': () => json(200, bos),
      'GET /stok/refakat-kartlari': () => json(200, { kartlar: [], sinirda: false }), 'GET /stok/mal-kabuller': () => json(200, bos),
    });
    ac(`/stok/malzemeler/901?bolum=${bolum}`);
    expect(await bag(ad)).toBe(hedef);
  });
  it('malzeme özetinde bakiye satırının parti bağı', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI) });
    ac('/stok/malzemeler/901');
    expect(await bag('TP-1 · döküm D-7', 'Bakiye satırları')).toBe('/stok?bolum=yapilanlar&partiId=4');
  });
  it('4600: Diğer işlemler menüsünde Malzeme fişleri ve Malzeme akışı yan pencerede açılır; ayrı "Bütün hareketler" yok (Yapılanlar tek tablo)', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/malzeme-fisleri': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }) });
    ac('/stok');
    await screen.findByText('Bekleyen depo işi yok.');
    fireEvent.click(screen.getByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    expect(screen.queryByRole('menuitem', { name: /Bütün hareketler/ })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Malzeme fişleri ve Logo/ }));
    expect(await screen.findByRole('dialog', { name: 'Malzeme fişleri ve Logo' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Bekleyen işler/, selected: true })).toBeTruthy();
  });
  it('Transfer sepetinde tekil taşımanın fiş bağı', async () => {
    const tekil = { id: 70, zaman: '2026-10-07T10:00:00+03:00', tur: 'transfer', malzemeId: 901, malzemeAd: 'Deneme sac', partiId: null, partiEtiketi: null, miktar: '2.000', onayliEksi: false, girisKaynagi: null, cikisNedeni: null, uretimEmriId: null, geriAlinanId: null, geriAlindi: false, fisNo: null, kisiAd: 'Deneme Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null, hareketFisiId: 7, fisId: null, otomatik: false, hareketFisiNo: 'HF-000070', kaynakKonumKod: 'A-01-1', hedefKonumKod: 'B-01-1' };
    sunucuKur(DEPOCU, {
      'GET /stok/sepet': () => json(200, { satirlar: [] }), 'GET /stok/fisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 8 }),
      'GET /stok/hareketler': () => json(200, { satirlar: [tekil], toplam: 1, sayfa: 1, sayfaBoyu: 30 }),
    });
    ac('/stok/sepet');
    expect(await bag('HF-000070')).toBe('/stok?bolum=yapilanlar&metin=HF-000070');
  });
});
