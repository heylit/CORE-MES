import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { BelgeSatiri } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { GrupSayilariCevabi, SuzgecDegerleriCevabi } from '#paylasilan/sozlesme/belge-listesi.ts';
import { DIGER_BELGE_TURLERI } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from './anahtarlar.ts';
import { belgeKisaTarifi } from './belge-sutunlari.tsx';
import { Belgeler, butunBelgeler } from './Belgeler.tsx';
import { belgeListesiYolu, tekListeAdresi } from './liste-adresi.ts';

const { csvIndir } = vi.hoisted(() => ({ csvIndir: vi.fn() }));
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...(await asil<object>()), csvIndir }));

const satir = (id: number, ek: Partial<BelgeSatiri> = {}): BelgeSatiri => ({
  id, ad: `ORN belge ${String(id)}`, tur: 'teknik-resim', aktif: true, yayindakiHarf: 'A', sonHarf: 'A', yayindakiRevKodu: '01', sonRevKodu: '01', dosyaTuru: 'pdf', bagSayisi: 0,
  yuklendi: '2026-10-05T08:00:00.000Z', yukleyenAd: 'ORN Yükleyen', guncellendi: '2026-11-20T08:00:00.000Z', surum: 1, bag: null, onizleme: null,
  iz: { acan: { ad: 'ORN Açan', zaman: '2026-10-05T08:00:00.000Z' }, duzenleyen: null }, ...ek,
});
const SAYILAR: GrupSayilariCevabi = {
  gruplar: { tumu: 9, 'teknik-resim': 4, '3b-model': 3, fotograf: 1, diger: 1, arsiv: 2 },
  digerler: { makine: 0, sertifika: 1, irsaliye: 0, rapor: 0, kroki: 0, diger: 0 }, modeller: { malzeme: 2, makine: 1 },
};
const DEGERLER: Record<string, SuzgecDegerleriCevabi> = {
  malzeme: { degerler: [{ deger: 'yok', ad: 'Bağlı değil', sayi: 2 }, { deger: 'malzemeler:41', ad: 'ORN-MM-41 ORN flanş', sayi: 6 }, { deger: 'malzemeler:42', ad: 'ORN-MM-42 ORN mil', sayi: 5 }], fazla: 7, toplam: 9 },
  kisi: { degerler: [{ deger: '3', ad: 'ORN Açan', sayi: 8 }, { deger: '5', ad: 'ORN Yükleyen', sayi: 4 }], fazla: 0, toplam: 9 },
  tur: { degerler: [{ deger: 'teknik-resim', ad: null, sayi: 3 }, { deger: 'teknik-resim:kalite', ad: null, sayi: 1 }], fazla: 0, toplam: 9 },
  revizyon: { degerler: [{ deger: 'taslak', ad: null, sayi: 1 }, { deger: 'yayinda-taslak', ad: null, sayi: 2 }], fazla: 0, toplam: 9 },
};

let istekler: URL[];
let liste: (p: URLSearchParams) => { satirlar: BelgeSatiri[]; toplam: number; sayfa: number; sayfaBoyu: number };
let islemler: string[];
let sayilar: GrupSayilariCevabi;
let istemci: QueryClient;
const YAZAR = ['sayfa.cizimler', 'belge-merkezi.oku', 'belge-merkezi.yaz'];
beforeEach(() => {
  istekler = [];
  islemler = YAZAR;
  sayilar = SAYILAR;
  liste = () => ({ satirlar: [satir(1)], toplam: 1, sayfa: 1, sayfaBoyu: 50 });
  csvIndir.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const u = new URL(adres, 'http://orn');
    istekler.push(u);
    const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
    if (u.pathname === '/api/oturum') return json({ kullanici: { id: 1, ad: 'ORN Kişi', islemler } });
    if (u.pathname === '/api/cizimler') return json(liste(u.searchParams));
    if (u.pathname === '/api/cizimler/grup-sayilari') return json(sayilar);
    if (u.pathname === '/api/cizimler/suzgec-degerleri') return json(DEGERLER[u.searchParams.get('sutun') ?? '']);
    if (u.pathname === '/api/cizimler/menu-sayaclari') return json({ tumu: 9 });
    return json({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

let geri: () => void;
function Adres() {
  const k = useLocation();
  const git = useNavigate();
  geri = () => { void git(-1); };
  return <output aria-label="adres">{k.pathname + decodeURIComponent(k.search)}</output>;
}
function ac(adres: string) {
  istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Adres />
          <Routes><Route path="/cizimler" element={<Belgeler />} /><Route path="/cizimler/belge/:id" element={<p>Belge sayfası</p>} /></Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const adres = () => screen.getByRole('status', { name: 'adres' }).textContent;
const sonListe = () => istekler.filter((u) => u.pathname === '/api/cizimler').at(-1)?.searchParams;
const degerIstekleri = () => istekler.filter((u) => u.pathname.endsWith('/suzgec-degerleri'));
const cip = (ad: string) => screen.getByRole('button', { name: ad });
const menuAc = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: `${ad} sütunu` })); };
const kutu = (ad: RegExp) => screen.findByRole<HTMLInputElement>('checkbox', { name: ad });

describe('5361 eski adresler (T5)', () => {
  it.each<readonly [string, string, string]>([
    ['/cizimler/teknik-resim', '', '/cizimler?grup=teknik-resim'],
    ['/cizimler/3b-model', '', '/cizimler?grup=3b-model&alt=malzeme'],
    ['/cizimler/fotograf', '?ara=orn', '/cizimler?ara=orn&grup=fotograf'],
    ['/cizimler/digerleri', '', '/cizimler?grup=diger&alt=makine'],
    ['/cizimler/digerleri', '?tur=irsaliye', '/cizimler?grup=diger&alt=irsaliye'],
    ['/cizimler/digerleri', '?tur=bilinmeyen&yeni=1', '/cizimler?yeni=1&grup=diger&alt=makine'],
    ['/cizimler/arsiv', '?yeni=1', '/cizimler?yeni=1&grup=arsiv'],
    ['/cizimler', '?kullanim=yanlis&ara=orn', '/cizimler?ara=orn'],
    ['/cizimler/fotograf', '?kullanim=orijinal', '/cizimler?grup=fotograf&turler=fotograf'],
    ...DIGER_BELGE_TURLERI.map((t) => [`/cizimler/${t}`, '?ara=orn', `/cizimler?ara=orn&grup=diger&alt=${t}`] as const),
  ])('%s%s', (yol, sorgu, beklenen) => { expect(tekListeAdresi(yol, sorgu)).toBe(beklenen); });

  it('silinen belgeden dönülen liste belgenin türündedir', () => {
    expect(belgeListesiYolu('3b-model')).toBe('/cizimler?grup=3b-model');
    expect(belgeListesiYolu('rapor')).toBe('/cizimler?grup=diger&alt=rapor');
  });
});

describe('5361 Çizim Merkezi tek liste', () => {
  it('çipler sayılı; çip değişince arama ve sütun süzgeci kalır, sayfa ve alt seçim sıfırlanır, geri tuşu önceki çipe döner (CM2, T13)', async () => {
    liste = (p) => ({ satirlar: [satir(1)], toplam: 120, sayfa: Number(p.get('sayfa')), sayfaBoyu: 50 });
    ac('/cizimler?grup=diger&alt=sertifika&ara=orn&kisiler=5&sayfa=2');
    fireEvent.click(await screen.findByRole('button', { name: 'Fotoğraf 1' }));
    expect(adres()).toBe('/cizimler?ara=orn&kisiler=5&grup=fotograf');
    await waitFor(() => { expect(Object.fromEntries(sonListe()!)).toEqual({ grup: 'fotograf', ara: 'orn', kisiler: '5', sayfa: '1', sayfaBoyu: '50' }); });
    expect(await screen.findByRole('button', { name: 'Açan / düzenleyen süzgecini kaldır: ORN Yükleyen' })).toBeTruthy();
    geri();
    await waitFor(() => { expect(adres()).toBe('/cizimler?grup=diger&alt=sertifika&ara=orn&kisiler=5&sayfa=2'); });
  });

  it('arama her harfte geçmişe eklenmez; bilinmeyen grup, sütun ve eski sıralama alanı listeyi bozmaz (E6, E10)', async () => {
    ac('/cizimler?grup=yok&sirala=dosya&yon=artan');
    const ara = await screen.findByRole('searchbox', { name: 'Belgelerde ara' });
    await waitFor(() => { expect(Object.fromEntries(sonListe()!)).toEqual({ grup: 'tumu', sayfa: '1', sayfaBoyu: '50' }); });
    fireEvent.click(cip('Arşiv 2'));
    for (const m of ['o', 'or', 'orn']) fireEvent.change(ara, { target: { value: m } });
    await waitFor(() => { expect(sonListe()!.get('ara')).toBe('orn'); });
    geri();
    await waitFor(() => { expect(adres()).toBe('/cizimler?grup=yok'); });
  });

  it('sayılar arama ve süzgeçle istenir, grubun kendisiyle değil; komuttan sonra hemen yenilenir (E8, T11)', async () => {
    ac('/cizimler?grup=arsiv&ara=orn');
    await screen.findByRole('button', { name: 'Arşiv 2' });
    expect(istekler.filter((u) => u.pathname.endsWith('/grup-sayilari')).map((u) => u.search)).toEqual(['?ara=orn']);
    sayilar = { ...SAYILAR, gruplar: { ...SAYILAR.gruplar, arsiv: 3 } };
    await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
    expect(await screen.findByRole('button', { name: 'Arşiv 3' })).toBeTruthy();
  });

  it('son sayfanın son belgesi gidince önceki sayfa açılır (T11)', async () => {
    liste = (p) => ({ satirlar: [satir(1)], toplam: 50, sayfa: Math.min(1, Number(p.get('sayfa'))), sayfaBoyu: 50 });
    ac('/cizimler?sayfa=2');
    await waitFor(() => { expect(adres()).toBe('/cizimler'); });
  });

  it.each([
    ['', 'teknik-resim'], ['?grup=teknik-resim', 'teknik-resim'], ['?grup=3b-model', '3b-model'], ['?grup=fotograf', 'fotograf'],
    ['?grup=diger&alt=sertifika', 'sertifika'], ['?grup=diger', ''],
  ])('yeni belge penceresi seçili türle açılır: "%s" (T6)', async (sorgu, tur) => {
    ac(`/cizimler${sorgu}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni belge' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni belge' });
    expect(within(pencere).getByLabelText<HTMLSelectElement>(/^Tür/).value).toBe(tur);
    expect(pencere.querySelector('input[type="file"]') === null, 'tür seçilmeden dosya seçilmez').toBe(tur === '');
    expect(within(pencere).queryByText('Dosya alanı türü seçince açılır.') !== null, 'eksik olan yazılır').toBe(tur === '');
  });

  it.each([['?grup=diger&alt=irsaliye&yeni=1', YAZAR], ['?grup=arsiv&yeni=1', YAZAR], ['?yeni=1', ['sayfa.cizimler']]])('"%s": irsaliyede, arşivde ve okurda yeni belge açılmaz (T6)', async (sorgu, yetki) => {
    islemler = yetki;
    ac(`/cizimler${sorgu}`);
    await screen.findByText('ORN belge 1');
    expect(screen.queryByRole('button', { name: 'Yeni belge' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('değerler menü açılınca istenir; "Tümü" belge sayısını yazar; bir işaret kalkınca ötekilerin hepsi kalır, görünmeyenler dahil (CM8a, E3)', async () => {
    ac('/cizimler?grup=teknik-resim');
    await screen.findByText('ORN belge 1');
    expect(degerIstekleri()).toEqual([]);
    menuAc('Bağlı malzeme');
    const tumu = await kutu(/^Tümü/);
    expect(tumu.closest('label')?.textContent, '2 + 6 + 5 değil: belge birden çok malzemede sayılabilir').toBe('Tümü9');
    expect(degerIstekleri().map((u) => Object.fromEntries(u.searchParams))).toEqual([{ sutun: 'malzeme', grup: 'teknik-resim' }]);
    expect(screen.getByText('7 değer daha; aramayla daraltın')).toBeTruthy();
    fireEvent.click(await kutu(/^ORN-MM-41/));
    await waitFor(() => { expect(sonListe()!.get('baglar')).toBe('degil:malzemeler:41'); });
    expect(screen.getByRole('button', { name: 'Bağlı malzeme süzgecini kaldır: ORN-MM-41 ORN flanş dışındakiler' })).toBeTruthy();
    fireEvent.click(await kutu(/^Tümü/));
    await waitFor(() => { expect(sonListe()!.has('baglar')).toBe(false); });
    fireEvent.click(await kutu(/^Tümü/));
    await waitFor(() => { expect(sonListe()!.get('baglar')).toBe('hic'); });
    fireEvent.click(await kutu(/^Bağlı değil/));
    await waitFor(() => { expect(sonListe()!.get('baglar')).toBe('yok'); });
  });

  it('sütunda yazılan metin sunucuya gider, değer listesini de daraltır; kişi sütunu kendi alanlarını yazar', async () => {
    ac('/cizimler');
    await screen.findByText('ORN belge 1');
    menuAc('Açan / düzenleyen');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Açan / düzenleyen süzgeci' }), { target: { value: 'yük' } });
    await waitFor(() => { expect(sonListe()!.get('kisiMetni')).toBe('yük'); });
    await waitFor(() => { expect(degerIstekleri().at(-1)?.searchParams.get('kisiMetni')).toBe('yük'); });
    fireEvent.click(await kutu(/^Tümü/));
    fireEvent.click(await kutu(/^ORN Yükleyen/));
    await waitFor(() => { expect(sonListe()!.get('kisiler')).toBe('5'); });
  });

  it('tür ve revizyon değerleri ekrandaki adıyla seçilir; değerleri az olduğu için metin girdisi yok', async () => {
    ac('/cizimler');
    await screen.findByText('ORN belge 1');
    menuAc('Tür');
    fireEvent.click(await kutu(/^Teknik resim, kalite türevi/));
    await waitFor(() => { expect(sonListe()!.get('turler')).toBe('degil:teknik-resim:kalite'); });
    expect(screen.queryByRole('searchbox', { name: 'Tür süzgeci' })).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    menuAc('Revizyon');
    fireEvent.click(await kutu(/^Yayında ve yeni taslak/));
    await waitFor(() => { expect(sonListe()!.get('revizyonDurumu')).toBe('degil:yayinda-taslak'); });
  });

  it('"Süzgeci temizle" aramayı ve bütün sütun süzgeçlerini kaldırır, çip kalır; boş ileti nedeni söyler', async () => {
    liste = () => ({ satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
    ac('/cizimler?grup=fotograf&ara=orn&bagMetni=mil&kisiler=5&turler=fotograf');
    expect(await screen.findByText('Aramaya ya da süzgece uyan belge yok')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    await waitFor(() => { expect(adres()).toBe('/cizimler?grup=fotograf'); });
    expect(await screen.findByText('Bu grupta belge yok')).toBeTruthy();
    fireEvent.click(cip('Arşiv 2'));
    expect(await screen.findByText('Arşivde belge yok')).toBeTruthy();
  });

  it('sonraki revizyonu yükleyen Revizyon\'un altında yazar; ilk dosyada yazmaz, o kişi zaten açandır (CM6b)', async () => {
    liste = () => ({ satirlar: [satir(1), satir(2, { sonHarf: 'B', sonRevKodu: '02' })], toplam: 2, sayfa: 1, sayfaBoyu: 50 });
    ac('/cizimler');
    const tr = (await screen.findByText('ORN belge 2')).closest('tr')!;
    expect(within(tr).getByText('Yükleyen ORN Yükleyen')).toBeTruthy();
    expect(within(tr).getByText('Taslak 02')).toBeTruthy();
    expect(within(screen.getByText('ORN belge 1').closest('tr')!).queryByText(/^Yükleyen/)).toBeNull();
  });

  it('telefondaki kısa kayıtta yükleyen kişi satırındadır: rozetin yanına konunca büyük yazıda malzemeyi harf harf böler', () => {
    const k = belgeKisaTarifi(satir(2, { sonHarf: 'B', sonRevKodu: '02' }), () => ({ icerik: null, sutunlar: [] }));
    render(<>{k.rozet?.icerik}</>);
    expect(document.body.textContent).toBe('01Taslak 02');
    expect(k.satirlar?.[1]?.map((p) => p?.icerik)).toEqual(['Açan ORN Açan', null, 'Yükleyen ORN Yükleyen']);
    const ilkDosya = belgeKisaTarifi(satir(1), () => ({ icerik: null, sutunlar: [] }));
    expect(ilkDosya.satirlar?.[1]?.at(-1)?.icerik).toBeNull();
  });

  it('"Açan / düzenleyen" başlığı son değişikliğe göre sıralar, üçüncü basışta varsayılana döner (E7)', async () => {
    liste = () => ({ satirlar: [satir(1), satir(2)], toplam: 2, sayfa: 1, sayfaBoyu: 50 });
    ac('/cizimler');
    await screen.findByText('ORN belge 1');
    const baslik = () => within(screen.getAllByRole('columnheader').find((h) => h.dataset['sutun'] === 'kayitIzi')!).getAllByRole('button')[0]!;
    fireEvent.click(baslik());
    await waitFor(() => { expect([sonListe()!.get('sirala'), sonListe()!.get('yon')]).toEqual(['guncellendi', 'artan']); });
    fireEvent.click(baslik());
    await waitFor(() => { expect(sonListe()!.get('yon')).toBe('azalan'); });
    fireEvent.click(baslik());
    await waitFor(() => { expect(sonListe()!.has('sirala')).toBe(false); });
  });

  it('satıra basınca belge açılır; geri dönünce süzgeç, sayfa ve sıra aynıdır (T12)', async () => {
    liste = (p) => ({ satirlar: [satir(1), satir(2)], toplam: 120, sayfa: Number(p.get('sayfa')), sayfaBoyu: 50 });
    ac('/cizimler?grup=teknik-resim&ara=orn&sirala=ad&yon=azalan&sayfa=2');
    fireEvent.click(await screen.findByText('ORN belge 2'));
    expect(await screen.findByText('Belge sayfası')).toBeTruthy();
    expect(adres()).toBe('/cizimler/belge/2');
    geri();
    await screen.findByText('ORN belge 2');
    expect(adres()).toBe('/cizimler?grup=teknik-resim&ara=orn&sirala=ad&yon=azalan&sayfa=2');
  });
});

describe('5361 CSV (CM9, T14)', () => {
  const HEPSI = Array.from({ length: 420 }, (_, i) => satir(i + 1, i === 5 ? { tur: 'teknik-resim', kullanim: 'kalite', dosyaTuru: 'png' } : {}));
  const sayfala = (hepsi: BelgeSatiri[], p: URLSearchParams) => {
    const boy = Number(p.get('sayfaBoyu') ?? 50); const sayfa = Number(p.get('sayfa'));
    return { satirlar: hepsi.slice((sayfa - 1) * boy, sayfa * boy), toplam: hepsi.length, sayfa, sayfaBoyu: boy };
  };

  it('ekrandaki sayfa değil süzülen listenin bütünü aktarılır; dosya türü, güncelleme ve son yükleyen ayrı sütundadır', async () => {
    liste = (p) => sayfala(HEPSI, p);
    ac('/cizimler?grup=teknik-resim&ara=orn');
    await screen.findByText('ORN belge 1');
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    await waitFor(() => { expect(csvIndir).toHaveBeenCalled(); });
    const [ad, basliklar, satirlar] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
    expect(ad).toBe('belgeler');
    expect(basliklar).toEqual(['Belge', 'Bağlı malzeme', 'Açan / düzenleyen', 'Revizyon', 'Tür', 'Dosya', 'Güncellendi', 'Son dosya yüklendi', 'Son dosyayı yükleyen']);
    expect(satirlar.length).toBe(420);
    expect(satirlar[5]).toEqual(['ORN belge 6', 'Bağlı değil', expect.stringContaining('ORN Açan'), '01', 'Teknik resim, kalite türevi', 'PNG', '2026-11-20T08:00:00.000Z', '2026-10-05T08:00:00.000Z', 'ORN Yükleyen']);
    expect(istekler.filter((u) => u.searchParams.get('sayfaBoyu') === '200').every((u) => u.searchParams.get('grup') === 'teknik-resim' && u.searchParams.get('ara') === 'orn')).toBe(true);
  });

  it('okunurken belge eklenince satır yinelenmez ve atlanmaz: liste baştan okunur; hep değişiyorsa eksik dosya yerine hata', async () => {
    let okuma = 0;
    // İlk turda ikinci sayfadan önce başa bir belge eklenir: birinci sayfanın sonuncusu ikinci sayfada yinelenir.
    liste = (p) => { okuma += 1; return sayfala(okuma === 1 ? HEPSI : [satir(900), ...HEPSI], p); };
    const t = await butunBelgeler({ grup: 'tumu' });
    expect(t.satirlar.map((b) => b.id)).toEqual([900, ...HEPSI.map((b) => b.id)]);
    let n = 0;
    liste = (p) => { n += 1; return sayfala([...Array.from({ length: n }, (_, i) => satir(1000 + i)), ...HEPSI], p); };
    await expect(butunBelgeler({ grup: 'tumu' })).rejects.toThrow('Liste okunurken değişti');
  });
});
