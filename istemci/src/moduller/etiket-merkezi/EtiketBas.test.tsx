import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { BaskilarCevabi, BekleyenlerCevabi, BulCevabi, KayitCiktiCevabi, YazicilarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { olcuYazicilari, olcuYazicisiKaydet } from './cihaz-yazicisi.ts';
import { rotalar } from './rotalar.tsx';

// 4871 (KURGU, A düzeni): tek sayfada bulma, basma ve geçmiş. Veriler uydurmadır (ORN).
type Bekleyen = BekleyenlerCevabi['bekleyenler'][number];
const b = (tur: Bekleyen['tur'], id: number, baslik: string, ek: Partial<Bekleyen> = {}): Bekleyen => ({ tur, id, baslik, ayrinti: 'ORN mil · 40 adet', zaman: '2026-12-23T08:00:00.000Z', etiketSayisi: 1, ...ek });
const BEKLEYENLER = [b('teslim', 11, 'TS-000011'), b('teslim', 12, 'TS-000012'), b('mal-kabul', 5, 'MK-000005', { etiketSayisi: 3 }), b('kalite-durum', 41, 'LT-000041')];
type Baski = BaskilarCevabi['baskilar'][number];
const baski = (id: number, ek: Partial<Baski> = {}): Baski => ({
  id, zaman: '2026-12-23T07:00:00.000Z', yazici: 'ORN Depo', sablonAnahtar: 'teslim-100x100', adet: 1, kisi: 'Örnek Kişi', sonuc: 'gonderildi', hata: null, kayitSayisi: 1, dusum: null, kayitTuru: 'teslim', kayitIdler: [9],
  kayitBasliklari: ['TS-000009'], isaretlenebilir: true, ...ek,
});
const YAZICILAR: YazicilarCevabi = {
  yazicilar: [
    { id: 1, ad: 'ORN Depo', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: null, sade: false, aktif: true, surum: 1 },
    { id: 2, ad: 'ORN Masa', dil: 'pplb', dpi: 203, baglanti: 'dosya', adres: null, sade: true, aktif: true, surum: 1 },
  ],
  dogrudanBaski: { acik: true, neden: null }, usbBaski: false,
};
const HEPSI = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'];
const json = (v: unknown, durum = 200) => new Response(JSON.stringify(v), { status: durum });
interface Post { yol: string; govde: Record<string, unknown>; kimlik: string | null }

function kur({ adres = '/etiket-merkezi', islemler = HEPSI, bekleyenler = BEKLEYENLER, baskilar = [baski(1)], bul = {}, dar = false, cikti, bas = () => json({ baskiId: 77, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 }) }: {
  adres?: string; islemler?: string[]; bekleyenler?: Bekleyen[]; baskilar?: Baski[]; bul?: Record<string, BulCevabi>; dar?: boolean; cikti?: (tur: string) => Response | null; bas?: (n: number, govde: Record<string, unknown>) => Response | Promise<Response>;
} = {}) {
  const postlar: Post[] = [];
  let liste = bekleyenler;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: dar && q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
    const url = new URL(String(a), 'http://x');
    const yol = url.pathname.replace(/^\/api/, '');
    if (i?.method === 'POST') {
      const govde = JSON.parse(String(i.body)) as Record<string, unknown>;
      postlar.push({ yol, govde, kimlik: new Headers(i.headers).get('istek-kimligi') });
      if (yol.endsWith('/atla')) { const g = govde as { tur: string; idler: number[] }; liste = liste.filter((x) => !(x.tur === g.tur && g.idler.includes(x.id))); return json({ atlanan: 1 }); }
      if (yol.endsWith('/cikmadi')) return json({ baskiId: 77, dusum: 'cikmadi', kayitSayisi: 1 });
      return bas(postlar.filter((p) => p.yol.includes('/sablonlar/')).length, govde);
    }
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Örnek Kişi', islemler } });
    if (yol === '/etiket-merkezi/bekleyenler') return json({ gun: 30, bekleyenler: liste });
    if (yol === '/etiket-merkezi/baskilar') return json({ baskilar });
    if (yol === '/etiket-merkezi/yazicilar') return json(YAZICILAR);
    if (yol === '/etiket-merkezi/bul') return json(bul[url.searchParams.get('q') ?? ''] ?? { kayitlar: [], neden: null });
    const m = /\/sablonlar\/([^/]+)\/kayit-cikti$/.exec(yol);
    if (m) {
      const ozel = cikti?.(url.searchParams.get('tur')!) ?? null;
      if (ozel !== null) return ozel;
      const idler = url.searchParams.get('id')!.split(',').map(Number);
      const koli = Number(url.searchParams.get('koliSayisi') ?? 1);
      const c: KayitCiktiCevabi = {
        sablon: { anahtar: m[1]!, ad: m[1]!, genislik: 100, yukseklik: 100 }, dil: 'zpl', dpi: 203, adet: 1, dosyaAdi: 'x', komut: '', onizleme: [], ozelOlcu: null,
        kayitlar: idler.flatMap((id) => Array.from({ length: koli }, () => ({ id, baslik: `NO-${String(id)}` }))), eksikler: [],
      };
      return json(c);
    }
    return json({ kod: 'BULUNAMADI', mesaj: yol }, 404);
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { postlar };
}
const tikla = async (ad: string | RegExp) => { const d = await screen.findByRole('button', { name: ad }); await waitFor(() => expect((d as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(d); };
const basildi = (p: Post[]) => p.filter((x) => x.yol.includes('/sablonlar/'));
const AZ_ONCE = (ids: number[]) => json({ kod: 'ONAY_GEREKLI', mesaj: 'Az önce basıldı.', ayrinti: { azOnce: ids.map((id) => ({ id, baslik: `TS-0000${String(id)}`, zaman: '2026-12-23T08:05:00.000Z', kisi: 'Örnek Depocu', yazici: 'ORN Usta' })) } }, 409);

beforeEach(() => { olcuYazicisiKaydet('100x100', { yaziciId: 1, yaziciAd: 'ORN Depo', baglanti: 'ag' }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Etiket bas: liste ve basım', () => {
  it('bekleyenler türe göre gruplanır; Bas cihazın yazıcısına az önce sorusuyla gider, sonuç sayıyla söylenir', async () => {
    const { postlar } = kur();
    const grup = await screen.findByRole('region', { name: 'Teslim etiketi' });
    expect(within(grup).getAllByRole('listitem')).toHaveLength(2);
    await tikla('TS-000012 bas');
    expect(await screen.findByText(/1 etiket ORN Depo yazıcısına gönderildi/)).toBeTruthy();
    expect(basildi(postlar)).toMatchObject([{ yol: '/etiket-merkezi/sablonlar/teslim-100x100/bas', govde: { yaziciId: 1, adet: 1, azOnceSor: true, kayit: { tur: 'teslim', idler: [12] } } }]);
    expect(basildi(postlar)[0]?.kimlik).toBeTruthy();
  });

  it('"Hepsini bas" türün bütün kayıtlarını tek baskıda gönderir; tek kayıtlı grupta yoktur', async () => {
    const { postlar } = kur();
    await tikla('Teslim etiketi: hepsini bas');
    await waitFor(() => expect(basildi(postlar)).toHaveLength(1));
    expect(basildi(postlar)[0]?.govde).toMatchObject({ kayit: { idler: [11, 12] } });
    expect(screen.queryByRole('button', { name: 'Kalite durumu: hepsini bas' })).toBeNull();
  });

  it('mal kabulde düğme çıkacak kâğıdı, sonuç yazıcıya giden etiketi sayar', async () => {
    kur({ bas: () => json({ baskiId: 77, sonuc: 'gonderildi', ileti: null, etiketSayisi: 7 }) });
    const bas = await screen.findByRole('button', { name: 'MK-000005 bas' });
    expect(bas.textContent).toContain('Bas (3)');
    expect(screen.getByRole('button', { name: 'Teslim etiketi: hepsini bas' }).textContent).toContain('Hepsini bas (2 etiket)');
    await tikla('MK-000005 bas');
    expect(await screen.findByText(/7 etiket ORN Depo/)).toBeTruthy();
  });

  it('panel seçili etiketi gösterir, adet gider; "Basılmayacak" kaydı listeden düşürür', async () => {
    const { postlar } = kur();
    const panel = await screen.findByRole('complementary', { name: 'Seçili etiket' });
    await within(panel).findByRole('img', { name: 'teslim-100x100 önizleme' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Adet artır' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Bas · 2 etiket' }));
    await waitFor(() => expect(basildi(postlar)[0]?.govde).toMatchObject({ adet: 2, kayit: { idler: [11] } }));
    await tikla('LT-000041 etiketini göster');
    await tikla('Basılmayacak');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Kalite durumu' })).toBeNull());
    expect(postlar.at(-1)).toMatchObject({ yol: '/etiket-merkezi/bekleyenler/atla', govde: { tur: 'kalite-durum', idler: [41] } });
  });

  it('basınca sıradaki bekleyen seçilir', async () => {
    kur();
    await tikla('TS-000011 bas');
    await screen.findByText(/gönderildi/);
    const panel = screen.getByRole('complementary', { name: 'Seçili etiket' });
    expect(await within(panel).findByText('TS-000012')).toBeTruthy();
  });

  it('yazıcı seçilmemişse basmaz, yazıcı seçtirir; seçim ölçüye yazılır', async () => {
    localStorage.clear();
    const { postlar } = kur();
    await tikla('TS-000011 bas');
    const p = await screen.findByRole('dialog', { name: 'Bu cihazın yazıcısı' });
    const kaydet = within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(await within(p).findByLabelText('Yazıcı'), { target: { value: 'ag:1' } });
    fireEvent.click(kaydet);
    expect(basildi(postlar)).toEqual([]);
    expect(olcuYazicilari()).toEqual({ '100x100': { yaziciId: 1, yaziciAd: 'ORN Depo', baglanti: 'ag' } });
  });
});

describe('az önce basıldı sorusu', () => {
  it('sormadan ikinci etiket çıkmaz; "Yine de bas" sorusuz gönderir', async () => {
    const { postlar } = kur({ bas: (_n, g) => (g.azOnceSor ? AZ_ONCE([11]) : json({ baskiId: 78, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 })) });
    await tikla('TS-000011 bas');
    const p = await screen.findByRole('dialog', { name: 'Bu etiket az önce basıldı' });
    expect(within(p).getByText(/TS-000011: .*Örnek Depocu, ORN Usta/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de bas' }));
    await screen.findByText(/1 etiket ORN Depo/);
    expect(basildi(postlar).map((x) => x.govde.azOnceSor)).toEqual([true, undefined]);
  });

  it('"Bunu atla, ötekileri bas" basılanı listeden düşürür, kalanı basar', async () => {
    const { postlar } = kur({ bas: (n) => (n === 1 ? AZ_ONCE([11]) : json({ baskiId: 78, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 })) });
    await tikla('Teslim etiketi: hepsini bas');
    await tikla('Bunu atla, ötekileri bas');
    await screen.findByText(/1 etiket ORN Depo/);
    expect(postlar.map((p) => [p.yol.split('/').at(-1), p.govde.idler ?? (p.govde.kayit as { idler: number[] }).idler])).toEqual([['bas', [11, 12]], ['atla', [11]], ['bas', [12]]]);
  });

  it('pencere kapatılırsa hiçbir şey basılmaz ve düşmez; mal kabulde atlama önerilmez', async () => {
    const { postlar } = kur({ bas: () => AZ_ONCE([51]) });
    await tikla('MK-000005 bas');
    const p = await screen.findByRole('dialog', { name: 'Bu etiket az önce basıldı' });
    expect(within(p).queryByRole('button', { name: /listeden düşür|atla/ })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    expect(postlar).toHaveLength(1);
  });
});

describe('sonuç', () => {
  it('yazıcı hata verirse neden ve etiketin beklediği söylenir; "Yeniden dene" yeni istekle gider', async () => {
    const { postlar } = kur({ bas: (n) => json(n === 1 ? { baskiId: 77, sonuc: 'hata', ileti: 'Yazıcı kapalı.' } : { baskiId: 78, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 }) });
    await tikla('TS-000011 bas');
    expect((await screen.findByRole('alert')).textContent).toContain("Yazıcı kapalı. Etiket basılmadı, Basılacaklar'da bekliyor.");
    await tikla('Yeniden dene');
    await screen.findByText(/gönderildi/);
    expect(basildi(postlar)[0]?.kimlik).not.toBe(basildi(postlar)[1]?.kimlik);
  });

  it('toplu basım yarıda kalırsa çıkan etiketi ayırmayı söyler', async () => {
    kur({ bas: () => json({ baskiId: 77, sonuc: 'hata', ileti: 'Kâğıt bitti.' }) });
    await tikla('Teslim etiketi: hepsini bas');
    expect((await screen.findByRole('alert')).textContent).toContain('Hiçbiri basılmış sayılmadı; yazıcıdan çıkan varsa ayırın.');
  });

  it('bağlantı koparsa bilinmiyor der; yeniden deneme aynı istek kimliğiyle gider, ikinci etiket çıkmaz', async () => {
    const { postlar } = kur({ bas: (n) => (n === 1 ? Promise.reject(new TypeError('ağ')) : json({ baskiId: 78, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 })) });
    await tikla('TS-000011 bas');
    await screen.findByText(/çıktı mı bilinmiyor/);
    expect(screen.queryByRole('button', { name: 'Başka yazıcı' })).toBeNull();
    await tikla('Yeniden dene');
    await screen.findByText(/gönderildi/);
    expect(basildi(postlar)[0]?.kimlik).toBeTruthy();
    expect(basildi(postlar)[1]?.kimlik).toBe(basildi(postlar)[0]?.kimlik);
  });

  it('bilinmeyen sonuçta yazıcı değişse de yeniden deneme ilk yazıcıya aynı kimlikle gider', async () => {
    const { postlar } = kur({ bas: (n) => (n === 1 ? Promise.reject(new TypeError('ağ')) : json({ baskiId: 78, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 })) });
    await tikla('TS-000011 bas');
    await screen.findByText(/çıktı mı bilinmiyor/);
    olcuYazicisiKaydet('100x100', { yaziciId: 3, yaziciAd: 'ORN Usta', baglanti: 'ag' });
    await tikla('Yeniden dene');
    await screen.findByText(/gönderildi/);
    expect(basildi(postlar)[1]).toEqual(basildi(postlar)[0]);
  });

  it('bir baskının sınırını aşan türde düğme ilk 200 kaydı basar', async () => {
    const { postlar } = kur({ bekleyenler: Array.from({ length: 201 }, (_, i) => b('teslim', i + 1, `TS-${String(i + 1)}`)) });
    const d = await screen.findByRole('button', { name: 'Teslim etiketi: hepsini bas' });
    expect(d.textContent).toContain('İlk 200 kaydı bas');
    fireEvent.click(d);
    await waitFor(() => expect(basildi(postlar)).toHaveLength(1));
    expect((basildi(postlar)[0]?.govde['kayit'] as { idler: number[] }).idler).toHaveLength(200);
  });

  it('basılmayan kayıt nedeniyle yazılır; "Çıkmadı" defteri işaretler', async () => {
    const { postlar } = kur({ bas: () => json({ baskiId: 77, sonuc: 'gonderildi', ileti: null, basilmayanlar: [{ id: 12, baslik: 'TS-000012', neden: 'iptal edildi' }] }) });
    await tikla('Teslim etiketi: hepsini bas');
    expect(await screen.findByText('Basılmadı: TS-000012 iptal edildi.')).toBeTruthy();
    await tikla('Çıkmadı');
    await waitFor(() => expect(postlar.at(-1)).toMatchObject({ yol: '/etiket-merkezi/baskilar/77/cikmadi', govde: { neden: 'cikmadi' } }));
  });

  it('5346: hatalı parçanın lotuna kart istenince iletinin yanındaki düğme hatalı parça etiketini açar', async () => {
    const hatali = { id: 7, baslik: 'ORN-LOT-1-H', neden: 'hatalı parça; hatalı parça etiketini basın', hataliKaydiId: 31 };
    const yok = () => json({ kod: 'BULUNAMADI', mesaj: 'ORN-LOT-1-H hatalı parça; hatalı parça etiketini basın.', ayrinti: { basilmayanlar: [hatali] } }, 404);
    kur({ adres: '/etiket-merkezi?tur=malzeme-karti&id=7', cikti: (tur) => (tur === 'malzeme-karti' ? yok() : null) });
    await screen.findByRole('button', { name: 'Hatalı parça etiketini aç' });
    const secili = () => within(screen.getByRole('complementary', { name: 'Seçili etiket' }));
    expect([secili().queryByLabelText('Adet'), secili().queryByRole('button', { name: /^Bas/ })]).toEqual([null, null]);
    await tikla('Hatalı parça etiketini aç');
    expect(await screen.findByText('NO-31')).toBeTruthy();
    expect(secili().getByRole('button', { name: /^Bas/ })).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: 'Seçili etiket' })).getByText('Hatalı parça', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hatalı parça etiketini aç' })).toBeNull();
    cleanup();
    kur({ bas: () => json({ baskiId: 77, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1, basilmayanlar: [hatali, { ...hatali, id: 8, baslik: 'ORN-LOT-2-H', hataliKaydiId: 32 }, { id: 9, baslik: 'ORN-LOT-3', neden: 'için stok yok' }] }) });
    await tikla('TS-000011 bas');
    expect(await screen.findByRole('button', { name: 'ORN-LOT-1-H hatalı etiketini aç' })).toBeTruthy();
    await tikla('ORN-LOT-2-H hatalı etiketini aç');
    expect(await screen.findByText('NO-32')).toBeTruthy();
    cleanup();
    kur({ bas: yok });
    await tikla('TS-000011 bas');
    expect((await screen.findAllByText(/hatalı parça etiketini basın/)).length).toBe(1);
    await tikla('Hatalı parça etiketini aç');
    expect(await screen.findByText('NO-31')).toBeTruthy();
  });

  it('komut dosyası yolunda "gönderildi" denmez', async () => {
    olcuYazicisiKaydet('100x100', { yaziciId: 2, yaziciAd: 'ORN Masa', baglanti: 'dosya' });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    const { postlar } = kur({ bas: () => json({ baskiId: 77, dosyaAdi: 'a.prn', komut: 'N' }) });
    await tikla('TS-000011 bas');
    expect(await screen.findByText(/Komut dosyası indi/)).toBeTruthy();
    expect(basildi(postlar)[0]?.yol).toBe('/etiket-merkezi/sablonlar/teslim-100x100/indir');
  });
});

describe('arama, geçmiş ve adres', () => {
  const BUL: Record<string, BulCevabi> = {
    'LT-9': { kayitlar: [{ tur: 'lot', id: 90, baslik: 'LT-000090', ayrinti: 'ORN çubuk', basim: '2026-12-20T08:00:00.000Z' }], neden: null },
    'KOLI': { kayitlar: [{ tur: 'sevk-koli', id: 60, baslik: 'SVK-6', ayrinti: 'ORN müşteri', basim: null }], neden: null },
    'XX': { kayitlar: [], neden: 'Bu lot iptal edilmiş.' },
  };
  const ara = async (q: string) => fireEvent.change(await screen.findByRole('searchbox', { name: 'Etiket bul' }), { target: { value: q } });

  it('arama yalnız bulur, basmaz; tek sonuç panele gelir, "Yeniden bas" sorulmadan gider', async () => {
    const { postlar } = kur({ bul: BUL });
    await ara('LT-9');
    const panel = screen.getByRole('complementary', { name: 'Seçili etiket' });
    expect(await within(panel).findByText('LT-000090')).toBeTruthy();
    expect(postlar).toEqual([]);
    await tikla('LT-000090 yeniden bas');
    await waitFor(() => expect(basildi(postlar)).toHaveLength(1));
    expect(basildi(postlar)[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/malzeme-etiketi-100x100/bas' });
    expect(basildi(postlar)[0]?.govde.azOnceSor).toBeUndefined();
  });

  it('kayıt yoksa sunucunun nedeni yazılır', async () => {
    kur({ bul: BUL });
    await ara('XX');
    expect(await screen.findByText('Bu lot iptal edilmiş.')).toBeTruthy();
  });

  it('sevk kolisi satırdan basılmaz; koli sayısı ve içi panelde girilir', async () => {
    const { postlar } = kur({ bul: BUL });
    await ara('KOLI');
    await tikla('SVK-6 koli gir');
    const panel = screen.getByRole('complementary', { name: 'Seçili etiket' });
    fireEvent.change(await within(panel).findByLabelText('Koli sayısı'), { target: { value: '3' } });
    fireEvent.change(within(panel).getByLabelText('Koli içi adet'), { target: { value: '12,5' } });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Bas · 3 etiket' }));
    await waitFor(() => expect(basildi(postlar)[0]?.govde).toMatchObject({ adet: 1, kayit: { tur: 'sevk-koli', idler: [60], koli: { sayi: 3, ici: 12.5 } } }));
  });

  it('eski geçmiş adresi Basılanlar sekmesini açar; deneme satırı yoktur, çıkmayan işaretlidir', async () => {
    kur({ adres: '/etiket-merkezi/baskilar', baskilar: [baski(1), baski(2, { kayitTuru: null, kayitIdler: [], kayitSayisi: 0 }), baski(3, { kayitIdler: [8], kayitBasliklari: ['TS-000008'], dusum: 'cikmadi' })] });
    expect((await screen.findByRole('tab', { name: 'Basılanlar' })).getAttribute('aria-selected')).toBe('true');
    const satirlar = await screen.findAllByRole('button', { name: /etiketini göster/ });
    expect(satirlar).toHaveLength(2);
    expect(screen.getByText('Çıkmadı', { selector: 'span' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'TS-000008 çıkmadı' })).toBeNull();
  });

  it('başka ekrandan gelen kayıt panelde açılır, adedi adresten gelir, basarken az önce sorulur', async () => {
    const { postlar } = kur({ adres: '/etiket-merkezi/etiketler?tur=refakat-partisi&id=7,8&adet=4' });
    olcuYazicisiKaydet('100x150', { yaziciId: 1, yaziciAd: 'ORN Depo', baglanti: 'ag' });
    fireEvent.click(await within(await screen.findByRole('complementary', { name: 'Seçili etiket' })).findByRole('button', { name: /8 etiket/ }));
    await waitFor(() => expect(basildi(postlar)[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/refakat-100x150/bas', govde: { adet: 4, azOnceSor: true, kayit: { tur: 'refakat-partisi', idler: [7, 8] } } }));
  });

  it('refakat kartı varsayılan iki kopyadır', async () => {
    kur({ adres: '/etiket-merkezi?tur=refakat-partisi&id=7' });
    expect((await screen.findByLabelText('Kopya sayısı') as HTMLInputElement).value).toBe('2');
  });

  it('dar ekranda etiket pencerede açılır', async () => {
    kur({ dar: true });
    expect(screen.queryByRole('complementary')).toBeNull();
    await tikla('TS-000012 etiketini göster');
    expect(await screen.findByRole('dialog', { name: 'Etiket' })).toBeTruthy();
  });
});

describe('yetki', () => {
  it('yalnız okuyan basma düğmesi görmez; okuması olmayan listeyi görmez', async () => {
    kur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    await screen.findByRole('region', { name: 'Teslim etiketi' });
    expect(screen.queryByRole('button', { name: /\bbas\b|Bas ·|Basılmayacak|Çıkmadı/ })).toBeNull();
    cleanup();
    kur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.bas'] });
    expect(await screen.findByText(/görme yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
