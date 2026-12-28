import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { TezgahBaglantisiDurumCevabi } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DolulukGostergesi } from './DolulukGostergesi.tsx';
import { ORNEK_AYRINTI, ORNEK_DOLULUK, ORNEK_DURUM, ORNEK_LSV2_AYRINTI, ORNEK_LSV2_TEZGAHI, ORNEK_TAKIM_TABLOSU } from './fikstur.ts';
import { boyutMetni, kayitYasiMetni } from './gosterim.ts';
import { Karsilastirma } from './Karsilastirma.tsx';
import { TezgahAyrintisi } from './TezgahAyrintisi.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(durum: TezgahBaglantisiDurumCevabi): string[] {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/tezgah-baglantisi/durum') return json(200, durum);
    if (yol.startsWith('/tezgah-baglantisi/tezgahlar/')) return json(200, { ...ORNEK_AYRINTI(), cihazAdi: decodeURIComponent(yol.split('/').pop() ?? '') });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return yollar;
}

function ac(ekran: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Tezgâh bağlantısı (deneme)', () => {
  it('farklı tezgahlar adıyla yazılır; fark olan hücre işaretlenir; SmartES’te olmayan ve eski okuma kelimeyle söylenir', async () => {
    sunucuKur(ORNEK_DURUM());
    ac(<Karsilastirma />);
    const satir = (await screen.findByRole('rowheader', { name: /ORN-T04/ })).closest('tr') as HTMLElement;
    expect(screen.getByText(/SmartES’ten farklı: ORN-T04 · SmartES’te karşılığı yok: ORN-T06/)).toBeTruthy();
    expect(within(satir).getAllByText('≠ fark')).toHaveLength(2);
    expect(within(satir).getByText(/SmartES: Çalışıyor/)).toBeTruthy();
    const ilk = screen.getByRole('rowheader', { name: /ORN-T01/ }).closest('tr') as HTMLElement;
    expect(within(ilk).queryByText('≠ fark')).toBeNull();
    expect(within(ilk).getByText('SmartES: %41')).toBeTruthy();
    expect(within(screen.getByRole('rowheader', { name: /ORN-T06/ }).closest('tr') as HTMLElement).getByText('SmartES’te kayıt yok')).toBeTruthy();
    expect(within(screen.getByRole('rowheader', { name: /ORN-T09/ }).closest('tr') as HTMLElement).getByText('eski okuma')).toBeTruthy();
    expect(screen.getAllByText('MOTION_PROGRAM: ORN hata').length).toBeGreaterThan(0);
    expect(screen.getByText('5 tezgâh · 4 bağlı · 1 alarm · 1 fark · 1 eski ya da bağlantısız')).toBeTruthy();
    // Sorunlu tezgâhlar üstte: alarm, fark, eski; sonra sağlıklılar.
    expect(screen.getAllByRole('rowheader').map((r) => r.textContent)).toEqual(['ORN-T05Elle veri girişi', 'ORN-T04Otomatik', 'ORN-T09', 'ORN-T01Otomatik', 'ORN-T06Otomatik']);
    expect(screen.getAllByRole('link', { name: 'ORN-T04 ayrıntısı' })[0]?.getAttribute('href')).toBe('/tezgah-baglantisi/ayrinti?tezgah=ORN-T04');
  });

  it('Heidenhain makinesi kaynağıyla yazılır; okunamayan alanın nedeni uyarı olarak görünür (kart 3753)', async () => {
    sunucuKur({ ...ORNEK_DURUM(), lsv2Baglanti: 'acik', tezgahlar: [ORNEK_LSV2_TEZGAHI()] });
    ac(<Karsilastirma />);
    const satir = (await screen.findByRole('rowheader', { name: /ORN-H01/ })).closest('tr') as HTMLElement;
    expect(within(satir).getByText('Heidenhain LSV2')).toBeTruthy();
    expect(within(satir).getByRole('note').textContent).toBe('Sayaç için yetki yok (PLC okuması daha yüksek giriş düzeyi istiyor)');
    expect(screen.getByText('Heidenhain okuması açık')).toBeTruthy();
    // Kartlarda (dar ekran) da kaynak ve uyarı yazar.
    expect(screen.getAllByText('Heidenhain LSV2')).toHaveLength(2);
    cleanup();
    sunucuKur(ORNEK_DURUM());
    ac(<Karsilastirma />);
    await screen.findByRole('rowheader', { name: /ORN-T01/ });
    expect(screen.queryByText('Heidenhain LSV2')).toBeNull();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('yalnız Heidenhain okunurken MTConnect kapalı notu çıkmaz; Heidenhain listesi yoksa nedeni yazar (kart 3753)', async () => {
    sunucuKur({ ...ORNEK_DURUM(), baglanti: 'kapali', lsv2Baglanti: 'acik', tezgahlar: [], sonOkuma: null });
    ac(<Karsilastirma />);
    expect(await screen.findByText(/Henüz tezgâh okunmadı/)).toBeTruthy();
    expect(screen.getByText('MTConnect Okuma kapalı')).toBeTruthy();
    expect(screen.queryByText(/Okuma kapalı\. Sistem Ayarları/)).toBeNull();
    cleanup();
    sunucuKur({ ...ORNEK_DURUM(), baglanti: 'kapali', lsv2Baglanti: 'adres-yok', tezgahlar: [], sonOkuma: null });
    ac(<Karsilastirma />);
    expect(await screen.findByText(/makine listesi boş/)).toBeTruthy();
    expect(screen.getByText(/Okuma kapalı\. Sistem Ayarları/)).toBeTruthy();
  });

  it('okuma kapalıyken ve adres yokken nedenini söyler; son hata gösterilir', async () => {
    sunucuKur({ ...ORNEK_DURUM(), baglanti: 'kapali', tezgahlar: [], sonOkuma: null });
    ac(<Karsilastirma />);
    expect(await screen.findByText(/Okuma kapalı\. Sistem Ayarları/)).toBeTruthy();
    cleanup();
    sunucuKur({ ...ORNEK_DURUM(), baglanti: 'adres-yok', tezgahlar: [] });
    ac(<Karsilastirma />);
    expect(await screen.findByText(/TMIV2_TEZGAH_MTCONNECT_ADRESI/)).toBeTruthy();
    cleanup();
    sunucuKur({ ...ORNEK_DURUM(), sonHata: 'Tezgâh servisi süresinde cevap vermedi.' });
    ac(<Karsilastirma />);
    expect((await screen.findByRole('alert')).textContent).toContain('Tezgâh servisi süresinde cevap vermedi.');
  });

  it('ayrıntı ilk tezgahı açar; alanlar bileşene göre gruplanır, birim ve son değişme yazılır; sayısal alanda eğri vardır', async () => {
    const yollar = sunucuKur(ORNEK_DURUM());
    ac(<TezgahAyrintisi />);
    expect(await screen.findByRole('group', { name: 'Denetleyici' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /ORN-T05/ }).getAttribute('aria-pressed')).toBe('true');
    const donel = screen.getByRole('group', { name: 'Dönel eksen · S' });
    expect(within(donel).getByText('İş mili hızı').getAttribute('title')).toBe('SpindleSpeed');
    expect(within(donel).getByText('2.350 dev/dk')).toBeTruthy();
    expect(within(donel).getByText('42 %')).toBeTruthy();
    expect(within(donel).getAllByRole('img', { name: /Son bir saatin eğrisi, 5 nokta/ })).toHaveLength(2);
    expect(within(screen.getByRole('group', { name: 'Doğrusal eksen · X' })).getByText('11,5 %')).toBeTruthy();
    // Yalnız metin olan alanın eğrisi yoktur; değişme zamanı yazılır.
    const kontrol = screen.getByRole('group', { name: 'Denetleyici' });
    expect(within(kontrol).getByText('O1204')).toBeTruthy();
    expect(within(kontrol).getAllByText(/^Değişti /).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /ORN-T01/ }));
    await screen.findByRole('region', { name: 'ORN-T01' });
    expect(yollar).toContain('/tezgah-baglantisi/tezgahlar/ORN-T01');
  });

  it('koşullar başlangıç ve bitişiyle, takımlar ömür sınırlarıyla, veri boşlukları zaman çizgisinde gösterilir', async () => {
    sunucuKur(ORNEK_DURUM());
    ac(<TezgahAyrintisi />);
    const kosullar = await screen.findByRole('list', { name: 'Koşul kayıtları' });
    expect(within(kosullar).getByText('Hata')).toBeTruthy();
    expect(within(kosullar).getByText('Normal')).toBeTruthy();
    expect(within(kosullar).getByText(/sürüyor/)).toBeTruthy();
    expect(within(kosullar).getByText('ORN hata')).toBeTruthy();
    const takimlar = screen.getByRole('list', { name: 'Takımlar' });
    expect(within(takimlar).getByText('Takım 7')).toBeTruthy();
    expect(within(takimlar).getByText(/Süre kalan: 85 dk/)).toBeTruthy();
    expect(within(takimlar).getByText(/başlangıç 120 dk · uyarı 10 dk/)).toBeTruthy();
    expect(within(takimlar).queryByText(/sınır/i)).toBeNull();
    expect(within(takimlar).getByText('Ömür verisi yok')).toBeTruthy();
    expect(screen.getAllByRole('img', { name: 'Son bir saatte 1 veri boşluğu' }).length).toBeGreaterThanOrEqual(1);
    const bosluklar = screen.getByRole('list', { name: 'Veri boşlukları' });
    expect(within(bosluklar).getByText(/Servis tamponundan düştü/)).toBeTruthy();
    expect(screen.getByText(/Son bir saatte 1, son 24 saatte 2 veri boşluğu/)).toBeTruthy();
    expect(within(bosluklar).getByText(/Servis yeniden başladı/)).toBeTruthy();
  });

  it('servis takım vermiyorsa ekran "Veri yok" yazar', async () => {
    const a = { ...ORNEK_AYRINTI(), varliklar: [], varlikDurumu: 'yok' as const };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/durum') ? json(200, ORNEK_DURUM()) : json(200, a))));
    ac(<TezgahAyrintisi />);
    expect(await screen.findByText(/Veri yok: servis takım verisi/)).toBeTruthy();
  });

  it('canlı gösterge: son okumanın yaşı yazılır; iki turdan eskiyse "Eski okuma"; sayfa aralıkta yenilenir', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const yollar = sunucuKur({ ...ORNEK_DURUM(), sonOkuma: new Date(Date.now() - 3000).toISOString() });
      ac(<Karsilastirma />);
      expect(await screen.findByText(/Son okuma [3-4] sn önce/)).toBeTruthy();
      expect(screen.queryByText('Eski okuma')).toBeNull();
      await vi.advanceTimersByTimeAsync(11_000);
      expect(await screen.findByText('Eski okuma')).toBeTruthy();
      // 5 saniyelik aralıkta en az iki kez daha yenilendi.
      expect(yollar.filter((y) => y === '/tezgah-baglantisi/durum').length).toBeGreaterThanOrEqual(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sekme görünmüyorken yenileme ve yaş sayacı durur', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gorunur = vi.spyOn(document, 'visibilityState', 'get');
    try {
      const yollar = sunucuKur(ORNEK_DURUM());
      ac(<Karsilastirma />);
      await screen.findAllByText(/son okuma/i);
      gorunur.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      const once = yollar.length;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(yollar.length).toBe(once);
    } finally {
      gorunur.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('Geçmiş doluluğu göstergesi (kart 3680)', () => {
  // Fikstürdeki zamanlar çağrı anından geriye sayılır; saat, fikstürden sonra okunur.
  const goster = (d: TezgahBaglantisiDurumCevabi['doluluk']) => ac(<DolulukGostergesi doluluk={d} simdi={Date.now()} />);

  it('normalde tek satır: yüzde, satır sayısı ve yazılan hız; uyarı cümlesi ve karolar yok', () => {
    goster(ORNEK_DOLULUK('normal'));
    expect(screen.getByText('%20,6')).toBeTruthy();
    expect(screen.getByText('Normal')).toBeTruthy();
    expect(screen.getByText('412.300 / 2.000.000 satır · 520 satır/dk yazılıyor')).toBeTruthy();
    expect(screen.queryByText(/Dolunca en eski kayıtlar silinir/)).toBeNull();
    expect(screen.queryByText('Tablo boyutu')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Geçmiş tablosu doluluğu %20,6' })).toBeTruthy();
  });

  it('uyarı ve kritikte cümle, Sistem Ayarları bağlantısı ve dört karo görünür', () => {
    for (const s of ['uyari', 'kritik'] as const) {
      cleanup();
      goster(ORNEK_DOLULUK(s));
      expect(screen.getByText(s === 'uyari' ? 'Uyarı' : 'Kritik')).toBeTruthy();
      expect(screen.getByText(/Dolunca en eski kayıtlar silinir; sınırı/)).toBeTruthy();
      expect(screen.getByText(/Tezgâh değer geçmişi satır sınırı/)).toBeTruthy();
      expect((screen.getByRole('link', { name: 'Sistem Ayarları' }) as HTMLAnchorElement).getAttribute('href')).toBe('/ayarlar?ayar=tezgah-baglantisi.satir-siniri');
      for (const ad of ['Yazılan (son 60 dk)', 'Atlanan (eşik altı değişim)', 'Tablo boyutu', 'En eski kayıt (yaşı)']) expect(screen.getByText(ad)).toBeTruthy();
    }
    cleanup();
    goster(ORNEK_DOLULUK('kritik'));
    expect(screen.getByText('2.600 /dk')).toBeTruthy();
    expect(screen.getByText('13.100 /dk')).toBeTruthy();
    expect(screen.getByText('535,8 MB')).toBeTruthy();
    expect(screen.getByText('2 sa 31 dk')).toBeTruthy();
  });

  it('ölçüm, disk boyutu ve en eski kayıt yoksa "ölçüm başlıyor" ve "—" yazılır; sıfır uydurulmaz', () => {
    goster({ ...ORNEK_DOLULUK('uyari'), olcum: null, diskBayt: null, enEskiKayit: null });
    expect(screen.getByText('1.680.000 / 2.000.000 satır · ölçüm başlıyor')).toBeTruthy();
    expect(screen.getAllByText('Ölçüm başlıyor')).toHaveLength(2);
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('boyut ve yaş metni', () => {
    expect(boyutMetni(null)).toBe('—');
    expect(boyutMetni(512 * 1024)).toBe('512 KB');
    expect(boyutMetni(118_000_000)).toBe('112,5 MB');
    expect(boyutMetni(2 * 1024 ** 3)).toBe('2,0 GB');
    const s = Date.parse('2026-11-25T12:00:00Z');
    expect(kayitYasiMetni(null, s)).toBe('—');
    expect(kayitYasiMetni('2026-11-25T11:59:15Z', s)).toBe('45 sn');
    expect(kayitYasiMetni('2026-11-25T11:48:00Z', s)).toBe('12 dk');
    expect(kayitYasiMetni('2026-11-24T12:06:00Z', s)).toBe('23 sa 54 dk');
    expect(kayitYasiMetni('2026-11-24T09:30:00Z', s)).toBe('1 gün 2 sa');
  });

  it('Tezgâh bağlantısı sayfasının üstünde görünür', async () => {
    sunucuKur({ ...ORNEK_DURUM(), doluluk: ORNEK_DOLULUK('uyari') });
    ac(<Karsilastirma />);
    expect(await screen.findByRole('region', { name: 'Geçmiş doluluğu' })).toBeTruthy();
    expect(screen.getByText('%84')).toBeTruthy();
  });

  it('Heidenhain makinesinde Takım, Eksenler ve Kumanda grupları; eksen adıyla konum; Takım tablosu sekmesi (kart 3790)', async () => {
    let seyrek = true;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/tezgah-baglantisi/durum') return json(200, { ...ORNEK_DURUM(), lsv2Baglanti: 'acik', tezgahlar: [ORNEK_LSV2_TEZGAHI()] });
      if (yol.endsWith('/takim-tablosu')) return json(200, ORNEK_TAKIM_TABLOSU(seyrek));
      if (yol.startsWith('/tezgah-baglantisi/tezgahlar/')) return json(200, ORNEK_LSV2_AYRINTI());
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
    }));
    ac(<TezgahAyrintisi />);
    const takim = await screen.findByRole('group', { name: 'Takım' });
    expect(within(takim).getByText('75,5 mm')).toBeTruthy();
    expect(within(takim).getByText('Takım ekseni')).toBeTruthy();
    const eksenler = screen.getByRole('group', { name: 'Eksenler' });
    expect(within(eksenler).getByText('X konumu')).toBeTruthy();
    expect(within(eksenler).getByText('-38,1')).toBeTruthy();
    const kumanda = screen.getByRole('group', { name: 'Kumanda' });
    expect(within(kumanda).getByText('Okunamayan veri')).toBeTruthy();
    expect(within(kumanda).getByText('Alarm: yetki yok (kod 23)')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Denetleyici' })).getByText('ORN-TNC640')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Yol' })).getByText('Tümce no')).toBeTruthy();
    expect(screen.queryByText(/eksen konumu göndermiyor/)).toBeNull();
    expect(within(kumanda).getAllByText(/Değişti/)).toHaveLength(1);
    expect(within(kumanda).getByText('Kumanda saati')).toBeTruthy();
    expect(within(kumanda).getByText('Saat farkı')).toBeTruthy();
    expect(screen.getByText(/Heidenhain takımları takım tablosundadır/)).toBeTruthy();
    expect(screen.queryByText(/\/assets/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Takım tablosunu aç/ }));
    const tablo = await screen.findByRole('table', { name: 'Takım tablosu' });
    expect(within(tablo).getByText('ORN-MATKAP-8')).toBeTruthy();
    expect(within(tablo).getByText('Kilitli')).toBeTruthy();
    expect(within(tablo).getAllByRole('row')[1]?.textContent).toContain('ORN-MATKAP-8');
    expect(screen.getByText(/ömür ya da kilit değişikliği geçmişi: 6 kayıt/)).toBeTruthy();
    const programlar = screen.getByRole('table', { name: 'Program dosyaları' });
    expect(within(programlar).getByText('ORN-P100.H')).toBeTruthy();
    expect(within(programlar).getByText('12.480 bayt')).toBeTruthy();
    expect(screen.getByText(/açılış klasörü listelenir/)).toBeTruthy();
    cleanup();
    seyrek = false;
    ac(<TezgahAyrintisi />);
    fireEvent.click(await screen.findByRole('tab', { name: /Takım tablosu/ }));
    expect(await screen.findByText(/Seyrek okuma kapalı/)).toBeTruthy();
    expect(screen.getByText(/Takım tablosu henüz okunmadı/)).toBeTruthy();
  });

  it('Takım tablosu açıkken başka makine seçilince Genel görünüme dönülür (kart 3790)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/tezgah-baglantisi/durum') return json(200, { ...ORNEK_DURUM(), lsv2Baglanti: 'acik', tezgahlar: [ORNEK_LSV2_TEZGAHI(), ...ORNEK_DURUM().tezgahlar] });
      if (yol.endsWith('/takim-tablosu')) return json(200, ORNEK_TAKIM_TABLOSU(true));
      if (yol.startsWith('/tezgah-baglantisi/tezgahlar/ORN-H01')) return json(200, ORNEK_LSV2_AYRINTI());
      if (yol.startsWith('/tezgah-baglantisi/tezgahlar/')) return json(200, ORNEK_AYRINTI());
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
    }));
    ac(<TezgahAyrintisi />);
    const liste = await screen.findByRole('list', { name: 'Tezgâhlar' });
    const heidenhain = () => within(liste).getAllByRole('button').find((d) => (d.textContent ?? '').includes('ORN-H01'));
    fireEvent.click(heidenhain() ?? liste);
    fireEvent.click(await screen.findByRole('tab', { name: /Takım tablosu/ }));
    await screen.findByRole('table', { name: 'Takım tablosu' });
    const baska = within(liste).getAllByRole('button').find((d) => !(d.textContent ?? '').includes('ORN-H01'));
    if (baska === undefined) throw new Error('ikinci tezgâh yok');
    fireEvent.click(baska);
    expect(screen.queryByRole('tab', { name: /Takım tablosu/ })).toBeNull();
    fireEvent.click(heidenhain() ?? baska);
    const genel = await screen.findByRole('tab', { name: /Genel/ });
    expect(genel.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('table', { name: 'Takım tablosu' })).toBeNull();
  });

  it('MTConnect makinesinde Takım tablosu sekmesi çıkmaz', async () => {
    sunucuKur(ORNEK_DURUM());
    ac(<TezgahAyrintisi />);
    await screen.findByRole('group', { name: 'Denetleyici' });
    expect(screen.queryByRole('tab', { name: /Takım tablosu/ })).toBeNull();
  });
});

describe('Örnek veri kararlılığı (kart 3822)', () => {
  it('saat her okumada ilerlese de bir ayrıntıdaki alanların son değişmesi tek andır', () => {
    let t = Date.parse('2026-04-10T10:00:00Z');
    const saat = vi.spyOn(Date, 'now').mockImplementation(() => (t += 1));
    try {
      for (const a of [ORNEK_AYRINTI(), ORNEK_LSV2_AYRINTI()]) {
        const anlar = new Set(a.alanlar.filter((x) => x.sonDegisme !== null).map((x) => x.sonDegisme));
        expect(anlar.size).toBe(1);
      }
    } finally {
      saat.mockRestore();
    }
  });
});

describe('Tezgâh ayrıntısı ve karşılaştırma (kart 4128)', () => {
  const ayrintiKur = (ayrinti: () => unknown, durum = ORNEK_DURUM()) => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/tezgah-baglantisi/durum') return json(200, durum);
      if (yol.startsWith('/tezgah-baglantisi/tezgahlar/')) return json(200, ayrinti());
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
    }));
  };

  it('değeri gelmeyen MTConnect alanı "ajan göndermiyor" yazar, sıfır ya da tire yazmaz', async () => {
    ayrintiKur(() => {
      const a = ORNEK_AYRINTI();
      return { ...a, alanlar: a.alanlar.map((x) => (x.tur === 'SpindleSpeed' ? { ...x, deger: null, egri: [] } : x)) };
    });
    ac(<TezgahAyrintisi />);
    const donel = await screen.findByRole('group', { name: 'Dönel eksen · S' });
    const satir = within(donel).getByText('İş mili hızı').closest('li') as HTMLElement;
    expect(within(satir).getByText('ajan göndermiyor')).toBeTruthy();
    expect(within(satir).queryByText(/^0|—/)).toBeNull();
    expect(screen.queryByText('kumanda vermiyor')).toBeNull();
  });

  it('Heidenhain makinesinde değeri gelmeyen alan "kumanda vermiyor" yazar', async () => {
    ayrintiKur(ORNEK_LSV2_AYRINTI, { ...ORNEK_DURUM(), lsv2Baglanti: 'acik', tezgahlar: [ORNEK_LSV2_TEZGAHI()] });
    ac(<TezgahAyrintisi />);
    await screen.findByRole('group', { name: 'Takım' });
    expect(screen.getAllByText('kumanda vermiyor').length).toBeGreaterThan(0);
    expect(screen.queryByText('ajan göndermiyor')).toBeNull();
  });

  it('SmartES tanısı ham okumaları olduğu gibi gösterir; boşluk ve eksik alan ayrı yazılır; tutarlı sayaç farkı söylenir', async () => {
    ayrintiKur(ORNEK_AYRINTI);
    ac(<TezgahAyrintisi />);
    const tablo = await screen.findByRole('table', { name: 'SmartES ham okumaları' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Okuma', 'ALARMNO', 'ALARMTEXT', 'CNCSTATE', 'PARTS1']);
    expect(within(tablo).getAllByText('“ ” (boş)')).toHaveLength(2);
    expect(within(tablo).getByText('alan yok')).toBeTruthy();
    expect(within(tablo).getAllByText('ORN-3')).toHaveLength(2);
    expect(screen.getByText(/Sayaç farkı \(SmartES − tezgâh\), son 24 saat: \+1 → 1312 örnek, 0 → 21 örnek\. Fark tutarlı \(\+1\)/)).toBeTruthy();
  });

  it('karşılaştırmada tanımlı sayaç farkı değerin yanında yazar; karşılığı bilinmeyen SmartES durumu ham koduyla yazılır', async () => {
    const d = ORNEK_DURUM();
    d.tezgahlar = d.tezgahlar.map((t) => (t.cihazAdi === 'ORN-T04' && t.smartes !== null
      ? { ...t, farklar: ['durum'], smartes: { ...t.smartes, durum: 'bilinmiyor', durumKodu: 'ORN-7', tanimliSayacFarki: -1 } }
      : t));
    sunucuKur(d);
    ac(<Karsilastirma />);
    const satir = (await screen.findByRole('rowheader', { name: /ORN-T04/ })).closest('tr') as HTMLElement;
    expect(within(satir).getByText('SmartES: 62 (tanımlı fark -1)')).toBeTruthy();
    expect(within(satir).getByText('SmartES: Bilinmiyor (kod ORN-7)')).toBeTruthy();
    expect(within(satir).getAllByText('≠ fark')).toHaveLength(1);
    const ilk = screen.getByRole('rowheader', { name: /ORN-T01/ }).closest('tr') as HTMLElement;
    expect(within(ilk).queryByText(/tanımlı fark/)).toBeNull();
  });
});

