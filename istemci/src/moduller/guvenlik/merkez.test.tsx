import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { AlarmListeCevabi, KorumaCevabi, OzetCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Ayrinti, KapanmalarCevabi, MetriklerCevabi, SaglikCevabi, YukCevabi } from '#paylasilan/sozlesme/saglik.ts';
import type { HizSatiri, PerformansCevabi } from '#paylasilan/sozlesme/performans.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SorunlarCevabi, SorunSatiri, SurumlerCevabi } from '#paylasilan/sozlesme/sorun.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { alarmKarari } from './karar.ts';
import { hukum, konular, merkezKutulari, type Kaynaklar } from './merkez.ts';
import { rotalar } from './rotalar.tsx';

const SIMDI = Date.parse('2099-10-14T10:00:00.000Z');
const T = new Date(SIMDI - 3_600_000).toISOString();
const GB = 1024 ** 3;
const disk = { bosBayt: 50 * GB, toplamBayt: 100 * GB, az: false };

const AYRINTI: Ayrinti = {
  veritabaniGecikmeMs: 3, sonGoc: null, commit: 'abcdef1234', calismaSuresiSn: 7200, ortam: 'test', isler: [], uyarilar: [], veritabaniDiski: disk, yedekDiski: disk,
  geriYuklemeDenemesi: { zaman: T, yedek: 'ORN.yedek', sonuc: 'basarili', sureSn: 5, kisiSayisi: 1, gocSayisi: 1, hata: null },
  gunIciKoruma: {
    walArsivi: { acik: true, sonArsivZamani: T, sonArsivWal: '0001', hataSayisi: 0, sonHataZamani: null, sonHataWal: null }, sonDisKopya: null, sonBasariliDisKopya: null, walUyarisi: null, disKopyaUyarisi: null,
  },
};
const sorun = (o: Partial<SorunSatiri>): SorunSatiri => ({
  id: 1, tur: 'sunucu', durum: 'yeni', surumSorusu: false, neden: 'beklenmeyen', baslik: 'ORN sorun', sayfa: null, uc: 'GET /ornek', kez: 3, kisiSayisi: 2, ilkAn: T, sonAn: T,
  ilkSurum: null, sonSurum: null, gunler: Array.from({ length: 14 }, () => 0), ...o,
} as SorunSatiri);
const sorunlar = (satirlar: SorunSatiri[], o: Partial<SorunlarCevabi> = {}): SorunlarCevabi => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, son24Saat: 0, kaydedilemeyen: 0, dolu: false,
  sayilar: { acik: satirlar.length, geri: satirlar.filter((s) => s.durum === 'geri').length, bekleyen: 0, bakilacak: satirlar.filter((s) => s.durum !== 'bakiliyor' || s.surumSorusu).length }, ...o,
});
const OZET: OzetCevabi = {
  acikAlarm: { kritik: 0, yuksek: 0, orta: 0 }, onaylanmisAlarm: 0, sonTarama: T, taramaDurdu: false,
  girisler: { basarili: 3, hatali: 0, kullaniciAdi: 2, cihaz: 2 }, saatlik: [], acikOturum: { oturum: 2, kisi: 1 }, kilitliHesap: 0, sonAlarmlar: [],
};
const alarm = (onem: 'orta' | 'kritik') => alarmKarari({
  id: 5, sinyal: 'hatali-giris-serisi', onem, kullaniciAdi: 'deneme', ip: '10.0.0.9', kisiId: null, kisiAdi: null, gozlenenSayi: 12, tekrarSayisi: 1, ilkGoruldu: T, sonGoruldu: T, durum: 'acik',
  onaylayanAdi: null, onaylandi: null, kapatanAdi: null, kapandi: null, kapanisNotu: null, surum: 1,
});
const guvenlik = (o: Partial<OzetCevabi> = {}, kararlar: ReturnType<typeof alarm>[] = []): Kaynaklar['guvenlik'] =>
  ({ hal: 'var', veri: { ozet: { ...OZET, ...o }, kararlar, alarmToplam: kararlar.length, alarmGorunen: kararlar.length } });
const dakika = { istek: { p95Ms: 120 } } as NonNullable<Kaynaklar['sonDakika']>;
const DENETIM: DefterFarklariCevabi = { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: { id: 1, zaman: T, farkSayisi: 0 }, farklar: [], stokSatiri: 40 };
const KOSU: RobotSonucuCevabi['kosular'][number] = { ad: 'robot', commit: 'abcdef1', bitis: T, karar: 'gecti', gecti: 9, dustu: 0, araSira: 0, denenmedi: 0, biten: 1, beklenen: 1, dusenler: [], dusenAdim: 0, buSurum: true };
const ROBOT: RobotSonucuCevabi = { hal: 'var', calisan: 'abcdef1234', kosular: [KOSU] };
const stok = (o: Partial<DefterFarklariCevabi> = {}, kurulumAn: string | null = null): Kaynaklar['stok'] => ({ hal: 'var', veri: { denetim: { ...DENETIM, ...o }, kurulumAn } });
const HIZ: PerformansCevabi = { calisan: { commit: 'abcdef1234', yayin: null, ilkOlcum: T, sonOlcum: T }, onceki: null, satirlar: [] };
const olcu = (sureMs: number): HizSatiri['bu'] => ({ sayi: 90, sureMs, ortalamaMs: null, sorguIstekBasina: null, hata: 0, terk: null });
const hiz = (ekran: HizSatiri[], uc: HizSatiri[] = []): Kaynaklar['hiz'] => ({ hal: 'var', veri: { ekran: { ...HIZ, satirlar: ekran }, uc: { ...HIZ, satirlar: uc } } });
const YAVAS: HizSatiri = { yontem: null, yol: '/plan', fark: 'yavas', bu: olcu(1900), onceki: olcu(900) };
const iyi = (o: Partial<Kaynaklar> = {}): Kaynaklar => ({
  saglikli: true, ayrinti: { hal: 'var', veri: AYRINTI }, sonDakika: dakika, sorunlar: { hal: 'var', veri: sorunlar([]) }, guvenlik: guvenlik(), stok: stok(), robot: { hal: 'var', veri: ROBOT }, hiz: hiz([]), ...o,
});
const hukumOku = (k: Kaynaklar) => { const { liste, toplam } = konular(k, SIMDI); return hukum(k, merkezKutulari(k, SIMDI), liste, toplam); };
const kutu = (k: Kaynaklar, anahtar: string) => merkezKutulari(k, SIMDI).find((x) => x.anahtar === anahtar);

describe('Durum hükmü', () => {
  it('bütün kaynaklar okunduysa ve konu yoksa yeşildir; altı kutu da iyidir', () => {
    expect(hukumOku(iyi())).toEqual({ ton: 'tamam', baslik: 'Uygulama çalışıyor, bakılacak konu yok', metin: 'Bütün kaynaklar okundu.' });
    expect(merkezKutulari(iyi(), SIMDI).map((k) => [k.ad, k.ton])).toEqual([['Uygulama', 'tamam'], ['Sorunlar', 'tamam'], ['Hız', 'tamam'], ['Güvenlik', 'tamam'], ['Bakım', 'tamam'], ['Testler', 'tamam']]);
  });

  it('K9: yedek durumu, disk ya da bütün bir kaynak okunamadıysa hüküm yeşil olmaz, okunamayan adıyla yazar', () => {
    const yedeksiz = iyi({ ayrinti: { hal: 'var', veri: { ...AYRINTI, uyarilar: [{ tur: 'yedek', ileti: 'Yedek durumu okunamadı.' }] } } });
    expect(kutu(yedeksiz, 'bakim')).toMatchObject({ ton: 'pasif', hukum: 'Bilinmiyor' });
    expect(hukumOku(yedeksiz)).toMatchObject({ ton: 'uyari' });
    expect(hukumOku(yedeksiz).metin).toContain('Bilinmeyen: Gece yedeği.');
    const disksiz = iyi({ ayrinti: { hal: 'var', veri: { ...AYRINTI, yedekDiski: null } } });
    expect(hukumOku(disksiz)).toEqual({ ton: 'uyari', baslik: 'Uygulama çalışıyor, bazı bilgiler okunamadı', metin: 'Bilinmeyen: Yedek diski.' });
    for (const [alan, ad] of [['sorunlar', 'Sorunlar'], ['ayrinti', 'Bakım'], ['guvenlik', 'Güvenlik'], ['hiz', 'Hız ölçüleri']] as const) {
      const k = iyi({ [alan]: { hal: 'okunamadi' } });
      expect(hukumOku(k), alan).toEqual({ ton: 'uyari', baslik: 'Uygulama çalışıyor, bazı bilgiler okunamadı', metin: `Bilinmeyen: ${ad}.` });
    }
  });

  it('cevap gelmeden yeşil olmaz; sunucu yanıt vermiyorsa kırmızıdır', () => {
    expect(hukumOku(iyi({ saglikli: null })).ton).toBe('bilgi');
    expect(hukumOku(iyi({ sorunlar: { hal: 'bekliyor' } })).ton).toBe('bilgi');
    expect(hukumOku(iyi({ saglikli: false }))).toMatchObject({ ton: 'hata', baslik: 'Uygulama yanıt vermiyor' });
  });

  it('listeye yazılamayan hata varken "bakılacak konu yok" denmez', () => {
    expect(hukumOku(iyi({ sorunlar: { hal: 'var', veri: sorunlar([], { kaydedilemeyen: 4 }) } }))).toMatchObject({ ton: 'uyari' });
    expect(hukumOku(iyi({ sorunlar: { hal: 'var', veri: sorunlar([], { dolu: true }) } }))).toMatchObject({ ton: 'uyari' });
  });

  it('konu açmayan ama kutusu sarı olan durumda (kilitli hesap, yavaşlama) yeşil olmaz', () => {
    expect(hukumOku(iyi({ guvenlik: guvenlik({ kilitliHesap: 1 }) }))).toMatchObject({ ton: 'uyari', baslik: 'Uygulama çalışıyor, Güvenlik dikkat istiyor' });
    expect(hukumOku(iyi({ sonDakika: { istek: { p95Ms: 1500 } } as Kaynaklar['sonDakika'] }))).toMatchObject({ ton: 'uyari', baslik: 'Uygulama çalışıyor, Hız dikkat istiyor' });
    // Birinin baktığı sorun açıktır ama yapılacak iş değildir.
    expect(hukumOku(iyi({ sorunlar: { hal: 'var', veri: sorunlar([sorun({ durum: 'bakiliyor' })]) } })).ton).toBe('tamam');
  });

  it('yavaşlama kutuda ve tek konu olarak yazılır; aşılan sınır onun önündedir', () => {
    const k = iyi({ hiz: hiz([YAVAS, { ...YAVAS, yol: '/stok' }], [{ ...YAVAS, yontem: 'GET', yol: '/api/plan' }]) });
    expect(kutu(k, 'hiz')).toMatchObject({ ton: 'uyari', hukum: 'Yavaşlama var', alt: 'Bu sürümde 2 ekran, 1 uç yavaşladı', yol: '/sistem/performans' });
    const { liste, toplam } = konular(k, SIMDI);
    expect([liste.map((x) => x.anahtar), toplam]).toEqual([['hiz:yavaslama'], 1]);
    expect(liste[0]?.eylem?.yol).toBe('/sistem/performans');
    const esik = { ...k, ayrinti: { hal: 'var', veri: { ...AYRINTI, uyarilar: [{ tur: 'esik', ileti: 'ORN' }] } } } as Kaynaklar;
    expect(kutu(esik, 'hiz')).toMatchObject({ hukum: 'Sınır aşıldı', yol: '/sistem/performans/yuk' });
  });

  it('stok denetimi hiç yapılmadıysa, eskiyse ya da kurulumdan önceyse yeşil olmaz', () => {
    const [once, dun, sonra] = [new Date(SIMDI - 2 * 3_600_000).toISOString(), new Date(SIMDI - 37 * 3_600_000).toISOString(), new Date(SIMDI - 1000).toISOString()];
    for (const [s, hukum] of [
      [stok({ karsilastirma: null }), 'Denetlenmedi'], [stok({ karsilastirma: { id: 1, zaman: dun, farkSayisi: 0 } }), 'Denetim eski'], [stok({}, sonra), 'Yineleyin'],
      [stok({ karsilastirma: { id: 1, zaman: T, farkSayisi: 2 } }), '2 uyuşmazlık'],
    ] as const) {
      expect(kutu(iyi({ stok: s }), 'testler')).toMatchObject({ ton: 'uyari', hukum });
      expect(hukumOku(iyi({ stok: s })), hukum).toMatchObject({ ton: 'uyari', baslik: 'Uygulama çalışıyor, Testler dikkat istiyor' });
    }
    expect(hukumOku(iyi({ stok: stok({}, once) })).ton).toBe('tamam');
    expect(kutu(iyi({ stok: stok({ karsilastirma: null, stokSatiri: 0 }) }), 'testler')).toMatchObject({ ton: 'pasif', hukum: 'Kayıt yok' });
    expect(hukumOku(iyi({ stok: { hal: 'okunamadi' } })).metin).toBe('Bilinmeyen: Stok denetimi.');
  });

  it('K13: başka sürümün robot sonucu bu sürümünki sayılmaz; okunamayan sonuç hükümde yazar', () => {
    const eski: RobotSonucuCevabi = { ...ROBOT, kosular: [{ ...KOSU, buSurum: false, karar: 'kaldi', dustu: 3 }] };
    expect(kutu(iyi({ robot: { hal: 'var', veri: eski } }), 'testler')).toMatchObject({ ton: 'tamam', hukum: 'Tutuyor', alt: 'Stok sayıları hareketlerle uyuyor. Bu sürüm için robot sonucu yok' });
    expect(konular(iyi({ robot: { hal: 'var', veri: eski } }), SIMDI).liste).toEqual([]);
    expect(hukumOku(iyi({ robot: { hal: 'var', veri: { hal: 'okunamadi', calisan: null, kosular: [] } } })).metin).toBe('Bilinmeyen: Robot sonucu.');
  });

  it('K23: stok yetkisi olmayana stok denetiminin varlığı yazılmaz', () => {
    const k = iyi({ stok: { hal: 'yetkisiz' } });
    expect(kutu(k, 'testler')).toMatchObject({ ton: 'tamam', hukum: 'Geçti' });
    expect(hukumOku(k)).toEqual({ ton: 'tamam', baslik: 'Uygulama çalışıyor, bakılacak konu yok', metin: 'Görebildiğiniz bölümler okundu.' });
  });

  it('yetkisi olmayan bölüm sorunsuz sayılmaz: adıyla yazar, kutusu açılmaz', () => {
    const k = iyi({ guvenlik: { hal: 'yetkisiz' } });
    expect(hukumOku(k).metin).toBe('Yetkiniz dışında: Güvenlik.');
    expect(kutu(k, 'guvenlik')).toMatchObject({ ton: 'pasif', hukum: 'Yetkiniz dışında', yol: null });
  });
});

describe('Bakılacaklar', () => {
  const yedek: Ayrinti = { ...AYRINTI, uyarilar: [{ tur: 'disk', ileti: 'Yedek diskinde 2,0 GB boş yer kaldı.' }, { tur: 'yedek', ileti: 'Hiç yedek alınmamış.' }] };

  it('sıra: geri gelen sorun, önemli kararlar, yeni sorun, geri kalan uyarılar; bakılan sorun girmez', () => {
    const k = iyi({
      sorunlar: { hal: 'var', veri: sorunlar([sorun({ id: 1, durum: 'geri' }), sorun({ id: 2 }), sorun({ id: 3, durum: 'bakiliyor' }), sorun({ id: 4, durum: 'izleniyor', surumSorusu: true })]) },
      ayrinti: { hal: 'var', veri: yedek }, guvenlik: guvenlik({ acikAlarm: { kritik: 1, yuksek: 0, orta: 0 } }, [alarm('kritik')]),
    });
    const { liste, toplam } = konular(k, SIMDI);
    expect(liste.map((x) => x.anahtar)).toEqual(['sorun:1', 'alarm:5', 'saglik:yedek:Hiç yedek alınmamış.', 'sorun:2', 'sorun:4', 'saglik:disk:Yedek diskinde 2,0 GB boş yer kaldı.']);
    expect(toplam).toBe(6);
    expect(liste.every((x) => x.yap !== '')).toBe(true);
    expect(liste[0]?.eylem).toEqual({ metin: 'Sorunu aç', yol: '/sistem/sorunlar?kayit=1' });
    expect(liste.find((x) => x.anahtar === 'sorun:4')).toMatchObject({ onem: 'Cevabınız bekleniyor' });
    expect(hukumOku(k)).toMatchObject({ ton: 'uyari', baslik: 'Uygulama çalışıyor, 6 konu bakılmayı bekliyor', metin: 'Önce buna bakın: ORN sorun.' });
  });

  it('tutmayan stok geri gelen sorundan hemen sonra, önemli bakımın ve yeni sorunların önündedir; başarısız robot denemesi sondadır', () => {
    const k = iyi({
      ayrinti: { hal: 'var', veri: { ...AYRINTI, uyarilar: [{ tur: 'yedek', ileti: 'Hiç yedek alınmamış.' }] } },
      sorunlar: { hal: 'var', veri: sorunlar([sorun({ id: 3, tur: 'sayi', neden: 'stok-defter' }), sorun({ id: 1, durum: 'geri' }), sorun({ id: 2 })]) },
      robot: { hal: 'var', veri: { ...ROBOT, kosular: [KOSU, { ...KOSU, ad: 'tiklama', karar: 'kaldi', dustu: 2, dusenler: ['Sevk / Sevki bitir'], dusenAdim: 1 }] } },
    });
    const { liste, toplam } = konular(k, SIMDI);
    expect([liste.map((x) => x.anahtar), toplam]).toEqual([['sorun:1', 'sorun:3', 'saglik:yedek:Hiç yedek alınmamış.', 'sorun:2', 'robot:tiklama'], 5]);
    expect(liste[1]).toMatchObject({ ton: 'hata', onem: 'Önce bu' });
    expect(liste.at(-1)).toMatchObject({ baslik: 'Robot denemesi başarısız: Ekranda tıklayan operatör', ne: '1 ayrı adım düştü. İlki: Sevk / Sevki bitir.', eylem: { yol: '/sistem/testler' } });
  });

  it('sayı ilk sayfayla sınırlı kalmaz; okunamayan kaynak hükümde yazılır', () => {
    const k = iyi({
      sorunlar: { hal: 'var', veri: sorunlar([sorun({})], { sayilar: { acik: 70, geri: 0, bekleyen: 0, bakilacak: 64 } }) }, guvenlik: { hal: 'okunamadi' },
    });
    expect(hukumOku(k)).toMatchObject({ baslik: 'Uygulama çalışıyor, 64 konu bakılmayı bekliyor', metin: 'Önce buna bakın: ORN sorun. Bilinmeyen: Güvenlik.' });
  });
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const TUM: Islem[] = ['sayfa.guvenlik', 'saglik.ayrinti-oku', 'guvenlik.oku', 'guvenlik.yonet'];
const CEVAPLAR: Record<string, unknown> = {
  '/saglik': { durum: 'ok' } satisfies SaglikCevabi, '/saglik/ayrinti': AYRINTI, '/saglik/metrikler': { dakikalar: [] } satisfies MetriklerCevabi,
  '/saglik/sorunlar': sorunlar([sorun({ durum: 'geri' })]), '/saglik/kapanmalar': { kapanmalar: [] } satisfies KapanmalarCevabi,
  '/saglik/yuk': { donem: '24s', baslangic: T, tekrarEsik: { kez: 5, saniye: 30 }, tekrarlar: [], mesguUclar: [], takilmalar: [], takilmaEsikMs: 2000, ekranlar: [] } satisfies YukCevabi,
  '/saglik/surumler': { calisan: 'abcdef1234', geriGelen: 1, duzelen: 2, satirlar: [{ commit: 'abcdef1234', yayin: '2099.10.14-1', ilkAcilis: T, yeniSorun: 4 }] } satisfies SurumlerCevabi,
  '/stok/defter-farklari': DENETIM, '/saglik/robot': ROBOT, '/saglik/performans': HIZ,
  '/guvenlik/ozet': OZET, '/guvenlik-alarmlari': { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies AlarmListeCevabi, '/guvenlik/koruma': { maddeler: [] } satisfies KorumaCevabi,
};

const Adres = () => { const a = useLocation(); return <output data-testid="adres">{`${a.pathname}${a.search}`}</output>; };
const adres = () => screen.getByTestId('adres').textContent;

function ac(yol: string, islemler: Islem[] = TUM, cevaplar: Record<string, unknown> = CEVAPLAR) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const uc = a.replace('/api', '').split('?')[0]!;
    istekler.push(uc);
    return uc in cevaplar ? json(200, cevaplar[uc]) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[yol]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
          <Adres />
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istekler;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem Merkezi sayfası', () => {
  it('hüküm, kutular, yapılacak iş ve son kurulum görünür; kutu bölümüne, satır sorunun kendisine götürür', async () => {
    ac('/sistem');
    expect(await screen.findByText('Uygulama çalışıyor, 1 konu bakılmayı bekliyor')).toBeTruthy();
    expect(screen.getByText('2099.10.14-1')).toBeTruthy();
    expect(screen.getByText('Yeni sorun').nextElementSibling?.textContent).toBe('4');
    const kutular = within(screen.getByRole('list', { name: 'Bölümlerin durumu' })).getAllByRole('button');
    expect(kutular).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Sorunu aç: ORN sorun' }));
    expect(adres()).toBe('/sistem/sorunlar?kayit=1');
    cleanup();
    ac('/sistem');
    fireEvent.click(await screen.findByRole('button', { name: /^Bakım/ }));
    expect(adres()).toBe('/sistem/bakim');
    expect(await screen.findByRole('table', { name: 'Bakım işleri' })).toBeTruthy();
  });

  it('kurulum kartı yavaşlayan ve hızlanan ekranı adıyla yazar, karşılaştırmaya götürür; ölçü yetmiyorsa sıfır yazmaz', async () => {
    const olcu = { sayi: 40, sureMs: 900, ortalamaMs: null, sorguIstekBasina: null, hata: 0, terk: 0 };
    const satir = (yol: string, fark: HizSatiri['fark']): HizSatiri => ({ yontem: null, yol, fark, bu: olcu, onceki: olcu });
    ac('/sistem', TUM, { ...CEVAPLAR, '/saglik/performans': { ...HIZ, satirlar: [satir('/siparisler', 'yavas'), satir('/stok', 'yavas'), satir('/plan', 'ayni')] } satisfies PerformansCevabi });
    expect((await screen.findByText('Yavaşlayan ekran')).nextElementSibling?.textContent).toMatch(/^2 \(.+ ve ötekiler\)$/);
    expect(screen.getByText('Hızlanan ekran').nextElementSibling?.textContent).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Hızı karşılaştır' }));
    expect(adres()).toBe('/sistem/performans');
    cleanup();
    ac('/sistem', TUM, { ...CEVAPLAR, '/saglik/performans': { ...HIZ, satirlar: [satir('/siparisler', 'az')] } satisfies PerformansCevabi });
    await waitFor(() => { expect(screen.getByText('Yavaşlayan ekran').nextElementSibling?.textContent).toBe('Ölçü birikiyor'); });
  });

  it('yalnız güvenliği okuyanda sağlık istekleri atılmaz; göremediği bölümler adıyla yazar', async () => {
    const istekler = ac('/sistem', ['sayfa.guvenlik', 'guvenlik.oku']);
    expect(await screen.findByText('Yetkiniz dışında: Sorunlar ve Bakım.')).toBeTruthy();
    expect(istekler.filter((i) => i.startsWith('/saglik/'))).toEqual([]);
    expect((screen.getByRole('button', { name: /^Bakım/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('Son kurulumdan beri')).toBeNull();
  });

  it('çalışan sürüm bilinmiyorsa sayı uydurulmaz', async () => {
    ac('/sistem', TUM, { ...CEVAPLAR, '/saglik/surumler': { calisan: null, geriGelen: null, duzelen: null, satirlar: [] } satisfies SurumlerCevabi });
    expect(await screen.findByText(/Çalışan sürüm bilinmiyor/)).toBeTruthy();
  });

  it('bölüm şeridi adresi değiştirir', async () => {
    ac('/sistem/bakim/kurulumlar');
    expect(await screen.findByRole('table', { name: 'Kurulumlar' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Kurulumlar' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Kapanmalar' }));
    await waitFor(() => { expect(adres()).toBe('/sistem/bakim/kapanmalar'); });
  });

  it('K8: eski dokuz adres sorgusuyla birlikte doğru bölüme gider', () => {
    const ESKI = {
      '/guvenlik': '/sistem', '/guvenlik/alarmlar': '/sistem/guvenlik/alarmlar', '/guvenlik/baglantilar': '/sistem/bakim/baglantilar', '/guvenlik/girisler': '/sistem/guvenlik/girisler',
      '/guvenlik/oturumlar': '/sistem/guvenlik/oturumlar', '/guvenlik/reddedilen': '/sistem/guvenlik/reddedilen', '/guvenlik/koruma': '/sistem/guvenlik/koruma',
      '/guvenlik/kurallar': '/sistem/guvenlik/kurallar', '/guvenlik/yonetici-islemleri': '/sistem/guvenlik/yonetici-islemleri',
    };
    for (const [eski, yeni] of Object.entries(ESKI)) {
      ac(`${eski}?a=1`);
      expect(adres(), eski).toBe(`${yeni}?a=1`);
      cleanup();
    }
  });

  it('menüdeki her madde ve bölümün ekranı vardır', () => {
    const menu = IKINCI_MENULER.find((m) => m.kok === '/sistem');
    const yollar = (menu?.gruplar ?? []).flatMap((g) => g.maddeler.flatMap((m) => [m.yol as string, ...('bolumler' in m ? m.bolumler.map((b) => b.yol as string) : [])]));
    expect(yollar.length).toBeGreaterThan(5);
    const olan = new Set<string>(rotalar.map((r) => r.yol));
    expect(yollar.filter((y) => !olan.has(y))).toEqual([]);
  });

  it('yetkisi olmayan bölümün adresi açılırsa neden yazar, istek atılmaz', () => {
    const istekler = ac('/sistem/guvenlik/alarmlar', ['sayfa.guvenlik', 'saglik.ayrinti-oku']);
    expect(screen.getByText('Bu bölümü görme yetkiniz yok.')).toBeTruthy();
    expect(istekler).toEqual([]);
  });
});
