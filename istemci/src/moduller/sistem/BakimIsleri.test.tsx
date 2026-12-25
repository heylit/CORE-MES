import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Ayrinti, SaglikCevabi } from '#paylasilan/sozlesme/saglik.ts';
import { MemoryRouter } from 'react-router-dom';
import { bakilacakBakimlar } from '#paylasilan/bakim-isleri.ts';
import { BakimIsleri } from './BakimIsleri.tsx';
import { bakimSatirlari } from './bakim.ts';
import { anahtarlar } from './anahtarlar.ts';

// Operatörün başka işlemleri vardır: ayrıntıyı açan yalnız kendi işlemidir, herhangi bir yetki değil.
const OPERATOR: Kullanici = { id: 7, ad: 'Deneme Operatör', islemler: ['sayfa.terminal', 'kisiler.oku'] };
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['saglik.ayrinti-oku'] };

const AYRINTI = {
  veritabaniGecikmeMs: 12,
  sonGoc: '20260101000000_ornek',
  commit: 'abcdef1234567890',
  calismaSuresiSn: 7500,
  ortam: 'test',
  isler: [],
  uyarilar: [],
} satisfies Ayrinti;

interface Secenek {
  kullanici: Kullanici;
  saglik?: () => Response | Promise<Response>;
  ayrinti?: () => Response;
}

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const OK = () => json(200, { durum: 'ok' } satisfies SaglikCevabi);
const HATA = () => json(503, { durum: 'hata' } satisfies SaglikCevabi);
const ayrintiVer = (ayrinti: Ayrinti) => () => json(200, ayrinti);
const KIMLIK_YOK = { kod: 'VERITABANI_YOK', mesaj: 'Veritabanına ulaşılamıyor, kimlik doğrulanamadı.' } satisfies HataGovdesi;

function sunucuKur({ kullanici, saglik = OK, ayrinti = ayrintiVer(AYRINTI) }: Secenek) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/saglik') return saglik();
    if (yol === '/saglik/ayrinti') return ayrinti();
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}

function ac(istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(<QueryClientProvider client={istemci}><MemoryRouter><BakimIsleri simdi={Date.parse('2026-12-20T12:00:00.000Z')} /></MemoryRouter></QueryClientProvider>);
}

const teknik = () => within(screen.getByRole('region', { name: 'Teknik ayrıntılar' }));
const komsu = (etiket: string) => teknik().getByText(etiket).nextElementSibling?.textContent;
const satirlar = (tablo: HTMLElement) => within(tablo).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td')].map((h) => h.textContent));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Bakım işleri', () => {
  it('menüdeki sayı ile listedeki sarı ve kırmızı satırlar aynı işlerdir', () => {
    const [bol, az] = [{ bosBayt: 9, toplamBayt: 10, az: false }, { bosBayt: 1, toplamBayt: 100, az: true }];
    const dusen = { ad: 'saglik-metrik', siklikMs: 60_000, sonBaslangic: null, sonBitis: null, sonSonuc: 'hata' } as unknown as Ayrinti['isler'][number];
    const yedek = (...iletiler: string[]): Ayrinti['uyarilar'] => iletiler.map((ileti) => ({ tur: 'yedek', ileti }));
    const haller: [Ayrinti, number][] = [
      [AYRINTI, 0],
      [{ ...AYRINTI, veritabaniDiski: bol, yedekDiski: bol, uyarilar: yedek('Yedek durumu okunamadı.') }, 0],
      [{ ...AYRINTI, veritabaniDiski: az, yedekDiski: az, uyarilar: [{ tur: 'disk', ileti: 'Disk doluyor.' }] }, 2],
      [{ ...AYRINTI, isler: [dusen], uyarilar: [{ tur: 'is', ileti: 'İş düştü.' }, { tur: 'esik', ileti: 'Yanıt süresi sınırı geçti.' }] }, 1],
      [{ ...AYRINTI, uyarilar: yedek('Yedek kapalı: anahtar yok.', 'Yedekten geri yükleme hiç denenmedi.', 'WAL arşivi durdu.', 'Şifreli dış kopya eskidi.', 'Şifreli dış kopya alınmadı.') }, 4],
    ];
    for (const durum of ['sustu', 'ayar-hatali', 'yokluyor', 'bilinmiyor', 'kurulu-degil'] as const) haller.push([{ ...AYRINTI, uzakBekci: { durum, son: null } }, durum === 'sustu' || durum === 'ayar-hatali' ? 1 : 0]);
    for (const [a, sayi] of haller) {
      const satirda = bakimSatirlari(a).filter((s) => s.ton === 'hata' || s.ton === 'uyari').map((s) => s.anahtar);
      expect(bakilacakBakimlar(a)).toEqual(satirda);
      expect(satirda).toHaveLength(sayi);
    }
  });

  it('her işin durumu, son zamanı ve ne yapılacağı tek tabloda; sorunsuz işte "Bir şey yapmayın"', async () => {
    sunucuKur({ kullanici: YONETICI, ayrinti: ayrintiVer({ ...AYRINTI, uyarilar: [{ tur: 'yedek', ileti: 'Yedek kapalı: yedek şifreleme anahtarı yok.' }] }) });
    ac();
    const tablo = satirlar(await screen.findByRole('table', { name: 'Bakım işleri' }));
    expect(tablo.map((x) => x[0])).toEqual(['Gece yedeği', 'Yedekten geri dönme denemesi', 'Gün içi koruma', 'Şifreli dış kopya', 'Veritabanı diski', 'Yedek diski', 'Otomatik işler']);
    expect(tablo[0]?.[1]).toBe('Alınmıyor');
    expect(tablo[0]?.[3]).toContain('Yedekler bölümünden');
    expect(tablo[4]?.[1]).toBe('Bilinmiyor');
    expect(tablo[6]?.[3]).toMatch(/^Bir şey yapmayın/);
    // Bilinmeyen ya da kurulmamış iş "sorun yok" gibi okunmaz.
    for (const satir of tablo.filter((x) => ['Bilinmiyor', 'Kapalı', 'Kayıt yok'].includes(x[1] ?? ''))) expect(satir[3], satir[0] ?? '').not.toContain('Bir şey yapmayın');
  });

  it('ikinci bilgisayarın yoklaması: susan ve kurulmamış olan "Bir şey yapmayın" demez, eski sunucuda satır çıkmaz', async () => {
    for (const [durum, yazan, yapma] of [['yokluyor', 'Yokluyor', true], ['bilinmiyor', 'Bekleniyor', true], ['sustu', 'Ses vermiyor', false], ['kurulu-degil', 'Kurulu değil', false], ['ayar-hatali', 'Ayar hatalı', false]] as const) {
      sunucuKur({ kullanici: YONETICI, ayrinti: ayrintiVer({ ...AYRINTI, uzakBekci: { durum, son: null } }) });
      ac();
      const satir = satirlar(await screen.findByRole('table', { name: 'Bakım işleri' })).at(-1);
      expect(satir?.slice(0, 2), durum).toEqual(['Sunucu kapalı haberi', yazan]);
      expect(satir?.[3]?.includes('Bir şey yapmayın'), durum).toBe(yapma);
      cleanup();
    }
  });

  it('yetkisi olmayana ayrıntı isteği atılmaz, önbellekteki ayrıntı da gösterilmez', async () => {
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.sistemAyrinti, AYRINTI);
    const yollar = sunucuKur({ kullanici: OPERATOR });
    ac(istemci);
    expect(await screen.findByText('Bu bölümü görme yetkiniz yok.')).toBeTruthy();
    await waitFor(() => expect(yollar).toContain('/oturum'));
    expect(yollar).not.toContain('/saglik/ayrinti');
    expect(screen.queryByText('abcdef1')).toBeNull();
  });

  it('ayrıntı okunamazsa sunucunun iletisi yazar, tablo çizilmez', async () => {
    sunucuKur({ kullanici: YONETICI, saglik: HATA, ayrinti: () => json(503, KIMLIK_YOK) });
    ac();
    expect(await screen.findByText(KIMLIK_YOK.mesaj)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Teknik ayrıntılar', () => {
  it('yonetici ayrintiyi gorur; commit ilk 7 hane, bos alanlar "yok"', async () => {
    const yollar = sunucuKur({ kullanici: YONETICI });
    ac();
    await screen.findByText('abcdef1');
    expect(teknik().getByText(/12 ms/)).toBeTruthy();
    expect(screen.getByText('20260101000000_ornek')).toBeTruthy();
    expect(screen.getByText('2 sa 5 dk')).toBeTruthy();
    expect(screen.getByText('Test')).toBeTruthy();
    expect(yollar).toContain('/saglik/ayrinti');
    cleanup();

    sunucuKur({
      kullanici: YONETICI,
      ayrinti: ayrintiVer({ ...AYRINTI, veritabaniGecikmeMs: null, sonGoc: null, commit: null }),
    });
    ac();
    await screen.findByRole('region', { name: 'Teknik ayrıntılar' });
    expect(komsu('Son göç')).toBe('yok');
    expect(komsu('Commit')).toBe('yok');
    expect(komsu('Veritabanı')).toContain('yok');
    expect(komsu('Veritabanı')).not.toContain('ms');
    expect(komsu('Son geri yükleme denemesi')).toBe('yok');
  });

  it('son geri yukleme denemesi sonucu ve tarihiyle gosterilir (1670)', async () => {
    const deneme = {
      zaman: '2026-10-20T10:00:00.000Z', yedek: 'tmiv2-elle-1.tmiv2y', sonuc: 'basarisiz' as const, sureSn: 2, kisiSayisi: null, gocSayisi: null, hata: 'x',
    };
    sunucuKur({ kullanici: YONETICI, ayrinti: ayrintiVer({ ...AYRINTI, geriYuklemeDenemesi: deneme }) });
    ac();
    await screen.findByText('Son geri yükleme denemesi');
    expect(komsu('Son geri yükleme denemesi')).toContain('Başarısız');
    expect(komsu('Son geri yükleme denemesi')).toContain(new Date(deneme.zaman).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'medium' }));
  });

  it('veritabani durumu saglik cevabindan gelir: ok "Calisiyor"; saglik hata iken ayrinti gelse de "Sorun var"', async () => {
    sunucuKur({ kullanici: YONETICI });
    ac();
    await screen.findByRole('region', { name: 'Teknik ayrıntılar' });
    expect(komsu('Veritabanı')).toContain('Çalışıyor');
    expect(komsu('Veritabanı')).toContain('12 ms');
    expect(komsu('Veritabanı')).not.toContain('Sorun var');
    cleanup();

    sunucuKur({ kullanici: YONETICI, saglik: HATA });
    ac();
    await screen.findByRole('region', { name: 'Teknik ayrıntılar' });
    expect(komsu('Veritabanı')).toContain('Sorun var');
    expect(komsu('Veritabanı')).not.toContain('Çalışıyor');
    expect(komsu('Veritabanı')).not.toContain('ms');
  });

  it('saglik cevabi beklenirken ayrinti gelse de veritabani satiri yazilmaz; cevap gelince "Calisiyor" yazar', async () => {
    let birak: () => void = () => {};
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    sunucuKur({ kullanici: YONETICI, saglik: () => new Promise<Response>((coz) => { birak = () => coz(OK()); }) });
    ac(istemci);
    await waitFor(() => expect(istemci.getQueryData(anahtarlar.sistemAyrinti)).toEqual(AYRINTI));
    expect(screen.queryByRole('region', { name: 'Teknik ayrıntılar' })).toBeNull();
    expect(screen.queryByText('Sorun var')).toBeNull();

    birak();
    await screen.findByRole('region', { name: 'Teknik ayrıntılar' });
    expect(komsu('Veritabanı')).toContain('Çalışıyor');
  });
});

describe('Zamanlanmış işler', () => {
  it('yonetici is tablosunu gorur: son calisma, sonuc, hata ozeti ya da bekleme nedeni; hic kosmamis iste "yok"', async () => {
    const BASLAMA = '2026-10-08T09:00:00.000Z';
    sunucuKur({
      kullanici: YONETICI,
      ayrinti: ayrintiVer({
        ...AYRINTI,
        isler: [
          { ad: 'arkon-yansima-yineleyici', sonBaslama: BASLAMA, sonBitis: '2026-10-08T09:00:01.000Z', sonSonuc: 'hata', sonHata: 'Veritabanı hatası 23514', sonNeden: null },
          { ad: 'logo-gonderim', sonBaslama: BASLAMA, sonBitis: BASLAMA, sonSonuc: 'bekliyor', sonHata: null, sonNeden: 'Logo bağlantısı kapalı' },
          { ad: 'yeni-is', sonBaslama: null, sonBitis: null, sonSonuc: null, sonHata: null, sonNeden: null },
        ],
      }),
    });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Zamanlanmış işler' });
    expect(satirlar(tablo)).toEqual([
      ['Üretim: CORE yansımalarını yeniden deneme', new Date(BASLAMA).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'medium' }), 'Hata', 'Veritabanı hatası 23514'],
      ['logo-gonderim', new Date(BASLAMA).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'medium' }), 'Bekliyor', 'Logo bağlantısı kapalı'],
      ['yeni-is', 'yok', 'yok', 'yok'],
    ]);
    // Okunur ad kod adını ipucunda taşır; bilinmeyen iş kod adıyla kalır (ad uydurulmaz).
    expect(within(tablo).getByText('Üretim: CORE yansımalarını yeniden deneme').getAttribute('title')).toBe('arkon-yansima-yineleyici');
  });

  it('3445: Logo isi Logo sayfasina baglanir (sayfayi gorebilene); SmartES sayfasini goremeyende SmartES isi duz metin kalir', async () => {
    const BASLAMA = '2026-10-08T09:00:00.000Z';
    const is = (ad: string) => ({ ad, sonBaslama: BASLAMA, sonBitis: BASLAMA, sonSonuc: 'tamam' as const, sonHata: null, sonNeden: null });
    sunucuKur({
      kullanici: { ...YONETICI, islemler: ['saglik.ayrinti-oku', 'sayfa.logo'] },
      ayrinti: ayrintiVer({ ...AYRINTI, isler: [is('logo-irsaliye-okumasi'), is('smartes-okuma-durus')] }),
    });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Zamanlanmış işler' });
    await waitFor(() => expect(within(tablo).getByRole('link', { name: 'Logo: irsaliye okuması' }).getAttribute('href')).toBe('/logo'));
    expect(within(tablo).queryByRole('link', { name: 'SmartES: duruş okuması' })).toBeNull();
  });
});

describe('Veritabanı büyümesi (1761)', () => {
  const BUYUME = {
    boyutBayt: 3 * 1024 ** 3, xidYasi: 125000, enUzunTxSn: 4.5,
    tablolar: [
      {
        ad: 'denetim_kaydi', toplamBayt: 1536 * 1024 ** 2, dizinBayt: 512 * 1024 ** 2, canliSatir: 5000000, oluSatir: 1000,
        oluOraniYuzde: 0, sonAutovacuum: '2026-11-01T02:00:00.000Z', sonAutoanalyze: null,
      },
      {
        ad: 'bos_tablo', toplamBayt: 8192, dizinBayt: 8192, canliSatir: 0, oluSatir: 0,
        oluOraniYuzde: null, sonAutovacuum: null, sonAutoanalyze: null,
      },
    ],
  };

  it('yonetici boyutu, xid yasini ve en buyuk tablolari gorur; olculmeyen deger "yok"', async () => {
    sunucuKur({ kullanici: YONETICI, ayrinti: ayrintiVer({ ...AYRINTI, veritabaniBuyumesi: BUYUME }) });
    ac();
    expect(await screen.findByRole('heading', { name: 'Veritabanı büyümesi' })).toBeTruthy();
    expect(komsu('Veritabanı boyutu')).toBe('3 GB');
    expect(komsu('XID yaşı')).toBe((125000).toLocaleString('tr-TR'));
    expect(komsu('En uzun açık işlem')).toBe(`${(4.5).toLocaleString('tr-TR')} sn`);
    const tablo = screen.getByRole('table', { name: 'En büyük tablolar' });
    const sira = within(tablo).getAllByRole('row');
    expect(sira).toHaveLength(3);
    const ilk = sira[1]?.textContent ?? '';
    expect(ilk).toContain('denetim_kaydi');
    expect(ilk).toContain(`${(1.5).toLocaleString('tr-TR')} GB`);
    expect(ilk).toContain('512 MB');
    expect(ilk).toContain('%0');
    expect(ilk).toContain(new Date('2026-11-01T02:00:00.000Z').toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'medium' }));
    const bos = sira[2]?.textContent ?? '';
    expect(bos).toContain('8 KB');
    expect(bos.match(/yok/g)).toHaveLength(2);
  });

  it('ölçü yoksa "Ölçü yok" yazar', async () => {
    sunucuKur({ kullanici: YONETICI, ayrinti: ayrintiVer({ ...AYRINTI, veritabaniBuyumesi: null }) });
    ac();
    await screen.findByRole('heading', { name: 'Veritabanı büyümesi' });
    expect(screen.getByText('Ölçü yok')).toBeTruthy();
  });
});
