import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import { bolumSekmeleri, GORUNUMLER, gorunumYolu } from './sekmeler.ts';
import { eskiAdresinYeri, tasinanYer } from './tasinan.ts';
import { MUAYENECI, MUHENDIS, OKUYAN, YONETICI, kmAc, kmAdresi, kmAramasi, kmGeri, kmGit, type SunucuSecenegi, type TestKayitlari, type TestKullanicisi } from './test-ortak.tsx';

// 4877 D5: 24 sayfa altı bölümde (5682: üretim emirleri kendi bölümünde). H1: eski adreslerin hepsi doğru yeri açar. H2: kişi önce gördüğünü yine görür, yetki sayfasına düşmez.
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

const ISLER = ['Kalite işleri', 'Giriş kontrolü (GKK)', 'Hatalı parçalar', 'Lot kabul (AQL)', 'Muayeneler'];
const PARCA = ['Parçalar', 'Resim ve modeller', 'PPAP dosyaları', 'Teknik kütüphane', 'Ölçüm analizi'];
const UYGUNSUZLUK = ['Uygunsuzluk', 'DÖF / 8D', 'VIR (müşteri onayı)'];
const ALET = ['Ölçü aletleri', 'Alet türleri'];
const KAYITLAR = ['Kayıtlar', 'Biten muayeneler', 'Belgeler', 'Formlar', 'Tedarikçiler', 'Kalite göstergeleri'];

// Menünün eski 24 adresi ve Kayıtlar: [görünüm, seçili sekme, bölümün sekmeleri]. `null` seçili: kayıt başka sayfada, adres oraya gider.
const ADRESLER: readonly (readonly [string, string | null, readonly string[] | string])[] = [
  ['', 'Kalite işleri', ISLER],
  ['giris-kontrolu', 'Giriş kontrolü (GKK)', ISLER],
  ['hatali-parcalar', 'Hatalı parçalar', ISLER],
  ['lot-kabul', 'Lot kabul (AQL)', ISLER],
  ['muayeneler', 'Muayeneler', ISLER],
  ['parcalar', 'Parçalar', PARCA],
  ['resimler', 'Resim ve modeller', PARCA],
  ['ppap', 'PPAP dosyaları', PARCA],
  ['kutuphane', 'Teknik kütüphane', PARCA],
  ['olcum-analizi', 'Ölçüm analizi', PARCA],
  ['uygunsuzluklar', 'Uygunsuzluk', UYGUNSUZLUK],
  ['dof', 'DÖF / 8D', UYGUNSUZLUK],
  ['vir', 'VIR (müşteri onayı)', UYGUNSUZLUK],
  ['cihazlar', 'Ölçü aletleri', ALET],
  ['kayitlar', 'Kayıtlar', KAYITLAR],
  ['belgeler', 'Belgeler', KAYITLAR],
  ['formlar', 'Formlar', KAYITLAR],
  ['tedarikciler', 'Tedarikçiler', KAYITLAR],
  ['gostergeler', 'Kalite göstergeleri', KAYITLAR],
  ['degisiklik-izi', null, '/denetim/kalite-kayitlari'],
  ['arsiv', null, '/kalite-merkezi'],
  ['kullanicilar', null, '/personel/sistem-yetkileri'],
  ['terimler', 'Terimler', [...KAYITLAR, 'Terimler']],
  ['ayarlar', null, '/ayarlar'],
];

const sekmeAdlari = (): (string | null)[] => within(screen.getByRole('tablist', { name: 'Bölümün sayfaları' })).getAllByRole('tab').map((s) => s.textContent);

describe('H1: eski 24 adres', () => {
  it.each(ADRESLER)('/kalite-merkezi/%s', async (gorunum, secili, yer) => {
    kmAc(gorunum, TAM, {}, aletUclari);
    if (secili === null) {
      await waitFor(() => { expect(kmAdresi()).toBe(yer); });
      return;
    }
    expect((await screen.findByRole('tab', { selected: true, name: secili }))).toBeTruthy();
    expect(sekmeAdlari()).toEqual(yer);
    expect(kmAdresi()).toBe(gorunum === '' ? '/kalite-merkezi' : `/kalite-merkezi/${gorunum}`);
  });
});

describe('altı bölüm', () => {
  it('5682: üretim emirleri eski iş emirleri adresinde, tek sayfalı bölümdür', async () => {
    kmAc('is-emirleri', OKUYAN);
    expect(await screen.findByRole('heading', { name: 'Üretim emirleri' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Bölümün sayfaları' })).toBeNull();
  });

  it('şeritte bölüm başına tek madde görünür; her görünüm tam bir bölümdedir', () => {
    const gorunen = KALITE_MERKEZI_IKINCI_MENU.gruplar.map((g) => g.maddeler.filter((m) => !('gizli' in m)).map((m) => m.baslik));
    expect(gorunen).toEqual([['İşler'], ['Üretim emirleri'], ['Parça ve resim'], ['Uygunsuzluk'], ['Ölçü aletleri'], ['Kayıtlar']]);
    const menude = KALITE_MERKEZI_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => m.yol));
    expect([...menude].sort()).toEqual(GORUNUMLER.map((g) => gorunumYolu(g.anahtar)).sort());
  });

  it('H2: kişi menüde göremediği görünümün sekmesini görmez', () => {
    const adlar = (k: TestKullanicisi, g: Parameters<typeof bolumSekmeleri>[0]) =>
      bolumSekmeleri(g, (i) => k.kullanici.islemler.includes(i), false).map((s) => s.baslik);
    expect(adlar(MUHENDIS, 'bugun')).toEqual(ISLER);
    expect(adlar(MUAYENECI, 'bugun')).toEqual(['Kalite işleri', 'Lot kabul (AQL)', 'Muayeneler']);
    expect(adlar(OKUYAN, 'biten-muayeneler')).toEqual(KAYITLAR);
    expect(adlar(YONETICI, 'biten-muayeneler')).toEqual(KAYITLAR);
  });

  it('sekme sayfayı değiştirir; tek sayfalı bölümde sekme çizilmez', async () => {
    kmAc('uygunsuzluklar', OKUYAN);
    fireEvent.click(await screen.findByRole('tab', { name: 'DÖF / 8D' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/dof'); });
    cleanup();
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
    expect(await screen.findByRole('tab', { selected: true, name: 'Kalite işleri' })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
  });

  it('5364: değişiklik izinin eski adresi aramasıyla Denetim Kaydı listesini açar', async () => {
    kmAc('degisiklik-izi?ara=ORN-U%201', OKUYAN);
    await waitFor(() => { expect(kmAdresi()).toBe('/denetim/kalite-kayitlari'); });
    expect(kmAramasi()).toBe('?ara=ORN-U%201');
    expect(eskiAdresinYeri('olmayan', '', herSey)).toBeUndefined();
  });

  it('5364: ayarların eski adresi Sistem Ayarları > Kalite konusunu açar; ayar yazamayan İşler\'e gider', async () => {
    kmAc('ayarlar', TAM);
    await waitFor(() => { expect(kmAdresi() + kmAramasi()).toBe('/ayarlar?bolum=kalite&konu=kalite-ortak-baslik'); });
    cleanup();
    kmAc('ayarlar', MUHENDIS);
    expect(await screen.findByRole('tab', { selected: true, name: 'Kalite işleri' })).toBeTruthy();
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

  it('kararı verilen kayıtlarda, ötekiler işlerde; dördü de görünür', async () => {
    kmAc('muayeneler', YONETICI, KAYITLAR_);
    expect(await screen.findByText('MUA-2026-0001')).toBeTruthy();
    expect(screen.getByText('MUA-2026-0002')).toBeTruthy();
    expect(screen.queryByText('MUA-2026-0003')).toBeNull();
    cleanup();
    kmAc('biten-muayeneler', YONETICI, KAYITLAR_);
    expect(await screen.findByText('MUA-2026-0003')).toBeTruthy();
    expect(screen.getByText('MUA-2026-0004')).toBeTruthy();
    expect(screen.queryByText('MUA-2026-0001')).toBeNull();
  });

  it('H5: biten kaydın eski adresi (muayeneler?ac=) kaydı Biten muayeneler sayfasında açar', async () => {
    kmAc('muayeneler?ac=m3', YONETICI, KAYITLAR_);
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/biten-muayeneler'); });
    expect(await screen.findByRole('dialog', { name: /MUA-2026-0003/ })).toBeTruthy();
  });

  it('H3: geri tuşu yönlenmeden önceki sayfaya döner', async () => {
    kmAc('parcalar', TAM, KAYITLAR_);
    await screen.findByRole('tab', { selected: true, name: 'Parçalar' });
    for (const [adres, yer] of [['muayeneler?ac=m3', '/kalite-merkezi/biten-muayeneler'], ['kullanicilar', '/personel/sistem-yetkileri']] as const) {
      kmGit(adres);
      await waitFor(() => { expect(kmAdresi()).toBe(yer); });
      kmGeri();
      await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/parcalar'); });
    }
  });
});
