import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { DisBaglantilarCevabi, EkranHatalariCevabi, GunlukCevabi, KapanmaAyrintisi, KapanmalarCevabi, OlculerCevabi, SuAnCevabi, VeritabaniCevabi, YukCevabi } from '#paylasilan/sozlesme/saglik.ts';
import type { SorunlarCevabi } from '#paylasilan/sozlesme/sorun.ts';
import type { ZamanindaCevabi } from '#paylasilan/sozlesme/plan.ts';
import '../../ortak/rota/ust-eylemler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ustEylemler } from './ust-eylem.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['saglik.ayrinti-oku'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const simdi = SABIT_AN;
const once = (gun: number): string => new Date(simdi - gun * 86_400_000).toISOString();

const KAPANMALAR: KapanmalarCevabi = {
  kapanmalar: [
    { id: 12, kapandiAn: once(1), acildiAn: once(1), kapaliSn: 100, cikisKodu: 134, sinyal: null, neden: 'bellek-tasmasi' },
    { id: 11, kapandiAn: once(3), acildiAn: once(3), kapaliSn: 130, cikisKodu: 0, sinyal: null, neden: 'guncelleme' },
    { id: 10, kapandiAn: once(70), acildiAn: once(70), kapaliSn: 40, cikisKodu: null, sinyal: null, neden: 'bilinmiyor' },
  ],
};
const ayrinti = (id: number, neden: KapanmaAyrintisi['neden'], an: string): KapanmaAyrintisi => ({
  id, kapandiAn: an, acildiAn: an, kapaliSn: 100, cikisKodu: 134, sinyal: null, neden, kanit: neden === 'bilinmiyor' ? null : 'rapor: heap out of memory', yigin: null,
  hataSatirlari: [{ zaman: an, duzey: 'hata', ileti: 'Plan hesabı bellek sınırını aştı', hataKodu: '1a2b3c4d', hata: null }],
  surenIstekler: [{ yontem: 'POST', adres: '/plan/hesapla', kisiId: 12, sureSn: 38 }], bellek: null, dakikalar: [],
});

const SU_AN: SuAnCevabi = {
  an: new Date(simdi).toISOString(), surenIstekler: [{ yontem: 'POST', adres: '/plan/hesapla', kisiId: 12, sureSn: 14 }],
  planHesaplari: [{ tur: 'motor', calisan: 1, biten: 4, zamanAsimi: 0, bellekAsimi: 0, hata: 0, sonSureMs: 3000, enUzunSureMs: 9000 }],
  acikOturum: 3, veritabani: { baglanti: 4, azami: 100, kilitBekleyen: 1 },
  kilitler: [{ sorgu: 'UPDATE t SET a = $1 WHERE id = $2', bekletenIslem: 4321, beklemeSn: 6 }],
  bellek: { yiginBayt: 800_000_000, yiginSiniriBayt: 1_000_000_000, rssBayt: 900_000_000 }, sunucuAcilis: once(2),
};
const YUK: YukCevabi = {
  donem: '24s', baslangic: once(1), tekrarEsik: { kez: 5, saniye: 30 },
  tekrarlar: [{ kisiId: 7, yontem: 'POST', adres: '/uretim/baslat', kez: 9, hatali: 9, sonDurum: 409, sonHata: 'Çakışma', sonAn: new Date(simdi - 60_000).toISOString() }],
  mesguUclar: [{ yontem: 'GET', yol: '/plan', istek: 100, toplamMs: 50_000, ortMs: 500, sorguIstekBasina: 12, ortCevapBayt: 2048, cakisma409: 0 }],
  takilmalar: [{ an: new Date(simdi - 3_600_000).toISOString(), takilmaMs: 4000, suren: [], sonBiten: null }],
  takilmaEsikMs: 2000, ekranlar: [{ ekran: 'bilinmiyor', istekDk: 30, kisiSayisi: 5 }],
};
const DIS: DisBaglantilarCevabi = { baglantilar: [
  { anahtar: 'logo', durum: 'calisiyor', sonBasari: null, sonHata: null, bekleyen: null, yenidenDenenen: null },
  { anahtar: 'tezgah', durum: 'bilinmiyor', sonBasari: null, sonHata: null, bekleyen: null, yenidenDenenen: null },
] };

const SORUN_YOK: SorunlarCevabi = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, sayilar: { acik: 0, geri: 0, bekleyen: 0 }, son24Saat: 0, kaydedilemeyen: 0, dolu: false };
let EKRAN: EkranHatalariCevabi = { donem: '7g', son24Saat: 2, toplam: 140, enCok: 100, sonBildirim: new Date(simdi - 120_000).toISOString(), satirlar: [
  { id: 5, hata: 'TypeError: ad okunamadı', sayfa: '/uretim-emirleri', yigin: 'TypeError: ad okunamadı\n  at Satir (a.js:1)', surum: '0.9.14', kez: 23, kisiSayisi: 4, sonKisiId: 12, ilkAn: once(3), sonAn: new Date(simdi - 60_000).toISOString() },
] };
const VERITABANI_ILK: VeritabaniCevabi = { enCok: 20, eklenti: 'yok', sorgular: [], tablolar: [{ ad: 'plan_adimlari', okunanSatir: 5000, tamTarama: 1940, dizinTaramasi: 210, yazma: 4200, dizinEksikOlabilir: true }] };
let veritabani: VeritabaniCevabi = VERITABANI_ILK;
const OLCU_BOS: OlculerCevabi = { ekranAcilis: [] };
const ZAMANINDA_BOS: ZamanindaCevabi = { gun: 7, toleransDk: 480, oran: null, zamaninda: 0, toplam: 0, plansiz: 0, olculemeyen: 0 };
let olculer = OLCU_BOS;
let zamaninda = ZAMANINDA_BOS;
// Testler rastgele sırada koşar: bir testin değiştirdiği cevap ötekine sızmasın.
beforeEach(() => { veritabani = VERITABANI_ILK; olculer = OLCU_BOS; zamaninda = ZAMANINDA_BOS; });

function sunucuKur(gunluk: (adres: string) => Response = () => json(200, { satirlar: [], sonraki: null, dosyalar: [], gunler: [] } satisfies GunlukCevabi)) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return json(200, { kullanici: YONETICI });
    if (yol === '/saglik') return json(200, { durum: 'ok' });
    if (yol === '/saglik/ayrinti') return json(200, { veritabaniGecikmeMs: 1, sonGoc: null, commit: null, calismaSuresiSn: 5, ortam: 'test', isler: [], uyarilar: [] });
    if (yol === '/saglik/metrikler') return json(200, { dakikalar: [] });
    if (yol === '/saglik/kapanmalar') return json(200, KAPANMALAR);
    if (yol === '/saglik/su-an') return json(200, SU_AN);
    if (yol.startsWith('/saglik/yuk')) return json(200, YUK);
    if (yol === '/saglik/dis-baglantilar') return json(200, DIS);
    if (yol.startsWith('/saglik/sorunlar?')) return json(200, SORUN_YOK);
    if (yol.startsWith('/saglik/ekran-hatalari')) return json(200, EKRAN);
    if (yol === '/saglik/veritabani') return json(200, veritabani);
    if (yol === '/saglik/olculer') return json(200, olculer);
    if (yol === '/plan/olcu/zamaninda') return json(200, zamaninda);
    const m = /^\/saglik\/kapanmalar\/(\d+)$/.exec(yol);
    if (m?.[1] !== undefined) {
      const k = KAPANMALAR.kapanmalar.find((x) => String(x.id) === m[1]);
      return k === undefined ? json(404, { kod: 'BULUNAMADI', mesaj: 'Kapanma kaydı bulunamadı.' }) : json(200, ayrinti(k.id, k.neden, k.kapandiAn));
    }
    if (yol.startsWith('/saglik/gunluk?')) return gunluk(yol);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Hesap menüsündeki düğme yönlendirici içinde, adresteki ?sistem= parametresiyle açılır.
function ac(adres: string) {
  const eylem = ustEylemler[0];
  if (eylem === undefined) throw new Error('Sistem eylemi yok');
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><eylem.dugme /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem İzleme B', () => {
  it('Şu an: kutular, süren istek, plan hesabı ve kilit bekleyen yazılır; bellek %80 dikkat der', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=suan');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText('POST /plan/hesapla')).toBeTruthy();
    expect(within(pencere).getByText('%80')).toBeTruthy();
    expect(within(pencere).getByText('UPDATE t SET a = $1 WHERE id = $2')).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Duraklat' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Duraklat' }));
    expect(within(pencere).getByText(/Yenileme durdu/)).toBeTruthy();
  });

  it('Yük: tekrar eden deneme, meşgul uç, takılma ve ekran yükü; dönem düğmesi 1 saati ister', async () => {
    const istekler = sunucuKur();
    ac('/ayarlar?sistem=yuk');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect((await within(pencere).findAllByText('POST /uretim/baslat')).length).toBeGreaterThan(0);
    expect(within(pencere).getAllByText('GET /plan').length).toBeGreaterThan(0);
    expect(within(pencere).getAllByText('Bilinmiyor').length).toBeGreaterThan(0);
    fireEvent.click(within(pencere).getByRole('button', { name: '1 saat' }));
    await waitFor(() => { expect(istekler).toContain('/saglik/yuk?donem=1s'); });
  });

  it('Dış bağlantılar: kanıtsız bağlantı "Bilinmiyor" ve tek neden satırı; plan motoru kartı vardır', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=dis');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText('Tezgah okuma')).toBeTruthy();
    expect(within(pencere).getAllByText(/Plan motoru/).length).toBeGreaterThan(0);
    expect(within(pencere).getAllByText('Durumu ölçülmüyor; modül bildirmiyor.').length).toBeGreaterThan(0);
    expect(within(pencere).getAllByText('Durum doğrulanamıyor: modül başarı ya da hata kaydı bildirmiyor.').length).toBeGreaterThan(0);
  });

  it('Özet: üç kutu ve son 24 saatin olayları; 7 günde plansız kapanma kutuya yazılır', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=ozet');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect((await within(pencere).findAllByText('1 plansız')).length).toBeGreaterThan(0);
    expect(within(pencere).getByRole('list', { name: 'Son 24 saatin olayları' })).toBeTruthy();
  });
});

describe('Sistem İzleme C', () => {
  it('Eski ekran hataları: gruplanmış satır, ayrıntıda yığın; Sorunlar listesine dönülür', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=sorunlar&eski=1&donem=7g');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect((await within(pencere).findAllByText('TypeError: ad okunamadı')).length).toBeGreaterThan(0);
    fireEvent.click(within(pencere).getAllByRole('button', { name: /^Ayrıntı: TypeError: ad okunamadı/ })[0] as HTMLElement);
    expect(await within(pencere).findByText(/at Satir \(a\.js:1\)/)).toBeTruthy();
    expect(within(pencere).getAllByText('0.9.14').length).toBeGreaterThan(1);
    fireEvent.click(within(pencere).getByRole('button', { name: "Sorunlar'a dön" }));
    expect(await within(pencere).findByText('Açık sorun yok')).toBeTruthy();
  });

  it('Eski ekran hataları: liste kesilmişse toplam yazılır; boş listede yok denir', async () => {
    const ilk = EKRAN;
    sunucuKur();
    ac('/ayarlar?sistem=sorunlar&eski=1&donem=7g');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText(/En son görülen 100 hata gösteriliyor; bu dönemde toplam 140 ayrı hata var/)).toBeTruthy();
    cleanup();
    EKRAN = { ...ilk, toplam: 0, sonBildirim: null, satirlar: [] };
    sunucuKur();
    ac('/ayarlar?sistem=sorunlar&eski=1&donem=7g');
    const bos = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(bos).findByText(/Bu dönemde eski ekran hatası yok/)).toBeTruthy();
    EKRAN = ilk;
  });

  it('Veritabanı: eklenti yokken açıklama (sayı uydurulmaz), tabloda "Dizin eksik olabilir" işareti', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=veritabani');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText(/pg_stat_statements eklentisi kurulu değil/)).toBeTruthy();
    expect(within(pencere).getAllByText(/ilk 20/, { selector: 'span' })).toHaveLength(2);
    expect((await within(pencere).findAllByText(/Dizin eksik olabilir/)).length).toBeGreaterThan(0);
  });

  it('Ölçüler: veri yokken iki ölçü de "Henüz ölçü yok" der, sıfır uydurulmaz', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=olculer');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByRole('heading', { name: 'Ekran açılış süresi' })).toBeTruthy();
    expect(await within(pencere).findByText('Henüz ölçü yok.')).toBeTruthy();
    expect(await within(pencere).findByText(/Henüz ölçü yok: son 7 günde biten emir yok/)).toBeTruthy();
    expect(within(pencere).getAllByText('—')).toHaveLength(2);
    expect(within(pencere).getByText('Henüz ölçü yok')).toBeTruthy();
    expect(within(pencere).queryByText(/%0/)).toBeNull();
  });

  it('Ölçüler: ortanca 1 sn altındaki ekranı sayar, önbellekten açılan (ortancasız) ekran paydaya girmez; zamanında oranı ve dökümü', async () => {
    olculer = { ekranAcilis: [
      { rota: '/ORN-a', tamam: 10, onbellek: 2, terk: 1, hata: 1, zamanAsimi: 0, ortancaMs: 640, p75Ms: 910 },
      { rota: '/ORN-b', tamam: 5, onbellek: 0, terk: 0, hata: 0, zamanAsimi: 1, ortancaMs: 1480, p75Ms: 2210 },
      { rota: '/ORN-c', tamam: 4, onbellek: 4, terk: 0, hata: 0, zamanAsimi: 0, ortancaMs: null, p75Ms: null },
    ] };
    zamaninda = { gun: 7, toleransDk: 480, oran: 0.72, zamaninda: 31, toplam: 43, plansiz: 6, olculemeyen: 2 };
    sunucuKur();
    ac('/ayarlar?sistem=olculer');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText('1 / 2')).toBeTruthy();
    expect(within(pencere).getByText('Ortancası ölçülen 2 ekrandan')).toBeTruthy();
    expect(await within(pencere).findByText('%72')).toBeTruthy();
    expect(within(pencere).getByText('31 / 43 emir')).toBeTruthy();
    const satir = (rota: string) => within(pencere).getAllByRole('row').find((r) => within(r).queryByText(rota) !== null)!;
    const hucreler = (rota: string) => within(satir(rota)).getAllByRole('cell').map((h) => h.textContent);
    // Ekran, Ortanca, P75, Açılış, Önbellekten, Terk+hata+zaman aşımı
    expect(hucreler('/ORN-a')).toEqual(['/ORN-a', '0,6 sn', '0,9 sn', '10', '2', '2']);
    expect(hucreler('/ORN-b')).toEqual(['/ORN-b', '1,5 sn', '2,2 sn', '5', '0', '1']);
    expect(hucreler('/ORN-c')).toEqual(['/ORN-c', '—', '—', '4', '4', '0']);
    expect(within(pencere).getByText('Planı olmayan emir').nextElementSibling?.textContent).toBe('6');
    expect(within(pencere).getByText('Ölçülemeyen').nextElementSibling?.textContent).toBe('2');
    expect(within(pencere).getByText('8 saat')).toBeTruthy();
  });

  it('Veritabanı: eklenti varken pahalı sorgular listelenir', async () => {
    veritabani = { enCok: 20, eklenti: 'var', sorgular: [{ sorgu: 'SELECT * FROM uretim_emirleri WHERE durum = $1', cagri: 3120, toplamMs: 436_000, ortMs: 140, satir: 93_600 }], tablolar: [] };
    sunucuKur();
    ac('/ayarlar?sistem=veritabani');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect((await within(pencere).findAllByText(/SELECT \* FROM uretim_emirleri/)).length).toBeGreaterThan(0);
  });
});

describe('Sistem İzleme', () => {
  it('adresteki ?sistem=kapanmalar&kayit=12 pencereyi o kayda açar; üç sekme, rozet yalnız plansız kapanmayı sayar', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=kapanmalar&kayit=12');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(within(pencere).getAllByRole('tab').map((t) => t.getAttribute('data-sekme'))).toEqual(['ozet', 'sorunlar', 'suan', 'kapanmalar', 'gunluk', 'yuk', 'dis', 'veritabani', 'olculer']);
    expect(await within(pencere).findByRole('tab', { name: /Kapanmalar \(1\)/ })).toBeTruthy();
    expect(await within(pencere).findByText(/Sunucu belleği doldurdu\./)).toBeTruthy();
    expect(within(pencere).getByText(/Çıkış kodu 134; tanı raporu bellek taşmasını gösteriyor/)).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: /Günlükte bu saati aç/ })).toBeTruthy();
    expect(within(pencere).getByText(/1 hata satırı \(en çok 50 saklanır\)/)).toBeTruthy();
  });

  it('60 günden eski kapanmada günlük düğmesi pasif ve nedeni yazılı; neden bilinmiyorsa ne denendiği yazılı', async () => {
    sunucuKur();
    ac('/ayarlar?sistem=kapanmalar&kayit=10');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText(/Kapanma nedeni belirlenemedi\./)).toBeTruthy();
    expect(within(pencere).getAllByText(/neden bulunamadı/).length).toBeGreaterThanOrEqual(1);
    expect((within(pencere).getByRole('button', { name: /Günlükte bu saati aç/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).getByText(/Günlük dosyası silinmiş \(60 gün saklanır\)/)).toBeTruthy();
  });

  it('Günlükte bu saati aç: günlük sekmesine gün ve saat süzgeciyle geçer, sunucuya o gün istenir', async () => {
    const istekler = sunucuKur();
    ac('/ayarlar?sistem=kapanmalar&kayit=12');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    fireEvent.click(await within(pencere).findByRole('button', { name: /Günlükte bu saati aç/ }));
    await waitFor(() => expect(within(pencere).getByRole('tab', { name: 'Günlük' }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(istekler.some((i) => i.startsWith('/saglik/gunluk?') && i.includes('gun=') && i.includes('baslangic=') && i.includes('duzey=hata'))).toBe(true));
  });

  it('günlük: saat 24 saatlik SS:DD metni; geçersiz saat mesaj yazar ve arama göndermez', async () => {
    const istekler = sunucuKur();
    ac('/ayarlar?sistem=gunluk&gun=2026-11-24&baslangic=15:20&bitis=15:25');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    const baslangic = await within(pencere).findByLabelText('Başlangıç saati');
    expect((baslangic as HTMLInputElement).value).toBe('15:20');
    expect(baslangic.getAttribute('type')).toBe('text');
    const once = istekler.length;
    fireEvent.change(baslangic, { target: { value: '25:99' } });
    expect(await within(pencere).findByText('Saat SS:DD biçiminde yazılır (örnek 14:30).')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ara' }));
    expect(istekler.length).toBe(once);
  });

  it('günlük: satır sayısı, daha eski 500 satır düğmesi imleçle ister; boş sonuç ve okunamadı durumları ayrı yazılır', async () => {
    const satir = (n: number) => ({ zaman: once(0), duzey: 'hata' as const, ileti: `satir ${String(n)}`, yontem: 'POST', uc: '/plan/hesapla', kisiId: 12, durum: 500, sureMs: 5, hataKodu: '1a2b3c4d', hata: null });
    const istekler = sunucuKur((adres) => json(200, adres.includes('imlec=')
      ? { satirlar: [satir(2)], sonraki: null, dosyalar: ['sunucu-2026-11-24.log'], gunler: ['2026-11-24'] }
      : { satirlar: [satir(1)], sonraki: 'sunucu-2026-11-24.log:99', dosyalar: ['sunucu-2026-11-24.log'], gunler: ['2026-11-24'] }));
    ac('/ayarlar?sistem=gunluk');
    const pencere = await screen.findByRole('dialog', { name: 'Sistem izleme' });
    expect(await within(pencere).findByText('1 satır bulundu')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Daha eski 500 satır' }));
    expect(await within(pencere).findByText('2 satır bulundu')).toBeTruthy();
    expect(istekler.filter((i) => i.includes('imlec=sunucu-2026-11-24.log%3A99')).length).toBe(1);
    expect(within(pencere).queryByRole('button', { name: 'Daha eski 500 satır' })).toBeNull();
  });

  it('günlük: süzgeçle satır yoksa boş metni, dosya okunamazsa hata ve yeniden dene görünür', async () => {
    sunucuKur(() => json(200, { satirlar: [], sonraki: null, dosyalar: ['sunucu-2026-11-24.log'], gunler: ['2026-11-24'] }));
    ac('/ayarlar?sistem=gunluk');
    expect(await screen.findByText(/Bu süzgeçle satır bulunamadı/)).toBeTruthy();
    cleanup();
    sunucuKur(() => json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Günlük dosyası açılamadı.' }));
    ac('/ayarlar?sistem=gunluk');
    expect(await screen.findByText(/Günlük dosyası/)).toBeTruthy();
  });

  it('adresi olmayan sayfada pencere kapalıdır; saglik.ayrinti-oku yoksa kapanma isteği atılmaz', async () => {
    const istekler = sunucuKur();
    ac('/ayarlar');
    await waitFor(() => expect(istekler.includes('/saglik/ayrinti')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(istekler.some((i) => i.startsWith('/saglik/kapanmalar'))).toBe(false);
  });
});
