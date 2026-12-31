import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import type { AdimDurumuCevabi, AdimliEmirAyrintisi, Emir, EmirAyrintiCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3039: emir sayfasının adım listesinde satırın sağı (statü, kim yazdı, karar bekleyen, eksik alt parça, adımın menüsü). Adım listesi
// üstteki modülden gelir; burada yerine her adım için ek'i çağıran yalın bir liste verilir. Veriler uydurmadır.
const EMIR = {
  id: 5, emirNo: 'UE-0005', parcaNo: 'DNM-005', parcaAd: 'Deneme flanş', adet: 40, istasyon: { id: 3, ad: 'Deneme Tezgah 1' }, durum: 'basladi', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: '2026-10-06T09:00:00+00:00', bitis: null, iptal: null, saglamAdet: null, malzemeNo: 501, canli: null,
} satisfies Emir;
const ADIM = {
  isEmriId: 51, opNo: 10, ad: 'Testere kesim', durum: 'tamam', calisma: null, bagimlilik: 'bekleyen', fason: false, hedef: 40, yapilan: 40, yuzde: 100,
  sistemStatusu: 'bitti', nedenler: ['Bitmiş adımda gürültü'], maddeler: [], elle: null, onaylar: [], elleEksikler: [], gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [],
} satisfies AdimDurumuCevabi['adimlar'][number];
const DURUM = {
  emirId: 5, emirNo: 'UE-0005', urun: { kod: 'DNM-005', ad: 'Deneme flanş' }, adet: 40, teslim: null, durum: 'basladi', rotaYuzde: 50,
  hazirlik: { maddeler: [], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false },
  adimlar: [
    ADIM,
    {
      ...ADIM, isEmriId: 52, opNo: 20, ad: 'CNC freze', durum: 'bekliyor', yapilan: 0, yuzde: 0, sistemStatusu: 'program', nedenler: ['NC program eksik'],
      elle: { statu: 'malzeme', not: 'Çubuk bekleniyor', kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' },
    },
    { ...ADIM, isEmriId: 53, opNo: 30, ad: 'Taşlama', durum: 'bekliyor', yapilan: 0, yuzde: 0, sistemStatusu: 'program', nedenler: ['NC program eksik'] },
  ],
} satisfies AdimDurumuCevabi;
const isEmri = (opNo: number, ek: Partial<IsEmri> = {}): IsEmri => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Adım ${String(opNo)}`, tur: 'rota', ekAciklama: null,
  kaynak: { tur: 'makine', id: 4, kod: 'M-1', ad: 'Tezgah' }, istasyon: { id: 2, kod: 'IS-1', ad: 'İstasyon 1' }, ayarSuresiDk: '10', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null,
  bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, ...ek,
});
const ADIMLI: AdimliEmirAyrintisi = {
  id: 5, emirNo: 'UE-0005', urun: { id: 501, kod: 'DNM-005', ad: 'Deneme flanş' }, adet: 40, oncelik: 3, baslangic: null, teslim: null, durum: 'basladi', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: 3, tamamAdim: 1, siradaki: null, aciklama: null, acilma: '2026-10-06T08:00:00+00:00', surum: 4, eski: null,
  isEmirleri: [
    isEmri(10, { durum: 'tamam', saglamAdet: 40 }),
    isEmri(20, { kararBekliyor: 3, eksikAltParcalar: [{ ad: 'K1', malzeme: { id: 77, kod: 'DNM-ALT', ad: 'Deneme burç' } }] }),
    isEmri(30, { kaynak: { tur: 'fason', id: 41, kod: 'F-01', ad: 'Deneme kaplama' }, istasyon: null }),
  ],
};
const ILERLEME: EmirAyrintiCevabi['ilerleme'] = {
  esas: 'adim', rota: 33, adimlar: [
    { opNo: 10, ad: 'Testere kesim', dal: null, durum: 'tamam', hedef: 40, yapilan: 40, yuzde: 100 },
    { opNo: 20, ad: 'CNC freze', dal: null, durum: 'bekliyor', hedef: 40, yapilan: 0, yuzde: 0 },
  ],
};
// Adım tablosunu emir sayfası çizer (3581); üstteki modülün yerine her adım için satır veren yalın bir köprü verilir.
const parcalar: EmirParcalari = {
  sar: (icerik) => icerik,
  islemler: () => null,
  adimlar: (_id, tablo) => tablo({
    satirlar: [10, 20, 30].map((op) => ({
      opNo: op, ad: `Adım ${String(op)}`, adMetni: `Adım ${String(op)}`, fason: false, ekEtiketi: null, yer: null, baslangic: null,
      yedek: <span>yedek rozet</span>, ekle: null,
    })),
  }),
  malzeme: () => null,
};
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: () => <EmirAyrintisi parcalar={parcalar} /> }];
const yollar = {
  'GET /uretim-emirleri/5': () => json(200, { emir: EMIR, kayitlar: [], ilerleme: ILERLEME } satisfies EmirAyrintiCevabi),
  'GET /adimli-emirler/5/adim-durumu': () => json(200, DURUM),
  'GET /adimli-emirler/5': () => json(200, { emir: ADIMLI }),
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const tabloAl = () => screen.findByRole('table', { name: 'İş emirleri' });
const satirAl = (tablo: HTMLElement, op: number): HTMLElement =>
  tablo.querySelector<HTMLElement>(`tr[data-satir="${String(op)}"]`)!;

const durumDugmesi = (tablo: HTMLElement, op: number, durum: string) => within(satirAl(tablo, op)).findByRole('button', { name: new RegExp(`: durum ${durum}`) });

describe('Emir sayfasında adım satırı (3039, 3581)', () => {
  it('her adımda Adım Durumu statüsü; elle yazıldıysa kim yazdı; hazırlık eksiği satırda yinelenmez, durum penceresinde yazar; bitmiş adımda neden yok', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    expect(await durumDugmesi(tablo, 20, 'Malzeme bekliyor, elle')).toBeTruthy();
    expect(within(satirAl(tablo, 20)).getByText('elle · Deneme Müdür')).toBeTruthy();
    expect(await durumDugmesi(tablo, 10, 'Bitti')).toBeTruthy();
    expect(within(tablo).queryByText('NC program eksik')).toBeNull();
    expect(within(tablo).queryByText('yedek rozet')).toBeNull();
    expect(within(tablo).queryByRole('button', { name: /^Aç: / })).toBeNull();
    fireEvent.click(await durumDugmesi(tablo, 30, 'Program hazır değil'));
    const p = await screen.findByRole('dialog', { name: 'UE-0005 · OP 30 Taşlama · Durum' });
    expect(within(within(p).getByRole('list', { name: 'Neden bekliyor' })).getByText('NC program eksik')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    fireEvent.click(await durumDugmesi(tablo, 10, 'Bitti'));
    expect(within(await screen.findByRole('dialog', { name: 'UE-0005 · OP 10 Testere kesim · Durum' })).queryByText('Bitmiş adımda gürültü')).toBeNull();
  });

  it('4695 D5: girenden fazla sayılan adımda uyarı yazar, ötekilerde yoktur', async () => {
    const asan = { ...ADIMLI, isEmirleri: ADIMLI.isEmirleri.map((i) => ({ ...i, girenAsimi: i.opNo === 30 ? { giren: 11, sayilan: 13 } : null })) };
    sunucuKur(OKUYUCU, { ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: asan }) });
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    const uyarilar = await within(tablo).findAllByText('Giren 11, sayılan 13');
    expect(uyarilar.map((u) => u.closest('tr')?.dataset['satir'])).toEqual(['30']);
  }, 30000);

  it('4827: fasona fazla giden ve fason dönüşünde fazla bildirilen adet adımın yanında; gidiş yalnız yazıdır, dönüş ayrıntısını adımın bütün bildirimleriyle açar', async () => {
    const fason: NonNullable<IsEmri['fason']> = {
      gonderilen: 12, donenSaglam: 10, donenHurda: 0, hareketler: [],
      gidisFazlasi: { gonderilebilir: 10, giden: 12, fazla: 2, onay: { kisiAd: 'Deneme Depocu', zaman: '2026-12-23T08:00:00.000Z' } },
      donusFazlasi: { istenen: null, gerceklesen: null, birim: 'adet', fazla: null, bildirilen: 3, durum: 'acik', kabul: null },
    };
    const fazlali = { ...ADIMLI, isEmirleri: ADIMLI.isEmirleri.map((i) => (i.opNo === 30 ? { ...i, fason } : i)) };
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris'] }, {
      ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: fazlali }),
      'GET /stok/fazla': () => json(200, { belgeNo: 'UE-0005', kalemAdi: null, firmaAd: null, ozet: fason.donusFazlasi, hareketler: [], bildirimIdler: [] }),
    });
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    const satir = satirAl(tablo, 30);
    const gidis = await within(satir).findByText('Gidişte fazla +2 adet, kabul edildi');
    expect(gidis.closest('button')).toBeNull();
    expect(within(satir).getByText('Gönderilebilen 10, giden 12. Onaylayan: Deneme Depocu, 23.12.2026 11:00. Önceki adımın sayımı girilince kalkar.')).toBeTruthy();
    expect(within(satirAl(tablo, 20)).queryByText(/fazla/i)).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'OP 30: Fazla +3 adet. Ayrıntı' }));
    expect(await screen.findByRole('dialog', { name: 'UE-0005: fazla' })).toBeTruthy();
    expect(istekler.map((i) => i.yol).filter((y) => y.startsWith('/stok/fazla'))).toEqual(['/stok/fazla?isEmriId=53&adim=evet']);
  });

  it('1787c ve K21 a: karar bekleyen sayım ve eksik alt parça adımın yanında; fason adım yeriyle', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    expect(await within(tablo).findByText('Karar bekleyen 3')).toBeTruthy();
    expect(within(tablo).getByText('Alt parça bekleniyor: K1 DNM-ALT')).toBeTruthy();
    expect(within(tablo).getByText('Dış üretim: F-01 Deneme kaplama')).toBeTruthy();
  });

  it('4366: önceki adımın beklemesi sürüyorsa adımın yanında bekleme bitişi; alan yoksa yazı yok', async () => {
    const bekleyen = { ...ADIMLI, isEmirleri: ADIMLI.isEmirleri.map((i) => (i.opNo === 30 ? { ...i, beklemeBitisi: '2026-12-09T13:30:00.000Z' } : i)) };
    sunucuKur(OKUYUCU, { ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: bekleyen }) });
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    expect(await within(satirAl(tablo, 30)).findByText('Bekleme bitişi 09.12 16:30')).toBeTruthy();
    expect(within(satirAl(tablo, 20)).queryByText(/Bekleme bitişi/)).toBeNull();
  });

  it('"Şu an" kutusu sıradaki adımın statüsünü ve yazan kişiyi söyler', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac(ekran, '/uretim-emirleri/5');
    const ozet = await screen.findByRole('group', { name: 'Emrin özeti' });
    expect(await within(ozet).findByText('Sırada · Malzeme bekliyor · Deneme Müdür')).toBeTruthy();
    expect(within(ozet).getByText('OP 20 CNC freze')).toBeTruthy();
  });

  it('"Şu an" kutusu hazırlıkta duran adıma "Sırada" demez, nedenini yazar (5344)', async () => {
    const duran = { ...DURUM, adimlar: DURUM.adimlar.map((a) => (a.opNo === 20 ? { ...a, elle: null, sistemStatusu: 'durdu' as const, nedenler: ['Hazırlık durdu: ORN takım bekleme', 'NC program eksik'] } : a)) };
    sunucuKur(OKUYUCU, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, duran) });
    ac(ekran, '/uretim-emirleri/5');
    const ozet = await screen.findByRole('group', { name: 'Emrin özeti' });
    expect(await within(ozet).findByText('Hazırlık durdu: ORN takım bekleme')).toBeTruthy();
    expect(within(ozet).queryByText(/Sırada/)).toBeNull();
  });

  it('adımın menüsü yalnız emri yazanda (iç/fason); "Adım Durumu\'nda aç" yok, aynı tablo', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac(ekran, '/uretim-emirleri/5');
    await durumDugmesi(await tabloAl(), 20, 'Malzeme bekliyor');
    expect(screen.queryByRole('button', { name: /OP 20 .* işlemleri/ })).toBeNull();
    cleanup();
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu', 'uretim-emirleri.duzenle'] }, yollar);
    ac(ekran, '/uretim-emirleri/5');
    await durumDugmesi(await tabloAl(), 20, 'Malzeme bekliyor');
    fireEvent.click(await screen.findByRole('button', { name: 'OP 20 Adım 20 işlemleri' }));
    expect(screen.getByRole('menuitem', { name: 'Fasona al' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: "Adım Durumu'nda aç" })).toBeNull();
  });

  it('4695: eksik bitmiş adımın menüsünde "Bitişi geri al"; yalnız üretim yetkisiyle, adedi tamam ya da emri iptal adımda yok, biten emirde var', async () => {
    const eksik = { ...DURUM, adimlar: DURUM.adimlar.map((a) => (a.opNo === 10 ? { ...a, yapilan: 32 } : a)) };
    const uretici: typeof OKUYUCU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'terminal.uret'] };
    const menu = /OP 10 .* işlemleri/;
    const kur = async (oturum: typeof OKUYUCU, durum: AdimDurumuCevabi, komut = () => json(200, { emir: EMIR, uyari: 'OP 20 bitmiş; yeni parçalar oradan geçecekse onu da yeniden açın.' })) => {
      cleanup();
      const istekler = sunucuKur(oturum, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, durum), 'POST /adimli-emirler/5/is-emirleri/51/bitisi-geri-al': komut });
      ac(ekran, '/uretim-emirleri/5');
      await durumDugmesi(await tabloAl(), 20, 'Malzeme bekliyor');
      return istekler;
    };
    await kur(OKUYUCU, eksik);
    expect(screen.queryByRole('button', { name: menu })).toBeNull();
    await kur(uretici, DURUM);
    expect(screen.queryByRole('button', { name: menu })).toBeNull();
    await kur(uretici, { ...eksik, durum: 'iptal' });
    expect(screen.queryByRole('button', { name: menu })).toBeNull();
    await kur(uretici, { ...eksik, durum: 'bitti' });
    expect(await screen.findByRole('button', { name: menu })).toBeTruthy();

    const istekler = await kur(uretici, eksik);
    fireEvent.click(await screen.findByRole('button', { name: menu }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bitişi geri al (8 eksik)' }));
    expect(await screen.findByText(/Terminalden devam edilir\. OP 20 bitmiş/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol.endsWith('/bitisi-geri-al'))).toHaveLength(1);
  });

  it('4298: rotadan gelen dış kontrol adımı köprü satırında türüyle ve beklemesiyle; menüde yer değiştirme pasif, nedeniyle', async () => {
    const dis = { ...ADIMLI, isEmirleri: [
      isEmri(10, { durum: 'tamam', saglamAdet: 40 }),
      isEmri(20, { kaynak: { tur: 'fason', id: 41, kod: 'F-01', ad: 'Deneme kaplama' }, istasyon: null }),
      isEmri(30, { tip: { id: 9, ad: 'Giriş kalite kontrol', kod: 'GKK' }, kaynak: null, istasyon: null, kontrolDisi: true, terminGun: 2 }),
    ] };
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu', 'uretim-emirleri.duzenle'] },
      { ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: dis }) });
    ac(ekran, '/uretim-emirleri/5');
    const tablo = await tabloAl();
    const satir = satirAl(tablo, 30);
    expect(await within(satir).findByText('Dış kontrol · GKK')).toBeTruthy();
    expect(within(satir).getByText('bekleme 2 gün')).toBeTruthy();
    expect(within(satirAl(tablo, 20)).queryByText(/Dış kontrol/)).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'OP 30 Adım 30 işlemleri' }));
    const oge = screen.getByRole('menuitem', { name: 'Fasona al' });
    expect(oge.getAttribute('aria-disabled')).toBe('true');
    expect(within(oge).getByText('Dış kontrol; yeri rotadan gelir.')).toBeTruthy();
  });

  it('eski "Hazırlık durumu" adresi (?sekme=hazirlik) İş emirleri sekmesine gider; ayrı sekme yok', async () => {
    sunucuKur(OKUYUCU, yollar);
    ac(ekran, '/uretim-emirleri/5?sekme=hazirlik');
    await tabloAl();
    expect(screen.getByRole('tab', { name: 'İş emirleri' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: 'Hazırlık durumu' })).toBeNull();
  });
});

describe('Emir sayfasında SmartES rozeti (3346)', () => {
  const SMARTES = {
    emirler: [{
      emirId: 5, devreye: null,
      toplam: { durum: 'durdu', gonderilmez: null, gonderilen: 1, toplam: 2, opNo: 20, neden: 'SmartES reddetti: Kilitli' },
      adimlar: [
        { isEmriId: 51, opNo: 10, ad: 'Testere kesim', durum: 'gonderildi', gonderilmez: null, smartesNo: 'UE-0005-10', neden: null, yazilamayan: null },
        { isEmriId: 52, opNo: 20, ad: 'CNC freze', durum: 'durdu', gonderilmez: null, smartesNo: 'UE-0005-20', neden: 'SmartES reddetti: Kilitli', yazilamayan: null },
        { isEmriId: 53, opNo: 30, ad: 'Taşlama', durum: null, gonderilmez: 'esleme-yok', smartesNo: null, neden: null, yazilamayan: null },
      ],
    }],
  } satisfies SmartesEmirDurumlariCevabi;
  it('başlıkta "SmartES: Durdu" ve nereye gidileceği; adımda rozet, neden ve gitmeyen adımın nedeni', async () => {
    const istekler = sunucuKur(OKUYUCU, { ...yollar, 'GET /smartes/emir-durumlari': () => json(200, SMARTES) });
    ac(ekran, '/uretim-emirleri/5');
    const liste = await tabloAl();
    await within(liste).findAllByText('SmartES: Durdu');
    // Başlıkta (adım listesinin dışında) toplam rozet ve yetkisize "Yöneticiye bildirin".
    expect(screen.getAllByText('SmartES: Durdu').filter((e) => !liste.contains(e))).toHaveLength(1);
    expect(screen.getByText('Yöneticiye bildirin')).toBeTruthy();
    const satir = (op: number) => satirAl(liste, op);
    expect(within(satir(10)).getByText("SmartES'te").closest('[title]')?.getAttribute('title')).toBe('SmartES iş emri UE-0005-10');
    // Durum hücresindeki küçük rozet (dar kapta) ve SmartES sütunu: ikisi de satırdadır.
    expect(within(satir(20)).getAllByText('SmartES: Durdu').length).toBeGreaterThanOrEqual(1);
    expect(within(satir(20)).getByText('SmartES reddetti: Kilitli')).toBeTruthy();
    expect(within(satir(30)).getByText("SmartES'e gitmez").getAttribute('title')).toMatch(/eşlemesi yok/);
    // Başlık ve satırlar tek istekle okunur.
    expect(istekler.filter((i) => i.yol.startsWith('/smartes/emir-durumlari')).map((i) => i.yol)).toEqual(['/smartes/emir-durumlari?emir=5']);
  });
  it('gönderen kişide başlık ve adım rozeti menü açar; adımın penceresi yalnız o adımı gösterir ve gönderir', async () => {
    const gonderen = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.emir-ac' as const] };
    const satiri = (isEmriId: number, opNo: number, ad: string) => ({ isEmriId, opNo, ad, hal: 'degisti' as const, smartesNo: `UE-0005-${String(opNo)}`, farklar: [{ alan: 'Adet', eski: '30', yeni: '40' }], neden: null, parca: null, makineler: null });
    const istekler = sunucuKur(gonderen, {
      ...yollar, 'GET /smartes/emir-durumlari': () => json(200, SMARTES), 'POST /smartes/gonder': () => json(200, { istenen: 1, atlanan: [] }),
      'GET /smartes/gonderim/5': () => json(200, {
        emirId: 5, emirNo: 'UE-0005', baglantiAcik: true, elle: true, urun: { kod: null, ad: null }, adimlar: [satiri(51, 10, 'Testere kesim'), satiri(52, 20, 'CNC freze')],
      } satisfies SmartesGonderimOnizlemesi),
    });
    ac(ekran, '/uretim-emirleri/5');
    const liste = await tabloAl();
    fireEvent.click((await within(satirAl(liste, 20)).findAllByRole('button', { name: 'OP 20 SmartES işlemleri' }))[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: /SmartES'e gönder|Değişikliği gönder/ }));
    const pencere = await screen.findByRole('dialog', { name: /UE-0005: SmartES'e gönder/ });
    await within(pencere).findByRole('checkbox', { name: 'OP 20 CNC freze' });
    expect(within(pencere).queryByRole('checkbox', { name: 'OP 10 Testere kesim' })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: '1 adımı gönder' }));
    await waitFor(() => { expect(istekler.filter((i) => i.yol === '/smartes/gonder').map((i) => i.govde)).toEqual([{ isEmirleri: [52] }]); });
    expect(screen.getAllByRole('button', { name: 'SmartES işlemleri' }).filter((e) => !liste.contains(e))).toHaveLength(1);
  });
  it('Test T2: başlıkta gönderilmiş emrin ipucu "N/M adım SmartES\'te"; gönderilmeyen emirde başlık rozeti yok', async () => {
    const gitti = { ...SMARTES.emirler[0]!, toplam: { durum: 'gonderildi', gonderilmez: null, gonderilen: 2, toplam: 3, opNo: null, neden: null } } as const;
    sunucuKur(OKUYUCU, { ...yollar, 'GET /smartes/emir-durumlari': () => json(200, { emirler: [gitti] } satisfies SmartesEmirDurumlariCevabi) });
    ac(ekran, '/uretim-emirleri/5');
    const liste = await tabloAl();
    await within(liste).findAllByText('SmartES: Durdu');
    const baslik = screen.getAllByText("SmartES'te").filter((e) => !liste.contains(e));
    expect(baslik).toHaveLength(1);
    expect(baslik[0]!.closest('[title]')?.getAttribute('title')).toBe("2/3 adım SmartES'te");
    cleanup();
    vi.unstubAllGlobals();
    const gitmez = { ...SMARTES.emirler[0]!, toplam: { durum: null, gonderilmez: 'esleme-yok', gonderilen: 0, toplam: 0, opNo: null, neden: null } } as const;
    sunucuKur(OKUYUCU, { ...yollar, 'GET /smartes/emir-durumlari': () => json(200, { emirler: [gitmez] } satisfies SmartesEmirDurumlariCevabi) });
    ac(ekran, '/uretim-emirleri/5');
    const liste2 = await tabloAl();
    await within(liste2).findAllByText('SmartES: Durdu');
    const disarida = [...document.querySelectorAll('.tc-smartes-rozet, .tc-smartes-rozet-yok')].filter((e) => !liste2.contains(e));
    expect(disarida).toHaveLength(0);
    expect(screen.queryByText('—', { selector: '.tc-smartes-rozet-yok' })).toBeNull();
  });
  it('4619: SmartES\'ten alınan emirde başlık ve bağlı adım "SmartES\'ten", bağsız adım "CORE\'da sayılır"; "Sırada" hiç yok', async () => {
    const alinan = {
      emirId: 5, devreye: null,
      toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 20, neden: 'Geçmiş sayım okunuyor' },
      adimlar: [
        { isEmriId: 51, opNo: 10, ad: 'Testere kesim', durum: null, gonderilmez: 'core-adimi', smartesNo: null, neden: null, yazilamayan: null },
        { isEmriId: 52, opNo: 20, ad: 'CNC freze', durum: 'smartesten', gonderilmez: null, smartesNo: 'ORN-W4619', neden: 'Geçmiş sayım okunuyor', yazilamayan: null },
        { isEmriId: 53, opNo: 30, ad: 'Taşlama', durum: null, gonderilmez: 'core-adimi', smartesNo: null, neden: null, yazilamayan: null },
      ],
    } satisfies SmartesEmirDurumlariCevabi['emirler'][number];
    // Gönderme yetkisi olan kişide de SmartES'ten gelen emrin rozetleri menü açmaz.
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.emir-ac'] }, { ...yollar, 'GET /smartes/emir-durumlari': () => json(200, { emirler: [alinan] } satisfies SmartesEmirDurumlariCevabi) });
    ac(ekran, '/uretim-emirleri/5');
    const liste = await tabloAl();
    const satir = (op: number) => satirAl(liste, op);
    await within(satir(20)).findAllByText("SmartES'ten");
    expect(within(satir(20)).getAllByText("SmartES'ten")[0]!.closest('[title]')?.getAttribute('title')).toBe('SmartES iş emri ORN-W4619');
    expect(within(satir(10)).getByText("CORE'da sayılır").getAttribute('title')).toMatch(/SmartES iş emri yok/);
    expect(within(satir(30)).getByText("CORE'da sayılır")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /SmartES işlemleri/ })).toBeNull();
    const baslik = screen.getAllByText('SmartES yönetiyor').filter((e) => !liste.contains(e));
    expect(baslik).toHaveLength(1);
    expect(baslik[0]!.closest('[title]')?.getAttribute('title')).toBe("Emir SmartES'ten alındı; SmartES'e gönderilmez · Geçmiş sayım okunuyor");
    expect(within(satir(20)).getByText('Geçmiş sayım okunuyor')).toBeTruthy();
    // Dar ekranda ipucu okunmaz: başlıkta da görünür metin.
    expect(screen.getAllByText('Geçmiş sayım okunuyor').filter((e) => !liste.contains(e))).toHaveLength(1);
    // Emrin kendi "Sırada" özeti başka şeydir; SmartES rozetlerinde "Sırada" yok.
    expect([...document.querySelectorAll('.tc-smartes-rozet, .tc-smartes-hucre')].some((e) => /Sırada/.test(e.textContent ?? ''))).toBe(false);
  });
  it('okunamazsa "Okunamadı" yazar, gönderilmez ile karışmaz', async () => {
    sunucuKur(OKUYUCU, { ...yollar, 'GET /smartes/emir-durumlari': () => json(500, { kod: 'SUNUCU', mesaj: 'x' }) });
    ac(ekran, '/uretim-emirleri/5');
    const liste = await tabloAl();
    await screen.findAllByText('SmartES: okunamadı');
    expect(screen.getAllByText('SmartES: okunamadı').filter((e) => !liste.contains(e))).toHaveLength(1);
    expect(within(liste).queryByText('SmartES: okunamadı')).toBeNull();
    expect(screen.queryByText("SmartES'e gitmez")).toBeNull();
  });
  it('emri okuma yetkisi olmayan (yalnız Adım Durumu) için istek atılmaz, rozet yok', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: ['sayfa.adim-durumu'] }, yollar);
    ac(ekran, '/uretim-emirleri/5');
    await screen.findByText('UE-0005');
    expect(istekler.some((i) => i.yol.startsWith('/smartes/'))).toBe(false);
    expect(screen.queryByText(/SmartES/)).toBeNull();
  });
});

// 4282 D6: partilere dağıtılmış ana emir (üst kayıt) üretmez; adımları partilerde yürür. Tablo satırları durum ve hazırlık yerine
// "Partilerde" yazar; hazırlık çipleri, adım sayaçları, emir geneli ve ayrıntı açılmaz. Üst kaydı üstteki modül bildirir.
describe('üst kayıtta adım tablosu (4282)', () => {
  const ustParcalar = (ustKayit: boolean): EmirParcalari => ({
    ...parcalar,
    adimlar: (_id, tablo) => tablo({
      ustKayit,
      satirlar: [10, 20, 30].map((op) => ({ opNo: op, ad: `Adım ${String(op)}`, adMetni: `Adım ${String(op)}`, fason: false, ekEtiketi: null, yer: null, baslangic: null, yedek: null, ekle: null })),
    }),
  });
  const DURUM_EKSIK = {
    ...DURUM,
    hazirlik: { ...DURUM.hazirlik, maddeler: [{ madde: 'malzeme', durum: 'eksik', isEmriDuzeyi: false }] },
    adimlar: DURUM.adimlar.map((a) => ({ ...a, maddeler: [{ madde: 'malzeme', hal: 'eksik' }] })),
  } as unknown as AdimDurumuCevabi;
  const kur = async (ustKayit: boolean) => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.duzenle'] }, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, DURUM_EKSIK) });
    ac([{ yol: '/uretim-emirleri/:id', ekran: () => <EmirAyrintisi parcalar={ustParcalar(ustKayit)} /> }], '/uretim-emirleri/5');
    const tablo = await tabloAl();
    if (ustKayit) await within(satirAl(tablo, 20)).findByText('Partilerde'); else await durumDugmesi(tablo, 20, 'Malzeme bekliyor');
    // Satır menüsü ve statü ayrı okumalardan gelir; yokluğu ölçmeden önce ikisi de yanıtlanmış olsun.
    await waitFor(() => { expect(istekler.filter((i) => i.yol === '/adimli-emirler/5' || i.yol === '/adimli-emirler/5/adim-durumu')).toHaveLength(2); });
    await act(async () => { await Promise.resolve(); });
    return tablo;
  };
  it('her satır "Partilerde"; hazırlık, kontrol, son durum ve sağlam sütunu, durum süzgeci ve satır menüsü yok', async () => {
    const tablo = await kur(true);
    for (const op of [10, 20, 30]) {
      const s = satirAl(tablo, op);
      expect(within(s).getByText('Partilerde')).toBeTruthy();
      expect(within(s).queryByRole('button')).toBeNull();
    }
    for (const ad of ['Son durum', 'Hazırlık', 'Kontrol', 'Sağlam']) expect(within(tablo).queryByRole('columnheader', { name: new RegExp(ad) }), ad).toBeNull();
    expect(screen.queryByRole('list', { name: 'Duruma göre süz' })).toBeNull();
  });
  it('üst kayıt değilse aynı veriyle statü ve hazırlık çizilir (karşılaştırma)', async () => {
    const tablo = await kur(false);
    expect(within(tablo).queryByText('Partilerde')).toBeNull();
    for (const ad of ['Son durum', 'Hazırlık', 'Kontrol', 'Sağlam']) expect(within(tablo).getByRole('columnheader', { name: new RegExp(ad) }), ad).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Duruma göre süz' })).toBeTruthy();
    expect(within(satirAl(tablo, 20)).getByRole('button', { name: 'OP 20 hazırlık: 0 / 1' })).toBeTruthy();
    expect(await within(satirAl(tablo, 30)).findByRole('button', { name: /işlemleri$/ })).toBeTruthy();
  });
});

// 4282 D7: üretim emri sayfasının kimlik satırı ve özet kartları üst kayıtta adedi ve ilerlemeyi partilerden yazar; "Şu an" bir adımı göstermez.
describe('üst kayıtta emir sayfası özeti (4282 D7)', () => {
  const bilgi = (ad: string) => { fireEvent.click(screen.getByRole('tab', { name: 'Bilgi' })); return within(screen.getByRole('region', { name: 'Emir bilgileri' })).getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent; };
  const kur = async (ustKayit: boolean) => {
    const emir = ustKayit ? { ...EMIR, adet: 0, ustKayit: true } : EMIR;
    sunucuKur(OKUYUCU, {
      ...yollar,
      'GET /uretim-emirleri/5': () => json(200, { emir, kayitlar: [], ilerleme: ILERLEME, partiOzeti: ustKayit ? { parti: 2, adet: 40 } : null } satisfies EmirAyrintiCevabi),
    });
    ac(ekran, '/uretim-emirleri/5');
    return screen.findByRole('group', { name: 'Emrin özeti' });
  };
  it('üst kayıt: "2 parti, 40 adet", rota ilerlemesi partilerde, şu an "Partilerde üretilir"; adet bir kez yazılır, OP yok', async () => {
    const ozet = await kur(true);
    expect(screen.getByText('Üst kayıt, partilerde üretilir')).toBeTruthy();
    expect(screen.getAllByText('2 parti, 40 adet')).toHaveLength(1);
    expect(within(ozet).getAllByText('Partilerde')).toHaveLength(2);
    expect(within(ozet).getByText('Partilerde üretilir')).toBeTruthy();
    expect(within(ozet).getByText('Partilerden biri başladı')).toBeTruthy();
    expect(within(ozet).queryByRole('progressbar')).toBeNull();
    expect(within(ozet).queryByText(/^OP /)).toBeNull();
    expect([bilgi('Emir adedi'), bilgi('İstasyon')]).toEqual(['2 parti, 40 adet', 'Partilerde']);
  });
  it('öbür emirde adet ve istasyon kendisinin; biten ürün, rota yüzdesi ve şu anki adım', async () => {
    const ozet = await kur(false);
    expect(screen.queryByText('Üst kayıt, partilerde üretilir')).toBeNull();
    expect(within(ozet).getByRole('progressbar', { name: 'Rota yüzde 33' })).toBeTruthy();
    expect(within(ozet).queryByText(/^Partilerde/)).toBeNull();
    expect([bilgi('Emir adedi'), bilgi('İstasyon')]).toEqual(['40', 'Deneme Tezgah 1']);
  });
});
