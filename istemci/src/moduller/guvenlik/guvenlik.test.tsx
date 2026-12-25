import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type {
  Alarm, AlarmListeCevabi, AyarDenetimiCevabi, Engel, EngelListeCevabi, KilitListeCevabi, KorumaCevabi, KurallarCevabi, OturumlarCevabi, OzetCevabi, RetListeCevabi, SunucuDurumuCevabi,
} from '#paylasilan/sozlesme/guvenlik.ts';
import type { Ayrinti, MetriklerCevabi, SaglikCevabi } from '#paylasilan/sozlesme/saglik.ts';
import { herIstegiDusur } from '../../ortak/arayuz/dusen-istek-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { GuvenlikAlarmlar } from './Alarmlar.tsx';
import { GuvenlikDurum, genelDurum } from './Durum.tsx';
import { GuvenlikKoruma, GuvenlikKurallar, GuvenlikYoneticiIslemleri, ayarOzeti } from './Koruma.tsx';
import { GuvenlikGirisler, GuvenlikOturumlar, GuvenlikReddedilenler } from './Takip.tsx';
import { UC_SAYFASI, istekNiyeti, istekSayfasi, tarayiciOzeti } from './gorunum.ts';

// Biçim sunucu cevabından (guvenlik.test.ts); adlar ve adresler uydurma deneme değerleridir.
const T = '2099-10-14T10:00:00.000Z';
const alarm = (o: Partial<Alarm> = {}): Alarm => ({
  id: 5, sinyal: 'hatali-giris-serisi', onem: 'orta', kullaniciAdi: 'deneme', ip: '10.0.0.9', kisiId: null, kisiAdi: null,
  gozlenenSayi: 12, tekrarSayisi: 1, ilkGoruldu: T, sonGoruldu: T, durum: 'acik',
  onaylayanAdi: null, onaylandi: null, kapatanAdi: null, kapandi: null, kapanisNotu: null, surum: 1, ...o,
});
const ozet = (o: Partial<OzetCevabi> = {}): OzetCevabi => ({
  acikAlarm: { kritik: 0, yuksek: 0, orta: 0 }, onaylanmisAlarm: 0, sonTarama: T, taramaDurdu: false,
  girisler: { basarili: 3, hatali: 1, kullaniciAdi: 2, cihaz: 2 }, saatlik: [{ saat: T, basarili: 3, hatali: 1 }],
  acikOturum: { oturum: 2, kisi: 1 }, kilitliHesap: 0, sonAlarmlar: [], ...o,
});
const liste = (satirlar: Alarm[]): AlarmListeCevabi => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });
const kurallar: KurallarCevabi = {
  kurallar: [{ sinyal: 'hatali-giris-serisi', baslik: 'Hatalı giriş serisi', kosul: 'Deneme koşul metni', onem: 'orta' }],
  saklamaGun: 400, redSaklamaGun: 90, taramaAraligiSn: 60, durmaEsigiDk: 5, vpnAraliklari: [], muafSinyaller: [],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Yanit = (govde: unknown) => Response;

interface Cagri { yontem: string; yol: string; govde: unknown }
function sunucuKur(yollar: Record<string, Yanit>) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde: unknown = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined;
    cagrilar.push({ yontem, yol, govde });
    const anahtar = `${yontem} ${yol.split('?')[0]}`;
    const yanit = yollar[anahtar];
    return yanit ? yanit(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return cagrilar;
}

function cizdir(ekran: React.ReactNode, islemler: Islem[] = ['sayfa.guvenlik', 'guvenlik.oku', 'guvenlik.yonet']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem ve Güvenlik genel bakış (2231)', () => {
  const YONETICI_ISLEMLERI: Islem[] = ['sayfa.guvenlik', 'guvenlik.oku', 'guvenlik.yonet'];
  const korumaCevabi = (https: 'acik' | 'kapali'): KorumaCevabi => ({
    maddeler: [
      { anahtar: 'denetim', baslik: 'Denetim kaydı', aciklama: 'Her yazma kaydedilir.', durum: 'acik', deger: T },
      { anahtar: 'https', baslik: 'Şifreli bağlantı (HTTPS)', aciklama: 'Arayüz kapısı düz HTTP ile sunuluyor.', durum: https, deger: null },
    ],
  });

  it('genel durum: yüksek ya da kritik alarm "alarm", orta alarm ya da duran tarama "dikkat", gerisi "iyi"', () => {
    expect(genelDurum(ozet({ acikAlarm: { kritik: 0, yuksek: 1, orta: 0 } }))).toBe('alarm');
    expect(genelDurum(ozet({ acikAlarm: { kritik: 0, yuksek: 0, orta: 1 } }))).toBe('dikkat');
    expect(genelDurum(ozet({ taramaDurdu: true }))).toBe('dikkat');
    expect(genelDurum(ozet({ kilitliHesap: 1 }))).toBe('dikkat');
    expect(genelDurum(ozet())).toBe('iyi');
  });

  it('kararlar önce en önemlisi sıralanır; her biri ne oldu, ne demek, ne yapmalı yazar; düğme alarm ayrıntısını açar', async () => {
    const tarama = alarm({ id: 7, sinyal: 'adres-taramasi', onem: 'kritik', kullaniciAdi: null, ip: '127.0.0.1', gozlenenSayi: 40 });
    sunucuKur({
      'GET /guvenlik/ozet': () => json(200, ozet({ acikAlarm: { kritik: 1, yuksek: 0, orta: 1 } })),
      'GET /guvenlik-alarmlari': () => json(200, liste([alarm(), tarama])),
      'GET /guvenlik/koruma': () => json(200, korumaCevabi('kapali')),
    });
    cizdir(<GuvenlikDurum />, YONETICI_ISLEMLERI);
    const guvenlik = await screen.findByRole('region', { name: 'Güvenlik özeti' });
    expect(within(guvenlik).getByRole('heading', { name: '2 alarm bakılmalı' })).toBeTruthy();
    const kararlar = await screen.findAllByRole('article');
    expect(kararlar.map((k) => within(k).getByRole('heading').textContent)).toEqual([
      'Biri sistemde olmayan sayfaları yokluyor', 'Bağlantı şifrelenmiyor (HTTPS kapalı)', 'deneme art arda yanlış parola girdi',
    ]);
    const ilk = kararlar[0]!;
    expect(within(ilk).getByText('Ne demek').nextElementSibling?.textContent).toContain('sunucunun kendisinden');
    expect(within(ilk).getByText('Ne oldu').nextElementSibling?.textContent).toContain('40 kez');
    expect(within(kararlar[1]!).queryByRole('button')).toBeNull();
    fireEvent.click(within(ilk).getByRole('button', { name: 'İncele ve kapat' }));
    expect(await screen.findByRole('dialog', { name: 'Adres taraması' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Sistem sağlığı özeti' })).getByText('Sağlık ayrıntısını görme yetkiniz yok.')).toBeTruthy();
  });

  it('sayfada tek birincil düğme: yalnız ilk kartın düğmesi birincil, öbür kartlarınki ikincil', async () => {
    const tarama = alarm({ id: 7, sinyal: 'adres-taramasi', onem: 'kritik', kullaniciAdi: null, ip: '127.0.0.1', gozlenenSayi: 40 });
    sunucuKur({
      'GET /guvenlik/ozet': () => json(200, ozet({ acikAlarm: { kritik: 1, yuksek: 0, orta: 1 } })),
      'GET /guvenlik-alarmlari': () => json(200, liste([alarm(), tarama])),
    });
    cizdir(<GuvenlikDurum />, YONETICI_ISLEMLERI);
    const kararlar = await screen.findAllByRole('article');
    expect(kararlar).toHaveLength(2);
    const [ilk, ikinci] = kararlar.map((k) => within(k).getByRole('button', { name: 'İncele ve kapat' }));
    expect(ilk!.classList.contains('tc-dugme-birincil')).toBe(true);
    expect(ikinci!.classList.contains('tc-dugme-birincil')).toBe(false);
    expect(ikinci!.classList.contains('tc-dugme-ikincil')).toBe(true);
    expect(document.querySelectorAll('.tc-dugme-birincil')).toHaveLength(1);
  });

  it('karar yoksa "Karar bekleyen konu yok" der; yalnız okuyan "İncele" görür', async () => {
    sunucuKur({ 'GET /guvenlik/ozet': () => json(200, ozet()), 'GET /guvenlik-alarmlari': () => json(200, liste([])), 'GET /guvenlik/koruma': () => json(200, korumaCevabi('acik')) });
    cizdir(<GuvenlikDurum />, YONETICI_ISLEMLERI);
    expect(await screen.findByText(/Karar bekleyen konu yok/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sorun yok' })).toBeTruthy();
    cleanup();
    sunucuKur({ 'GET /guvenlik/ozet': () => json(200, ozet({ acikAlarm: { kritik: 0, yuksek: 0, orta: 1 } })), 'GET /guvenlik-alarmlari': () => json(200, liste([alarm()])) });
    cizdir(<GuvenlikDurum />, ['sayfa.guvenlik', 'guvenlik.oku']);
    expect(await screen.findByRole('button', { name: 'İncele' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İncele ve kapat' })).toBeNull();
  });

  it('alarm, koruma, ayar ya da sağlık isteği düşünce söylenir; "Karar bekleyen konu yok" denmez (5178)', async () => {
    const saglam: Record<string, unknown> = {
      '/guvenlik/ozet': ozet(), '/guvenlik-alarmlari': liste([]), '/guvenlik/koruma': korumaCevabi('acik'), '/guvenlik/ayar-denetimi': { zaman: T, maddeler: [] } satisfies AyarDenetimiCevabi,
      '/saglik': { durum: 'ok' }, '/saglik/ayrinti': { veritabaniGecikmeMs: 4, sonGoc: null, commit: null, calismaSuresiSn: 600, ortam: 'test', isler: [], uyarilar: [] } satisfies Ayrinti,
      '/saglik/metrikler': { dakikalar: [] },
    };
    const adresler = await herIstegiDusur({
      sunucu: (yol) => { const g = saglam[yol.split('?')[0]!]; return g === undefined ? json(404, { kod: 'BULUNAMADI', mesaj: 'ORN' }) : json(200, g); },
      ciz: () => { cizdir(<GuvenlikDurum />, [...YONETICI_ISLEMLERI, 'saglik.ayrinti-oku']); },
      oturdu: () => { expect(screen.getByText('Karar bekleyen konu yok.')).toBeTruthy(); },
      haric: /^\/(oturum|saglik|saglik\/metrikler|saglik\/kapanmalar|guvenlik\/ayar-denetimi)$/, yasak: /Karar bekleyen konu yok/,
    });
    expect(adresler).toEqual(['/guvenlik-alarmlari', '/guvenlik/koruma', '/guvenlik/ozet', '/saglik/ayrinti']);
  });

  it('ayar denetimi gelmeyince koruma sayacının eksik olduğu yazar (5178)', async () => {
    sunucuKur({
      'GET /guvenlik/ozet': () => json(200, ozet()), 'GET /guvenlik-alarmlari': () => json(200, liste([])), 'GET /guvenlik/koruma': () => json(200, korumaCevabi('acik')),
      'GET /guvenlik/ayar-denetimi': () => json(500, { kod: 'SUNUCU', mesaj: 'ORN' }),
    });
    cizdir(<GuvenlikDurum />, YONETICI_ISLEMLERI);
    expect((await screen.findByRole('alert')).textContent).toContain('Alınamadı: Ayar denetimi. Geri yükleme denemesi listede yok.');
    expect(screen.getByText('Karar bekleyen konu yok.')).toBeTruthy();
  });

  it('sağlık uyarısı karar olur: iş kod adı okunur adla, yedek kararı Sistem Ayarları\'na götürür; kutular ve teknik ayrıntılar görünür', async () => {
    const ayrinti: Ayrinti = {
      veritabaniGecikmeMs: 4, sonGoc: null, commit: null, calismaSuresiSn: 600, ortam: 'test',
      isler: [{ ad: 'logo-stok-okumasi', sonBaslama: T, sonBitis: T, sonSonuc: 'hata', sonHata: 'Bağlantı yok', sonNeden: null }],
      uyarilar: [
        { tur: 'yedek', ileti: 'Yedek kapalı: yedek klasörü seçilmemiş ya da erişilemiyor.' },
        { tur: 'is', ileti: 'logo-stok-okumasi işi son turda hata verdi (Bağlantı yok).' },
      ],
    };
    sunucuKur({
      'GET /guvenlik/ozet': () => json(200, ozet()),
      'GET /guvenlik-alarmlari': () => json(200, liste([])),
      'GET /saglik': () => json(200, { durum: 'ok' } satisfies SaglikCevabi),
      'GET /saglik/ayrinti': () => json(200, ayrinti),
      'GET /saglik/metrikler': () => json(200, { dakikalar: [] } satisfies MetriklerCevabi),
    });
    cizdir(<GuvenlikDurum />, [...YONETICI_ISLEMLERI, 'saglik.ayrinti-oku']);
    const saglik = await screen.findByRole('region', { name: 'Sistem sağlığı özeti' });
    expect(await within(saglik).findByRole('heading', { name: 'Çalışıyor, yedekte sorun var' })).toBeTruthy();
    const yedek = (await screen.findByRole('heading', { name: 'Verilerin yedeği alınmıyor' })).closest('article')!;
    expect(within(yedek).getByText('Kritik')).toBeTruthy();
    expect(within(yedek).getByRole('button', { name: 'Sistem Ayarları' })).toBeTruthy();
    const is = screen.getByRole('heading', { name: 'Otomatik bir iş aksıyor' }).closest('article')!;
    expect(within(is).getByText('Ne oldu').nextElementSibling?.textContent).toBe('"Logo: stok okuması" işi son turda hata verdi (Bağlantı yok).');
    expect(screen.getByText('Alınmıyor')).toBeTruthy();
    expect(screen.getByText('1 iş hata verdi')).toBeTruthy();
    expect(screen.getByText('Teknik ayrıntılar')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Gidişat/ })).toBeTruthy();
  });

  it('korumalar kapalısı üstte listelenir; geri yükleme denemesi ayar denetiminden gelir; sayaç açık olanı sayar', async () => {
    const ayar: AyarDenetimiCevabi = {
      zaman: T, maddeler: [{ anahtar: 'geri-yukleme', baslik: 'Geri yükleme denemesi', aciklama: 'Yedek hiç geri yüklenerek denenmemiş.', durum: 'uyari' }],
    };
    sunucuKur({
      'GET /guvenlik/ozet': () => json(200, ozet()), 'GET /guvenlik-alarmlari': () => json(200, liste([])),
      'GET /guvenlik/koruma': () => json(200, korumaCevabi('kapali')), 'GET /guvenlik/ayar-denetimi': () => json(200, ayar),
    });
    cizdir(<GuvenlikDurum />, YONETICI_ISLEMLERI);
    const bolum = await screen.findByRole('region', { name: /Korumalar/ });
    await waitFor(() => expect(within(bolum).getAllByRole('listitem')).toHaveLength(3));
    expect(within(bolum).getAllByRole('listitem').map((l) => l.querySelector('b')?.textContent)).toEqual(['Şifreli bağlantı', 'Yedekten geri dönme denemesi', 'Değişiklik kaydı']);
    expect(within(bolum).getByText('Bakılmalı')).toBeTruthy();
    expect(within(bolum).getByText(/koruma açık/).textContent).toBe('1 / 3 koruma açık · 1 kapalı');
  });
});

describe('Koruma durumu sayfası', () => {
  it('sunucu durumu kartı maddeleri durum rozetiyle, son hataları hata koduyla gösterir', async () => {
    const durum: SunucuDurumuCevabi = {
      maddeler: [
        { anahtar: 'gunluk', baslik: 'Sunucu günlüğü', aciklama: 'Günlük yazılıyor.', durum: 'acik', deger: T },
        { anahtar: 'disk', baslik: 'Disk', aciklama: 'Yer az: Yedek.', durum: 'uyari', deger: 'Yedek: 1 GB boş / 100 GB' },
      ],
      sonHatalar: [{ zaman: T, ileti: 'Beklenmeyen hata', hata: 'Error: deneme', kod: 'ab12cd34' }],
    };
    sunucuKur({ 'GET /guvenlik/koruma': () => json(200, { maddeler: [] }), 'GET /guvenlik/sunucu-durumu': () => json(200, durum) });
    cizdir(<GuvenlikKoruma />);
    expect(await screen.findByText('Sunucu günlüğü')).toBeTruthy();
    expect(screen.getByText('Yedek: 1 GB boş / 100 GB')).toBeTruthy();
    expect(screen.getByText('Uyarı')).toBeTruthy();
    expect(screen.getByText('Hata kodu: ab12cd34')).toBeTruthy();
  });

  it('sunucu durumu okunamazsa yalnız kart hata gösterir; hata yoksa boş metin', async () => {
    sunucuKur({ 'GET /guvenlik/koruma': () => json(200, { maddeler: [] }), 'GET /guvenlik/ayar-denetimi': () => json(200, { zaman: T, maddeler: [] }) });
    cizdir(<GuvenlikKoruma />);
    const kart = (await screen.findByRole('heading', { name: 'Sunucu durumu' })).closest('.tc-kart') as HTMLElement;
    expect(await within(kart).findByText('Veri alınamadı')).toBeTruthy();
    cleanup();
    sunucuKur({ 'GET /guvenlik/koruma': () => json(200, { maddeler: [] }), 'GET /guvenlik/sunucu-durumu': () => json(200, { maddeler: [], sonHatalar: [] }) });
    cizdir(<GuvenlikKoruma />);
    expect(await screen.findByText('Son iki günün günlüğünde sunucu hatası yok')).toBeTruthy();
  });
});

describe('Ayar denetimi kartı (2164)', () => {
  const madde = (anahtar: string, baslik: string, durum: AyarDenetimiCevabi['maddeler'][number]['durum'], aciklama = 'Deneme açıklaması.') =>
    ({ anahtar, baslik, aciklama, durum });

  it('başlık rozeti hata ve uyarı sayısıdır; bilgi ve bilinmiyor sayılmaz', () => {
    expect(ayarOzeti([madde('a', 'A', 'uygun'), madde('b', 'B', 'bilgi'), madde('c', 'C', 'bilinmiyor')])).toEqual({ ton: 'tamam', metin: 'Uygun' });
    expect(ayarOzeti([madde('a', 'A', 'uyari'), madde('b', 'B', 'uyari')])).toEqual({ ton: 'uyari', metin: '2 uyarı' });
    expect(ayarOzeti([madde('a', 'A', 'hata'), madde('b', 'B', 'uyari')])).toEqual({ ton: 'hata', metin: '1 hata, 1 uyarı' });
    expect(ayarOzeti([madde('a', 'A', 'hata')])).toEqual({ ton: 'hata', metin: '1 hata' });
  });

  it('maddeleri açıklama ve durum rozetiyle gösterir; okunamazsa yalnız kart hata gösterir', async () => {
    const cevap: AyarDenetimiCevabi = {
      zaman: T,
      maddeler: [
        madde('gece-yedegi', 'Gece yedeği', 'uygun', 'Şifreli gece yedeği alınıyor.'),
        madde('dis-baglantilar', 'Dış bağlantılar', 'bilgi', 'Logo kapalı · SmartES kapalı · Etiket yazıcısı açık'),
        madde('calisan-surum', 'Çalışan sürüm', 'uyari', '1.0.0 · paket taraması: 0 kritik, 1 yüksek'),
      ],
    };
    sunucuKur({
      'GET /guvenlik/koruma': () => json(200, { maddeler: [] }),
      'GET /guvenlik/sunucu-durumu': () => json(200, { maddeler: [], sonHatalar: [] }),
      'GET /guvenlik/ayar-denetimi': () => json(200, cevap),
    });
    cizdir(<GuvenlikKoruma />);
    const kart = (await screen.findByRole('heading', { name: 'Ayar denetimi' })).closest('.tc-kart') as HTMLElement;
    expect(await within(kart).findByText('Gece yedeği')).toBeTruthy();
    expect(within(kart).getByText('1 uyarı')).toBeTruthy();
    expect(within(kart).getByText(/Etiket yazıcısı açık/)).toBeTruthy();
    expect(within(kart).getByText('Uygun')).toBeTruthy();
    expect(within(kart).getByText('Bilgi')).toBeTruthy();
    expect(within(kart).getByText('Uyarı')).toBeTruthy();
    cleanup();
    sunucuKur({ 'GET /guvenlik/koruma': () => json(200, { maddeler: [] }), 'GET /guvenlik/sunucu-durumu': () => json(200, { maddeler: [], sonHatalar: [] }) });
    cizdir(<GuvenlikKoruma />);
    const hataliKart = (await screen.findByRole('heading', { name: 'Ayar denetimi' })).closest('.tc-kart') as HTMLElement;
    expect(await within(hataliKart).findByText('Veri alınamadı')).toBeTruthy();
  });
});

describe('Güvenlik alarmları', () => {
  const ac = async (islemler?: Islem[]) => {
    cizdir(<GuvenlikAlarmlar />, islemler);
    const tablo = await screen.findByRole('table', { name: 'Güvenlik alarmları' });
    fireEvent.click(within(tablo).getByText('deneme · 10.0.0.9').closest('tr')!);
    return screen.findByRole('dialog');
  };

  it('varsayılan görünüm "etkin"dir; onay alarmın sürümünü gönderir', async () => {
    const cagrilar = sunucuKur({
      'GET /guvenlik-alarmlari': () => json(200, liste([alarm()])),
      'GET /guvenlik/kurallar': () => json(200, kurallar),
      'POST /guvenlik-alarmlari/5/onayla': () => json(200, alarm({ durum: 'onaylandi', onaylayanAdi: 'Deneme', onaylandi: T, surum: 2 })),
    });
    const pencere = await ac();
    expect(cagrilar.some((c) => c.yol.startsWith('/guvenlik-alarmlari?') && c.yol.includes('gorunum=etkin'))).toBe(true);
    expect(await within(pencere).findByText('Deneme koşul metni')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toEqual({ surum: 1 }));
    expect(await within(pencere).findByText('Onaylandı')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('kapatma notsuz gönderilmez; notla sürüm ve not gider', async () => {
    const cagrilar = sunucuKur({
      'GET /guvenlik-alarmlari': () => json(200, liste([alarm()])),
      'GET /guvenlik/kurallar': () => json(200, kurallar),
      'POST /guvenlik-alarmlari/5/kapat': () => json(200, alarm({ durum: 'kapandi', kapatanAdi: 'Deneme', kapandi: T, kapanisNotu: 'Deneme not', surum: 2 })),
    });
    const pencere = await ac();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Alarmı kapat' }));
    expect(await within(pencere).findByRole('alert')).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(within(pencere).getByLabelText('Kapanış notu'), { target: { value: '  Deneme not ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Alarmı kapat' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toEqual({ surum: 1, not: 'Deneme not' }));
    expect(await within(pencere).findByText('Deneme not')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Alarmı kapat' })).toBeNull();
  });

  it('eski sürümde onay yazılmaz; alarmın güncel hali okunup gösterilir', async () => {
    const guncel = alarm({ durum: 'onaylandi', onaylayanAdi: 'Başka deneme', onaylandi: T, surum: 2 });
    const cagrilar = sunucuKur({
      'GET /guvenlik-alarmlari': () => json(200, liste([alarm()])),
      'GET /guvenlik/kurallar': () => json(200, kurallar),
      'POST /guvenlik-alarmlari/5/onayla': () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.', ayrinti: { neden: 'eski-surum' } }),
      'GET /guvenlik-alarmlari/5': () => json(200, guncel),
    });
    const pencere = await ac();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    expect(await within(pencere).findByText(/Başka deneme/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'GET' && c.yol === '/guvenlik-alarmlari/5')).toBe(true);
  });

  it('yalnız okuma yetkisi olan alarmı görür; onay ve kapatma düğmesi görmez', async () => {
    sunucuKur({ 'GET /guvenlik-alarmlari': () => json(200, liste([alarm()])), 'GET /guvenlik/kurallar': () => json(200, kurallar) });
    const pencere = await ac(['sayfa.guvenlik', 'guvenlik.oku']);
    expect(within(pencere).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(pencere).queryByRole('button', { name: 'Alarmı kapat' })).toBeNull();
    expect(within(pencere).getByText('Alarmı onaylama ve kapatma yetkiniz yok.')).toBeTruthy();
  });
});

const kilitler = (satirlar: KilitListeCevabi['satirlar']): KilitListeCevabi => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });

describe('4814: güvenlik listelerinin sırası sunucudadır', () => {
  const sayfali = <S,>(satir: S) => () => json(200, { satirlar: [satir], toplam: 120, sayfa: 1, sayfaBoyu: 50 });
  const bos = () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
  const YOLLAR = {
    'GET /guvenlik-alarmlari': sayfali(alarm()),
    'GET /guvenlik/reddedilen-istekler': sayfali({ id: 2, zaman: T, neden: 'yetki', kisiId: 7, kisiAdi: 'Deneme Kişi', yontem: 'GET', yol: '/finans/faturalar', ip: '10.0.0.5' }),
    'GET /guvenlik/kilitler': bos, 'GET /guvenlik/engeller': bos, 'GET /guvenlik/oturumlar': bos,
  };
  const OTURUM = { id: 1, kisiId: 7, kisiAdi: 'Deneme Kişi', acildi: T, sonGorulme: T, ip: '10.0.0.5', tarayici: null, buOturum: false };
  const ENGEL: Engel = {
    id: 21, basvuruKodu: 'G-0021', kural: 'adres-taramasi', kip: 'engelle', kapsam: 'tum', ip: '10.66.0.1', kisiId: null, kisiAdi: null, sayi: 5,
    basladi: T, bitis: T, durum: 'etkin', kaldiranAdi: null, kaldirildi: null,
  };

  it.each([
    ['Güvenlik alarmları', <GuvenlikAlarmlar key="a" />, YOLLAR, '/guvenlik-alarmlari', 'son'],
    ['Reddedilen istekler', <GuvenlikReddedilenler key="r" />, YOLLAR, '/guvenlik/reddedilen-istekler', 'zaman'],
    ['Açık oturumlar', <GuvenlikOturumlar key="o" />, { ...YOLLAR, 'GET /guvenlik/oturumlar': sayfali(OTURUM) }, '/guvenlik/oturumlar', 'kisi'],
    ['Otomatik engeller', <GuvenlikOturumlar key="e" />, { ...YOLLAR, 'GET /guvenlik/engeller': sayfali(ENGEL) }, '/guvenlik/engeller', 'bitis'],
    ['Giriş denemeleri', <GuvenlikGirisler key="g" />, { 'GET /guvenlik/girisler': sayfali({ id: 1, kullaniciAdi: 'deneme', ip: null, sonuc: 'basarili', zaman: T }) }, '/guvenlik/girisler', 'zaman'],
  ] as const)('%s: başlık sırayı gönderir, ikinci sayfadan birinciye döner', async (tablo, ekran, yollar, yol, sutun) => {
    const cagrilar = sunucuKur(yollar);
    cizdir(ekran);
    const son = () => { const p = new URL(cagrilar.filter((c) => c.yol.split('?')[0] === yol).at(-1)!.yol, 'http://x').searchParams; return [p.get('sayfa'), p.get('sirala'), p.get('yon')]; };
    await screen.findByRole('table', { name: tablo });
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son()).toEqual(['2', null, null]));
    const baslik = () => screen.getByRole('table', { name: tablo }).querySelector(`[data-sutun="${sutun}"] .tc-tablo-sirala`)!;
    fireEvent.click(baslik());
    await waitFor(() => expect(son()).toEqual(['1', sutun, 'artan']));
    fireEvent.click(baslik());
    await waitFor(() => expect(son()).toEqual(['1', sutun, 'azalan']));
  });
});

describe('Oturumlar ve koruma', () => {
  it('kilitli hesap listelenir; yönetici onayla kilidi açar, okuyan açma düğmesi görmez', async () => {
    const satir = { id: 9, kullaniciAdi: 'deneme-kilit', kilitlendi: T, bitis: T };
    const cagrilar = sunucuKur({
      'GET /guvenlik/oturumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies OturumlarCevabi),
      'GET /guvenlik/kilitler': () => json(200, kilitler([satir])),
      'POST /guvenlik/kilitler/9/ac': () => json(200, { acilan: 1 }),
    });
    cizdir(<GuvenlikOturumlar />);
    const tablo = await screen.findByRole('table', { name: 'Kilitli hesaplar' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Kilidi aç' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kilidi aç' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/guvenlik/kilitler/9/ac' && JSON.stringify(c.govde) === '{}')).toBe(true));
    cleanup();
    sunucuKur({ 'GET /guvenlik/oturumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }), 'GET /guvenlik/kilitler': () => json(200, kilitler([satir])) });
    cizdir(<GuvenlikOturumlar />, ['sayfa.guvenlik', 'guvenlik.oku']);
    const okunan = await screen.findByRole('table', { name: 'Kilitli hesaplar' });
    expect(within(okunan).getByText('deneme-kilit')).toBeTruthy();
    expect(within(okunan).queryByRole('button', { name: 'Kilidi aç' })).toBeNull();
  });

  it('otomatik engeller (4119): neden ve cihaz yöneticide görünür; yalnız etkin engelde Kaldır var, okuyan düğme görmez', async () => {
    const engel = (o: Partial<Engel>): Engel => ({
      id: 21, basvuruKodu: 'G-0021', kural: 'adres-taramasi', kip: 'engelle', kapsam: 'tum', ip: '10.66.0.1', kisiId: null, kisiAdi: null, sayi: 5,
      basladi: T, bitis: T, durum: 'etkin', kaldiranAdi: null, kaldirildi: null, ...o,
    });
    const engelCevabi: EngelListeCevabi = {
      satirlar: [engel({}), engel({ id: 22, basvuruKodu: 'G-0022', kural: 'cok-ad', kapsam: 'giris', ip: '10.66.0.2', durum: 'kaldirildi', kaldiranAdi: 'Deneme', kaldirildi: T }),
        engel({ id: 23, basvuruKodu: 'G-0023', kural: 'yetki-reddi', kip: 'kaydet', kapsam: 'kisi', ip: null, kisiId: 7, kisiAdi: 'ORN Vardiya Sorumlusu Yardımcısı Uzun Ad', durum: 'kayit' })],
      toplam: 3, sayfa: 1, sayfaBoyu: 50,
    };
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    const cagrilar = sunucuKur({
      'GET /guvenlik/oturumlar': () => json(200, bos), 'GET /guvenlik/kilitler': () => json(200, kilitler([])),
      'GET /guvenlik/engeller': () => json(200, engelCevabi), 'POST /guvenlik/engeller/21/kaldir': () => json(200, { id: 21 }),
    });
    cizdir(<GuvenlikOturumlar />);
    const tablo = await screen.findByRole('table', { name: 'Otomatik engeller' });
    expect(within(tablo).getByText('Adres taraması')).toBeTruthy();
    expect(within(tablo).getByText('Bir cihazdan çok adla giriş')).toBeTruthy();
    expect(within(tablo).getByText('Bütün istekler')).toBeTruthy();
    // Kullanıcının söylediği başvuru kodu satırda görünür ve dar ekranda kırılmaz.
    expect(within(tablo).getByText('G-0021').closest('td')?.classList.contains('tc-tablo-kirilmaz')).toBe(true);
    // Arayüz bakışı (4119-2): adres dar ekranda ortadan kırılırsa okunmaz; hücre kırılmaz sınıfı taşır.
    expect(within(tablo).getByText('10.66.0.1').classList.contains('tc-guvenlik-adres')).toBe(true);
    // Arayüz bakışı (4119-8): kişi adı kırılmaz değildir, dar ekranda sarar.
    const kisi = within(tablo).getByText('ORN Vardiya Sorumlusu Yardımcısı Uzun Ad');
    expect(kisi.closest('td')?.classList.contains('tc-tablo-kirilmaz')).toBe(false);
    expect(kisi.classList.contains('tc-guvenlik-adres')).toBe(false);
    // Kart görünümünde değer etiketin altında tam satır alır: adres kesilmez, kişi adı sarar.
    expect(kisi.closest('td')?.classList.contains('tc-tablo-tam')).toBe(true);
    expect(within(tablo).getByText('10.66.0.1').closest('td')?.classList.contains('tc-tablo-tam')).toBe(true);
    expect(within(tablo).getAllByRole('button', { name: 'Kaldır' })).toHaveLength(1);
    fireEvent.click(within(tablo).getByRole('button', { name: 'Kaldır' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Engeli kaldır' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/guvenlik/engeller/21/kaldir')).toBe(true));
    cleanup();
    sunucuKur({ 'GET /guvenlik/oturumlar': () => json(200, bos), 'GET /guvenlik/kilitler': () => json(200, kilitler([])), 'GET /guvenlik/engeller': () => json(200, engelCevabi) });
    cizdir(<GuvenlikOturumlar />, ['sayfa.guvenlik', 'guvenlik.oku']);
    const okunan = await screen.findByRole('table', { name: 'Otomatik engeller' });
    expect(within(okunan).getByText('10.66.0.1')).toBeTruthy();
    expect(within(okunan).queryByRole('button', { name: 'Kaldır' })).toBeNull();
  });

  it('VPN aralığı doluysa kurallar muafiyeti ve muaf kuralları gösterir; boşken göstermez', async () => {
    sunucuKur({ 'GET /guvenlik/kurallar': () => json(200, { ...kurallar, vpnAraliklari: ['10.30.0.0/16'], muafSinyaller: ['hatali-giris-serisi'] } satisfies KurallarCevabi) });
    cizdir(<GuvenlikKurallar />);
    expect(await screen.findByText(/10\.30\.0\.0\/16 aralığından/)).toBeTruthy();
    cleanup();
    sunucuKur({ 'GET /guvenlik/kurallar': () => json(200, kurallar) });
    cizdir(<GuvenlikKurallar />);
    expect(await screen.findByRole('table', { name: 'Alarm kuralları' })).toBeTruthy();
    expect(screen.queryByText('VPN muafiyeti')).toBeNull();
  });

  it('kilit yokken boş durum gösterir; kendi oturumunu kapatma düğmesi yoktur', async () => {
    const cevap: OturumlarCevabi = {
      toplam: 2, sayfa: 1, sayfaBoyu: 50,
      satirlar: [
        { id: 1, kisiId: 1, kisiAdi: 'Deneme bir', acildi: T, sonGorulme: T, ip: null, tarayici: null, buOturum: true },
        { id: 2, kisiId: 2, kisiAdi: 'Deneme iki', acildi: T, sonGorulme: T, ip: null, tarayici: null, buOturum: false },
      ],
    };
    const cagrilar = sunucuKur({
      'GET /guvenlik/oturumlar': () => json(200, cevap), 'GET /guvenlik/kilitler': () => json(200, kilitler([])),
      'POST /guvenlik/oturumlar/2/kapat': () => json(200, { id: 2 }),
    });
    cizdir(<GuvenlikOturumlar />);
    expect(await screen.findByText('Kilitli hesap yok')).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'Açık oturumlar' });
    expect(within(within(tablo).getByText(/Deneme bir/).closest('tr')!).queryByRole('button', { name: 'Kapat' })).toBeNull();
    fireEvent.click(within(within(tablo).getByText(/Deneme iki/).closest('tr')!).getByRole('button', { name: 'Kapat' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Oturumu kapat' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/guvenlik/oturumlar/2/kapat' && JSON.stringify(c.govde) === '{}')).toBe(true));
  });

  it('oturum listesi arama kutusu sunucuya gider (GUV-4)', async () => {
    const cagrilar = sunucuKur({
      'GET /guvenlik/oturumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies OturumlarCevabi),
      'GET /guvenlik/kilitler': () => json(200, kilitler([])),
    });
    cizdir(<GuvenlikOturumlar />);
    fireEvent.change(await screen.findByPlaceholderText('Kişi, cihaz ya da tarayıcı'), { target: { value: 'deneme' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol.includes('/guvenlik/oturumlar') && c.yol.includes('ara=deneme'))).toBe(true));
  });

  it('oturum girişteki cihaz adresi ve tarayıcı özetiyle görünür; bilinmeyen boş çizgidir (386 a)', async () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0';
    const cevap: OturumlarCevabi = {
      toplam: 2, sayfa: 1, sayfaBoyu: 50,
      satirlar: [
        { id: 1, kisiId: 1, kisiAdi: 'Deneme bir', acildi: T, sonGorulme: T, ip: '192.0.2.5', tarayici: ua, buOturum: true },
        { id: 2, kisiId: 2, kisiAdi: 'Deneme iki', acildi: T, sonGorulme: T, ip: null, tarayici: null, buOturum: false },
      ],
    };
    sunucuKur({ 'GET /guvenlik/oturumlar': () => json(200, cevap), 'GET /guvenlik/kilitler': () => json(200, kilitler([])) });
    cizdir(<GuvenlikOturumlar />);
    const tablo = await screen.findByRole('table', { name: 'Açık oturumlar' });
    const bir = within(within(tablo).getByText(/Deneme bir/).closest('tr')!);
    expect(bir.getByText('192.0.2.5')).toBeTruthy();
    expect(bir.getByText('Edge · Windows').getAttribute('title')).toBe(ua);
    expect(within(within(tablo).getByText(/Deneme iki/).closest('tr')!).getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('tarayıcı özeti: bilinen tarayıcı ve sistem adı, bilinmeyen için "Diğer"', () => {
    expect(tarayiciOzeti('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36')).toBe('Chrome · Android');
    expect(tarayiciOzeti('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1')).toBe('Safari · iOS');
    expect(tarayiciOzeti('Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0')).toBe('Firefox · Linux');
    expect(tarayiciOzeti('Deneme/1.0')).toBe('Diğer');
  });

  it('okunamayan koruma maddesi "Bilinmiyor" görünür, açık sayılmaz', async () => {
    const cevap: KorumaCevabi = {
      maddeler: [
        { anahtar: 'tarama', baslik: 'Güvenlik taraması', aciklama: 'Deneme', durum: 'acik', deger: T },
        { anahtar: 'yedek', baslik: 'Yedek', aciklama: 'Deneme', durum: 'bilinmiyor', deger: null },
      ],
    };
    sunucuKur({ 'GET /guvenlik/koruma': () => json(200, cevap) });
    cizdir(<GuvenlikKoruma />);
    expect(await screen.findByText('Bilinmiyor')).toBeTruthy();
    expect(screen.getAllByText('Açık')).toHaveLength(1);
    // GUV-4: zaman değeri ham ISO değil, okunur biçimde ve yılıyla.
    expect(screen.queryByText(T)).toBeNull();
    expect(screen.getByText(/2099/)).toBeTruthy();
  });
});

describe('Güvenlik Merkezi reddedilen istekler (1370 a)', () => {
  const ret: RetListeCevabi = {
    satirlar: [
      { id: 2, zaman: T, neden: 'yetki', kisiId: 7, kisiAdi: 'Deneme Kişi', yontem: 'GET', yol: '/finans/faturalar', ip: '10.0.0.5' },
      { id: 1, zaman: T, neden: 'adres-yok', kisiId: null, kisiAdi: null, yontem: 'GET', yol: '/api/yonetim', ip: '10.0.0.6' },
    ],
    toplam: 2, sayfa: 1, sayfaBoyu: 50,
  };

  it('neden, kişi, istek ve cihazı listeler; neden süzgeci sunucuya gider', async () => {
    const cagrilar = sunucuKur({ 'GET /guvenlik/reddedilen-istekler': () => json(200, ret) });
    cizdir(<GuvenlikReddedilenler />);
    const tablo = await screen.findByRole('table', { name: 'Reddedilen istekler' });
    expect(within(tablo).getByText('Yetki yok')).toBeTruthy();
    expect(within(tablo).getByText('Deneme Kişi')).toBeTruthy();
    expect(within(tablo).getByText('GET /finans/faturalar')).toBeTruthy();
    expect(within(tablo).getByText('Adres yok')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Neden'), { target: { value: 'kapsam' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol.includes('neden=kapsam'))).toBe(true));
  });
  it('4970 GUV-2: isteğin sayfası ve niyeti yazılır; var olmayan adres yalnız adresiyle görünür', async () => {
    sunucuKur({ 'GET /guvenlik/reddedilen-istekler': () => json(200, ret) });
    cizdir(<GuvenlikReddedilenler />);
    expect(await screen.findByText(/: açmak istedi$/)).toBeTruthy();
    expect(screen.getAllByText(/istedi$/)).toHaveLength(1);
    const yetki = (yol: string) => istekSayfasi({ yol, neden: 'yetki' });
    expect(yetki('/satin-alma-talepleri/:id')).toBe('Satın Alma');
    expect(yetki('/adimli-emirler/:id/bitir')).toBe('Üretim Emirleri');
    expect(yetki('/denetim-kayitlari')).toBe('Denetim Kaydı');
    expect(yetki('/bilinmeyen-uc')).toBeNull();
    expect(istekSayfasi({ yol: '/finans', neden: 'adres-yok' })).toBeNull();
    expect(istekNiyeti('POST')).toBe('değiştirmek istedi');
    // Elle eşlenen her uç var olan bir sayfayı gösterir.
    expect(Object.keys(UC_SAYFASI).filter((uc) => yetki(`/${uc}`) === null)).toEqual([]);
  });
});

describe('Yönetici işlemleri (4970 GUV-3)', () => {
  const ac = (islemler: Islem[]) => cizdir(
    <Routes>
      <Route path="/" element={<GuvenlikYoneticiIslemleri />} />
      <Route path="/denetim" element={<Adres />} />
    </Routes>, islemler,
  );
  function Adres() { return <p>Denetim {useLocation().search}</p>; }

  it('ara sayfa göstermeden süzülmüş Denetim Kaydı açılır; yetkisiz kişi nedenini görür', () => {
    ac(['sayfa.guvenlik', 'guvenlik.oku', 'sayfa.denetim']);
    expect(screen.getByText('Denetim ?modul=ayarlar,guvenlik,imza-yetkileri,kisiler')).toBeTruthy();
    cleanup();
    ac(['sayfa.guvenlik', 'guvenlik.oku']);
    expect(screen.getByText('Denetim kaydını görme yetkiniz yok.')).toBeTruthy();
  });
});
