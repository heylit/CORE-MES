import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import { bolumSekmeleri, GORUNUMLER, gorunumYolu } from './sekmeler.ts';
import { tasinanYer } from './tasinan.ts';
import { MUAYENECI, MUHENDIS, OKUYAN, YONETICI, kmAc, kmAdresi, kmAramasi, kmGeri, kmGit, type TestKayitlari, type TestKullanicisi } from './test-ortak.tsx';

// 4877 D5: 24 sayfa altı bölümde (5682: üretim emirleri kendi bölümünde). H1: eski adreslerin hepsi doğru yeri açar. H2: kişi önce gördüğünü yine görür, yetki sayfasına düşmez.
// H4: her sayfanın yeri vardır. H5: bildirimdeki eski adres kaydı açar.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ now: SABIT_AN, toFake: ['Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const ek = (k: TestKullanicisi, ...islemler: Islem[]): TestKullanicisi => ({ ...k, kullanici: { ...k.kullanici, islemler: [...k.kullanici.islemler, ...islemler] } });
const TAM = ek(YONETICI, 'sayfa.kalibrasyon', 'kisiler.rol-yonet');

const ISLER = ['Kalite işleri', 'Giriş kontrolü (GKK)', 'Hatalı parçalar', 'Lot kabul (AQL)', 'Muayeneler'];
const PARCA = ['Parçalar', 'Resim ve modeller', 'PPAP dosyaları', 'Teknik kütüphane', 'Ölçüm analizi'];
const UYGUNSUZLUK = ['Uygunsuzluklar (NCR)', 'DÖF / 8D', 'VIR (müşteri onayı)'];
const KAYITLAR = ['Biten muayeneler', 'Belgeler', 'Formlar', 'Tedarikçiler', 'Kalite göstergeleri', 'Değişiklik izi', 'Arşiv'];

// Menünün eski 24 adresi: [görünüm, seçili sekme, bölümün sekmeleri]. `null` seçili: kayıt başka sayfada, adres oraya gider.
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
  ['uygunsuzluklar', 'Uygunsuzluklar (NCR)', UYGUNSUZLUK],
  ['dof', 'DÖF / 8D', UYGUNSUZLUK],
  ['vir', 'VIR (müşteri onayı)', UYGUNSUZLUK],
  ['cihazlar', null, '/kalibrasyon'],
  ['belgeler', 'Belgeler', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['formlar', 'Formlar', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['tedarikciler', 'Tedarikçiler', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['gostergeler', 'Kalite göstergeleri', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['degisiklik-izi', 'Değişiklik izi', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['arsiv', 'Arşiv', [...KAYITLAR, 'Ayarlar ve yedek']],
  ['kullanicilar', null, '/personel/sistem-yetkileri'],
  ['terimler', 'Terimler', [...KAYITLAR, 'Terimler', 'Ayarlar ve yedek']],
  ['ayarlar', 'Ayarlar ve yedek', [...KAYITLAR, 'Ayarlar ve yedek']],
];

const sekmeAdlari = (): (string | null)[] => within(screen.getByRole('tablist', { name: 'Bölümün sayfaları' })).getAllByRole('tab').map((s) => s.textContent);

describe('H1: eski 24 adres', () => {
  it.each(ADRESLER)('/kalite-merkezi/%s', async (gorunum, secili, yer) => {
    kmAc(gorunum, TAM);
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
    expect(gorunen).toEqual([['İşler'], ['Üretim emirleri'], ['Parça ve resim'], ['Uygunsuzluk'], ['Ölçü aletleri'], ['Kayıtlar ve raporlar']]);
    const menude = KALITE_MERKEZI_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => m.yol));
    expect([...menude].sort()).toEqual(GORUNUMLER.map((g) => gorunumYolu(g.anahtar)).sort());
  });

  it('H2: kişi menüde göremediği görünümün sekmesini görmez; Ayarlar yalnız yöneticide', () => {
    const adlar = (k: TestKullanicisi, ayar: boolean, g: Parameters<typeof bolumSekmeleri>[0]) =>
      bolumSekmeleri(g, (i) => k.kullanici.islemler.includes(i), ayar, false).map((s) => s.baslik);
    expect(adlar(MUHENDIS, false, 'bugun')).toEqual(ISLER);
    expect(adlar(MUAYENECI, false, 'bugun')).toEqual(['Kalite işleri', 'Lot kabul (AQL)', 'Muayeneler']);
    expect(adlar(OKUYAN, false, 'biten-muayeneler')).toEqual(KAYITLAR);
    expect(adlar(YONETICI, true, 'biten-muayeneler')).toEqual([...KAYITLAR, 'Ayarlar ve yedek']);
  });

  it('sekme sayfayı değiştirir; tek sayfalı bölümde sekme çizilmez', async () => {
    kmAc('uygunsuzluklar', OKUYAN);
    fireEvent.click(await screen.findByRole('tab', { name: 'DÖF / 8D' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/dof'); });
    cleanup();
    kmAc('cihazlar', OKUYAN);
    expect(await screen.findByRole('heading', { name: 'Ölçüm cihazları' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Bölümün sayfaları' })).toBeNull();
  });
});

describe('H2: kaydı başka sayfada duran görünümler', () => {
  const herSey = () => true;
  const hicbiri = () => false;
  it('o sayfayı açamayan kişi yönlenmez, salt okunur görünümü kullanır', async () => {
    expect(tasinanYer('cihazlar', null, hicbiri, false)).toBeNull();
    expect(tasinanYer('kullanicilar', null, hicbiri, false)).toBeNull();
    kmAc('kullanicilar', OKUYAN);
    expect(await screen.findByRole('tab', { selected: true, name: 'Kullanıcılar' })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/kullanicilar');
  });

  it('H5: aletin eski adresi aynı aleti Ölçü Aletleri sayfasında açar', async () => {
    expect(tasinanYer('cihazlar', { ac: 'kal-12' }, herSey, false)).toBe('/kalibrasyon?alet=12');
    expect(tasinanYer('cihazlar', { ac: 'yeni' }, herSey, true)).toBe('/kalibrasyon?yeni=1');
    kmAc('cihazlar?ac=kal-12', TAM, { dev: [{ _id: 'kal-12', kod: 'ORN-K-12' }] });
    await waitFor(() => { expect(kmAdresi()).toBe('/kalibrasyon'); });
    expect(kmAramasi()).toBe('?alet=12');
  });

  it("Ölçü Aletleri'nde karşılığı olmayan eski cihaz kaybolmaz: liste ve kaydı burada açılır", async () => {
    expect(tasinanYer('cihazlar', { ac: 'eski-1' }, herSey, true)).toBeNull();
    kmAc('cihazlar', TAM, { dev: [{ _id: 'eski-1', kod: 'ORN-ESKI-1', ad: 'ORN eski mastar', kalibrasyondaYok: true }] });
    expect(await screen.findByText('ORN-ESKI-1')).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar');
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
    for (const [adres, yer] of [['muayeneler?ac=m3', '/kalite-merkezi/biten-muayeneler'], ['cihazlar', '/kalibrasyon'], ['kullanicilar', '/personel/sistem-yetkileri']] as const) {
      kmGit(adres);
      await waitFor(() => { expect(kmAdresi()).toBe(yer); });
      kmGeri();
      await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/parcalar'); });
    }
  });
});
