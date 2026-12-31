import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Gorev, GorevAyrintisiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { GorevSayfasi } from './GorevSayfasi.tsx';

const YAPAN: Kullanici = { id: 9, ad: 'Deneme Yapan', islemler: ['sayfa.proje-gorevlerim', 'projeler.gorev-isle'] };

const gorev = (ek: Partial<Gorev>): Gorev => ({
  id: 7, kilometreTasiId: null, ad: 'Fikstür hazırlığı', aciklama: 'Deneme açıklaması', sorumluKisiId: 9, sorumluAd: 'Deneme Yapan',
  planBaslangic: '2026-12-01', planBitis: '2099-12-03', gercekBaslangic: '2026-12-01', gercekBitis: null, ilerleme: 50, durum: 'suruyor',
  oncekiGorevId: null, asama: null, yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: 2,
  kontrolRolAd: 'Kalite', yedekKontrolKisiId: null, yedekKontrolKisiAd: null, yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false, hazirlikMaddesi: null, pfmeaMalzemeNo: null,
  kanitZorunlu: false, kabulSon: null, apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null, adimToplam: 2, adimYapilan: 1, surum: 4, ...ek,
});
const ayrinti = (g: Gorev, ek: Partial<GorevAyrintisiCevabi> = {}): GorevAyrintisiCevabi => ({
  gorev: g, proje: { id: 1, kod: 'PRJ.01', ad: 'Deneme projesi' },
  izinler: { ustlenebilir: false, baslayabilir: false, bitirebilir: true, onaylayabilir: false, geriCevirebilir: true },
  olaylar: [{ olay: 'basla', kisiAd: 'Deneme Yapan', gerekce: null, an: '2026-12-01T09:00:00+03:00' }],
  adimlar: [
    { id: 1, ad: 'Çizimi oku', yapildi: true, yapanAd: 'Deneme Yapan', an: '2026-12-01T10:00:00+03:00' },
    { id: 2, ad: 'Bağlama aparatını hazırla', yapildi: false, yapanAd: null, an: null },
  ],
  notlar: [{ id: 1, kisiAd: 'Deneme Kontrolcü', metin: 'Deneme notu', an: '2026-12-01T11:00:00+03:00' }],
  kanitlar: [],
  icerikIzinleri: { adimIsaretler: true, adimYazar: true, kanitEkler: true, notYazar: true },
  ...ek,
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }

function sunucuKur(ilk: GorevAyrintisiCevabi, kullanici = YAPAN) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/gorevler/7/ayrinti') return json(200, ilk);
    if (yontem === 'POST' && yol.startsWith('/projeler/gorevler/7/')) return json(200, ilk);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/proje-gorevlerim/7']}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="/proje-gorevlerim/:gorevId" element={<GorevSayfasi />} /></Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const postlar = (c: Cagri[]) => c.filter((x) => x.yontem === 'POST');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3458 görev sayfası', () => {
  it('3905: görünmeyen görev 404: ileti sunucudan, yeniden dene yok, Görevlerime dön var', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: YAPAN } satisfies OturumCevabi);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Görev bulunamadı ya da sana görünmüyor.' });
    }));
    ac();
    expect(await screen.findByText('Görev bulunamadı ya da sana görünmüyor.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Görevlerime dön' })).toBeTruthy();
  });

  it('PFMEA aksiyonundan açılan görev kaynağını yazar; PFMEA bağlantısı yalnız prosesi okuyana görünür (4967)', async () => {
    const pfmea = ayrinti(gorev({ pfmeaMalzemeNo: 12 }), { proje: null });
    sunucuKur(pfmea);
    ac();
    expect(await screen.findAllByText('PFMEA görevi')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: "PFMEA'yı aç" })).toBeNull();
    cleanup();
    sunucuKur(pfmea, { ...YAPAN, islemler: [...YAPAN.islemler, 'proses.oku'] });
    ac();
    expect((await screen.findByRole('link', { name: "PFMEA'yı aç" })).getAttribute('href')).toBe('/proses/pfmea?malzemeNo=12');
  });

  it('adım işaretlenir ve eklenir; işaretli adımda kim ve ne zaman görünür, silme yalnız açık adımda', async () => {
    const cagrilar = sunucuKur(ayrinti(gorev({})));
    ac();
    const liste = await screen.findByRole('list', { name: 'Yapılacaklar' });
    expect(within(liste).getByText(/Deneme Yapan · 01\.12\.2026 10:00/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Çizimi oku: adımı sil' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Bağlama aparatını hazırla: adımı sil' })).toBeTruthy();
    expect(screen.getByText('1/2 · %50')).toBeTruthy();
    fireEvent.click(within(liste).getByRole('checkbox', { name: 'Bağlama aparatını hazırla' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/projeler/gorevler/7/adimlar/2/isaretle', govde: { yapildi: true } });
    fireEvent.change(screen.getByLabelText('Yeni adım'), { target: { value: '  Ölçü kontrolü ' } });
    fireEvent.click(screen.getByRole('button', { name: /Adım ekle/ }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(2); });
    expect(postlar(cagrilar)[1]).toMatchObject({ yol: '/projeler/gorevler/7/adimlar', govde: { ad: 'Ölçü kontrolü' } });
  });

  it('açık adımla Bitti önce onay sorar; Vazgeç yazmaz, onay sürümle bitirir', async () => {
    const cagrilar = sunucuKur(ayrinti(gorev({})));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Bitti, kontrole gönder' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('1 adım işaretlenmedi')).toBeTruthy();
    expect(within(pencere).getByText('Bağlama aparatını hazırla')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(postlar(cagrilar)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Bitti, kontrole gönder' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'İşaretle ve gönder' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/projeler/gorevler/7/bitir', govde: { surum: 4 } });
  });

  it('kanıt zorunlu ve kanıt yoksa Bitti kapalıdır ve nedeni yazar', async () => {
    sunucuKur(ayrinti(gorev({ kanitZorunlu: true, adimToplam: 0, adimYapilan: 0 }), { adimlar: [] }));
    ac();
    const bitti = await screen.findByRole('button', { name: 'Bitti, kontrole gönder' });
    expect((bitti as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('note').textContent).toMatch(/kanıt ister/);
  });

  it('kanıt kaldırma onay sorar ve özetle gider; izni olmayan kaldırma ve ekleme görmez', async () => {
    const kanit = { ozet: 'a'.repeat(64), ad: 'olcum.pdf', boyut: 1200, tur: 'pdf', ekleyenAd: 'Deneme Yapan', zaman: '2026-12-01T12:00:00+03:00' };
    const cagrilar = sunucuKur(ayrinti(gorev({}), { kanitlar: [kanit] }));
    ac();
    const kanitlar = await screen.findByRole('list', { name: 'Kanıtlar' });
    expect(within(kanitlar).getByRole('link').getAttribute('href')).toBe(`/api/projeler/gorevler/7/kanitlar/${kanit.ozet}/dosya`);
    fireEvent.click(screen.getByRole('button', { name: 'olcum.pdf: kanıtı kaldır' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]?.yol).toBe(`/projeler/gorevler/7/kanitlar/${kanit.ozet}/kaldir`);
  });

  it('içerik izni yoksa adım, kanıt düğmeleri görünmez; not yazılabilir', async () => {
    const cagrilar = sunucuKur(ayrinti(gorev({}), { icerikIzinleri: { adimIsaretler: false, adimYazar: false, kanitEkler: false, notYazar: true } }));
    ac();
    const liste = await screen.findByRole('list', { name: 'Yapılacaklar' });
    expect((within(liste).getByRole('checkbox', { name: 'Bağlama aparatını hazırla' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Yeni adım')).toBeNull();
    expect(screen.queryByRole('button', { name: /Fotoğraf ya da PDF ekle/ })).toBeNull();
    expect(screen.getByText(/Deneme notu/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Not'), { target: { value: 'Malzeme geldi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Notu ekle' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/projeler/gorevler/7/notlar', govde: { metin: 'Malzeme geldi' } });
  });

  it('4141-2: süresi dolan görev geçmişte yazılır; kişide bekleyen görevde kabul için son gün görünür', async () => {
    sunucuKur(ayrinti(gorev({ kabulSon: '2026-12-05', durum: 'yapilacak' }), {
      olaylar: [{ olay: 'sure', kisiAd: 'Deneme Yapan', gerekce: null, an: '2026-12-01T12:00:00+03:00' }],
    }));
    ac();
    expect(await screen.findByText(/Deneme Yapan kabul süresi içinde başlatmadı; görev rolün havuzuna düştü/)).toBeTruthy();
    expect(screen.getByText('Kabul için son gün 05.12.2026')).toBeTruthy();
  });

  it('3458-4 a: Geri çevir gerekçesiz gitmez; gerekçe ve sürümle gider; geçmişte gerekçesiyle görünür; izin yoksa düğme yok', async () => {
    const cagrilar = sunucuKur(ayrinti(gorev({}), {
      olaylar: [{ olay: 'cevir', kisiAd: 'Deneme Yapan', gerekce: 'Fikstür bende değil', an: '2026-12-01T12:00:00+03:00' }],
    }));
    ac();
    expect(await screen.findByText(/Deneme Yapan geri çevirdi: "Fikstür bende değil"/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Geri çevir' }));
    const kutu = screen.getByLabelText(/Geri çevirme gerekçesi/);
    expect(document.activeElement).toBe(kutu);
    expect(screen.queryByRole('group', { name: 'Görev adımları' })).toBeNull();
    fireEvent.click(within(kutu.closest('.tc-prj-icerik') as HTMLElement).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Geri çevir' })); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri çevir' }));
    const grup = screen.getByLabelText(/Geri çevirme gerekçesi/).closest('.tc-prj-icerik') as HTMLElement;
    fireEvent.click(within(grup).getByRole('button', { name: 'Geri çevir' }));
    expect(await screen.findByText('Neden geri çeviriyorsun? Gerekçe zorunlu.')).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/Geri çevirme gerekçesi/), { target: { value: '  Tezgah arızalı ' } });
    fireEvent.click(within(grup).getByRole('button', { name: 'Geri çevir' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/projeler/gorevler/7/geri-cevir', govde: { gerekce: 'Tezgah arızalı', surum: 4 } });
    cleanup();
    sunucuKur(ayrinti(gorev({}), { izinler: { ustlenebilir: false, baslayabilir: false, bitirebilir: true, onaylayabilir: false, geriCevirebilir: false } }));
    ac();
    await screen.findByRole('list', { name: 'Yapılacaklar' });
    expect(screen.queryByRole('button', { name: 'Geri çevir' })).toBeNull();
  });
});

describe('4205 D2 APQP belgesi', () => {
  it('APQP satırına bağlı görevde belge no, revizyon ve risk notu yazılır; boşlar null gider; değişmeden kaydet kapalı', async () => {
    const cagrilar = sunucuKur(ayrinti(gorev({ apqpTeslimat: 'ppap-6', kanitNo: 'ORN-BLG-1', kanitRev: null, riskNotu: null })));
    ac();
    const form = await screen.findByRole('form', { name: 'APQP belgesi' });
    const kaydet = within(form).getByRole('button', { name: 'Belgeyi kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText(/Belge no/), { target: { value: ' ' } });
    fireEvent.change(within(form).getByLabelText(/Revizyon/), { target: { value: 'C' } });
    fireEvent.change(within(form).getByLabelText(/Risk ve kurtarma notu/), { target: { value: 'ORN- numune gecikiyor' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/projeler/gorevler/7/apqp-kanit', govde: { kanitNo: null, kanitRev: 'C', riskNotu: 'ORN- numune gecikiyor' },
    });
  });

  it('4205 D3: APQP görevi belge no yazılmadan bitmez: Bitti kapalı ve nedeni yazar; belgeliyken açık', async () => {
    sunucuKur(ayrinti(gorev({ apqpTeslimat: 'ppap-6', kanitNo: null })));
    ac();
    const bitti = await screen.findByRole('button', { name: 'Bitti, kontrole gönder' });
    expect((bitti as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/bitirmeden önce APQP belgesinin numarasını yaz/)).toBeTruthy();
    // Arayüz 4205 D3-3: nedendeki bağlantı belge no alanına odaklar.
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: 'Belge no yaz' }));
    expect(document.activeElement).toBe(screen.getByLabelText(/^Belge no/));
    cleanup();
    sunucuKur(ayrinti(gorev({ apqpTeslimat: 'ppap-6', kanitNo: 'ORN-BLG-1' })));
    ac();
    expect(((await screen.findByRole('button', { name: 'Bitti, kontrole gönder' })) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/APQP belgesinin numarasını yaz/)).toBeNull();
  });

  it('içerik izni yoksa belge yalnız okunur; APQP bağı olmayan görevde belge alanı yok', async () => {
    sunucuKur(ayrinti(gorev({ apqpTeslimat: 'ppap-6', kanitNo: 'ORN-BLG-1', kanitRev: 'B', riskNotu: 'ORN- risk' }),
      { icerikIzinleri: { adimIsaretler: false, adimYazar: false, kanitEkler: false, notYazar: true } }));
    ac();
    const dl = await screen.findByLabelText('APQP belgesi');
    expect(dl.textContent).toBe('Belge noORN-BLG-1 · Rev BRiskORN- risk');
    expect(screen.queryByRole('button', { name: 'Belgeyi kaydet' })).toBeNull();
    cleanup();
    sunucuKur(ayrinti(gorev({})));
    ac();
    await screen.findByRole('list', { name: 'Yapılacaklar' });
    expect(screen.queryByLabelText('APQP belgesi')).toBeNull();
  });

  it('açık formun görevi arkada listeden düşünce form ve yazılan kalır', async () => {
    let gorevler: Gorev[] = [gorev({})], okuma = 0;
    sunucuKur(ayrinti(gorev({})), { ...YAPAN, islemler: [...YAPAN.islemler, 'sayfa.projeler', 'projeler.gorev-yaz', 'projeler.yaz'] });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (adres.endsWith('/gorevler/7/guncelle')) { gorevler = []; return json(503, { kod: 'SUNUCU', mesaj: 'ORN' }); }
      if (adres !== '/api/projeler/1/yonetim') return asil(adres, ayar);
      okuma += 1;
      return json(200, { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler, ilerleme: null, statuler: [], serbestStatu: true, gizliGorevVar: true });
    }));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const ad = await screen.findByRole<HTMLInputElement>('textbox', { name: /^Görev adı/ });
    fireEvent.change(ad, { target: { value: 'ORN yazdığım' } });
    const once = okuma;
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(okuma).toBeGreaterThan(once); });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Kaydet/ }).disabled).toBe(false); });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /^Görev adı/ }).value).toBe('ORN yazdığım');
    expect(screen.queryByText(/^Görev projenin listesinde bulunamadı/)).toBeNull();
  });

  // Bulunamayan görev eskiden boş "Yeni görev" formu açıyordu; kaydedilirse ikinci görev doğardı.
  it('düzenlenecek görev projenin listesinde yoksa form açılmaz, nedeni yazar; yenilenince açılır', async () => {
    let gorevler: Gorev[] = [];
    sunucuKur(ayrinti(gorev({})), { ...YAPAN, islemler: [...YAPAN.islemler, 'sayfa.projeler', 'projeler.gorev-yaz', 'projeler.yaz'] });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (adres === '/api/projeler/1/yonetim'
      ? json(200, { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler, ilerleme: null, statuler: [], serbestStatu: true, gizliGorevVar: true }) : asil(adres, ayar))));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    expect(await screen.findByText(/^Görev projenin listesinde bulunamadı/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /^Görev adı/ })).toBeNull();
    gorevler = [gorev({})];
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /[Yy]enile|Yeniden dene/ }));
    expect((await screen.findByRole<HTMLInputElement>('textbox', { name: /^Görev adı/ })).value).toBe('Fikstür hazırlığı');
  });
});

acikFormSinavi('Görev formu', {
  ac: async () => {
    const g = gorev({ kontrolRolId: null, kontrolRolAd: null });
    const YAZAN: Kullanici = { ...YAPAN, islemler: [...YAPAN.islemler, 'sayfa.projeler', 'projeler.gorev-yaz', 'projeler.yaz'] };
    const yonetim = (x: Gorev) => ({ statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler: [x], ilerleme: null, statuler: [], serbestStatu: true, gizliGorevVar: false });
    sunucuKur(ayrinti(g), YAZAN);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/projeler/1/yonetim') return json(200, yonetim(g));
      if (yol === '/projeler/sorumlu-secenekleri') return json(200, { kisiler: [{ id: 9, ad: 'Deneme Yapan' }] });
      if (yol === '/projeler/rol-secenekleri') return json(200, { roller: [] });
      return asil(adres, ayar);
    }));
    const d = cakismaSunucusu({ oku: (y) => y === '/projeler/1/yonetim', yeni: yonetim({ ...g, aciklama: 'ORN-Başkası yazdı', surum: 5 }), yaz: /projeler\/gorevler\/7\/guncelle$/, yeniSurum: 5 });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    await screen.findByRole('textbox', { name: /^Görev adı/ });
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByRole('textbox', { name: /^Görev adı/ }), { target: { value: 'ORN-Yeni ad' } }); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^Açıklama/ }).value).toBe('ORN-Başkası yazdı'); },
});
