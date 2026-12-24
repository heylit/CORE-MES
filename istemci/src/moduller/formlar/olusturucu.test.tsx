import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { Oge, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AyrilmaKorumasi, SayfaGezinmesi, kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { rotalar } from './rotalar.tsx';
import { farkOzeti } from './gorunum.ts';

// Yetki testte verilir (asıl denetim sunucudadır); boş kâğıt PDF'i yazı tipi yüklemeden sahte baytla döner.
const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
const pdfCagrilari = vi.hoisted(() => [] as unknown[]);
vi.mock('./form-pdf.ts', async (asil) => ({
  ...await asil<object>(),
  sablonPdf: async (kagit: unknown) => { pdfCagrilari.push(kagit); return new Uint8Array([37, 80, 68, 70]); },
}));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 1, surum: 1 }, { id: 2, kod: 'İKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 0, surum: 3 },
] };
const TASARIM = {
  id: 3,
  bilgi: { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [2], herkesGorur: false, gorenRoller: [] },
  durum: 'yayinda',
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: true },
  ] },
  revizyonlar: [{ id: 9, revNo: '03', revTarihi: '2026-09-12', yayinlayan: 'ORN-Yönetici', zaman: '2026-09-12T08:00:00Z', ozet: 'ORN-Ölçüm tablosu eklendi' }],
  surum: 4,
} satisfies SablonTasarimCevabi;
const TASLAK = { ...TASARIM, durum: 'taslak', revizyonlar: [] } satisfies SablonTasarimCevabi;
const LISTE = { sablonlar: [
  { id: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', guncelleme: null, surum: 4 },
  { id: 4, kod: 'ORN-FR-022', ad: 'ORN-Taslak form', kategori: 'Kalite', kategoriId: 1, durum: 'taslak', yon: 'dikey', revNo: null, revTarihi: null, guncelleme: null, surum: 1 },
] };
const TEMEL = { sablonlar: [{ anahtar: 'takip', ad: 'Takip çizelgesi', aciklama: 'Yatay', yon: 'yatay', icerik: { ogeler: [{ anahtar: 'tarih', baslik: 'Tarih', ipucu: null, tur: 'alan', tip: 'tarih', zorunlu: false, birim: null, secenekler: [] }] } }] };
const REV_9 = { sablonId: 3, surumId: 9, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', icerik: { ogeler: [TASARIM.icerik.ogeler[0]], gizlilik: 'hizmete-ozel' } };

const Adres = () => { const y = useLocation(); const git = useNavigate(); return <><output data-testid="adres">{`${y.pathname}${y.search}`}</output><Link to="/stok">Stok</Link><button type="button" onClick={() => { void git(-1); }}>tarayıcı geri</button></>; };
const adres = () => screen.getByTestId('adres').textContent;
function ac(yol: string, once = '/formlar') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[once, yol]}>
      <Adres />
      <Routes>{rotalar.filter((r) => /yeni|tasarim/.test(r.yol)).map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}<Route path="*" element={null} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return istemci;
}

interface Istek { yol: string; govde: Record<string, unknown>; kimlik: string | undefined }
// Durumu olan küçük sunucu: ekleme ve kaydetme sürümü artırır, eski sürüm 409 alır. bozuk işlevi bir isteği düşürebilir.
function sunucu(ilk: SablonTasarimCevabi | null, bozuk: (yol: string) => Response | 'kopuk' | null = () => null) {
  const istekler: Istek[] = [];
  const s = { form: ilk, istekler, yaz: (sonuc: string) => istekler.filter((x) => x.yol.endsWith(sonuc)) };
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek?: RequestInit) => {
    const yol = tam.replace('/api', '');
    if (secenek?.method === 'POST') {
      const govde = JSON.parse(String(secenek.body)) as Record<string, unknown>;
      istekler.push({ yol, govde, kimlik: (secenek.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI] });
      const b = bozuk(yol);
      if (b === 'kopuk') throw new TypeError('ORN-ağ koptu');
      if (b !== null) return b;
      if (yol === '/formlar/tasarim/ekle') {
        const bilgi = govde['bilgi'] as SablonTasarimCevabi['bilgi'];
        s.form ??= { ...TASLAK, id: 9, surum: 1, bilgi: { ...bilgi, kod: bilgi.kod === '' ? 'ORN.KAL.FR.002' : bilgi.kod }, icerik: { ogeler: [] } };
        return json(200, s.form);
      }
      if (s.form === null || govde['surum'] !== s.form.surum) return json(409, null);
      if (yol.endsWith('/kaydet')) { const g = govde as unknown as Pick<SablonTasarimCevabi, 'bilgi' | 'icerik'>; s.form = { ...s.form, bilgi: g.bilgi, icerik: g.icerik, surum: s.form.surum + 1 }; }
      if (yol.endsWith('/arsivle')) s.form = { ...s.form, durum: 'arsiv', surum: s.form.surum + 1 };
      if (yol.endsWith('/yayinla')) s.form = { ...s.form, durum: 'yayinda', surum: s.form.surum + 1, revizyonlar: [{ id: 50, revNo: String(govde['revNo']), revTarihi: String(govde['revTarihi']), yayinlayan: null, zaman: '2026-12-01T12:00:00Z', ozet: String(govde['ozet']) }, ...s.form.revizyonlar] };
      return json(200, s.form);
    }
    if (yol === '/formlar/tasarim') return json(200, LISTE);
    if (yol === '/formlar/tasarim/temel-sablonlar') return json(200, TEMEL);
    if (yol === '/formlar/kategoriler') return json(200, BOLUMLER);
    if (yol.startsWith('/formlar/tasarim/siradaki-no')) return json(200, { numara: 'ORN.KAL.FR.002' });
    if (yol.endsWith('/roller')) return json(200, { roller: [{ id: 2, ad: 'ORN-Kalite' }] });
    if (yol.endsWith('/kurum-logosu')) return json(200, { logo: null });
    if (yol.endsWith('/revizyonlar/9')) return json(200, REV_9);
    if (/^\/formlar\/tasarim\/\d+$/.test(yol) && s.form !== null) return json(200, yol.endsWith('/3') && s.form.id !== 3 ? TASARIM : s.form);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return s;
}

const yazKutusu = () => screen.getByRole('textbox', { name: /Alan adını yazın/ });
const ekle = (yazi: string) => { fireEvent.change(yazKutusu(), { target: { value: yazi } }); fireEvent.keyDown(yazKutusu(), { key: 'Enter' }); };
const yapistir = (m: string) => fireEvent.paste(yazKutusu(), { clipboardData: { getData: () => m } });
const alanlar = () => within(screen.getByRole('list', { name: 'Alanlar' })).queryAllByRole('listitem').filter((x) => x.id.startsWith('oge-'));
const adlar = () => alanlar().map((x) => x.querySelector('strong')?.textContent ?? (x.querySelector('input') as HTMLInputElement).value);
const oge = (ad: string) => screen.getByRole('button', { name: new RegExp(`^${ad} \\(`) });
const dugme = (ad: string) => screen.getByRole('button', { name: ad }) as HTMLButtonElement;
const menu = async (hangi: string, islem: string) => { fireEvent.click(screen.getByRole('button', { name: hangi })); fireEvent.click(await screen.findByRole('menuitem', { name: islem })); };
async function yeniForm(ad = 'ORN-Temizlik formu', bolum = '1') {
  ac('/formlar/yeni');
  fireEvent.change(await screen.findByRole('textbox', { name: /^Form adı/ }), { target: { value: ad } });
  await screen.findByRole('option', { name: 'KAL · ORN-Kalite' });
  fireEvent.change(screen.getByRole('combobox', { name: /^Bölüm/ }), { target: { value: bolum } });
}
const icerik = (i: Istek | undefined) => (i?.govde['icerik'] as { ogeler: Oge[] }).ogeler;

beforeEach(() => { yetki.liste = ['formlar.sablon-yaz']; pdfCagrilari.length = 0; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Yazarak form kurma (4886 D2)', () => {
  it('yeni form: alanlar yazılarak eklenir, tek dokunuşla ilk sürüm yayımlanır', async () => {
    const s = sunucu(null);
    await yeniForm();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: /^Form adı/ }));
    fireEvent.change(yazKutusu(), { target: { value: 'Vardiya: Gündüz, Gece' } });
    expect(screen.getByText('Seçim', { selector: 'strong' })).toBeTruthy();
    ekle('Vardiya: Gündüz, Gece');
    ekle('Tarih');
    fireEvent.click(dugme('İmza'));
    expect(adlar()).toEqual(['Vardiya', 'Tarih', 'İmza']);
    // Çift basış tek sürüm açar.
    fireEvent.click(dugme('Yayımla'));
    fireEvent.click(dugme('Yayımla'));
    await waitFor(() => expect(adres()).toBe('/formlar/9'));
    expect(s.istekler.map((x) => x.yol)).toEqual(['/formlar/tasarim/ekle', '/formlar/tasarim/9/kaydet', '/formlar/tasarim/9/yayinla']);
    expect(s.istekler[0]?.govde).toMatchObject({ bilgi: { kod: '', ad: 'ORN-Temizlik formu', kategoriId: 1 }, kaynak: null });
    expect(icerik(s.istekler[1]).map((o) => o.tur)).toEqual(['alan', 'alan', 'imza-kutulari']);
    expect(s.istekler[2]?.govde).toMatchObject({ revNo: '00', ozet: 'İlk yayın' });
  });

  it('yayım düşerse form taslak durur; yeniden basınca ikinci form açılmaz', async () => {
    let dus = true;
    const s = sunucu(null, (yol) => (yol.endsWith('/yayinla') && dus ? json(500, { kod: 'IC', mesaj: 'ORN-sunucu hatası' }) : null));
    await yeniForm();
    ekle('Tarih');
    fireEvent.click(dugme('Yayımla'));
    expect(await screen.findByText(/ORN-sunucu hatası/)).toBeTruthy();
    expect(adlar()).toEqual(['Tarih']);
    dus = false;
    fireEvent.click(dugme('Yayımla'));
    await waitFor(() => expect(adres()).toBe('/formlar/9'));
    expect([s.yaz('/ekle').length, s.yaz('/kaydet').length, s.yaz('/yayinla').length]).toEqual([1, 1, 2]);
  });

  it('ekleme isteğinin cevabı kaybolursa aynı kimlikle yinelenir, sonradan yazılan da kaydedilir', async () => {
    let kop = true;
    const s = sunucu(null, (yol) => { if (!yol.endsWith('/ekle') || !kop) return null; kop = false; return 'kopuk'; });
    await yeniForm();
    ekle('Tarih');
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    ekle('Saat');
    fireEvent.change(screen.getByRole('textbox', { name: /^Form adı/ }), { target: { value: 'ORN-Yeni ad' } });
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(adres()).toBe('/formlar/tasarim/9'));
    const [a, b] = s.yaz('/ekle');
    expect(b?.kimlik).toBe(a?.kimlik);
    expect(b?.govde).toEqual(a?.govde);
    expect(s.form?.bilgi.ad).toBe('ORN-Yeni ad');
    expect(s.form?.icerik.ogeler.map((o) => o.baslik)).toEqual(['Tarih', 'Saat']);
    await waitFor(() => expect(dugme('Taslağı kaydet').disabled).toBe(true));
  });

  it('kişisel bilgili bölümde kim onaylar seçilmeden yayımlanmaz, neyin eksik olduğu yazar', async () => {
    const s = sunucu(null);
    await yeniForm('ORN-İzin formu', '2');
    ekle('Tarih');
    fireEvent.click(dugme('Yayımla'));
    expect(screen.getByText(/kim onaylar seçin/)).toBeTruthy();
    expect(s.istekler).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('group', { name: 'Kim onaylar' })).getByRole('checkbox', { name: 'ORN-Kalite' }));
    fireEvent.click(dugme('Yayımla'));
    await waitFor(() => expect(adres()).toBe('/formlar/9'));
    expect(s.form?.bilgi.onaylayanRoller).toEqual([2]);
  });

  it('eksik ad, bölüm, alan ya da eklenmemiş yazı yayımı durdurur', async () => {
    const s = sunucu(null);
    ac('/formlar/yeni');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
    expect(screen.getByText('Forma bir ad yazın.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: /^Form adı/ }), { target: { value: 'ORN' } });
    fireEvent.click(dugme('Yayımla'));
    expect(screen.getByText('Formun bölümünü seçin.')).toBeTruthy();
    await screen.findByRole('option', { name: 'KAL · ORN-Kalite' });
    fireEvent.change(screen.getByRole('combobox', { name: /^Bölüm/ }), { target: { value: '1' } });
    fireEvent.click(dugme('Yayımla'));
    expect(screen.getByText('Formda en az bir alan olmalı.')).toBeTruthy();
    ekle('Tarih');
    fireEvent.change(yazKutusu(), { target: { value: 'ORN-yarım' } });
    fireEvent.click(dugme('Yayımla'));
    expect(screen.getByText(/eklenmemiş yazı var/)).toBeTruthy();
    expect(s.istekler).toHaveLength(0);
  });

  it('kırk satır yapıştırılır ve tek işlemle geri alınır; alınmayan satır kutuda kalır', async () => {
    sunucu(null);
    await yeniForm();
    yapistir(Array.from({ length: 40 }, (_, i) => `ORN-alan ${String(i)}`).join('\n'));
    expect(alanlar()).toHaveLength(40);
    fireEvent.click(dugme('Geri al'));
    expect(alanlar()).toHaveLength(0);
    const bozuk = `Renk: ORN, ${'x'.repeat(61)}`;
    yapistir(`Tarih\n${bozuk}`);
    expect(adlar()).toEqual(['Tarih']);
    expect((yazKutusu() as HTMLTextAreaElement).value).toBe(bozuk);
    expect(screen.getByText('1 satır alınmadı; kutuda düzeltin.')).toBeTruthy();
  });

  it('sıra menüden ve klavyeyle değişir; Çoğalt yeni anahtar verir; Sil ve geri al eski anahtarı korur', async () => {
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    await menu('Tedarikçi: işlemler', 'Aşağı taşı');
    expect(adlar()).toEqual(['Kontrol maddeleri', 'Tedarikçi']);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Tedarikçi: taşı/ }), { key: 'ArrowUp' });
    expect(adlar()).toEqual(['Tedarikçi', 'Kontrol maddeleri']);
    expect(screen.getByText('Tedarikçi 1. sıraya taşındı.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Tedarikçi: taşı/ })));
    await menu('Tedarikçi: işlemler', 'Çoğalt');
    expect(adlar()).toEqual(['Tedarikçi', 'Tedarikçi', 'Kontrol maddeleri']);
    await menu('Kontrol maddeleri: işlemler', 'Sil');
    expect(adlar()).toEqual(['Tedarikçi', 'Tedarikçi']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' }).at(-1) as HTMLElement);
    expect(adlar()).toEqual(['Tedarikçi', 'Tedarikçi', 'Kontrol maddeleri']);
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.istekler).toHaveLength(1));
    const anahtarlar = icerik(s.istekler[0]).map((o) => o.anahtar);
    expect([anahtarlar[0], anahtarlar[2], new Set(anahtarlar).size]).toEqual(['tedarikci', 'kontrol', 3]);
    expect(s.istekler[0]?.govde['surum']).toBe(4);
  });

  it('tür, ad ve ayar değişince anahtar kalır; harf harf yazı tek adımda geri alınır', async () => {
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: /^Tedarikçi \(/ }));
    const ad = screen.getByRole('textbox', { name: 'Alan adı' });
    for (const y of ['R', 'Re', 'Renk']) fireEvent.change(ad, { target: { value: y } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Tür' }), { target: { value: 'secim' } });
    expect(screen.getByText('En az bir seçenek yazın.')).toBeTruthy();
    fireEvent.click(dugme('Taslağı kaydet'));
    expect(screen.getByText('"Renk": En az bir seçenek yazın.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: /^Seçenekler/ }), { target: { value: 'Mavi\n\nKırmızı ' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^Yarım satır/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /^İpucu/ }), { target: { value: 'ORN-ipucu' } });
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.istekler).toHaveLength(1));
    expect(icerik(s.istekler[0])[0]).toEqual({ anahtar: 'tedarikci', baslik: 'Renk', ipucu: 'ORN-ipucu', tur: 'alan', tip: 'secim', zorunlu: true, yarim: true, birim: null, secenekler: ['Mavi', 'Kırmızı'] });
    fireEvent.click(dugme('Geri al'));
    expect((screen.getByRole('textbox', { name: 'Alan adı' }) as HTMLInputElement).value).toBe('Tedarikçi');
  });

  it('seçeneğin adı değişince koşul izler; bakılan alan silinince neden yazar ve kaydedilmez (4886 D5)', async () => {
    const alan = { ipucu: null, tur: 'alan' as const, zorunlu: false, birim: null, secenekler: [] };
    const s = sunucu({ ...TASLAK, icerik: { ogeler: [
      { ...alan, anahtar: 'sonuc', baslik: 'Sonuç', tip: 'secim', secenekler: ['Kabul', 'Ret'] },
      { ...alan, anahtar: 'neden', baslik: 'Neden', tip: 'metin', kosul: { oge: 'sonuc', degerler: ['Ret'] } },
    ] } });
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: /^Sonuç \(/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Seçenekler/ }), { target: { value: 'Kabul\nRed' } });
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.istekler).toHaveLength(1));
    expect(icerik(s.istekler[0])[1]?.kosul).toEqual({ oge: 'sonuc', degerler: ['Red'] });
    await menu('Sonuç: işlemler', 'Sil');
    fireEvent.click(dugme('Taslağı kaydet'));
    expect(screen.getByText(/^"Neden": Koşul artık formda olmayan bir alana bakıyor/)).toBeTruthy();
    expect(s.istekler).toHaveLength(1);
  });

  it('puan, tablo, imza, ek ve gizlilik ayarları kayda ve PDF ön izlemeye gider', async () => {
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:orn', revokeObjectURL: () => undefined }));
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    for (const y of ['Puan tablosu', 'Tablo', 'İmza', 'Fotoğraf', '# ORN-Sonuç']) ekle(y);
    fireEvent.click(oge('Puan tablosu'));
    fireEvent.change(screen.getByRole('textbox', { name: /^Ölçütler/ }), { target: { value: 'ORN-Teslim; 1\nORN-Kalite; 10' } });
    expect((screen.getByRole('textbox', { name: /^Ölçütler/ }) as HTMLTextAreaElement).value).toBe('ORN-Teslim; 1\nORN-Kalite; 10');
    fireEvent.change(screen.getByRole('combobox', { name: 'Ölçek' }), { target: { value: '10' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Eşik/ }), { target: { value: '3,5' } });
    fireEvent.click(oge('Tablo'));
    fireEvent.click(dugme('Ölçüm tablosu yap'));
    fireEvent.click(oge('İmza'));
    fireEvent.change(screen.getByRole('textbox', { name: /^Kim imzalar/ }), { target: { value: 'a\nb\nc\nd\ne\nf\ng' } });
    expect(screen.getByText('En çok 6 imza olabilir; 7 yazıldı.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: /^Kim imzalar/ }), { target: { value: 'ORN-Hazırlayan\nORN-Onaylayan' } });
    fireEvent.click(oge('Fotoğraf'));
    fireEvent.change(screen.getByRole('combobox', { name: 'En çok dosya' }), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zorunlu (en az bir dosya)' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Gizlilik derecesi' }), { target: { value: 'hizmete-ozel' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Sayfa' }), { target: { value: 'A3 yatay' } });
    expect(within(screen.getByRole('group', { name: 'Form başlığı' })).getByText('HİZMETE ÖZEL')).toBeTruthy();
    await menu('Form işlemleri', 'PDF ön izleme');
    await screen.findByTitle('PDF ön izleme');
    expect(pdfCagrilari[0]).toMatchObject({ taslak: true, yon: 'yatay', icerik: { gizlilik: 'hizmete-ozel', kagit: 'A3' } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.istekler).toHaveLength(1));
    expect(s.istekler[0]?.govde).toMatchObject({ bilgi: { yon: 'yatay' }, icerik: { gizlilik: 'hizmete-ozel', kagit: 'A3' } });
    const g = icerik(s.istekler[0]).slice(2);
    expect(g[0]).toMatchObject({ olcutler: [{ ad: 'ORN-Teslim', agirlik: 1 }, { ad: 'ORN-Kalite', agirlik: 10 }], olcek: 10, esik: 3.5 });
    expect(g[1]).toMatchObject({ sutunlar: [{ tur: 'metin' }, { tur: 'nominal' }, { tur: 'alt-tolerans' }, { tur: 'ust-tolerans' }, { tur: 'olculen' }] });
    expect(g[2]).toMatchObject({ roller: ['ORN-Hazırlayan', 'ORN-Onaylayan'] });
    expect(g[3]).toMatchObject({ tur: 'ek', enCok: 5, zorunlu: true });
    expect(g[4]).toMatchObject({ tur: 'bolum-basligi', baslik: 'ORN-Sonuç' });
  });

  it('Kim görür: kapalı başlar, rol ve Herkes seçilir; Herkes seçiliyken rol listesi görünmez', async () => {
    const s = sunucu(TASARIM);
    ac('/formlar/tasarim/3');
    const gorur = await screen.findByRole('group', { name: 'Kim görür' });
    const kutu = (ad: string) => within(gorur).queryByRole('checkbox', { name: ad }) as HTMLInputElement | null;
    await within(gorur).findByRole('checkbox', { name: 'ORN-Kalite' });
    expect([kutu('Herkes')?.checked, kutu('ORN-Kalite')?.checked]).toEqual([false, false]);
    expect(within(gorur).queryByText(/bütün roller görür/)).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Kim onaylar' })).getByRole('checkbox', { name: 'ORN-Kalite' }));
    expect(within(gorur).getByText(/bütün roller görür/)).toBeTruthy();
    fireEvent.click(kutu('ORN-Kalite') as HTMLElement);
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.form?.bilgi).toMatchObject({ herkesGorur: false, gorenRoller: [2], onaylayanRoller: [] }));
    fireEvent.click(kutu('Herkes') as HTMLElement);
    expect(kutu('ORN-Kalite')).toBeNull();
    await waitFor(() => expect(dugme('Taslağı kaydet').disabled).toBe(false));
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.form?.bilgi.herkesGorur).toBe(true));
  });

  it('başlangıç: örnekten ve yayımlanmış formdan kurulur, kaynağı kayda gider; Bundan yeni form aynı kaynakla açılır', async () => {
    const s = sunucu(null);
    await yeniForm();
    const baslangic = screen.getByRole('combobox', { name: 'Başlangıç' });
    // Yayımlanmamış formdan başlanmaz.
    await waitFor(() => expect(within(baslangic).getAllByRole('option').map((o) => o.textContent)).toEqual(['Boş form', 'Örnek: Takip çizelgesi', 'Kopya: ORN-FR-021 ORN-Giriş Kontrol Formu']));
    fireEvent.change(baslangic, { target: { value: 'temel:takip' } });
    await waitFor(() => expect(adlar()).toEqual(['Tarih']));
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.form).not.toBeNull());
    expect(s.istekler[0]?.govde).toMatchObject({ bilgi: { yon: 'yatay' }, kaynak: { tur: 'temel', anahtar: 'takip' } });
    cleanup();
    const s2 = sunucu(TASARIM);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    await menu('Form işlemleri', 'Bundan yeni form');
    await waitFor(() => expect(adres()).toBe('/formlar/yeni?bolum=1&kaynak=sablon:3'));
    // Yayımlanan sürüm kopyalanır, taslaktaki hâli değil.
    await waitFor(() => expect(adlar()).toEqual(['Tedarikçi']));
    expect((screen.getByRole('textbox', { name: /^Form adı/ }) as HTMLInputElement).value).toBe('ORN-Giriş Kontrol Formu (kopya)');
    s2.form = null;
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s2.yaz('/ekle')[0]?.govde).toMatchObject({ kaynak: { tur: 'sablon', sablonId: 3 } }));
  });

  it('sonraki sürüm neyin değiştiğini farktan yazar; rev no önerilir; vazgeçince hiçbir şey gitmez', async () => {
    const s = sunucu(TASARIM);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('Açıklama');
    fireEvent.click(dugme('Yayımla'));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni sürüm yayımlansın mı?' });
    expect((within(pencere).getByRole('textbox', { name: /^Rev no/ }) as HTMLInputElement).value).toBe('04');
    await waitFor(() => expect((within(pencere).getByRole('textbox', { name: /^Ne değişti/ }) as HTMLTextAreaElement).value).toBe('Eklendi: Kontrol maddeleri, Açıklama. Değişti: Gizlilik derecesi.'));
    expect(s.istekler).toHaveLength(0);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yayımla' }));
    await waitFor(() => expect(adres()).toBe('/formlar/3'));
    expect(s.yaz('/yayinla')[0]?.govde).toMatchObject({ revNo: '04', ozet: 'Eklendi: Kontrol maddeleri, Açıklama. Değişti: Gizlilik derecesi.', surum: 5 });
  });

  it('kaydedilmiş ama yayımlanmamış taslak yeniden değiştirilmeden yayımlanabilir', async () => {
    sunucu(TASARIM);
    ac('/formlar/tasarim/3');
    expect((await screen.findByRole('button', { name: 'Yayımla' }) as HTMLButtonElement).disabled).toBe(false);
    expect(dugme('Taslağı kaydet').disabled).toBe(true);
  });

  it('hazır form kâğıttaki sürümüyle tek dokunuşta yayımlanır; kâğıtta sürüm yoksa sorulur', async () => {
    const s = sunucu({ ...TASLAK, asil: { asilRevNo: '02', asilRevTarihi: '2026-05-06' } });
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
    await waitFor(() => expect(s.istekler.map((x) => [x.yol, x.govde['revNo'], x.govde['revTarihi']])).toEqual([['/formlar/tasarim/3/yayinla', '02', '2026-05-06']]));
    cleanup();
    sunucu({ ...TASLAK, asil: { asilRevNo: null, asilRevTarihi: null } });
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni sürüm yayımlansın mı?' });
    expect((within(pencere).getByRole('button', { name: 'Yayımla' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('eski sürüm kendi içeriğiyle açılır, farkı listelenir; arşive alınır', async () => {
    const s = sunucu(TASARIM);
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Rev 03 aç' }));
    const pencere = await screen.findByRole('dialog', { name: /Rev 03/ });
    const farklar = await within(pencere).findByRole('region', { name: 'Farklar' });
    expect(farklar.textContent).toContain('Eklendi Kontrol maddeleri');
    expect(within(await within(pencere).findByRole('region', { name: 'Revizyon kâğıdı' })).getByText('HİZMETE ÖZEL')).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await menu('Form işlemleri', 'Arşive al');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Form arşive alınsın mı' })).getByRole('button', { name: 'Arşive al' }));
    await waitFor(() => expect(s.form?.durum).toBe('arsiv'));
    expect(await screen.findByText('Arşivde')).toBeTruthy();
  });

  it('başkası kaydettiyse yazılan ekranda kalır, onunki silinmez; güncel hâli istenirse alınır', async () => {
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('ORN-Benim alanım');
    const baskasi = { ...TASLAK, surum: 5, bilgi: { ...TASLAK.bilgi, ad: 'ORN-Başkasının adı' } };
    s.form = baskasi;
    fireEvent.click(dugme('Taslağı kaydet'));
    expect(await screen.findByText(/başkası kaydetti/)).toBeTruthy();
    expect(adlar()).toContain('ORN-Benim alanım');
    expect(s.form).toBe(baskasi);
    fireEvent.click(dugme('Yazdıklarımı bırak, güncel hâlini al'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Yazdıklarınız bırakılsın mı?' })).getByRole('button', { name: 'Güncel hâlini al' }));
    await waitFor(() => expect((screen.getByRole('textbox', { name: /^Form adı/ }) as HTMLInputElement).value).toBe('ORN-Başkasının adı'));
    expect(adlar()).toEqual(['Tedarikçi', 'Kontrol maddeleri']);
  });

  it('başkasının kaydı arka planda gelince: yazılmış iş varken ekran yenilenmez, yoksa yenilenir', async () => {
    const s = sunucu(TASLAK);
    const istemci = ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    const gelsin = (surum: number, ad: string) => act(async () => {
      s.form = { ...TASLAK, surum, bilgi: { ...TASLAK.bilgi, ad } };
      await istemci.invalidateQueries({ queryKey: ['formlar'] });
      // Sorgu belleği ekrana bir tur sonra haber verir.
      await new Promise((r) => { setTimeout(r, 20); });
    });
    await gelsin(5, 'ORN-Başkasının adı');
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Form adı/ })).toHaveProperty('value', 'ORN-Başkasının adı'));
    ekle('ORN-Benim alanım');
    await gelsin(6, 'ORN-Üçüncü ad');
    expect(adlar()).toContain('ORN-Benim alanım');
    expect(screen.getByRole('textbox', { name: /Form adı/ })).toHaveProperty('value', 'ORN-Başkasının adı');
    fireEvent.click(dugme('Taslağı kaydet'));
    expect(await screen.findByText(/başkası kaydetti/)).toBeTruthy();
  });

  it('kaydetme sürerken eklenen alan kaybolmaz ve sonraki kayda gider', async () => {
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('ORN-Önce');
    fireEvent.click(dugme('Taslağı kaydet'));
    ekle('ORN-Sürerken');
    await screen.findByText('Taslak kaydedildi.');
    expect(adlar()).toEqual(expect.arrayContaining(['ORN-Önce', 'ORN-Sürerken']));
    expect(screen.getByText('Kaydedilmedi')).toBeTruthy();
    await waitFor(() => expect(dugme('Taslağı kaydet')).toHaveProperty('disabled', false));
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.yaz('/kaydet')).toHaveLength(2));
    expect((s.yaz('/kaydet')[1]?.govde['icerik'] as { ogeler: Oge[] }).ogeler.map((o) => o.baslik)).toContain('ORN-Sürerken');
    await waitFor(() => expect(screen.queryByText('Kaydedilmedi')).toBeNull());
  });

  it('sekme kapanırken yalnız kaydedilmemiş iş varsa sorulur', async () => {
    sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    const kapat = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(kapat()).toBe(false);
    ekle('ORN-Yeni');
    expect(kapat()).toBe(true);
  });

  it('yayımın cevabı kaybolursa aynı kimlikle yinelenir', async () => {
    let kopar = true;
    const s = sunucu(TASLAK, (yol) => { if (!yol.endsWith('/yayinla') || !kopar) return null; kopar = false; return 'kopuk'; });
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    fireEvent.click(dugme('Yayımla'));
    await waitFor(() => expect(s.yaz('/yayinla')).toHaveLength(1));
    await waitFor(() => expect(dugme('Yayımla')).toHaveProperty('disabled', false));
    fireEvent.click(dugme('Yayımla'));
    await waitFor(() => expect(s.yaz('/yayinla')).toHaveLength(2));
    expect(s.yaz('/yayinla')[1]?.kimlik).toBe(s.yaz('/yayinla')[0]?.kimlik);
  });

  it('yayımın cevabı kaybolunca sürüm bilgisi değiştirilirse yeni kimlikle gider', async () => {
    let kopar = true;
    const s = sunucu(TASARIM, (yol) => { if (!yol.endsWith('/yayinla') || !kopar) return null; kopar = false; return 'kopuk'; });
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    fireEvent.click(dugme('Yayımla'));
    const p = await screen.findByRole('dialog');
    const ozet = within(p).getByRole('textbox', { name: /Ne değişti/ });
    fireEvent.change(ozet, { target: { value: 'ORN-Bir' } });
    fireEvent.click(within(p).getByRole('button', { name: /^Yayımla/ }));
    await waitFor(() => expect(s.yaz('/yayinla')).toHaveLength(1));
    await waitFor(() => expect(within(p).getByRole('button', { name: /^Yayımla/ })).toHaveProperty('disabled', false));
    fireEvent.change(ozet, { target: { value: 'ORN-İki' } });
    fireEvent.click(within(p).getByRole('button', { name: /^Yayımla/ }));
    await waitFor(() => expect(s.yaz('/yayinla')).toHaveLength(2));
    expect(s.yaz('/yayinla')[1]?.kimlik).not.toBe(s.yaz('/yayinla')[0]?.kimlik);
  });

  it('basılı satırlı tabloda sütun silinince ve eklenince satırlar da uyar', async () => {
    const s = sunucu({ ...TASLAK, icerik: { ogeler: [{ anahtar: 't', baslik: 'ORN-Tablo', ipucu: null, tur: 'tablo', satirEnCok: 50, sutunlar: [{ ad: 'ORN-A', tur: 'metin' }, { ad: 'ORN-B', tur: 'metin' }], sabitSatirlar: [['1', '2'], ['3', '4']] }] } });
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: /^ORN-Tablo \(/ }));
    fireEvent.click(dugme('Sütun 1 sil'));
    fireEvent.click(dugme('Sütun ekle'));
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(s.yaz('/kaydet')).toHaveLength(1));
    expect((s.yaz('/kaydet')[0]?.govde['icerik'] as { ogeler: object[] }).ogeler[0]).toMatchObject({ sutunlar: [{ ad: 'ORN-B' }, { ad: 'Yeni sütun' }], sabitSatirlar: [['2', ''], ['4', '']] });
  });

  it('kaydetmeden bağlantıya basınca sorulur; tarayıcının geri düğmesiyle çıkılırsa yazılan geri gelir', async () => {
    sunucu(TASLAK);
    ac('/formlar/tasarim/3', '/formlar/yeni');
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('ORN-Yarım iş');
    fireEvent.click(screen.getByRole('link', { name: 'Stok' }));
    const soru = await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler var' });
    expect(adres()).toBe('/formlar/tasarim/3');
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' }));
    await waitFor(() => expect(adres()).toBe('/formlar/yeni'));
    // Yeni formun kendi boş ekranı açılır; öbür formun yarım işi oraya karışmaz.
    await waitFor(() => expect(alanlar()).toHaveLength(0));
  });

  it('kaydedilmemiş iş kabuğun ayrılma korumasına duyurulur; bağlantıda soru bir kez sorulur', async () => {
    sunucu(TASLAK);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/formlar/tasarim/3']}>
        <AyrilmaKorumasi>
          <Adres />
          <SayfaGezinmesi><Routes>{rotalar.filter((r) => r.yol.includes('tasarim/')).map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}<Route path="*" element={null} /></Routes></SayfaGezinmesi>
        </AyrilmaKorumasi>
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    await screen.findByRole('list', { name: 'Alanlar' });
    expect(kirliAdlar()).toEqual([]);
    ekle('ORN-Yarım iş');
    expect(kirliAdlar()).toEqual(['Form şablonu taslağı']);
    fireEvent.click(screen.getByRole('link', { name: 'Stok' }));
    const soru = await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler var' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(within(soru).getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => expect(adres()).toBe('/stok'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(kirliAdlar()).toEqual([]);
  });

  it('kaydetmeden çık denince yazılan silinir ve bağlantıya gidilir', async () => {
    sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    fireEvent.click(screen.getByRole('link', { name: 'Stok' }));
    expect(adres()).toBe('/stok');
    fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' }));
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('ORN-Yarım iş');
    fireEvent.click(screen.getByRole('button', { name: 'tarayıcı geri' }));
    await waitFor(() => expect(adres()).toBe('/formlar'));
  });

  it('doldurmayı dene kaydetmeden doldurtur', async () => {
    const s = sunucu(TASLAK);
    ac('/formlar/tasarim/3');
    await screen.findByRole('list', { name: 'Alanlar' });
    ekle('Adet');
    await fireEvent.click(dugme('Doldurmayı dene'));
    const pencere = await screen.findByRole('dialog', { name: 'Doldurmayı dene' });
    const kutu = within(pencere).getByRole('textbox', { name: /Adet/ }) as HTMLInputElement;
    fireEvent.change(kutu, { target: { value: '12' } });
    expect(kutu.value).toBe('12');
    expect(s.istekler).toHaveLength(0);
  });

  it('uzun fark listesi kesilmez, sayıya iner', () => {
    const o = (i: number) => ({ anahtar: `a${String(i)}`, baslik: `ORN-uzun alan adı ${String(i)}`, ipucu: null, tur: 'faaliyet-tablosu' }) as Oge;
    expect(farkOzeti({ ogeler: [o(1), o(2)] }, { ogeler: [o(1), o(3)] })).toBe('Eklendi: ORN-uzun alan adı 3. Çıkarıldı: ORN-uzun alan adı 2.');
    expect(farkOzeti({ ogeler: [] }, { ogeler: Array.from({ length: 60 }, (_, i) => o(i)) })).toBe('Eklendi: 60 alan.');
  });
});

describe('Ortak Dosyalar kaydı (4102-5)', () => {
  // Klasöre yalnız yönetici ekler (4886).
  beforeEach(() => { yetki.liste = ['formlar.sablon-yaz', 'formlar.ayar-yaz']; });
  afterEach(() => { yetki.liste = []; });
  const YENI_REV = { id: 10, revNo: '04', revTarihi: '2026-12-01', yayinlayan: 'ORN-Yönetici', zaman: '2026-12-01T12:00:00Z', ozet: 'ORN-Ek' };
  const REV_04 = { sablonId: 3, surumId: 10, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'ORN-Kalite', yon: 'dikey', revNo: '04', revTarihi: '2026-12-01',
    icerik: { ogeler: [TASARIM.icerik.ogeler[0]], gizlilik: 'tasnif-disi' } };
  // ortakDurum sırayla her ortak-dosya isteğinin cevabıdır.
  // kimlikler her ortak-dosya isteğinin istek kimliği başlığıdır.
  const kimlikler: (string | undefined)[] = [];
  const sahte = (gonderilen: { adres: string; govde: unknown }[], rev: unknown = REV_04, ortakDurum: number[] = [200]) => vi.fn(async (adres: string, secenek?: RequestInit) => {
    if (secenek?.method === 'POST' && !adres.endsWith('/yayinla')) gonderilen.push({ adres, govde: JSON.parse(String(secenek.body)) });
    if (adres.endsWith('/ortak-dosya')) kimlikler.push((secenek?.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI]);
    if (adres.endsWith('/formlar/tasarim')) return json(200, LISTE);
    if (adres.endsWith('/formlar/tasarim/3')) return json(200, TASARIM);
    if (adres.endsWith('/formlar/tasarim/3/yayinla')) return json(200, { ...TASARIM, revizyonlar: [YENI_REV, ...TASARIM.revizyonlar], surum: 5 });
    if (adres.endsWith('/formlar/tasarim/3/revizyonlar/10')) return json(200, rev);
    if (adres.endsWith('/dosyalar/eksikler')) return json(200, { eksikler: [] });
    if (adres.endsWith('/revizyonlar/10/ortak-dosya')) {
      const durum = ortakDurum.shift() ?? 200;
      return durum === 200 ? json(200, { klasorId: 70, dosyaAdi: 'ORN-FR-021 ORN-Giriş Kontrol Formu.pdf', surumSirasi: 2 }) : json(durum, { kod: 'HATA', mesaj: `ORN-sunucu ${String(durum)}` });
    }
    if (adres.endsWith('/formlar/kategoriler')) return json(200, BOLUMLER);
    if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
    if (adres.endsWith('/roller')) return json(200, { roller: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  });
  const yayinla = async () => {
    ac('/formlar/tasarim/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni sürüm yayımlansın mı?' });
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Ne değişti/ }), { target: { value: 'ORN-Ek' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yayımla' }));
  };
  const ortakIstekleri = <T extends { adres: string }>(g: T[]) => g.filter((x) => x.adres.endsWith('/ortak-dosya'));

  it('yayından sonra yeni revizyonun kendi içeriğinden PDF üretilir, Form şablonları > bölüm klasörüne eklenir ve bildirilir', async () => {
    const g: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', sahte(g));
    pdfCagrilari.length = 0;
    await yayinla();
    expect(await screen.findByText("PDF Ortak Dosyalar'da Form şablonları / ORN-Kalite klasörüne eklendi.")).toBeTruthy();
    expect(ortakIstekleri(g)).toEqual([{ adres: '/api/formlar/tasarim/3/revizyonlar/10/ortak-dosya', govde: { ozet: expect.stringMatching(/^[0-9a-f]{64}$/) as string } }]);
    const giden = pdfCagrilari.at(-1) as { revNo: string; taslak: boolean; bolum: string; icerik: { ogeler: unknown[] } };
    expect([giden.revNo, giden.taslak, giden.bolum, giden.icerik.ogeler.length]).toEqual(['04', false, 'ORN-Kalite', 1]);
  });

  it('hizmete özel form da gizlilik damgasıyla Form şablonları klasörüne gönderilir', async () => {
    const g: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', sahte(g, { ...REV_04, icerik: { ...REV_04.icerik, gizlilik: 'hizmete-ozel' } }));
    pdfCagrilari.length = 0;
    await yayinla();
    expect(await screen.findByText("PDF Ortak Dosyalar'da Form şablonları / ORN-Kalite klasörüne eklendi.")).toBeTruthy();
    expect(ortakIstekleri(g)).toHaveLength(1);
    expect((pdfCagrilari.at(-1) as { icerik: { gizlilik?: string } }).icerik.gizlilik).toBe('hizmete-ozel');
  });

  it('sunucu hatasında Yeniden dene ile tekrar gönderilir; sunucunun reddinde yeniden deneme sunulmaz', async () => {
    const g: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', sahte(g, REV_04, [500, 200]));
    kimlikler.length = 0;
    await yayinla();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByText("PDF Ortak Dosyalar'da Form şablonları / ORN-Kalite klasörüne eklendi.")).toBeTruthy();
    expect(ortakIstekleri(g)).toHaveLength(2);
    // Yeniden deneme aynı istek kimliği ve aynı yüklenmiş dosyayla gider: sunucu ikinci sürüm açmaz.
    expect(kimlikler).toHaveLength(2);
    expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(kimlikler[1]).toBe(kimlikler[0]);
    expect(ortakIstekleri(g)[1]?.govde).toEqual(ortakIstekleri(g)[0]?.govde);
    cleanup();
    const g2: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', sahte(g2, REV_04, [422]));
    await yayinla();
    expect(await screen.findByText('ORN-sunucu 422')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
  });
});
