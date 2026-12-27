import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { BulCevabi, KayitCiktiCevabi, SecilebilirTur, SecimKaydi, SecimListesiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { olcuYazicisiKaydet } from './cihaz-yazicisi.ts';
import { rotalar } from './rotalar.tsx';

// 200 satırlık liste yüklü makinede bir saniyede çizilmeyebilir.
configure({ asyncUtilTimeout: 5_000 });

// Veriler uydurmadır (ORN).
const kayit = (id: number, baslik: string, ek: Partial<SecimKaydi> = {}): SecimKaydi => ({ id, baslik, ayrinti: 'ORN göz', grup: 'ORN Depo', basim: null, engel: null, ...ek });
const raflar = (n: number): SecimKaydi[] => Array.from({ length: n }, (_, i) => kayit(i + 1, `R-${String(i + 1).padStart(3, '0')}`, { basim: i < 3 ? '2026-12-20T08:00:00.000Z' : null, grup: i % 2 === 0 ? 'ORN Depo' : 'ORN Talaşlı' }));
const YERLER = [kayit(501, 'Y-01'), kayit(502, 'Y-02')];
const HEPSI = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas', 'sevkiyat.oku'];
const SINIR = 200;
const json = (v: unknown, durum = 200) => new Response(JSON.stringify(v), { status: durum });
const gonderildi = (etiketSayisi = 1, ek: object = {}) => json({ baskiId: 77, sonuc: 'gonderildi', ileti: null, etiketSayisi, ...ek });
interface Post { yol: string; govde: Record<string, unknown>; kimlik: string | null }
type Listeler = Partial<Record<SecilebilirTur, SecimKaydi[]>>;

function kur({ listeler = { raf: raflar(24), konum: YERLER }, islemler = HEPSI, bul = {}, dar = false, etiket = {}, geciken = '', onizlemeHatasi = Infinity, olcu = [100, 100], bas = () => gonderildi() }: {
  listeler?: Listeler; islemler?: string[]; bul?: Record<string, BulCevabi>; dar?: boolean; etiket?: Record<number, number>; geciken?: string; onizlemeHatasi?: number; olcu?: [number, number]; bas?: (n: number, govde: Record<string, unknown>) => Response | Promise<Response>;
} = {}) {
  const postlar: Post[] = [];
  const cikti: string[] = [];
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: dar && q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
    const url = new URL(String(a), 'http://x');
    const yol = url.pathname.replace(/^\/api/, '');
    const p = url.searchParams;
    if (i?.method === 'POST') {
      const govde = JSON.parse(String(i.body)) as Record<string, unknown>;
      postlar.push({ yol, govde, kimlik: new Headers(i.headers).get('istek-kimligi') });
      if (yol.endsWith('/cikmadi')) return json({ baskiId: 77, dusum: 'cikmadi', kayitSayisi: 1 });
      return bas(postlar.filter((x) => x.yol.includes('/sablonlar/')).length, govde);
    }
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Örnek Kişi', islemler } });
    if (yol === '/etiket-merkezi/bekleyenler') return json({ gun: 30, bekleyenler: [] });
    if (yol === '/etiket-merkezi/baskilar') return json({ baskilar: [] });
    if (yol === '/etiket-merkezi/yazicilar') return json({ yazicilar: [{ id: 1, ad: 'ORN Depo', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: null, sade: false, aktif: true, surum: 1 }], dogrudanBaski: { acik: true, neden: null }, usbBaski: false });
    if (yol === '/etiket-merkezi/bul') return json(bul[p.get('q') ?? ''] ?? { kayitlar: [], neden: null });
    if (yol === '/etiket-merkezi/kayitlar') {
      if (geciken !== '' && [p.get('grup'), p.get('tur')].includes(geciken)) return new Promise<Response>(() => undefined);
      const hepsi = listeler[p.get('tur') as SecilebilirTur] ?? [];
      const uyan = hepsi.filter((k) => k.baslik.includes(p.get('q') ?? '') && (!p.get('grup') || k.grup === p.get('grup')) && (p.get('basilmamis') !== 'true' || k.basim === null));
      return json({ satirlar: uyan.slice(0, SINIR), toplam: uyan.length, gruplar: [...new Set(hepsi.map((k) => k.grup!))] } satisfies SecimListesiCevabi);
    }
    const m = /\/sablonlar\/([^/]+)\/kayit-cikti$/.exec(yol);
    if (m) {
      cikti.push(p.get('id')!);
      if (cikti.length >= onizlemeHatasi) return json({ kod: 'BEKLENMEYEN', mesaj: 'Önizleme alınamadı.' }, 500);
      const c: KayitCiktiCevabi = {
        sablon: { anahtar: m[1]!, ad: m[1]!, genislik: olcu[0], yukseklik: olcu[1] }, dil: 'zpl', dpi: 203, adet: 1, dosyaAdi: 'x', komut: '', onizleme: [], ozelOlcu: null,
        kayitlar: p.get('id')!.split(',').map(Number).flatMap((id) => Array.from({ length: Number(p.get('koliSayisi') ?? etiket[id] ?? 1) }, () => ({ id, baslik: `NO-${String(id)}` }))),
        eksikler: p.get('id')!.split(',').map(Number).filter((id) => etiket[id] === 0),
      };
      return json(c);
    }
    return json({ kod: 'BULUNAMADI', mesaj: yol }, 404);
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/etiket-merkezi?liste=sec']}><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { postlar, cikti };
}
const acikDugme = async (ad: string | RegExp) => { const d = await screen.findByRole('button', { name: ad }); await waitFor(() => expect((d as HTMLButtonElement).disabled).toBe(false)); return d; };
const tikla = async (ad: string | RegExp) => fireEvent.click(await acikDugme(ad));
// Rol araması 200 satırlık listede saniyeler sürer; satır numarasından bulunur.
const kutu = async (no: string) => (await screen.findByText(no, { selector: 'label strong' })).closest('label')!.querySelector('input')!;
const isaretle = async (...nolar: string[]) => { for (const no of nolar) fireEvent.click(await kutu(no)); };
const ara = async (q: string) => fireEvent.change(await screen.findByRole('searchbox', { name: 'Etiket bul' }), { target: { value: q } });
const grupSec = async (ad: string, deger: string) => fireEvent.change(await screen.findByLabelText(ad), { target: { value: deger } });
const basildi = (p: Post[]) => p.filter((x) => x.yol.includes('/sablonlar/'));
const idler = (p: Post | undefined) => (p?.govde['kayit'] as { idler: number[] }).idler;
const sira = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

beforeEach(() => { for (const o of ['100x100', '100x50', '50x25'] as const) olcuYazicisiKaydet(o, { yaziciId: 1, yaziciAd: 'ORN Depo', baglanti: 'ag' }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Seçerek bas: seçme', () => {
  it('sayfa Basılacaklar ile açılır, sekme listeyi açar; sekiz tür vardır', async () => {
    kur();
    expect((await screen.findByRole('tab', { name: 'Seçerek bas' })).getAttribute('aria-selected')).toBe('true');
    const turler = within(await screen.findByRole('group', { name: 'Etiket türü' })).getAllByRole('button');
    expect(turler.map((d) => d.textContent)).toEqual(['Raf', 'Yer', 'Makine yeri', 'Malzeme kodu', 'Depodaki malzeme', 'Üretim lotu', 'Hatalı parça', 'Sevk kolisi']);
    fireEvent.click(screen.getByRole('tab', { name: /^Basılacaklar/ }));
    expect(await screen.findByText('Bekleyen etiket yok.')).toBeTruthy();
  });

  it('seçilen 2 raf tek baskıda gider; başarıda yalnız basılanların işareti kalkar', async () => {
    const { postlar } = kur({ bas: () => gonderildi(2) });
    await isaretle('R-005', 'R-002');
    await tikla('Bas · 2 etiket');
    expect(await screen.findByText(/2 etiket ORN Depo yazıcısına gönderildi/)).toBeTruthy();
    expect(basildi(postlar)).toHaveLength(1);
    expect(basildi(postlar)[0]?.govde).toMatchObject({ adet: 1, azOnceSor: true, kayit: { tur: 'raf', idler: [2, 5] } });
    await waitFor(async () => expect((await kutu('R-002')).checked).toBe(false));
    expect(screen.getByText('Listeden kayıt işaretleyin.')).toBeTruthy();
  });

  it('süzgeç değişince seçilenler durur; görünmeyen sayısı yazılır', async () => {
    const { postlar } = kur();
    await tikla('Hepsini seç (24)');
    fireEvent.click(await screen.findByLabelText('Yalnız hiç basılmayanlar'));
    expect((await screen.findByText(/kayıt bu listede görünmüyor/)).textContent).toBe('21 kayıt · 24 seçili, 3 kayıt bu listede görünmüyor');
    await tikla('Bas · 24 etiket');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bas · 24 etiket' }));
    await waitFor(() => expect(idler(basildi(postlar)[0])).toEqual(sira(24)));
  });

  it('süzgeç yüklenirken ekranda duran eski listeden "Hepsini seç" kapalıdır', async () => {
    kur({ geciken: 'ORN Talaşlı' });
    await acikDugme('Hepsini seç (24)');
    await grupSec('Bölüm', 'ORN Talaşlı');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Hepsini seç (24)' }) as HTMLButtonElement).disabled).toBe(true));
  });

  it('200 kayıttan çoğunda toplam görünür; önceden seçilenle birlikte 200\'de durur', async () => {
    kur({ listeler: { raf: raflar(230) } });
    expect(await screen.findByText(/230 kayıttan ilk 200/)).toBeTruthy();
    await ara('R-22');
    await isaretle('R-225');
    await ara('');
    await tikla('İlk 200 kaydı seç');
    expect(await screen.findByText('200 seçili')).toBeTruthy();
    expect(await acikDugme('Bas · 200 etiket')).toBeTruthy();
  });

  it('seçim doluyken 201. kayıt işaretlenmez ve nedeni yazılır', async () => {
    kur({ listeler: { raf: raflar(230) } });
    await tikla('İlk 200 kaydı seç');
    await ara('R-21');
    await isaretle('R-211');
    expect(await screen.findByText('Bir seferde en çok 200 kayıt basılır.')).toBeTruthy();
    expect((await kutu('R-211')).checked).toBe(false);
    expect(screen.getByText('200 seçili')).toBeTruthy();
  });

  it('tür değişip dönünce seçim durur, adet 1\'e döner', async () => {
    kur();
    await isaretle('R-001', 'R-004');
    fireEvent.click(await screen.findByRole('button', { name: 'Her birinden artır' }));
    await acikDugme('Bas · 4 etiket');
    await tikla('Yer');
    expect((await kutu('Y-01')).checked).toBe(false);
    await tikla('Raf 2 seçili');
    expect((await kutu('R-004')).checked).toBe(true);
    expect((screen.getByLabelText('Her birinden') as HTMLInputElement).value).toBe('1');
  });

  it('tür değişirken yeni liste gelmeden eski türün kayıtları görünmez', async () => {
    kur({ geciken: 'konum' });
    await kutu('R-001');
    await tikla('Yer');
    expect(screen.getByRole('button', { name: 'Yer' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('R-001')).toBeNull();
    expect(screen.queryAllByRole('listitem')).toEqual([]);
  });

  it('tür değişince önceki türün grup süzgeci taşınmaz', async () => {
    kur();
    await grupSec('Bölüm', 'ORN Talaşlı');
    await waitFor(() => expect(screen.queryByText('R-001')).toBeNull());
    await tikla('Yer');
    expect(await kutu('Y-01')).toBeTruthy();
  });

  it('"Seçimi temizle" yalnız açık türün işaretlerini kaldırır', async () => {
    kur();
    await isaretle('R-001', 'R-004');
    await tikla('Yer');
    await isaretle('Y-01');
    await tikla('Seçimi temizle');
    expect((await kutu('Y-01')).checked).toBe(false);
    await tikla('Raf 2 seçili');
    expect((await kutu('R-004')).checked).toBe(true);
  });

  it('kayıt yoksa ile süzgece uyan yoksa ayrı yazılır', async () => {
    kur({ listeler: { raf: [], konum: YERLER } });
    expect(await screen.findByText('Kullanımda raf yok.')).toBeTruthy();
    await tikla('Yer');
    await ara('YOK');
    expect(await screen.findByText('Süzgece uyan kayıt yok.')).toBeTruthy();
  });

  it('art arda işaretlenince önizleme her işaret için istenmez', async () => {
    const { cikti } = kur();
    await isaretle('R-001');
    await acikDugme('Bas · 1 etiket');
    await isaretle('R-002', 'R-003', 'R-004', 'R-005');
    await acikDugme('Bas · 5 etiket');
    expect(cikti).toEqual(['1', '1,2,3,4,5']);
  });

  it('seçim değişince yeni önizleme gelmeden Bas kapalıdır', async () => {
    kur();
    await isaretle('R-001');
    await acikDugme('Bas · 1 etiket');
    await isaretle('R-002');
    expect((screen.getByRole('button', { name: /^Bas ·/ }) as HTMLButtonElement).disabled).toBe(true);
    await acikDugme('Bas · 2 etiket');
  });

  it('önizleme yenilenirken hata verirse eldeki eski önizlemeyle basılmaz', async () => {
    kur({ onizlemeHatasi: 3 });
    await isaretle('R-001');
    await acikDugme('Bas · 1 etiket');
    await isaretle('R-002');
    await acikDugme('Bas · 2 etiket');
    await isaretle('R-002');
    expect(await screen.findByText(/Önizleme alınamadı/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Bas( ·|$)/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Seçerek bas: sayı ve adet', () => {
  it('20 etiket sorulmadan basılır, 21 sorulur', async () => {
    const { postlar } = kur({ listeler: { raf: raflar(20) } });
    await tikla('Hepsini seç (20)');
    await tikla('Bas · 20 etiket');
    await waitFor(() => expect(basildi(postlar)).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    const iki = kur({ listeler: { raf: raflar(21) } });
    await tikla('Hepsini seç (21)');
    await tikla('Bas · 21 etiket');
    expect(await screen.findByRole('dialog', { name: '21 etiket basılsın mı?' })).toBeTruthy();
    expect(basildi(iki.postlar)).toEqual([]);
  });

  it('sorudan vazgeçilince istek gitmez, seçim durur; soru türü, yazıcıyı ve önce basılanı söyler', async () => {
    const { postlar } = kur();
    await tikla('Hepsini seç (24)');
    fireEvent.click(await screen.findByRole('button', { name: 'Her birinden artır' }));
    await tikla('Bas · 48 etiket');
    const p = await screen.findByRole('dialog', { name: '48 etiket basılsın mı?' });
    expect(p.textContent).toContain('Raf: 24 kayıt, her birinden 2.');
    expect(p.textContent).toContain('Yazıcı: ORN Depo');
    expect(p.textContent).toContain('3 kaydın etiketi daha önce basılmış');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(postlar).toEqual([]);
    expect(screen.getByText('24 seçili')).toBeTruthy();
  });

  it('soru ve düğme kayıt değil etiket sayar: üç yerde duran lot üç etikettir', async () => {
    const lotlar = [kayit(1, 'LT-1'), ...Array.from({ length: 9 }, (_, i) => kayit(i + 2, `LT-${String(i + 2)}`))];
    const { postlar } = kur({ listeler: { lot: lotlar }, etiket: Object.fromEntries(lotlar.map((k) => [k.id, 3])) });
    await tikla('Depodaki malzeme');
    await tikla('Hepsini seç (10)');
    await tikla('Bas · 30 etiket');
    const p = await screen.findByRole('dialog', { name: '30 etiket basılsın mı?' });
    expect(p.textContent).toContain('her yer için ayrı etiket');
    fireEvent.click(within(p).getByRole('button', { name: 'Bas · 30 etiket' }));
    await waitFor(() => expect(idler(basildi(postlar)[0])).toEqual(sira(10)));
  });

  it('500 etiketi yalnız etiket sayısı aşsa da Bas kapanır ve nedeni yazılır', async () => {
    kur({ listeler: { raf: raflar(200) }, etiket: { 1: 2 } });
    await tikla('Hepsini seç (200)');
    await acikDugme('Bas · 201 etiket');
    fireEvent.change(screen.getByLabelText('Her birinden'), { target: { value: '3' } });
    expect((await screen.findByText(/en çok 500 etiket basılır/)).textContent).toContain('adedi ya da seçimi azaltın');
    expect((screen.getByRole('button', { name: 'Bas · 603 etiket' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each(['', '0', '1,5', '501', 'on'])('adet "%s" iken Bas kapalıdır ve nedeni yazılır', async (yazi) => {
    kur();
    await isaretle('R-001');
    await acikDugme('Bas · 1 etiket');
    fireEvent.change(screen.getByLabelText('Adet'), { target: { value: yazi } });
    expect(await screen.findByText('1 ile 500 arası tam sayı yazın.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Bas' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Seçerek bas: A4 kâğıt', () => {
  const a4 = () => olcuYazicisiKaydet('100x100', { yaziciId: null, yaziciAd: 'Bu bilgisayar', baglanti: 'tarayici', kagit: 'a4' });

  it('yazıcı satırı ve soru A4 der; sayfa sayısı etiketten hesaplanır', async () => {
    a4();
    kur();
    await tikla('Hepsini seç (24)');
    expect(await screen.findByText('A4 kâğıt, 6 sayfa; sayfaya en çok 4 etiket.')).toBeTruthy();
    expect(screen.getByText('100x100 · A4 kâğıt')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Her birinden artır' }));
    await tikla('Bas · 48 etiket');
    expect((await screen.findByRole('dialog', { name: '48 etiket basılsın mı?' })).textContent).toContain('etiket 100x100 mm, A4 kâğıt, 12 sayfa.');
  });

  it('sayfa sayısı tasarımın değiştirilmiş ölçüsünden gelir', async () => {
    a4();
    kur({ olcu: [100, 60] });
    await tikla('Hepsini seç (24)');
    expect(await screen.findByText('A4 kâğıt, 3 sayfa; sayfaya en çok 8 etiket.')).toBeTruthy();
  });

  it('etiket A4 kâğıda sığmıyorsa Bas kapanır ve nedeni yazılır', async () => {
    a4();
    kur({ olcu: [100, 295] });
    await isaretle('R-001');
    expect((await screen.findByText(/A4 kâğıda sığmıyor/)).textContent).toContain('etiket rulosunu seçin');
    expect((screen.getByRole('button', { name: 'Bas · 1 etiket' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Seçerek bas: sonuç', () => {
  it('işaretleme sırası isteği değiştirmez; bilinmeyen sonuçtan sonra aynı seçim aynı kimlikle gider', async () => {
    const { postlar } = kur({ bas: (n) => (n === 1 ? Promise.reject(new TypeError('ağ')) : gonderildi(2)) });
    await isaretle('R-009', 'R-001');
    await tikla('Bas · 2 etiket');
    await screen.findByText(/çıktı mı bilinmiyor/);
    await isaretle('R-001', 'R-009');
    await isaretle('R-001', 'R-009');
    await tikla('Bas · 2 etiket');
    await waitFor(() => expect(basildi(postlar)).toHaveLength(2));
    expect(idler(basildi(postlar)[1])).toEqual([1, 9]);
    expect(basildi(postlar)[1]).toEqual(basildi(postlar)[0]);
  });

  it('sonuç bilinmiyorken yeni seçim ve tür değişimi uyarıyı kaldırmaz', async () => {
    kur({ bas: () => Promise.reject(new TypeError('ağ')) });
    await isaretle('R-001');
    await tikla('Bas · 1 etiket');
    await screen.findByText(/çıktı mı bilinmiyor/);
    await isaretle('R-001');
    await screen.findByText('Listeden kayıt işaretleyin.');
    await isaretle('R-003');
    await acikDugme('Bas · 1 etiket');
    expect(screen.getByText(/çıktı mı bilinmiyor/)).toBeTruthy();
    await tikla('Yer');
    await kutu('Y-01');
    expect(screen.getByText(/çıktı mı bilinmiyor/)).toBeTruthy();
  });

  it('yazıcı hata verirse seçim durur, nedeni yazılır', async () => {
    kur({ bas: () => json({ baskiId: 77, sonuc: 'hata', ileti: 'Yazıcı kapalı.' }) });
    await isaretle('R-001', 'R-002');
    await tikla('Bas · 2 etiket');
    expect((await screen.findByRole('alert')).textContent).toContain('Yazıcı kapalı. Hiçbiri basılmış sayılmadı');
    expect((await kutu('R-002')).checked).toBe(true);
  });

  it('kapatılan raf numarasıyla yazılır, ötekiler basılır', async () => {
    kur({ bas: () => gonderildi(1, { basilmayanlar: [{ id: 2, baslik: null, neden: 'bulunamadı' }] }) });
    await isaretle('R-001', 'R-002');
    await tikla('Bas · 2 etiket');
    expect(await screen.findByText('Basılmadı: R-002 bulunamadı ya da kapatıldı.')).toBeTruthy();
  });

  it('seçilenlerin hiçbiri kalmadıysa Bas kapalıdır, nedeni yazılır', async () => {
    kur({ etiket: { 1: 0 } });
    await isaretle('R-001');
    expect(await screen.findByText('1 kayıt bulunamadı')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Bas · 0 etiket' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('yazıcı seçili değilse yazıcı sorulur, seçim durur', async () => {
    localStorage.clear();
    const { postlar } = kur();
    await isaretle('R-001');
    await tikla('Bas · 1 etiket');
    expect(await screen.findByRole('dialog', { name: 'Bu cihazın yazıcısı' })).toBeTruthy();
    expect(postlar).toEqual([]);
    expect((await kutu('R-001')).checked).toBe(true);
  });

  const azOnce = (l: number[]) => json({ kod: 'ONAY_GEREKLI', mesaj: 'Az önce basıldı.', ayrinti: { azOnce: l.map((id) => ({ id, baslik: `R-00${String(id)}`, zaman: '2026-12-23T08:05:00.000Z', kisi: 'Örnek Depocu', yazici: 'ORN Usta' })) } }, 409);
  it('az önce basılanlar atlanır, kalan basılır; hiç kalmazsa söylenir ve baskı gitmez', async () => {
    const { postlar } = kur({ bas: (n) => (n === 1 ? azOnce([1]) : n === 2 ? gonderildi(1) : azOnce([3, 4])) });
    await isaretle('R-001', 'R-002');
    await tikla('Bas · 2 etiket');
    await tikla('Bunu atla, ötekileri bas');
    await screen.findByText(/1 etiket ORN Depo/);
    expect(basildi(postlar).map(idler)).toEqual([[1, 2], [2]]);
    await waitFor(async () => expect((await kutu('R-001')).checked).toBe(true));
    await isaretle('R-001', 'R-003', 'R-004');
    await tikla('Bas · 2 etiket');
    const p = await screen.findByRole('dialog', { name: 'Bu etiketler az önce basıldı' });
    fireEvent.click(within(p).getAllByRole('button').find((d) => /atla|düşür|Basma/i.test(d.textContent ?? ''))!);
    expect(await screen.findByText('Hiçbiri basılmadı; seçilenlerin hepsi az önce basılmıştı.')).toBeTruthy();
    expect(basildi(postlar)).toHaveLength(3);
  });

  it('"Çıkmadı" bütün baskıyı geri alır; ekran bunu önceden yazar', async () => {
    const { postlar } = kur({ bas: () => gonderildi(2) });
    await isaretle('R-001', 'R-002');
    await tikla('Bas · 2 etiket');
    expect(await screen.findByText(/Çıkmadı derseniz 2 kaydın hepsi basılmamış sayılır\./)).toBeTruthy();
    await tikla('Çıkmadı');
    await waitFor(() => expect(postlar.at(-1)?.yol).toBe('/etiket-merkezi/baskilar/77/cikmadi'));
    expect(await screen.findByText(/kayıtlar bu basımda basılmamış sayılır/)).toBeTruthy();
  });
});

describe('Seçerek bas: okutma', () => {
  const bulunan = (tur: BulCevabi['kayitlar'][number]['tur'], id: number, baslik: string): BulCevabi => ({ kayitlar: [{ tur, id, baslik, ayrinti: 'ORN', basim: null }], neden: null });
  const BUL: Record<string, BulCevabi> = {
    'CM1/RAF/7': bulunan('raf', 7, 'R-007'), 'LOC:Y-02': bulunan('konum', 502, 'Y-02'), 'RAF:R-099': bulunan('raf', 99, 'R-099'),
    'CM1/TS/11': bulunan('teslim', 11, 'TS-000011'), 'LOT:YOK': { kayitlar: [], neden: 'Bu lot iptal edilmiş.' },
  };

  it('okutulan kod listeyi süzmez, kaydı işaretler', async () => {
    kur({ bul: BUL });
    await kutu('R-001');
    await ara('CM1/RAF/7');
    await waitFor(async () => expect((await kutu('R-007')).checked).toBe(true));
    expect(((await screen.findByRole('searchbox', { name: 'Etiket bul' })) as HTMLInputElement).value).toBe('');
    expect((await kutu('R-001')).checked).toBe(false);
  });

  it('başka türün etiketi okutulunca liste o türe geçer, önceki seçim durur', async () => {
    kur({ bul: BUL });
    await isaretle('R-003');
    await ara('LOC:Y-02');
    await waitFor(async () => expect((await kutu('Y-02')).checked).toBe(true));
    await tikla('Raf 1 seçili');
    expect((await kutu('R-003')).checked).toBe(true);
  });

  it('"Yalnız hiç basılmayanlar" açıkken basılmış kayıt okutulunca süzgeç kalkar, kayıt işaretli görünür', async () => {
    kur({ bul: { 'CM1/RAF/1': bulunan('raf', 1, 'R-001') } });
    fireEvent.click(await screen.findByLabelText('Yalnız hiç basılmayanlar'));
    await waitFor(() => expect(screen.queryByText('R-001')).toBeNull());
    await ara('CM1/RAF/1');
    await waitFor(async () => expect((await kutu('R-001')).checked).toBe(true));
    expect((screen.getByLabelText('Yalnız hiç basılmayanlar') as HTMLInputElement).checked).toBe(false);
  });

  it.each([
    ['RAF:R-099', 'R-099 işaretlenmedi: kapatılmış ya da stoğu bitmiş.'],
    ['CM1/TS/11', 'TS-000011 seçerek basılmaz; Basılacaklar sekmesinde aratın.'],
    ['LOT:YOK', 'LOT:YOK: Bu lot iptal edilmiş.'],
  ])('%s işaretlenmez, nedeni yazılır', async (kod, neden) => {
    kur({ bul: BUL });
    await isaretle('R-001');
    await ara(kod);
    expect(await screen.findByText(neden)).toBeTruthy();
    expect(screen.getByText('1 seçili')).toBeTruthy();
  });

  it('seçim doluyken okutulan işaretlenmez, nedeni yazılır', async () => {
    kur({ listeler: { raf: raflar(230) }, bul: { 'RAF:R-225': bulunan('raf', 225, 'R-225') } });
    await tikla('İlk 200 kaydı seç');
    await ara('RAF:R-225');
    expect(await screen.findByText('R-225 işaretlenmedi: bir seferde en çok 200 kayıt basılır.')).toBeTruthy();
    expect(screen.getByText('200 seçili')).toBeTruthy();
  });
});

describe('Seçerek bas: üretim lotu, hatalı parça, koli', () => {
  const LOTLAR = [
    kayit(1, 'UL-1'), kayit(2, 'UL-1-H1', { engel: 'UL-1-H1 hatalı parça; hatalı parça etiketini basın.' }),
    kayit(3, 'UL-3'), kayit(4, 'UL-4', { engel: 'UL-4 için stok yok; adet bilinmiyor.' })];
  const KOLILER = [kayit(61, 'ORN Müşteri A UE-1', { grup: 'ORN Müşteri A', ayrinti: 'ORN-P1 · 01.01.2027' }), kayit(62, 'ORN Müşteri B UE-2', { grup: 'ORN Müşteri B', ayrinti: 'ORN-P2 · 02.01.2027' })];
  const okunan = (...k: [BulCevabi['kayitlar'][number]['tur'], number, string][]): BulCevabi => ({ kayitlar: k.map(([tur, id, baslik]) => ({ tur, id, baslik, ayrinti: 'ORN', basim: null })), neden: null });

  it('basılamayan lot işaretlenemez, nedeni satırda yazar; topluca seçince atlanır', async () => {
    const { postlar } = kur({ listeler: { 'malzeme-karti': LOTLAR }, bas: () => gonderildi(2) });
    await tikla('Üretim lotu');
    expect((await kutu('UL-1-H1')).disabled).toBe(true);
    expect(screen.getByText('UL-4 için stok yok; adet bilinmiyor.')).toBeTruthy();
    await tikla('Basılabilenleri seç (2)');
    expect((await kutu('UL-4')).checked).toBe(false);
    await tikla('Bas · 2 etiket');
    await waitFor(() => expect(basildi(postlar)[0]?.govde).toMatchObject({ kayit: { tur: 'malzeme-karti', idler: [1, 3] } }));
  });

  it('okutulan basılamayan lot işaretlenmez, nedeni yazılır', async () => {
    kur({ listeler: { 'malzeme-karti': LOTLAR }, bul: { 'LOT:UL-4': okunan(['malzeme-karti', 4, 'UL-4']) } });
    await tikla('Üretim lotu');
    await isaretle('UL-1');
    await ara('LOT:UL-4');
    expect(await screen.findByText('İşaretlenmedi: UL-4 için stok yok; adet bilinmiyor.')).toBeTruthy();
    expect(screen.getByText('1 seçili')).toBeTruthy();
  });

  it('listede olmayan lot okutulunca emri görememe nedeni de yazılır', async () => {
    kur({ listeler: { raf: raflar(3), 'malzeme-karti': LOTLAR }, bul: { 'LOT:UL-9': okunan(['malzeme-karti', 9, 'UL-9']) } });
    await kutu('R-001');
    await ara('LOT:UL-9');
    expect(await screen.findByText('UL-9 işaretlenmedi: kapatılmış ya da emri görme yetkiniz yok.')).toBeTruthy();
  });

  it('okutulan kod birden çok kayda uyarsa hiçbiri işaretlenmez, tür açılır ve söylenir', async () => {
    kur({ listeler: { raf: raflar(3), 'malzeme-karti': LOTLAR }, bul: { 'EMR:UE-1': okunan(['malzeme-karti', 1, 'UL-1'], ['malzeme-karti', 3, 'UL-3']) } });
    await kutu('R-001');
    await ara('EMR:UE-1');
    expect(await screen.findByText('EMR:UE-1: 2 kayıt uyuyor, listeden işaretleyin.')).toBeTruthy();
    expect((await kutu('UL-1')).checked).toBe(false);
  });

  it.each([
    ['lotlar', [['malzeme-karti', 1, 'UL-1', 'Üretim etiketi · ORN-P1 · ORN-26-001'], ['malzeme-karti', 3, 'UL-3', 'Üretim etiketi · ORN-P1 · ORN-26-001']]],
    ['lot ile hatalı parça', [['malzeme-karti', 1, 'UL-1', 'Üretim etiketi · ORN-P1 · ORN-26-001'], ['hatali-parca', 7, 'ORN-26-001 OP 10', '1 adet · Ölçü']]],
  ] as const)('birden çok uyan %s emir numarasıyla süzülür', async (_ad, uyan) => {
    kur({ listeler: { raf: raflar(3), 'malzeme-karti': LOTLAR }, bul: { 'EMR:UE-1': { kayitlar: uyan.map(([tur, id, baslik, ayrinti]) => ({ tur, id, baslik, ayrinti, basim: null })), neden: null } } });
    await kutu('R-001');
    await ara('EMR:UE-1');
    await waitFor(() => expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('ORN-26-001'));
  });

  it('koli tek tek basılır: işaret kutusu yok, koli sayısı sorulur, her koli ayrı etikettir', async () => {
    const { postlar } = kur({ listeler: { 'sevk-koli': KOLILER }, bas: () => gonderildi(3) });
    await tikla('Sevk kolisi');
    await acikDugme('ORN Müşteri A UE-1 · ORN-P1 · 01.01.2027 koli gir');
    expect(screen.queryByRole('button', { name: /seç \(/ })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Sevk kolisi' })).queryAllByRole('checkbox')).toEqual([]);
    await tikla('ORN Müşteri A UE-1 · ORN-P1 · 01.01.2027 koli gir');
    fireEvent.change(await screen.findByLabelText('Koli sayısı'), { target: { value: '9' } });
    // Başka kaleme geçilince önceki kalemin koli sayısı taşınmaz.
    await tikla('ORN Müşteri B UE-2 · ORN-P2 · 02.01.2027 koli gir');
    expect((screen.getByLabelText('Koli sayısı') as HTMLInputElement).value).toBe('1');
    fireEvent.change(screen.getByLabelText('Koli sayısı'), { target: { value: '3' } });
    await tikla('Bas · 3 etiket');
    await waitFor(() => expect(basildi(postlar)[0]?.govde).toMatchObject({ adet: 1, kayit: { tur: 'sevk-koli', idler: [62], koli: { sayi: 3 } } }));
    expect(await screen.findByText('Listeden Koli gir deyin.')).toBeTruthy();
  });

  it('20 koliden çoğunda sorulur; soru kaydı değil koliyi sayar', async () => {
    kur({ listeler: { 'sevk-koli': KOLILER } });
    await tikla('Sevk kolisi');
    await tikla('ORN Müşteri A UE-1 · ORN-P1 · 01.01.2027 koli gir');
    fireEvent.change(await screen.findByLabelText('Koli sayısı'), { target: { value: '25' } });
    await tikla('Bas · 25 etiket');
    expect((await screen.findByRole('dialog', { name: '25 etiket basılsın mı?' })).textContent).toContain('Sevk kolisi: 25 koli, her birine 1 etiket.');
  });

  it('okutulan koli doğrudan koli sayısını sorar', async () => {
    kur({ listeler: { 'sevk-koli': KOLILER }, bul: { 'CM1/UE/1/KOL/61': okunan(['sevk-koli', 61, 'ORN Müşteri A · ORN-IRS-1']) } });
    await ara('CM1/UE/1/KOL/61');
    expect(await screen.findByLabelText('Koli sayısı')).toBeTruthy();
  });

  it('dar ekranda koli penceresi kapanınca seçim boşalır', async () => {
    kur({ listeler: { 'sevk-koli': KOLILER }, dar: true });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Etiket türü' }), { target: { value: 'sevk-koli' } });
    await tikla('ORN Müşteri A UE-1 · ORN-P1 · 01.01.2027 koli gir');
    const p = await screen.findByRole('dialog', { name: 'Koli etiketi' });
    fireEvent.click(within(p).getAllByRole('button', { name: /kapat/i })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/seçili/)).toBeNull();
    expect(document.querySelector('[data-secili]')).toBeNull();
  });

  it('sevkiyatı göremeyene Sevk kolisi türü çizilmez, okuttuğu koli listeye gelmez', async () => {
    localStorage.setItem('coremes.etiket-merkezi.secim-turu', 'sevk-koli');
    kur({ islemler: HEPSI.filter((i) => i !== 'sevkiyat.oku'), bul: { 'CM1/UE/1/KOL/61': okunan(['sevk-koli', 61, 'ORN koli']) } });
    expect(await kutu('R-001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sevk kolisi' })).toBeNull();
    await ara('CM1/UE/1/KOL/61');
    expect(await screen.findByText('ORN koli seçerek basılmaz; Basılacaklar sekmesinde aratın.')).toBeTruthy();
  });
});

describe('Seçerek bas: yetki ve dar ekran', () => {
  it('yalnız okuyan listeyi ve önizlemeyi görür, Bas görmez', async () => {
    kur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    await isaretle('R-001');
    expect(await screen.findByRole('img', { name: /önizleme$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Bas/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Hepsini seç/ })).toBeNull();
  });

  it('telefonda tür listeden seçilir, basım alttaki çubuktan açılan pencerededir', async () => {
    const { postlar } = kur({ dar: true });
    expect(await screen.findByRole('combobox', { name: 'Etiket türü' })).toBeTruthy();
    await isaretle('R-001', 'R-002');
    await tikla('Etiket bas');
    const p = await screen.findByRole('dialog', { name: 'Seçilen etiketler' });
    expect(within(p).getByRole('button', { name: 'Yazıcı değiştir' })).toBeTruthy();
    fireEvent.click(await within(p).findByRole('button', { name: 'Bas · 2 etiket' }));
    await waitFor(() => expect(idler(basildi(postlar)[0])).toEqual([1, 2]));
  });

  it('seçilen tür cihazda hatırlanır; depolama kapalıysa Raf ile açılır', async () => {
    kur();
    await tikla('Yer');
    cleanup();
    kur();
    expect(await kutu('Y-01')).toBeTruthy();
    cleanup();
    const oku = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => { if (k.endsWith('secim-turu')) throw new Error('kapalı'); return null; });
    kur();
    expect(await kutu('R-001')).toBeTruthy();
    oku.mockRestore();
  });
});
