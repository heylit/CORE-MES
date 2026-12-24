import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { HedefYuzdesiCevabi } from '#paylasilan/sozlesme/proje-maliyet.ts';
import type { Gorev, KilometreTasi, Proje, ProjeYonetimiCevabi, StatuListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Gorevler } from './Gorevler.tsx';
import { ProjeAyrinti } from './ProjeAyrinti.tsx';
import { StatuListesi } from './StatuListesi.tsx';
import { gorevCsvAdi, gorevSapmasi } from './ProjeGorevleri.tsx';

const PLANLAMACI: Kullanici = { id: 3, ad: 'Deneme Planlamacı', islemler: ['sayfa.projeler', 'projeler.gorev-yaz', 'projeler.statu-yaz'] };
const MUDUR: Kullanici = { id: 4, ad: 'Deneme Müdür', islemler: ['sayfa.projeler', 'projeler.gorev-yaz', 'projeler.statu-yaz', 'projeler.statu-ayar'] };
const OKUR: Kullanici = { id: 2, ad: 'Deneme Okur', islemler: ['sayfa.projeler'] };

const proje = (durum: Proje['durum']): Proje => ({
  id: 1, kod: 'PRJ.01', ad: 'Deneme projesi', durum, firmaId: null, firmaAd: null, firmaKodu: null, siparisId: null, baslangic: null, bitis: null, bitisBagli: false,
  aciklama: null, olusturma: '2026-10-12T09:00:00+03:00', guncelleme: null, surum: 1, statu: null, ilerleme: null,
});
const TAS: KilometreTasi = {
  id: 5, ad: 'Ham malzeme kabul', sira: 1, tabanTarih: '2026-11-01', gercekTarih: null, etkin: true, surum: 2,
  tabanGecmisi: [{ eskiTarih: '2026-10-25', yeniTarih: '2026-11-01', gerekce: 'Tedarik kaydı', kisiAd: 'Deneme Planlamacı', an: '2026-10-20T10:00:00+03:00' }],
};
const gorev = (ek: Partial<Gorev>): Gorev => ({
  id: 7, kilometreTasiId: 5, ad: 'Fikstür tasarımı', aciklama: null, sorumluKisiId: null, sorumluAd: null,
  planBaslangic: '2026-10-01', planBitis: '2026-10-10', gercekBaslangic: null, gercekBitis: null, ilerleme: 40, durum: 'suruyor',
  oncekiGorevId: null, asama: null, yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: null,
  kontrolRolAd: null, yedekKontrolKisiId: null, yedekKontrolKisiAd: null, yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false, hazirlikMaddesi: null, pfmeaMalzemeNo: null,
  kanitZorunlu: false, kabulSon: null, apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null, adimToplam: 0, adimYapilan: 0, surum: 1, ...ek,
});
const YONETIM: ProjeYonetimiCevabi = {
  statu: { statuId: 1, ad: 'Yolunda', ton: 'tamam', serbest: false, an: '2026-10-20T10:00:00+03:00' },
  statuGecmisi: [{ id: 9, statuId: 1, ad: 'Yolunda', ton: 'tamam', serbest: false, an: '2026-10-20T10:00:00+03:00', not: 'Açılış', kisiAd: 'Deneme Müdür' }],
  kilometreTaslari: [TAS],
  gorevler: [gorev({})],
  ilerleme: 40,
  statuler: [{ id: 1, ad: 'Yolunda', ton: 'tamam', sira: 1, etkin: true, surum: 1 }, { id: 2, ad: 'Riskli', ton: 'uyari', sira: 2, etkin: true, surum: 1 }],
  serbestStatu: true, gizliGorevVar: false,
};
const STATULER: StatuListesiCevabi = { statuler: YONETIM.statuler, serbestStatu: false, ayarSurum: 4 };

let hedefYuzdesi: HedefYuzdesiCevabi = { yuzde: 45, asildi: false, neden: null };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown; kimlik: string | undefined }

function sunucuKur(kullanici: Kullanici, durum: Proje['durum'] = 'aktif') {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    const basliklar = (ayar?.headers ?? {}) as Record<string, string>;
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined, kimlik: basliklar['istek-kimligi'] });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/1') return json(200, proje(durum));
    if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/proje-maliyet/1/hedef-yuzdesi') return json(200, hedefYuzdesi);
    if (yontem === 'GET' && yol === '/projeler/statuler') return json(200, STATULER);
    if (yontem === 'GET' && yol.startsWith('/projeler?')) return json(200, { satirlar: [proje(durum)], toplam: 1, sayfa: 1, sayfaBoyu: 200 });
    if (yontem === 'GET' && yol === '/projeler/gorevlerim/liste') return json(200, { gorevler: [] });
    if (yontem === 'GET' && yol === '/hazirlik-matrisi?projeId=1') return json(200, { proje: { id: 1, kod: 'PRJ.01', ad: 'Deneme projesi', durum: 'aktif' }, dagitir: false, gerekmezYazar: false, maddeler: [], emirler: [], gorevler: [], gerekmezler: [] });
    if (yontem === 'GET' && yol === '/projeler/sorumlu-secenekleri') return json(200, { kisiler: [{ id: 3, ad: 'Deneme Planlamacı' }] });
    if (yontem === 'GET' && yol === '/projeler/rol-secenekleri') return json(200, { roller: [{ id: 8, ad: 'Kalite' }] });
    if (yontem === 'POST' && yol.startsWith('/projeler/statu')) return json(200, STATULER);
    if (yontem === 'POST') return json(200, YONETIM);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac(adres = '/projeler/1') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes>
            <Route path="/projeler/statuler" element={<StatuListesi />} />
            <Route path="/projeler/:id" element={<ProjeAyrinti />} />
            <Route path="/proje-gorevlerim" element={<Gorevler />} />
          </Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Proje yönetimi (890 c)', () => {
  it('statü listeden ya da elle yazılır; komut istek kimliğiyle gider', async () => {
    const cagrilar = sunucuKur(PLANLAMACI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Statü: Yolunda/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/^Statü/), { target: { value: 'yaz' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText('Statüyü yazın.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Statü metni/), { target: { value: 'Müşteri onayı bekleniyor' } });
    fireEvent.change(within(pencere).getByLabelText(/Not/), { target: { value: 'Çizim revizyonu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler/1/statu');
    expect(yazma?.govde).toEqual({ statuId: null, metin: 'Müşteri onayı bekleniyor', not: 'Çizim revizyonu' });
    expect(yazma?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('okuyan statü ve görev yazamaz; kapanmış projede görev ve kilometre taşı eklenmez', async () => {
    sunucuKur(OKUR);
    ac();
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    await screen.findByText('Açık görev');
    expect(screen.queryByRole('button', { name: /Statü: / })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /^Görevler \(/ }));
    await screen.findByRole('table', { name: 'Projenin görevleri' });
    expect(screen.queryByRole('button', { name: /Görev ekle/ })).toBeNull();
    cleanup();
    sunucuKur(PLANLAMACI, 'tamamlandi');
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Kilometre taşları/ }));
    await screen.findByRole('table', { name: 'Projenin kilometre taşları' });
    expect(screen.queryByRole('button', { name: /Kilometre taşı ekle/ })).toBeNull();
  });

  // 4947 madde 25 a: planlama maliyeti görmez, hedefin harcanan yüzdesini görür.
  it('Özet hedef maliyetin harcanan yüzdesini yazar; boşsa nedenini, aşımı ayrıca söyler; yetkisiz ve maliyeti gören kişide satır yoktur', async () => {
    const yuzdeci: Kullanici = { ...PLANLAMACI, islemler: [...PLANLAMACI.islemler, 'projeler.maliyet-yuzdesi-oku'] };
    const satir = async () => (await screen.findByText('Harcanan / hedef')).nextElementSibling as HTMLElement;
    sunucuKur(yuzdeci);
    ac();
    const dd = await satir();
    expect(await within(dd).findByText('%45')).toBeTruthy();
    expect(screen.queryByText('Hedef maliyet aşıldı')).toBeNull();
    expect(screen.queryByRole('tab', { name: /Maliyet/ })).toBeNull();
    cleanup();
    hedefYuzdesi = { yuzde: 100, asildi: true, neden: null };
    sunucuKur(yuzdeci);
    ac();
    expect(await screen.findByText('Hedef maliyet aşıldı')).toBeTruthy();
    cleanup();
    hedefYuzdesi = { yuzde: null, asildi: false, neden: 'gerceklesen_eksik' };
    sunucuKur(yuzdeci);
    ac();
    expect(await screen.findByText(/henüz bilinmiyor/)).toBeTruthy();
    expect(within(await satir()).getByText('—')).toBeTruthy();
    cleanup();
    for (const kisi of [PLANLAMACI, { ...yuzdeci, islemler: [...yuzdeci.islemler, 'finans.maliyet-oku' as const] }]) {
      const cagrilar = sunucuKur(kisi);
      ac();
      await screen.findByText('Açık görev');
      expect(screen.queryByText('Harcanan / hedef')).toBeNull();
      expect(cagrilar.some((c) => c.yol.includes('hedef-yuzdesi'))).toBe(false);
      cleanup();
    }
  });

  // 3430 a, 3444 a: Hazırlık ve Görevler projede sekme değil; Görevler sayfasında proje seçili Liste, Emir × madde (emri okuyana) ve Pano.
  it('emir görevi Görevler sayfasında rozetle; Emir × madde yalnız emri okuyana; projede Görevler ve Hazırlık sekmesi yok', async () => {
    YONETIM.gorevler = [gorev({}), gorev({ id: 8, ad: 'CNC programı', hazirlikMaddesi: 'cnc' })];
    try {
      sunucuKur({ ...PLANLAMACI, islemler: [...PLANLAMACI.islemler, 'sayfa.uretim-emirleri'] });
      ac();
      await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
      expect(screen.queryByRole('tab', { name: /^Hazırlık/ })).toBeNull();
      expect(screen.queryByRole('tab', { name: /Görevler/ })).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: /^Görevler \(/ }));
      const tablo = await screen.findByRole('table', { name: 'Projenin görevleri' });
      expect(within(tablo).getByRole('row', { name: /CNC programı/ }).textContent).toContain('Emir görevi');
      expect(within(tablo).getByRole('row', { name: /Fikstür tasarımı/ }).textContent).not.toContain('Emir görevi');
      fireEvent.click(screen.getByRole('button', { name: 'Pano' }));
      const kart = await screen.findByRole('button', { name: /CNC programı/ });
      expect(kart.textContent).toContain('Emir görevi');
      expect(screen.getByRole('button', { name: /Fikstür tasarımı/ }).textContent).not.toContain('Emir görevi');
      fireEvent.click(screen.getByRole('button', { name: 'Emir × madde' }));
      expect(screen.getByRole('button', { name: 'Emir × madde' }).getAttribute('aria-pressed')).toBe('true');
      await screen.findByText('Projede üretim emri yok');
      expect(screen.queryByRole('table', { name: 'Projenin görevleri' })).toBeNull();
      cleanup();
      sunucuKur(PLANLAMACI);
      ac();
      fireEvent.click(await screen.findByRole('button', { name: /^Görevler \(/ }));
      await screen.findByRole('table', { name: 'Projenin görevleri' });
      expect(screen.queryByRole('button', { name: 'Emir × madde' })).toBeNull();
    } finally {
      YONETIM.gorevler = [gorev({})];
    }
  });

  it('görev eklenir; plan alanları ve kilometre taşı gövdeye girer', async () => {
    const cagrilar = sunucuKur(PLANLAMACI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^Görevler \(/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Görev ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Görev adı/), { target: { value: 'Numune ölçümü' } });
    fireEvent.change(within(pencere).getByLabelText(/Kilometre taşı/), { target: { value: '5' } });
    await within(pencere).findAllByRole('option', { name: 'Kişi: Deneme Planlamacı' });
    fireEvent.change(within(pencere).getByLabelText(/^Yapan/), { target: { value: 'k:3' } });
    await within(pencere).findAllByRole('option', { name: 'Rol: Kalite' });
    fireEvent.change(within(pencere).getByLabelText(/^Kontrol eden/), { target: { value: 'r:8' } });
    fireEvent.change(within(pencere).getByLabelText(/Plan başlangıç/), { target: { value: '2026-11-02' } });
    fireEvent.change(within(pencere).getByLabelText(/Plan bitiş/), { target: { value: '2026-11-05' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler/1/gorevler');
    expect(yazma?.govde).toEqual({
      kilometreTasiId: 5, ad: 'Numune ölçümü', aciklama: null, sorumluKisiId: 3, planBaslangic: '2026-11-02', planBitis: '2026-11-05', oncekiGorevId: null,
      asama: null, yapanRolId: null, kontrolKisiId: null, kontrolRolId: 8, yedekKontrolKisiId: null, yedekKontrolRolId: null, kanitZorunlu: false,
    });
    expect(yazma?.kimlik).toBeDefined();
  });

  it('4022: plan tarihleri takvimde aralık olarak seçilir; APQP fazı aşamaya "Faz N · ad" olarak yazılır', async () => {
    const cagrilar = sunucuKur(PLANLAMACI);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^Görevler \(/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Görev ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Görev adı/), { target: { value: 'Numune ölçümü' } });
    fireEvent.change(within(pencere).getByLabelText(/Plan başlangıç/), { target: { value: '2026-11-02' } });
    const takvim = within(pencere).getByRole('group', { name: 'Plan tarihleri: Kasım 2026' });
    expect(within(takvim).getByRole('button', { name: '2 Kasım 2026, başlangıç' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(takvim).getByRole('button', { name: '5 Kasım 2026' }));
    expect((within(pencere).getByLabelText(/Plan bitiş/) as HTMLInputElement).value).toBe('2026-11-05');
    expect(within(takvim).getByRole('button', { name: '3 Kasım 2026, aralıkta' })).toBeTruthy();
    expect(within(takvim).getByRole('button', { name: '5 Kasım 2026, bitiş' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(pencere).getByText('02.11.2026 – 05.11.2026 · 4 gün')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Faz/), { target: { value: 'Faz 3 · Proses tasarımı' } });
    expect(within(pencere).queryByLabelText(/Aşama adı/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.govde).toMatchObject({ planBaslangic: '2026-11-02', planBitis: '2026-11-05', asama: 'Faz 3 · Proses tasarımı' });
  });

  it('taban tarih gerekçe ve sürümle yenilenir; geçmiş düzenleme penceresinde görünür', async () => {
    const cagrilar = sunucuKur(PLANLAMACI);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Kilometre taşları/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Ham malzeme kabul: düzenle/ }));
    expect(await within(await screen.findByRole('dialog')).findByText('Tedarik kaydı')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: /Ham malzeme kabul: taban tarihi yenile/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Yeni taban/), { target: { value: '2026-11-08' } });
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Tedarikçi gecikmesi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yenile' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler/kilometre-taslari/5/taban-yenile');
    expect(yazma?.govde).toEqual({ yeniTarih: '2026-11-08', gerekce: 'Tedarikçi gecikmesi', surum: 2 });
  });

  it('statü listesini yalnız ayar yetkisi olan değiştirir; serbest yazı izni sürümle gider', async () => {
    sunucuKur(PLANLAMACI);
    ac('/projeler/statuler');
    const izin = await screen.findByRole('checkbox', { name: /elle yazılabilsin/ });
    expect((izin as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Statü ekle/ })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur(MUDUR);
    ac('/projeler/statuler');
    await screen.findByText('Riskli');
    await waitFor(() => { expect((screen.getByRole('checkbox', { name: /elle yazılabilsin/ }) as HTMLInputElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('checkbox', { name: /elle yazılabilsin/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/statu-ayari/guncelle', govde: { serbestStatu: true, surum: 4 } });
  });

  it('CSV görev adı türü önekle taşır', () => {
    expect(gorevCsvAdi(gorev({}))).toBe('Fikstür tasarımı');
    expect(gorevCsvAdi(gorev({ ad: 'CNC programı', hazirlikMaddesi: 'cnc' }))).toBe('Emir görevi: CNC programı');
  });

  it('görev sapması: biten görevde gerçek bitişe, açık görevde geçmişse bugüne göre; iptalde yok', () => {
    expect(gorevSapmasi(gorev({ durum: 'bitti', gercekBitis: '2026-10-12' }), '2026-10-20')).toBe(2);
    expect(gorevSapmasi(gorev({}), '2026-10-13')).toBe(3);
    expect(gorevSapmasi(gorev({}), '2026-10-05')).toBeNull();
    expect(gorevSapmasi(gorev({ durum: 'iptal' }), '2026-10-20')).toBeNull();
  });
});
