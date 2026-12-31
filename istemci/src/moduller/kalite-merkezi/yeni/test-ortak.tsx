import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import type { KmMsaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import type { KmYeterlilikCevabi } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  KmDegisiklikCevabi, KmEmirKaynagi, KmEmirKaynaklariCevabi, KmKimlikCevabi, KmOlcuAletleriCevabi, KmParcaKaynagi, KmParcaKaynaklariCevabi,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmNumune, KmNumunePlaniGecmisiCevabi, KmOlcum, KmPfmeaCevabi, KmStudyoOzeti, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/Bildirim.tsx';
import { CerceveSayacBaglami, type CerceveSayacYazici } from '../../../ortak/rota/cerceve-sayaclari.ts';
import { KaliteMerkeziYeni } from './KaliteMerkeziYeni.tsx';
import { emirKaliteCevabi } from './emirler/emir-ornek.ts';
import type { KmKoleksiyonu } from './tipler.ts';

// Testlerin ortak kurulumu: sahte sunucu (oturum, kimlik, akış, ölçü aletleri, yazma uçları) ve yeni ekranın açılışı. Veri uydurmadır.
const KM: Islem[] = ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla'];

export interface TestKullanicisi { kullanici: Kullanici; yonetici: boolean }
export const YONETICI: TestKullanicisi = { kullanici: { id: 1, ad: 'Deneme Yönetici', islemler: KM }, yonetici: true };
// Ekran sayfayı gören herkesindir (582): rol ayrımı yalnız Kalite Merkezi işlemlerindendir.
export const MUHENDIS: TestKullanicisi = { kullanici: { id: 2, ad: 'Deneme Mühendis', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla'] }, yonetici: false };
export const MUAYENECI: TestKullanicisi = { kullanici: { id: 3, ad: 'Deneme Muayeneci', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz'] }, yonetici: false };
export const OKUYAN: TestKullanicisi = { kullanici: { id: 4, ad: 'Deneme Okuyan', islemler: ['kalite-merkezi.oku'] }, yonetici: false };
// Yeni ekran kapısı (yönetici işlemi) olmayan kalite kullanıcısı: geçişten sonra ekranı açar.
export const KAPISIZ: TestKullanicisi = { kullanici: { id: 5, ad: 'Deneme Kapısız', islemler: KM }, yonetici: false };
export const YETKISIZ: TestKullanicisi = { kullanici: { id: 6, ad: 'Deneme Yetkisiz', islemler: [] }, yonetici: false };

export type TestKayitlari = Partial<Record<KmKoleksiyonu | 'settings', Record<string, unknown>[]>>;

export interface Yazma { yol: string; govde: unknown }

// `emirler` sahiplerden gelen iş emri ve siparişler (null: uç hata verir), `parcalar` Malzemeler kartları (592); `ret` verilen yol 403 döner (izinsiz deneme).
// `studyo`: Resim ve modeller uçları; parça malzeme kartı numarasıyla, ölçüm ve numune üretim emri kimliğiyle; `ozetler` parça listesi.
export interface StudyoVerisi { msa?: KmMsaCevabi; yeterlilik?: KmYeterlilikCevabi; ozetler?: KmStudyoOzeti[]; parcalar?: Record<number, KmStudyoParcaCevabi>; olcumler?: Record<number, KmOlcum[]>; numuneler?: Record<number, KmNumune[]>; pfmea?: Record<number, KmPfmeaCevabi> }
// `uc`: görünümün kendi uçları (PPAP gibi); null dönerse ortak sahte sunucu cevaplar.
export interface SunucuSecenegi { uc?: (yontem: string, yol: string, govde: unknown) => Response | Promise<Response> | null; ret?: (yol: string) => boolean; cakisma?: (yol: string) => boolean; planGecmisi?: KmNumunePlaniGecmisiCevabi['kayitlar']; emirler?: KmEmirKaynagi[] | null; parcalar?: KmParcaKaynagi[]; studyo?: StudyoVerisi }

// Kalite işleri sayfasının okuduğu listeler; testin kendi cevabı yoksa boştur.
export const BOS_LISTELER: Readonly<Record<string, unknown>> = {
  '/kalite-merkezi/hatali/bekleyenler': { kayitlar: [] }, '/kalite-merkezi/giris/bekleyenler': { kayitlar: [], fason: [], kaynakta: [] },
  '/kalite-merkezi/olcum-isleri': { isler: [] }, '/kalite-merkezi/alet-etkileri': { etkiler: [] }, '/kalite-merkezi/olcum-cevaplari': { olcumler: [] },
  '/stok/bakilacak-isler': { zaman: '2026-03-04T02:10:00+03:00', guncel: true, satirSayisi: 0, satirlar: [] },
  '/kalite-merkezi/kurullar': { kurullar: [] }, '/kalite-merkezi/ppap': { dosyalar: [] }, '/kalite-merkezi/karar-ozetleri': { girisler: [], fason: [], hatalilar: [], kesilen: [] }, '/kalite-merkezi/ayirmalar': { ayirmalar: [] }, '/kalite-merkezi/kirmizi-kalanlar': { kalanlar: [] }, '/kalite-merkezi/tedarikci-hatali-parca': { firmalar: [] }, '/kalite-merkezi/uygunsuzluk-etiketleri': { kayitlar: [] },
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// Kayıtlar `_id` taşır; `dev` ölçü aletleri ucundan, ötekiler akıştan gelir.
export function sunucuKur(k: TestKullanicisi, kayitlar: TestKayitlari = {}, secenek: SunucuSecenegi = {}) {
  const yazmalar: Yazma[] = [];
  let surum = 0;
  const degisiklikler: KmDegisiklikCevabi['degisiklikler'] = [];
  for (const [koleksiyon, liste] of Object.entries(kayitlar)) {
    if (koleksiyon === 'dev') continue;
    for (const r of liste ?? []) {
      const { _id, _degisti, ...govde } = r;
      degisiklikler.push({ koleksiyon, kimlik: String(_id), govde, surum: ++surum, degisti: typeof _degisti === 'string' ? _degisti : new Date().toISOString() });
    }
  }
  const cihazlar: KmOlcuAletleriCevabi['cihazlar'] = (kayitlar.dev ?? []).map(({ _id, ...govde }) => ({ kimlik: String(_id), govde }));
  const kimlik: KmKimlikCevabi = { kisi: { id: k.kullanici.id, ad: k.kullanici.ad }, yonetici: k.yonetici, kisiler: [], onaylayabilir: k.kullanici.islemler.includes('kalite-merkezi.onayla') };
  const fetchSahte = vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    const yontem = istek?.method ?? 'GET';
    const ozel = secenek.uc?.(yontem, yol, typeof istek?.body === 'string' ? JSON.parse(istek.body) : null) ?? null;
    if (ozel !== null) return ozel;
    if (yontem !== 'GET') {
      const govde: unknown = typeof istek?.body === 'string' ? JSON.parse(istek.body) : null;
      yazmalar.push({ yol, govde });
      if (secenek.ret?.(yol)) return json(403, { kod: 'YETKI', mesaj: 'Bu işlem için yetkiniz yok.' });
      if (secenek.cakisma?.(yol)) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.' });
      if (yol.startsWith('/kalite-merkezi/msa/calismalar')) {
        const ilk = secenek.studyo?.msa?.calismalar[0];
        return json(200, /\/kaldir$/.test(yol) ? { kaldirildi: true } : { calisma: ilk ?? null });
      }
      const plan = /\/numune-planlari\/(\d+)$/.exec(yol);
      if (plan) {
        const g = govde as { surum: number | null; kurallar: unknown[] };
        return json(200, { plan: { opNo: Number(plan[1]), kurallar: g.kurallar, surum: (g.surum ?? 0) + 1 } });
      }
      return json(200, { surum: ++surum, tamam: true });
    }
    if (yol === '/oturum') return json(200, { kullanici: k.kullanici });
    if (yol === '/kalite-merkezi/kimlik') return json(200, kimlik);
    if (yol.startsWith('/kalite-merkezi/degisiklikler')) {
      const sonra = Number(new URL(yol, 'http://x').searchParams.get('sonra') ?? 0);
      return json(200, { surum, degisiklikler: degisiklikler.filter((d) => d.surum > sonra) } satisfies KmDegisiklikCevabi);
    }
    if (yol === '/kalite-merkezi/olcu-aletleri') return json(200, { cihazlar } satisfies KmOlcuAletleriCevabi);
    if (/\/numune-planlari\/\d+\/gecmis$/.test(yol)) return json(200, { kayitlar: secenek.planGecmisi ?? [] } satisfies KmNumunePlaniGecmisiCevabi);
    if (yol.endsWith('/gecmis')) return json(200, { surumler: [] });
    if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json(200, { emirler: [] });
    if (/\/ncr\/[^/]+\/karantina-partileri$/.test(yol)) return json(200, { partiler: [], kalan: [] });
    const bosListe = BOS_LISTELER[yol];
    if (bosListe !== undefined) return json(200, bosListe);
    if (yol === '/kalite-merkezi/emir-kaynaklari' && secenek.emirler === null) return json(500, { kod: 'SUNUCU', mesaj: 'Deneme hata' });
    const emirKalitesi = emirKaliteCevabi(yol, secenek.emirler ?? []);
    if (emirKalitesi !== null) return json(200, emirKalitesi);
    if (yol === '/kalite-merkezi/emir-kaynaklari') return json(200, { emirler: secenek.emirler ?? [] } satisfies KmEmirKaynaklariCevabi);
    if (yol.startsWith('/kalite-merkezi/parca-kaynaklari')) {
      const q = new URL(yol, 'http://x').searchParams;
      const idler = q.get('idler')?.split(',').map(Number);
      const ara = (q.get('ara') ?? '').toLocaleLowerCase('tr');
      const parcalar = (secenek.parcalar ?? []).filter((p) => (idler ? idler.includes(p.malzemeNo) : `${p.kod} ${p.ad ?? ''}`.toLocaleLowerCase('tr').includes(ara)));
      return json(200, { parcalar } satisfies KmParcaKaynaklariCevabi);
    }
    if (yol.startsWith('/kalite-merkezi/yeterlilik?')) return json(200, secenek.studyo?.yeterlilik ?? { balonlar: [], esikler: { ppkEnAz: null, enAzOlcum: 25 } });
    if (yol.startsWith('/kalite-merkezi/msa?')) return json(200, secenek.studyo?.msa ?? { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } });
    if (yol === '/kalite-merkezi/studyo/parcalar') return json(200, { parcalar: secenek.studyo?.ozetler ?? [] });
    const pf = /^\/kalite-merkezi\/studyo\/parcalar\/(\d+)\/pfmea$/.exec(yol);
    if (pf) return json(200, secenek.studyo?.pfmea?.[Number(pf[1])] ?? { pfmea: null, bagli: false });
    const st = /^\/kalite-merkezi\/studyo\/(parcalar|emirler)\/(\d+)(?:\/(olcumler|numuneler))?$/.exec(yol);
    if (st) {
      const n = Number(st[2]);
      if (st[1] === 'parcalar') return json(200, secenek.studyo?.parcalar?.[n] ?? { resimler: [], numunePlanlari: [] });
      if (st[3] === 'olcumler') return json(200, { olcumler: secenek.studyo?.olcumler?.[n] ?? [] });
      return json(200, { numuneler: secenek.studyo?.numuneler?.[n] ?? [] });
    }
    return json(404, { kod: 'YOK', mesaj: yol });
  });
  vi.stubGlobal('fetch', fetchSahte);
  return { yazmalar, fetch: fetchSahte };
}

// Kabuğun ikinci menü şeridinin yerine: seçili görünümü adresten gösterir (ekran kendi bölüm sekmesini çizmez, 553 1 a).
export const kmAdresi = (): string => screen.getByTestId('km-adres').textContent ?? '';
// Adresin sorgu kısmı (ör. kip ve sekme adreste kalır, 4207 C ve 4307 c).
export const kmAramasi = (): string => screen.getByTestId('km-arama').textContent ?? '';
let gezgin: NavigateFunction | null = null;
function Adres() {
  gezgin = useNavigate();
  const yer = useLocation();
  return <><output data-testid="km-adres" hidden>{yer.pathname}</output><output data-testid="km-arama" hidden>{yer.search}</output></>;
}
// Şeritteki maddeye tıklamanın yerine: görünümü adresle açar (ekran aynı kalır, durumu korunur).
export function kmGit(gorunum: string): void {
  act(() => { void gezgin?.(gorunum ? `/kalite-merkezi/${gorunum}` : '/kalite-merkezi'); });
}

// Tarayıcının geri tuşu.
export function kmGeri(): void { act(() => { void gezgin?.(-1); }); }

// Yeni ekranı verilen görünümde açar (`/kalite-merkezi/<gorunum>`; Bugün için boş; sorgu eki olabilir).
export function kmAc(gorunum: string, k: TestKullanicisi = YONETICI, kayitlar: TestKayitlari = {}, secenek: SunucuSecenegi = {}) {
  const sunucu = sunucuKur(k, kayitlar, secenek);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const adres = gorunum ? `/kalite-merkezi/${gorunum}` : '/kalite-merkezi';
  // Ekranın şeride yazdığı son sayılar; ekran kalkınca null.
  const serit: { sayaclar: Parameters<CerceveSayacYazici>[1] } = { sayaclar: null };
  const seritYaz: CerceveSayacYazici = (_kok, sayaclar) => { serit.sayaclar = sayaclar; };
  const sonuc = render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><CerceveSayacBaglami.Provider value={seritYaz}>
        <MemoryRouter initialEntries={[adres]}>
          <Adres />
          <Routes>
            <Route path="/kalite-merkezi" element={<KaliteMerkeziYeni />} />
            <Route path="/kalite-merkezi/:gorunum" element={<KaliteMerkeziYeni />} />
            <Route path="*" element={<p>eski ekran</p>} />
          </Routes>
        </MemoryRouter>
      </CerceveSayacBaglami.Provider></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { ...sunucu, ...sonuc, istemci, serit };
}

// Uygunsuzluğun kayıt penceresinden: "Düzenle" tam formu, "İşlemler" menüsü seyrek işleri açar.
export async function kmBildirimDuzenle(): Promise<void> { fireEvent.click(within(await screen.findByRole('region', { name: 'Bildirim' })).getByRole('button', { name: 'Düzenle' })); }
export async function kmKayitIslemi(baslik: string | RegExp): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Kayıt işlemleri' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: baslik }));
}

// Kayıt yazma uçlarına giden gövdeler (koleksiyon ve kimlikle).
export const kayitYazmalari = (yazmalar: readonly Yazma[], koleksiyon?: string) =>
  yazmalar.filter((y) => /\/kalite-merkezi\/kayitlar\/[^/]+\/[^/]+\/(yaz|onayla)$/.test(y.yol) && (!koleksiyon || y.yol.includes(`/kayitlar/${koleksiyon}/`)));

// Resim ve modeller (3907 a): Parça çekmecesi parça seçiliyken sayfa şeridindeki parça kimliğinden ("Parça ve resimler", 4307 c), parça
// seçilmemişken resim yerindeki şeritteki "Parça" düğmesinden açılır; seyrek işler "Daha fazla" menüsündedir.
const CEKMECE_ADI = { Parça: 'Parça ve resimler' } as const;
// Sayfa veri gelince yeniden kurulabilir (açık çekmece ya da menü düşer); düğme her denemede yeniden bulunur ve gerekirse yeniden basılır.
export async function kmCekmece(ad: keyof typeof CEKMECE_ADI): Promise<HTMLElement> {
  return waitFor(() => {
    const dugme = screen.queryByRole('button', { name: ad }) ?? screen.getByRole('button', { name: CEKMECE_ADI[ad] });
    if (dugme.getAttribute('aria-pressed') !== 'true') fireEvent.click(dugme);
    return screen.getByRole('complementary', { name: CEKMECE_ADI[ad] });
  });
}
// Resim ve modeller'in çalışma alanında sekmeyi açar, sekme panelini döner. Resim ve tablolar tek sekme sırasıdır (4307 c): sekme resmin
// üstündeki "Çalışma alanı" sekme listesinde, paneli "Çalışma alanı" bölümündedir; Resim sekmesindeyken bölüm gizlidir (4207 C kipleri).
export async function kmIsSekmesi(ad: string): Promise<HTMLElement> {
  // Sekmeler resim yüklenince yeniden çizilir; tıklama ve arama aynı denemede yapılır.
  return waitFor(() => {
    const sekme = within(screen.getByRole('tablist', { name: 'Çalışma alanı' })).getByRole('tab', { name: ad });
    if (sekme.getAttribute('aria-selected') !== 'true') fireEvent.click(sekme);
    return within(screen.getByRole('region', { name: 'Çalışma alanı' })).getByRole('tabpanel', { name: ad });
  });
}
export async function kmDahaMenusu(): Promise<HTMLElement> {
  return waitFor(() => {
    const acik = screen.queryByRole('menu');
    if (acik) return acik;
    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla' }));
    return screen.getByRole('menu');
  });
}
export async function kmDaha(baslik: string): Promise<void> {
  const kacik = baslik.replace(/[.*+?^$()|[\]\\/{}]/g, '\\$&');
  const oge = await waitFor(() => {
    if (!screen.queryByRole('menu')) fireEvent.click(screen.getByRole('button', { name: 'Daha fazla' }));
    return screen.getByRole('menuitem', { name: new RegExp('^' + kacik) });
  });
  fireEvent.click(oge);
}

// Üretim emirleri görünümünde satın alma ve müşteri siparişleri başlığın menüsündedir; emir sayfasının işlemleri de öyle.
export async function menudenSec(baslik: RegExp | string, oge: string): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: baslik }));
  fireEvent.click(await screen.findByRole('menuitem', { name: oge }));
}
export const siparisleriAc = (): Promise<void> => menudenSec('Üretim emirleri: diğer işlemler', 'Satın alma ve müşteri siparişleri');
// Kalite işleri satırı: metni hücrelerinden birinde geçen ilk satır; satıra basınca işin penceresi açılır.
export async function isSatiri(metin: string | RegExp = ''): Promise<HTMLElement> {
  const t = await screen.findByRole('table', { name: 'Kalite işleri' });
  return waitFor(() => {
    const s = within(t).getAllByRole('row').slice(1).find((r) => r.querySelector('td + td') !== null && (typeof metin === 'string' ? r.textContent.includes(metin) : metin.test(r.textContent)));
    if (s === undefined) throw new Error(`Satır yok: ${String(metin)}`);
    return s;
  });
}
export async function isAc(metin: string | RegExp = ''): Promise<void> { fireEvent.click(await isSatiri(metin)); }

// Karnede satır tedarikçinin penceresini açar; form oradaki "Düzenle"dedir.
export async function tedarikciDuzenle(ad: string, acik = false): Promise<void> {
  if (!acik) fireEvent.click(await screen.findByText(ad));
  fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
}
