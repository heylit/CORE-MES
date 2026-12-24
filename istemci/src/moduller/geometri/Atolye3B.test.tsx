import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { TUM_IKINCI_MENU_TANIMLARI } from '../../ortak/rota/ikinci-menu.ts';
import type { GeometriAnalizCevabi, GeometriHamCevabi, GeometriModelListeCevabi, GeometriOzellik, GeometriOzellikCevabi } from '#paylasilan/sozlesme/geometri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { CALISMA_ADLARI, CALISMALAR, calismaYolu } from './calismalar.ts';
import { rotalar } from './rotalar.tsx';

const kurulum = vi.hoisted(() => ({ sayi: 0 }));
vi.mock('./Goruntu3B.tsx', async () => {
  const { useEffect: etki } = await import('react');
  return {
    default: function Sahte({ vurgu, onizleme }: { vurgu?: readonly { capMm: number; konum: readonly number[] }[] | null; onizleme?: { etiket: string; delikler: readonly unknown[] } | null }) {
      // Görüntünün kaç kez kurulduğu: çalışma değişince yeniden kurulmamalı (2396).
      etki(() => { kurulum.sayi += 1; }, []);
      return (
        <>
          <div>görüntü</div>
          {vurgu?.map((v) => <div key={v.konum.join(',')}>{`vurgu Ø${String(v.capMm)} @ ${v.konum.join(',')}`}</div>)}
          {onizleme ? <div>{`önizleme: ${onizleme.etiket}`}</div> : null}
        </>
      );
    },
  };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); kurulum.sayi = 0; });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown; basliklar: Record<string, string> }

const oturum = (islemler: string[]) => () => json(200, { kullanici: { id: 9, kullaniciAdi: 'deneme', adSoyad: 'Deneme', roller: [], islemler } });
const TUM_ISLEMLER = ['sayfa.geometri', 'geometri.oku', 'geometri.hesapla', 'geometri.yuzey-yaz'];

// Oturum verilmezse kişi 3D Atölyesi'nin bütün işlemlerine sahiptir; yetki testi kendi oturumunu verir.
function sunucuKur(verilen: Record<string, (govde: unknown, yol: string) => Response>) {
  const yollar: Record<string, (govde: unknown, yol: string) => Response> = { 'GET /oturum': oturum(TUM_ISLEMLER), ...verilen };
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol, govde, basliklar: Object.fromEntries(new Headers(secenek?.headers).entries()) });
    const isle = yollar[`${yontem} ${yol}`] ?? yollar[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(govde, yol) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

const GEOMETRI_IKINCI_MENU = TUM_IKINCI_MENU_TANIMLARI.find((t) => t.kok === '/geometri')!;

// Kabuğun ikinci menüsü gibi: bağlantı yalnız maddenin yolunu açar, sorgu taşımaz.
function AltMenu() {
  return <nav aria-label="Alt menü">{GEOMETRI_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler).map((m) => <Link key={m.anahtar} to={m.yol}>{m.baslik}</Link>)}</nav>;
}
const adresIzi = { son: '' };
function Adres() {
  const { pathname, search } = useLocation();
  useEffect(() => { adresIzi.son = `${pathname}${search}`; }, [pathname, search]);
  return null;
}

function ac(adres = '/geometri') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
          <AltMenu />
          <Adres />
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const LISTE: GeometriModelListeCevabi = {
  satirlar: [
    { malzemeNo: 7, malzemeKodu: 'MLZ-0007', malzemeAdi: 'Deneme mil', belgeId: 3, belgeAdi: 'Model mil.step', revizyonId: 41, harf: 'B', revKodu: '03', dosyaTuru: 'step', durum: 'bitti', hataMetni: null },
    { malzemeNo: 8, malzemeKodu: 'MLZ-0008', malzemeAdi: null, belgeId: 4, belgeAdi: 'Model flanş.step', revizyonId: 42, harf: 'A', revKodu: null, dosyaTuru: 'step', durum: 'hata', hataMetni: 'Model okunamadı.' },
  ],
  toplam: 2, sayfa: 1, sayfaBoyu: 50,
};
const ANALIZ: GeometriAnalizCevabi = {
  revizyonId: 41, belgeId: 3, dosyaTuru: 'step', durum: 'bitti',
  is: { durum: 'bitti', denemeSayisi: 1, hataMetni: null, olusturma: '2026-10-31T20:00:00+03:00', baslama: '2026-10-31T20:00:01+03:00', bitis: '2026-10-31T20:00:02+03:00', surum: 3 },
  analiz: {
    motor: 'occt-import-js@0.0.23', kutu: { x: 40, y: 20, z: 10 }, obb: { a: 40, b: 20, c: 10, cap: 22.3607, yon: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
    hacimMm3: 8000, alanMm2: 2800, govdeSayisi: 1, kapali: true, ucgenSayisi: 12, hesapSuresiMs: 200, hesapZamani: '2026-10-31T20:00:02+03:00',
    yuzler: null,
  },
};
const HAM: GeometriHamCevabi = {
  revizyonId: 41, payMm: 2, payKaynagi: 'istek', enAz: { a: 44, b: 24, c: 14 }, kaliteler: ['C45', 'S235'], neden: null, kesmeMm: 3, donel: null, formlar: [], rotaMalzemesi: null,
  oneriler: [{ malzemeNo: 9, kod: 'HM-0009', ad: 'Çubuk Ø25', kalite: 'C45', form: 'cubuk', olcu: { d: 25, l: 3000 }, aile: 'metal', kaliteKodu: 'C45', yogunluk: null, kesimBoyuMm: 44, hamHacimMm3: 21598.4, kesimEnMm: null, eksen: 'a' as const }],
};
const HAM_AYAR: GeometriHamCevabi = { ...HAM, payMm: 3, payKaynagi: 'ayar', enAz: { a: 46, b: 26, c: 16 } };
const oz = (o: Partial<GeometriOzellik> & Pick<GeometriOzellik, 'sira' | 'tur'>): GeometriOzellik => ({
  ust: null, capMm: null, yaricapMm: null, derinlikMm: null, aciDerece: null, genislikMm: null, boyMm: null, gecis: null, dip: null, ic: null, keskin: null,
  eksen: null, konum: null, yuzler: [1], ...o,
});
const OZELLIK: GeometriOzellikCevabi = {
  revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'guncel',
  ozellikler: [
    oz({ sira: 1, tur: 'delik', capMm: 10, derinlikMm: 20, gecis: true, eksen: [0, 0, -1], konum: [15, 15, 20] }),
    oz({ sira: 2, tur: 'havsa', ust: 1, capMm: 16, aciDerece: 90, derinlikMm: 3 }),
    oz({ sira: 3, tur: 'delik', capMm: 5, derinlikMm: 8, gecis: false, dip: 'matkap', aciDerece: 118, eksen: [0, 0, -1], konum: [40, 24, 20] }),
    oz({ sira: 4, tur: 'delik', capMm: 8, derinlikMm: 60, gecis: true, eksen: [1, 0, 0], konum: [0, 15, 8] }),
    oz({ sira: 5, tur: 'kademe', ust: 4, capMm: 11, derinlikMm: 4 }),
    oz({ sira: 6, tur: 'pah', genislikMm: 2.1213, aciDerece: 45, boyMm: 20 }),
    oz({ sira: 7, tur: 'radyus', yaricapMm: 2, ic: false, boyMm: 20 }),
    oz({ sira: 8, tur: 'delik', capMm: 5, derinlikMm: 8, gecis: false, dip: 'matkap', aciDerece: 118, eksen: [0, 0, -1], konum: [50, 24, 20] }),
    oz({ sira: 9, tur: 'delik', capMm: 5, derinlikMm: 8, gecis: false, dip: 'matkap', aciDerece: 118, eksen: [0, 0, -1], konum: [60, 24, 20] }),
  ],
  // Sunucu kuralının (ozellikGruplari) bu listeye verdiği gruplar: adet çok olan önce, eşitse ölçü büyük.
  gruplar: [
    { tur: 'delik', adet: 3, siralar: [3, 8, 9], desen: { tur: 'dogrusal', capMm: null, adimMm: 10, adim2Mm: null, adimDerece: null, satir: null, sutun: 3 }, disAdayi: 'M6', ldOrani: 1.6 },
    { tur: 'delik', adet: 1, siralar: [1], desen: { tur: 'daginik', capMm: null, adimMm: null, adim2Mm: null, adimDerece: null, satir: null, sutun: null }, disAdayi: null, ldOrani: 2 },
    { tur: 'delik', adet: 1, siralar: [4], desen: { tur: 'daginik', capMm: null, adimMm: null, adim2Mm: null, adimDerece: null, satir: null, sutun: null }, disAdayi: null, ldOrani: 7.5 },
    { tur: 'pah', adet: 1, siralar: [6], desen: null, disAdayi: null, ldOrani: null },
    { tur: 'radyus', adet: 1, siralar: [7], desen: null, disAdayi: null, ldOrani: null },
  ],
};
const DOSYA = () => new Response(new Uint8Array([1, 2, 3]), { status: 200 });

describe('3D Atölyesi', () => {
  it('listeyi durumlarıyla gösterir; seçilen modelin analizi ve ham önerisi gelir', async () => {
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ham-onerisi/41': (_g, yol) => json(200, yol.includes('payMm') ? HAM : HAM_AYAR),
    });
    ac();
    expect(await screen.findByText('MLZ-0007')).toBeTruthy();
    expect(screen.getAllByText('Hesaplandı').length).toBeGreaterThan(0);
    expect(screen.getByText('Model flanş.step')).toBeTruthy();
    // Aynı malzemede birden çok model ayırt edilsin: malzeme adı varken belge adı da satırda.
    // 2138-2: merkezin harfi değil revizyon kodu; kodsuz modelde harf yazılmaz.
    expect(screen.getByText('Rev 03 · STEP · Model mil.step')).toBeTruthy();
    expect(screen.getByText('Kodsuz revizyon · STEP')).toBeTruthy();
    expect(screen.getByText(/STL, GLB ve GLTF yüzey ağıdır/)).toBeTruthy();
    expect(screen.getByText('Soldan bir model seçin.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /MLZ-0007/ }));
    expect(await screen.findAllByText('40 x 20 x 10 mm')).toHaveLength(2);
    expect(screen.getByText('8.000 mm³')).toBeTruthy();
    expect(screen.getByText('Ø 22,4 x 40 mm')).toBeTruthy();
    expect(await screen.findByText('görüntü')).toBeTruthy();
    expect(screen.getByText('önizleme: dış kutu ve döndürülmüş kutu')).toBeTruthy();
    // Ham önerisi kendi alt menüsündedir; Analiz sayfası ham okumaz.
    expect(screen.queryByLabelText(/İşleme payı/)).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Ham önerisi' }));
    expect(await screen.findByText('46 x 26 x 16 mm')).toBeTruthy();
    expect(screen.getByText('Boş bırakılırsa sistem ayarı: 3 mm')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/İşleme payı/), { target: { value: '2' } });
    expect(await screen.findByText('44 x 24 x 14 mm')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Stok önerileri' })).getByText('Ø 25 x 3.000 mm')).toBeTruthy();
    expect(screen.getByText('Kesim boyu 44 mm')).toBeTruthy();
    // Önizleme ilk öneridir; başka satır seçilince o önizlenir.
    expect(await screen.findByText(/^önizleme: Yuvarlak çubuk Ø 25 x 3.000 mm/)).toBeTruthy();
    expect(screen.getByText(/pay her yüzde eşit varsayılır/)).toBeTruthy();
    // 3321-2: Malzeme listesi Malzemeler'in kaliteleridir (sınıf adıyla); seçim ham listesini o kaliteye süzer.
    await screen.findByRole('option', { name: 'C45 · Islah, otomat, sementasyon ve havacılık çelikleri' }, { timeout: 15000 });
    expect(screen.getByText("Seçilmedi: bütün kaliteler listelenir; ISO grubu Süre'de elle seçilir.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'metal/islah|C45' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/geometri/ham-onerisi/41?payMm=2&kalite=C45')).toBe(true));
    expect(istekler.some((i) => i.yol === '/geometri/ham-onerisi/41')).toBe(true);
    // 1480: yoğunluk boşken önerinin kalitesinden (C45, Malzemeler tablosu 7,85); 1446 a: yazılan geçerlidir.
    expect(await screen.findByText('C45 kalitesinden (Malzemeler): 7,85 g/cm³; yazarsanız değişir', undefined, { timeout: 15000 })).toBeTruthy();
    expect(screen.getByText('Metal · Islah, otomat, sementasyon ve havacılık çelikleri')).toBeTruthy();
    expect(screen.getByText('≈ 0,063 kg')).toBeTruthy();
    expect(screen.getByText('Ham ağırlık ≈ 0,17 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Yoğunluk/), { target: { value: '2,7' } });
    expect(await screen.findByText('≈ 0,022 kg')).toBeTruthy();
    expect(screen.getByText('Ham ağırlık ≈ 0,058 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Yoğunluk/), { target: { value: '-1' } });
    expect(await screen.findByText('Pozitif bir sayı yazın.')).toBeTruthy();
  });

  it('3321-2: malzeme rotadaki hammaddeden gelir, ham o kaliteyle okunur; Önizle seçimi adrese yazar, Süre bağlantısı aynı seçimle gider', async () => {
    const lama = { ...HAM.oneriler[0]!, malzemeNo: 10, kod: 'ORN-LAMA-50', ad: null, form: 'lama' as const, olcu: { a: 50, b: 30, l: 6000 }, hamHacimMm3: 66000 };
    const rotali: GeometriHamCevabi = {
      ...HAM, oneriler: [HAM.oneriler[0]!, lama],
      rotaMalzemesi: { malzemeNo: 12, kod: 'ORN-HM-0012', kalite: 'C45', aile: 'metal', sinif: null, kaliteKodu: 'C45', opNo: 20 },
    };
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ham-onerisi/41': () => json(200, rotali),
    });
    ac('/geometri/ham?rev=41');
    expect(await screen.findByText('Rotadaki hammadde kartından: ORN-HM-0012', undefined, { timeout: 15000 })).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/geometri/ham-onerisi/41?kalite=C45')).toBe(true));
    await screen.findByRole('option', { name: 'C45 · Islah, otomat, sementasyon ve havacılık çelikleri' }, { timeout: 15000 });
    await waitFor(() => expect((screen.getByLabelText('Malzeme') as HTMLSelectElement).value).toBe('metal/islah|C45'));
    const sureye = await screen.findByRole('link', { name: /Süreyi bu hamla hesapla \(Yuvarlak çubuk/ });
    expect(sureye.getAttribute('href')).toBe('/geometri/sure?rev=41');
    const liste = screen.getByRole('list', { name: 'Stok önerileri' });
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Önizle' })[1]!);
    await waitFor(() => expect(adresIzi.son).toBe('/geometri/ham?rev=41&form=lama'));
    expect(await screen.findByRole('link', { name: /Süreyi bu hamla hesapla \(Lama/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Süreyi bu hamla hesapla/ }).getAttribute('href')).toBe('/geometri/sure?rev=41&form=lama');
    fireEvent.change(screen.getByLabelText(/İşleme payı/), { target: { value: '2' } });
    await waitFor(() => expect(adresIzi.son).toBe('/geometri/ham?rev=41&form=lama&pay=2'));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/geometri/ham-onerisi/41?payMm=2&kalite=C45')).toBe(true));
  });

  it('3321-1: dönel parçada dönme ekseni satırı, rozetler, kartı olmayan form "Malzemeler\'de kart aç" ile; levha neden yazılı; kesme payı isteğe girer', async () => {
    const olmayan = { kesimEnMm: null, enYakinKart: null };
    const flans: GeometriHamCevabi = {
      ...HAM, donel: { kenar: 'c', capMm: 100, boyMm: 10, icCapMm: null },
      oneriler: [{ ...HAM.oneriler[0]!, kod: 'ORN-HM-0012', ad: null, olcu: { d: 105, l: 3000 }, kesimBoyuMm: 17, hamHacimMm3: 147000, eksen: 'c' }],
      formlar: [
        { form: 'cubuk', neden: null, olcu: { d: 104 }, kesimBoyuMm: 17, hamHacimMm3: 144000, ...olmayan },
        { form: 'disk', neden: null, olcu: { d: 104, t: 14 }, kesimBoyuMm: null, hamHacimMm3: 119000, kesimEnMm: null,
          enYakinKart: { malzemeNo: 5, kod: 'ORN-DSK-80', olcu: { d: 80, t: 20 }, eksik: ['d'] } },
        { form: 'levha', neden: 'plaka-degil', olcu: null, kesimBoyuMm: null, hamHacimMm3: null, ...olmayan },
        { form: 'boru', neden: 'delik-yok', olcu: null, kesimBoyuMm: null, hamHacimMm3: null, ...olmayan },
      ],
    };
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ham-onerisi/41': () => json(200, flans),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /MLZ-0007/ }));
    fireEvent.click(await screen.findByRole('link', { name: 'Ham önerisi' }));
    expect((await screen.findByText('Dönel parça')).parentElement?.textContent).toBe('Dönel parça · dönme ekseni kısa kenar (10 mm), dış çap Ø100');
    expect(screen.getByText('kartlarınızda en az talaş')).toBeTruthy();
    expect(screen.getByText('dönel parça, çubuktan')).toBeTruthy();
    expect(screen.getByText('Kesim boyu 17 mm')).toBeTruthy();
    const yok = screen.getByRole('list', { name: 'Kartınız olmayan formlar' });
    expect(within(yok).getAllByRole('listitem')).toHaveLength(2);
    expect(within(yok).getAllByRole('link')).toHaveLength(1);
    expect(within(yok).getByText(/ORN-DSK-80/).textContent).toContain('d ölçüsü yetmiyor');
    expect(within(yok).getByRole('link', { name: "Malzemeler'de kart aç" }).getAttribute('href')).toBe('/malzemeler/yeni');
    expect(screen.getByText('Levha önerilmedi: dönel parça; plaka işi değil.')).toBeTruthy();
    // Neden bu sıra: listeyle aynı; kartlı form sıra numarasıyla, kartsız uygun form sonra, uygun olmayan nedeniyle.
    const sira = within(screen.getByRole('region', { name: 'Neden bu sıra' })).getAllByRole('row').slice(1).map((r) => r as HTMLTableRowElement).map((r) => [r.cells[0]?.textContent, r.cells[3]?.textContent, r.cells[4]?.textContent]);
    expect(sira).toEqual([['Yuvarlak çubuk', '3 mm', '1'], ['Disk', 'yok', 'kartınız yok'], ['Levha / sac', '-', 'plaka işi değil'], ['Boru', '-', 'eksenel delik yok']]);
    fireEvent.change(screen.getByLabelText(/Kesme payı/), { target: { value: '5' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/geometri/ham-onerisi/41?kesmeMm=5')).toBe(true));
  });

  it('2138-2: seçili model başlığı revizyon kodunu yazar; kodsuz modelde harf değil "Kodsuz revizyon"', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/analizler/42': () => json(200, { ...ANALIZ, revizyonId: 42 }),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/modeller/42/dosya': DOSYA,
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /MLZ-0007/ }));
    expect(await screen.findByText('Rev 03 · Model mil.step')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /MLZ-0008/ }));
    expect(await screen.findByText('Kodsuz revizyon · Model flanş.step')).toBeTruthy();
    expect(screen.queryByText(/Rev [AB]\b/)).toBeNull();
  });

  it('4210 A: seçili parçada başlıktaki "Talimat Stüdyosu" parçanın talimat adımlarını 3D Atölyesi > Talimat\'ta açar (Ürün ve Rotalar\'a gitmez)', async () => {
    sunucuKur({
      'GET /oturum': oturum([...TUM_ISLEMLER, 'sayfa.recete-rota']),
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
    });
    ac('/geometri?rev=41');
    const baslik = within(screen.getByRole('banner'));
    // Sayfanın rotası Reçete ve Rota'nındır (bu testin rotalarında yok): bağlantının adresi denetlenir.
    expect((await baslik.findByRole('link', { name: 'Talimat Stüdyosu' })).getAttribute('href')).toBe('/geometri/talimat?urun=7');
  });

  it('4210 A: model seçilmeden ya da rota okuma yetkisi yoksa "Talimat Stüdyosu" görünmez', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /MLZ-0007/ }));
    expect(await screen.findByText('Rev 03 · Model mil.step')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Talimat Stüdyosu' })).toBeNull();
    cleanup();
    sessionStorage.clear();
    sunucuKur({ 'GET /oturum': oturum([...TUM_ISLEMLER, 'sayfa.recete-rota']), 'GET /geometri/modeller': () => json(200, LISTE) });
    ac();
    expect(await screen.findByText('MLZ-0007')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Talimat Stüdyosu' })).toBeNull();
  });

  it('yeniden hesapla okunan sürümle ve istek kimliğiyle gider; kuyruğa alınınca durum değişir', async () => {
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'POST /geometri/analizler/41/yeniden-hesapla': () => json(200, { ...ANALIZ, durum: 'bekliyor', is: { ...ANALIZ.is!, durum: 'bekliyor', surum: 4 } }),
    });
    ac('/geometri?rev=41');
    fireEvent.click(await screen.findByRole('button', { name: /Yeniden hesapla/ }));
    expect(await screen.findByText('Kuyrukta')).toBeTruthy();
    const post = istekler.find((i) => i.yontem === 'POST');
    expect(post?.govde).toEqual({ surum: 3 });
    expect(post?.basliklar['istek-kimligi']).toBeTruthy();
  });

  it('3030: "Yeniden hesapla" yalnız geometri.hesapla işlemi olana görünür; okuyan ölçüleri görür, düğmeyi görmez', async () => {
    sunucuKur({
      'GET /oturum': oturum(['sayfa.geometri', 'geometri.oku']),
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
    });
    ac('/geometri?rev=41');
    expect(await screen.findByText('Analiz (yaklaşık)')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Hacim')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Yeniden hesapla/ })).toBeNull();
  });

  it('3028: taslak model "Yayın bekliyor" rozetiyle listelenir; seçilince adı ve "Yayınla" görünür, yayın belgenin sürümüyle gider', async () => {
    const TASLAK = { ...LISTE.satirlar[0]!, malzemeKodu: 'MLZ-0009', malzemeAdi: 'Deneme braket', belgeId: 9, belgeAdi: 'Model braket.step', revizyonId: 90, revKodu: null, durum: 'yok' as const, yayinda: false };
    const istekler = sunucuKur({
      'GET /oturum': oturum([...TUM_ISLEMLER, 'belge-merkezi.yaz', 'belge-merkezi.yayinla']),
      'GET /geometri/modeller': () => json(200, { ...LISTE, satirlar: [TASLAK, ...LISTE.satirlar], toplam: (LISTE.toplam ?? 0) + 1 }),
      'GET /cizimler/9': () => json(200, { id: 9, surum: 6 }),
      'POST /cizimler/9/revizyonlar/90/yayinla': () => json(200, { id: 9, surum: 7 }),
    });
    ac();
    expect(await screen.findByRole('button', { name: /Model ekle/ })).toBeTruthy();
    const satir = await screen.findByRole('button', { name: /MLZ-0009/ });
    expect(within(satir).getByText('Yayın bekliyor')).toBeTruthy();
    fireEvent.click(satir);
    expect(await screen.findByText('Yayın bekliyor. Yayınlanınca ölçülür, atölyede ve rotada geçerli olur.')).toBeTruthy();
    const ayrinti = screen.getByRole('region', { name: 'Model ayrıntısı' });
    expect(within(ayrinti).getByText('Kodsuz revizyon · Model braket.step')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/geometri/analizler/90'))).toBe(false);
    fireEvent.click(within(ayrinti).getByRole('button', { name: /Yayınla/ }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ surum: 6 }));
  });

  it('3028: yayınlama yetkisi olmayan taslağı seçince düğme değil "Yayınlama yetkisi olan kişi yayınlar." görür; yazma yetkisi yoksa "Model ekle" yok', async () => {
    const TASLAK = { ...LISTE.satirlar[0]!, malzemeKodu: 'MLZ-0009', belgeId: 9, belgeAdi: 'Model braket.step', revizyonId: 90, durum: 'yok' as const, yayinda: false };
    sunucuKur({
      'GET /oturum': oturum(['sayfa.geometri', 'geometri.oku']),
      'GET /geometri/modeller': () => json(200, { ...LISTE, satirlar: [TASLAK, ...LISTE.satirlar], toplam: (LISTE.toplam ?? 0) + 1 }),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /MLZ-0009/ }));
    const ayrinti = screen.getByRole('region', { name: 'Model ayrıntısı' });
    expect(await within(ayrinti).findByText('Yayınlama yetkisi olan kişi yayınlar.')).toBeTruthy();
    expect(within(ayrinti).queryByRole('button', { name: /Yayınla/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Model ekle/ })).toBeNull();
  });

  it('4966: yayınlayamayan, adresten açtığı taslakta da kimin yayınlayacağını okur; uzun listede ilk beş ad, boş listede ne yapacağı yazar', async () => {
    const TASLAK = { ...LISTE.satirlar[0]!, malzemeKodu: 'MLZ-0009', belgeId: 9, belgeAdi: 'Model braket.step', revizyonId: 90, durum: 'yok' as const, yayinda: false };
    const metin = async (yayinlayanlar: string[]) => {
      const istekler = sunucuKur({
        'GET /oturum': oturum(['sayfa.geometri', 'geometri.oku', 'belge-merkezi.yaz']),
        'GET /geometri/modeller': () => json(200, { ...LISTE, satirlar: [TASLAK], toplam: 1, yayinlayanlar }),
      });
      ac('/geometri?rev=90');
      const p = await screen.findByText(/^Yayınlayabilecek kişiler|^Yayınlama yetkisi olan etkin/);
      expect(screen.queryByRole('button', { name: /Yayınla/ })).toBeNull();
      expect(istekler.some((i) => i.yontem !== 'GET')).toBe(false);
      cleanup();
      return p.textContent;
    };
    expect(await metin(['Deneme Bir', 'Deneme İki'])).toBe('Yayınlayabilecek kişiler: Deneme Bir, Deneme İki.');
    expect(await metin(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toBe('Yayınlayabilecek kişiler: A, B, C, D, E ve 2 kişi daha.');
    expect(await metin([])).toBe('Yayınlama yetkisi olan etkin kişi yok; sistem yöneticisine haber verin.');
  });

  it('3028: "Model ekle" malzeme seçicisinin istediği belge-merkezi.yaz ile görünür; yalnız malzemeler.yaz olana görünmez', async () => {
    sunucuKur({ 'GET /oturum': oturum(['sayfa.geometri', 'geometri.oku', 'malzemeler.yaz']), 'GET /geometri/modeller': () => json(200, LISTE) });
    ac();
    expect(await screen.findByRole('button', { name: /MLZ-0007/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Model ekle/ })).toBeNull();
    cleanup();
    sunucuKur({ 'GET /oturum': oturum(['sayfa.geometri', 'geometri.oku', 'belge-merkezi.yaz']), 'GET /geometri/modeller': () => json(200, LISTE) });
    ac();
    expect(await screen.findByRole('button', { name: /Model ekle/ })).toBeTruthy();
  });

  it('GEO-1: ikinci "Yeniden hesapla" yeni kimlikle gider; çift tık tek istek', async () => {
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'POST /geometri/analizler/41/yeniden-hesapla': () => json(200, ANALIZ),
    });
    ac('/geometri?rev=41');
    const dugme = await screen.findByRole('button', { name: /Yeniden hesapla/ });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => expect(screen.getByRole('button', { name: /Yeniden hesapla/ }).hasAttribute('disabled')).toBe(false));
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Yeniden hesapla/ }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    const [ilk, ikinci] = istekler.filter((i) => i.yontem === 'POST').map((i) => i.basliklar['istek-kimligi']);
    expect(ikinci).toBeTruthy();
    expect(ikinci).not.toBe(ilk);
  });

  it('yayından düşen revizyon bağlantısı aynı belgenin yayındaki revizyonuna gider; bulunamazsa açıklar', async () => {
    const istekler = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/40': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' }),
      'GET /geometri/modeller/40/dosya': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' }),
      'GET /geometri/modeller/40/guncel': () => json(200, { revizyonId: 41 }),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/analizler/39': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' }),
      'GET /geometri/modeller/39/dosya': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Yok.' }),
      'GET /geometri/modeller/39/guncel': () => json(200, { revizyonId: null }),
    });
    ac('/geometri?rev=40');
    expect(await screen.findByText(/aynı belgenin yayındaki revizyonu açıldı/)).toBeTruthy();
    expect(await screen.findByText('8.000 mm³')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/geometri/analizler/41')).toBe(true);
    cleanup();
    ac('/geometri?rev=39');
    expect(await screen.findByText(/Bu model artık listede değil/)).toBeTruthy();
  });

  it('yetkisiz kullanıcıya yetki iletisi, boş listede yol gösteren ileti', async () => {
    sunucuKur({ 'GET /geometri/modeller': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }) });
    ac();
    expect(await screen.findByText('3D Atölyesi için yetkiniz yok.')).toBeTruthy();
    cleanup();
    sunucuKur({ 'GET /geometri/modeller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }) });
    ac();
    expect(await screen.findByText(/3B modeli olan malzeme yok/)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'yok' } });
    expect(await screen.findByText('Aramaya ya da süzgece uyan model yok.')).toBeTruthy();
    expect(screen.queryByText(/3B modeli olan malzeme yok/)).toBeNull();
  });

  it('hesaplanamayan modelde hata metni ve kapalı olmayan modelde hacim yerine açıklama', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, {
        ...ANALIZ, durum: 'hata', is: { ...ANALIZ.is!, durum: 'hata', hataMetni: 'Hesap 120 saniyede bitmedi.' },
        analiz: { ...ANALIZ.analiz!, kapali: false, hacimMm3: null },
      }),
      'GET /geometri/modeller/41/dosya': DOSYA,
    });
    ac('/geometri?rev=41');
    expect(await screen.findByText('Hesap 120 saniyede bitmedi.')).toBeTruthy();
    expect(screen.getByText('Model kapalı değil, hesaplanamadı')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: /Yeniden hesapla/ }).hasAttribute('disabled')).toBe(false));
  });
  it('3281-1: özellikler kartı delikleri gruplu gösterir (adet, desen, diş adayı, özet); grup seçilince bütün delikleri vurgulanır ve açılır, ikinci dokunuş kaldırır', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, OZELLIK),
    });
    ac('/geometri/ozellikler?rev=41');
    expect(await screen.findByText('Özellikler (öneri)')).toBeTruthy();
    // Önizleme: konumu olan bütün delikler.
    expect(await screen.findByText(/^önizleme: \d+ delik$/)).toBeTruthy();
    expect(await screen.findByText('5 delik · 3 grup')).toBeTruthy();
    expect(screen.getByText('giriş yönü').nextElementSibling?.textContent).toBe('2');
    expect(screen.getByText('en derin L/D').nextElementSibling?.textContent).toBe('7,5');
    const grup = screen.getByRole('button', { name: /Ø5 kör · 8 mm/ });
    expect(grup.textContent).toContain('× 3');
    expect(grup.textContent).toContain('doğrusal · adım 10');
    expect(grup.textContent).toContain('M6 adayı');
    expect(screen.getByRole('button', { name: /Ø10 geçiş · 20 mm/ }).textContent).toContain('Havşa Ø16 x 90° · Üst yüz (Z)');
    expect(screen.getByRole('button', { name: /Ø8 geçiş/ }).textContent).toContain('Kademe Ø11 x 4 mm · Yan yüz (X)');
    expect(screen.getByText('Pah 1,5 x 45°')).toBeTruthy();
    expect(screen.getByText('R2 dış kenar')).toBeTruthy();
    expect(screen.queryByText(/derin delik/)).toBeNull();
    expect(grup.getAttribute('aria-expanded')).toBe('false');
    expect(grup.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(grup);
    expect(await screen.findByText('vurgu Ø5 @ 40,24,20')).toBeTruthy();
    expect(screen.getByText('vurgu Ø5 @ 50,24,20')).toBeTruthy();
    expect(screen.getByText('vurgu Ø5 @ 60,24,20')).toBeTruthy();
    expect(screen.queryByText('vurgu Ø10 @ 15,15,20')).toBeNull();
    expect(grup.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Delik 3')).toBeTruthy();
    fireEvent.click(grup);
    await waitFor(() => expect(screen.queryByText(/^vurgu/)).toBeNull());
    expect(screen.queryByText('Delik 3')).toBeNull();
    // Pah ve radyüsün konumu yok: seçilemez (düğme değildir).
    expect(screen.queryByRole('button', { name: /Pah/ })).toBeNull();
  });

  it('3281-1: L/D 10 üstü grup derin delik uyarısı taşır ve özet sayısı uyarı görünümündedir', async () => {
    const derin: GeometriOzellikCevabi = {
      revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'guncel',
      ozellikler: [oz({ sira: 1, tur: 'delik', capMm: 3, derinlikMm: 36, gecis: false, dip: 'matkap', aciDerece: 118, eksen: [0, 1, 0], konum: [60, 0, 10] })],
      gruplar: [{ tur: 'delik', adet: 1, siralar: [1], desen: { tur: 'daginik', capMm: null, adimMm: null, adim2Mm: null, adimDerece: null, satir: null, sutun: null }, disAdayi: null, ldOrani: 12 }],
    };
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, derin),
    });
    ac('/geometri/ozellikler?rev=41');
    expect(await screen.findByText('derin delik L/D 12')).toBeTruthy();
    expect(screen.getByText('1 delik · 1 grup')).toBeTruthy();
    expect(screen.getByText('en derin L/D').parentElement?.className).toContain('tc-g3b-oz-uyari');
  });

  it('3281-1: yalnız pah ve radyüs tanınan parçada başlık özellik sayısını yazar, delik sayıları çizilmez (sıfır uydurulmaz)', async () => {
    const kenar: GeometriOzellikCevabi = {
      revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'guncel',
      ozellikler: [oz({ sira: 1, tur: 'pah', genislikMm: 2.1213, aciDerece: 45, boyMm: 20 }), oz({ sira: 2, tur: 'pah', genislikMm: 2.1213, aciDerece: 45, boyMm: 20 })],
      gruplar: [{ tur: 'pah', adet: 2, siralar: [1, 2], desen: null, disAdayi: null, ldOrani: null }],
    };
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, kenar),
    });
    ac('/geometri/ozellikler?rev=41');
    expect(await screen.findByText('2 özellik')).toBeTruthy();
    expect(screen.getByText('Pah 1,5 x 45°')).toBeTruthy();
    expect(screen.queryByText(/0 delik/)).toBeNull();
    expect(screen.queryByText('giriş yönü')).toBeNull();
  });

  it('4408: cep ve kanal kendi başlığında ölçüsüyle; eski modelde yeniden okunuyor, okunamayanda okunamadı yazar ("yok" denmez)', async () => {
    const kur = (c: GeometriOzellikCevabi) => {
      sunucuKur({
        'GET /geometri/modeller': () => json(200, LISTE),
        'GET /geometri/analizler/41': () => json(200, ANALIZ),
        'GET /geometri/modeller/41/dosya': DOSYA,
        'GET /geometri/ozellikler/41': () => json(200, c),
      });
      ac('/geometri/ozellikler?rev=41');
    };
    const grup = (tur: GeometriOzellikCevabi['gruplar'] extends (infer G)[] | null ? G extends { tur: infer T } ? T : never : never, siralar: number[]) =>
      ({ tur, adet: siralar.length, siralar, desen: null, disAdayi: null, ldOrani: null });
    kur({
      revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'guncel',
      ozellikler: [
        oz({ sira: 1, tur: 'cep', derinlikMm: 24, yaricapMm: 3, keskin: false, eksen: [0, 0, -1] }), oz({ sira: 2, tur: 'cep', derinlikMm: 24, yaricapMm: 3, keskin: false, eksen: [0, 0, -1] }),
        oz({ sira: 3, tur: 'pah', genislikMm: 2.1213, aciDerece: 45, boyMm: 20 }),
      ],
      gruplar: [grup('cep', [1, 2]), grup('pah', [3])],
    });
    expect(await screen.findByRole('heading', { name: 'Cep ve kanal' })).toBeTruthy();
    const satir = screen.getByText('Cep · derinlik 24 mm').closest('li')!;
    expect(satir.textContent).toContain('Üst yüz (Z) · köşe R3');
    expect(satir.textContent).toContain('× 2');
    expect(screen.queryByText(/yeniden okunuyor/)).toBeNull();
    cleanup();
    kur({ revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'bekliyor', ozellikler: [oz({ sira: 1, tur: 'pah' })], gruplar: [grup('pah', [1])] });
    expect(await screen.findByText(/^Cep ve kanal için model arka planda yeniden okunuyor/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Cep ve kanal' })).toBeNull();
    cleanup();
    kur({ revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'okunamadi', ozellikler: [], gruplar: [] });
    expect(await screen.findByText(/^Tanınan özellik yok\. Bu modelde cep ve kanal okunamadı/)).toBeTruthy();
  });

  it('2044-2: yüzler okunamadıysa ve özellik yoksa ayrı ileti; hesap sürerken özellik okunmaz', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, { revizyonId: 41, motor: null, tanima: null, ozellikler: null, gruplar: null }),
    });
    ac('/geometri/ozellikler?rev=41');
    expect(await screen.findByText(/yüzleri okunamadı; özellik tanınamadı/)).toBeTruthy();
    cleanup();
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, { revizyonId: 41, motor: 'libcascade@3.1.0', tanima: 'guncel', ozellikler: [], gruplar: [] }),
    });
    ac('/geometri/ozellikler?rev=41');
    expect(await screen.findByText('Tanınan özellik yok.')).toBeTruthy();
    cleanup();
    const ikinci = sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/42': () => json(200, { ...ANALIZ, revizyonId: 42, durum: 'calisiyor' }),
      'GET /geometri/modeller/42/dosya': DOSYA,
    });
    ac('/geometri/ozellikler?rev=42');
    // Özellikler ve montaj kartı (2113) hesap bitene kadar bekler.
    expect(await screen.findAllByText('Hesap sürüyor; sonuç gelince burada görünür.')).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Montaj' }));
    expect(await screen.findAllByText('Hesap sürüyor; sonuç gelince burada görünür.')).toHaveLength(1);
    expect(ikinci.some((i) => i.yol.startsWith('/geometri/ozellikler') || i.yol.startsWith('/geometri/montaj'))).toBe(false);
  });

  it('2396: ikinci menü maddeleri çalışma listesiyle aynı sırada, hepsi sayfa.geometri; Talimat (4210 A, Reçete ve Rota sayfası) sonda rota okuyana; Süre kalibrasyonu ayrı grupta', () => {
    const [calismalar, ayarlar] = GEOMETRI_IKINCI_MENU.gruplar;
    expect(ayarlar?.maddeler.map((m) => [m.yol, m.islem])).toEqual([['/geometri/kalibrasyon', 'geometri.kalibrasyon']]);
    const talimat = calismalar!.maddeler.at(-1)!;
    expect([talimat.yol, talimat.islem, talimat.veya]).toEqual(['/geometri/talimat', 'recete-rota.oku', ['sayfa.recete-rota', 'rota.talimat-yaz']]);
    const maddeler = calismalar!.maddeler.slice(0, -1);
    expect(maddeler.map((m) => m.yol)).toEqual(CALISMA_ADLARI.map(calismaYolu));
    expect(maddeler.map((m) => m.baslik)).toEqual(CALISMA_ADLARI.map((a) => CALISMALAR[a].baslik));
    expect(new Set(maddeler.map((m) => m.islem))).toEqual(new Set(['sayfa.geometri']));
  });

  it('2396: alt menü geçişinde seçili model korunur, görüntü yeniden kurulmaz; tanınmayan çalışma köke döner', async () => {
    sunucuKur({
      'GET /geometri/modeller': () => json(200, LISTE),
      'GET /geometri/analizler/41': () => json(200, ANALIZ),
      'GET /geometri/modeller/41/dosya': DOSYA,
      'GET /geometri/ozellikler/41': () => json(200, OZELLIK),
      'GET /geometri/montaj/41': () => json(200, { revizyonId: 41, neden: 'montaj-yok', dugumler: null, bilesenler: [] }),
    });
    ac('/geometri?rev=41');
    expect(await screen.findByText('8.000 mm³')).toBeTruthy();
    await screen.findByText('görüntü');
    expect(kurulum.sayi).toBe(1);
    fireEvent.click(screen.getByRole('link', { name: 'Montaj' }));
    await waitFor(() => expect(adresIzi.son).toBe('/geometri/montaj?rev=41'));
    fireEvent.click(screen.getByRole('link', { name: 'Özellikler' }));
    expect(await screen.findByText('Özellikler (öneri)')).toBeTruthy();
    expect(adresIzi.son).toBe('/geometri/ozellikler?rev=41');
    expect(screen.queryByText('8.000 mm³')).toBeNull();
    expect(kurulum.sayi).toBe(1);
    cleanup();
    sessionStorage.clear();
    sunucuKur({ 'GET /geometri/modeller': () => json(200, LISTE) });
    ac('/geometri/yok?rev=41');
    await waitFor(() => expect(adresIzi.son).toBe('/geometri?rev=41'));
  });
});
