import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { DefterFarklariCevabi, ElleVerisSayilari, IsKutusuCevabi, IsStokFarki, IsStokKarsilastirmasi, LotSayaci, LotSayaclari, LotSayilari, ParcaSahibiKarsilastirmasi, TutanKaydiKarti } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ac, json, sunucuKur } from './test-ortak.tsx';
import { isler } from './IsKutusu.tsx';

// Gece defter karşılaştırması (1692 a).
const DENETCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.eksi-onayla'] };
const LISTE: DefterFarklariCevabi = {
  kararIzleri: [], isler: null, parcaSahibi: null,
  karsilastirma: { id: 3, zaman: '2026-11-01T02:05:00+03:00', farkSayisi: 1 },
  farklar: [{ malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: 77, lotNo: 'LOT-DENEME-77', statuId: null, kaliteDurumu: 'serbest', bakiye: '4.000', defter: '1.500' }],
  stokSatiri: 12,
};
const KUTU: IsKutusuCevabi = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: null, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 };

describe('Defter farkları (1692 a)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('son karşılaştırmanın farkını bakiye, defter ve farkla listeler', async () => {
    sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, LISTE) });
    ac('/stok/defter-farklari');
    const tablo = await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(tablo).getByRole('columnheader', { name: 'Konum' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(within(tablo).getByRole('columnheader', { name: 'Parti' })).toBeTruthy();
    expect(within(tablo).getByText('Deneme flanş')).toBeTruthy();
    expect(within(tablo).getByText('+2,5')).toBeTruthy();
    expect(screen.getByText('1 eksende fark var')).toBeTruthy();
  });

  it('karşılaştırma yoksa sıfır uydurmaz, ilk turun gece yapılacağını söyler', async () => {
    sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: null, farklar: [], stokSatiri: 0 }) });
    ac('/stok/defter-farklari');
    expect(await screen.findByText('Bakiye ve defter · henüz karşılaştırılmadı')).toBeTruthy();
    expect(screen.getByText('İlk karşılaştırma gece yapılacak.')).toBeTruthy();
  });

  it('iş kutusu farkı düzeltilecek iş olarak öne alır; fark yoksa ya da yetki yoksa satır yok', () => {
    const l = isler({ ...KUTU, kritik: 2, defterFarki: 3 });
    expect(l[0]).toMatchObject({ ton: 'hata', yol: '/stok/malzemeler?gorunum=defter' });
    expect(isler({ ...KUTU, defterFarki: 0 }).some((i) => i.yol === '/stok/malzemeler?gorunum=defter')).toBe(false);
    expect(isler({ ...KUTU, defterFarki: null }).some((i) => i.yol === '/stok/malzemeler?gorunum=defter')).toBe(false);
  });
});

// Gece iş ve stok karşılaştırması (5202). Örnek işler uydurmadır.
describe('İşlere göre olması gereken stok (5202)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const fark = (ek: Partial<IsStokFarki>): IsStokFarki => ({
    emirId: 501, emirNo: 'ORN-IS-1', malzemeId: 921, malzemeKod: 'ORN-HAM-1', malzemeAd: 'Örnek çubuk', birim: 'kg', yer: 'girdi', statuId: null, gereken: '-45', yazilan: '-50', fark: '-5', sonradanSayildi: false, ...ek,
  });
  const ISLER: IsStokKarsilastirmasi = {
    zaman: '2026-12-26T02:05:00+03:00', guncel: true, bakilan: 12, farkSayisi: 2, hesaplanamayanSayisi: 1,
    farklar: [fark({}), fark({ emirId: 502, emirNo: 'ORN-IS-2', yer: 'urun', gereken: '4', yazilan: '6', fark: '2', birim: 'adet', sonradanSayildi: true })],
    hesaplanamayanlar: [{ emirId: 503, emirNo: 'ORN-IS-3', neden: 'taninmayan-hareket' }],
  };
  const goster = (isler: IsStokKarsilastirmasi | null) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, isler }) }); ac('/stok/defter-farklari'); };

  it('ayar kapalıyken bölüm hiç çizilmez', async () => {
    goster(null);
    await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(screen.queryByText(/İşlere göre olması gereken stok/)).toBeNull();
  });
  it('farkı yönüyle ve iki miktarıyla gösterir; sonradan sayılan görünümden açılır, düzeltme düğmesi yoktur', async () => {
    goster(ISLER);
    const tablo = await screen.findByRole('table', { name: 'İşlere göre stok farkları' });
    for (const m of ['ORN-IS-1', '5 eksik', '45 kullanılan', '50 kullanılan', 'Hammadde']) expect(within(tablo).getByText(m)).toBeTruthy();
    expect(within(tablo).queryByText('ORN-IS-2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sonradan sayılanlarla/ }));
    for (const m of ['ORN-IS-2', '2 fazla', '6 biten', 'Sonradan sayılmış']) expect(within(screen.getByRole('table', { name: 'İşlere göre stok farkları' })).getByText(m)).toBeTruthy();
    expect(screen.getByText('Hesaplanamayan 1 iş')).toBeTruthy();
    expect(screen.getByText(/Elle yapılmış stok işlemi var/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /düzelt(?!ilecek)/i })).toBeNull();
    expect(screen.queryByText('Son gecenin hesabı yapılamadı, liste eski')).toBeNull();
  });
  it('hesap yok, eski ve hiçbir iş hesaplanamamış hâlleri "fark yok" demez', async () => {
    goster({ ...ISLER, zaman: null, guncel: false, bakilan: 0, farkSayisi: 0, farklar: [], hesaplanamayanSayisi: 0, hesaplanamayanlar: [] });
    expect(await screen.findByText(/Henüz hesaplanmadı/)).toBeTruthy();
    cleanup();
    goster({ ...ISLER, guncel: false });
    expect(await screen.findByText('Son gecenin hesabı yapılamadı, liste eski')).toBeTruthy();
    cleanup();
    goster({ ...ISLER, bakilan: 1, farkSayisi: 0, farklar: [] });
    expect(await screen.findByText('Hesaplanabilen iş yok.')).toBeTruthy();
    expect(screen.queryByText('Hesaplanan işlerde fark yok.')).toBeNull();
  });
  it('iş kutusundan gelen doğrudan bu bölüme iner, sekmeden açan sayfanın başında kalır', async () => {
    const inilen: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { inilen.push(this); };
    onTestFinished(() => { Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });
    sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, isler: ISLER }) });
    ac('/stok/malzemeler?gorunum=defter');
    await screen.findByRole('table', { name: 'İşlere göre stok farkları' });
    expect(inilen.filter((e) => e.textContent?.includes('İşlere göre olması gereken stok'))).toEqual([]);
    cleanup();
    ac('/stok/malzemeler?gorunum=defter#is-stok-farklari');
    const tablo = await screen.findByRole('table', { name: 'İşlere göre stok farkları' });
    expect(inilen.some((e) => e.contains(tablo) && !e.contains(screen.getByRole('table', { name: 'Bakiye ve defter farkları' })))).toBe(true);
  });
  it('iş kutusunda uyarı satırı; sıfır, yetkisiz ve ayar kapalıyken satır yok', () => {
    const satir = (n: number | null | undefined) => isler({ ...KUTU, isStokFarki: n }).filter((i) => i.baslik.includes('işin sayımlarıyla'));
    expect(satir(3)).toMatchObject([{ ton: 'uyari', yol: '/stok/malzemeler?gorunum=defter#is-stok-farklari' }]);
    expect([satir(0), satir(null), satir(undefined)]).toEqual([[], [], []]);
  });
});

// Stoktaki parça hangi işin (5247). Örnek işler uydurmadır.
describe('Stoktaki parça hangi işin (5247)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const fark = { malzemeId: 921, malzemeKod: 'ORN-MAM-1', malzemeAd: 'Örnek flanş', birim: 'adet', statuId: 4, konumId: 41, konumKod: 'A-01-1', partiId: 77, lotNo: 'ORN-LOT-1' } as const;
  const KAYIT: ParcaSahibiKarsilastirmasi = {
    zaman: '2026-12-28T02:05:00+03:00', guncel: true, bakilan: 40, ayni: 37, siniflar: { farkli: 1, eksi: 0, belirsiz: 0, sahipsiz: 0, aile: 0, yer: 2 },
    kapali: { kilit: 1, hata: 0, silme: 0, 'eski-geri-alma': 2, acilmadi: 0 }, acilamayan: 0, farkSayisi: 2, hatalar: [], hataSayisi: 0,
    farklar: [{ ...fark, sinif: 'farkli', emirId: 501, emirNo: 'ORN-IS-1', ekranda: '5', kayitta: '3' }, { ...fark, sinif: 'farkli', emirId: null, emirNo: null, ekranda: '0', kayitta: '2' }],
  };
  const goster = (parcaSahibi: ParcaSahibiKarsilastirmasi | null) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, parcaSahibi }) }); ac('/stok/defter-farklari'); };

  it('ayar kapalıyken bölüm hiç çizilmez', async () => {
    goster(null);
    await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(screen.queryByText(/Stoktaki parça hangi işin/)).toBeNull();
  });
  it('tek özet satırı sayıları verir; ayrıntı farkı iki miktarıyla, kapanan malzemeyi nedeniyle söyler, düzeltme düğmesi yoktur', async () => {
    goster(KAYIT);
    expect(await screen.findByText(/40 stok satırına bakıldı: 37 aynı, 2 nedeni bilinen fark, 1 nedeni bilinmeyen fark\. 3 malzemeye bakılamadı\./)).toBeTruthy();
    expect(screen.getByText('1 satırda nedeni bilinmeyen fark var')).toBeTruthy();
    expect(screen.queryByText('Nedeni bilinmeyen fark yok')).toBeNull();
    fireEvent.click(screen.getByText('Ayrıntı'));
    const tablo = screen.getByRole('table', { name: 'Parçanın işi farkları' });
    for (const m of ['ORN-IS-1', 'Sahipsiz', '5', '3']) expect(within(tablo).getByText(m)).toBeTruthy();
    expect(screen.getByText(/aynı anda başka işlem vardı \(1\), eski bir işlem geri alındı \(2\)\. Hepsinin kaydı bu gece yeniden başladı\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /düzelt/i })).toBeNull();
  });
  it('hesap yok, eski, denetimi tutmayan ve boş hâller "fark yok" demez', async () => {
    const temiz: ParcaSahibiKarsilastirmasi = { ...KAYIT, ayni: 40, siniflar: { ...KAYIT.siniflar, farkli: 0, yer: 0 }, farkSayisi: 0, farklar: [] };
    goster(temiz);
    expect(await screen.findByText('Nedeni bilinmeyen fark yok')).toBeTruthy();
    for (const [kayit, metin] of [
      [{ ...temiz, zaman: null, guncel: false }, /Henüz karşılaştırılmadı/], [{ ...temiz, guncel: false }, 'Son gecenin karşılaştırması yapılamadı, sonuç eski'],
      [{ ...temiz, hataSayisi: 1, hatalar: [{ malzemeId: 921, malzemeKod: null, malzemeAd: 'Örnek flanş', neden: 'toplam' }] }, '1 malzemenin kaydı tutarsız'], [{ ...temiz, bakilan: 0, ayni: 0 }, /Karşılaştırılacak satır yok/],
    ] as [ParcaSahibiKarsilastirmasi, string | RegExp][]) {
      cleanup();
      goster(kayit);
      expect(await screen.findByText(metin)).toBeTruthy();
      expect(screen.queryByText('Nedeni bilinmeyen fark yok')).toBeNull();
    }
  });
});

// Stok kayıtlarının ne kadarı lota bağlı (5512). Sayılar uydurmadır.
describe('Lot takibi sayıları (5512)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const SAYILAR: LotSayilari = {
    zaman: '2026-12-29T10:15:00+03:00', acikIs: { toplam: 41, lotAkisinda: 32, eskiAkista: 5 }, bolunmusIs: { toplam: 6, lotAkisinda: 4 },
    istasyonSatiri: { toplam: 90, uretimLotlu: 50, eskiKartli: 11, iseBagli: 12, alisLotlu: 10, lotsuz: 7 }, eksiSatir: { toplam: 3, lotsuz: 0 }, malKabul: { gun: 30, toplam: 12_230, lotsuz: 8 },
  };
  const goster = (lotSayilari?: LotSayilari) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, lotSayilari }) }); ac('/stok/defter-farklari'); };

  it('beş satırı okunma zamanıyla ve her sayıyı adıyla gösterir; sıfır da yazılır, parçalar toplamı tutar', async () => {
    goster(SAYILAR);
    const kart = (await screen.findByText(/^Lot takibi sayıları · 29\.12\.2026 \d\d:15$/)).closest('section')!;
    const satirlar = [...kart.querySelectorAll('.tc-bilgi-satir')].map((s) => [s.querySelector('dt')!.textContent, [...s.querySelectorAll('dd > span > span')].map((x) => x.textContent)]);
    expect(satirlar).toEqual([
      ['Açık iş', ['Toplam: 41', 'Lot akışında: 32', 'Stok hareketi var, lot akışında değil: 5', 'Henüz stok hareketi yok: 4']],
      ['Bölünmüş açık iş', ['Toplam: 6', 'Lot akışında: 4']],
      ['İstasyonda stok satırı', ['Toplam: 90', 'Üretim lotlu: 50', 'Eski kartlı: 11', 'İşe bağlı başka lot: 12', 'Alış lotlu: 10', 'Lotsuz: 7']],
      ['İstasyonda eksi satır', ['Toplam: 3', 'Lotsuz: 0']],
      ['Son 30 günde mal kabul girişi', ['Toplam: 12.230', 'Lotsuz: 8']],
    ]);
    expect(within(kart).queryByRole('button')).toBeNull();
  });
  it('sayı gelmezse kart çizilmez', async () => {
    goster();
    await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(screen.queryByText(/Lot takibi sayıları/)).toBeNull();
  });
});

// Lot takibinin kaç kez koptuğu (5522). Sayılar ve iş numaraları uydurmadır.
describe('Lot takibinin koptuğu yerler (5522)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const sayac = (sayi: number, is = sayi): LotSayaci => ({ sayi, is, isler: Array.from({ length: Math.min(is, 20) }, (_, i) => ({ emirId: 900 + i, emirNo: `ORN-LS-${String(i + 1)}` })) });
  const SAYACLAR: NonNullable<LotSayaclari['sayaclar']> = {
    bakilan: 1240, gun: 30, biten: 310,
    lotsuz: { ...sayac(45, 23), nedenler: [{ neden: 'hammadde', is: 18, hareket: 36 }, { neden: 'oteki', is: 5, hareket: 9 }], otekiler: [{ baslik: 'Numune dönüşü', is: 4 }, { baslik: 'Başka açıklama', is: 1 }], otekiCok: true },
    eksi: { ...sayac(2), enEski: '2026-12-01T08:00:00+03:00' }, yanYana: sayac(1), ustLot: { ...sayac(3, 2), hammadde: 1, islenmis: 2 }, lotSecilen: { ...sayac(12, 5), sonGun: 1, enCokAday: 3 },
    lotsuzKarar: { ...sayac(0), kararsizLot: 0, kayitsizLot: 0 }, tutansiz: { ...sayac(7), lotsuz: 1, lotlu: 6 }, yazilamayan: { ...sayac(3, 1), nedenler: [{ neden: 'emir-kapali', sayi: 2 }, { neden: 'bilinmeyen-tur', sayi: 1 }] },
    tutmayan: { ...sayac(2), eksik: 1, fazla: 0, sartliEksik: 1 }, kalan: sayac(6, 4), belirsiz: { ...sayac(1), sartliFazla: 1, sartliDusmus: 0, malzemesiz: 0 }, hesaplanamayan: { ...sayac(2), nedenler: [{ neden: 'alt-parca', is: 2 }] },
  };
  const goster = (lotSayaclari: LotSayaclari | null) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, lotSayaclari }) }); ac('/stok/defter-farklari'); };
  const kart = async () => (await screen.findByText(/^Lot takibinin koptuğu yerler/)).closest('section')!;

  it('her sayacı kırılımıyla, işin nedenini ve en çok yirmi iş numarasını gösterir; hata olmadığını ve neyin sayılmadığını söyler', async () => {
    goster({ zaman: '2026-12-29T02:15:00+03:00', guncel: true, sayaclar: SAYACLAR });
    const k = await kart();
    const satir = Object.fromEntries([...k.querySelectorAll('.tc-bilgi-satir')].map((s) => [s.querySelector('dt')!.firstChild!.textContent, [...s.querySelectorAll('dd > span > span')].map((x) => x.textContent)]));
    expect(satir).toEqual({
      'Lotsuz yazılan stok hareketi': ['Hareket: 45', 'İş: 23'], 'Eksiye düşmüş lot': ['Satır: 2', expect.stringMatching(/^En eskisi: 01\.12\.2026/)], 'Aynı yerde hem artı hem eksi': ['Yer: 1'],
      'Bölünen işte üst işin lotunda duran': ['Satır: 3', 'Hammadde: 1', 'İşlenmiş parça: 2'], 'Lotu programın seçtiği sayım': ['Sayım: 12', 'Son bir günde: 1', 'En çok kaç lot arasından seçildi: 3'],
      'Lota yazılmamış kalite kararı': ['Karar verilmiş, lot bekliyor: 0', 'Lot hatalı kaydına bağlı değil: 0'], 'Karar bekleyen ya da reddedilen, kaydı lota bağlı olmayan': ['Satır: 7', 'Lotsuz: 1', 'Lotlu: 6'],
      'SmartES’ten yazılamamış sayım': ['Bekleyen: 3', 'İş kapalı: 2', 'Başka neden: 1'], 'Ürün stoğu sayımla tutmayan biten iş': ['İş: 2', 'Eksik giren: 1', 'Fazla giren: 0', 'Şartlısı serbest giren: 1'],
      'Biten işte sayılmadan kalan parça': ['Adet: 6', 'İş: 4'], 'Şartlı adedi tutmayan, hata denemeyen iş': ['Şartlısı fazla: 1', 'Sonradan hurda ya da eksik sayılmış olabilir: 0', 'Karar, malzeme girmeden verilmiş: 0'],
      'Ürün hesabı yapılamayan biten iş': ['Alt parçalı iş: 2'],
    });
    for (const m of [/1\.240 işe bakıldı/, /Her sayı hata değildir/, /reddedilen girişler burada sayılmaz/, 'Hammadde depodan lotsuz verilmiş: 18 iş, 36 hareket', 'Numune dönüşü 4, Başka açıklama 1. Payı yüksek: önce bunlar ayıklanmalı.', 'İşler (23 işin ilk 20 tanesi)']) expect(within(k).getByText(m)).toBeTruthy();
    expect(within(k).getAllByRole('link', { name: 'ORN-LS-1', hidden: true })[0]!.getAttribute('href')).toBe('/uretim-emirleri/900');
    expect(within(k).queryByRole('button')).toBeNull();
  });
  it('SmartES bağlantısı kapalıysa sıfır değil kapalı yazar; eski hesap eski olduğunu söyler; toplamı sıfır olan satırda kırılım yazmaz', async () => {
    goster({ zaman: '2026-12-28T02:15:00+03:00', guncel: false, sayaclar: { ...SAYACLAR, yazilamayan: null, ustLot: { ...sayac(0), hammadde: 0, islenmis: 0 } } });
    const k = await kart();
    expect(within(k).getByText('SmartES kapalı')).toBeTruthy();
    expect(within(k).getByText('Bölünen işte üst işin lotunda duran').closest('.tc-bilgi-satir')!.querySelector('dd')!.textContent).toBe('Satır: 0');
    expect(within(k).getByText('Son gecenin hesabı yapılamadı, sayılar eski')).toBeTruthy();
  });
  it.each([
    ['ayar kapalıyken', null, 'Gece karşılaştırması kapalı, sayılmadı.'],
    ['hesap yapılmadıysa', { zaman: null, guncel: false, sayaclar: null }, "Henüz hesaplanmadı. Her gece 02:00'den sonra hesaplanır."],
  ])('%s sıfır yazmaz', async (_ad, kayit, metin) => {
    goster(kayit);
    const k = await kart();
    expect(within(k).getByText(metin)).toBeTruthy();
    expect(k.textContent).not.toMatch(/: 0/);
  });
});

// Tutulan parçanın kaydı ile stokun gece karşılaştırması (5563). Sayılar uydurmadır.
describe('Tutulan parçaların kaydı (5563)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  type Sonuc = NonNullable<TutanKaydiKarti['sonuc']>;
  const SONUC: Sonuc = {
    durum: 'temiz', artArda: 3, gece: 5, kapanis: { esit: 4, kismi: 1, aciklanan: 0, bekleyen: 0, fark: 0, karsilastirilamadi: 0, birakmayan: 2 }, bekleyenKapanis: 0,
    bakilanParca: '1240.000', kayitli: '1200.000', partisiz: '0.000', onceden: '38.000', olaysiz: '2.000', takaslanan: '0.000', donusumden: '0.000', islenemeyen: 0, yutulan: 0, turler: [], farkSayisi: 0, farklar: [],
  };
  const goster = (tutanKaydi: TutanKaydiKarti | null) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, tutanKaydi }) }); ac('/stok/defter-farklari'); };
  const kart = async () => (await screen.findByText(/^Tutulan parçaların kaydı/)).closest('section')!;
  const gece = (ek: Partial<Sonuc>, guncel = true): TutanKaydiKarti => ({ zaman: '2026-12-30T02:15:00+03:00', guncel, sonuc: { ...SONUC, ...ek } });
  const satir = (k: HTMLElement, ad: string) => [...within(k).getByText(ad).closest('.tc-bilgi-satir')!.querySelectorAll('dd > span > span')].map((x) => x.textContent);

  it('temiz gecenin sayılarını adıyla gösterir; sıfır olan ek sınıflar yazılmaz, düğme yoktur', async () => {
    goster(gece({}));
    const k = await kart();
    expect(within(k).getByText('Açıklanamayan fark yok')).toBeTruthy();
    expect(satir(k, 'Art arda farksız gece')).toEqual(['Gece: 3', 'Bakılan gece: 5']);
    expect(satir(k, 'Uygunsuzluk kapanınca bırakılan parça')).toEqual(['Kapanış: 7', 'İkisi aynı: 4', 'Farklı: 0', 'Bir bölümü bırakılmış: 1', 'Parça bırakmayan: 2']);
    expect(satir(k, 'Tutulan parça')).toEqual(['Stokta: 1.240', 'Kaydı olan: 1.200', 'Lotsuz: 0']);
    expect(satir(k, 'Kaydı olmayan, nedeni bilinen')).toEqual(['Kayıttan önce tutulmuş: 38', 'Sayımla ya da önceki kararla gelmiş: 2']);
    expect(satir(k, 'Açıklanamayan fark')).toEqual(['Fark: 0']);
    expect(within(k).queryByText('Ayrıca sayılan')).toBeNull();
    expect(within(k).queryByRole('button')).toBeNull();
    expect(k.textContent).not.toMatch(/dilim|gölge|tutan-|undefined|null/i);
  });
  it('fark sayılmayan ama bakılacak parça ayrı satırda, yalnız varsa yazılır', async () => {
    goster(gece({ donusumden: '3.000' }));
    const k = await kart();
    expect(satir(k, 'Ayrıca sayılan')).toEqual(['Kaydı olmayan girdiden doğan: 3']);
    expect(within(k).getByText('Açıklanamayan fark yok')).toBeTruthy();
  });
  it('farkın yerini ve iki miktarını yazar; malzemesi olmayan fark da okunur', async () => {
    goster(gece({
      durum: 'farkli', artArda: 0, farkSayisi: 25, turler: [{ tur: 'serbestte', satir: 1, miktar: '2.000' }, { tur: 'hatali-adedi', satir: 1, miktar: '1.000' }],
      farklar: [
        { tur: 'serbestte', malzemeId: 921, malzemeKod: 'ORN-HAM-1', malzemeAd: 'Örnek çubuk', birim: 'adet', konumKod: 'A-01-1', lotNo: 'ORN-L1', kaliteDurumu: 'serbest', stokta: '0.000', kayitta: '2.000', miktar: '2.000', hareketler: [148, 146] },
        { tur: 'hatali-adedi', malzemeId: null, malzemeKod: null, malzemeAd: null, birim: null, konumKod: null, lotNo: null, kaliteDurumu: null, stokta: '3.000', kayitta: '2.000', miktar: '1.000', hareketler: [] },
      ],
    }));
    const k = await kart();
    expect(within(k).getByText('Açıklanamayan fark var')).toBeTruthy();
    expect(satir(k, 'Açıklanamayan fark')).toEqual(['Kayıtta tutuluyor, stokta serbest: 2', 'Hatalı kaydının adedi tutmuyor: 1']);
    expect(within(k).getByText('Farklar (25 farkın ilk 2 tanesi)')).toBeTruthy();
    expect([...k.querySelectorAll('li')].map((x) => x.textContent)).toEqual([
      'Kayıtta tutuluyor, stokta serbest: Örnek çubuk · A-01-1 · lot ORN-L1 · stokta 0 adet, kayıtta 2 adetSon hareketler: 148, 146', 'Hatalı kaydının adedi tutmuyor: stokta 3, kayıtta 2',
    ]);
  });
  it.each([
    ['ilk', 'İlk gece: karşılaştırma ertesi gece başlar'], ['bos', 'Bakılacak parça yok'], ['yeniden', 'Sunucu gün içinde yeniden başladı, bu gece sayılmadı'], ['yarim', 'Bazı malzemelere bakılamadı'],
  ] as const)('%s gece temiz denmeden söylenir; eski sonuç eski olduğunu yazar', async (durum, metin) => {
    goster(gece({ durum }, false));
    const k = await kart();
    expect(within(k).getByText(metin)).toBeTruthy();
    expect(within(k).getByText('Son gece bakılamadı, sayılar eski')).toBeTruthy();
    expect(within(k).queryByText('Açıklanamayan fark yok')).toBeNull();
  });
  it.each([
    ['ayar kapalıyken', null, 'Gece karşılaştırması kapalı, bakılmadı.'], ['iş hiç koşmadıysa', { zaman: null, guncel: false, sonuc: null }, "Henüz bakılmadı. Her gece 02:00'den sonra bakılır."],
  ])('%s sıfır yazmaz', async (_ad, kayit, metin) => {
    goster(kayit);
    const k = await kart();
    expect(within(k).getByText(metin)).toBeTruthy();
    expect(k.textContent).not.toMatch(/: 0/);
  });
});

// Elle verilen malzemenin sayıları (2522). Sayılar uydurmadır.
describe('İşe elle verilen malzeme (2522)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const goster = (elleVeris?: ElleVerisSayilari) => { sunucuKur(DENETCI, { 'GET /stok/defter-farklari': () => json(200, { ...LISTE, elleVeris }) }); ac('/stok/defter-farklari'); };

  it('dört sayıyı adıyla ve okunma zamanıyla gösterir; sıfır da yazılır, düğme yoktur', async () => {
    goster({ zaman: '2026-12-30T10:15:00+03:00', gun: 30, kayit: 1240, is: 18, acikIs: 7, payAlanParti: 0 });
    const kart = (await screen.findByText(/^İşe elle verilen malzeme · 30\.12\.2026 \d\d:15$/)).closest('section')!;
    expect([...kart.querySelectorAll('.tc-bilgi-satir')].map((s) => [s.querySelector('dt')!.textContent, s.querySelector('dd')!.textContent])).toEqual([
      ['Elle verilen malzeme, son 30 gün (kayıt)', '1.240'], ['Elle malzeme verilen iş, son 30 gün', '18'], ['Elle verilmiş malzemesi olan açık iş', '7'], ['Elle verilenden pay alan açık parti', '0'],
    ]);
    expect(within(kart).queryByRole('button')).toBeNull();
  });
  it('sayı gelmezse kart çizilmez', async () => {
    goster();
    await screen.findByRole('table', { name: 'Bakiye ve defter farkları' });
    expect(screen.queryByText(/İşe elle verilen malzeme/)).toBeNull();
  });
});
