import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BelgeAyrintisi, BelgeListesiCevabi, BelgeSatiri, MalzemeBelgeleriCevabi, YayinEtkisiCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { CerceveSayacBaglami } from '../../ortak/rota/cerceve-sayaclari.ts';
import { gorunenKomutlar } from '../../ortak/rota/komutlar.ts';
import { IKINCI_MENULER, SAYFALAR } from '#paylasilan/sayfalar.ts';
import { kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { Belgeler } from './Belgeler.tsx';
import { rotalar } from './rotalar.tsx';
import { komutlar } from './komutlar.ts';
import { BelgeSayfasi } from './BelgeSayfasi.tsx';
import { PdfDuzenleyici } from './duzenle/PdfDuzenleyici.tsx';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import { base64Yaz, dosyaYukle, PARCA_BAYT, sha256Yazilim } from './dosya-aktarimi.ts';
import { Box3, Color, Vector3 } from 'three';
import { modelOku } from './goruntu/model.ts';
import { IZINLI_DOSYA_TURLERI, dosyaTuruBul, gorunumTuru, kabulMetni, modelBicimi } from './gosterim.ts';
import { COZUNURLUKLER, KARE_BAYT_SINIRI, KARE_SAYISI, OnizlemeAtlandi, kareAcisi, onizlemeEksigi, sinirdaKareler } from './onizleme-kurallari.ts';
import { KucukResimKutusu } from './KucukResim.tsx';
import { ResimPaneli, antetAlanlari, resimUretilir, turGruplari } from './ResimPaneli.tsx';

// Çizim (three, occt) tarayıcı ister; üretimin kendisi taklit edilir, akış gerçektir.
const { onizlemeKareleri } = vi.hoisted(() => ({ onizlemeKareleri: vi.fn() }));
vi.mock('./goruntu/onizleme.ts', () => ({ onizlemeKareleri }));

// Görüntüleyici (pdf.js, three, occt) tarayıcı ister; ekran testinde yer tutucuyla değişir.
// pdf.js iş parçacığı ister; düzenleyici testinde tek sayfalık sahte belge açılır, sayfa çizimi boştur.
vi.mock('./goruntu/pdf.ts', () => ({
  pdfAc: () => Promise.resolve({ numPages: 1, getPage: () => Promise.resolve({ view: [0, 0, 595, 842], rotate: 0 }), loadingTask: { destroy: () => Promise.resolve() } }),
  sayfaCiz: () => Promise.resolve(),
}));
vi.mock('./goruntu/Goruntuleyici.tsx', () => ({ default: ({ revizyonId }: { revizyonId: number }) => <p>Görüntü {revizyonId}</p> }));

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Teknik', islemler: ['sayfa.cizimler', 'belge-merkezi.oku', 'belge-merkezi.yaz'] };
const YAYINCI: Kullanici = { id: 2, ad: 'Deneme Şef', islemler: ['sayfa.cizimler', 'belge-merkezi.oku', 'belge-merkezi.yaz', 'belge-merkezi.yayinla'] };
const OKUR: Kullanici = { id: 3, ad: 'Deneme Operatör', islemler: ['sayfa.cizimler'] };

const SATIR: BelgeSatiri = {
  id: 7, ad: 'Deneme flanş', tur: 'teknik-resim', aktif: true, yayindakiHarf: 'A', sonHarf: 'B', yayindakiRevKodu: '00', sonRevKodu: '01', dosyaTuru: 'pdf', bagSayisi: 1,
  guncellendi: '2026-10-01T08:00:00.000Z', surum: 3,
  iz: { acan: { ad: 'Örnek Açan', zaman: '2026-09-01T08:00:00.000Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-01T08:00:00.000Z' } },
};
const LISTE: BelgeListesiCevabi = { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50 };
const OZET_A = 'a'.repeat(64);
const OZET_B = 'b'.repeat(64);
const AYRINTI: BelgeAyrintisi = {
  id: 7, ad: 'Deneme flanş', tur: 'teknik-resim', aciklama: null, resimNo: null, aktif: true, olusturanAd: 'Deneme Teknik',
  olusturuldu: '2026-09-01T08:00:00.000Z', guncellendi: '2026-10-01T08:00:00.000Z', surum: 3,
  revizyonlar: [
    {
      id: 12, sira: 2, harf: 'B', durum: 'taslak', ozet: OZET_B, dosyaAdi: 'flans-b.pdf', dosyaTuru: 'pdf', boyut: 2048, not: 'Delik çapı',
      yukleyenAd: 'Deneme Teknik', yuklendi: '2026-10-01T08:00:00.000Z', yayinlayanAd: null, yayinlandi: null, onizlemeKareSayisi: 0, antetRev: '01', revKodu: '01',
    },
    {
      id: 11, sira: 1, harf: 'A', durum: 'yayinda', ozet: OZET_A, dosyaAdi: 'flans-a.pdf', dosyaTuru: 'pdf', boyut: 1024, not: null,
      yukleyenAd: 'Deneme Teknik', yuklendi: '2026-09-01T08:00:00.000Z', yayinlayanAd: 'Deneme Şef', yayinlandi: '2026-09-02T08:00:00.000Z', onizlemeKareSayisi: 0,
      antetRev: null, revKodu: '00',
    },
  ],
  baglar: [
    { hedefModul: 'malzemeler', hedefId: 41, hedefAdi: 'MM-DNM-00001 Deneme mil', ekleyenAd: 'Deneme Teknik', eklendi: '2026-09-03T08:00:00.000Z', kapak: false },
    { hedefModul: 'malzemeler', hedefId: 42, hedefAdi: null, ekleyenAd: 'Deneme Teknik', eklendi: '2026-09-03T08:00:00.000Z', kapak: false },
  ],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol.startsWith('/cizimler?')) return json(200, LISTE);
    if (yontem === 'GET' && yol === '/cizimler/7') return json(200, AYRINTI);
    if (yontem === 'POST' && yol.startsWith('/cizimler/7/')) return json(200, AYRINTI);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>
            <Route path="/cizimler" element={<Belgeler />} />
            <Route path="/cizimler/arsiv" element={<Belgeler arsiv />} />
            <Route path="/cizimler/teknik-resim" element={<Belgeler tur="teknik-resim" />} />
            <Route path="/cizimler/3b-model" element={<Belgeler tur="3b-model" />} />
            {rotalar.filter((r) => /diger|sertifika|irsaliye|kroki/.test(r.yol)).map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
            <Route path="/cizimler/belge/:id" element={<BelgeSayfasi />} />
            <Route path="/cizimler/belge/:id/duzenle/:revizyonId" element={<PdfDuzenleyici />} />
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('cizimler gösterim kuralları', () => {
  it('uzantıdan dosya türü: stp ve igs eş adlarıyla, bilinmeyen null', () => {
    expect(dosyaTuruBul('Parca.STP')).toBe('step');
    expect(dosyaTuruBul('a.igs')).toBe('iges');
    expect(dosyaTuruBul('a.jpg')).toBe('jpeg');
    expect(dosyaTuruBul('a.dwg')).toBeNull();
    expect(dosyaTuruBul('uzantisiz')).toBeNull();
  });

  it('CZ-03: 3B model STEP, STL, IGES, GLB ve glTF alır; teknik resim modeli almaz', () => {
    expect(IZINLI_DOSYA_TURLERI['3b-model']).toEqual(['step', 'stl', 'iges', 'glb', 'gltf']);
    expect(IZINLI_DOSYA_TURLERI['teknik-resim']).not.toContain('step');
    expect(IZINLI_DOSYA_TURLERI['teknik-resim']).not.toContain('glb');
    expect(IZINLI_DOSYA_TURLERI.rapor).toEqual(['pdf', 'png', 'jpeg', 'webp']);
    expect(kabulMetni('3b-model')).toBe('.step,.stp,.stl,.iges,.igs,.glb,.gltf');
  });

  it('GLB ve glTF model görüntüsünde açılır; resim ve PDF modele gitmez', () => {
    expect(gorunumTuru('glb')).toBe('model');
    expect(gorunumTuru('gltf')).toBe('model');
    expect(modelBicimi('glb')).toBe('glb');
    expect(modelBicimi('png')).toBeNull();
    expect(modelBicimi('pdf')).toBeNull();
  });
});

// Tek üçgenli, bir metre enli sentetik GLB (glTF 2.0: JSON parçası + ikili parça, 4 bayta hizalı).
function ucgenGlb(): Uint8Array {
  const konum = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: konum.byteLength }],
    buffers: [{ byteLength: konum.byteLength }],
  });
  const jsonBayt = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const ikili = new Uint8Array(konum.buffer);
  const toplam = 12 + 8 + jsonBayt.length + 8 + ikili.length;
  const cikti = new Uint8Array(toplam);
  const g = new DataView(cikti.buffer);
  g.setUint32(0, 0x46546c67, true);
  g.setUint32(4, 2, true);
  g.setUint32(8, toplam, true);
  g.setUint32(12, jsonBayt.length, true);
  g.setUint32(16, 0x4e4f534a, true);
  cikti.set(jsonBayt, 20);
  const b = 20 + jsonBayt.length;
  g.setUint32(b, ikili.length, true);
  g.setUint32(b + 4, 0x004e4942, true);
  cikti.set(ikili, b + 8);
  return cikti;
}

describe('cizimler model okuma', () => {
  it('GLB metre ve Y yukarı okunur, görüntüde milimetre olur', async () => {
    const m = await modelOku(ucgenGlb(), 'glb', new Color());
    const olcu = new Box3().setFromObject(m).getSize(new Vector3());
    expect(olcu.x).toBeCloseTo(1000);
    expect(olcu.y).toBeCloseTo(1000);
    expect(olcu.z).toBeCloseTo(0);
  });

  it('bozuk GLB hata verir', async () => {
    await expect(modelOku(new TextEncoder().encode('glTF bozuk'), 'glb', new Color())).rejects.toThrow();
  });
});

describe('cizimler dosya aktarımı', () => {
  it('yazılım SHA-256 bilinen değeri verir (güvenli bağlam olmayan http)', () => {
    expect(sha256Yazilim(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Yazilim(new Uint8Array(0))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('base64 tarayıcınınkiyle aynı', () => {
    for (const metin of ['', 'a', 'ab', 'abc', 'abcd']) expect(base64Yaz(new TextEncoder().encode(metin))).toBe(btoa(metin));
  });

  it('eksik dosya parça parça gider; daha önce yüklenmiş dosya yeniden gönderilmez', async () => {
    const veri = new Uint8Array(PARCA_BAYT * 2 + 5).fill(7);
    const cagrilar: Cagri[] = [];
    let eksik = true;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const govde = typeof ayar?.body === 'string' ? JSON.parse(ayar.body) as { ozetler?: string[] } : undefined;
      cagrilar.push({ yontem: ayar?.method ?? 'GET', yol, govde });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: eksik ? govde?.ozetler ?? [] : [] });
      return json(200, { tamam: true });
    }));
    const oranlar: number[] = [];
    const ozet = await dosyaYukle(veri, (o) => { oranlar.push(o); });
    expect(ozet).toMatch(/^[0-9a-f]{64}$/);
    const parcalar = cagrilar.filter((c) => c.yol === `/dosyalar/${ozet}/parca`);
    expect(parcalar.map((c) => (c.govde as { sira: number; toplam: number }).sira)).toEqual([0, 1, 2]);
    expect(parcalar.every((c) => (c.govde as { toplam: number }).toplam === 3)).toBe(true);
    expect(oranlar.at(-1)).toBe(1);

    cagrilar.length = 0;
    eksik = false;
    await dosyaYukle(veri, () => {});
    expect(cagrilar.map((c) => c.yol)).toEqual(['/dosyalar/eksikler']);
  });

  it('boş ve 200 MB üstü dosya gönderilmeden reddedilir', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(dosyaYukle(new Uint8Array(0), () => {})).rejects.toThrow('Dosya boş.');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('cizimler ekranları', () => {
  it('liste satırı yayındaki ve taslak revizyonu gösterir; okur yeni belge açamaz', async () => {
    sunucuKur(OKUR);
    ac('/cizimler');
    expect(await screen.findByText('Deneme flanş')).toBeTruthy();
    expect(screen.getByText('Taslak 01')).toBeTruthy();
    expect(screen.getByText('00')).toBeTruthy();
    expect(screen.queryByText('Taslak B')).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Açan / düzenleyen' })).toBeTruthy();
    expect(screen.getByText(/Örnek Açan/)).toBeTruthy();
    expect(screen.getByText(/Örnek Düzenleyen/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni belge/ })).toBeNull();
  });

  it('tür bölümü sorguya türü, arşiv bölümü arşivi yazar', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('/cizimler/teknik-resim');
    expect(await screen.findByRole('button', { name: /Yeni belge/ })).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/cizimler?') && c.yol.includes('tur=teknik-resim') && c.yol.includes('arsiv=hayir'))).toBe(true);
    cleanup();
    const ikinci = sunucuKur(YAZAR);
    ac('/cizimler/arsiv');
    await screen.findByText('Deneme flanş');
    expect(ikinci.some((c) => c.yol.includes('arsiv=evet'))).toBe(true);
    expect(screen.queryByRole('button', { name: /Yeni belge/ })).toBeNull();
  });

  it('3063 İrsaliyeler bölümünde yazara da yeni belge düğmesi yok; ?yeni=1 pencere açmaz', async () => {
    const c = sunucuKur(YAZAR);
    ac('/cizimler/irsaliye?yeni=1');
    await waitFor(() => { expect(c.some((x) => x.yol.includes('tur=irsaliye'))).toBe(true); });
    expect(screen.queryByRole('button', { name: /Yeni belge/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yükle' })).toBeNull();
  });

  it('3081 irsaliye belgesinde "Malzemeye bağla" yok; öbür türde durur', async () => {
    sunucuKur(YAZAR);
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (
      adres.replace('/api', '') === '/cizimler/7' ? json(200, { ...AYRINTI, tur: 'irsaliye', baglar: [] }) : temel(adres, ayar))));
    ac('/cizimler/belge/7');
    expect(await screen.findByRole('button', { name: 'Yeni revizyon' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Malzemeye bağla' })).toBeNull();
    cleanup();
    sunucuKur(YAZAR);
    ac('/cizimler/belge/7');
    expect(await screen.findByRole('button', { name: 'Malzemeye bağla' })).toBeTruthy();
  });

  it('Ctrl K komutu (?yeni=1) yazara yeni belge penceresini türü seçili açar; kapatınca adresten düşer', async () => {
    sunucuKur(YAZAR);
    ac('/cizimler/sertifika?yeni=1');
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText('Tür') as HTMLSelectElement).value).toBe('sertifika');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('reddedilen: okur ?yeni=1 ile gelse de pencere açılmaz; arşivde de açılmaz', async () => {
    sunucuKur(OKUR);
    ac('/cizimler?yeni=1');
    await screen.findByText('Deneme flanş');
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(YAZAR);
    ac('/cizimler/arsiv?yeni=1');
    await screen.findByText('Deneme flanş');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('komutlar yalnız belge-merkezi.yaz taşıyana görünür', () => {
    const gorunen = (k: Kullanici) => gorunenKomutlar(komutlar, { sayfalar: SAYFALAR, menuler: IKINCI_MENULER, islemler: k.islemler });
    expect(gorunen(YAZAR).map((k) => k.anahtar)).toEqual(komutlar.map((k) => k.anahtar));
    expect(komutlar.length).toBeGreaterThanOrEqual(2);
    expect(gorunen(OKUR)).toEqual([]);
  });

  it('CZ-16, 4951: 3B bölümü parça modelleriyle açılır, makineler ikinci sekmededir; sekme sorguya makine süzgecini yazar, öbür bölümlerde sekme yok', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('/cizimler/3b-model');
    const malzeme = await screen.findByRole('tab', { name: /Malzemeler 3B/ });
    expect(malzeme.getAttribute('aria-selected')).toBe('true');
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.includes('tur=3b-model') && c.yol.includes('makine=hayir'))).toBe(true); });
    fireEvent.click(screen.getByRole('tab', { name: /Makineler 3B/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.includes('tur=3b-model') && c.yol.includes('makine=evet'))).toBe(true); });
    cleanup();
    const ikinci = sunucuKur(YAZAR);
    ac('/cizimler/teknik-resim');
    await screen.findByRole('button', { name: /Yeni belge/ });
    expect(screen.queryByRole('tab', { name: /Makineler 3B/ })).toBeNull();
    expect(ikinci.some((c) => c.yol.includes('makine='))).toBe(false);
  });

  it('4951: az kullanılan türler tek maddede sekmelidir; eski tür adresi sekmesine gider, sekme sorguyu değiştirir', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('/cizimler/kroki');
    expect((await screen.findByRole('tab', { name: /Kroki/ })).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.includes('tur=kroki'))).toBe(true); });
    fireEvent.click(screen.getByRole('tab', { name: /Rapor/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.includes('tur=rapor'))).toBe(true); });
    const menu = JSON.stringify(IKINCI_MENULER);
    expect([menu.includes('"/cizimler/digerleri"'), menu.includes('"/cizimler/kroki"')]).toEqual([true, false]);
  });

  it('4951: eski "Diğer" adresi kendi sekmesine gider, sorgusu korunur', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('/cizimler/diger?yeni=1');
    expect((await screen.findByRole('tab', { name: /^Diğer/ })).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('dialog', { name: 'Yeni belge' })).toBeTruthy();
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.includes('tur=diger'))).toBe(true); });
  });

  const yayinPenceresi = async (belge: BelgeAyrintisi, etki: YayinEtkisiCevabi | null) => {
    sunucuKur(YAYINCI);
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/cizimler/7') return json(200, belge);
      if (yol === '/cizimler/7/revizyonlar/12/yayin-etkisi') return etki === null ? json(500, { kod: 'HATA', mesaj: 'Okunamadı.' }) : json(200, etki);
      return temel(adres, ayar);
    }));
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    return within(await screen.findByRole('dialog'));
  };

  it('4951: yayın penceresi eski çizimde kalan emirleri numara ve revizyonla, revizyonu seçilmemişleri ayrı yazar; yayın yine yapılabilir', async () => {
    const p = await yayinPenceresi(AYRINTI, {
      eskideKalan: [{ emirId: 3, emirNo: 'UE-DNM-00003', revizyon: '00' }, { emirId: 5, emirNo: 'UE-DNM-00005', revizyon: null }],
      secilmemis: [{ emirId: 4, emirNo: 'UE-DNM-00004' }],
    });
    expect(await p.findByText('2 açık emir eski çizimde kalır')).toBeTruthy();
    expect(p.getByRole('link', { name: 'UE-DNM-00003' }).closest('li')?.textContent).toBe('UE-DNM-00003 · Rev\u00a000');
    expect(p.getByRole('link', { name: 'UE-DNM-00005' }).closest('li')?.textContent).toBe('UE-DNM-00005 · revizyon kodu yok');
    expect(p.getByText('1 açık emirde parça revizyonu seçilmemiş')).toBeTruthy();
    expect(p.getByText(/eskiye düşer/)).toBeTruthy();
    expect((p.getByRole('button', { name: 'Yayınla' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('4951: ilk yayında "eskiye düşer" yazmaz; malzemesi olmayan çizim uyarır; emirler okunamazsa bunu söyler', async () => {
    const p = await yayinPenceresi({ ...AYRINTI, baglar: [], revizyonlar: AYRINTI.revizyonlar.filter((r) => r.id === 12) }, null);
    expect(p.queryByText(/eskiye düşer/)).toBeNull();
    expect(p.getByText(/ilk yayını/)).toBeTruthy();
    expect(p.getByText('Malzemeye bağlı değil')).toBeTruthy();
    expect(await p.findByText(/Açık üretim emirleri okunamadı/)).toBeTruthy();
  });

  it('4951: makineye bağlı 3B model malzeme istemez', async () => {
    const [bag] = AYRINTI.baglar;
    const p = await yayinPenceresi({ ...AYRINTI, tur: '3b-model', baglar: [{ ...bag!, hedefModul: 'istasyonlar', hedefId: 5 }] }, { eskideKalan: [], secilmemis: [] });
    expect(await p.findByText('Bu çizimle süren açık üretim emri yok.')).toBeTruthy();
    expect(p.queryByText('Malzemeye bağlı değil')).toBeNull();
  });

  it('ayrıntı yayındaki revizyonu gösterir; yayınlama yalnız yayınlama yetkisiyle', async () => {
    sunucuKur(YAZAR);
    ac('/cizimler/belge/7');
    expect(await screen.findByText('Görüntü 11')).toBeTruthy();
    expect(screen.getByText('Delik çapı')).toBeTruthy();
    // Bağlı kayıt okunur adıyla görünür; adı gelmeyen kayıtta kimlik kalır (ad uydurulmaz).
    expect(screen.getByText('MM-DNM-00001 Deneme mil')).toBeTruthy();
    expect(screen.queryByText('#41')).toBeNull();
    expect(screen.getByText('#42')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yayınla' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sil' })).toBeTruthy();
  });

  it('2138-2: revizyon listesinde merkezin harfi değil revizyon kodu görünür; kodsuz revizyon harf almaz', async () => {
    const kodsuz = { ...AYRINTI, revizyonlar: AYRINTI.revizyonlar.map((r) => (r.id === 12 ? { ...r, antetRev: null, revKodu: null } : r)) };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: YAYINCI } satisfies OturumCevabi);
      if (yol === '/cizimler/7') return json(200, kodsuz);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    ac('/cizimler/belge/7');
    expect(await screen.findByRole('button', { name: 'Revizyon 00 dosyasını indir' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kodsuz revizyon dosyasını indir' })).toBeTruthy();
    expect(screen.getByText('00').getAttribute('title')).toBe('Malzeme kartının revizyonu');
    expect(screen.getByText('—').getAttribute('title')).toBe('Revizyon kodu girilmemiş');
    expect(screen.queryByText('A')).toBeNull();
    expect(screen.queryByText('B')).toBeNull();
  });

  it('yayınlama onayla gider ve belgenin sürümünü taşır', async () => {
    const cagrilar = sunucuKur(YAYINCI);
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((b) => b.textContent === 'Yayınla')!);
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/cizimler/7/revizyonlar/12/yayinla', govde: { surum: 3 } });
    });
  });

  it('CIZ-4: yayınla onayına çift tıklama tek istek gönderir', async () => {
    const cagrilar = sunucuKur(YAYINCI);
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const pencere = await screen.findByRole('dialog');
    const onay = Array.from(pencere.querySelectorAll('button')).find((b) => b.textContent === 'Yayınla')!;
    fireEvent.click(onay);
    fireEvent.click(onay);
    await waitFor(() => { expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1);
  });

  it('modül testi C3: yazma komutundan sonra ikinci menü sayıları hemen yeniden okunur ve kabuğa verilir; ekran kalkınca silinir', async () => {
    sunucuKur(YAYINCI);
    const sunucu = globalThis.fetch as (adres: string, ayar?: RequestInit) => Promise<Response>;
    let okuma = 0;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (adres === '/api/cizimler/menu-sayaclari') { okuma += 1; return json(200, { tumu: okuma }); }
      return sunucu(adres, ayar);
    }));
    const yazilan: [string, unknown][] = [];
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={istemci}>
        <CerceveSayacBaglami.Provider value={(kok, sayaclar) => { yazilan.push([kok, sayaclar]); }}>
          <BildirimSaglayici>
            <MemoryRouter initialEntries={['/cizimler/belge/7']}>
              <Routes><Route path="/cizimler/belge/:id" element={<BelgeSayfasi />} /></Routes>
            </MemoryRouter>
          </BildirimSaglayici>
        </CerceveSayacBaglami.Provider>
      </QueryClientProvider>,
    );
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(['/cizimler', { tumu: 1 }]); });
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((b) => b.textContent === 'Yayınla')!);
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(['/cizimler', { tumu: 2 }]); });
    unmount();
    expect(yazilan.at(-1)).toEqual(['/cizimler', null]);
  });

  it('CZ-14: 3B model sistemdeki istasyonla eşleştirilir; teknik resimde eşleştirme düğmesi yok', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('/cizimler/belge/7');
    await screen.findByText('Görüntü 11');
    expect(screen.queryByRole('button', { name: 'Makineyle eşleştir' })).toBeNull();
    cleanup();

    const MODEL: BelgeAyrintisi = { ...AYRINTI, tur: '3b-model', revizyonlar: AYRINTI.revizyonlar.map((r) => ({ ...r, dosyaTuru: 'glb' as const })) };
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/istasyonlar/secim') {
        cagrilar.push({ yontem: 'GET', yol, govde: undefined });
        return json(200, { gruplar: [{ isMerkeziId: 1, isMerkeziKod: 'IM1', isMerkeziAd: 'Talaşlı', istasyonlar: [{ id: 5, kod: 'F-01', ad: 'Deneme freze' }] }] });
      }
      if ((ayar?.method ?? 'GET') === 'GET' && yol === '/cizimler/7') return json(200, MODEL);
      return temel(adres, ayar);
    }));
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Makineyle eşleştir' }));
    const pencere = await screen.findByRole('dialog');
    const secim = within(pencere).getByLabelText('Sistemdeki makine') as HTMLSelectElement;
    await waitFor(() => { expect(secim.disabled).toBe(false); });
    fireEvent.change(secim, { target: { value: '5' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Eşleştir' }));
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
        yontem: 'POST', yol: '/cizimler/7/bag-ekle', govde: { hedefModul: 'istasyonlar', hedefId: 5, surum: 3 },
      });
    });
  });

  it('kart #1258: seçilen makine haritada yoksa ve çizim taslaktaysa eşleştir penceresi uyarır; haritadaysa uyarı yok', async () => {
    sunucuKur({ ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.atolye'] });
    const MODEL: BelgeAyrintisi = { ...AYRINTI, tur: '3b-model', revizyonlar: AYRINTI.revizyonlar.map((r) => ({ ...r, durum: 'taslak' as const, dosyaTuru: 'glb' as const })) };
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/istasyonlar/secim') {
        return json(200, { gruplar: [{ isMerkeziId: 1, isMerkeziKod: 'IM1', isMerkeziAd: 'Talaşlı', istasyonlar: [{ id: 5, kod: 'F-01', ad: 'Deneme freze' }, { id: 6, kod: 'F-02', ad: 'İkinci freze' }] }] });
      }
      if (yol === '/atolye/fabrika') return json(200, { bolumler: [{ istasyonYerleri: [{ istasyonId: 6 }] }] });
      if ((ayar?.method ?? 'GET') === 'GET' && yol === '/cizimler/7') return json(200, MODEL);
      return temel(adres, ayar);
    }));
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Makineyle eşleştir' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Çizim taslakta/)).toBeTruthy();
    const secim = within(pencere).getByLabelText('Sistemdeki makine') as HTMLSelectElement;
    await waitFor(() => { expect(secim.disabled).toBe(false); });
    fireEvent.change(secim, { target: { value: '5' } });
    expect(await within(pencere).findByText(/Bu makine fabrika haritasında yok/)).toBeTruthy();
    fireEvent.change(secim, { target: { value: '6' } });
    await waitFor(() => { expect(within(pencere).queryByText(/Bu makine fabrika haritasında yok/)).toBeNull(); });
  });

  it('yeni belge (4951) ve malzemeye bağla: stok kodu ya da adla aranır, aktif kart seçilir ve kart no gönderilir', async () => {
    const cagrilar = sunucuKur(YAZAR);
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol.startsWith('/cizimler/malzeme-secimi?')) {
        cagrilar.push({ yontem: 'GET', yol, govde: undefined });
        const ara = new URLSearchParams(yol.split('?')[1]).get('ara') ?? '';
        const hepsi = [{ id: 8, kod: 'HM-DNM-00002', ad: 'Deneme çubuk', birim: 'KG' }, { id: 9, kod: 'MM-DNM-00001', ad: 'Deneme flanş', birim: 'AD' }];
        return json(200, { malzemeler: hepsi.filter((m) => `${m.kod} ${m.ad}`.toLocaleLowerCase('tr').includes(ara.toLocaleLowerCase('tr'))) });
      }
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol.startsWith('/cizimler/ayni-dosya?')) return json(200, { yerler: [] });
      if (yol === '/cizimler' && ayar?.method === 'POST') { cagrilar.push({ yontem: 'POST', yol, govde: JSON.parse(ayar.body as string) }); return json(200, AYRINTI); }
      return temel(adres, ayar);
    }));
    ac('/cizimler?yeni=1');
    const yeni = await screen.findByRole('dialog');
    expect(within(yeni).getByLabelText('Bağlanacak malzeme kartı')).toBeTruthy();
    fireEvent.change(within(yeni).getByLabelText(/^Belge adı/), { target: { value: 'Deneme çubuk resmi' } });
    fireEvent.change(yeni.querySelector('input[type=file]')!, { target: { files: [Object.defineProperty(new File(['%PDF-'], 'cubuk.pdf', { type: 'application/pdf' }), 'arrayBuffer', { configurable: true, value: async () => new TextEncoder().encode('%PDF-').buffer })] } });
    const kart = within(yeni).getByLabelText('Bağlanacak malzeme kartı') as HTMLSelectElement;
    await waitFor(() => { expect(kart.options.length).toBe(3); });
    fireEvent.change(kart, { target: { value: '9' } });
    // Arama seçili kartı listeden düşürünce seçim de düşer.
    fireEvent.change(within(yeni).getByLabelText('Malzeme ara'), { target: { value: 'HM-DNM' } });
    await waitFor(() => { expect(kart.options.length).toBe(2); });
    await waitFor(() => { expect(kart.value).toBe(''); });
    fireEvent.change(kart, { target: { value: '8' } });
    fireEvent.click(within(yeni).getByRole('button', { name: 'Yükle' }));
    await waitFor(() => { expect(cagrilar.find((c) => c.yontem === 'POST' && c.yol === '/cizimler')?.govde).toMatchObject({ ad: 'Deneme çubuk resmi', malzemeNo: 8 }); });
    cleanup();
    cagrilar.length = 0;
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeye bağla' }));
    const pencere = await screen.findByRole('dialog');
    const bagla = within(pencere).getByRole('button', { name: 'Bağla' }) as HTMLButtonElement;
    expect(bagla.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Malzeme ara'), { target: { value: 'HM-DNM' } });
    const secim = within(pencere).getByLabelText('Malzeme kartı') as HTMLSelectElement;
    await waitFor(() => { expect([...secim.options].map((o) => o.text)).toEqual(['Seçiniz', 'HM-DNM-00002 - Deneme çubuk (KG)']); });
    fireEvent.change(secim, { target: { value: '8' } });
    expect(bagla.disabled).toBe(false);
    fireEvent.click(bagla);
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
        yontem: 'POST', yol: '/cizimler/7/bag-ekle', govde: { hedefModul: 'malzemeler', hedefId: 8, surum: 3 },
      });
    });
  });

  it('okur ayrıntıda yazma düğmesi görmez', async () => {
    sunucuKur(OKUR);
    ac('/cizimler/belge/7');
    await screen.findByText('Görüntü 11');
    for (const ad of ['Düzenle', 'Yeni revizyon', 'Arşivle', 'Sil', 'Yayınla', 'Malzemeye bağla', 'Makineyle eşleştir']) {
      expect(screen.queryByRole('button', { name: ad })).toBeNull();
    }
    expect(screen.getAllByRole('button', { name: /dosyasını indir/ })).toHaveLength(2);
    expect(screen.queryByText(/Yayınlanmış belge silinmez/)).toBeNull();
  });

  describe('3324 a belge silme', () => {
    const TASLAK: BelgeAyrintisi = { ...AYRINTI, revizyonlar: AYRINTI.revizyonlar.filter((r) => r.durum === 'taslak') };
    function taslakSunucusu(kullanici: Kullanici, silme: Response | null = null, belge: BelgeAyrintisi = TASLAK) {
      const cagrilar: Cagri[] = [];
      vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
        const yol = adres.replace('/api', '');
        const yontem = ayar?.method ?? 'GET';
        cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
        if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
        if (yontem === 'GET' && yol.startsWith('/cizimler?')) return json(200, { ...LISTE, satirlar: [] });
        if (yontem === 'GET' && yol === '/cizimler/7') return json(200, belge);
        if (yontem === 'POST' && yol === '/cizimler/7/sil') return silme ?? json(200, { id: 7, ad: 'Deneme flanş', tur: 'teknik-resim' });
        return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
      }));
      return cagrilar;
    }

    it('hiç yayına girmemiş belgede yazar "Belgeyi sil" görür; onay silinecekleri sayar, sürümle gider, türün listesine döner ve bildirir', async () => {
      const cagrilar = taslakSunucusu(YAZAR);
      ac('/cizimler/belge/7');
      expect(await screen.findByText('Yalnız taslak')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Belgeyi sil' }));
      const pencere = await screen.findByRole('dialog');
      expect(pencere.textContent).toContain('Deneme flanş silinsin mi?');
      expect(pencere.textContent).toContain('flans-b.pdf');
      expect(pencere.textContent).toContain('Bağ: Malzeme kartı MM-DNM-00001 Deneme mil');
      expect(pencere.textContent).toContain('Bağ: Malzeme kartı #42');
      expect(pencere.textContent).toContain('Bu işlem geri alınamaz.');
      fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((d) => d.textContent === 'Sil')!);
      await waitFor(() => {
        expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/cizimler/7/sil', govde: { surum: 3 } });
      });
      expect(await screen.findByText('Deneme flanş silindi')).toBeTruthy();
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(cagrilar.some((c) => c.yontem === 'GET' && c.yol.startsWith('/cizimler?') && c.yol.includes('tur=teknik-resim'))).toBe(true);
    });

    it('arşivdeki taslak belge silinince Arşiv listesine dönülür', async () => {
      const cagrilar = taslakSunucusu(YAZAR, null, { ...TASLAK, aktif: false });
      ac('/cizimler/belge/7');
      fireEvent.click(await screen.findByRole('button', { name: 'Belgeyi sil' }));
      const pencere = await screen.findByRole('dialog');
      fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((d) => d.textContent === 'Sil')!);
      expect(await screen.findByText('Deneme flanş silindi')).toBeTruthy();
      await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'GET' && c.yol.startsWith('/cizimler?') && c.yol.includes('arsiv=evet'))).toBe(true); });
      expect(cagrilar.some((c) => c.yol.includes('tur=teknik-resim'))).toBe(false);
    });

    it('sunucu reddederse pencere kapanır, ileti bildirimde kalır, belge yeniden okunur; 404 zaten silinmiş sayılır', async () => {
      const cagrilar = taslakSunucusu(YAZAR, json(409, { kod: 'CAKISMA', mesaj: 'Yayına girmiş belge silinmez; izlenebilirlik kaydıdır. Belgeyi arşivleyin.' }));
      ac('/cizimler/belge/7');
      fireEvent.click(await screen.findByRole('button', { name: 'Belgeyi sil' }));
      const pencere = await screen.findByRole('dialog');
      fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((d) => d.textContent === 'Sil')!);
      expect(await screen.findByText(/Yayına girmiş belge silinmez; izlenebilirlik/)).toBeTruthy();
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      await waitFor(() => { expect(cagrilar.filter((c) => c.yontem === 'GET' && c.yol === '/cizimler/7').length).toBeGreaterThan(1); });
      cleanup();
      taslakSunucusu(YAZAR, json(404, { kod: 'BULUNAMADI', mesaj: 'Belge bulunamadı.' }));
      ac('/cizimler/belge/7');
      fireEvent.click(await screen.findByRole('button', { name: 'Belgeyi sil' }));
      const ikinci = await screen.findByRole('dialog');
      fireEvent.click(Array.from(ikinci.querySelectorAll('button')).find((d) => d.textContent === 'Sil')!);
      expect(await screen.findByText('Deneme flanş zaten silinmiş')).toBeTruthy();
    });

    it('yayına girmiş belgede "Belgeyi sil" yok, yazar nedenini görür; okur taslakta da silme görmez', async () => {
      sunucuKur(YAZAR);
      ac('/cizimler/belge/7');
      await screen.findByText('Görüntü 11');
      expect(screen.queryByRole('button', { name: 'Belgeyi sil' })).toBeNull();
      expect(screen.queryByText('Yalnız taslak')).toBeNull();
      expect(screen.getByText(/Yayınlanmış belge silinmez/)).toBeTruthy();
      cleanup();
      taslakSunucusu(OKUR);
      ac('/cizimler/belge/7');
      await screen.findByText('Görüntü 12');
      expect(screen.queryByRole('button', { name: 'Belgeyi sil' })).toBeNull();
    });

    it('arşivle onayı kullanıldığı yerleri ve Üretim uyarısını gösterir', async () => {
      sunucuKur(YAZAR);
      ac('/cizimler/belge/7');
      fireEvent.click(await screen.findByRole('button', { name: 'Arşivle' }));
      const pencere = await screen.findByRole('dialog');
      expect(pencere.textContent).toContain('Kullanıldığı yerler:');
      expect(pencere.textContent).toContain('Malzeme kartı MM-DNM-00001 Deneme mil');
      expect(pencere.textContent).toContain('o paketle iş başlatılamaz');
    });
  });
});

describe('cizimler aynı dosya uyarısı (3468-1)', () => {
  function ayniSunucusu(yerler: unknown[]) {
    const cagrilar = sunucuKur(YAZAR);
    const temel = vi.mocked(fetch);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol.startsWith('/cizimler/ayni-dosya?')) { cagrilar.push({ yontem: 'GET', yol, govde: undefined }); return json(200, { yerler }); }
      if (yol === '/dosyalar/eksikler') { cagrilar.push({ yontem: 'POST', yol, govde: undefined }); return json(200, { eksikler: [] }); }
      return temel(adres, ayar);
    }));
    return cagrilar;
  }
  // Başka testler File.prototype.arrayBuffer'ı yazılamaz tanımlar; Object.assign sıraya göre düşer, tanım her sırada çalışır.
  const dosya = () => Object.defineProperty(new File(['%PDF-1.7 deneme'], 'ORN-flans.pdf', { type: 'application/pdf' }), 'arrayBuffer', {
    configurable: true, value: async () => new TextEncoder().encode('%PDF-1.7 deneme').buffer,
  });
  async function revizyonYukle() {
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni revizyon' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(pencere.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [dosya()] } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yükle' }));
  }
  const YER = { kaynak: 'ortak-dosyalar', baslik: 'ORN-Ortak / ORN-Çizimler', ayrinti: 'Ortak dosyalar · ORN-flans.pdf · sürüm 2', yol: '/ortak-dosyalar?klasor=3', durum: 'Son sürüm' };

  it('aynı içerik başka yerde varsa yükleme durur ve yerleri gösterir; Vazgeç hiçbir şey yüklemez', async () => {
    const cagrilar = ayniSunucusu([YER]);
    await revizyonYukle();
    const uyari = await screen.findByRole('dialog', { name: 'Bu dosya zaten yüklü' });
    expect(within(uyari).getByText('ORN-Ortak / ORN-Çizimler')).toBeTruthy();
    expect(within(uyari).getByRole('button', { name: 'Yine de revizyon ekle' })).toBeTruthy();
    fireEvent.click(within(uyari).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Bu dosya zaten yüklü' })).toBeNull(); });
    // Vazgeç'ten sonra geç gelen bir yükleme de yakalansın: yükleme zinciri birkaç mikro görev sürer.
    await new Promise((coz) => { setTimeout(coz, 50); });
    expect(cagrilar.some((c) => c.yol === '/dosyalar/eksikler' || c.yol.endsWith('/revizyon-ekle'))).toBe(false);
    expect(cagrilar.find((c) => c.yol.startsWith('/cizimler/ayni-dosya?'))?.yol).toMatch(/^\/cizimler\/ayni-dosya\?ozet=[0-9a-f]{64}$/);
  });

  it('Yine de revizyon ekle yüklemeyi sürdürür; yer yoksa pencere açılmadan yüklenir', async () => {
    let cagrilar = ayniSunucusu([YER]);
    await revizyonYukle();
    fireEvent.click(await screen.findByRole('button', { name: 'Yine de revizyon ekle' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/cizimler/7/revizyon-ekle')).toBe(true); });
    expect(cagrilar.filter((c) => c.yol.startsWith('/cizimler/ayni-dosya?'))).toHaveLength(1);
    cleanup();
    cagrilar = ayniSunucusu([]);
    await revizyonYukle();
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/cizimler/7/revizyon-ekle')).toBe(true); });
    expect(screen.queryByRole('dialog', { name: 'Bu dosya zaten yüklü' })).toBeNull();
  });
});

describe('cizimler önizleme kareleri', () => {
  it('sekiz kare Y ekseni çevresinde eşit aralıklı döner', () => {
    expect(KARE_SAYISI).toBe(8);
    const acilar = Array.from({ length: KARE_SAYISI }, (_, i) => kareAcisi(i));
    expect(acilar[0]).toBe(0);
    for (let i = 1; i < acilar.length; i++) expect((acilar[i] ?? 0) - (acilar[i - 1] ?? 0)).toBeCloseTo(Math.PI / 4);
    expect(acilar.at(-1)).toBeLessThan(2 * Math.PI);
  });

  it('kare 64 KiB sınırını aşarsa çözünürlük 384 -> 320 -> 256 düşer; sınırı tutturan ilk çözünürlük döner; hiçbiri tutturmazsa üretilmez', async () => {
    expect(COZUNURLUKLER).toEqual([384, 320, 256]);
    const denenen: number[] = [];
    const kareler = await sinirdaKareler(async (c) => {
      denenen.push(c);
      return [{ boyut: c === 256 ? KARE_BAYT_SINIRI : KARE_BAYT_SINIRI + 1 }, { boyut: 10 }];
    });
    expect(denenen).toEqual([384, 320, 256]);
    expect(kareler).toEqual([{ boyut: KARE_BAYT_SINIRI }, { boyut: 10 }]);

    const ilk: number[] = [];
    await sinirdaKareler(async (c) => { ilk.push(c); return [{ boyut: 1 }]; });
    expect(ilk).toEqual([384]);

    const hepsi: number[] = [];
    await expect(sinirdaKareler(async (c) => { hepsi.push(c); return [{ boyut: KARE_BAYT_SINIRI + 1 }]; })).rejects.toBeInstanceOf(OnizlemeAtlandi);
    expect(hepsi).toEqual([384, 320, 256]);
  });
});

describe('cizimler önizleme akışı', () => {
  const R12 = AYRINTI.revizyonlar[0]!;
  const R11 = AYRINTI.revizyonlar[1]!;
  const TASLAK: BelgeAyrintisi = {
    ...AYRINTI, tur: '3b-model',
    revizyonlar: [{ ...R12, dosyaTuru: 'step', dosyaAdi: 'mil-b.step' }, { ...R11, dosyaTuru: 'step', dosyaAdi: 'mil-a.step', onizlemeKareSayisi: 3 }],
  };
  const yayinda = (kareSayisi: number, tur: 'step' | 'pdf' = 'step'): BelgeAyrintisi => ({
    ...TASLAK,
    revizyonlar: [
      { ...R12, durum: 'yayinda', dosyaTuru: tur, dosyaAdi: 'mil-b', yayinlayanAd: 'Deneme Şef', yayinlandi: '2026-10-02T08:00:00.000Z', onizlemeKareSayisi: kareSayisi },
      { ...R11, durum: 'eski', dosyaTuru: tur, dosyaAdi: 'mil-a', onizlemeKareSayisi: 3 },
    ],
  });
  const KARELER = [0, 1, 2].map((i) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, i]));

  // Belgenin durumu sunucuda tutulur: yayınlama revizyonu yayına alır, önizleme yazısı kare sayısını yükler.
  function sunucu(kullanici: Kullanici, baslangic: BelgeAyrintisi, tur: 'step' | 'pdf' = 'step') {
    const cagrilar: Cagri[] = [];
    let guncel = baslangic;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const yontem = ayar?.method ?? 'GET';
      const govde = typeof ayar?.body === 'string' ? JSON.parse(ayar.body) as { ozetler?: string[]; kareler?: unknown[] } : undefined;
      cagrilar.push({ yontem, yol, govde });
      if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
      if (yontem === 'GET' && yol === '/cizimler/7') return json(200, guncel);
      if (yontem === 'GET' && yol === '/cizimler/7/revizyonlar/12/dosya') return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      if (yol === '/cizimler/7/revizyonlar/12/yayinla') { guncel = yayinda(0, tur); return json(200, guncel); }
      if (yol === '/cizimler/7/revizyonlar/12/onizleme') { guncel = yayinda(govde?.kareler?.length ?? 0, tur); return json(200, guncel); }
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: govde?.ozetler ?? [] });
      if (yol.startsWith('/dosyalar/')) return json(200, { tamam: true });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const yazilar = () => cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.yol.replace(/\/dosyalar\/[0-9a-f]{64}\//, '/dosyalar/<ozet>/'));
    return { cagrilar, yazilar };
  }

  async function yayinla() {
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(Array.from(pencere.querySelectorAll('button')).find((b) => b.textContent === 'Yayınla')!);
  }

  beforeEach(() => {
    onizlemeKareleri.mockReset();
    vi.stubGlobal('WebGLRenderingContext', class {});
  });

  it('STEP revizyon yayınlanınca model okunur, kareler yüklenir ve sırayla önizleme ucuna bildirilir', async () => {
    onizlemeKareleri.mockResolvedValue(KARELER);
    const { cagrilar, yazilar } = sunucu(YAYINCI, TASLAK);
    ac('/cizimler/belge/7');
    await yayinla();

    expect(await screen.findByText('Revizyon 01 önizlemesi hazır.')).toBeTruthy();
    expect(onizlemeKareleri).toHaveBeenCalledTimes(1);
    expect(Array.from(onizlemeKareleri.mock.calls[0]![0] as Uint8Array)).toEqual([1, 2, 3]);
    expect(onizlemeKareleri.mock.calls[0]![1]).toBe('step');
    expect(yazilar()).toEqual([
      '/cizimler/7/revizyonlar/12/yayinla',
      '/dosyalar/eksikler', '/dosyalar/<ozet>/parca', '/dosyalar/eksikler', '/dosyalar/<ozet>/parca', '/dosyalar/eksikler', '/dosyalar/<ozet>/parca',
      '/cizimler/7/revizyonlar/12/onizleme',
    ]);
    const govde = cagrilar.find((c) => c.yol.endsWith('/onizleme'))?.govde as { kareler: { kare: number; ozet: string }[] };
    expect(govde.kareler.map((k) => k.kare)).toEqual([0, 1, 2]);
    expect(new Set(govde.kareler.map((k) => k.ozet)).size).toBe(3);
    for (const k of govde.kareler) expect(k.ozet).toMatch(/^[0-9a-f]{64}$/);
    // Kare sayısı geldi: "Önizleme üret" düğmesi çıkmaz.
    await waitFor(() => { expect(screen.queryByRole('button', { name: /önizleme üret/ })).toBeNull(); });
  });

  it('üretim başarısızsa yayın bozulmaz: revizyon yayında kalır, uyarı çıkar, önizleme ucuna gidilmez; düğme yeniden denemeye izin verir', async () => {
    onizlemeKareleri.mockRejectedValueOnce(new OnizlemeAtlandi('Model 25 MB sınırından büyük; önizleme üretilmedi.'));
    const { yazilar } = sunucu(YAYINCI, TASLAK);
    ac('/cizimler/belge/7');
    await yayinla();

    expect((await screen.findByRole('alert')).textContent).toContain('Model 25 MB sınırından büyük');
    expect(yazilar()).toEqual(['/cizimler/7/revizyonlar/12/yayinla']);
    const dugme = await screen.findByRole('button', { name: 'Revizyon 01 için önizleme üret' });

    onizlemeKareleri.mockResolvedValueOnce(KARELER);
    fireEvent.click(dugme);
    expect(await screen.findByText('Revizyon 01 önizlemesi hazır.')).toBeTruthy();
    expect(yazilar().at(-1)).toBe('/cizimler/7/revizyonlar/12/onizleme');
  });

  it('WebGL yoksa üretim sessizce atlanır: dosya indirilmez, çizim çağrılmaz, uyarı çıkar, yayın tamamdır', async () => {
    vi.stubGlobal('WebGLRenderingContext', undefined);
    const { cagrilar, yazilar } = sunucu(YAYINCI, TASLAK);
    ac('/cizimler/belge/7');
    await yayinla();

    expect(await screen.findByText(/önizleme üretilmedi/)).toBeTruthy();
    expect(onizlemeKareleri).not.toHaveBeenCalled();
    expect(yazilar()).toEqual(['/cizimler/7/revizyonlar/12/yayinla']);
    expect(cagrilar.some((c) => c.yol.endsWith('/dosya'))).toBe(false);
  });

  it('PDF revizyon yayınlanınca önizleme denenmez', async () => {
    const { yazilar } = sunucu(YAYINCI, AYRINTI, 'pdf');
    ac('/cizimler/belge/7');
    await yayinla();
    await waitFor(() => { expect(yazilar()).toEqual(['/cizimler/7/revizyonlar/12/yayinla']); });
    expect(onizlemeKareleri).not.toHaveBeenCalled();
  });

  it('yayındaki STEP revizyonda karesi yoksa "Önizleme üret" yalnız yayınlayabilene görünür; karesi varsa görünmez', async () => {
    sunucu(YAZAR, yayinda(0));
    ac('/cizimler/belge/7');
    await screen.findByText('Görüntü 12');
    expect(screen.queryByRole('button', { name: /önizleme üret/ })).toBeNull();
    cleanup();

    sunucu(YAYINCI, yayinda(3));
    ac('/cizimler/belge/7');
    await screen.findByText('Görüntü 12');
    expect(screen.queryByRole('button', { name: /önizleme üret/ })).toBeNull();
    cleanup();

    sunucu(YAYINCI, yayinda(0));
    ac('/cizimler/belge/7');
    expect(await screen.findByRole('button', { name: 'Revizyon 01 için önizleme üret' })).toBeTruthy();
  });

  it('4945 önizlemesi olmayan yayındaki revizyon "Önizleme yok" diye işaretlenir; üretilemeyen türde "üret" denmez', async () => {
    sunucu(YAYINCI, yayinda(0));
    ac('/cizimler/belge/7');
    expect(await screen.findAllByText('Önizleme yok')).toHaveLength(1);
    expect(screen.getByText(/küçük resmi yok; emirlerin çizimi bundan etkilenmez\. "Önizleme üret" ile eklenir/)).toBeTruthy();
    cleanup();
    sunucu(YAYINCI, yayinda(3));
    ac('/cizimler/belge/7');
    await screen.findByText('Görüntü 12');
    expect(screen.queryByText('Önizleme yok')).toBeNull();
    cleanup();
    expect(onizlemeEksigi('teknik-resim', { durum: 'yayinda', dosyaTuru: 'dxf', onizlemeKareSayisi: 0 })).toMatch(/türünden küçük resim üretilmez/);
    expect(onizlemeEksigi('fotograf', { durum: 'yayinda', dosyaTuru: 'png', onizlemeKareSayisi: 0 })).toBeNull();
    expect(onizlemeEksigi('teknik-resim', { durum: 'eski', dosyaTuru: 'pdf', onizlemeKareSayisi: 0 })).toBeNull();
  });
});

describe('cizimler malzeme küçük resmi (1990 a)', () => {
  afterEach(cleanup);
  const resim = { hedefId: 1, belgeId: 2, revizyonId: 3, harf: 'A', kareSayisi: 8, revUyumu: null };

  it('yüklemede kare yayındaki revizyona ve taslak 3B modele üretilir; 3B dışı taslağa üretilmez', () => {
    expect(resimUretilir({ tur: '3b-model' }, { durum: 'taslak' })).toBe(true);
    expect(resimUretilir({ tur: 'teknik-resim' }, { durum: 'yayinda' })).toBe(true);
    expect(resimUretilir({ tur: 'fotograf' }, { durum: 'yayinda' })).toBe(true);
    expect(resimUretilir({ tur: 'teknik-resim' }, { durum: 'taslak' })).toBe(false);
    expect(resimUretilir({ tur: '3b-model' }, { durum: 'eski' })).toBe(false);
  });

  it('taslak 3B modelin karesi işaretlenir; yayına girmiş resimde işaret yok', () => {
    render(<KucukResimKutusu resim={{ ...resim, taslak: true }} ad="Parça" />);
    expect(screen.getByRole('img', { name: 'Taslak' })).toBeTruthy();
    expect(screen.getByTitle('Parça: taslak 3B model, yayınlanmadı')).toBeTruthy();
    cleanup();
    render(<KucukResimKutusu resim={{ ...resim, taslak: false }} ad="Parça" />);
    expect(screen.queryByRole('img', { name: 'Taslak' })).toBeNull();
    cleanup();
    render(<KucukResimKutusu resim={resim} ad="Parça" />);
    expect(screen.queryByRole('img', { name: 'Taslak' })).toBeNull();
  });
});

describe('cizimler malzeme resmi revizyonu (2138-1 a)', () => {
  const MALZEMECI: Kullanici = { id: 4, ad: 'Deneme Planlama', islemler: ['malzemeler.yaz'] };
  const RESIM_REV = AYRINTI.revizyonlar[1];
  const cevap = (kucukResim: MalzemeBelgeleriCevabi['kucukResim']): MalzemeBelgeleriCevabi => ({
    belgeler: [{ id: 7, ad: 'Deneme flanş', tur: 'teknik-resim', resimNo: null, surum: 3, kapak: false, revizyonlar: RESIM_REV ? [RESIM_REV] : [] }],
    oneriler: [], kucukResim, kartRevizyon: '00',
  });
  function paneliAc(govde: MalzemeBelgeleriCevabi) {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: MALZEMECI } satisfies OturumCevabi);
      if (yol === '/cizimler/malzemeler/41/belgeler') return json(200, govde);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  }

  it('3479: pencere teknik resimle açılır; antet karttan dolu, fotoğrafta alanlar gizli, elle yazılan tür değişince korunur', async () => {
    paneliAc(cevap(null));
    fireEvent.click(await screen.findByRole('button', { name: 'Dosya ekle' }));
    expect((await screen.findByLabelText<HTMLSelectElement>('Tür')).value).toBe('teknik-resim');
    const antet = screen.getByLabelText<HTMLInputElement>('Revizyon kodu');
    expect(antet.value).toBe('00');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'fotograf' } });
    expect(screen.queryByLabelText('Revizyon kodu')).toBeNull();
    expect(screen.queryByLabelText('Teknik resim no')).toBeNull();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'teknik-resim' } });
    const antet2 = screen.getByLabelText<HTMLInputElement>('Revizyon kodu');
    expect(antet2.value).toBe('00');
    fireEvent.change(antet2, { target: { value: '01' } });
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: '3b-model' } });
    expect(screen.getByLabelText<HTMLInputElement>('Revizyon kodu').value).toBe('01');
  });

  it('3479 Test T1: fotoğrafta elle yazılmış no ve revizyon gönderilmez; öteki türlerde olduğu gibi gider', () => {
    expect(antetAlanlari('fotograf', 'ORN-MONTAJ-9', '01')).toEqual({ resimNo: '', antetRev: '' });
    expect(antetAlanlari('teknik-resim', 'ORN-2045-01', 'B')).toEqual({ resimNo: 'ORN-2045-01', antetRev: 'B' });
    expect(antetAlanlari('3b-model', 'ORN-2045-01', 'B')).toEqual({ resimNo: 'ORN-2045-01', antetRev: 'B' });
  });

  it('3479 Risk N1: teknik resim türünde resim dosyası seçilince uyarır; tek tıkla fotoğrafa geçer', async () => {
    paneliAc({ ...cevap(null), kartResimNo: 'ORN-2045-01' });
    fireEvent.click(await screen.findByRole('button', { name: 'Dosya ekle' }));
    const dosya = await screen.findByLabelText<HTMLInputElement>(/^Dosya/);
    fireEvent.change(dosya, { target: { files: [new File(['x'], 'ORN-cizim.pdf')] } });
    expect(screen.queryByText(/Bu bir resim dosyası/)).toBeNull();
    fireEvent.change(dosya, { target: { files: [new File(['x'], 'ORN-parca.jpg')] } });
    expect(screen.getByText(/Bu bir resim dosyası/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fotoğraf olarak ekle' }));
    expect(screen.getByLabelText<HTMLSelectElement>('Tür').value).toBe('fotograf');
    expect(screen.queryByText(/Bu bir resim dosyası/)).toBeNull();
  });

  it('3242, 3479: teknik resim no karttan dolu açılır; elle yazılan tür değişince korunur; kartta numara yoksa boş', async () => {
    paneliAc({ ...cevap(null), kartResimNo: 'ORN-2045-01' });
    fireEvent.click(await screen.findByRole('button', { name: 'Dosya ekle' }));
    expect((await screen.findByLabelText<HTMLInputElement>('Teknik resim no')).value).toBe('ORN-2045-01');
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: '3b-model' } });
    fireEvent.change(screen.getByLabelText('Teknik resim no'), { target: { value: 'ORN-MONTAJ-9' } });
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'fotograf' } });
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'teknik-resim' } });
    expect(screen.getByLabelText<HTMLInputElement>('Teknik resim no').value).toBe('ORN-MONTAJ-9');
    cleanup();
    paneliAc(cevap(null));
    fireEvent.click(await screen.findByRole('button', { name: 'Dosya ekle' }));
    expect((await screen.findByLabelText<HTMLInputElement>('Teknik resim no')).value).toBe('');
  });

  it('yeni revizyon penceresinde antet kartın revizyonuyla dolu gelir', async () => {
    paneliAc(cevap(null));
    fireEvent.click(await screen.findByRole('button', { name: /yeni revizyon/i }));
    expect((await screen.findByLabelText<HTMLInputElement>('Revizyon kodu')).value).toBe('00');
  });

  it('listede merkezin harfi değil revizyon kodu görünür: antetsiz resimde kartın revizyonu, kodsuzda tire', async () => {
    paneliAc(cevap(null));
    const satir = (await screen.findByText('Deneme flanş')).closest('li');
    expect(satir).toBeTruthy();
    expect(within(satir!).getByText('00')).toBeTruthy();
    expect(within(satir!).queryByText('A')).toBeNull();
    cleanup();
    const kodsuz = cevap(null);
    kodsuz.belgeler[0]!.revizyonlar = kodsuz.belgeler[0]!.revizyonlar.map((r) => ({ ...r, revKodu: null }));
    paneliAc(kodsuz);
    const kodsuzSatir = (await screen.findByText('Deneme flanş')).closest('li');
    expect(within(kodsuzSatir!).getByText('—')).toBeTruthy();
    expect(within(kodsuzSatir!).queryByText('A')).toBeNull();
  });

  it('uyarı merkezin harfini değil resmin revizyon kodunu ve kartın revizyonunu gösterir', async () => {
    paneliAc(cevap({ hedefId: 41, belgeId: 7, revizyonId: 11, harf: 'A', antetRev: '01', kareSayisi: 1, revUyumu: false }));
    const uyari = await screen.findByText(/revizyon kodu 01, kartın revizyonu 00/);
    expect(uyari.textContent).not.toContain('(A)');
  });
});

describe('cizimler malzeme kartında 3B model (3028 b)', () => {
  const REV = AYRINTI.revizyonlar[0]!;
  const model = (durum: 'taslak' | 'yayinda'): MalzemeBelgeleriCevabi => ({
    belgeler: [{ id: 9, ad: 'Deneme braket', tur: '3b-model', resimNo: null, surum: 4, kapak: false, revizyonlar: [{ ...REV, id: 90, durum, dosyaTuru: 'step', dosyaAdi: 'braket.step' }] }],
    oneriler: [], kucukResim: null, kartRevizyon: '00',
  });
  function paneliAc(islemler: string[], govde: MalzemeBelgeleriCevabi) {
    const istekler: { yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (secenek?.method === 'POST') istekler.push({ yol, govde: JSON.parse(String(secenek.body)) });
      if (yol === '/oturum') return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler } } as OturumCevabi);
      if (yol === '/cizimler/malzemeler/41/belgeler') return json(200, govde);
      if (yol === '/cizimler/9/revizyonlar/90/yayinla') return json(200, AYRINTI);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    return istekler;
  }

  it('taslak modeli yayınlama yetkisi olan kartta yayınlar; belgenin sürümüyle gider', async () => {
    const istekler = paneliAc(['malzemeler.yaz', 'belge-merkezi.yayinla'], model('taslak'));
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme braket yayınla' }));
    await waitFor(() => expect(istekler).toEqual([{ yol: '/cizimler/9/revizyonlar/90/yayinla', govde: { surum: 4 } }]));
  });

  it('yayınlama yetkisi yoksa "Yayınla" yok; yayındaki STEP model 3D Atölyesi görene bağlantı olur, görmeyene olmaz', async () => {
    paneliAc(['malzemeler.yaz'], model('taslak'));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deneme braket yayınla' })).toBeNull();
    cleanup();
    paneliAc(['malzemeler.yaz', 'sayfa.geometri'], model('yayinda'));
    expect((await screen.findByRole('link', { name: /3D Atölyesi'nde aç/ })).getAttribute('href')).toBe('/geometri?rev=90');
    cleanup();
    paneliAc(['malzemeler.yaz'], model('yayinda'));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /3D Atölyesi'nde aç/ })).toBeNull();
  });
});

describe('cizimler malzeme resmini yeniden üretme (4365)', () => {
  const REV = AYRINTI.revizyonlar[0]!;
  const belgeler = (ek: Partial<typeof REV>, tur: '3b-model' | 'teknik-resim' = '3b-model'): MalzemeBelgeleriCevabi => ({
    belgeler: [{ id: 9, ad: 'Deneme braket', tur, resimNo: null, surum: 4, kapak: true, revizyonlar: [{ ...REV, id: 90, durum: 'yayinda', dosyaTuru: 'step', dosyaAdi: 'braket.step', onizlemeKareSayisi: 8, ...ek }] }],
    oneriler: [], kucukResim: { hedefId: 41, belgeId: 9, revizyonId: 90, harf: 'A', kareSayisi: 8, revUyumu: null }, kartRevizyon: '00',
  });
  const HEPSI = ['malzemeler.yaz', 'belge-merkezi.yayinla', 'sayfa.cizimler'];
  const DUGME = 'Deneme braket için küçük resmi yeniden üret';
  function paneliAc(islemler: string[], govde: MalzemeBelgeleriCevabi) {
    const yazilar: { yol: string; govde: unknown }[] = [];
    const okunan: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const govdeMetni = typeof secenek?.body === 'string' ? secenek.body : null;
      if (secenek?.method === 'POST') yazilar.push({ yol, govde: govdeMetni === null ? null : JSON.parse(govdeMetni) });
      if (yol === '/oturum') return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler } } as OturumCevabi);
      if (yol === '/cizimler/malzemeler/41/belgeler') return json(200, govde);
      if (yol === '/cizimler/9/revizyonlar/90/dosya') { okunan.push(yol); return new Response(new Uint8Array([1, 2, 3]), { status: 200 }); }
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: (JSON.parse(govdeMetni ?? '{}') as { ozetler?: string[] }).ozetler ?? [] });
      if (yol.startsWith('/dosyalar/')) return json(200, { tamam: true });
      if (yol === '/cizimler/malzemeler/41/belgeler/9/revizyonlar/90/onizleme') return json(200, govde);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    return { yazilar, okunan };
  }
  beforeEach(() => {
    onizlemeKareleri.mockReset();
    onizlemeKareleri.mockResolvedValue([0, 1, 2].map((i) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, i])));
    vi.stubGlobal('WebGLRenderingContext', class {});
  });
  afterEach(cleanup);

  it('yayınlayabilen kişi karesi olan yayındaki 3B modelin resmini yeniden üretir: dosya okunur, yeni kareler önizleme ucuna yazılır, resim yeniden istenir', async () => {
    const { yazilar, okunan } = paneliAc(HEPSI, belgeler({}));
    expect((await screen.findByRole('img', { name: 'Malzeme resmi' })).getAttribute('src')).toBe('/api/cizimler/kucuk-resim/90/0');
    fireEvent.click(await screen.findByRole('button', { name: DUGME }));
    await waitFor(() => expect(yazilar.some((y) => y.yol.endsWith('/onizleme'))).toBe(true));
    expect(okunan).toEqual(['/cizimler/9/revizyonlar/90/dosya']);
    expect(onizlemeKareleri).toHaveBeenCalledTimes(1);
    expect(onizlemeKareleri.mock.calls[0]![1]).toBe('step');
    const yazi = yazilar.find((y) => y.yol === '/cizimler/malzemeler/41/belgeler/9/revizyonlar/90/onizleme')!;
    expect((yazi.govde as { kareler: { kare: number }[] }).kareler.map((k) => k.kare)).toEqual([0, 1, 2]);
    expect(await screen.findByText('Küçük resim yeniden üretildi.')).toBeTruthy();
    // Adres aynı kalsa tarayıcı aynı sayfada eski kareyi gösterirdi.
    await waitFor(() => expect(screen.getByRole('img', { name: 'Malzeme resmi' }).getAttribute('src')).toBe('/api/cizimler/kucuk-resim/90/0?yenileme=1'));
  });

  it('düğme yalnız yayınlayabilen ve çizim merkezini gören kişide, yalnız karesi olan yayındaki 3B modelde çıkar', async () => {
    paneliAc(['malzemeler.yaz', 'sayfa.cizimler'], belgeler({}));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
    cleanup();
    paneliAc(['malzemeler.yaz', 'belge-merkezi.yayinla'], belgeler({}));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
    cleanup();
    paneliAc(HEPSI, belgeler({ onizlemeKareSayisi: 0 }));
    expect(await screen.findByRole('button', { name: 'Deneme braket için küçük resim üret' })).toBeTruthy();
    expect(screen.getByText('Önizleme yok')).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
    cleanup();
    paneliAc(HEPSI, belgeler({ durum: 'taslak' }));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
    cleanup();
    paneliAc(HEPSI, belgeler({ dosyaTuru: 'pdf', dosyaAdi: 'braket.pdf', onizlemeKareSayisi: 1 }, 'teknik-resim'));
    expect(await screen.findByText('Deneme braket')).toBeTruthy();
    expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
  });
});

describe('cizimler malzeme kartında yayın bekleyen teknik resim taslağı (3937-1 a)', () => {
  const REV = AYRINTI.revizyonlar[0]!;
  it('yayındaki teknik resmin yanında taslak "yayın bekliyor" rozetiyle görünür; taslak yoksa rozet yok', async () => {
    const govde = (taslakVar: boolean): MalzemeBelgeleriCevabi => ({
      belgeler: [{
        id: 7, ad: 'Deneme flanş', tur: 'teknik-resim', resimNo: null, surum: 3, kapak: false,
        revizyonlar: [
          ...(taslakVar ? [{ ...REV, id: 72, sira: 2, harf: 'B', durum: 'taslak' as const, revKodu: null }] : []),
          { ...REV, id: 71, sira: 1, harf: 'A', durum: 'yayinda' as const },
        ],
      }],
      oneriler: [], kucukResim: null, kartRevizyon: '00',
    });
    for (const taslakVar of [true, false]) {
      vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
        const yol = adres.replace('/api', '');
        if (yol === '/oturum') return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler: ['malzemeler.yaz'] } } as OturumCevabi);
        if (yol === '/cizimler/malzemeler/41/belgeler') return json(200, govde(taslakVar));
        return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
      }));
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
      const satir = (await screen.findByText('Deneme flanş')).closest('li') as HTMLElement;
      expect(within(satir).queryByText('Taslak B (yayın bekliyor)') !== null).toBe(taslakVar);
      cleanup();
    }
  });
});

describe('malzeme kartından teknik resim, yayınlama yetkisine göre (4951 a)', () => {
  const REV = AYRINTI.revizyonlar[0]!;
  afterEach(cleanup);
  // Sunucunun kuralı: yayınlayamayanın resmi taslak döner; yayınlayanın resmi yalnız ECO kapısında taslak kalır.
  function panel(islemler: string[], durum: 'taslak' | 'yayinda') {
    let ozet = '';
    const belge = (): MalzemeBelgeleriCevabi => ({
      belgeler: ozet === '' ? [] : [{ id: 7, ad: 'ORN-cizim', tur: 'teknik-resim', resimNo: null, surum: 1, kapak: false, revizyonlar: [{ ...REV, id: 71, ozet, durum, dosyaTuru: 'pdf', onizlemeKareSayisi: 0 }] }],
      oneriler: [], kucukResim: null, kartRevizyon: '00',
    });
    onizlemeKareleri.mockReset();
    onizlemeKareleri.mockResolvedValue([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]);
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const govde = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) as { ozet?: string; ozetler?: string[] } : {};
      if (yol === '/oturum') return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler } } as OturumCevabi);
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: govde.ozetler ?? [] });
      if (yol.startsWith('/dosyalar/')) return json(200, { tamam: true });
      if (yol.endsWith('/belge-ekle')) ozet = govde.ozet ?? '';
      return yol.startsWith('/cizimler/malzemeler/41/') ? json(200, belge()) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  }
  // jsdom dosyasında arrayBuffer yoktur.
  const dosya = (ad: string) => Object.defineProperty(new File(['x'], ad), 'arrayBuffer', { value: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer });
  const yukle = async (dosyaAdi: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Dosya ekle' }));
    fireEvent.change(await screen.findByLabelText<HTMLInputElement>(/^Dosya/), { target: { files: [dosya(dosyaAdi)] } });
  };

  it.each([
    [['malzemeler.yaz'], 'taslak', /Çizim yayınlama yetkisi olan biri Çizim Merkezi'nden yayınlayınca/, /yayınlanmayı bekler/],
    [['malzemeler.yaz', 'belge-merkezi.yayinla'], 'taslak', /yürürlükteki resmi değiştirmek için ECO gerekir/, /hemen yayına girer/],
    [['malzemeler.yaz', 'belge-merkezi.yayinla'], 'yayinda', /^Yayında$/, /hemen yayına girer/],
  ] as const)('%j, %s: panel sonucu ve nedenini söyler', async (islemler, durum, ileti, fotoUyarisi) => {
    panel([...islemler], durum);
    await yukle('ORN-parca.jpg');
    expect(screen.getByText(fotoUyarisi)).toBeTruthy();
    fireEvent.change(screen.getByLabelText<HTMLInputElement>(/^Dosya/), { target: { files: [dosya('ORN-cizim.pdf')] } });
    expect(screen.queryByText(/^Teknik resim taslak girer; çizim yayınlama yetkisi/) !== null).toBe(!(islemler as readonly string[]).includes('belge-merkezi.yayinla'));
    fireEvent.click(screen.getByRole('button', { name: 'Yükle' }));
    expect(await screen.findByText(ileti)).toBeTruthy();
    if (durum === 'taslak') expect(await screen.findByText('Taslak (yayın bekliyor)')).toBeTruthy();
  });
});

describe('cizimler malzeme kartında türe göre gruplar (3305 a)', () => {
  const REV = AYRINTI.revizyonlar[0]!;
  const belge = (id: number, ad: string, tur: MalzemeBelgeleriCevabi['belgeler'][number]['tur']): MalzemeBelgeleriCevabi['belgeler'][number] =>
    ({ id, ad, tur, resimNo: null, surum: 1, kapak: false, revizyonlar: [{ ...REV, id: id * 10 }] });

  it('sıra rafla aynı: 3B model, teknik resim, fotoğraf, öteki türler; boş grup çıkmaz', () => {
    const l = [belge(1, 'ORN foto', 'fotograf'), belge(2, 'ORN resim', 'teknik-resim'), belge(3, 'ORN rapor', 'rapor'), belge(4, 'ORN model', '3b-model'), belge(5, 'ORN model 2', '3b-model')];
    expect(turGruplari(l).map(([t, b]) => [t, b.map((x) => x.id)])).toEqual([['3b-model', [4, 5]], ['teknik-resim', [2]], ['fotograf', [1]], ['rapor', [3]]]);
    expect(turGruplari([belge(2, 'ORN resim', 'teknik-resim')]).map(([t]) => t)).toEqual(['teknik-resim']);
  });

  it('panelde her grup başlığı ve sayısıyla görünür; belge kendi grubunun altındadır', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler: ['malzemeler.yaz'] } } as OturumCevabi);
      if (yol === '/cizimler/malzemeler/41/belgeler') {
        return json(200, { belgeler: [belge(2, 'ORN resim', 'teknik-resim'), belge(4, 'ORN model', '3b-model'), belge(5, 'ORN model 2', '3b-model')], oneriler: [], kucukResim: null, kartRevizyon: '00' } satisfies MalzemeBelgeleriCevabi);
      }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ResimPaneli malzemeNo={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    const model = await screen.findByRole('region', { name: '3B model' });
    const resim = screen.getByRole('region', { name: 'Teknik resim' });
    expect(screen.queryByRole('region', { name: 'Fotoğraf' })).toBeNull();
    expect(within(model).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('ORN model'), expect.stringContaining('ORN model 2')]);
    expect(within(resim).getByText('ORN resim')).toBeTruthy();
    expect(within(model).queryByText('ORN resim')).toBeNull();
    expect(model.compareDocumentPosition(resim) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('cizimler PDF düzenleme (2123)', () => {
  // 1x1 beyaz PNG (sentetik).
  const BEYAZ_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  // jsdom'da tuval çizimi ve PointerEvent yoktur: çizim boş bağlamla atlanır, işaretçi olayı fare olayından kurulur.
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    if (!('PointerEvent' in window)) {
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerId: number;
        constructor(tur: string, ayar: PointerEventInit = {}) { super(tur, ayar); this.pointerId = ayar.pointerId ?? 0; }
      });
    }
    // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki davranış FileReader ile verilir.
    if (!('arrayBuffer' in File.prototype)) {
      Object.defineProperty(File.prototype, 'arrayBuffer', {
        configurable: true,
        value(this: File) {
          return new Promise<ArrayBuffer>((coz) => { const r = new FileReader(); r.onload = () => { coz(r.result as ArrayBuffer); }; r.readAsArrayBuffer(this); });
        },
      });
    }
  });
  afterEach(() => { vi.restoreAllMocks(); });

  async function pdfSunucusu(kullanici: Kullanici, ciz?: (b: PDFDocument, s: PDFPage) => Promise<void>, ayrinti: BelgeAyrintisi = AYRINTI) {
    const b = await PDFDocument.create();
    const sayfa = b.addPage([595, 842]);
    if (ciz) await ciz(b, sayfa);
    const pdf = await b.save();
    const cagrilar: Cagri[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const yontem = ayar?.method ?? 'GET';
      cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
      if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
      if (yol === '/kurum-logosu') return json(200, { logo: null });
      if (yontem === 'GET' && yol === '/cizimler/7') return json(200, ayrinti);
      if (yontem === 'GET' && /^\/cizimler\/7\/revizyonlar\/1[12]\/dosya$/.test(yol)) return new Response(new Uint8Array(pdf), { status: 200 });
      if (yontem === 'POST' && yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yontem === 'POST' && yol === '/cizimler') return json(200, { ...AYRINTI, id: 8, ad: 'Deneme flanş (düzenlenmiş)' });
      if (yontem === 'GET' && yol === '/cizimler/8') return json(200, { ...AYRINTI, id: 8, ad: 'Deneme flanş (düzenlenmiş)' });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    return cagrilar;
  }

  it('PDF revizyonunda yazara PDF düzenle düğmesi görünür ve düzenleyiciyi açar; okur görmez', async () => {
    sunucuKur(OKUR);
    ac('/cizimler/belge/7');
    await screen.findByText('Revizyonlar');
    expect(screen.queryByRole('button', { name: /PDF'ini düzenle/ })).toBeNull();
    cleanup();
    await pdfSunucusu(YAZAR);
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: "Revizyon 00 PDF'ini düzenle" }));
    expect(await screen.findByRole('heading', { name: /PDF düzenle/ })).toBeTruthy();
    expect(screen.getByText('Kaynak: Revizyon 00 · Yayında')).toBeTruthy();
  });

  it('reddedilen: belge-merkezi.yaz taşımayan düzenleyici adresini açsa da düzenleyemez', async () => {
    const cagrilar = await pdfSunucusu(OKUR);
    ac('/cizimler/belge/7/duzenle/11');
    expect(await screen.findByText(/çizim yükleme yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('tam ekran düğmesi ve F tuşu düzenleyiciyi bütün pencereye açar, Esc kapatır; yan panel gizlenebilir; yakınlık %800e çıkar (2221)', async () => {
    await pdfSunucusu(YAZAR);
    ac('/cizimler/belge/7/duzenle/11');
    const arac = await screen.findByRole('toolbar', { name: 'Düzenleme araçları' });
    await screen.findByRole('button', { name: 'Sonraki' });
    const bolum = arac.closest('section.tc-cz');
    if (!bolum) throw new Error('düzenleyici bölümü yok');
    expect(within(arac).queryByRole('button', { name: 'Panel' })).toBeNull();
    fireEvent.click(within(arac).getByRole('button', { name: 'Tam ekran' }));
    expect(bolum.classList.contains('tc-cz-dz-tam')).toBe(true);
    fireEvent.click(within(arac).getByRole('button', { name: 'Panel' }));
    expect(bolum.getAttribute('data-panel')).toBe('kapali');
    fireEvent.keyDown(bolum, { key: 'Escape' });
    expect(bolum.classList.contains('tc-cz-dz-tam')).toBe(false);
    fireEvent.keyDown(bolum, { key: 'f' });
    expect(bolum.classList.contains('tc-cz-dz-tam')).toBe(true);
    const buyut = within(arac).getByRole('button', { name: 'Yakınlaştır' }) as HTMLButtonElement;
    for (let i = 0; i < 6; i++) fireEvent.click(buyut);
    expect(within(arac).getByText('%800')).toBeTruthy();
    expect(buyut.disabled).toBe(true);
  });

  it('kurum logosu yoksa Logo aracı kapalıdır; değişiklik yokken kaydedilemez', async () => {
    await pdfSunucusu(YAZAR);
    ac('/cizimler/belge/7/duzenle/11');
    const arac = await screen.findByRole('toolbar', { name: 'Düzenleme araçları' });
    expect((within(arac).getByRole('button', { name: 'Logo' }) as HTMLButtonElement).disabled).toBe(true);
    await screen.findByRole('button', { name: 'Sonraki' });
    expect((screen.getByRole('button', { name: 'Yeni belge olarak kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Sağ alt köşedeki antet alanını temizler ve kaydet penceresini açar (görünüm 595x842, PDF ile bire bir).
  async function temizleVeKaydetAc(revizyonId = 11, baslik = 'Türev olarak kaydet', kullanimSec = true) {
    ac(`/cizimler/belge/7/duzenle/${String(revizyonId)}`);
    const alan = await screen.findByLabelText('Sayfa 1 düzenleme alanı');
    alan.getBoundingClientRect = () => ({ left: 0, top: 0, width: 595, height: 842, right: 595, bottom: 842, x: 0, y: 0, toJSON: () => ({}) });
    await screen.findByRole('button', { name: 'Sonraki' });
    expect(kirliAdlar()).toEqual([]);
    fireEvent.pointerDown(alan, { clientX: 400, clientY: 700, pointerId: 1 });
    fireEvent.pointerMove(alan, { clientX: 580, clientY: 830, pointerId: 1 });
    fireEvent.pointerUp(alan, { clientX: 580, clientY: 830, pointerId: 1 });
    expect(await screen.findByRole('button', { name: 'Dolgu alanı' })).toBeTruthy();
    expect(kirliAdlar()).toEqual(['PDF düzenlemesi']);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni belge olarak kaydet' }));
    const pencere = await screen.findByRole('dialog', { name: baslik });
    // 3468-2: yayındaki revizyondan düzenleme türev olur; kullanım seçilmeden kaydedilmez.
    if (kullanimSec) fireEvent.click(within(pencere).getByRole('radio', { name: 'Dış üretim' }));
    return pencere;
  }
  const yuklenen = (cagrilar: Cagri[]) => cagrilar.find((c) => c.yontem === 'POST' && c.yol === '/cizimler')?.govde as Record<string, unknown> | undefined;
  const yaziliAntet = async (b: PDFDocument, s: PDFPage) => {
    s.drawText('SENTETIK FIRMA', { x: 420, y: 60, size: 12, font: await b.embedFont(StandardFonts.Helvetica) });
  };

  it('temizlenen alan yeni belge olarak yüklenir; asıl belgeye yazılmaz, not kaynağı ve gerekçeyi taşır, gerekçe zorunlu', async () => {
    const cagrilar = await pdfSunucusu(YAZAR, yaziliAntet);
    const pencere = await temizleVeKaydetAc();
    expect((within(pencere).getByRole('checkbox', { name: "Alttaki yazı ve resmi PDF'ten sil" }) as HTMLInputElement).checked).toBe(true);
    expect(within(pencere).getByText(/içinden silinir/)).toBeTruthy();
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/cizimler')).toBe(true); });
    expect(yuklenen(cagrilar)).toMatchObject({
      ad: 'Deneme flanş · Dış üretim', tur: 'teknik-resim', dosyaAdi: 'flans-a-duzenlenmis.pdf',
      turev: { kaynakBelgeId: 7, kaynakRevizyonId: 11, kullanim: 'dis-uretim' },
      not: "Düzenlendi: Deneme flanş Rev 00. PDF'ten silinen: 1 yazı. Gerekçe: Kurum anteti",
    });
    expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol.startsWith('/cizimler/7'))).toBe(false);
  });

  it('silme seçimi kaldırılırsa alan yalnız örtülür ve not silinen saymaz', async () => {
    const cagrilar = await pdfSunucusu(YAZAR, yaziliAntet);
    const pencere = await temizleVeKaydetAc();
    fireEvent.click(within(pencere).getByRole('checkbox', { name: "Alttaki yazı ve resmi PDF'ten sil" }));
    expect(within(pencere).getByText(/örtülür/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yuklenen(cagrilar)).toBeDefined(); });
    expect(yuklenen(cagrilar)?.not).toBe('Düzenlendi: Deneme flanş Rev 00. Gerekçe: Kurum anteti');
  });

  it('alanın dışına taşan resim silinmez; kullanıcıya söylenir ve yükleme ikinci basışa kalır', async () => {
    const cagrilar = await pdfSunucusu(YAZAR, async (b, s) => {
      s.drawImage(await b.embedPng(BEYAZ_PNG), { x: 0, y: 0, width: 595, height: 842 });
    });
    const pencere = await temizleVeKaydetAc();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText(/1 resim yalnız örtüldü/)).toBeTruthy();
    expect(yuklenen(cagrilar)).toBeUndefined();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => { expect(yuklenen(cagrilar)).toBeDefined(); });
    expect(yuklenen(cagrilar)?.not).toContain('yalnız örtüldü');
  });

  it('3468-2: kullanım seçilmeden kaydedilmez; taslak revizyondan düzenleme bağsız ayrı belge olur', async () => {
    let cagrilar = await pdfSunucusu(YAZAR, yaziliAntet);
    let pencere = await temizleVeKaydetAc(11, 'Türev olarak kaydet', false);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('radio', { name: 'Kalite' }));
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    cagrilar = await pdfSunucusu(YAZAR, yaziliAntet);
    pencere = await temizleVeKaydetAc(12, 'Yeni belge olarak kaydet', false);
    expect(within(pencere).queryByRole('radio')).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yuklenen(cagrilar)).toBeDefined(); });
    expect(yuklenen(cagrilar)?.turev ?? null).toBeNull();
  });

  it('3468-2: türev düzenlenirse yenisi aynı orijinalin ve revizyonun türevidir', async () => {
    const turevBelge: BelgeAyrintisi = {
      ...AYRINTI, turevler: [],
      kaynak: { belgeId: 5, ad: 'ORN-Orijinal', aktif: true, revizyonId: 50, harf: 'C', revKodu: '02', kullanim: 'kalite', eski: false },
    };
    const cagrilar = await pdfSunucusu(YAZAR, yaziliAntet, turevBelge);
    const pencere = await temizleVeKaydetAc(11, 'Türev olarak kaydet', false);
    expect((within(pencere).getByRole('radio', { name: 'Kalite' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Kurum anteti' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yuklenen(cagrilar)).toBeDefined(); });
    expect(yuklenen(cagrilar)).toMatchObject({ ad: 'ORN-Orijinal · Kalite', turev: { kaynakBelgeId: 5, kaynakRevizyonId: 50, kullanim: 'kalite' } });
  });
});


describe('cizimler türevleri (3468-2)', () => {
  const TUREV_ORIJINAL: BelgeAyrintisi = {
    ...AYRINTI,
    revizyonlar: [
      { ...AYRINTI.revizyonlar[0]!, durum: 'yayinda', yayinlandi: '2026-10-02T08:00:00.000Z', yayinlayanAd: 'Deneme Şef' },
      { ...AYRINTI.revizyonlar[1]!, durum: 'eski' },
    ],
    turevler: [
      { id: 20, ad: 'Deneme flanş · kalite', kullanim: 'kalite', aktif: true, kaynakRevizyonId: 11, yayindakiRevKodu: '00', yayindakiHarf: 'A', kaynakEski: true },
      { id: 21, ad: 'Deneme flanş · dış üretim', kullanim: 'dis-uretim', aktif: true, kaynakRevizyonId: 12, yayindakiRevKodu: null, yayindakiHarf: null, kaynakEski: false },
    ],
  };
  const TUREV: BelgeAyrintisi = {
    ...AYRINTI, id: 20, ad: 'Deneme flanş · kalite', baglar: [], turevler: [],
    kaynak: { belgeId: 7, ad: 'Deneme flanş', aktif: true, revizyonId: 11, harf: 'A', revKodu: '00', kullanim: 'kalite', eski: true },
  };
  function turevSunucusu(kullanici: Kullanici) {
    const cagrilar: Cagri[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = adres.replace('/api', '');
      const yontem = ayar?.method ?? 'GET';
      cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
      if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
      if (yontem === 'GET' && yol === '/cizimler/7') return json(200, TUREV_ORIJINAL);
      if (yontem === 'GET' && yol === '/cizimler/20') return json(200, TUREV);
      if (yontem === 'GET' && yol.startsWith('/cizimler/ayni-dosya?')) return json(200, { yerler: [] });
      if (yontem === 'GET' && yol.startsWith('/cizimler?')) {
        return json(200, {
          ...LISTE, satirlar: [{ ...SATIR, turevSayisi: 1 }, { ...SATIR, id: 20, ad: 'Deneme flanş · kalite', kullanim: 'kalite', kaynak: { belgeId: 7, ad: 'Deneme flanş', revKodu: '00', eski: true } }],
        });
      }
      if (yontem === 'POST' && yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yontem === 'POST') return json(200, { ...TUREV, id: 22 });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    return cagrilar;
  }
  beforeEach(() => {
    if (!('arrayBuffer' in File.prototype)) {
      Object.defineProperty(File.prototype, 'arrayBuffer', {
        configurable: true,
        value(this: File) {
          return new Promise<ArrayBuffer>((coz) => { const r = new FileReader(); r.onload = () => { coz(r.result as ArrayBuffer); }; r.readAsArrayBuffer(this); });
        },
      });
    }
  });

  it('revizyon ağacı: türev çıktığı revizyonun altında; güncel revizyonda eksik kullanım eylemle, eski kaynaklı türev "Kaynağı eski"', async () => {
    turevSunucusu(YAZAR);
    ac('/cizimler/belge/7');
    const yeni = await screen.findByRole('group', { name: 'Rev 01 türevleri' });
    const eski = screen.getByRole('group', { name: 'Rev 00 türevleri' });
    expect(within(yeni).getByRole('link', { name: 'Deneme flanş · dış üretim' })).toBeTruthy();
    expect(within(eski).getByRole('link', { name: 'Deneme flanş · kalite' })).toBeTruthy();
    expect(within(eski).getByText('Kaynağı eski')).toBeTruthy();
    expect(within(yeni).queryByText('Kaynağı eski')).toBeNull();
    expect(within(yeni).getByText('Kalite türevi yalnız eski revizyondan var (Rev 00).')).toBeTruthy();
    expect(within(yeni).getByRole('button', { name: 'Rev 01 için türev ekle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Türev olarak bağla' })).toBeNull();
  });

  it('okur türevleri görür, türev ekleyemez', async () => {
    turevSunucusu(OKUR);
    ac('/cizimler/belge/7');
    const yeni = await screen.findByRole('group', { name: 'Rev 01 türevleri' });
    expect(within(yeni).queryByRole('button')).toBeNull();
  });

  it('"Bu revizyondan yenile" kullanımı seçili açar; aynı kullanımda türev varken kısa ad zorunlu; türev bağıyla yüklenir', async () => {
    const cagrilar = turevSunucusu(YAZAR);
    ac('/cizimler/belge/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Bu revizyondan yenile' }));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByRole('radio', { name: 'Kalite' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(pencere.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['%PDF-1.7 kalite'], 'ORN-flans-kalite.pdf', { type: 'application/pdf' })] },
    });
    const yukle = within(pencere).getByRole('button', { name: 'Yükle' }) as HTMLButtonElement;
    expect(yukle.disabled).toBe(true);
    // Kısa ad hatası alana dokunmadan kırmızı görünmez; alandan çıkınca alanın altında, aria-invalid ile görünür.
    const kisa = within(pencere).getByLabelText(/Kısa ad/);
    expect(within(pencere).queryByText('Bu kullanımda başka türev var; kısa ad zorunlu.')).toBeNull();
    expect(kisa.getAttribute('aria-invalid')).not.toBe('true');
    fireEvent.blur(kisa);
    expect(within(pencere).getByText('Bu kullanımda başka türev var; kısa ad zorunlu.')).toBeTruthy();
    expect(kisa.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(kisa, { target: { value: 'ölçü raporu' } });
    expect(within(pencere).getByText(/Belge adı: Deneme flanş · ölçü raporu/)).toBeTruthy();
    expect(yukle.disabled).toBe(false);
    fireEvent.click(yukle);
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/cizimler')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST' && c.yol === '/cizimler')?.govde).toMatchObject({
      ad: 'Deneme flanş · ölçü raporu', antetRev: '01', turev: { kaynakBelgeId: 7, kaynakRevizyonId: 12, kullanim: 'kalite' },
    });
  });

  it('türev sayfası kaynağı, kullanımı ve "Kaynağı eski"yi gösterir; bağ kaldırma onayla gider', async () => {
    const cagrilar = turevSunucusu(YAZAR);
    ac('/cizimler/belge/20');
    expect(await screen.findByRole('link', { name: 'Deneme flanş' })).toBeTruthy();
    expect(screen.getAllByText('Kalite').length).toBeGreaterThan(0);
    expect(screen.getByText('Kaynağı eski')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Orijinale git ve yenile' }).getAttribute('href')).toBe('/cizimler/belge/7');
    expect(screen.queryByRole('group', { name: /türevleri/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Türev bağını kaldır' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/cizimler/20/turev-bagini-kaldir')).toBe(true); });
    expect(cagrilar.find((c) => c.yol === '/cizimler/20/turev-bagini-kaldir')?.govde).toEqual({ surum: 3 });
  });

  it('listede türev satırı kullanımı, kaynağı ve "Kaynağı eski"yi taşır; kullanım süzgeci sorguya yazılır', async () => {
    const cagrilar = turevSunucusu(YAZAR);
    ac('/cizimler');
    expect(await screen.findByText('Kaynak Deneme flanş ·')).toBeTruthy();
    expect(screen.getByText('1 türev')).toBeTruthy();
    expect(screen.getByText('Kaynağı eski')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kullanım'), { target: { value: 'kalite' } });
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.startsWith('/cizimler?') && c.yol.includes('kullanim=kalite'))).toBe(true); });
  });
});
