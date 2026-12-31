import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { AdimDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type * as CsvModulu from '../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import type { EklemeYuvasi, TabloSatiri } from './AdimTablosu.tsx';
import { hazirlikOzeti, isNedeni, isNedenleri, type Adim } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IsEmriTablosu } from './IsEmriTablosu.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<typeof CsvModulu>(), csvIndir }));

// 5660, 5661: emir sayfasının iş emirleri. Satır açılmaz; durum, son durum, hazırlık ve kontrol sütundur, hücre kendi konusunun penceresini açar. Veriler uydurmadır.
const adim = (opNo: number, ek: object = {}): Adim => ({
  isEmriId: 50 + opNo / 10, opNo, ad: `Örnek iş ${String(opNo)}`, durum: 'bekliyor', calisma: null, bagimlilik: 'bekleyen', fason: false, hedef: 40, yapilan: 0, yuzde: 0,
  sistemStatusu: 'baslayabilir', nedenler: [], maddeler: [], elle: null, onaylar: [], elleEksikler: [], gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [], ...ek,
} as unknown as Adim);
const madde = (m: string, hal: string) => ({ madde: m, hal, ham: hal });
const ELLE = { statu: 'malzeme', not: 'ORN çubuk yolda', kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' };
const ADIMLAR = [
  adim(10, { durum: 'tamam', sistemStatusu: 'bitti', yapilan: 38, maddeler: [madde('cnc', 'eksik'), madde('malzeme', 'tamam')], nedenler: ['Bitmiş adımda gürültü'],
    gecmis: [{ olay: 'statu', deger: 'malzeme', kisiAdi: 'Deneme Müdür', zaman: '2026-11-10T07:00:00.000Z', not: null }] }),
  adim(20, { durum: 'calisiyor', sistemStatusu: 'uretimde', yapilan: 12, maddeler: [madde('malzeme', 'eksik'), madde('makine', 'tamam'), madde('takim-omru', 'gerekmez')],
    liste: [{ adimId: 1, ad: 'ORN madde', asama: 'hazirlik', tamam: true, kisiAdi: 'Deneme Operatör', zaman: '2026-11-11T07:00:00.000Z', kaynak: null, kanit: null, kontrol: null, olcum: null, eklenme: null, ekleyenAdi: null },
      { adimId: 2, ad: 'ORN madde 2', asama: 'hazirlik', tamam: false, kisiAdi: null, zaman: null, kaynak: null, kanit: null, kontrol: null, olcum: null, eklenme: null, ekleyenAdi: null }] }),
  adim(30, { sistemStatusu: 'program', nedenler: ['NC program eksik', 'ORN fikstür başka işte'], maddeler: [madde('cnc', 'eksik'), madde('cizim', 'eksik'), madde('malzeme', 'tamam')], muayene: true }),
  adim(40, { sistemStatusu: 'onceki', nedenler: ['Önceki adım bitmedi'], elle: ELLE }),
];
const durum = (ek: object = {}): AdimDurumuCevabi => ({
  emirId: 5, emirNo: 'ORN-0005', urun: { kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 40, teslim: null, durum: 'basladi', rotaYuzde: 50,
  hazirlik: { maddeler: [{ madde: 'rota', durum: 'tamam', isEmriDuzeyi: false }], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false }, adimlar: ADIMLAR, ...ek,
} as unknown as AdimDurumuCevabi);
const makine = (id: number, ad: string) => ({ tur: 'makine', id, kod: null, ad });
const isEmri = (opNo: number, ek: object = {}) => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Örnek iş ${String(opNo)}`, tur: 'rota', ekAciklama: null, kaynak: makine(4, 'ORN Tezgah 1'),
  istasyon: { id: 2, kod: 'IS-1', ad: 'ORN İstasyon' }, ayarSuresiDk: null, birimSureDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null,
  durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, planlanan: null, planBaslangic: null, planBitis: null, ...ek,
});
const ISLER = [
  isEmri(10, { durum: 'tamam', planlanan: makine(4, 'ORN Tezgah 1'), sayim: { saglam: 38, hurda: 1, red: 0, hatali: 2 }, ayarSuresiDk: '30', birimSureDk: '4.5', baslama: '2026-10-06T08:00:00+00:00', bitis: '2026-10-06T10:00:00+00:00' }),
  isEmri(20, { durum: 'calisiyor', planlanan: makine(9, 'ORN Tezgah 9'), sayim: { saglam: 12, hurda: 0, red: 0, hatali: 0 }, planBaslangic: '2026-10-07T08:00:00+00:00', planBitis: '2026-10-07T09:00:00+00:00' }),
  isEmri(30), isEmri(40, { kaynak: null }),
];
const SATIRLAR: TabloSatiri[] = [10, 20, 30, 40].map((op) => ({
  opNo: op, ad: `Örnek iş ${String(op)}`, adMetni: `Örnek iş ${String(op)}`, fason: false, ekEtiketi: null, yer: 'ORN İstasyon', baslangic: null, yedek: null, ekle: null,
}));
const HEPSI = ['uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.adim-durumu-yaz'];
let onbellek: QueryClient;
const Adres = () => { onbellek = useQueryClient(); return <output data-testid="adres">{useLocation().search}</output>; };
const yenile = () => act(async () => { await onbellek.invalidateQueries({ queryKey: anahtarlar.adimDurumu(5) }); });
const adres = () => screen.getByTestId('adres').textContent;

const kur = async (o: { ustKayit?: boolean; ekleme?: EklemeYuvasi; satirlar?: TabloSatiri[]; isler?: ReturnType<typeof isEmri>[]; hazir?: RegExp; islemler?: string[]; adres?: string; durum?: () => AdimDurumuCevabi; smartes?: SmartesEmirDurumlariCevabi['emirler']; uclar?: Parameters<typeof sunucuKur>[1] } = {}) => {
  const kisi = { ...OKUYUCU, islemler: o.islemler ?? [...OKUYUCU.islemler, ...HEPSI] } as Kullanici;
  const istekler = sunucuKur(kisi, {
    'GET /adimli-emirler/5/adim-durumu': () => json(200, (o.durum ?? durum)()),
    'GET /adimli-emirler/5': () => json(200, { emir: { id: 5, emirNo: 'ORN-0005', surum: 4, isEmirleri: o.isler ?? ISLER } }),
    'GET /smartes/emir-durumlari': () => json(200, { emirler: o.smartes ?? [] } satisfies SmartesEmirDurumlariCevabi), ...o.uclar,
  });
  ac([{ yol: '/', ekran: () => <><Adres /><IsEmriTablosu emirId={5} malzemeNo={501} satirlar={o.satirlar ?? SATIRLAR} ekleme={o.ekleme} ustKayit={o.ustKayit} /></> }], o.adres ?? '/');
  const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
  if (o.ustKayit !== true) await screen.findByRole('button', { name: o.hazir ?? /^OP 40 hazırlık: / });
  return { tablo, istekler };
};
const basliklar = (tablo: HTMLElement) => [...tablo.querySelectorAll('thead th[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
const hucre = (tablo: HTMLElement, op: number, sutun: string) => tablo.querySelector<HTMLElement>(`tr[data-satir="${String(op)}"] td[data-sutun="${sutun}"]`)!;
const satirlari = (tablo: HTMLElement) => [...tablo.querySelectorAll('tbody tr[data-satir]')].map((r) => r.getAttribute('data-satir'));
const dugme = (ad: string | RegExp) => screen.findByRole('button', { name: ad });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); csvIndir.mockReset(); localStorage.clear(); tabloTercihleriniSifirla(); });

describe('5661 iş emirleri: durum, hazırlık ve kontrol sütunda', () => {
  it('sütunlar sırasıyla gelir; satır açma düğmesi yoktur; birleşik hücrenin değerleri kapalı sütundur', async () => {
    const { tablo } = await kur();
    await waitFor(() => { expect(basliklar(tablo)).toEqual(['op', 'durum', 'sonDurum', 'hazirlik', 'kontrol', 'saglam', 'yer', 'zaman', 'sure', 'islem']); });
    expect(screen.queryByRole('button', { name: /^Aç: / })).toBeNull();
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Planlanan makine / kişi' }));
    expect(hucre(tablo, 20, 'planlanan').textContent).toBe('ORN Tezgah 9');
  });

  it('hazırlık sayısı gerekmeyeni saymaz; ilk eksiğin adı ve kalanı yazar; biten işte eksik uyarı rengi almaz', async () => {
    await kur();
    const h = await dugme('OP 30 hazırlık: 1 / 3');
    expect([h.dataset['ton'], h.querySelector('small')?.textContent]).toEqual(['hata', 'NC +1']);
    const uyaran = await dugme('OP 20 hazırlık: 1 / 2');
    expect([uyaran.dataset['ton'], uyaran.querySelector('small')?.textContent]).toEqual(['uyari', 'Malzeme']);
    const biten = await dugme('OP 10 hazırlık: 1 / 2');
    expect([biten.dataset['ton'], biten.querySelector('small')]).toEqual(['pasif', null]);
  });

  it('hazırlık hücresi pencereyi Hazırlık konusunda açar, emir geneli maddesiyle; kapanınca pencere gider', async () => {
    await kur();
    fireEvent.click(await dugme('OP 30 hazırlık: 1 / 3'));
    const p = await screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' });
    expect(within(p).getByRole('tab', { selected: true }).textContent, 'sayı malzemesizdir').toBe('Hazırlık2 (2)');
    expect(within(within(p).getByRole('region', { name: 'OP 30 hazırlık' })).getByText('NC program')).toBeTruthy();
    expect(within(p).getByRole('group', { name: 'Emir geneli hazırlık' }).textContent).toContain('Rota');
    expect(within(p).queryByText(/Kontrol listesi/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('sütunda durumun kısa adı, pencerede tam adı yazar; elle yazılanda da', async () => {
    const { tablo } = await kur();
    expect(hucre(tablo, 40, 'durum').textContent).toContain('Otomatik: Önceki adım');
    expect(hucre(tablo, 40, 'durum').textContent).not.toContain('Önceki adımı bekliyor');
    fireEvent.click(await dugme(/^OP 40 hazırlık: /));
    const p = await screen.findByRole('dialog', { name: 'OP 40 Örnek iş 40' });
    const durum = within(p).getByRole('button', { name: /: durum / });
    expect(durum.textContent).toContain('Malzeme bekliyor');
    expect(durum.textContent).toContain('Otomatik: Önceki adımı bekliyor');
  });

  it('kontrol hücresi biten maddeyi sayar; maddesi olmayan işte de basılır; muayene işinde eksik belge hücrede yazar', async () => {
    const { tablo } = await kur({ uclar: { 'GET /adimli-emirler/5/is-emirleri/53/muayene-belgeleri': () => json(200, { belgeler: [], eksik: ['ORN sertifika'] }) } });
    await waitFor(() => { expect(hucre(tablo, 30, 'kontrol').textContent).toContain('1 belge eksik'); });
    expect(hucre(tablo, 40, 'kontrol').textContent, 'muayenesiz işte belge sözü yok, sayı uydurulmaz').toBe('—');
    expect(hucre(tablo, 20, 'kontrol').textContent).toBe('1/2');
    fireEvent.click(await dugme('OP 20 kontrol listesi: 1 / 2'));
    const p = await screen.findByRole('dialog', { name: 'OP 20 Örnek iş 20' });
    expect(within(p).getByRole('tab', { selected: true }).textContent).toBe('Kalite');
    expect(within(p).getByText('ORN madde 2')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    fireEvent.click(await dugme('OP 40 kontrol listesi: madde yok'));
    expect(await screen.findByRole('dialog', { name: 'OP 40 Örnek iş 40' })).toBeTruthy();
  });

  it('iptal ve biten emirde pencereler okunur ama hiçbirinde yazma düğmesi yoktur; açık emirde vardır', async () => {
    const YAZAN = /^(Elle değiştir|Gerekçeyle muaf|Madde|Kontrol adımı|Kaydet|Otomatiğe dön|Değer gir)/;
    const MUAFLI = { maddeler: [{ madde: 'cnc', durum: 'eksik', isEmriDuzeyi: true, muafTutulur: true, etki: 'engel' }], muafiyetler: [], isEmirleri: [] };
    const muafDugmesi: number[] = [];
    const yazanlar = async (d: string) => {
      const sayim: number[] = [];
      await kur({ durum: () => durum({ durum: d, hazirlik: MUAFLI }), islemler: [...OKUYUCU.islemler, ...HEPSI, 'uretim-emirleri.hazirlik-muaf'] });
      for (const ad of [/^OP 30 hazırlık: /, /^OP 20 kontrol listesi: /, /OP 30 .*: durum /]) {
        fireEvent.click(await dugme(ad));
        const p = await screen.findByRole('dialog');
        if (sayim.length === 0) muafDugmesi.push(within(p).queryAllByRole('button', { name: /^Gerekçeyle muaf/ }).length);
        const isaretli = within(p).queryAllByRole('checkbox').filter((k) => !(k as HTMLInputElement).disabled);
        sayim.push(within(p).queryAllByRole('button', { name: YAZAN }).length + within(p).queryAllByRole('radio').length + isaretli.length);
        fireEvent.click(within(p).getAllByRole('button', { name: /^(Kapat|Vazgeç)$/ })[0]!);
        await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      }
      cleanup();
      return sayim;
    };
    expect(await yazanlar('iptal')).toEqual([0, 0, 0]);
    expect(await yazanlar('bitti')).toEqual([0, 0, 0]);
    for (const n of await yazanlar('basladi')) expect(n).toBeGreaterThan(0);
    expect(muafDugmesi, 'muaf düğmesi yalnız açık emirde').toEqual([0, 0, 1]);
  });

  it('5526: kontrol penceresinde rotada tanımlı muayenenin kararları, eski düzende yüklenen belgeler', async () => {
    const satir = { isEmriId: 53, uretimEmriId: 5, emirNo: 'ORN-UE-5', opNo: 30, parcaNo: 'ORN-P', parcaAd: 'Örnek', yer: 'bizde', yerAdi: null, yapan: 'musteri', istenen: [], toplam: 4, bekleyen: 3, kabul: 1, red: 0, kararSayisi: 1, bitti: false, bekletildi: false, planlanan: null, haberTarihi: null, randevu: null };
    const uclar = (muayeneler: unknown[]) => ({
      'GET /adimli-emirler/5/kaynakta-muayeneler': () => json(200, { muayeneler }),
      'GET /adimli-emirler/5/is-emirleri/53/muayene-belgeleri': () => json(200, { zorunlu: [], eksik: [], belgeler: [] }),
    });
    const pencere = async () => { fireEvent.click(await dugme(/^OP 30 kontrol listesi/)); return screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' }); };
    await kur({ uclar: uclar([{ satir, kararlar: [] }]) });
    expect(await within(await pencere()).findByRole('region', { name: 'OP 30 muayene kararları' })).toBeTruthy();
    cleanup();
    await kur({ uclar: uclar([]) });
    expect(await within(await pencere()).findByLabelText('OP 30 muayene belgeleri')).toBeTruthy();
  });

  it('durum hücresi elle yazanı ve otomatik durumu gösterir; hazırlığın söylediği neden yinelenmez, öteki neden yazar', async () => {
    const { tablo } = await kur();
    expect(hucre(tablo, 30, 'durum').querySelector('.tc-iet-neden')?.textContent).toBe('ORN fikstür başka işte');
    expect(hucre(tablo, 40, 'durum').textContent).toContain('elle · Deneme Müdür');
    expect(hucre(tablo, 40, 'durum').querySelector('.tc-iet-neden')?.textContent).toBe('ORN çubuk yolda');
    expect(hucre(tablo, 10, 'durum').querySelector('.tc-iet-neden')).toBeNull();
  });

  it('durum penceresi süreyi ve elle değişiklik geçmişini okuyan herkese gösterir; yazma yetkisiz kişide seçim yoktur, menü de yoktur', async () => {
    const { tablo } = await kur({ islemler: OKUYUCU.islemler });
    await waitFor(() => { expect(hucre(tablo, 10, 'sure').textContent).toBe('30 dk + 4,5 dk/adet'); });
    fireEvent.click(await dugme('ORN-0005 · OP 10 Örnek iş 10: durum Bitti, ayrıntı'));
    const p = await screen.findByRole('dialog', { name: 'ORN-0005 · OP 10 Örnek iş 10 · Durum' });
    expect(within(p).getByText('30 dk + 4,5 dk/adet')).toBeTruthy();
    expect(within(p).getByText('Elle değişiklik geçmişi (1)')).toBeTruthy();
    expect(within(p).queryByRole('radio')).toBeNull();
    expect(within(p).queryByText('Bitmiş adımda gürültü')).toBeNull();
    expect(screen.queryByRole('button', { name: /işlemleri$/ })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    fireEvent.click(await dugme('OP 30 hazırlık: 1 / 3'));
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: /Elle|Muaf/ })).toBeNull();
  });

  it('sağlam sayısı hedefiyle; hurda ve hatalı altında; sayılmamış işte sayı uydurulmaz', async () => {
    const { tablo } = await kur();
    await waitFor(() => { expect(hucre(tablo, 10, 'saglam').textContent).toBe('38 / 401 hurda2 hatalı'); });
    expect(hucre(tablo, 30, 'saglam').textContent).toBe('— / 40');
  });

  it('seçilen makine üstte, planlanan altında; farklıysa işaretli; makinesi seçilmemiş işte istasyon; süren işte plan saati', async () => {
    const { tablo } = await kur();
    await waitFor(() => { expect(hucre(tablo, 20, 'yer').textContent).toMatch(/ORN Tezgah 1.*ORN Tezgah 9/); });
    expect(within(hucre(tablo, 20, 'yer')).getByText('plandan farklı')).toBeTruthy();
    expect(within(hucre(tablo, 10, 'yer')).queryByText('plandan farklı')).toBeNull();
    expect(hucre(tablo, 40, 'yer').textContent).toMatch(/^ORN İstasyon \(istasyon\)Plan: /);
    expect(hucre(tablo, 20, 'zaman').textContent).toMatch(/Plan/);
  });

  it('plan motorunun nedeni işin kendi satırındadır; canlı planı olmayan başlamamış işte saat "Öneri" adıyla yazar', async () => {
    const { tablo } = await kur({ satirlar: SATIRLAR.map((s) => (s.opNo === 30 ? { ...s, planNotu: 'Planlanamadı: ORN neden', oneri: '08.10 11:00' } : s.opNo === 30 ? s : { ...s, oneri: '09.10 11:00' })) });
    expect(within(hucre(tablo, 30, 'yer')).getByText('Planlanamadı: ORN neden')).toBeTruthy();
    await waitFor(() => { expect(hucre(tablo, 30, 'zaman').textContent).toContain('Öneri: 08.10 11:00'); });
    // Canlı planı olan ve başlamış iş öneri yazmaz.
    for (const op of [10, 20]) expect(hucre(tablo, op, 'zaman').textContent).not.toContain('Öneri');
  });
});

describe('5661 iş emirleri: süzgeç, menü ve dışa aktarma', () => {
  it('durum süzgeci işleri sayıyla süzer, ikinci basış kaldırır', async () => {
    const { tablo } = await kur();
    const suz = within(await screen.findByRole('list', { name: 'Duruma göre süz' }));
    expect(suz.getAllByRole('button').map((b) => b.textContent)).toEqual(['Bitti 1', 'Üretimde 1', 'Bekliyor 2']);
    fireEvent.click(suz.getByRole('button', { name: 'Bekliyor 2' }));
    expect(satirlari(tablo)).toEqual(['30', '40']);
    fireEvent.click(suz.getByRole('button', { name: 'Bekliyor 2' }));
    expect(satirlari(tablo)).toEqual(['10', '20', '30', '40']);
  });

  it('satır menüsü: düzenle, yer değiştir, önüne ekle, ek adımı kaldır; hepsi doğru işe gider', async () => {
    const [ekle, kaldir] = [vi.fn(), vi.fn()];
    await kur({ ekleme: { ac: ekle }, satirlar: SATIRLAR.map((s) => (s.opNo === 30 ? { ...s, ekle: { yer: 20, baslik: 'OP 20 ile OP 30 arasına' }, kaldir } : s)) });
    const menu = async () => { fireEvent.click(await dugme('OP 30 Örnek iş 30 işlemleri')); };
    await menu();
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['İş emrini düzenle', 'Fasona al', 'Önüne adım ekle', 'Ek adımı kaldır']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Önüne adım ekle' }));
    expect(ekle).toHaveBeenLastCalledWith(20);
    await menu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ek adımı kaldır' }));
    expect(kaldir).toHaveBeenCalledTimes(1);
    // Araç satırındaki düğme son işin arkasını seçili açar.
    fireEvent.click(screen.getByRole('button', { name: 'Adım ekle' }));
    expect(ekle).toHaveBeenLastCalledWith(40);
  });

  it('telefonda "Adım ekle" ve "Hazırlık projesi" araç satırında değil, tablo menüsündedir ve aynı işi yapar', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(max-width: 1023px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const ekle = vi.fn();
    await kur({
      islemler: [...OKUYUCU.islemler, ...HEPSI, 'projeler.hazirlik-dagit'], ekleme: { ac: ekle },
      satirlar: SATIRLAR.map((s) => (s.opNo === 30 ? { ...s, ekle: { yer: 20, baslik: 'OP 20 ile OP 30 arasına' } } : s)),
    });
    await dugme('OP 30 Örnek iş 30 işlemleri');
    // Menü kapalıyken de DOM'dadır; her iki eylem yalnız menünün içinde ve tek kezdir.
    const menu = within(screen.getByRole('group', { name: 'Tablo seçenekleri', hidden: true }));
    for (const ad of ['Adım ekle', 'Hazırlık projesi']) expect([screen.getAllByText(ad).length, menu.getAllByText(ad).length], ad).toEqual([1, 1]);
    fireEvent.click(menu.getByText('Adım ekle'));
    expect(ekle).toHaveBeenLastCalledWith(40);
    fireEvent.click(menu.getByText('Hazırlık projesi'));
    expect(await screen.findByRole('dialog', { name: /Hazırlık projesi/ })).toBeTruthy();
  });

  it('araya eklenecek yeri olmayan emirde "Adım ekle" çıkmaz', async () => {
    await kur({ ekleme: { ac: vi.fn() } });
    await dugme('OP 30 Örnek iş 30 işlemleri');
    expect(screen.queryByRole('button', { name: 'Adım ekle' })).toBeNull();
  });

  it('CSV birleşik hücreleri ayrı sütunla verir: seçilen, planlanan, hurda, hatalı ve dört saat', async () => {
    const { tablo } = await kur();
    await waitFor(() => { expect(hucre(tablo, 20, 'yer').textContent).toContain('ORN Tezgah 9'); });
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    const [ad, sutun, satir] = csvIndir.mock.calls[0] as [string, { baslik: string; deger?: unknown }[], unknown[]];
    expect(ad).toContain('ORN-0005');
    expect(satir).toHaveLength(4);
    expect(JSON.stringify(sutun)).toMatch(/Seçilen makine \/ kişi.*Planlanan makine \/ kişi.*Hurda.*Hatalı.*Bekleyen.*Üretim başlangıcı.*Üretim bitişi.*Planlanan başlangıç.*Planlanan bitiş/);
  });

  it('SmartES sütunu yalnız gönderimi olan emirde vardır; duran gönderim nedeniyle yazar', async () => {
    const { tablo } = await kur();
    expect(basliklar(tablo)).not.toContain('smartes');
    cleanup();
    const { tablo: t } = await kur({ smartes: [{ emirId: 5, devreye: null, toplam: { durum: 'durdu', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 20, neden: 'ORN neden' },
      adimlar: [{ isEmriId: 52, opNo: 20, ad: 'Örnek iş 20', durum: 'durdu', gonderilmez: null, smartesNo: null, neden: 'ORN neden', yazilamayan: null }] }] });
    await waitFor(() => { expect(hucre(t, 20, 'smartes').textContent).toContain('ORN neden'); });
  });

  it('emri okuyamayan, yalnız adım durumunu okuyan kişide makine ve saat değerleri yoktur; durum ve hazırlık vardır', async () => {
    const { tablo } = await kur({ islemler: ['sayfa.adim-durumu'] });
    expect(basliklar(tablo)).toEqual(['op', 'durum', 'sonDurum', 'hazirlik', 'kontrol', 'saglam', 'yer']);
    expect(hucre(tablo, 20, 'saglam').textContent).toBe('12 / 40');
  });
});

describe('5660 iş emirleri: adres ve açık pencere', () => {
  it('`op` o işin hazırlığını açar; kapanınca adresten silinir', async () => {
    await kur({ adres: '/?op=30&sekme=adimlar' });
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' })).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(adres()).toBe('?sekme=adimlar');
  });

  it('emirde olmayan `op` ve üst kayıt pencere açmaz, bildirim de vermez', async () => {
    await kur({ adres: '/?op=99' });
    await waitFor(() => { expect(adres()).toBe(''); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/artık bu emirde yok/)).toBeNull();
    cleanup();
    const { istekler } = await kur({ adres: '/?op=30', ustKayit: true });
    // Pencere ancak adım durumu okununca çizilebilir; cevap gelmeden bakılmaz.
    await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler/5/adim-durumu'))).toBe(true); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('pencere açıkken iş emirden düşerse pencere kapanır ve nedeni yazar', async () => {
    let v = durum();
    await kur({ durum: () => v });
    fireEvent.click(await dugme('OP 30 hazırlık: 1 / 3'));
    await screen.findByRole('dialog');
    v = durum({ adimlar: ADIMLAR.filter((a) => a.opNo !== 30) });
    await yenile();
    expect(await screen.findByText('OP 30 artık bu emirde yok; pencere kapandı.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('süzgeç açıkken satır süzgeçten çıksa da açık pencere kalır', async () => {
    let v = durum();
    const { tablo } = await kur({ durum: () => v });
    fireEvent.click(await dugme('Bekliyor 2'));
    fireEvent.click(await dugme('OP 30 hazırlık: 1 / 3'));
    v = durum({ adimlar: ADIMLAR.map((a) => (a.opNo === 30 ? { ...a, sistemStatusu: 'baslayabilir' } : a)) });
    await yenile();
    await waitFor(() => { expect(satirlari(tablo)).toEqual(['40']); });
    expect(screen.getByRole('dialog', { name: 'OP 30 Örnek iş 30' })).toBeTruthy();
  });
});

describe('5661 hazırlık özeti ve neden kuralı', () => {
  const hepsi = () => true;
  it('elle "hazır değil" eksik, elle "hazır" hazır sayılır; kapatılan madde sayılmaz', () => {
    const a = adim(10, { maddeler: [madde('cnc', 'eksik'), madde('malzeme', 'tamam')], onaylar: [{ madde: 'cnc', kisiAdi: null, zaman: 'x', gerekce: null }], elleEksikler: [{ madde: 'malzeme', kisiAdi: null, zaman: 'x', gerekce: 'ORN' }] });
    expect(hazirlikOzeti(a, hepsi)).toMatchObject({ toplam: 2, hazir: 1, ton: 'uyari' });
    expect(hazirlikOzeti(a, hepsi).sorunlu.map((m) => m.madde)).toEqual(['malzeme']);
    expect(hazirlikOzeti(a, (m) => m !== 'malzeme')).toMatchObject({ toplam: 1, hazir: 1, ton: 'tamam' });
    expect(hazirlikOzeti(adim(10), hepsi)).toMatchObject({ toplam: 0, hazir: 0, ton: 'tamam' });
  });
  it('neden yalnız bekleyen işte; elle notu önce gelir; rozetin ve hazırlığın söylediği hücrede yinelenmez, pencerede kalır', () => {
    const [biten, , program, onceki] = ADIMLAR as [Adim, Adim, Adim, Adim];
    expect([isNedenleri(biten), isNedeni(biten)]).toEqual([[], null]);
    expect(isNedenleri(program)).toEqual(['NC program eksik', 'ORN fikstür başka işte']);
    expect(isNedeni(program)).toBe('ORN fikstür başka işte');
    expect([isNedeni(onceki), isNedeni({ ...onceki, elle: null })]).toEqual(['ORN çubuk yolda', null]);
  });
});

// 5765: K1 (iki iş) ve K2 (bir iş) mamulden önce biter; ikisinin de ilk işi kendi rotasında OP 10'dur.
describe('5765 alt parçalı emir: her parça kendi başlığında', () => {
  const dal = (ad: string, kaynakOpNo: number | null) => ({ ad, malzeme: { id: 900, kod: `ORN-${ad}`, ad: `Örnek ${ad}` }, kaynakOpNo });
  const ISLER_PARCALI = [
    isEmri(10, { sira: 5 }), isEmri(1010, { sira: 1, durum: 'tamam', dal: dal('K1', 10) }), isEmri(1015, { sira: 2, tur: 'ek', ad: 'Örnek ek', eksikAltParcalar: [dal('K1', 10), dal('K1.1', 10)] }),
    isEmri(1020, { sira: 3, dal: dal('K1', 20) }), isEmri(1030, { sira: 4, dal: dal('K2', 10) }),
  ];
  const OPLAR = [1010, 1020, 1030, 10, 1015];
  const parcali = (ek: Parameters<typeof kur>[0] = {}) => kur({
    isler: ISLER_PARCALI, hazir: /^K1 OP 10 \(iş 1010\) hazırlık: /, satirlar: OPLAR.map((op) => ({ ...SATIRLAR[0]!, opNo: op, ad: `ham ${String(op)}`, adMetni: op === 1030 ? 'OP 10' : `Örnek iş ${String(op)}` })),
    durum: () => durum({ adimlar: OPLAR.map((op) => adim(op, { hedef: op === 1030 ? 80 : 40, ...(op === 1010 ? { durum: 'tamam', sistemStatusu: 'bitti' } : {}) })) }), ...ek,
  });
  const govde = (tablo: HTMLElement) => [...tablo.querySelectorAll('tbody tr')].map((r) => (r.classList.contains('tc-tablo-grup') ? r.querySelector('.tc-parca-basligi')?.textContent : r.getAttribute('data-satir')));

  it('işler iş sırasıyla, parçasının altında durur; başlık parçayı, adedini ve ilerlemesini yazar; ek adım önündeki işin parçasındadır', async () => {
    const { tablo } = await parcali();
    expect(govde(tablo)).toEqual([
      'K1ORN-K1Örnek K140 adetÜretimde1/3 işlem bitti', '1010', '1015', '1020', 'K2ORN-K2Örnek K280 adetBekliyor0/1 işlem bitti', '1030', 'MamulORN-005Örnek flanş40 adetBekliyor0/1 işlem bitti', '10',
    ]);
    expect(['1010', '1015', '1030', '10'].map((op) => hucre(tablo, Number(op), 'op').textContent)).toEqual(['10Örnek iş 1010iş 1010', 'iş 1015ham 1015', '10Örnek iş 1030iş 1030', '10ham 10']);
    // Ek adım kendi parçasını beklemez; altındaki parçayı bekler.
    expect(hucre(tablo, 1015, 'durum').textContent?.match(/Alt parça bekleniyor: \S+/g)).toEqual(['Alt parça bekleniyor: K1.1']);
  });

  it('süzgeç başlıktaki sayıyı değiştirmez, boş kalan parçayı kaldırır; pencere ve CSV parçayı da yazar', async () => {
    const { tablo } = await parcali();
    fireEvent.click(screen.getByRole('button', { name: /^Bitti / }));
    expect(govde(tablo)).toEqual(['K1ORN-K1Örnek K140 adetÜretimde1/3 işlem bitti', '1010']);
    fireEvent.click(screen.getByRole('button', { name: /^Bitti / }));
    fireEvent.click(await dugme(/^K2 OP 10 \(iş 1030\) hazırlık: /));
    expect(await screen.findByRole('dialog', { name: 'K2 OP 10 Örnek iş 1030 (iş 1030)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /CSV/, hidden: true }));
    const [, , satir] = csvIndir.mock.calls[0] as [string, unknown[], unknown[][]];
    expect(satir.map((x) => x[0])).toEqual(['ORN-K1 K1 OP 10 Örnek iş 1010 (iş 1010)', 'iş 1015 Örnek iş 1015', 'ORN-K1 K1 OP 20 Örnek iş 1020 (iş 1020)', 'ORN-K2 K2 OP 10 Örnek iş 1030 (iş 1030)', 'OP 10 Örnek iş 10']);
  });

  it('5773: parçası kayıtlı ek adım kendi iş numarasıyla görünür, önündeki işin rota numarasını almaz', async () => {
    const { tablo } = await parcali({ isler: ISLER_PARCALI.map((i) => (i.opNo === 1015 ? { ...i, dal: dal('K1', null) } : i)) });
    expect(hucre(tablo, 1015, 'op').textContent).toBe('iş 1015ham 1015');
    expect(govde(tablo).slice(1, 4)).toEqual(['1010', '1015', '1020']);
    expect(await dugme(/^K1 iş 1015 hazırlık: /)).toBeTruthy();
  });

  it('iş emirlerini okuyamayan kişi düz listeyi görür', async () => {
    const { tablo } = await parcali({ hazir: /^iş 1010 hazırlık: /, uclar: { 'GET /adimli-emirler/5': () => json(403, { kod: 'YETKI', mesaj: 'ORN' }) } });
    expect(govde(tablo)).toEqual(OPLAR.map(String));
  });
});
