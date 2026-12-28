import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  GuncellemeIlerlemesiCevabi, GuncellemeKanali, GuncellemeListePaketi, GuncellemePaketi, GuncellemePaketleriCevabi, GuncellemeParcasiCevabi,
  GuncellemeUygulamaSonucu, SunucuSureciCevabi,
} from '#paylasilan/sozlesme/ayarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { GEC_ACILIS_SN, PARCA_BAYT, taramaRozeti, yeniGocSayisi } from './Guncelleme.tsx';
import { GuncellemeIlerlemesi, adimSatirlari, ilerlemeYuzdesi } from './GuncellemeIlerlemesi.tsx';
import { SistemAyarlari } from './SistemAyarlari.tsx';

// Sunucunun gerçek cevap biçimi; değerler denemedir.
const PAKET: GuncellemePaketi = {
  surum: '0.1.0', commit: 'b'.repeat(40), tarih: '2026-10-12T10:00:00.000Z', gocler: ['20261012100000_ornek.sql'], not: 'Deneme notu',
  degisiklikler: ['#12: Deneme degisikligi'], oncekiYayin: null, tarama: null,
  boyut: PARCA_BAYT + 10, yukleyenId: 1, yuklenme: '2026-10-12T11:00:00.000Z',
};
const LISTEDE: GuncellemeListePaketi = { ...PAKET, uygulanamaz: null, silinemez: null, atlama: null };
const RED = { kod: 'GECERSIZ', mesaj: 'Paket imzası doğrulanamadı; paket bu kurum için imzalanmamış ya da değiştirilmiş.' } satisfies HataGovdesi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function cevap(
  kanal: GuncellemeKanali, paketler: GuncellemeListePaketi[], ek: Partial<GuncellemePaketleriCevabi> = {},
): GuncellemePaketleriCevabi {
  return {
    kanal, paketler, guncelleyici: false, calisan: { commit: null, surum: null, tarih: null }, bekleyen: null, uygulaniyor: null, surumler: [],
    sonUygulama: null, gecmis: [], yedek: { dizin: 'D:\\TMIV2-YEDEK', hazir: true }, ...ek,
  };
}

const ACILIS = '2026-11-19T05:00:00.000Z';
const YENI_ACILIS = '2026-11-19T05:12:00.000Z';
const BEKCILI: SunucuSureciCevabi = { bekci: 'var', guncellemeSuruyor: false, acilis: ACILIS };

function sunucuKur(
  liste: GuncellemePaketleriCevabi, bitir: () => Response | Promise<Response> = () => json(200, PAKET), saglik: Record<string, unknown> = {},
  surecIlk: SunucuSureciCevabi = BEKCILI,
  // acilmaz: istekten sonra açılış anı değişmez; kapanir: istekten sonra yoklama ağ hatası verir; red: komutun hata cevabı.
  yb: { acilmaz?: boolean; kapanir?: boolean; red?: () => Response } = {},
) {
  let istendi = false;
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  let paketler = liste;
  let surec = surecIlk;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    const govde = secenek.body === undefined ? undefined : JSON.parse(secenek.body);
    istekler.push({ yontem: secenek.method ?? 'GET', yol, govde });
    if (yol === '/ayarlar') return json(200, { ayarlar: [] });
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    if (yol === '/guncelleme/paketler') return json(200, paketler);
    if (yol === '/sunucu-sureci') {
      if (istendi && yb.kapanir === true) throw new TypeError('Failed to fetch');
      return json(200, surec);
    }
    if (yol === '/sunucu-sureci/yeniden-baslat') {
      if (yb.red) return yb.red();
      istendi = true;
      const cevabi = { istenme: '2026-11-19T05:10:00.000Z', acilis: surec.acilis };
      if (yb.acilmaz !== true) surec = { ...surec, acilis: YENI_ACILIS };
      return json(200, cevabi);
    }
    if (yol === '/saglik/ayrinti') return json(200, { sonGoc: '20261011000000_eski.sql', commit: null, ...saglik });
    if (/\/parca$/.test(yol)) {
      const { sira } = govde as { sira: number };
      return json(200, { alinan: sira + 1, toplam: 2 } satisfies GuncellemeParcasiCevabi);
    }
    if (/\/bitir$/.test(yol)) {
      const yanit = await bitir();
      if (yanit.status === 200) paketler = cevap('acik', [LISTEDE]);
      return yanit;
    }
    if (/\/sil$/.test(yol)) {
      const [, tur, commit] = yol.split('/').slice(1);
      paketler = tur === 'paketler'
        ? { ...paketler, paketler: paketler.paketler.filter((p) => p.commit !== commit) }
        : { ...paketler, surumler: paketler.surumler.filter((x) => x.commit !== commit) };
      return json(200, { commit });
    }
    if (/\/uygula$/.test(yol)) {
      paketler = { ...paketler, bekleyen: { commit: PAKET.commit, isteyenId: 1, istenme: '2026-10-14T08:00:00.000Z' } };
      return json(200, paketler.bekleyen);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function ac(islemler: Islem[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/ayarlar?bolum=bakim']}><SistemAyarlari ekranlar={[]} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const YONETICI: Islem[] = ['sayfa.ayarlar', 'ayarlar.yaz', 'ayarlar.guncelleme-yukle'];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem Ayarları, güncelleme', () => {
  it('konu yalnız paket yükleme işlemi olana görünür', async () => {
    sunucuKur(cevap('acik', []));
    ac(['sayfa.ayarlar', 'ayarlar.yaz']);
    await screen.findByRole('navigation', { name: 'Ayar bölümleri' });
    expect(screen.queryByRole('button', { name: /^Güncelleme/ })).toBeNull();
    cleanup();
    ac(YONETICI);
    expect(await screen.findByRole('button', { name: /^Güncelleme/ })).toBeTruthy();
  });

  it('kapalı kanalda nedeni yazar ve yükleme düğmesi kapalıdır', async () => {
    sunucuKur(cevap('anahtar-yok', []));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/denetleyen anahtar sunucuda yok/)).toBeTruthy();
    expect(screen.getByText(/TMIV2_GUNCELLEME_ANAHTARI/).closest('details')?.open).toBe(false);
    expect((screen.getByRole('button', { name: /Paket yükle/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('seçilen paket sırayla parça parça gider, bitirilir ve listede görünür', async () => {
    const istekler = sunucuKur(cevap('acik', []));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Kanal açık');
    const dosya = new File([new Uint8Array(PARCA_BAYT + 10).fill(7)], 'paket.tmip');
    fireEvent.change(screen.getByLabelText('Güncelleme paketi'), { target: { files: [dosya] } });
    expect(await screen.findByText(/paketi yüklendi ve imzası doğrulandı/)).toBeTruthy();
    const yazmalar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazmalar.map((i) => i.yol.replace(/[0-9a-f-]{36}/, 'K'))).toEqual([
      '/guncelleme/yuklemeler/K/parca', '/guncelleme/yuklemeler/K/parca', '/guncelleme/yuklemeler/K/bitir',
    ]);
    expect(new Set(yazmalar.map((i) => i.yol.split('/')[3])).size).toBe(1);
    const [ilk, ikinci] = yazmalar.map((i) => i.govde as { boyut: number; sira: number; veri: string });
    expect(ilk && { boyut: ilk.boyut, sira: ilk.sira, bayt: atob(ilk.veri).length }).toEqual({ boyut: PARCA_BAYT + 10, sira: 0, bayt: PARCA_BAYT });
    expect(ikinci && { sira: ikinci.sira, bayt: atob(ikinci.veri).length }).toEqual({ sira: 1, bayt: 10 });
    expect(await screen.findByText('bbbbbbb')).toBeTruthy();
    expect(screen.getByText('Deneme notu')).toBeTruthy();
    expect(screen.getByText('#12: Deneme degisikligi')).toBeTruthy();
    // Sağlık ayrıntısını okuyamayan kullanıcıya yeni göç sayısı bilinmiyor görünür.
    expect(screen.getByText(/kaçının yeni olduğu okunamadı/)).toBeTruthy();
  });

  it('yüklerken yüzde ve aktarılan MB yazar; son parçadan sonra imza doğrulanıyor der', async () => {
    let birak: () => void = () => {};
    const bekle = new Promise<void>((coz) => { birak = coz; });
    sunucuKur(cevap('acik', []), async () => { await bekle; return json(200, PAKET); });
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Kanal açık');
    const dosya = new File([new Uint8Array(PARCA_BAYT + 10).fill(7)], 'paket.tmip');
    fireEvent.change(screen.getByLabelText('Güncelleme paketi'), { target: { files: [dosya] } });
    expect(await screen.findByText(/İmza ve içerik doğrulanıyor/)).toBeTruthy();
    expect(screen.getByText('0,5 MB aktarıldı.')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Yükleme tamam' })).toBeTruthy();
    birak();
    expect(await screen.findByText(/paketi yüklendi ve imzası doğrulandı/)).toBeTruthy();
    expect(screen.queryByText(/doğrulanıyor/)).toBeNull();
  });

  it('seçilen paketin değişikliklerini ve sunucuda olmayan göç sayısını gösterir', async () => {
    const ikinci: GuncellemeListePaketi = { ...LISTEDE, surum: '2026.10.11-1', commit: 'c'.repeat(40), not: null, degisiklikler: [] };
    sunucuKur(cevap('acik', [LISTEDE, ikinci]));
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('1 göç taşır; 1 tanesi sunucuda henüz yok.')).toBeTruthy();
    expect(screen.getByText('#12: Deneme degisikligi')).toBeTruthy();
    fireEvent.click(screen.getByText('ccccccc'));
    expect(await screen.findByText('2026.10.11-1 ile gelenler')).toBeTruthy();
    expect(screen.getByText('Pakette değişiklik listesi yok.')).toBeTruthy();
  });

  it('paket taraması listede rozetle, ayrıntıda tarih ve seviye sayılarıyla görünür; yapılamadı ve taramasız paket açıkça yazar', async () => {
    const sayilar = (kritik: number, yuksek: number, orta: number, dusuk: number) => ({ kritik, yuksek, orta, dusuk });
    const taranan: GuncellemeListePaketi = {
      ...LISTEDE, tarama: { durum: 'tamam', zaman: '2026-10-12T09:58:00.000Z', canli: sayilar(0, 1, 0, 0), tum: sayilar(0, 1, 11, 0) },
    };
    const yapilamadi: GuncellemeListePaketi = {
      ...LISTEDE, surum: '2026.10.11-1', commit: 'c'.repeat(40), tarama: { durum: 'yapilamadi', zaman: '2026-10-11T09:58:00.000Z' },
    };
    const eski: GuncellemeListePaketi = { ...LISTEDE, surum: '2026.10.10-1', commit: 'd'.repeat(40) };
    sunucuKur(cevap('acik', [taranan, yapilamadi, eski]));
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('Paket taraması')).toBeTruthy();
    expect(screen.getByText('1 yüksek')).toBeTruthy();
    expect(screen.getByText('Yapılamadı')).toBeTruthy();
    expect(screen.getByText('Tarama yok')).toBeTruthy();
    expect(screen.getByText('Sunucuda çalışan paketler: 0 kritik, 1 yüksek, 0 orta, 0 düşük')).toBeTruthy();
    expect(screen.getByText('Bütün paketler (geliştirme araçları dahil): 0 kritik, 1 yüksek, 11 orta, 0 düşük')).toBeTruthy();
    fireEvent.click(screen.getByText('ccccccc'));
    expect(await screen.findByText(/Paket taraması yapılamadı .*açık durumu bilinmiyor\./)).toBeTruthy();
    fireEvent.click(screen.getByText('ddddddd'));
    expect(await screen.findByText('Paket taraması yok: paket bu özellikten önce hazırlanmış.')).toBeTruthy();
  });

  it('tarama rozeti en yüksek seviyeyi söyler; orta ve düşük uyarı rengi yakmaz', () => {
    const t = (kritik: number, yuksek: number, orta: number, dusuk: number) =>
      taramaRozeti({ durum: 'tamam', zaman: '2026-10-12T09:58:00.000Z', canli: { kritik: 0, yuksek: 0, orta: 0, dusuk: 0 }, tum: { kritik, yuksek, orta, dusuk } });
    expect(t(2, 1, 5, 0)).toEqual({ ton: 'hata', metin: '2 kritik' });
    expect(t(0, 0, 11, 3)).toEqual({ ton: 'bilgi', metin: '11 orta' });
    expect(t(0, 0, 0, 3)).toEqual({ ton: 'bilgi', metin: '3 düşük' });
    expect(t(0, 0, 0, 0)).toEqual({ ton: 'tamam', metin: 'Açık yok' });
    expect(taramaRozeti(null)).toEqual({ ton: 'pasif', metin: 'Tarama yok' });
    expect(taramaRozeti({ durum: 'yapilamadi', zaman: '2026-10-12T09:58:00.000Z' })).toEqual({ ton: 'uyari', metin: 'Yapılamadı' });
  });

  it('otomatik açılış durumu salt okunur gösterilir; kurulu değilse uyarı yazar, alanı taşımayan sunucuda kart yoktur', async () => {
    sunucuKur(cevap('acik', []), undefined, { otomatikAcilis: { durum: 'kurulu', gorevAdi: 'TMIV2 Bekci' } });
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('Kurulu')).toBeTruthy();
    expect(screen.getByText('Görev adı: TMIV2 Bekci')).toBeTruthy();
    expect(screen.queryByText(/kendiliğinden açılmaz/)).toBeNull();
    cleanup();
    sunucuKur(cevap('acik', []), undefined, { otomatikAcilis: { durum: 'kurulu-degil', gorevAdi: 'TMIV2 Bekci' } });
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('Kurulu değil')).toBeTruthy();
    expect(screen.getByText(/kendiliğinden açılmaz/)).toBeTruthy();
    cleanup();
    sunucuKur(cevap('acik', []), undefined, { otomatikAcilis: null });
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('Bilinmiyor')).toBeTruthy();
    expect(screen.queryByText(/Görev adı/)).toBeNull();
    cleanup();
    sunucuKur(cevap('acik', []));
    ac([...YONETICI, 'saglik.ayrinti-oku']);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Kanal açık');
    expect(screen.getByText('Sunucu açılışı')).toBeTruthy();
    expect(screen.queryByText(/Bilgisayar başlarken/)).toBeNull();
  });

  it('bekçi açıksa yeniden başlatma onayla istenir; açılış anı değişince sunucunun açıldığı yazılır', async () => {
    const istekler = sunucuKur(cevap('acik', []));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText('Bekçi açık')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Sunucuyu yeniden başlat/ }));
    expect(await screen.findByText('Sunucu yeniden başlatılsın mı?')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Yeniden başlat$/ }));
    expect(await screen.findByText('Yeniden başlatılıyor')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/sunucu-sureci/yeniden-baslat']);
    expect((screen.getByRole('button', { name: /Sunucuyu yeniden başlat/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/sunucu ayarları yeniden okundu/, undefined, { timeout: 6000 })).toBeTruthy();
    expect((screen.getByRole('button', { name: /Sunucuyu yeniden başlat/ }) as HTMLButtonElement).disabled).toBe(false);
  }, 10_000);

  const yenidenBaslatIste = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Bekçi açık');
    fireEvent.click(screen.getByRole('button', { name: /Sunucuyu yeniden başlat/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Yeniden başlat$/ }));
  };

  it('yoklama hata verince sunucunun kapandığı adım görünür', async () => {
    sunucuKur(cevap('acik', []), undefined, {}, BEKCILI, { kapanir: true });
    ac(YONETICI);
    await yenidenBaslatIste();
    await screen.findByText('Yeniden başlatılıyor');
    expect(screen.queryByText(/Sunucu kapandı/)).toBeNull();
    expect(await screen.findByText(/Sunucu kapandı/, undefined, { timeout: 6000 })).toBeTruthy();
  }, 10_000);

  it('beş dakikaya kadar açılmadı uyarısı çıkmaz, sonra çıkar ve bekleme sürer', async () => {
    sunucuKur(cevap('acik', []), undefined, {}, BEKCILI, { acilmaz: true });
    ac(YONETICI);
    await yenidenBaslatIste();
    await screen.findByText('Yeniden başlatılıyor');
    const gercek = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(gercek + GEC_ACILIS_SN * 1000 - 5000);
    await act(async () => { await new Promise((coz) => { setTimeout(coz, 1100); }); });
    expect(screen.queryByText(/dakikadır cevap vermiyor/)).toBeNull();
    saat.mockReturnValue(gercek + GEC_ACILIS_SN * 1000 + 5000);
    expect(await screen.findByText(/dakikadır cevap vermiyor/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText(/Açılmadı · 5 dk/)).toBeTruthy();
    expect(screen.getByText('Yeniden başlatılıyor')).toBeTruthy();
    saat.mockRestore();
  }, 10_000);

  it('komut reddedilirse sunucunun iletisi bildirilir ve durum yeniden okunur', async () => {
    const mesaj = 'Güncelleme istendi ya da kuruluyor; bitmeden sunucu yeniden başlatılamaz.';
    const istekler = sunucuKur(cevap('acik', []), undefined, {}, BEKCILI, { red: () => json(409, { kod: 'CAKISMA', mesaj }) });
    ac(YONETICI);
    await yenidenBaslatIste();
    expect(await screen.findByText(mesaj)).toBeTruthy();
    const okuma = () => istekler.filter((i) => i.yol === '/sunucu-sureci').length;
    // İlk okuma ve red sonrası yeniden okuma.
    await waitFor(() => { expect(okuma()).toBe(2); });
    expect(screen.queryByText('Yeniden başlatılıyor')).toBeNull();
  });

  it('bekçi yoksa, bilinmiyorsa ya da güncelleme sürüyorsa düğme kapalıdır ve nedeni yazar', async () => {
    const durumlar: [SunucuSureciCevabi, RegExp][] = [
      [{ ...BEKCILI, bekci: 'yok' }, /bekçiyle açılmadı/],
      [{ ...BEKCILI, bekci: 'bilinmiyor' }, /doğrulanamadı/],
      [{ ...BEKCILI, guncellemeSuruyor: true }, /Güncelleme istendi ya da kuruluyor/],
    ];
    for (const [durum, metin] of durumlar) {
      sunucuKur(cevap('acik', []), undefined, {}, durum);
      ac(YONETICI);
      fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
      expect(await screen.findByText(metin)).toBeTruthy();
      expect((screen.getByRole('button', { name: /Sunucuyu yeniden başlat/ }) as HTMLButtonElement).disabled).toBe(true);
      cleanup();
    }
  });

  it('yeni göç sayısı sunucunun son göçünden sonrakileri sayar', () => {
    const gocler = ['20261001000000_a.sql', '20261005000000_b.sql', '20261010000000_c.sql'];
    expect(yeniGocSayisi(gocler, '20261005000000_b.sql')).toBe(1);
    expect(yeniGocSayisi(gocler, null)).toBe(3);
    expect(yeniGocSayisi(gocler, undefined)).toBeNull();
  });

  it('reddedilen paketin iletisini sunucudan gösterir; liste boş kalır', async () => {
    sunucuKur(cevap('acik', []), () => json(422, RED));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Kanal açık');
    fireEvent.change(screen.getByLabelText('Güncelleme paketi'), { target: { files: [new File(['deneme'], 'paket.tmip')] } });
    expect(await screen.findByText(RED.mesaj)).toBeTruthy();
    await waitFor(() => { expect(screen.getByText('Yüklenmiş paket yok.')).toBeTruthy(); });
  });

  it('güncelleyiciyle açılan sunucuda uygulanabilir paket onayla uygulanır; sonra bekleyen yazılır ve düğme kapanır', async () => {
    const istekler = sunucuKur(cevap('acik', [LISTEDE], { guncelleyici: true }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/0\.1\.0 uygulanabilir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Uygula/ }));
    expect(await screen.findByText('0.1.0 uygulansın mı?')).toBeTruthy();
    const onay = screen.getAllByRole('button', { name: /Uygula/ }).at(-1);
    if (!onay) throw new Error('onay düğmesi yok');
    fireEvent.click(onay);
    expect(await screen.findByText(/uygulanacak: önce yedek alınır/)).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual([`/guncelleme/paketler/${PAKET.commit}/uygula`]);
    expect(await screen.findByText(/için kurulum istendi/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('güncelleyicisiz sunucuda ya da uygulanamaz pakette Uygula kapalıdır ve nedeni yazar; son uygulamanın sonucu görünür', async () => {
    sunucuKur(cevap('acik', [LISTEDE]));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/güncelleyiciyle açılmadı/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    sunucuKur(cevap('acik', [{ ...LISTEDE, uygulanamaz: 'Paket çalışan sürümden eski; eski sürüme elle dönülmez.' }], {
      guncelleyici: true,
      sonUygulama: {
        commit: PAKET.commit, surum: '0.1.0', sonuc: 'geri-alindi', adim: 'goc', hata: 'göç hata verdi',
        baslangic: '2026-10-14T08:00:00.000Z', bitis: '2026-10-14T08:05:00.000Z',
      },
    }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/eski sürüme elle dönülmez/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Geri alındı')).toBeTruthy();
    expect(screen.getByText(/goc: göç hata verdi/)).toBeTruthy();
    expect(screen.getByText('Uygulanamaz')).toBeTruthy();
  });

  it('atlanan yayın paket ayrıntısında ve onayda yazar; uygulama geçmişi önceki ve kurulan sürümle listelenir', async () => {
    const atlama = 'Değişiklikler 2026.10.29-1 sonrasını gösterir; çalışan 2026.10.28-3. Aradaki yayınların değişiklikleri listede yok.';
    sunucuKur(cevap('acik', [{ ...LISTEDE, oncekiYayin: '2026.10.29-1', atlama }], {
      guncelleyici: true,
      gecmis: [{
        commit: 'c'.repeat(40), surum: '2026.10.28-3', sonuc: 'kuruldu', adim: null, hata: null,
        baslangic: '2026-10-28T08:00:00.000Z', bitis: '2026-10-28T08:05:00.000Z', onceki: '2026.10.28-1',
      }],
    }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(atlama)).toBeTruthy();
    const gecmis = screen.getByRole('table', { name: 'Uygulama geçmişi' });
    expect(gecmis.textContent).toContain('2026.10.28-1');
    expect(gecmis.textContent).toContain('2026.10.28-3');
    expect(gecmis.textContent).toContain('Kuruldu');
    fireEvent.click(screen.getByRole('button', { name: /Uygula/ }));
    expect((await screen.findAllByText(atlama)).length).toBe(2);
  });

  it('yedek klasörü seçilmemişse ya da sunucuda yoksa Uygula kapalıdır ve nereden seçileceğini yazar', async () => {
    sunucuKur(cevap('acik', [LISTEDE], { guncelleyici: true, yedek: { dizin: null, hazir: false } }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/Yedek klasörü seçilmedi.*Sistem Ayarları > Bakım > Yedekler/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    sunucuKur(cevap('acik', [LISTEDE], { guncelleyici: true, yedek: { dizin: 'E:\\YOK', hazir: false } }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    expect(await screen.findByText(/Yedek klasörü sunucuda yok \(E:\\YOK\)/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Uygula/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('kurulu sürümler listelenir; çalışan silinemez, eski sürüm ve paket onayla silinir', async () => {
    const calisan = 'c'.repeat(40);
    const eski = 'a'.repeat(40);
    const istekler = sunucuKur(cevap('acik', [LISTEDE], {
      guncelleyici: true,
      calisan: { commit: calisan, surum: '0.2.0', tarih: '2026-10-13T10:00:00.000Z' },
      surumler: [
        { commit: calisan, surum: '0.2.0', tarih: '2026-10-13T10:00:00.000Z', calisan: true, silinemez: 'Çalışan sürüm silinemez.' },
        { commit: eski, surum: null, tarih: null, calisan: false, silinemez: null },
      ],
    }));
    ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: /^Güncelleme/ }));
    await screen.findByText('Paketi silinmiş');
    expect((screen.getByRole('button', { name: '0.2.0 sürümünü sil' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Eski sürüm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `${eski.slice(0, 7)} sürümünü sil` }));
    expect(await screen.findByText(`${eski.slice(0, 7)} sürümü silinsin mi?`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sil$/ }));
    await waitFor(() => { expect(screen.queryByText('Paketi silinmiş')).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: '0.1.0 paketini sil' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Sil$/ }));
    expect(await screen.findByText('Yüklenmiş paket yok.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual([
      `/guncelleme/surumler/${eski}/sil`, `/guncelleme/paketler/${PAKET.commit}/sil`,
    ]);
  });
});

describe('Güncelleme, kurulum adımları', () => {
  const SONUC: GuncellemeUygulamaSonucu = {
    commit: PAKET.commit, surum: '0.1.0', sonuc: 'geri-alindi', adim: 'goc', hata: 'Deneme göç hatası',
    baslangic: '2026-10-14T08:00:05.000Z', bitis: '2026-10-14T08:04:17.000Z',
  };
  const durumlar = (g: Parameters<typeof adimSatirlari>[0]) => adimSatirlari(g).map((s) => s.durum);

  it('süren adımdan öncesi tamam, sonrası bekler; sunucu kapalıyken durdur sonrası açılınca işaretlenir', () => {
    expect(durumlar({ tur: 'sirada' })).toEqual(['bekliyor', 'bekliyor', 'bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']);
    expect(durumlar({ tur: 'suruyor', adim: 'hazirla' })).toEqual(['tamam', 'suruyor', 'bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']);
    expect(durumlar({ tur: 'kapali' })).toEqual(['tamam', 'tamam', 'tamam', 'bekliyor', 'bekliyor', 'bekliyor']);
  });

  it('bozulan adım hatalı ve hata metniyle, sonrası yapılmamış; kurulan uygulamada hepsi tamam', () => {
    const satirlar = adimSatirlari({ tur: 'bitti', sonuc: SONUC });
    expect(satirlar.map((s) => s.durum)).toEqual(['tamam', 'tamam', 'tamam', 'tamam', 'hata', 'bekliyor']);
    expect(satirlar[4]).toMatchObject({ metin: 'Göçler: hata', not: 'Deneme göç hatası' });
    expect(durumlar({ tur: 'bitti', sonuc: { ...SONUC, sonuc: 'kuruldu', adim: null, hata: null } })).toEqual(Array(6).fill('tamam'));
  });

  it('yüzde biten adım sayısıdır; kurulunca 100, geri alınınca bozulan adımda kalır', () => {
    const yuzde = (g: Parameters<typeof adimSatirlari>[0]) => ilerlemeYuzdesi(g, adimSatirlari(g));
    expect(yuzde({ tur: 'sirada' })).toBe(0);
    expect(yuzde({ tur: 'suruyor', adim: 'hazirla' })).toBe(17);
    expect(yuzde({ tur: 'kapali' })).toBe(50);
    expect(yuzde({ tur: 'bitti', sonuc: SONUC })).toBe(67);
    expect(yuzde({ tur: 'bitti', sonuc: { ...SONUC, sonuc: 'kuruldu', adim: null, hata: null } })).toBe(100);
  });

  it('izlenen uygulama canlı adımla başlar, sunucu kapanınca yeniden başlıyor der, açılınca sonucu bozulan adımla gösterir', async () => {
    const istenme = '2026-10-14T08:00:00.000Z';
    let asama: 'canli' | 'kapali' | 'bitti' = 'canli';
    let liste = cevap('acik', [LISTEDE], { uygulaniyor: { commit: PAKET.commit, isteyenId: 1, istenme } });
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (asama === 'kapali') throw new TypeError('Failed to fetch');
      if (yol === '/guncelleme/paketler') return json(200, liste);
      if (yol === '/guncelleme/ilerleme') {
        const govde: GuncellemeIlerlemesiCevabi = asama === 'canli'
          ? { suren: { commit: PAKET.commit, surum: '0.1.0', adim: 'hazirla', baslangic: '2026-10-14T08:00:05.000Z' } }
          : { suren: null };
        return json(200, govde);
      }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let yenile: (v: GuncellemePaketleriCevabi) => void = () => undefined;
    function Sarmal() {
      const [veri, setVeri] = useState(liste);
      yenile = setVeri;
      return <GuncellemeIlerlemesi veri={veri} istenen={null} yoklamaMs={30} />;
    }
    render(<QueryClientProvider client={istemci}><Sarmal /></QueryClientProvider>);

    expect(await screen.findByText('Hazırlanıyor')).toBeTruthy();
    expect(screen.getByText('Paket doğrulandı')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Kurulum ilerlemesi' }).getAttribute('aria-valuenow')).toBe('17');

    asama = 'kapali';
    expect(await screen.findByText('Sunucu yeniden başlıyor')).toBeTruthy();
    expect(screen.getAllByText('Sunucu kapalı; açılınca işaretlenir.')).toHaveLength(3);
    expect(screen.getByText('Göçler')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Kurulum ilerlemesi' }).getAttribute('aria-valuenow')).toBe('50');

    asama = 'bitti';
    liste = cevap('acik', [LISTEDE], { sonUygulama: SONUC });
    act(() => { yenile(liste); });
    expect(await screen.findByText('Göçler: hata')).toBeTruthy();
    expect(screen.getByText('Deneme göç hatası')).toBeTruthy();
    expect(screen.getAllByText('Geri alındı').length).toBeGreaterThan(0);
    expect(screen.getByRole('progressbar', { name: 'Kurulum ilerlemesi' }).getAttribute('aria-valuetext')).toBe('Geri alındı');
    expect(screen.getByText('Veritabanı yedeklendi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kapat/ }));
    await waitFor(() => { expect(screen.queryByText('Göçler: hata')).toBeNull(); });
  });

  it('sunucu kapanınca son bilinen başlangıç saati yazılır; başka paketin başlangıcı yazılmaz', async () => {
    const BASKA = 'c'.repeat(40);
    const dene = async (surenCommit: string) => {
      let kapali = false;
      vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
        if (kapali) throw new TypeError('Failed to fetch');
        if (adres.replace('/api', '') !== '/guncelleme/ilerleme') return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
        const govde: GuncellemeIlerlemesiCevabi = { suren: { commit: surenCommit, surum: '0.1.0', adim: 'durdur', baslangic: '2026-10-14T08:00:05.000Z' } };
        return json(200, govde);
      }));
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const liste = cevap('acik', [LISTEDE], { uygulaniyor: { commit: PAKET.commit, isteyenId: 1, istenme: '2026-10-14T08:00:00.000Z' } });
      const sayfa = render(<QueryClientProvider client={istemci}><GuncellemeIlerlemesi veri={liste} istenen={null} yoklamaMs={30} /></QueryClientProvider>);
      await waitFor(() => { expect(istemci.getQueryData(['ayarlar', 'guncelleme-ilerlemesi'])).toBeTruthy(); });
      kapali = true;
      expect(await screen.findByText('Sunucu yeniden başlıyor')).toBeTruthy();
      const metin = screen.getByText(/Bağlantı yoklanıyor/).textContent ?? '';
      sayfa.unmount();
      return metin;
    };
    expect(await dene(PAKET.commit)).toMatch(/\d{2}:\d{2}'de başladı\./);
    expect(await dene(BASKA)).not.toMatch(/başladı/);
  });

  it('eski sunucuda ilerleme ucu yoksa adım listesi çıkmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' })));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const liste = cevap('acik', [LISTEDE], { uygulaniyor: { commit: PAKET.commit, isteyenId: 1, istenme: '2026-10-14T08:00:00.000Z' } });
    const { container } = render(
      <QueryClientProvider client={istemci}><GuncellemeIlerlemesi veri={liste} istenen={null} yoklamaMs={30} /></QueryClientProvider>,
    );
    await waitFor(() => { expect(container.querySelector('.tc-guncelleme-adimlar')).toBeNull(); });
    await new Promise((coz) => setTimeout(coz, 100));
    expect(container.querySelector('.tc-guncelleme-adimlar')).toBeNull();
  });
});
