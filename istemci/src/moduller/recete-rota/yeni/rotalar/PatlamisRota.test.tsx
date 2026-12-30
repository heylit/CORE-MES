import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { json, KAPI, OKUYAN, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { agacSirasi, dugumAdedi, onizlemeMiktari, onizlemeOzeti } from './kurallar.ts';
import { onizlemeOrnegi } from './onizleme-ornegi.ts';
import { girdiMetni } from './PatlamisTablo.tsx';
import { revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const PLANLAMA: Kullanici = { id: 7, ad: 'Deneme 7', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'rota.emre-kopyala'] as Kullanici['islemler'] };
const YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'rota.emre-kopyala'] as Kullanici['islemler'] };
const ONIZLEME = '/rota/revizyonlar/71/patlatma-onizleme';
const yazmalar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET');
const bolumAc = () => screen.findByRole('region', { name: 'Ürün ve rotalar' });
const takim = (bolge: HTMLElement) => within(bolge).findByRole('group', { name: 'Sütun takımı' });
const emirAc = async (bolge: HTMLElement) => {
  fireEvent.click(await within(bolge).findByRole('button', { name: 'Tablo' }));
  fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Patlamış (emir)' }));
};
const hazirGorunum = (bolge: HTMLElement, ad: string) => { fireEvent.click(within(within(bolge).getByRole('group', { name: 'Patlamış rota görünümleri' })).getByRole('button', { name: ad })); };
// 3960 a: ızgarada hücre sütun anahtarıyla bulunur; satır emir OP numarasıdır.
const hucre = (tablo: HTMLElement, emirOp: string, sutun: string) => {
  const satir = within(tablo).getByText(emirOp, { selector: 'b' }).closest('tr')!;
  return satir.querySelector<HTMLElement>(`td[data-sutun="${sutun}"]`)!;
};
const sutunlar = (tablo: HTMLElement) => [...tablo.querySelectorAll<HTMLElement>('thead tr:first-child th[data-sutun]')].map((th) => th.dataset.sutun);

describe('1476-F patlamış rota kuralları', () => {
  it('ağaç sırası kök önce ve yol sırasıyla; özet katman, parça ve adım sayar; adet kök başına x miktar', () => {
    const d = onizlemeOrnegi().dugumler;
    expect(agacSirasi(d).map((x) => x.dugum)).toEqual(['0', '0.1', '0.1.1']);
    expect(agacSirasi([{ ...d[0]!, dugum: '0.10' }, { ...d[0]!, dugum: '0.2' }]).map((x) => x.dugum)).toEqual(['0.2', '0.10']);
    expect(onizlemeOzeti(d)).toEqual({ katman: 3, parca: 3, adim: 3 });
    expect(dugumAdedi({ kokBasina: '0.5' }, 25)).toBe(12.5);
  });
});

describe('1476-F patlamış rota görünümü: izinli', () => {
  it('emri açabilen yürürlükteki revizyonun önizlemesini görür: emir numarası, dal, tüketen adım; yazma yok', async () => {
    const istekler = sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    expect(within(tablo).getByText('1010')).toBeTruthy();
    expect(within(tablo).getByText(/K1 OP 1020 adımına girer, stoğa girmez/)).toBeTruthy();
    expect(within(tablo).getAllByText('K1.1').length).toBeGreaterThan(0);
    expect(within(tablo).getByText(/bekler: K1.1 son adımı/)).toBeTruthy();
    // 3960 a: rotada adıma girilen ayrıntı kendi sütunundadır; ayrıntısı olmayan adımda "—".
    expect(hucre(tablo, '10', 'talimat').textContent).toBe('Sürüm 2: Aynayı sıfırla');
    expect(hucre(tablo, '10', 'sartname').textContent).toBe('SRT-0007 Genel tolerans');
    expect(hucre(tablo, '10', 'birim').textContent).toBe('6,5');
    expect(hucre(tablo, '10', 'tip').textContent).toBe('TOR');
    expect(hucre(tablo, '10', 'ilk').textContent).toBe('Her kurulumda');
    expect(hucre(tablo, '10', 'ekipman').textContent).toBe('Kumpas');
    expect(hucre(tablo, '1010', 'talimat').textContent).toBe('—');
    expect(hucre(tablo, '1020', 'yer').textContent).toMatch(/Yer yok/);
    expect(istekler.some((i) => i.yol === ONIZLEME)).toBe(true);
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('kesirli kök başına adet engeli düğümlerle birlikte gösterilir', async () => {
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi({ engel: '0.1 düğümünün kök başına adedi (0.5) 1-1000 arası tam sayı olmalı.' })) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    expect((await within(bolge).findByRole('alert')).textContent).toMatch(/Çok katmanlı emir açılamaz/);
    expect(within(bolge).getByRole('table', { name: 'Patlamış rota' })).toBeTruthy();
  });

  it('hazır görünüm sütun kümesini değiştirir: Malzeme girdileri gösterir, talimatı gizler', async () => {
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    expect(sutunlar(tablo)).toContain('talimat');
    hazirGorunum(bolge, 'Malzeme');
    const t2 = within(bolge).getByRole('table', { name: 'Patlamış rota' });
    expect(sutunlar(t2)).not.toContain('talimat');
    expect(sutunlar(t2)).toContain('girdi');
    hazirGorunum(bolge, 'Tümü');
    const t3 = within(bolge).getByRole('table', { name: 'Patlamış rota' });
    expect(sutunlar(t3)).toContain('talimat');
    expect(sutunlar(t3)).toContain('parca');
  });
});

describe('5358 patlamış rota tablonun emir takımıdır', () => {
  it('yürürlükte rota yokken taslak gösterilir, emir numarası uydurulmaz ve önizleme sorulmaz', async () => {
    const istekler = sunucuKur(PLANLAMA, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4)]) });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    expect((await within(bolge).findByText(/yürürlükte rota yok: taslak gösteriliyor/)).textContent).toContain('MM-0001');
    expect(within(bolge).getByRole('grid', { name: 'Rota tablosu' }).textContent).toContain('OP 10');
    expect(istekler.some((i) => i.yol.endsWith('/patlatma-onizleme'))).toBe(false);
  });

  it('eski Patlamış rota tercihi emir takımını açar; başka takım seçilince tablo ona geçer ve seçim hatırlanır', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Giriş' }));
    await within(bolge).findByRole('grid', { name: 'Rota tablosu' });
    expect(within(bolge).queryByRole('table', { name: 'Patlamış rota' })).toBeNull();
    expect([localStorage.getItem('tc-rr1-gorunum'), localStorage.getItem('tc-rr1-tablo-takim')]).toEqual(['rota-tablosu', 'giris']);
  });

  it('emir takımındayken Eksikler listesinden gidince yazılabilen tablo açılır', async () => {
    const eksikli = revizyonOrnegi('71', 'A', 'yururlukte', 3);
    eksikli.data.steps[0]!.proc = null;
    sunucuKur(PLANLAMA, { durum: rotaDurumu([eksikli]), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(bolge).getByRole('button', { name: /^Eksikler/ }));
    fireEvent.click((await screen.findAllByRole('menuitem'))[0]!);
    const tablo = await within(bolge).findByRole('grid', { name: 'Rota tablosu' });
    await waitFor(() => { expect(tablo.querySelector('[data-odak]')?.getAttribute('data-hal')).toBe('eksik'); });
  });

  it('emir takımındayken alanı panelde olan eksik ve "Yeni ürün rotası" düzenleme alanını açar', async () => {
    const eksikli = revizyonOrnegi('71', 'A', 'yururlukte', 3);
    sunucuKur(YAZAN, { durum: rotaDurumu([eksikli]), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()), 'GET /rota/urunler/11/talimat-ozeti': () => json(200, { adimlar: [] }), 'GET /rota/talimat-sablonlari': () => json(200, { sablonlar: [] }) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(bolge).getByRole('button', { name: /^Eksikler/ }));
    fireEvent.click((await screen.findAllByRole('menuitem', { name: /talimat yok/ }))[0]!);
    expect((await within(bolge).findByRole('complementary', { name: 'Düzenleme paneli' })).textContent).toMatch(/OP\s10/);
    fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Patlamış (emir)' }));
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(bolge).getByRole('button', { name: 'Rota işlemleri' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Yeni ürün rotası' }));
    expect((await within(bolge).findByRole('complementary', { name: 'Düzenleme paneli' })).textContent).toContain('Yeni rota');
  });
});

describe('5358 emir takımından çıkış', () => {
  it('emir takımına geçince açık düzenleme alanı kapanır, Giriş takımına dönünce kendiliğinden açılmaz', async () => {
    sunucuKur(YAZAN, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    fireEvent.click(await within(bolge).findByRole('button', { name: 'Tablo' }));
    fireEvent.click(within(bolge).getByRole('button', { name: 'Rota işlemleri' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Ürün kartı ve rota özeti' }));
    const panel = () => within(bolge).queryByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel()).not.toBeNull();
    fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Patlamış (emir)' }));
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Giriş' }));
    await within(bolge).findByRole('grid', { name: 'Rota tablosu' });
    expect(panel()).toBeNull();
  });

  it('hesap beklerken ve hata verince takım seçimi durur, yazılan tabloya dönülebilir', async () => {
    let bitir: (c: Response) => void = () => undefined;
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => new Promise<Response>((coz) => { bitir = coz; }) as unknown as Response } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    expect(within(await takim(bolge)).getByRole('button', { name: 'Patlamış (emir)' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => { expect(within(bolge).queryByRole('grid', { name: 'Rota tablosu' })).toBeNull(); });
    bitir(json(400, { kod: 'DOGRULAMA', mesaj: 'ORN hesaplanamadı.' }));
    await within(bolge).findByText('ORN hesaplanamadı.');
    fireEvent.click(within(await takim(bolge)).getByRole('button', { name: 'Giriş' }));
    expect(await within(bolge).findByRole('grid', { name: 'Rota tablosu' })).toBeTruthy();
  });

  it('Eksikler listesinden gidiş kişinin seçtiği takımı değiştirmez: ekran yeniden açılınca emir takımı gelir', async () => {
    const eksikli = revizyonOrnegi('71', 'A', 'yururlukte', 3);
    eksikli.data.steps[0]!.proc = null;
    sunucuKur(PLANLAMA, { durum: rotaDurumu([eksikli]), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await emirAc(bolge);
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    fireEvent.click(within(bolge).getByRole('button', { name: /^Eksikler/ }));
    fireEvent.click((await screen.findAllByRole('menuitem'))[0]!);
    await within(bolge).findByRole('grid', { name: 'Rota tablosu' });
    expect(localStorage.getItem('tc-rr1-tablo-takim')).toBe('emir');
  });
});

describe('1476-F patlamış rota görünümü: reddedilen', () => {
  it('rota.emre-kopyala olmayan emir takımını görmez, önizleme sorulmaz; kalmış tercih Giriş takımına düşer', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    const istekler = sunucuKur(OKUYAN, { durum: rotaDurumu() });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const t = await takim(bolge);
    expect(within(t).getByRole('button', { name: 'Giriş' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(t).queryByRole('button', { name: /Patlamış/ })).toBeNull();
    expect(istekler.some((i) => i.yol.endsWith('/patlatma-onizleme'))).toBe(false);
  });
});

// 2557 a/a: adım sayıları, girenler, yan ürün ve stoktan gelen malzeme toplamı sunucudan gelir; ekran hesaplamaz, yalnız gösterir.
const oz = (id: number, kod: string, ad: string, tur: string, birim = 'adet') => ({ id, stokKodu: kod, ad, tur, stokBirimi: birim, onayDurumu: 'onayli' });
const m = (kokBasina: string, siparis: string) => ({ kokBasina, siparis });
function malzemeliOrnek(miktar: string) {
  const o = onizlemeOrnegi({ miktar, hammaddeToplami: [{ malzeme: oz(51, 'HM-0051', 'Örnek çubuk', 'hammadde', 'kg'), toplam: m('1.2', '30') }] });
  const kok = o.dugumler[2]!;
  kok.adimlar = [{ ...kok.adimlar[0]!, hedef: m('1', '25'), adet: m('1.25', '31.25'), cikanAdet: m('1', '25'),
    girenler: [
      { malzeme: oz(13, 'YM-0013', 'Örnek mil', 'yari'), altDugum: '0.1', kesildi: false, miktar: '2', fireYuzde: '0', toplam: m('2.5', '62.5') },
      { malzeme: oz(51, 'HM-0051', 'Örnek çubuk', 'hammadde', 'kg'), altDugum: null, kesildi: false, miktar: '0.8', fireYuzde: '20', toplam: m('1.2', '30') },
    ],
    yanUrunler: [{ malzeme: oz(61, 'YU-0061', 'Örnek talaş', 'hurda', 'kg'), miktar: '0.1', toplam: m('0.125', '3.125') }] }];
  return o;
}
const adresler = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0])).filter((a) => a.includes('/patlatma-onizleme'));

describe('2557 patlamış rotada malzemeler', () => {
  it('önizleme miktarı: baz, 1, kesirli ve sınır üstü gönderilmez; geçerli tam sayı gönderilir', () => {
    expect(onizlemeMiktari(true, 25)).toEqual({ gonderilen: null, kesirli: false });
    expect(onizlemeMiktari(false, 1)).toEqual({ gonderilen: null, kesirli: false });
    expect(onizlemeMiktari(false, 25)).toEqual({ gonderilen: 25, kesirli: false });
    expect(onizlemeMiktari(false, 2.5)).toEqual({ gonderilen: null, kesirli: true });
    expect(onizlemeMiktari(false, 1_000_001)).toEqual({ gonderilen: null, kesirli: true });
  });

  it('sipariş kipinde miktar sorguya gider; giren, çıkan, adım malzemeleri ve stoktan gelen toplam sipariş için gösterilir', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'siparis');
    localStorage.setItem('tc-rr1-siparis', '25');
    const istekler = sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, malzemeliOrnek('25')) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const toplam = await within(bolge).findByRole('region', { name: 'Stoktan gelen malzeme toplamı' });
    expect(within(toplam).getByRole('columnheader', { name: 'Sipariş (25)' })).toBeTruthy();
    expect(within(toplam).getByText('30 kg')).toBeTruthy();
    const tablo = within(bolge).getByRole('table', { name: 'Patlamış rota' });
    const girdi = hucre(tablo, '10', 'girdi').textContent;
    expect(girdi).toMatch(/YM-0013 Örnek mil \(K1 alt parça\)/);
    expect(girdi).toMatch(/HM-0051 Örnek çubuk 0,8 kg\/ad fire %20/);
    expect(hucre(tablo, '10', 'yan').textContent).toBe('YU-0061 Örnek talaş 0,1 kg/ad');
    // 2605 a: ana sayı planlı hedef (firesiz), fire payıyla giren ayrı sütunda; çıkan aynı.
    expect(hucre(tablo, '10', 'hedef').textContent).toBe('25');
    expect(hucre(tablo, '10', 'fireli').textContent).toBe('31,25');
    expect(hucre(tablo, '10', 'cikan').textContent).toBe('25');
    expect(sutunlar(tablo)).toContain('hedef');
    expect(hucre(tablo, '10', 'cikti').textContent).toBe('Mamul çıkar');
    expect(adresler().every((a) => a.endsWith('/patlatma-onizleme?miktar=25'))).toBe(true);
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('4340: ara hâl çıktısı (çıktıya eklenen yarı mamul) kodu ve adıyla çıkar, sonraki adımın ilk girdisi olur', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    const o = malzemeliOrnek('1');
    const kok = o.dugumler[2]!;
    const ilk = kok.adimlar[0]!;
    kok.adimlar = [
      { ...ilk, emirOpNo: 10, cikti: 'ara-hal', araHal: { statu: null, kart: oz(20, 'YM-0020', 'Örnek gövde', 'yari'), stok: null } },
      { ...ilk, kaynakOpNo: 20, emirOpNo: 20, ad: 'Frezeleme', cikti: 'ara-hal', girenler: [], yanUrunler: [],
        araHal: { statu: { id: 7, ad: 'OP 20' }, kart: oz(20, 'YM-0020', 'Örnek gövde', 'yari'), stok: null } },
      { ...ilk, kaynakOpNo: 30, emirOpNo: 30, ad: 'Taşlama', cikti: 'ara-hal', girenler: [], yanUrunler: [],
        araHal: { statu: { id: 8, ad: 'Taşlama öncesi' }, kart: null, stok: null } },
      { ...ilk, kaynakOpNo: 40, emirOpNo: 40, ad: 'Kontrol', cikti: 'urun', araHal: null, girenler: [], yanUrunler: [] },
    ];
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, o) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    expect(hucre(tablo, '10', 'cikti').textContent).toBe('Ara hâl: YM-0020 Örnek gövde → OP 20');
    expect(hucre(tablo, '10', 'girdi').textContent).toMatch(/^YM-0013 Örnek mil/);
    expect(hucre(tablo, '20', 'girdi').textContent).toBe('YM-0020 Örnek gövde ← OP 10');
    expect(hucre(tablo, '20', 'cikti').textContent).toBe('Ara hâl: YM-0020 Örnek gövde (OP 20) → OP 30');
    expect(hucre(tablo, '30', 'girdi').textContent).toBe('YM-0020 Örnek gövde (OP 20) ← OP 20');
    // Kartsız ara hâl yalnız statü adıyla yazılır.
    expect(hucre(tablo, '30', 'cikti').textContent).toBe('Ara hâl: Taşlama öncesi → OP 40');
    expect(hucre(tablo, '40', 'girdi').textContent).toBe('Taşlama öncesi ← OP 30');
    expect(hucre(tablo, '40', 'cikti').textContent).toBe('Mamul çıkar');
  });

  it('baz kipte miktar parametresi hiç gönderilmez, sayılar kök başınadır ve sipariş sütunu yoktur', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    localStorage.setItem('tc-rr1-siparis', '25');
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, malzemeliOrnek('1')) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const toplam = await within(bolge).findByRole('region', { name: 'Stoktan gelen malzeme toplamı' });
    expect(within(toplam).queryByRole('columnheader', { name: /Sipariş/ })).toBeNull();
    expect(within(toplam).getByText('1,2 kg')).toBeTruthy();
    expect(hucre(within(bolge).getByRole('table', { name: 'Patlamış rota' }), '10', 'fireli').textContent).toBe('1,25');
    expect(adresler().length).toBeGreaterThan(0);
    expect(adresler().some((a) => a.includes('?'))).toBe(false);
  });

  it('kesirli sipariş miktarı gönderilmez; ekran sayıların 1 adet için olduğunu söyler', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'siparis');
    localStorage.setItem('tc-rr1-siparis', '2.5');
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, malzemeliOrnek('1')) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    expect(await within(bolge).findByText(/sayılar kök ürünün 1 adedi içindir/)).toBeTruthy();
    expect(adresler().some((a) => a.includes('?'))).toBe(false);
  });

  it('emir açılamıyorsa (engel) adım sayıları ve toplamlar boş (—) kalır, sıfır yazılmaz', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    const o = malzemeliOrnek('1');
    const kok = o.dugumler[2]!;
    kok.adimlar = [{ ...kok.adimlar[0]!, hedef: null, adet: null, cikanAdet: null, girenler: kok.adimlar[0]!.girenler.map((g) => ({ ...g, toplam: null })) }];
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, { ...o, engel: 'Kesirli kök başına adet.', hammaddeToplami: [] }) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    for (const s of ['hedef', 'fireli', 'cikan']) expect(hucre(tablo, '10', s).textContent).toBe('—');
    expect(within(bolge).queryByRole('region', { name: 'Stoktan gelen malzeme toplamı' })).toBeNull();
  });
});

describe('2605 a planlı hedef', () => {
  it('4298, 5526: "Kaynağında muayene" sütunu eski dış kontrolü bekleme günüyle, tanımlı muayeneyi yeri ve yapanıyla yazar; ayrıntısız adımda boş', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    const o = onizlemeOrnegi();
    const a = o.dugumler.flatMap((d) => d.adimlar).find((x) => x.emirOpNo === 10)!;
    Object.assign(a, { yer: 'Dış kontrol', ayrinti: { ...a.ayrinti!, kontrolDisi: true, terminGun: 3 } });
    const b = o.dugumler.flatMap((d) => d.adimlar).find((x) => x.emirOpNo === 1020)!;
    Object.assign(b, { ayrinti: { ...a.ayrinti!, kontrolDisi: false, muayene: { yer: 'bizde', yapan: 'musteri', haberGun: 7, belgeler: ['Muayene raporu'] } } });
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, o) } });
    rrAc('/recete-rota/schema');
    const tablo = await within(await bolumAc()).findByRole('table', { name: 'Patlamış rota' });
    expect(hucre(tablo, '10', 'kontrol').textContent).toBe('Dış kontrol, bekleme 3 gün');
    expect(hucre(tablo, '1020', 'kontrol').textContent).toBe('Bizde, Müşteri, 7 gün önce haber, Muayene raporu');
    expect(hucre(tablo, '10', 'yer').textContent).toMatch(/Dış kontrol/);
    expect(hucre(tablo, '1010', 'kontrol').textContent).toBe('—');
  });

  it('fire payı yoksa alt satır çıkmaz; baz kipte kök başına hedef gösterilir', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    expect(hucre(tablo, '1010', 'hedef').textContent).toBe('6');
    expect(hucre(tablo, '1010', 'fireli').textContent).toBe('6');
  });
});

// 4309: seviye 1 cevabı sunucunundur: K1.1 (YM-0014) açılmaz, K1'in OP 10 adımında tek kalem girdi kalır ve stoktan gelen toplama girer.
function seviyeliOrnek() {
  const o = onizlemeOrnegi({ seviye: 1, hammaddeToplami: [{ malzeme: oz(14, 'YM-0014', 'Örnek burç', 'yari'), toplam: m('6', '6') }] });
  o.dugumler = o.dugumler.filter((d) => d.katman <= 1);
  const k1 = o.dugumler[0]!;
  k1.adimlar = [{ ...k1.adimlar[0]!, girenler: [{ malzeme: oz(14, 'YM-0014', 'Örnek burç', 'yari'), altDugum: null, kesildi: true, miktar: '3', fireYuzde: '0', toplam: m('6', '6') }] }];
  return o;
}
// Cevap son isteğin seviyesine göredir (fetch çağrısı işleyiciden önce kaydedilir).
const seviyeyeGore = () => () => json(200, adresler().at(-1)?.includes('seviye=1') ? seviyeliOrnek() : onizlemeOrnegi());
const seviyeGrubu = (bolge: HTMLElement) => within(bolge).queryByRole('group', { name: 'Patlatma seviyesi' });

describe('4309 patlatma seviyesi', () => {
  it('seçim derinlik kadar çizilir; Seviye 1 isteği seviye=1 ile gider, bilgi satırı kesilen kodları yazar, tercih saklanır', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    const istekler = sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: seviyeyeGore() } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    const grup = seviyeGrubu(bolge)!;
    expect(within(grup).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Seviye 1', 'false'], ['Tüm katlar', 'true']]);
    expect(adresler().some((a) => a.includes('seviye='))).toBe(false);
    fireEvent.click(within(grup).getByRole('button', { name: 'Seviye 1' }));
    const bilgi = await within(bolge).findByRole('status');
    expect(bilgi.textContent).toMatch(/Seviye 1: yalnız 1\. kata kadar patlatıldı\. 1 alt parça \(YM-0014\) açılmadı/);
    expect(adresler().at(-1)).toMatch(/\/patlatma-onizleme\?seviye=1$/);
    expect(localStorage.getItem('tc-rr1-patlamis-seviye')).toBe('1');
    expect(within(seviyeGrubu(bolge)!).getByRole('button', { name: 'Seviye 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(bolge).getByText('katman', { exact: false, selector: '.tc-rr1-pr-cip' }).textContent).toBe('katman 2 / 2');
    const tablo = within(bolge).getByRole('table', { name: 'Patlamış rota' });
    // Girdiler Emir OP'nin hemen yanındadır; açılmayan parça "tek kalem" rozetiyle.
    expect(sutunlar(tablo).slice(0, 2)).toEqual(['eop', 'girdi']);
    expect(within(hucre(tablo, '1020', 'girdi')).getByText('tek kalem')).toBeTruthy();
    const toplam = within(bolge).getByRole('region', { name: 'Stoktan gelen malzeme toplamı' });
    expect(toplam.textContent).toMatch(/patlatılmayan alt parçalar dahil/);
    fireEvent.click(within(seviyeGrubu(bolge)!).getByRole('button', { name: 'Tüm katlar' }));
    await vi.waitFor(() => { expect(within(bolge).queryByRole('status')).toBeNull(); });
    expect(localStorage.getItem('tc-rr1-patlamis-seviye')).toBe('');
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('saklanan seviye geri okunur: ilk istek seviye=1 ile gider', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    localStorage.setItem('tc-rr1-patlamis-seviye', '1');
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: seviyeyeGore() } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    // Görünüm ilk açılışta tembel yüklenir; onun "Yükleniyor" durumu da status'tur. Seviye bilgi satırının kendisi beklenir.
    const bilgi = await within(bolge).findByText(/Seviye 1: yalnız 1\. kata kadar patlatıldı/);
    expect(bilgi.closest('[role="status"]')).not.toBeNull();
    expect(adresler()[0]).toMatch(/\?seviye=1$/);
  });

  it('derinlik 1: seçim çizilmez; ters sıra (saklanan Seviye 2) seviyesiz istekle biter, tablo boş kalmaz', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'patlamis');
    localStorage.setItem('tc-rr1-miktar-kipi', 'baz');
    localStorage.setItem('tc-rr1-patlamis-seviye', '2');
    const tek = onizlemeOrnegi({ derinlik: 1 });
    tek.dugumler = tek.dugumler.filter((d) => d.katman <= 1);
    sunucuKur(PLANLAMA, { durum: rotaDurumu(), yazmalar: { [`GET ${ONIZLEME}`]: () => json(200, tek) } });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const tablo = await within(bolge).findByRole('table', { name: 'Patlamış rota' });
    await vi.waitFor(() => { expect(adresler().at(-1)).not.toMatch(/seviye=/); });
    expect(seviyeGrubu(bolge)).toBeNull();
    expect(within(bolge).queryByRole('status')).toBeNull();
    expect(within(tablo).getByText('1020')).toBeTruthy();
  });

  it('girdi metni (süzgeç ve CSV) açılmayan parçada "patlatılmadı, tek kalem" der; rotasız bileşende demez', () => {
    const o = seviyeliOrnek();
    const k1 = o.dugumler[0]!;
    expect(girdiMetni({ d: k1, a: k1.adimlar[0]!, bekler: null }, o.dugumler)).toBe('YM-0014 Örnek burç 3 adet/ad · patlatılmadı, tek kalem');
    const kok = malzemeliOrnek('1').dugumler[2]!;
    expect(girdiMetni({ d: kok, a: kok.adimlar[0]!, bekler: null }, o.dugumler)).not.toMatch(/tek kalem/);
  });
});
