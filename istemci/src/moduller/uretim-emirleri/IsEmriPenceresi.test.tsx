import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AdimDurumuCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { TabloSatiri } from './AdimTablosu.tsx';
import type { Adim } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IsEmriTablosu } from './IsEmriTablosu.tsx';
import { ac, json, sunucuKur } from './test-ortak.tsx';

// 5767: iş emri penceresi tablodan açılır. Veriler uydurmadır.
const madde = (m: string, hal: string) => ({ madde: m, hal, ham: hal });
const adim = (opNo: number, ek: object = {}): Adim => ({
  isEmriId: 50 + opNo / 10, opNo, ad: `Örnek iş ${String(opNo)}`, durum: 'bekliyor', calisma: null, bagimlilik: 'bekleyen', fason: false, hedef: 48, yapilan: 0, yuzde: 0,
  sistemStatusu: 'baslayabilir', nedenler: [], maddeler: [], elle: null, onaylar: [], elleEksikler: [], gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [], terminal: null, ...ek,
} as unknown as Adim);
const isEmri = (opNo: number, ek: object = {}): IsEmri => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Örnek iş ${String(opNo)}`, tur: 'rota', ekAciklama: null, kaynak: { tur: 'makine', id: 4, kod: null, ad: 'ORN Tezgah 1' },
  istasyon: { id: 2, kod: 'IS-1', ad: 'ORN İstasyon' }, ayarSuresiDk: '30', birimSureDk: '5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kismiKatilimOpNo: opNo + 10,
  durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, planlanan: null, planBaslangic: null, planBitis: null, ...ek,
} as unknown as IsEmri);
const an = (id: string, zaman: string, ek: object = {}): UretimAkisiSatiri => ({
  id, zaman: `2026-11-11T${zaman}:00.000Z`, asama: 'uretim', islem: 'Sağlam sayım', emir: null, parca: null, adim: { id: 52, opNo: 20, ad: 'Örnek iş 20' }, makine: { id: 4, ad: 'ORN Tezgah 1' }, istasyon: { id: 2, ad: 'ORN İstasyon' },
  ureten: { id: 1, ad: 'Deneme Operatör' }, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: 'terminal', sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null, ...ek,
} as unknown as UretimAkisiSatiri);
const HAREKETLER = [
  an('m1', '07:00', { islem: 'Başlatıldı', adim: { id: 51, opNo: 10, ad: 'Örnek iş 10' }, giren: { malzemeId: 9, kod: 'ORN-9', ad: 'ORN çubuk', miktar: null, birim: 'kg' } }),
  an('b1', '08:00', { islem: 'Başlatıldı' }), an('s1', '09:00', { saglam: 10 }), an('d1', '09:30', { islem: 'Duraklatıldı', neden: 'ORN mola' }),
  an('d2', '09:46', { islem: 'Devam edildi', sureDk: 16, sureTuru: 'duraklama' }), an('s2', '10:00', { saglam: 4, sonuc: 'geri_alindi', neden: 'Nötrlendi: ORN yanlış' }), an('h1', '10:10', { islem: 'Hurda', hurda: 1, neden: 'ORN çizik' }),
  an('k1', '10:20', { asama: 'kalite', islem: 'Karar bekliyor', sonuc: 'bekliyor', bekleyenAdet: 2, neden: '2 adet' }),
];
const ADIMLAR = [
  adim(10, { durum: 'tamam', sistemStatusu: 'bitti', yapilan: 48 }),
  adim(20, { durum: 'calisiyor', sistemStatusu: 'uretimde', yapilan: 10, terminal: 'gonderildi' }),
  adim(30, { sistemStatusu: 'onceki', nedenler: ['NC program eksik', 'Önceki adım bitmedi'].slice(1), maddeler: [madde('takim-omru', 'eksik'), madde('malzeme', 'eksik')] }),
];
const ISLER = [
  isEmri(10, { durum: 'tamam', baslama: '2026-11-10T08:00:00.000Z', bitis: '2026-11-10T12:00:00.000Z', planBitis: '2026-11-10T11:44:00.000Z', saglamAdet: 48 }),
  isEmri(20, { durum: 'calisiyor', baslama: '2026-11-11T08:00:00.000Z', sayim: { saglam: 10, hurda: 1, red: 0, hatali: 2, kalitede: 2 } }), isEmri(30),
];
const girdi = (ek: object) => ({ malzemeId: 9, kod: 'ORN-9', ad: 'ORN çubuk', birim: 'kg', birAdet: '2', gereken: '96', istasyonda: '40', eksik: false, yerler: [], istek: null, tasinan: false, ...ek });
const malzemeleri = (opNo: number, kalanAdet: number, malzemeler: unknown[]) => json(200, { isler: [{ uretimEmriId: 5, emirNo: 'ORN-0005', opNo, adimAd: '', calisiyor: false, kalanAdet, malzemeler }] });
const TAM = ['sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'stok.istek', 'sayfa.stok', 'sayfa.akis', 'kalite-merkezi.oku', 'recete-rota.oku'];

let onbellek: QueryClient;
const Tut = () => { onbellek = useQueryClient(); return null; };
interface Kurulum { islemler?: string[]; adimlar?: () => Adim[]; isler?: () => IsEmri[]; hareketler?: () => Response | Promise<Response>; uclar?: Parameters<typeof sunucuKur>[1]; ustKayit?: boolean }
const kur = async (o: Kurulum = {}) => {
  const adimlar = o.adimlar ?? (() => ADIMLAR);
  const satirlar: TabloSatiri[] = adimlar().map((a) => ({ opNo: a.opNo, ad: a.ad, adMetni: a.ad, fason: false, ekEtiketi: null, yer: null, baslangic: null, yedek: null, ekle: null }));
  const istekler = sunucuKur({ id: 9, ad: 'Deneme Kişi', islemler: o.islemler ?? TAM } as Kullanici, {
    'GET /adimli-emirler/5/adim-durumu': () => json(200, { emirId: 5, emirNo: 'ORN-0005', urun: { kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 48, teslim: '2026-12-01', durum: 'basladi', rotaYuzde: 50,
      hazirlik: { maddeler: [], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false }, adimlar: adimlar() } as unknown as AdimDurumuCevabi),
    'GET /adimli-emirler/5': () => json(200, { emir: { id: 5, emirNo: 'ORN-0005', surum: 4, isEmirleri: (o.isler ?? (() => ISLER))() } }),
    'GET /smartes/emir-durumlari': () => json(200, { emirler: [] }),
    'GET /uretim-emirleri/5': () => json(200, { ilerleme: { adimlar: [] } }),
    'GET /akis/uretim-akisi/csv': o.hareketler ?? (() => json(200, { satirlar: HAREKETLER })),
    'GET /adimli-emirler/5/is-emirleri/52/sure-ozeti': () => json(200, { isEmriId: 52, baslama: null, bitis: null, saglam: 10, hurda: 1, hazirlikDk: 32, brutBirimDk: 7, netBirimDk: 6, tekliAraliklarDk: [], tekliOrtalamaDk: null }),
    'GET /akis/emirler/5': () => json(200, { adimlar: [{ isEmriId: 52, opNo: 20, beklemeDk: 90, hazirlikDk: 32, islemeDk: 66, duraklamaDk: 16, durusDk: 0.2, fasonDk: null }] }),
    'GET /kalite-merkezi/uretim-emirleri/5': () => json(200, { adimlar: [{ isEmriId: 52, balonlar: [{}, {}], kritik: 1, partiler: [{ numuneler: [{ sira: 1, hal: 'tamam' }, { sira: 2, hal: 'bos' }] }] }] }),
    'GET /stok/uretim-emirleri/5/refakat-partileri': () => json(200, { partiler: [] }),
    'GET /recete-rota/malzeme-ihtiyaci': () => json(200, { stokGorunur: true, satinAlmaGorunur: true, emirler: [{ emirId: 5, hammadde: [{ malzemeNo: 9, satinAlma: { asama: 'siparis', no: 'ORN-SIP-7', termin: '2026-11-20' } }], yanUrun: [], eksikler: [], uyarilar: [] }] }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => malzemeleri(20, 35, []), ...o.uclar,
  });
  ac([{ yol: '/', ekran: () => <><Tut /><IsEmriTablosu emirId={5} malzemeNo={501} satirlar={satirlar} ustKayit={o.ustKayit} /></> }], '/');
  const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
  if (o.ustKayit !== true) await screen.findByRole('button', { name: /OP 10 hazırlık: / });
  return { istekler, tablo };
};
const satir = (op: number) => document.querySelector<HTMLElement>(`tr[data-satir="${String(op)}"]`)!;
const bas = async (op: number, ad = `OP ${String(op)} Örnek iş ${String(op)}`) => { fireEvent.click(satir(op).querySelector('td[data-sutun="saglam"]')!); return screen.findByRole('dialog', { name: ad }); };
const simdi = async (p: HTMLElement) => { const b = within(p).getByRole('group', { name: 'Şimdi' }); await waitFor(() => { expect(b.isConnected ? within(p).getByRole('group', { name: 'Şimdi' }).getAttribute('aria-busy') : null).toBeNull(); }); return within(p).getByRole('group', { name: 'Şimdi' }).querySelector('p')!; };
const konu = (p: HTMLElement, ad: RegExp) => { fireEvent.click(within(p).getByRole('tab', { name: ad })); };
const secili = (p: HTMLElement) => within(p).getByRole('tab', { selected: true }).textContent;
const bolum = (p: HTMLElement, ad: string) => within(p).findByRole('region', { name: ad });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5767 iş emri penceresi: açılış ve geçiş', () => {
  it('satırın boş yeri ve Enter Özet’i açar; hücrenin düğmesi, menüsü ve onların pencereleri satırı açmaz', async () => {
    await kur();
    const p = await bas(20);
    expect(secili(p)).toBe('Özet');
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.keyDown(satir(30), { key: 'Enter' });
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' })).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(within(satir(30)).getByRole('button', { name: /OP 30 .*: durum / }));
    const durumu = await screen.findByRole('dialog');
    fireEvent.click(within(durumu).getAllByRole('heading')[0]!);
    expect(screen.queryByRole('dialog', { name: 'OP 30 Örnek iş 30' })).toBeNull();
  });

  it('üst kayıtta satır basılmaz', async () => {
    const { tablo } = await kur({ ustKayit: true });
    fireEvent.click(tablo.querySelector('tbody tr td')!);
    expect(tablo.querySelector('tr[data-satir][tabindex]')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('operasyon değişince konu korunur; o işte yoksa Özet açılır, dönünce konu geri gelir', async () => {
    await kur();
    const p = await bas(20);
    await simdi(p);
    konu(p, /^Üretim/);
    fireEvent.click(within(p).getByRole('button', { name: 'Sonraki operasyon' }));
    const q = await screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' });
    expect([secili(q), within(q).queryByRole('tab', { name: /^Üretim/ })]).toEqual(['Özet', null]);
    expect(within(q).getByRole<HTMLButtonElement>('button', { name: 'Sonraki operasyon' }).disabled).toBe(true);
    fireEvent.click(within(within(q).getByRole('navigation', { name: 'Emrin operasyonları' })).getByRole('button', { name: /Örnek iş 20/ }));
    expect(secili(await screen.findByRole('dialog', { name: 'OP 20 Örnek iş 20' }))).toBe('Üretim');
  });

  it('alt parçalı emirde operasyon listesi parçalarına göre durur; önceki iş kendi parçasındandır, öteki dal ad olarak yazılmaz', async () => {
    const dal = (ad: string, op: number) => ({ dal: { ad, malzeme: { id: 7, kod: `ORN-${ad}`, ad: `Örnek parça ${ad}` }, kaynakOpNo: op } });
    const isler = [isEmri(1010, { sira: 1, ...dal('K1', 10), kismiKatilimOpNo: 10 }), isEmri(1020, { sira: 2, ...dal('K2', 10), kismiKatilimOpNo: 1030 }), isEmri(1030, { sira: 3, ...dal('K2', 20), kismiKatilimOpNo: 10 }), isEmri(10, { sira: 4, eksikAltParcalar: [dal('K1', 10).dal] })];
    await kur({ isler: () => isler, adimlar: () => [adim(1010), adim(1020), adim(1030, { sistemStatusu: 'onceki', nedenler: ['Önceki adım bitmedi'] }), adim(10)] });
    const p = await bas(1030, 'K2 OP 20 Örnek iş 1030 (iş 1030)');
    const nav = within(p).getByRole('navigation', { name: 'Emrin operasyonları' });
    expect([...nav.querySelectorAll('.tc-ip-grup')].map((x) => [x.querySelector('.tc-ip-grup-bas')?.textContent, x.querySelectorAll('li').length])).toEqual([['K1 Örnek parça K1', 1], ['K2 Örnek parça K2', 2], ['Mamul Örnek flanş', 1]]);
    expect((await simdi(p)).textContent).toBe('OP 10 Örnek iş 1020 bitince başlar');
    fireEvent.click(within(nav).getByRole('button', { name: /^10 ?Örnek iş 10 / }));
    const son = await screen.findByRole('dialog', { name: 'OP 10 Örnek iş 10' });
    expect((await simdi(son)).textContent).toBe('BaşlayabilirAlt parça bitmedi: K1 ORN-K1.');
    expect((await bolum(son, 'Eksikler')).textContent).toContain('K1 ORN-K1 alt parçası bitmedi');
  });
});

describe('5767 iş emri penceresi: içerik', () => {
  it('kalan terminalin sayısıdır; karar bekleyen, hurda ve süre yanında yazar', async () => {
    await kur();
    const p = await bas(20);
    expect((await simdi(p)).textContent).toBe('35 adet kaldı, yaklaşık 3 sa 30 dk çalışma2 parça kalite kararı bekliyor.');
    expect(within(p).getByRole('img', { name: 'Adetler: Sağlam 10, Karar bekleyen 2, Hurda 1, Kalan 35' })).toBeTruthy();
    expect(within(p).getByText('plan 5 dk, %20 uzun')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaliteye bak' }));
    expect(secili(p)).toBe('Kalite2 (2)');
    expect(within(p).queryByRole('button', { name: 'Kaliteye bak' }), 'konu açıkken düğme yok').toBeNull();
    expect((await bolum(p, 'Ölçüm')).textContent).toContain('2 ölçü, 1 kritik');
    expect(within(await bolum(p, 'Hatalı ve hurda parçalar')).getByRole('link', { name: 'Karar ver' }).getAttribute('href')).toBe('/kalite-merkezi/hatali-parcalar');
  });

  it('Üretim: geri alınan sayım kişi toplamına girmez; duruşun süresi devam satırındandır; bir dakikanın altı "0 dk" yazmaz', async () => {
    await kur();
    const p = await bas(20);
    await simdi(p);
    konu(p, /^Üretim/);
    const kayitlar = await bolum(p, 'Üretim kayıtları');
    expect(kayitlar.querySelector('.tc-ip-sag')?.textContent).toBe('Deneme Operatör 10');
    expect(kayitlar.querySelector('tr[data-geri]')?.textContent).toContain('Geri alındı · Nötrlendi: ORN yanlış');
    expect((await bolum(p, 'Duruşlar')).querySelector('tbody')?.textContent).toMatch(/ORN mola.*16 dk$/);
    const sure = await bolum(p, 'Süre nereye gitti');
    expect(within(sure).getByRole('img').getAttribute('aria-label')).toBe('Süre dağılımı: Sırada bekledi 1 sa 30 dk, Ayar 32 dk, Üretim 1 sa 06 dk, Duruş 16 dk');
    expect(sure.textContent).toContain('şimdiye kadar');
  });

  it('Malzeme: gereken, elde, yolda, istenen ve eksik ayrı; nerede ve satın alması; Özet eksiği söyler', async () => {
    const isler = () => [ISLER[0]!, { ...ISLER[1]!, durum: 'tamam' as const }, isEmri(30)];
    const adimlar = () => [ADIMLAR[0]!, adim(20, { durum: 'tamam', sistemStatusu: 'bitti', yapilan: 48 }), adim(30, { sistemStatusu: 'malzeme', nedenler: ['Malzeme eksik'] })];
    await kur({ isler, adimlar, uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': () => malzemeleri(30, 48, [girdi({ yolda: '20', istenen: '6', yerler: [{ konumId: 3, konum: 'ORN Raf', miktar: '12', buEmrin: null }] })]) } });
    const p = await bas(30);
    expect((await simdi(p)).textContent).toBe('Malzeme 20 adede yetiyorORN çubuk: 30\u00a0kg eksik');
    expect((await bolum(p, 'Malzeme')).textContent).toContain('40 / 96\u00a0kg istasyonda, 20\u00a0kg yolda, 6\u00a0kg istendi, 30\u00a0kg eksik');
    fireEvent.click(within(p).getByRole('button', { name: 'Malzemeye bak' }));
    const m = await bolum(p, 'Malzeme');
    expect([...m.querySelectorAll('.tc-ip-miktarlar > div')].map((x) => x.textContent)).toEqual(['Gereken96\u00a0kg', 'İstasyonda40\u00a0kg', 'Yolda20\u00a0kg', 'İstendi6\u00a0kg', 'Eksik30\u00a0kg']);
    await waitFor(() => { expect(m.textContent).toContain('Sipariş ORN-SIP-7, termin'); });
    expect(m.textContent).toContain('ORN Raf: 12\u00a0kg');
    expect(m.textContent).toContain('20 / 48 adede yeter');
  });

  it('önceki operasyonun parçası kg durur, ekranda adettir', async () => {
    const adimlar = () => [ADIMLAR[0]!, ADIMLAR[1]!, adim(30, { bagimlilik: 'akisli' })];
    await kur({ adimlar, uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': () => malzemeleri(30, 48, [girdi({ tasinan: true, istasyonda: '20' })]) } });
    const p = await bas(30);
    expect((await simdi(p)).textContent).toBe('10 adet istasyonda, işlenmeyi bekliyorKalan 38 adet OP 20 Örnek iş 20 bitirdikçe gelir.');
    expect((await bolum(p, 'Malzeme')).textContent).toContain('10 / 48\u00a0adet geldi');
    cleanup();
    // Gelmemiş parça gösterilecek malzeme değildir; konu boş açılmaz.
    await kur({ uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': () => malzemeleri(30, 48, [girdi({ tasinan: true, istasyonda: '0' })]) } });
    const q = await bas(30);
    await simdi(q);
    expect(within(q).queryByRole('tab', { name: /^Malzeme/ })).toBeNull();
  });

  it('biten işte plan farkı 16 dakikada yazar; geçmiş girişte saat ve fark uydurulmaz', async () => {
    const { istekler } = await kur();
    const biten = await bas(10);
    expect((await simdi(biten)).textContent).toBe('Plandan 16 dk geç bitti');
    expect(istekler.filter((i) => i.yol.includes('is-malzemeleri')), 'biten işin istasyonda malzemesi sorulmaz').toHaveLength(0);
    expect((await bolum(biten, 'Kullanılan malzeme')).textContent, 'miktarı yazılmamış malzemenin adı yine görünür').toBe('Kullanılan malzemeMalzemeORN çubuk');
    cleanup();
    const isler = () => [{ ...ISLER[0]!, gecmisGiris: { giren: { id: 1, ad: 'Deneme Kişi' }, zaman: '2026-11-12T08:00:00.000Z', stokYazildi: true, operator: null, baslama: null, bitis: '2026-11-10' } } as IsEmri, ISLER[1]!, ISLER[2]!];
    await kur({ isler });
    const p = await bas(10);
    expect((await simdi(p)).textContent).toBe('Geçmiş girişle bitirildi');
    expect([...p.querySelectorAll('.tc-ip-kutular dt')].map((x) => x.textContent)).toEqual(['Bitti', 'Kayıt']);
    expect(p.querySelector('.tc-ip-kutular dd')?.textContent).not.toMatch(/\d{2}[:.]\d{2}$/);
  });

  it('pencere açıkken geçmiş girişle bitirilen işte önceden ölçülen hız kalkar', async () => {
    let gecmis = false;
    const bitti = { gecmisGiris: { giren: { id: 1, ad: 'Deneme Kişi' }, zaman: '2026-11-12T08:00:00.000Z', stokYazildi: true, operator: null, baslama: null, bitis: '2026-11-10' } };
    await kur({ isler: () => ISLER.map((x) => (gecmis && x.opNo === 20 ? { ...x, ...bitti } as IsEmri : x)) });
    const p = await bas(20);
    const kutular = () => [...p.querySelectorAll('.tc-ip-kutular dt')].map((x) => x.textContent);
    await waitFor(() => { expect(kutular()).toContain('Adet başı süre'); });
    gecmis = true;
    await act(async () => { await onbellek.invalidateQueries({ queryKey: anahtarlar.adimli(5) }); });
    await waitFor(() => { expect(kutular()).toContain('Kayıt'); });
    expect(kutular()).not.toContain('Adet başı süre');
  });

  it('bölünmüş işin payları ayrı satırdır; makine payların hiçbirinde yoksa "başka makine" yazar; gelenden fazla sayım söylenir', async () => {
    const pay = (id: number, adet: number) => ({ kaynak: { tur: 'makine', id, kod: null, ad: `ORN Tezgah ${String(id)}` }, adet });
    const isler = (kaynak: number) => () => [ISLER[0]!, { ...ISLER[1]!, planlanan: undefined, planPaylari: [pay(4, 30), pay(5, 18)], girenAsimi: { giren: 48, sayilan: 50 }, kaynak: { tur: 'makine', id: kaynak, kod: null, ad: 'ORN Tezgah' } } as IsEmri, ISLER[2]!];
    await kur({ isler: isler(5) });
    const p = await bas(20);
    expect((await simdi(p)).querySelector('b')?.textContent, 'tek hızdan süre yok').toBe('35 adet kaldı');
    expect(within(p).getByText('Gelenden 2 fazla sayıldı')).toBeTruthy();
    konu(p, /^Üretim/);
    expect([...(await bolum(p, 'Plandaki paylar')).querySelectorAll('tbody tr')].map((x) => x.textContent)).toEqual(['ORN Tezgah 430——', 'ORN Tezgah 518——']);
    expect((await bolum(p, 'Plan ve gerçekleşen')).textContent).not.toContain('başka makine');
    cleanup();
    await kur({ isler: isler(9) });
    const q = await bas(20);
    await simdi(q);
    konu(q, /^Üretim/);
    expect((await bolum(q, 'Plan ve gerçekleşen')).textContent).toContain('başka makine');
  });
});

describe('5767 iş emri penceresi: yetki, hata ve okuma sırası', () => {
  const gidenler = (istekler: { yol: string }[]) => [/^\/akis\/uretim-akisi\/csv/, /sure-ozeti$/, /^\/akis\/emirler\//, /^\/kalite-merkezi\//, /refakat-partileri$/, /is-malzemeleri/, /malzeme-ihtiyaci/, /^\/uretim-emirleri\/5$/].map((k) => istekler.filter((i) => k.test(i.yol)).length);

  it('yetkisi olmayan okumaya istek gitmez, bölümü çizilmez', async () => {
    const eksikli = { 'GET /stok/teslim-kutusu/is-malzemeleri': () => malzemeleri(20, 35, [girdi({})]) };
    const bak = async (islemler: string[]) => {
      const { istekler } = await kur({ islemler, uclar: eksikli });
      const p = await bas(20);
      await simdi(p);
      await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
      const sonuc = [gidenler(istekler), within(p).getAllByRole('tab').map((t) => t.textContent)];
      cleanup();
      return sonuc;
    };
    expect(await bak(TAM)).toEqual([[1, 1, 1, 1, 1, 1, 1, 1], ['Özet', 'Malzeme1 (1)', 'Üretim', 'Kalite2 (2)', 'Hazırlık', 'Hareketler', 'Bilgi']]);
    expect((await bak(TAM.filter((i) => i !== 'recete-rota.oku')))[0], 'reçeteyi okuyamayan malzemenin satın almasını sormaz').toEqual([1, 1, 1, 1, 1, 1, 0, 1]);
    expect(await bak(['sayfa.uretim-emirleri'])).toEqual([[1, 1, 0, 0, 0, 0, 0, 1], ['Özet', 'Üretim', 'Kalite2 (2)', 'Hazırlık', 'Hareketler', 'Bilgi']]);
    expect(await bak(['sayfa.adim-durumu']), 'iş emrini okuyamayan kişi').toEqual([[0, 0, 0, 0, 0, 0, 0, 0], ['Özet', 'Hazırlık', 'Bilgi']]);
  });

  it('hata veren okuma yalnız kendi bölümünde yazar; malzemesiz cümle kurulur', async () => {
    const dus = () => json(500, { kod: 'SUNUCU', mesaj: 'Olmadı' });
    await kur({ uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': dus, 'GET /kalite-merkezi/uretim-emirleri/5': dus, 'GET /akis/emirler/5': dus } });
    const p = await bas(20);
    expect((await simdi(p)).querySelector('b')?.textContent, 'kalan bilinmiyorsa yazılmaz').toBe('Üretim sürüyor');
    expect(within(p).getByRole('img', { name: 'Adetler: Sağlam 10, Karar bekleyen 2, Hurda 1, Kalan —' }), 'çubuk dolmuş görünmez').toBeTruthy();
    expect((await bolum(p, 'Malzeme')).textContent).toContain('Malzeme bilgisi alınamadı.');
    expect((await bolum(p, 'Süre nereye gitti')).textContent).toContain('Süreler alınamadı.');
    expect((await bolum(p, 'Son hareketler')).textContent).toContain('ORN çizik');
    konu(p, /^Kalite/);
    expect((await bolum(p, 'Ölçüm')).textContent).toContain('Ölçümler alınamadı.');
    expect(within(p).getByRole('region', { name: 'OP 20 kontrol listesi' })).toBeTruthy();
    konu(p, /^Malzeme/);
    const m = await bolum(p, 'Malzeme');
    expect(m.textContent).toContain('Malzeme bilgisi alınamadı.');
    expect(within(m).getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
  });

  it('kapsam dışı okuma (403) hata değildir: bölümü ve "Yeniden dene" çizilmez', async () => {
    const kapali = () => json(403, { kod: 'YETKI', mesaj: 'Kapsam dışı' });
    await kur({ hareketler: kapali, uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': kapali, 'GET /kalite-merkezi/uretim-emirleri/5': kapali, 'GET /akis/emirler/5': kapali } });
    const p = await bas(20);
    expect((await simdi(p)).querySelector('b')?.textContent).toBe('Üretim sürüyor');
    await waitFor(() => { expect(within(p).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Özet', 'Üretim', 'Kalite2 (2)', 'Hazırlık', 'Bilgi']); });
    for (const ad of [/^Özet/, /^Üretim/, /^Kalite/]) {
      konu(p, ad);
      expect(within(p).getByRole('tabpanel').textContent).not.toMatch(/alınamadı|Yeniden dene/);
      for (const b of ['Malzeme', 'Süre nereye gitti', 'Son hareketler', 'Üretim kayıtları', 'Ölçüm']) expect(within(p).queryByRole('region', { name: b }), b).toBeNull();
    }
  });

  it('kayıtlar tek seferde okunamayacak kadar çoksa Kayıtlar’a gönderir', async () => {
    await kur({ hareketler: () => json(413, { kod: 'COK_BUYUK', mesaj: 'daraltın' }) });
    const p = await bas(20);
    const b = await bolum(p, 'Son hareketler');
    expect((await within(b).findByRole('link', { name: 'Kayıtlar’da aç' })).getAttribute('href')).toBe('/uretim-emirleri/5?sekme=kayitlar');
    expect(b.textContent).toContain('tek seferde okunamayacak kadar çok');
    konu(p, /^Hareketler/);
    expect(within(await bolum(p, 'Hareketler')).getAllByRole('link', { name: 'Kayıtlar’da aç' })).toHaveLength(1);
  });

  it('malzeme gelmeden cümle kurulmaz', async () => {
    let ver: () => void = () => undefined;
    const bekle = new Promise<void>((r) => { ver = r; });
    await kur({ uclar: { 'GET /stok/teslim-kutusu/is-malzemeleri': async () => { await bekle; return malzemeleri(20, 35, []); } } });
    const p = await bas(20);
    await bolum(p, 'Süre nereye gitti');
    expect(within(p).getByRole('group', { name: 'Şimdi' }).textContent).toContain('Okunuyor…');
    ver();
    expect((await simdi(p)).textContent).toContain('35 adet kaldı');
  });
});

describe('5767 iş emri penceresi: yazılıp kaydedilmemiş metin', () => {
  const yaz = async (metin: string) => {
    await kur();
    fireEvent.click(await screen.findByRole('button', { name: /^OP 30 hazırlık: / }));
    const p = await screen.findByRole('dialog', { name: 'OP 30 Örnek iş 30' });
    fireEvent.click(within(p).getAllByRole('button', { name: /^Elle değiştir…/ })[0]!);
    const alan = within(p).getByRole<HTMLTextAreaElement>('textbox', { name: /Gerekçe/ });
    fireEvent.pointerDown(alan); alan.focus();
    fireEvent.input(alan, { target: { value: metin } });
    return p;
  };
  const SORU = 'Yazdıklarınız kaydedilmedi';

  it('konu, operasyon ve kapatma önce sorar; "Yazmaya dön" yazıyı korur, "Kaydetmeden çık" istenen yere gider', async () => {
    const p = await yaz('ORN gerekçe');
    for (const basilan of [() => { konu(p, /^Bilgi/); }, () => { fireEvent.click(within(p).getByRole('button', { name: 'Önceki operasyon' })); }, () => { fireEvent.click(within(p).getByRole('button', { name: 'Kapat' })); }]) {
      basilan();
      fireEvent.click(within(await screen.findByRole('dialog', { name: SORU })).getByRole('button', { name: 'Yazmaya dön' }));
      await waitFor(() => { expect(screen.queryByRole('dialog', { name: SORU })).toBeNull(); });
      expect(within(p).getByRole<HTMLTextAreaElement>('textbox', { name: /Gerekçe/ }).value).toBe('ORN gerekçe');
    }
    fireEvent.click(within(p).getByRole('button', { name: 'Önceki operasyon' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: SORU })).getByRole('button', { name: 'Kaydetmeden çık' }));
    const q = await screen.findByRole('dialog', { name: 'OP 20 Örnek iş 20' });
    fireEvent.click(within(q).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('Vazgeç’ten sonra sorulmaz; başkasının değişikliğiyle yenilenince yazı durur', async () => {
    const p = await yaz('ORN gerekçe');
    await act(async () => { await onbellek.invalidateQueries({ queryKey: anahtarlar.adimDurumu(5) }); });
    const alan = within(p).getByRole<HTMLTextAreaElement>('textbox', { name: /Gerekçe/ });
    expect(alan.value).toBe('ORN gerekçe');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    konu(p, /^Bilgi/);
    expect(screen.queryByRole('dialog', { name: SORU })).toBeNull();
    expect(secili(p)).toBe('Bilgi');
  });
});
