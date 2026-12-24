import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { SahneAdimi, TalimatlarCevabi, TalimatSablonuCevabi, TalimatSahneleriCevabi } from '#paylasilan/sozlesme/rota.ts';
import { kirliAdlar } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { revizyonOrnegi, rotaDurumu } from '../rotalar/test-veri.ts';

// WebGL testte yoktur: oynatıcı yerine parçaları düğme olarak gösteren yalın bir benzeri; kutular modelin yerine verilir.
vi.mock('../../../belge-merkezi/goruntu/montaj/Sahne3B.tsx', async () => {
  const { useEffect } = await import('react');
  const KUTULAR = [
    { en: [0, 0, 0], ust: [100, 100, 20] }, { en: [40, 40, 20], ust: [60, 60, 60] }, { en: [95, 45, 5], ust: [100, 55, 15] },
  ];
  return {
    default: ({ parcaTikla, kutularAlici, secili, patlatma = 0, tasima = null }: {
      parcaTikla?: (p: number) => void; kutularAlici?: (k: unknown[]) => void; secili: readonly number[]; patlatma?: number;
      tasima?: { parca: number; giris: [number, number, number]; birak: (k: [number, number, number]) => void } | null;
    }) => {
      useEffect(() => { kutularAlici?.(KUTULAR); }, [kutularAlici]);
      return (
        <div data-patlatma={patlatma}>
          {KUTULAR.map((_, i) => <button key={i} type="button" disabled={!parcaTikla} aria-pressed={secili.includes(i)} onClick={() => parcaTikla?.(i)}>{`Sahnede parça ${String(i + 1)}`}</button>)}
          {/* 4210: ok tutamacı; sürükleme yerine bırakılan nokta doğrudan verilir. */}
          {tasima && <button type="button" onClick={() => { tasima.birak([10.04, -5, 2900]); }}>{`Tutamaç: parça ${String(tasima.parca + 1)} giriş ${tasima.giris.join(' ')}`}</button>}
        </div>
      );
    },
  };
});

// 3846 dilim 2: tuval ve yükleme testte yoktur; resim düzenleyicisinin çizimi ve dosya yüklemesi sahte.
vi.mock('./resim-tuval.ts', () => ({
  gorunusOku: () => ({ isaret: 'a', zemin: 'b', perde: 'c', yazi: 'd' }),
  resimAc: () => Promise.resolve({ kaynak: {}, en: 1000, boy: 800 }),
  resmiCiz: () => {},
  isaretleriCiz: () => {},
  // jsdom Blob'unda arrayBuffer yok; yükleme baytları okur.
  tuvaldenDosya: () => Promise.resolve({ blob: Object.assign(new Blob(['x'], { type: 'image/png' }), { arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }), uzanti: 'png' }),
}));
// 3846 dilim 3: tarayıcı videosu ve MediaRecorder testte yoktur; video bilgisi ve kopya kaydı sahte, destek varsayılan kapalı.
const video = vi.hoisted(() => ({ destek: false }));
vi.mock('./video.ts', async (asil) => ({
  ...(await asil<object>()),
  videoDesteklenirMi: () => video.destek,
  videoBilgisi: () => Promise.resolve({ sure: 24, en: 1280, boy: 720 }),
  kesimiKaydet: () => ({ iptal: () => {}, sonuc: Promise.resolve(Object.assign(new Blob(['x'], { type: 'video/mp4' }), { arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) })) }),
}));
vi.mock('../../../belge-merkezi/dosya-aktarimi.ts', async (asil) => ({ ...(await asil<object>()), dosyaYukle: () => Promise.resolve('b'.repeat(64)) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); video.destek = false; try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// Uydurma veri (ORN-): yayında 2. sürüm iki adım; ürünün tek 3B modeli; 2. sürümün kayıtlı sahnesi (1. adımda 2. parça girer).
const kisi = { id: 1, ad: 'Deneme 1' };
const YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'rota.talimat-yaz', 'geometri.oku'] };
const adim = (sira: number, baslik: string) => ({ sira, baslik, metin: null, kontrol: { tur: 'onay' as const }, zorunlu: true, medya: [], asama: 'uretim' as const, hedefSureDk: null });
const TALIMAT: TalimatlarCevabi = {
  surumler: [{ surum: 2, metin: '', yazan: kisi, yazma: '2026-11-13T10:00:00.000Z', adimli: true, adimlar: [adim(1, 'Gövdeye pimi tak'), adim(2, 'Kapağı vidala')], koken: null }],
  taslak: null,
};
const hareket = { parcalar: [1], yon: '+Z' as const, mesafeMm: 80, sureSn: 1.6, sirali: false, kamera: null };
const SAHNE: TalimatSahneleriCevabi = { sahneler: [{ talimatSurum: 2, sahneSurum: 1, modelRevizyonId: 41, adimlar: [{ sira: 1, hareket }], yazan: kisi, yazma: '2026-11-13T11:00:00.000Z' }] };
const MODEL = {
  malzemeNo: 11, malzemeKodu: 'ORN-MNT-01', malzemeAdi: 'Deneme montaj', belgeId: 7, belgeAdi: 'ORN-MNT-01.step', revizyonId: 41, harf: 'A', revKodu: 'B',
  dosyaTuru: 'step', durum: 'hazir', hataMetni: null, yayinda: true,
};

function kur(kullanici: Kullanici, ek: { talimat?: TalimatlarCevabi; sablon?: TalimatSablonuCevabi; yazmalar?: Record<string, (g: unknown) => Response> } = {}) {
  const yazilan: unknown[] = [];
  sunucuKur(kullanici, {
    durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3)])),
    yazmalar: {
      'GET /rota/sartnameler': () => json(200, { kategoriler: [], standartlar: [], sartnameler: [] }),
      'GET /rota/revizyonlar/71/sartnameler': () => json(200, { adimlar: [] }),
      'GET /rota/talimat-sablonlari': () => json(200, { sablonlar: [] }),
      'GET /rota/urunler/11/talimatlar/10': () => json(200, ek.talimat ?? TALIMAT),
      'GET /rota/urunler/11/talimatlar/10/sahneler': () => json(200, SAHNE),
      'GET /rota/urunler/11': () => json(200, { urun: { id: 11, stokKodu: 'ORN-MNT-01', ad: 'Deneme montaj', tur: 'mamul', stokBirimi: null }, revizyonlar: [], taslakAcilabilir: false }),
      'GET /geometri/modeller': () => json(200, { satirlar: [MODEL], toplam: 1, sayfa: 1, sayfaBoyu: 100 }),
      'GET /geometri/modeller/41/dosya': () => new Response(new Uint8Array([0]), { status: 200 }),
      ...(ek.sablon ? { 'GET /rota/talimat-sablonlari/5': () => json(200, ek.sablon) } : {}),
      // 3846 1b: stüdyo taslağı kaydeder (metin + sahne) ve yayınlar; eski doğrudan sahne kaydı stüdyodan çağrılmaz.
      'POST /rota/urunler/11/talimat-taslak-kaydet': (g) => {
        yazilan.push(g);
        const b = g as { adimlar: TalimatlarCevabi['surumler'][number]['adimlar']; sahne: unknown };
        return json(200, { surumler: (ek.talimat ?? TALIMAT).surumler, taslak: { surum: 1, tabanSurum: 2, yazan: kisi, yazma: '2026-11-29T06:58:00.000Z', adimlar: b.adimlar.map((a, i) => ({ ...a, sira: i + 1 })), koken: null, ...(b.sahne ? { sahne: b.sahne } : {}) } });
      },
      'POST /rota/urunler/11/talimat-yayinla': (g) => { yazilan.push({ yayin: g }); return json(200, { surumler: [{ ...TALIMAT.surumler[0]!, surum: 3 }, ...TALIMAT.surumler], taslak: null }); },
      ...ek.yazmalar,
    },
  });
  return yazilan;
}

const sahnesi = (g: unknown) => (g as { sahne: { adimlar: { sira: number; hareket: SahneAdimi['hareket'] }[] } | null }).sahne;
const girdi = (baslik: string) => ({ baslik, metin: null, kontrol: { tur: 'onay' }, zorunlu: true, asama: 'uretim', hedefSureDk: null, medya: [] });

const studyoAc = async (dugme: string) => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
  fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
  fireEvent.click(await within(panel).findByRole('button', { name: dugme }));
  return screen.findByRole('dialog');
};

describe('3B adım stüdyosu (3209 a, A Adım şeridi)', () => {
  it('kayıtlı sahne adım şeridinde görünür; yön değişince taslak metin ve sahneyle birlikte kaydedilir, sonra yayınlanır (3846 1b)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    const serit = await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    expect(within(serit).getAllByRole('listitem').map((k) => k.textContent)).toEqual([
      expect.stringContaining('1 parça · +Z'), expect.stringContaining('hareket yok'),
    ]);
    expect(within(pencere).getByText(/taslak yok, yayındaki 2\. sürümden/)).toBeTruthy();
    // Test ortamında MediaRecorder yok: video düğmesi nedeniyle kapalı.
    expect((within(pencere).getByRole('button', { name: 'Video al, adıma ekle' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).getByText(/MP4 video kaydedemiyor/)).toBeTruthy();
    const kaydet = within(pencere).getByRole('button', { name: 'Taslağı kaydet' }) as HTMLButtonElement;
    const yayinla = within(pencere).getByRole('button', { name: 'Kaydet ve yayınla' }) as HTMLButtonElement;
    expect([kaydet.disabled, yayinla.disabled]).toEqual([true, true]);
    fireEvent.click(within(pencere).getByRole('button', { name: '-X' }));
    expect([kaydet.disabled, yayinla.disabled]).toEqual([false, false]);
    expect(within(pencere).getByText('Değişiklik var · 1 dk içinde kendiliğinden kaydedilir')).toBeTruthy();
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toEqual({
      opNo: 10, revizyonId: 71, okunanSurum: 2, taslakSurum: null, adimlar: [girdi('Gövdeye pimi tak'), girdi('Kapağı vidala')],
      sahne: { modelRevizyonId: 41, adimlar: [{ sira: 1, hareket: { ...hareket, yon: '-X' } }] },
    });
    await waitFor(() => { expect(yayinla.disabled).toBe(false); });
    expect(within(pencere).getByText(/^Taslak kaydedildi \d\d:\d\d$/)).toBeTruthy();
    // 4633: kayıtlı ve değişmemiş taslak yeniden kaydedilmez, onaydan sonra doğrudan yayınlanır.
    fireEvent.click(yayinla);
    const onay = await screen.findByRole('dialog', { name: 'Talimat yayınlansın mı?' });
    expect(onay.textContent).toContain('3. sürüm olarak yayınlanır');
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaydet ve yayınla' }));
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    expect(yazilan[1]).toEqual({ yayin: { opNo: 10, revizyonId: 71, taslakSurum: 1 } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('Resim sekmesinde düzenlenen fotoğrafın kopyası adıma eklenir ve taslakla kaydedilir (3846 dilim 2)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('tab', { name: /Resim/ }));
    const girdi1 = within(pencere).getByText('Fotoğraf çek').closest('label')?.querySelector('input');
    fireEvent.change(girdi1!, { target: { files: [new File(['x'], 'ORN-foto.jpg', { type: 'image/jpeg' })] } });
    const tuval = await within(pencere).findByLabelText(/Düzenlenen resim/);
    fireEvent.click(within(pencere).getByRole('button', { name: /Numara/ }));
    fireEvent.keyDown(tuval, { key: 'Enter' });
    fireEvent.click(within(pencere).getByRole('button', { name: /Kopyayı adıma ekle/ }));
    expect(await within(pencere).findByText(/Resim 1\. adıma eklendi \(1 \/ 5\)/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect((yazilan[0] as { adimlar: { medya: unknown[] }[] }).adimlar[0]?.medya).toEqual([{ ozet: 'b'.repeat(64), ad: 'ORN-foto-duzenli.png' }]);
  });

  it('Teknik resim sekmesinde yayındaki teknik resim açılır; sayfa Resim sekmesine geçer, kopyası adıma eklenir (3846)', async () => {
    const sahte = { drawImage: () => {}, fillRect: () => {}, clearRect: () => {}, strokeRect: () => {} };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(sahte as unknown as CanvasRenderingContext2D);
    const yazilan = kur(YAZAN, { yazmalar: {
      'GET /cizimler/malzemeler/11/belgeler': () => json(200, {
        belgeler: [{
          id: 7, ad: 'ORN-mil', tur: 'teknik-resim', resimNo: 'ORN-TR-001', surum: 1, kapak: false, revizyonlar: [{
            id: 12, sira: 1, harf: 'A', durum: 'yayinda', ozet: 'a'.repeat(64), dosyaAdi: 'ORN-TR-001.png', dosyaTuru: 'png', boyut: 100, not: null,
            yukleyenAd: null, yuklendi: '2026-11-29T08:00:00.000Z', yayinlayanAd: null, yayinlandi: null, onizlemeKareSayisi: 0, antetRev: 'C',
          }],
        }],
        oneriler: [], kucukResim: null,
      }),
      'GET /cizimler/7/revizyonlar/12/dosya': () => new Response(new Uint8Array([0]), { status: 200 }),
    } });
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('tab', { name: /Teknik/ }));
    await within(pencere).findByLabelText(/^Teknik resim: ORN-mil/);
    fireEvent.click(within(pencere).getByRole('button', { name: /Sayfanın tamamını aç/ }));
    expect(within(pencere).getByRole('tab', { name: /^Resim/ }).getAttribute('aria-selected')).toBe('true');
    expect(await within(pencere).findByLabelText(/Düzenlenen resim: ORN-mil-ORN-TR-001-revC-bolge\.png/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: /Kopyayı adıma ekle/ }));
    expect(await within(pencere).findByText(/Resim 1\. adıma eklendi/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect((yazilan[0] as { adimlar: { medya: unknown[] }[] }).adimlar[0]?.medya).toEqual([{ ozet: 'b'.repeat(64), ad: 'ORN-mil-ORN-TR-001-revC-bolge-duzenli.png' }]);
    // Teknik resim sekmesine dönünce açılan belge yerinde durur; Resim sekmesine dönünce bölge yeniden gelmez.
    fireEvent.click(within(pencere).getByRole('tab', { name: /Teknik/ }));
    expect(within(pencere).getByLabelText(/^Teknik resim: ORN-mil/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('tab', { name: /^Resim/ }));
    expect(within(pencere).queryByLabelText(/Düzenlenen resim/)).toBeNull();
  });

  it('Video sekmesi açılır; model tuvali yokken 3B kaynağı nedeniyle kapalı (3846 dilim 3)', async () => {
    kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('tab', { name: /Video/ }));
    expect(within(pencere).getByRole('tabpanel', { name: /Video/ })).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: /3B sahneden kaydet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).getByText(/^3B sahneden kaydet: /)).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: /Kopyayı adıma ekle/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('kesilen kopya eklenince asıl video adımdan kaldırılır; adımdaki öteki medya kalır ve kaldırma kaydı açar (3846 dilim 3)', async () => {
    video.destek = true;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:orn', revokeObjectURL: () => {} }));
    Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: () => Promise.resolve() });
    Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: () => {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const asilVideo = { ozet: 'c'.repeat(64), ad: 'ORN-mil.mp4', tur: 'video' as const, boyut: 100 };
    const baska = { ozet: 'd'.repeat(64), ad: 'ORN-pim.png', tur: 'resim' as const, boyut: 100 };
    const ilk = TALIMAT.surumler[0]!;
    const yazilan = kur(YAZAN, { talimat: { ...TALIMAT, surumler: [{ ...ilk, adimlar: [{ ...ilk.adimlar[0]!, medya: [asilVideo, baska] }, ilk.adimlar[1]!] }] } });
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('tab', { name: /Video/ }));
    vi.stubGlobal('fetch', ((f: typeof fetch) => (adres: string, o?: RequestInit) => (adres.includes('talimat-medyasi')
      ? Promise.resolve(new Response(new Blob(['x'], { type: 'video/mp4' }))) : f(adres, o)))(globalThis.fetch));
    fireEvent.click(within(pencere).getByRole('button', { name: /ORN-mil\.mp4/ }));
    const zaman = await within(pencere).findByRole('slider');
    fireEvent.change(zaman, { target: { value: '2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Başlangıç burası/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: /Kopyayı adıma ekle/ }));
    const kaldir = await within(pencere).findByRole('button', { name: /Asıl videoyu adımdan kaldır/ });
    const kaydet = within(pencere).getByRole('button', { name: 'Taslağı kaydet' }) as HTMLButtonElement;
    const medyasi = (g: unknown) => (g as { adimlar: { medya: { ozet: string; ad: string }[] }[] }).adimlar[0]?.medya;
    const kopya = { ozet: 'b'.repeat(64), ad: 'ORN-mil-kesik.mp4' };
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(medyasi(yazilan[0])).toEqual([{ ozet: asilVideo.ozet, ad: asilVideo.ad }, { ozet: baska.ozet, ad: baska.ad }, kopya]);
    await waitFor(() => { expect(kaydet.disabled).toBe(true); });
    fireEvent.click(kaldir);
    expect(within(pencere).getByText(/ORN-mil\.mp4 adımdan kaldırıldı/)).toBeTruthy();
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    expect(medyasi(yazilan[1])).toEqual([{ ozet: baska.ozet, ad: baska.ad }, kopya]);
    expect((yazilan[1] as { adimlar: { medya: unknown[] }[] }).adimlar[1]?.medya).toEqual([]);
  });

  it('parçayı çıkarınca hareketsiz kalan taslak sahnesiz kaydedilir (3846 1b)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    fireEvent.click(await within(pencere).findByRole('checkbox', { name: 'Parça 2' }));
    expect(within(pencere).getByText('3B hareketi olmayan taslak sahnesiz kaydedilir.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(sahnesi(yazilan[0])).toBeNull();
  });

  it('sahnede tıklanan parça etkin adıma girer; öneri en büyük parçayı gövde bırakıp kalanları adımlara dağıtır', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: /ADIM 2/ }));
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sahnede parça 3' }));
    expect((within(pencere).getByRole('checkbox', { name: 'Parça 3' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sırayı ve yönü öner' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    const g = sahnesi(yazilan[0])!;
    expect(g.adimlar.map((a) => [a.sira, a.hareket.parcalar, a.hareket.yon])).toEqual([[1, [1], '+Z'], [2, [2], '+X']]);
  });

  it('komut satırı: parça kayması adıma yazılır, patlatma kaydedilmez, geri al son değişikliği kaldırır; anlaşılmayan komut örnekle döner (3846)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('checkbox', { name: 'Parça 2' });
    const girdi = within(pencere).getByRole('textbox', { name: 'Komut' });
    const uygula = () => { fireEvent.click(within(pencere).getByRole('button', { name: 'Uygula' })); };
    const sonuc = () => within(pencere).getAllByRole('status').map((d) => d.textContent ?? '').join(' ');

    fireEvent.change(girdi, { target: { value: 'parcayi uc havaya kaldir' } });
    uygula();
    expect(sonuc()).toMatch(/Komut anlaşılmadı\. Örnek: parça 3 yukarı 20/);

    fireEvent.change(girdi, { target: { value: 'patlat 50' } });
    uygula();
    expect(sonuc()).toMatch(/Patlatma %50 \(yalnız görünüm, kaydedilmez\)/);
    expect((within(pencere).getByRole('button', { name: 'Taslağı kaydet' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(girdi, { target: { value: 'Parça 2 YUKARI 20' } });
    uygula();
    expect(sonuc()).toMatch(/Parça 2: yukarı \(\+Z\) 20 mm\./);
    expect(within(pencere).getByRole('button', { name: 'Parça parça' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(girdi, { target: { value: 'geri al' } });
    uygula();
    expect(sonuc()).toMatch(/Son değişiklik geri alındı/);
    expect(within(pencere).getByRole('button', { name: 'Hepsi tek yönden' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(girdi, { target: { value: '2 sola 15' } });
    uygula();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(sahnesi(yazilan[0])).toMatchObject({ adimlar: [{ sira: 1, hareket: { ...hareket, kaymalar: [{ parca: 1, x: -15, y: 0, z: 80 }] } }] });
  });

  it('parça parça: seçili parçanın giriş noktası X/Y/Z alanından yazılır; tek yöne dönünce kaymalar silinir (3846)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sahnede parça 3' }));
    expect((within(pencere).getByRole('checkbox', { name: 'Parça 3' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Parça parça' }));
    const x = () => within(pencere).getByRole('textbox', { name: 'X mm' }) as HTMLInputElement;
    expect(x().disabled).toBe(false);
    expect(x().value).toBe('0');
    fireEvent.change(x(), { target: { value: '12,5' } });
    fireEvent.blur(x());
    expect(within(pencere).getAllByRole('status').some((d) => d.textContent === 'Parça 3: X = 12,5 mm.')).toBe(true);
    expect(x().value).toBe('12,5');
    expect(within(pencere).getByText('X 12,5 · Y 0 · Z 80 mm')).toBeTruthy();
    fireEvent.change(x(), { target: { value: 'abc' } });
    fireEvent.blur(x());
    expect(x().value).toBe('12,5');
    expect(within(pencere).getByText('X için sayı yazın (örnek 12,5); değer değişmedi.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Hepsi tek yönden' }));
    expect(within(pencere).queryByRole('textbox', { name: 'X mm' })).toBeNull();
    expect(within(pencere).getByRole('button', { name: '+Z' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(pencere).getByRole('button', { name: 'Parça parça' }));
    expect(x().value).toBe('0');
    fireEvent.change(x(), { target: { value: '25' } });
    fireEvent.keyDown(x(), { key: 'Enter' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(sahnesi(yazilan[0])).toMatchObject({ adimlar: [{ sira: 1, hareket: { parcalar: [1, 2], kaymalar: [{ parca: 2, x: 25, y: 0, z: 80 }] } }] });
  });

  it('komut başka adımdaki parçayı bu adıma alır ve söyler; seç adım dışını uyarır; geri al sırayla boşalır; patlat görünüme gider (3846)', async () => {
    kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: /ADIM 2/ }));
    const girdi = within(pencere).getByRole('textbox', { name: 'Komut' });
    const komut = (m: string) => { fireEvent.change(girdi, { target: { value: m } }); fireEvent.click(within(pencere).getByRole('button', { name: 'Uygula' })); };
    const sonuc = () => within(pencere).getAllByRole('status').map((d) => d.textContent ?? '').join(' ');
    const kutu = (n: number) => (within(pencere).getByRole('checkbox', { name: `Parça ${String(n)}` }) as HTMLInputElement).checked;
    await within(pencere).findByRole('checkbox', { name: 'Parça 2' });
    expect(kutu(2)).toBe(false);

    komut('2 yukarı 10');
    expect(sonuc()).toMatch(/Parça 2: yukarı \(\+Z\) 10 mm\. Parça 2 başka adımdan bu adıma alındı\./);
    expect(kutu(2)).toBe(true);
    komut('2 sağa 5');
    expect(within(pencere).getByText('X 5 · Y 0 · Z 90 mm')).toBeTruthy();

    komut('seç 3');
    expect(sonuc()).toMatch(/Seçildi: Parça 3\. Parça 3 bu adımda girmiyor; taşımak için yön yazın\./);

    komut('geri al');
    expect(within(pencere).getByText('X 0 · Y 0 · Z 90 mm')).toBeTruthy();
    komut('geri al');
    expect(kutu(2)).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: /ADIM 1/ }));
    expect(kutu(2)).toBe(true);
    komut('geri al');
    expect(sonuc()).toMatch(/Geri alınacak değişiklik yok\./);

    komut('patlat 50');
    expect(pencere.querySelector('[data-patlatma]')?.getAttribute('data-patlatma')).toBe('0.5');
    komut('topla');
    expect(pencere.querySelector('[data-patlatma]')?.getAttribute('data-patlatma')).toBe('0');
  });

  it('Metin ve kontrol: adım taşınınca 3B hareket adımla gider, silinen adımın hareketi uyarıyla düşer; metin değişikliği aynı taslağa gider (3846 1b)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('checkbox', { name: 'Parça 2' });
    fireEvent.click(within(pencere).getByRole('tab', { name: /Metin ve kontrol/ }));
    const ayrinti = within(pencere).getByRole('region', { name: 'Adım ayrıntısı' });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Adımı aşağı taşı' }));
    fireEvent.click(within(pencere).getByRole('tab', { name: /3B hareket/ }));
    const serit = within(pencere).getByRole('list', { name: 'Talimat adımları' });
    expect(within(serit).getAllByRole('listitem').map((k) => k.textContent)).toEqual([
      expect.stringMatching(/Kapağı vidala.*hareket yok/), expect.stringMatching(/Gövdeye pimi tak.*1 parça · \+Z/),
    ]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect((yazilan[0] as { adimlar: { baslik: string }[] }).adimlar.map((a) => a.baslik)).toEqual(['Kapağı vidala', 'Gövdeye pimi tak']);
    expect(sahnesi(yazilan[0])?.adimlar).toEqual([{ sira: 2, hareket }]);

    fireEvent.click(within(pencere).getByRole('tab', { name: /Metin ve kontrol/ }));
    fireEvent.click(within(within(pencere).getByRole('region', { name: 'Talimat adımları' })).getByText('Gövdeye pimi tak'));
    const ayrinti2 = within(pencere).getByRole('region', { name: 'Adım ayrıntısı' });
    fireEvent.click(within(ayrinti2).getByRole('button', { name: 'Adımı sil' }));
    expect(within(pencere).getAllByRole('status').some((d) => d.textContent === 'Silinen 1 adımın 3B hareketi kaldırıldı.')).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    expect(yazilan[1]).toMatchObject({ taslakSurum: 1, adimlar: [{ baslik: 'Kapağı vidala' }], sahne: null });
    expect((yazilan[1] as { adimlar: unknown[] }).adimlar).toHaveLength(1);
  });

  it('başka sürümden açılmış taslak varken kayıt kapalı ve nedeni yazılır; kaydedilmemiş değişiklikle çıkış onay ister (3846 1b)', async () => {
    const baska: TalimatlarCevabi = { ...TALIMAT, taslak: { surum: 4, tabanSurum: 1, yazan: kisi, yazma: '2026-11-13T12:00:00.000Z', adimlar: TALIMAT.surumler[0]!.adimlar, koken: null } };
    kur(YAZAN, { talimat: baska });
    const pencere = await studyoAc('3B adım stüdyosu');
    const neden = await within(pencere).findByText(/Açık talimat taslağı 1\. sürümden açılmış/);
    expect(neden.closest('footer')?.textContent).toContain('Taslağı kaydet');
    expect(within(pencere).getByText(/başka taslak açık \(1\. sürümden\); yayındaki 2\. sürüm gösteriliyor/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '-X' }));
    expect((within(pencere).getByRole('button', { name: 'Taslağı kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' }).find((d) => d.textContent === 'Kapat')!);
    expect(within(pencere).getByText(/Kaydedilmemiş değişiklik var: önce Taslağı kaydet/)).toBeTruthy();
    expect(screen.getAllByRole('dialog').length).toBeGreaterThan(0);
  });

  it('kayıtlı taslakta değişiklik varken Kaydet ve yayınla önce kaydeder sonra yayınlar; Vazgeç hiçbir şey yazmaz (4633)', async () => {
    const kayitli: TalimatlarCevabi = { ...TALIMAT, taslak: { surum: 3, tabanSurum: 2, yazan: kisi, yazma: '2026-11-29T06:00:00.000Z', adimlar: TALIMAT.surumler[0]!.adimlar, koken: null } };
    const yazilan = kur(YAZAN, { talimat: kayitli });
    const pencere = await studyoAc('3B adım stüdyosu');
    const yayinla = await within(pencere).findByRole('button', { name: 'Kaydet ve yayınla' }) as HTMLButtonElement;
    expect(yayinla.disabled).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: '-X' }));
    expect(yayinla.disabled).toBe(false);
    fireEvent.click(yayinla);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Talimat yayınlansın mı?' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Talimat yayınlansın mı?' })).toBeNull(); });
    expect(yazilan).toHaveLength(0);
    fireEvent.click(yayinla);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Talimat yayınlansın mı?' })).getByRole('button', { name: 'Kaydet ve yayınla' }));
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    expect(yazilan[0]).toMatchObject({ taslakSurum: 3, sahne: { adimlar: [{ sira: 1, hareket: { ...hareket, yon: '-X' } }] } });
    expect(yazilan[1]).toEqual({ yayin: { opNo: 10, revizyonId: 71, taslakSurum: 1 } });
    await waitFor(() => { expect(screen.queryByText(/Talimat stüdyosu/)).toBeNull(); });
  });

  it('taslak kaydı reddedilirse yayınlanmaz ve hata gösterilir (4633)', async () => {
    const yazilan: unknown[] = [];
    kur(YAZAN, { yazmalar: {
      'POST /rota/urunler/11/talimat-taslak-kaydet': () => json(409, { kod: 'CAKISMA', mesaj: 'Talimat bu arada değişti.' }),
      'POST /rota/urunler/11/talimat-yayinla': (g) => { yazilan.push(g); return json(200, TALIMAT); },
    } });
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: '-X' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet ve yayınla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Talimat yayınlansın mı?' })).getByRole('button', { name: 'Kaydet ve yayınla' }));
    expect(await within(pencere).findByText(/Talimat bu arada değişti|yayınlanmadı/)).toBeTruthy();
    expect(yazilan).toHaveLength(0);
    expect(screen.getAllByRole('dialog').length).toBeGreaterThan(0);
  });

  it('kaydedilmemiş değişiklikle pencereyi kapatmak onay ister ve "Kaydetmeden çık" kapatır (3846 1b)', async () => {
    const kayitli: TalimatlarCevabi = { ...TALIMAT, taslak: { surum: 3, tabanSurum: 2, yazan: kisi, yazma: '2026-11-29T06:00:00.000Z', adimlar: TALIMAT.surumler[0]!.adimlar, koken: null } };
    kur(YAZAN, { talimat: kayitli });
    const pencere = await studyoAc('3B adım stüdyosu');
    const eksen = await within(pencere).findByRole('button', { name: '-X' });
    expect(kirliAdlar()).toEqual([]);
    fireEvent.click(eksen);
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' }).find((d) => d.textContent !== 'Kapat')!);
    expect(kirliAdlar()).toEqual(['OP 10 talimatı']);
    expect(await screen.findByText('Stüdyodaki değişiklikler taslağa kaydedilmedi. Çıkarsanız kaybolur.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => { expect(screen.queryByText(/Talimat stüdyosu/)).toBeNull(); });
    expect(kirliAdlar()).toEqual([]);
  });

  it('değişiklikten 60 sn sonra taslak kendiliğinden kaydedilir; yeni değişiklik süreyi baştan başlatır (4633)', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(pencere).getByRole('button', { name: '-X' }));
      await vi.advanceTimersByTimeAsync(40_000);
      fireEvent.click(within(pencere).getByRole('button', { name: '+Y' }));
      await vi.advanceTimersByTimeAsync(40_000);
      expect(yazilan).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(21_000);
    } finally { vi.useRealTimers(); }
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(sahnesi(yazilan[0])?.adimlar).toEqual([{ sira: 1, hareket: { ...hareket, yon: '+Y' } }]);
    expect(await within(pencere).findByText(/^Taslak kaydedildi \d\d:\d\d$/)).toBeTruthy();
    // Kendiliğinden kayıt sessizdir: elle kaydın uzun bildirimi çıkmaz, pencere açık kalır.
    expect(within(pencere).queryByText(/Taslak kaydedildi: metin, medya/)).toBeNull();
  });

  it('kayıt engeli varken kendiliğinden kayıt yapılmaz (4633)', async () => {
    const baska: TalimatlarCevabi = { ...TALIMAT, taslak: { surum: 4, tabanSurum: 1, yazan: kisi, yazma: '2026-11-13T12:00:00.000Z', adimlar: TALIMAT.surumler[0]!.adimlar, koken: null } };
    const yazilan = kur(YAZAN, { talimat: baska });
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByText(/Açık talimat taslağı 1\. sürümden açılmış/);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(pencere).getByRole('button', { name: '-X' }));
      await vi.advanceTimersByTimeAsync(120_000);
    } finally { vi.useRealTimers(); }
    expect(yazilan).toHaveLength(0);
  });

  it('Operatör ne görecek: kaydedilmemiş adımlar terminal listesi biçiminde açılır, resmi küçük resim olarak görünür (4633)', async () => {
    const resimli: TalimatlarCevabi = { ...TALIMAT, surumler: [{ ...TALIMAT.surumler[0]!, adimlar: [
      { ...adim(1, 'Gövdeye pimi tak'), metin: 'Pimi sonuna kadar it.', medya: [{ ozet: 'c'.repeat(64), ad: 'ORN-pim.png', tur: 'resim', boyut: 10 }] }, adim(2, 'Kapağı vidala'),
    ] }] };
    const yazilan = kur(YAZAN, { talimat: resimli });
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Operatör ne görecek' }));
    const onizleme = await screen.findByRole('dialog', { name: 'OP 10 · Operatör ne görecek' });
    expect(within(onizleme).getByText('Gövdeye pimi tak')).toBeTruthy();
    expect(within(onizleme).getByText('Pimi sonuna kadar it.')).toBeTruthy();
    expect(within(onizleme).getByText('Kapağı vidala')).toBeTruthy();
    // Terminaldeki gruplama: üretim aşamalı adımlar "Üretim sırasında" grubunda, zorunlu etiketiyle.
    const grup = within(onizleme).getByRole('region', { name: 'Üretim sırasında' });
    expect(within(grup).getAllByRole('listitem').filter((l) => l.classList.contains('tc-sh-oo-madde')).map((l) => l.querySelector('.tc-sh-oo-ad')?.textContent)).toEqual(['Gövdeye pimi tak', 'Kapağı vidala']);
    expect(within(grup).getAllByText('Zorunlu')).toHaveLength(2);
    expect(within(onizleme).queryByRole('region', { name: 'Başlamadan önce' })).toBeNull();
    const kucuk = within(onizleme).getByRole('button', { name: 'Resim 1: ORN-pim.png · büyüt' });
    expect(kucuk.querySelector('img')?.getAttribute('src')).toContain('c'.repeat(64));
    fireEvent.click(within(onizleme).getByRole('button', { name: 'Stüdyoya dön' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'OP 10 · Operatör ne görecek' })).toBeNull(); });
    expect(yazilan).toHaveLength(0);
  });

  it('taslağın sahnesi varsa stüdyo onu açar; taslağın adımları şeritte görünür (3846 1b)', async () => {
    const taslakli: TalimatlarCevabi = { ...TALIMAT, taslak: {
      surum: 3, tabanSurum: 2, yazan: kisi, yazma: '2026-11-29T06:00:00.000Z', adimlar: [adim(1, 'Gövdeye pimi tak'), adim(2, 'Kapağı vidala'), adim(3, 'Etiketi yapıştır')], koken: null,
      sahne: { modelRevizyonId: 41, adimlar: [{ sira: 3, hareket: { ...hareket, parcalar: [2], yon: '-Y' } }] },
    } };
    const yazilan = kur(YAZAN, { talimat: taslakli });
    const pencere = await studyoAc('3B adım stüdyosu');
    const serit = await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    expect(within(serit).getAllByRole('listitem').map((k) => k.textContent)).toEqual([
      expect.stringContaining('hareket yok'), expect.stringContaining('hareket yok'), expect.stringMatching(/Etiketi yapıştır.*1 parça · -Y/),
    ]);
    expect(within(pencere).getByText(/taslak/)).toBeTruthy();
    fireEvent.click(within(serit).getByRole('button', { name: /ADIM 3/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: '+X' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toMatchObject({ taslakSurum: 3, sahne: { adimlar: [{ sira: 3, hareket: { parcalar: [2], yon: '+X' } }] } });
  });

  it('yayında talimat yokken yazabilen stüdyoyu açar: Metin sekmesinde adım eklenir, ilk taslak sürümsüz kaydedilir (3846 b)', async () => {
    const bos: TalimatlarCevabi = { surumler: [], taslak: null };
    const yazilan = kur(YAZAN, { talimat: bos });
    const pencere = await studyoAc('3B adım stüdyosu');
    expect(within(pencere).getByText(/Talimat stüdyosu · yayında sürüm yok/)).toBeTruthy();
    expect(await within(pencere).findByText(/yayında talimat yok, ilk taslak burada yazılır/)).toBeTruthy();
    expect(within(pencere).getByRole('tab', { name: /Metin ve kontrol/ }).getAttribute('aria-selected')).toBe('true');
    expect(within(pencere).getByText('En az bir adım gerekir.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Adım ekle' }));
    fireEvent.change(within(pencere).getByLabelText(/^Başlık/), { target: { value: 'ORN pimi tak' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toMatchObject({ opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: [{ baslik: 'ORN pimi tak' }], sahne: null });
  });

  it('yayında talimat yokken yalnız okuyan stüdyo düğmesini görmez (3846 b)', async () => {
    kur({ ...OKUYAN, islemler: [...OKUYAN.islemler, 'geometri.oku'] }, { talimat: { surumler: [], taslak: null } });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    await within(panel).findByText(/Talimat yok: bu parçanın talimatı da/);
    expect(within(panel).queryByRole('button', { name: /3B/ })).toBeNull();
  });

  it('4210: parçasız adımda yön, mesafe ve süre kapalı, yapılacak iş yazılır; parça eklenince açılır', async () => {
    kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: /^ADIM 2/ }));
    const ileti = 'Hareket için önce bu adıma parça ekleyin: listeden kutuyu işaretleyin ya da sahnede parçaya tıklayın.';
    expect(within(pencere).getByText(ileti)).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: '+Z' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).getAllByRole('slider').filter((r) => (r as HTMLInputElement).disabled)).toHaveLength(2);
    // Sahne tembel yüklenir; dosyada ilk koşan test olduğunda düğmeler henüz yoktur (sıra tohumu 341445319).
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sahnede parça 3' }));
    expect(within(pencere).queryByText(ileti)).toBeNull();
    expect((within(pencere).getByRole('button', { name: '+Z' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('4210: parça parçada tek seçili parçanın ok tutamacı sahneye gider; bırakılan nokta sınırlanıp X/Y/Z kaydına yazılır', async () => {
    const yazilan = kur(YAZAN);
    const pencere = await studyoAc('3B adım stüdyosu');
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sahnede parça 3' }));
    expect(within(pencere).queryByRole('button', { name: /^Tutamaç/ })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Parça parça' }));
    const tutamac = within(pencere).getByRole('button', { name: /^Tutamaç/ });
    expect(tutamac.textContent).toBe('Tutamaç: parça 3 giriş 0 0 80');
    fireEvent.click(tutamac);
    expect(within(pencere).getByText('Parça 3: giriş noktası X 10 · Y -5 · Z 2000 mm.')).toBeTruthy();
    expect((within(pencere).getByRole('textbox', { name: 'X mm' }) as HTMLInputElement).value).toBe('10');
    expect(within(pencere).getByRole('button', { name: /^Tutamaç/ }).textContent).toBe('Tutamaç: parça 3 giriş 10 -5 2000');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(sahnesi(yazilan[0])).toMatchObject({ adimlar: [{ sira: 1, hareket: { parcalar: [1, 2], kaymalar: [{ parca: 2, x: 10, y: -5, z: 2000 }] } }] });
  });

  it('talimat yazma yetkisi olmayan sahneyi yalnız izler: düzenleme paneli ve kayıt yok', async () => {
    kur({ ...OKUYAN, islemler: [...OKUYAN.islemler, 'geometri.oku'] });
    const pencere = await studyoAc('3B sahneyi izle');
    await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    expect(pencere.querySelector('.tc-sh-salt')).not.toBeNull();
    expect(within(pencere).getByRole('note').textContent).toBe('Yalnız izleme: talimat yazma yetkiniz yok.');
    expect(within(pencere).queryByText(/Sahne telefonda yalnız izlenir/)).toBeNull();
    expect((await within(pencere).findByRole('button', { name: 'Sahnede parça 1' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('şablondan kopyalanan talimatta şablonun 3B hareketi adımlara uygulanır; parça seçilmeden kayıt kapalı kalır (3646)', async () => {
    const sh = (parcaSayisi: number) => ({ yon: '-Y' as const, mesafeMm: 60, sureSn: 2.4, sirali: true, parcaSayisi });
    const sablon: TalimatSablonuCevabi = { sablon: {
      id: 5, kod: 'TS-ORN', ad: 'Deneme şablon', sartname: null, aktif: true, surum: 1, adimSayisi: 2, kontrolSayisi: 0, resimSayisi: 0, videoSayisi: 0, operasyonTipi: null, emreGelir: false,
      adimlar: [{ ...adim(1, 'a'), sahneHareketi: null }, { ...adim(2, 'b'), sahneHareketi: sh(2) }],
    } };
    const kokenli: TalimatlarCevabi = { taslak: null, surumler: [{ ...TALIMAT.surumler[0]!, koken: { sablon: { id: 5, kod: 'TS-ORN', ad: 'Deneme şablon' }, surum: 1 } }] };
    const yazilan = kur(YAZAN, { talimat: kokenli, sablon });
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    const uygula = await within(pencere).findByRole('button', { name: 'Şablondan uygula (TS-ORN)' });
    await waitFor(() => { expect((uygula as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(uygula);
    fireEvent.click(await within(pencere).findByRole('button', { name: /ADIM 2/ }));
    expect(within(pencere).getByText('Şablon bu adım için 2 parça bekliyor; şimdi 0 seçili.')).toBeTruthy();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sahnede parça 3' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    const g = sahnesi(yazilan[0])!;
    expect(g.adimlar.map((a) => [a.sira, a.hareket.parcalar, a.hareket.yon, a.hareket.sirali, a.hareket.mesafeMm])).toEqual([[1, [1], '+Z', false, 80], [2, [2], '-Y', true, 60]]);
  });

  it('şablon uygulaması ezilecek hareketi ve atlanan adımı gösterir; onaylanmadan değişiklik olmaz, vazgeçilince kalır (3646)', async () => {
    const sh = (yon: '-Y' | '+Z', parcaSayisi: number) => ({ yon, mesafeMm: 60, sureSn: 2.4, sirali: false, parcaSayisi });
    const sablon: TalimatSablonuCevabi = { sablon: {
      id: 5, kod: 'TS-ORN', ad: 'Deneme şablon', sartname: null, aktif: true, surum: 2, adimSayisi: 3, kontrolSayisi: 0, resimSayisi: 0, videoSayisi: 0, operasyonTipi: null, emreGelir: false,
      adimlar: [{ ...adim(1, 'a'), sahneHareketi: sh('-Y', 1) }, { ...adim(2, 'b'), sahneHareketi: null }, { ...adim(3, 'c'), sahneHareketi: sh('+Z', 1) }],
    } };
    const kokenli: TalimatlarCevabi = { taslak: null, surumler: [{ ...TALIMAT.surumler[0]!, koken: { sablon: { id: 5, kod: 'TS-ORN', ad: 'Deneme şablon' }, surum: 1 } }] };
    kur(YAZAN, { talimat: kokenli, sablon });
    const pencere = await studyoAc('3B adım stüdyosu');
    await within(pencere).findByRole('list', { name: 'Talimat adımları' });
    const uygula = await within(pencere).findByRole('button', { name: 'Şablondan uygula (TS-ORN)' });
    await waitFor(() => { expect((uygula as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(uygula);
    const ozet = await within(pencere).findByRole('group', { name: 'Şablon uygulama özeti' });
    expect(ozet.textContent).toContain('Şablonda 2 hareketli adım var; 1 adıma uygulanacak, talimatta 2 adım var.');
    expect(ozet.textContent).toContain('1 hareketli şablon adımının talimatta karşılığı yok');
    expect(ozet.textContent).toContain('değişecek: 1.');
    expect(ozet.textContent).toContain('güncel sürümü 2');
    // Vazgeçince hiçbir şey değişmez: kayıtlı +Z yönü sürer.
    fireEvent.click(within(ozet).getByRole('button', { name: 'Vazgeç' }));
    expect(within(pencere).queryByRole('group', { name: 'Şablon uygulama özeti' })).toBeNull();
    expect(within(pencere).getByRole('button', { name: '+Z' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şablondan uygula (TS-ORN)' }));
    fireEvent.click(within(await within(pencere).findByRole('group', { name: 'Şablon uygulama özeti' })).getByRole('button', { name: 'Hareketleri uygula' }));
    expect(within(pencere).getByRole('button', { name: '-Y' }).getAttribute('aria-pressed')).toBe('true');
  });
});
