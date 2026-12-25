import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  DegisiklikIcerigiCevabi, DegisiklikListesiCevabi, DegisiklikSatiri, DegisiklikSecenekleriCevabi, KayitIcerigiCevabi, KayitListesiCevabi,
  KayitSatiri, SuzgecSecenekleriCevabi,
} from '#paylasilan/sozlesme/denetim.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { DenetimKaydi } from './DenetimKaydi.tsx';

const MUDUR: Kullanici = { id: 2, ad: 'Deneme Müdür', islemler: ['sayfa.denetim', 'denetim.oku'] };
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.denetim', 'denetim.oku', 'denetim.govde-oku'] };

const SATIRLAR: KayitSatiri[] = [
  { id: 12, zaman: '2026-10-07T10:00:00.000+03:00', kisiId: 2, kisiAd: 'Deneme Müdür', yontem: 'POST', yol: '/uretim-emirleri/:id/baslat', modul: 'uretim-emirleri', yetki: 'uretim-emirleri.duzenle', kimlikler: { id: 41 } },
  { id: 11, zaman: '2026-10-07T09:00:00.000+03:00', kisiId: null, kisiAd: null, yontem: 'POST', yol: '/oturum/giris', modul: null, yetki: null, kimlikler: {} },
  { id: 10, zaman: '2026-10-07T08:30:00.000+03:00', kisiId: null, kisiAd: null, yontem: 'POST', yol: '/oturum/giris', modul: 'oturum', yetki: 'acik', kimlikler: {} },
];
const SECENEKLER = {
  kisiler: [{ id: 2, ad: 'Deneme Müdür' }],
  moduller: ['uretim-emirleri'],
  komutlar: [{ yontem: 'POST', yol: '/oturum/giris' }, { yontem: 'POST', yol: '/uretim-emirleri/:id/baslat' }],
} satisfies SuzgecSecenekleriCevabi;
const ICERIK = { id: 12, parametre: { id: 41 }, govde: { not: '<b>kalın değil</b>', parola: '[gizli]' } } satisfies KayitIcerigiCevabi;

const DEGISIKLIKLER: DegisiklikSatiri[] = [
  { id: 7, zaman: '2026-10-07T11:00:00.000+03:00', kisiId: 2, kisiAd: 'Deneme Müdür', tablo: 'uretim_emri', anahtar: { id: 41 }, islem: 'guncelle', alanAdlari: ['adet', 'teslim', 'ozel_alan'], etiketler: { id: { ad: 'UE-2026-041', yol: '/uretim-emirleri/41' } } },
  { id: 6, zaman: '2026-10-07T08:00:00.000+03:00', kisiId: null, kisiAd: null, tablo: 'kisi_rolu', anahtar: { kisi_id: 3, rol_id: 2 }, islem: 'ekle', alanAdlari: ['kisi_id', 'rol_id'], etiketler: { kisi_id: { ad: 'Deneme Operatör', yol: '/personel?kisi=3' }, rol_id: { ad: 'Operatör', yol: null } } },
  { id: 5, zaman: '2026-10-07T07:00:00.000+03:00', kisiId: 2, kisiAd: 'Deneme Müdür', tablo: 'satin_alma_siparis', anahtar: { talep_id: '7f0c0e2a-1111-4222-8333-944445555666', teklif_id: '7f0c0e2a-1111-4222-8333-944445555667' }, islem: 'sil', alanAdlari: [], etiketler: {} },
  { id: 4, zaman: '2026-10-07T06:00:00.000+03:00', kisiId: 2, kisiAd: 'Deneme Müdür', tablo: 'rol_islemi', anahtar: { rol_id: 9, islem: 'denetim.oku' }, islem: 'sil', alanAdlari: [], etiketler: {} },
];
const D_SECENEKLER = { kisiler: [{ id: 2, ad: 'Deneme Müdür' }], tablolar: ['kisi_rolu', 'stok_konum', 'uretim_emri'] } satisfies DegisiklikSecenekleriCevabi;
const D_ICERIK = { id: 7, alanlar: [{ alan: 'adet', eski: 5, yeni: 7 }, { alan: 'kayit.parola', eski: '[gizli]', yeni: '[gizli]' }, { alan: 'teslim', eski: '2026-10-09', yeni: null }, { alan: 'teslim_bagli', eski: true, yeni: false }] } satisfies DegisiklikIcerigiCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, sinirli = false, toplam?: number): string[] {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/denetim-kayitlari/suzgecler') return json(200, SECENEKLER);
    if (yol === '/denetim-kayitlari/12/govde') {
      return kullanici.islemler.includes('denetim.govde-oku') ? json(200, ICERIK) : json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' });
    }
    if (yol === '/denetim-degisiklikleri/suzgecler') return json(200, D_SECENEKLER);
    if (yol === '/denetim-degisiklikleri/7/icerik') {
      return kullanici.islemler.includes('denetim.govde-oku') ? json(200, D_ICERIK) : json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' });
    }
    if (yol.startsWith('/denetim-degisiklikleri?')) {
      const tablo = new URL(yol, 'http://x').searchParams.get('tablo');
      const satirlar = tablo === null ? DEGISIKLIKLER : DEGISIKLIKLER.filter((d) => d.tablo === tablo);
      return json(200, { satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 } satisfies DegisiklikListesiCevabi);
    }
    if (yol.startsWith('/denetim-kayitlari?')) {
      const kisi = new URL(yol, 'http://x').searchParams.get('kisi');
      const satirlar = kisi === null ? SATIRLAR : SATIRLAR.filter((s) => String(s.kisiId) === kisi);
      const sayim = sinirli ? { toplam: 10000, toplamSinirli: true } : { toplam: toplam ?? satirlar.length };
      return json(200, { satirlar, ...sayim, sayfa: 1, sayfaBoyu: 50 } satisfies KayitListesiCevabi);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}

function ac(adres = '/denetim') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[adres]}><DenetimKaydi /></MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('DenetimKaydi', () => {
  it('sunucu sayımı sınırda kestiyse sayfalama "10.000+" yazar', async () => {
    sunucuKur(MUDUR, true);
    ac();
    expect(await screen.findByText(/^10\.000\+ kayıttan 1–/)).toBeTruthy();
  });

  it('4814: zaman sırası iki görünümde de sunucuya gider ve ikinci sayfadan birinciye döner', async () => {
    const yollar = sunucuKur(MUDUR, false, 120);
    ac();
    const son = (yol: string) => { const p = new URL(yollar.filter((y) => y.startsWith(`${yol}?`)).at(-1) ?? '', 'http://x').searchParams; return [p.get('sayfa'), p.get('sirala'), p.get('yon')]; };
    fireEvent.click(await screen.findByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son('/denetim-kayitlari')[0]).toBe('2'));
    fireEvent.click(document.querySelector('[data-sutun="zaman"] .tc-tablo-sirala')!);
    await waitFor(() => expect(son('/denetim-kayitlari')).toEqual(['1', 'zaman', 'artan']));
    fireEvent.change(screen.getByLabelText('Görünüm'), { target: { value: 'degisiklikler' } });
    await screen.findByRole('cell', { name: 'Üretim emri' });
    await waitFor(() => expect(son('/denetim-degisiklikleri')).toEqual(['1', 'zaman', 'artan']));
  });

  it('listede modül, işlem ve kayıt Türkçe adıyla görünür; yetkisi boş eski satır komutuyla yazılır; yazma düğmesi yok', async () => {
    sunucuKur(MUDUR);
    ac();
    expect(await screen.findByRole('cell', { name: 'Öncelik, tür, üretim yeri, toplu güncelleme' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Üretim emirleri' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Üretim emri 41' })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: 'POST /uretim-emirleri/:id/baslat' })).toBeNull();
    expect(screen.getByRole('cell', { name: 'POST /oturum/giris' })).toBeTruthy();
    expect(screen.getAllByText('Oturumsuz').length).toBe(2);
    expect(screen.getByRole('cell', { name: 'Oturumsuz işlem' })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: 'acik' })).toBeNull();
    expect(screen.queryByRole('button', { name: /sil|kaydet|düzenle/i })).toBeNull();
  });

  it('ters tarih aralığı: istek gitmez, Bitiş alanı nedenini söyler, genel hata çıkmaz; düzeltince liste gelir', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    await screen.findByRole('cell', { name: 'Oturumsuz işlem' });
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-11-05' } });
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-11-01' } });
    expect(await screen.findByText('Bitiş tarihi başlangıçtan önce olamaz.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/Veri alınamadı/)).toBeNull();
    expect(yollar.some((y) => y.includes('bitis=2026-11-01'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-11-06' } });
    await waitFor(() => expect(yollar.some((y) => y.includes('baslangic=2026-11-05') && y.includes('bitis=2026-11-06'))).toBe(true));
    expect(screen.queryByText('Bitiş tarihi başlangıçtan önce olamaz.')).toBeNull();
  });

  it('kişi süzgeci sunucuya kisi olarak gider ve listeyi daraltır', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Deneme Müdür' })).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Kişi'), { target: { value: '2' } });
    await waitFor(() => expect(screen.queryByText('Oturumsuz')).toBeNull());
    expect(yollar.some((y) => y.includes('kisi=2'))).toBe(true);
    fireEvent.change(screen.getByLabelText('Komut'), { target: { value: 'POST /oturum/giris' } });
    await waitFor(() => expect(yollar.some((y) => y.includes('yontem=POST') && y.includes(`yol=${encodeURIComponent('/oturum/giris')}`) && y.includes('yolTam=true'))).toBe(true));
  });

  it('modül süzgeci sunucuya modul olarak gider; ayrıntıda teknik komut da görünür', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Üretim emirleri' })).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Modül'), { target: { value: 'uretim-emirleri' } });
    await waitFor(() => expect(yollar.some((y) => y.includes('modul=uretim-emirleri'))).toBe(true));
    fireEvent.click(screen.getByRole('cell', { name: 'Öncelik, tür, üretim yeri, toplu güncelleme' }));
    await waitFor(() => expect(screen.getAllByText('POST /uretim-emirleri/:id/baslat').some((e) => e.tagName === 'DD')).toBe(true));
  });

  it('içerik yetkisi olmayan satırı açınca "İçerik görme yetkiniz yok" görür; gövde ucu çağrılmaz', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    fireEvent.click(await screen.findByRole('cell', { name: 'Öncelik, tür, üretim yeri, toplu güncelleme' }));
    expect(await screen.findByText('İçerik görme yetkiniz yok.')).toBeTruthy();
    expect(yollar.some((y) => y.includes('/govde'))).toBe(false);
  });

  it('içerik yetkisi olan gövdeyi maskeli ve düz metin olarak görür', async () => {
    const yollar = sunucuKur(YONETICI);
    ac();
    await screen.findAllByText('Oturumsuz');
    await waitFor(() => expect(yollar).toContain('/oturum'));
    fireEvent.click(screen.getByRole('cell', { name: 'Öncelik, tür, üretim yeri, toplu güncelleme' }));
    const govde = await screen.findByText(/kalın değil/);
    expect(govde.textContent).toContain('<b>kalın değil</b>');
    expect(govde.textContent).toContain('[gizli]');
    expect(screen.queryByText('İçerik görme yetkiniz yok.')).toBeNull();
  });

  it('Değişiklikler görünümü: kayıt türü, işlem ve alan adları listelenir; göçle yapılan değişim "Sistem" yazılır; tablo süzgeci gider', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    fireEvent.change(screen.getByLabelText('Görünüm'), { target: { value: 'degisiklikler' } });
    expect(await screen.findByRole('cell', { name: 'Üretim emri' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Adet, Teslim tarihi, Ozel alan' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Sistem' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Deneme Operatör · Operatör' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('option', { name: 'Kişi rolü' })).toBeTruthy());
    expect(screen.getByRole('option', { name: 'Stok konumu' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kayıt türü'), { target: { value: 'kisi_rolu' } });
    await waitFor(() => expect(screen.queryByRole('cell', { name: 'Üretim emri' })).toBeNull());
    expect(yollar.some((y) => y.startsWith('/denetim-degisiklikleri?') && y.includes('tablo=kisi_rolu'))).toBe(true);
  });

  it('değer yetkisi olmayan değişikliği açınca uyarı görür, içerik ucu çağrılmaz; yetkili eski ve yeni değeri maskeli görür', async () => {
    const yollar = sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    fireEvent.change(screen.getByLabelText('Görünüm'), { target: { value: 'degisiklikler' } });
    fireEvent.click(await screen.findByRole('cell', { name: 'Üretim emri' }));
    expect(await screen.findByText('Eski ve yeni değeri görme yetkiniz yok.')).toBeTruthy();
    expect(yollar.some((y) => y.includes('/icerik'))).toBe(false);
    cleanup();
    vi.unstubAllGlobals();
    const yYollar = sunucuKur(YONETICI);
    ac();
    await screen.findAllByText('Oturumsuz');
    await waitFor(() => expect(yYollar).toContain('/oturum'));
    fireEvent.change(screen.getByLabelText('Görünüm'), { target: { value: 'degisiklikler' } });
    fireEvent.click(await screen.findByRole('cell', { name: 'Üretim emri' }));
    expect(await screen.findByRole('cell', { name: 'Kart bilgisi: Parola' })).toBeTruthy();
    expect(screen.getAllByRole('cell', { name: '[gizli]' })).toHaveLength(2);
    expect(screen.getByRole('cell', { name: '5' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '7' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '09.10.2026' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Evet' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Hayır' })).toBeTruthy();
  });

  it('1384 b: "Geçmiş" adresiyle açılınca Değişiklikler görünümü kayıt süzgeciyle gelir; çubuk kaydı adıyla yazar ve süzgeç kaldırılır', async () => {
    const yollar = sunucuKur(MUDUR);
    const kayitlar = JSON.stringify([{ tablo: 'uretim_emri', anahtar: { id: 41 } }]);
    ac(`/denetim?kayitlar=${encodeURIComponent(kayitlar)}`);
    expect(await screen.findByText(/Bu kayıt: Üretim emri UE-2026-041/)).toBeTruthy();
    await waitFor(() => expect(yollar.some((y) => y.startsWith('/denetim-degisiklikleri?') && y.includes(`kayitlar=${encodeURIComponent(kayitlar)}`))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Bütün değişiklikler/ }));
    await waitFor(() => expect(screen.queryByText(/Bu kayıt:/)).toBeNull());
    await waitFor(() => expect(yollar.some((y) => y.startsWith('/denetim-degisiklikleri?') && !y.includes('kayitlar='))).toBe(true));
  });

  it('4970 DNT-1: kayıt numarasıyla yazılır ve kaydı açar; silinmiş kayıtta iç kimlik değil "Silinmiş kayıt" ya da sıra yazar', async () => {
    sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    fireEvent.change(screen.getByLabelText('Görünüm'), { target: { value: 'degisiklikler' } });
    expect((await screen.findByRole('link', { name: 'UE-2026-041' })).getAttribute('href')).toBe('/uretim-emirleri/41');
    expect(screen.getByRole('link', { name: 'Deneme Operatör · Operatör' }).getAttribute('href')).toBe('/personel?kisi=3');
    expect(screen.getByRole('cell', { name: 'Silinmiş kayıt' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: /^Rol 9 · / }).textContent).not.toContain('denetim.oku');
    // Bağlantı satırın ayrıntı penceresini açmaz.
    fireEvent.click(screen.getByRole('link', { name: 'UE-2026-041' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('4970 AYR-5: birden çok ayarın geçmişi tür ve sayıyla yazılır, iç ayar adları görünmez', async () => {
    sunucuKur(MUDUR);
    const kayitlar = JSON.stringify([{ tablo: 'ayar', anahtar: { anahtar: 'deneme.bir' } }, { tablo: 'ayar', anahtar: { anahtar: 'deneme.iki' } }]);
    ac(`/denetim?kayitlar=${encodeURIComponent(kayitlar)}`);
    expect((await screen.findByText(/Bu kayıt:/)).textContent).toContain('Sistem ayarı (2 kayıt)');
    expect(screen.queryByText(/deneme\.bir/)).toBeNull();
  });

  it('4970 DNT-2: süzgeç düğmesi açar, kapatır ve dolu süzgeçleri sayar', async () => {
    sunucuKur(MUDUR);
    ac();
    await screen.findAllByText('Oturumsuz');
    const dugme = screen.getByRole('button', { name: 'Süzgeçler' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-10-01' } });
    expect(screen.getByRole('button', { name: 'Süzgeçler (1)' })).toBeTruthy();
    // Kapalıyken neyin süzüldüğü yazılır.
    expect(screen.queryByText(/^Süzülen:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeçler (1)' }));
    expect(screen.getByText('Süzülen: Başlangıç 01.10.2026')).toBeTruthy();
  });

  it('4970 GUV-3: adresteki modül kümesi listeyi süzülmüş açar; okunamayan değer süzgeçsiz açılır', async () => {
    const yollar = sunucuKur(MUDUR);
    ac('/denetim?modul=ayarlar,guvenlik,imza-yetkileri,kisiler');
    await screen.findByRole('table', { name: 'Denetim kayıtları' });
    const modul = () => new URL(yollar.filter((y) => y.startsWith('/denetim-kayitlari?')).at(-1) ?? '', 'http://x').searchParams.get('modul');
    expect(modul()).toBe('ayarlar,guvenlik,imza-yetkileri,kisiler');
    expect((screen.getByLabelText('Modül') as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Yönetici işlemleri');
    expect(screen.getByText('Süzülen: Yönetici işlemleri')).toBeTruthy();
    cleanup();
    ac('/denetim?modul=%3Cb%3E');
    await screen.findByRole('table', { name: 'Denetim kayıtları' });
    expect(modul()).toBeNull();
  });

  it('okunamayan kayıt adresi süzgeçsiz Komutlar görünümüyle açılır', async () => {
    const yollar = sunucuKur(MUDUR);
    ac('/denetim?kayitlar=%7B');
    await screen.findAllByText('Oturumsuz');
    expect(screen.queryByText(/Bu kayıt:/)).toBeNull();
    expect(yollar.some((y) => y.includes('kayitlar='))).toBe(false);
  });
});
