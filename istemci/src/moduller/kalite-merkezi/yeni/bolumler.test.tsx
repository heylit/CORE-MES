import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import { bolumSekmeleri, GORUNUMLER, gorunumYolu } from './sekmeler.ts';
import { eskiAdresinYeri, tasinanYer } from './tasinan.ts';
import { MUHENDIS, OKUYAN, YONETICI, kmAc, kmAdresi, kmAramasi, kmGeri, kmGit, type SunucuSecenegi, type TestKayitlari, type TestKullanicisi } from './test-ortak.tsx';

// 5365: yirmi dört sayfa sekiz sayfada. H1: eski adreslerin hepsi doğru yeri açar. H2: kişi önce gördüğünü yine görür, yetki sayfasına düşmez.
// H4: her sayfanın yeri vardır. H5: bildirimdeki eski adres kaydı açar.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ now: SABIT_AN, toFake: ['Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const ek = (k: TestKullanicisi, ...islemler: Islem[]): TestKullanicisi => ({ ...k, kullanici: { ...k.kullanici, islemler: [...k.kullanici.islemler, ...islemler] } });
const TAM = ek(YONETICI, 'sayfa.kalite-merkezi', 'sayfa.kalibrasyon', 'kisiler.rol-yonet', 'ayarlar.yaz');
// Ölçü aletlerini gören, Kalite Merkezi'ni görmeyen kişi (5679).
const YALNIZ_ALET: TestKullanicisi = { kullanici: { id: 7, ad: 'Deneme Alet', islemler: ['sayfa.kalibrasyon'] }, yonetici: false };
// Kalibrasyon modülünün kendi uçları (ekranı Kalite Merkezi çizer).
const ALETLER = [{ id: 12, no: 'ORN-K-12', turId: 1, tur: 'Kumpas', ad: null, olcmeAraligi: null, yer: null, periyotGun: 365, kullanimDisi: false, kullanimDisiNedeni: null, sonKalibrasyon: null, vade: null, kalanGun: null, durum: 'kayit-yok', surum: 1 }];
const aletUclari: SunucuSecenegi = { uc: (_yontem, yol) => {
  if (yol === '/olcu-aletleri') return new Response(JSON.stringify({ aletler: ALETLER, ozet: { vadesiGecen: 0, yaklasan: 0 } }));
  if (yol === '/olcu-aletleri/12') return new Response(JSON.stringify({ ...ALETLER[0], sonKayitlar: [], kayitSayisi: 0, yenidenKullanilabilir: false }));
  if (yol === '/olcu-aleti-turleri') return new Response(JSON.stringify({ turler: [{ id: 1, ad: 'Kumpas', aktif: true, aletSayisi: 1, surum: 1 }] }));
  return null;
} };

const ALET = ['Ölçü aletleri', 'Alet türleri'];

// Menünün eski adreslerinin hepsi: [adres, açılan yer]. Kendi adresinde kalan görünümün yeri kendisidir.
const ADRESLER: readonly (readonly [string, string])[] = [
  ['', '/kalite-merkezi'],
  ...['giris-kontrolu', 'hatali-parcalar', 'bakilacak-isler', 'is-emirleri', 'uygunsuzluklar', 'parcalar', 'cihazlar', 'alet-turleri', 'kayitlar', 'gostergeler'].map((g) => [g, `/kalite-merkezi/${g}`] as const),
  ['lot-kabul', '/kalite-merkezi/is-emirleri'],
  ['muayeneler', '/kalite-merkezi?suzgec=olcum'],
  ['muayeneler?ara=ORN-1', '/kalite-merkezi?suzgec=olcum&ara=ORN-1'],
  ['biten-muayeneler', '/kalite-merkezi/kayitlar?suzgec=muayene'],
  ['belgeler?ara=ORN-B', '/kalite-merkezi/kayitlar?suzgec=belge&ara=ORN-B'],
  ['formlar', '/kalite-merkezi/kayitlar?suzgec=form'],
  ['dof', '/kalite-merkezi/uygunsuzluklar?suzgec=dof'],
  ['vir', '/kalite-merkezi/uygunsuzluklar?suzgec=musteri'],
  ['resimler', '/kalite-merkezi/parcalar'],
  ['ppap', '/kalite-merkezi/parcalar?suzgec=ppap'],
  ['olcum-analizi', '/kalite-merkezi/parcalar'],
  ['tedarikciler?ara=ORN', '/kalite-merkezi/gostergeler?ara=ORN'],
  ['kutuphane', '/kalite-merkezi?pencere=isaretler'],
  ['terimler', '/kalite-merkezi?pencere=terimler'],
  ['degisiklik-izi', '/denetim/kalite-kayitlari'],
  ['arsiv', '/kalite-merkezi'],
  ['kullanicilar', '/personel/sistem-yetkileri'],
  ['ayarlar', '/ayarlar?bolum=kalite&konu=kalite-ortak-baslik'],
  ['olmayan', '/kalite-merkezi'],
];

const sekmeAdlari = (): (string | null)[] => within(screen.getByRole('tablist', { name: 'Bölümün sayfaları' })).getAllByRole('tab').map((s) => s.textContent);
const yer = (): string => kmAdresi() + decodeURIComponent(kmAramasi());

describe('H1: eski adresler', () => {
  it.each(ADRESLER)('/kalite-merkezi/%s', async (gorunum, beklenen) => {
    kmAc(gorunum, TAM, {}, aletUclari);
    await waitFor(() => { expect(yer()).toBe(beklenen); });
  });

  // Kaydı ve yeni kayıt formunu açan eski bağlantılar: bildirim, yer imi, öteki modüllerin bağlantısı.
  it.each([
    ['muayeneler', '?ac=m1', '/kalite-merkezi/kayitlar?ac=m1'],
    ['biten-muayeneler', '?ac=m3', '/kalite-merkezi/kayitlar?ac=m3'],
    ['muayeneler', '?yeni=1&tur=Giriş&parcaNo=ORN-1', '/kalite-merkezi/kayitlar?yeni=1&tur=muayene&parcaNo=ORN-1&muayeneTuru=Giriş'],
    ['lot-kabul', '?ac=lot_1', '/kalite-merkezi/kayitlar?ac=lot_1'],
    ['lot-kabul', '?yeni=1', '/kalite-merkezi/is-emirleri'],
    ['belgeler', '?ac=b1', '/kalite-merkezi/kayitlar?ac=b1'],
    ['belgeler', '?yeni=1', '/kalite-merkezi/kayitlar?yeni=1&tur=belge'],
    ['formlar', '?ac=f1', '/kalite-merkezi/kayitlar?ac=f1'],
    ['formlar', '?yeni=1&kod=KF-09', '/kalite-merkezi/kayitlar?yeni=1&kod=KF-09'],
    ['dof', '?ac=c1', '/kalite-merkezi/uygunsuzluklar?ac=c1'],
    ['dof', '?yeni=1', '/kalite-merkezi/uygunsuzluklar?yeni=1&tur=dof'],
    ['vir', '?ac=v1', '/kalite-merkezi/uygunsuzluklar?ac=v1'],
    ['vir', '?yeni=1', '/kalite-merkezi/uygunsuzluklar?suzgec=musteri'],
    ['ppap', '?ac=12', '/kalite-merkezi/parcalar?dosya=12'],
    ['ppap', '?yeni=1', '/kalite-merkezi/parcalar?yeni=1&tur=ppap'],
    ['tedarikciler', '?ac=s1', '/kalite-merkezi/gostergeler?ac=s1'],
    ['tedarikciler', '?yeni=1', '/kalite-merkezi/gostergeler?yeni=1'],
  ])('%s%s', (gorunum, sorgu, beklenen) => {
    expect(decodeURIComponent(eskiAdresinYeri(gorunum, sorgu, () => true))).toBe(beklenen);
  });

  it('Object.prototype adı da bilinmeyen adrestir', () => {
    expect(eskiAdresinYeri('constructor', '', () => true)).toBe('/kalite-merkezi');
  });

  it('terimler ve resim işaretleri pencerede açılır; kapanınca adres temizlenir', async () => {
    for (const [adres, ad] of [['terimler', 'Kalite terimleri'], ['kutuphane', 'Resim işaretleri ve bayraklar']] as const) {
      kmAc(adres, OKUYAN);
      const pencere = await screen.findByRole('dialog', { name: ad });
      fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(yer()).toBe('/kalite-merkezi');
      cleanup();
    }
  });
});

describe('menü', () => {
  it('şeritteki sayfalar ve sırası; yaşayan her görünümün maddesi vardır, kalkan sayfa adıyla aranınca bulunur', () => {
    const maddeler = KALITE_MERKEZI_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => ({ baslik: m.baslik, yol: m.yol, gizli: 'gizli' in m })));
    expect(maddeler.filter((m) => !m.gizli).map((m) => m.baslik)).toEqual(['İşler', 'Üretim emirleri', 'Giriş kontrolü (GKK)', 'Uygunsuzluk', 'Parçalar', 'Ölçü aletleri', 'Kayıtlar', 'Göstergeler']);
    const yollar = maddeler.map((m) => m.yol);
    expect(GORUNUMLER.map((g) => gorunumYolu(g.anahtar)).filter((y) => !(yollar as string[]).includes(y))).toEqual([]);
    const adlar = maddeler.map((m) => m.baslik).join(' ');
    for (const ad of ['muayene', 'DÖF', '8D', 'VIR', 'PPAP', 'GKK', 'Belgeler', 'Formlar', 'Tedarikçiler', 'Terimler', 'Teknik kütüphane', 'Ölçüm analizi', 'Resim ve modeller']) expect(adlar).toContain(ad);
    expect(adlar).not.toMatch(/lot kabul/i);
  });

  it('sekme yalnız ölçü aletleri ile türleri arasındadır; türü göremeyen kişide çizilmez', async () => {
    const adlar = (k: TestKullanicisi, g: Parameters<typeof bolumSekmeleri>[0]) => bolumSekmeleri(g, (i) => k.kullanici.islemler.includes(i)).map((s) => s.baslik);
    expect(adlar(TAM, 'cihazlar')).toEqual(ALET);
    expect(adlar(OKUYAN, 'cihazlar')).toEqual(['Ölçü aletleri']);
    expect(GORUNUMLER.filter((g) => !['cihazlar', 'alet-turleri'].includes(g.anahtar)).flatMap((g) => adlar(TAM, g.anahtar))).toEqual([]);
    kmAc('cihazlar', OKUYAN);
    expect(await screen.findByRole('heading', { name: 'Ölçü aletleri' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Bölümün sayfaları' })).toBeNull();
  });
});

describe('H2: kaydı başka sayfada duran görünümler', () => {
  const herSey = () => true;
  const hicbiri = () => false;
  it('o sayfayı açamayan kişi yönlenmez, salt okunur görünümü kullanır', async () => {
    expect(tasinanYer('cihazlar', { ac: 'kal-12' }, hicbiri)).toBeNull();
    kmAc('kullanicilar', OKUYAN);
    expect(await screen.findByRole('heading', { name: 'Kalite işleri' })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
  });

  it('5364: değişiklik izinin eski adresi aramasıyla Denetim Kaydı listesini açar', async () => {
    kmAc('degisiklik-izi?ara=ORN-U%201', OKUYAN);
    await waitFor(() => { expect(kmAdresi()).toBe('/denetim/kalite-kayitlari'); });
    expect(kmAramasi()).toBe('?ara=ORN-U%201');
  });

  it('5364: ayarların eski adresi Sistem Ayarları > Kalite konusunu açar; ayar yazamayan İşler\'e gider', async () => {
    kmAc('ayarlar', TAM);
    await waitFor(() => { expect(kmAdresi() + kmAramasi()).toBe('/ayarlar?bolum=kalite&konu=kalite-ortak-baslik'); });
    cleanup();
    kmAc('ayarlar', MUHENDIS);
    expect(await screen.findByRole('heading', { name: 'Kalite işleri' })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
  });

  it('H5: aletin eski adresi aynı aleti burada açar', async () => {
    expect(tasinanYer('cihazlar', { ac: 'kal-12' }, herSey)).toBe('/kalite-merkezi/cihazlar?alet=12');
    expect(tasinanYer('cihazlar', { ac: 'eski-1' }, herSey)).toBeNull();
    kmAc('cihazlar?ac=kal-12', TAM, {}, aletUclari);
    expect(await screen.findByRole('dialog', { name: /ORN-K-12/ })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar');
    expect(kmAramasi()).toBe('?alet=12');
  });
});

describe('5679: ölçü aletleri Kalite Merkezi içinde', () => {
  it('kaydı gören kişi aletleri burada yönetir; sekme türlere geçer', async () => {
    kmAc('cihazlar', ek(TAM, 'kalibrasyon.yaz'), {}, aletUclari);
    expect(await screen.findByText('ORN-K-12')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Alet ekle' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Eski cihaz kayıtları' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Alet türleri' }));
    expect(await screen.findByRole('table', { name: 'Alet türleri' })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/alet-turleri');
  });

  it('`?yeni=1` alet formunu açar; kapanınca adres temizlenir ve form yeniden açılmaz', async () => {
    kmAc('cihazlar?yeni=1', ek(TAM, 'kalibrasyon.yaz'), {}, aletUclari);
    const form = await screen.findByRole('dialog');
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(kmAramasi()).toBe('');
  });

  it('aletle eşleşmeyen eski cihaz kaybolmaz: aletlerin altında listelenir, geçmişi açılır', async () => {
    kmAc('cihazlar?ac=eski-1', TAM, { dev: [{ _id: 'eski-1', kod: 'ORN-ESKI-1', ad: 'ORN eski mastar', kalibrasyondaYok: true }, { _id: 'kal-12', kod: 'ORN-K-12' }] }, aletUclari);
    expect(await screen.findByRole('dialog', { name: /ORN-ESKI-1/ })).toBeTruthy();
    const eski = screen.getByRole('table', { name: 'Eski cihaz kayıtları' });
    expect(within(eski).getByText('ORN-ESKI-1')).toBeTruthy();
    expect(within(eski).queryByText('ORN-K-12')).toBeNull();
  });

  it("Kalite Merkezi'ni görmeyen kişi yalnız ölçü aletlerini açar; kalite uçları sorulmaz", async () => {
    const { fetch } = kmAc('', YALNIZ_ALET, {}, aletUclari);
    expect(await screen.findByText('ORN-K-12')).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar');
    expect(sekmeAdlari()).toEqual(ALET);
    fireEvent.click(screen.getByRole('tab', { name: 'Alet türleri' }));
    expect(await screen.findByRole('table', { name: 'Alet türleri' })).toBeTruthy();
    expect(fetch.mock.calls.map(([adres]) => adres).filter((a) => a.includes('/kalite-merkezi/'))).toEqual([]);
  });

  it.each<Islem>(['sayfa.kalite-merkezi', 'kalite-merkezi.oku'])("Kalite Merkezi'nin iki yetkisinden yalnız biri (%s) yetmez: yalnız ölçü aletleri çizilir, kalite uçları sorulmaz", async (tek) => {
    const { fetch } = kmAc('', ek(YALNIZ_ALET, tek), {}, aletUclari);
    expect(await screen.findByText('ORN-K-12')).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar');
    expect(sekmeAdlari()).toEqual(ALET);
    expect(fetch.mock.calls.map(([adres]) => adres).filter((a) => a.includes('/kalite-merkezi/'))).toEqual([]);
  });

  it('ölçü aleti yetkisi olmayan kişi salt okunur listeyi görür; alet eklenmez, kalibrasyon uçları sorulmaz', async () => {
    const { fetch } = kmAc('cihazlar', OKUYAN, { dev: [{ _id: 'kal-12', kod: 'ORN-K-12', ad: 'ORN kumpas' }] }, aletUclari);
    const liste = await screen.findByRole('table', { name: 'Ölçü aletleri' });
    expect(within(liste).getByText('ORN-K-12')).toBeTruthy();
    expect(within(liste).getByRole('button', { name: 'Geçmiş' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Alet ekle' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Alet türleri' })).toBeNull();
    expect(fetch.mock.calls.map(([adres]) => adres).filter((a) => a.startsWith('/api/olcu-alet'))).toEqual([]);
  });
});

describe('muayenenin yeri', () => {
  const KAYITLAR_: TestKayitlari = { insp: [
    { _id: 'm1', no: 'MUA-2026-0001', tarih: '2026-03-01', tur: 'Giriş', parcaNo: 'ORN-1', sonuc: 'Devam ediyor' },
    { _id: 'm2', no: 'MUA-2026-0002', tarih: '2026-03-01', tur: 'Giriş', parcaNo: 'ORN-2', sonuc: 'Beklemede' },
    { _id: 'm3', no: 'MUA-2026-0003', tarih: '2026-03-01', tur: 'Final', parcaNo: 'ORN-3', sonuc: 'Kabul' },
    { _id: 'm4', no: 'MUA-2026-0004', tarih: '2026-03-01', tur: 'Final', parcaNo: 'ORN-4', sonuc: 'Ret' },
  ] };

  it('süren ve belgesi eksik olan İşler\'de, kararı verilen Kayıtlar\'da; dördü de görünür', async () => {
    kmAc('muayeneler', YONETICI, KAYITLAR_);
    expect(await screen.findByText('ORN-1')).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
    // Belgesi eksik olan ürün kararı bekler; Ölçüm süzgecinde değil, listenin bütünündedir.
    fireEvent.click(screen.getByRole('button', { name: /^Tümü/ }));
    expect(await screen.findByText('ORN-2')).toBeTruthy();
    expect(screen.queryByText('ORN-3')).toBeNull();
    cleanup();
    kmAc('biten-muayeneler', YONETICI, KAYITLAR_);
    expect(await screen.findByText('MUA-2026-0003')).toBeTruthy();
    expect(screen.getByText('MUA-2026-0004')).toBeTruthy();
    expect(screen.queryByText('MUA-2026-0001')).toBeNull();
  });

  it('H5: bağlantı kaydın bugünkü hâlini açar: biten kaydı pencerede, süreni yazanda formda, okuyanda raporda', async () => {
    kmAc('muayeneler?ac=m3', YONETICI, KAYITLAR_);
    expect(await screen.findByRole('dialog', { name: /MUA-2026-0003/ })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/kayitlar');
    cleanup();
    for (const kimlik of ['m1', 'm2']) {
      kmAc(`muayeneler?ac=${kimlik}`, YONETICI, KAYITLAR_);
      expect(await screen.findByRole('dialog', { name: `MUA-2026-000${kimlik.slice(1)} düzenle` })).toBeTruthy();
      cleanup();
    }
    kmAc('muayeneler?ac=m1', OKUYAN, KAYITLAR_);
    expect(await screen.findByRole('dialog', { name: 'MUA-2026-0001 raporu' })).toBeTruthy();
  });

  it('yanlış açılan süren muayeneyi yalnız yönetici, işin penceresinden siler', async () => {
    const s = kmAc('muayeneler', YONETICI, KAYITLAR_);
    fireEvent.click(await screen.findByText('ORN-1'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sil' }));
    const onay = await screen.findByRole('dialog', { name: 'Kaydı sil' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    await waitFor(() => { expect(s.fetch.mock.calls.some(([a, i]) => a.includes('/m1') && ['DELETE', 'POST'].includes((i as RequestInit | undefined)?.method ?? ''))).toBe(true); });
    cleanup();
    kmAc('muayeneler', MUHENDIS, KAYITLAR_);
    fireEvent.click(await screen.findByText('ORN-1'));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByRole('button', { name: 'Devam et' })).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Sil' })).toBeNull();
  });

  it('H3: geri tuşu yönlenmeden önceki sayfaya döner', async () => {
    kmAc('parcalar', TAM, KAYITLAR_);
    await screen.findByRole('table', { name: 'Parçalar' });
    for (const [adres, hedef] of [['muayeneler?ac=m3', '/kalite-merkezi/kayitlar'], ['kullanicilar', '/personel/sistem-yetkileri']] as const) {
      kmGit(adres);
      await waitFor(() => { expect(kmAdresi()).toBe(hedef); });
      kmGeri();
      await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/parcalar'); });
    }
  });
});
