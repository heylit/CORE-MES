import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmFasonGkkSatiri, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import { ayEkle, bugun } from '../kurallar.ts';
import { isAc, isSatiri, kmAc, kmAramasi, MUHENDIS } from '../test-ortak.tsx';
import { gecikti, KATEGORILER, sirala, suzgeceUyar, SUZGECLER, type KategoriAnahtari, type SiralananIs } from './kategoriler.ts';

// Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const FASON: KmFasonGkkSatiri = {
  fasonIsEmriId: 71, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 30, parcaNo: 'ORN-P-01', parcaAd: 'Deneme flanş', firmaAdi: 'Deneme Kaplama',
  malzemeKod: 'ORN-P-01', malzemeAd: 'Deneme flanş', birim: 'adet', gelen: '10.000', bekleyen: '10.000', gelenAdet: 10, bekleyenAdet: 10,
  sonZaman: '2026-03-02T08:00:00.000Z', malKabulNo: 'MK-0101', gkkAdimi: true,
};
const MUAYENE: KmKaynaktaMuayeneSatiri = {
  muayeneIsEmriId: 82, fasonIsEmriId: 81, uretimEmriId: 8, emirNo: 'ORN-UE-0008', opNo: 20, parcaNo: 'ORN-P-02', parcaAd: 'Deneme mil',
  firmaAdi: 'Deneme Isıl', gonderilen: 10, bekleyen: 10, ilkGidis: '2026-03-01T08:00:00.000Z', sureSaat: '4', zorunlu: ['Test raporu'], eksik: [], yuklenen: 1,
};
const CIHAZ = { _id: 'd1', kod: 'CH-1', ad: 'Kumpas', sonKal: ayEkle(bugun(), -24), periyot: 12 };
const NCR = [{ _id: 'n1', no: 'NCR-1', tarih: bugun(), durum: 'Açık' }, { _id: 'n2', no: 'NCR-2', tarih: bugun(), durum: 'Kapalı' }];
const FORM = { _id: 'f1', kod: 'KF-05', ad: 'Deneme formu', durum: 'Onay bekliyor', tarih: bugun() };

function ac(tek = false, { gorunum = '', bozuk = '', ncr = [] as Record<string, unknown>[] } = {}) {
  const s = kmAc(gorunum, MUHENDIS, { dev: [CIHAZ], frm: [FORM], ncr });
  const asil = s.fetch.getMockImplementation();
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === bozuk) return json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Deneme' });
    const verildi = s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/fason/71/karar');
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [], fason: verildi ? [] : [FASON], kaynakta: tek ? [] : [MUAYENE] });
    if (yol === '/kalite-merkezi/giris/fason/71/karar') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return json(200, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
    }
    if (yol === '/adimli-emirler/8/is-emirleri/82/muayene-belgeleri') return json(200, { zorunlu: ['Test raporu'], eksik: [], belgeler: [] });
    return asil ? asil(adres, istek) : json(404, {});
  });
  return s;
}


describe('4877 D5: şeritteki sayı', () => {
  // Kabuk sayıyı menü maddesinin anahtarıyla arar: beklenen anahtarlar menünün kendisinden okunur.
  const anahtar = (baslik: string) => KALITE_MERKEZI_IKINCI_MENU.gruplar.flatMap<{ anahtar: string; baslik: string }>((g) => g.maddeler).find((m) => m.baslik === baslik)!.anahtar;
  const sayilar = (isler: number | null) => ({ [anahtar('İşler')]: isler, [anahtar('Uygunsuzluk')]: 1 });
  it('İşler sayısı listedeki satır sayısıdır, Uygunsuzluk sayısı açık kayıttır; başka bölümde de aynıdır', async () => {
    const s = ac(false, { ncr: NCR });
    await isSatiri('ORN-UE-0007');
    const n = within(screen.getByRole('table', { name: 'Kalite işleri' })).getAllByRole('row').length - 1;
    expect(screen.getByRole('button', { name: `Tümü ${String(n)}` })).toBeTruthy();
    await waitFor(() => { expect(s.serit.sayaclar).toEqual(sayilar(n)); });
    s.unmount();
    expect(s.serit.sayaclar).toBeNull();
    const b = ac(false, { gorunum: 'kayitlar', ncr: NCR });
    await waitFor(() => { expect(b.serit.sayaclar).toEqual(sayilar(n)); });
  });

  it('bir kaynak alınamazsa eksik toplam yazılmaz', async () => {
    const s = ac(false, { gorunum: 'kayitlar', bozuk: '/kalite-merkezi/kurullar', ncr: NCR });
    await screen.findByRole('heading', { level: 2, name: 'Kalite kayıtları' });
    await waitFor(() => { expect(s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/kalite-merkezi/kurullar')).length).toBeGreaterThan(0); });
    await waitFor(() => { expect(s.serit.sayaclar).toEqual(sayilar(null)); });
  });
});

describe('yedi süzgeç ve sıra (5365)', () => {
  const GUN = 86_400_000;
  it('termini geçmiş iş, bekleme süresi bilinmese de geciktiği kadar öne geçer', () => {
    const is = (ad: string, termin: string | null, beklemeMs: number | null) => ({ ad, kategori: 'olcum' as const, durduran: false, termin, beklemeMs });
    expect(sirala([is('bir gün bekleyen', null, GUN), is('bir ay geciken', '2026-02-04', null)], '2026-03-04').map((x) => x.ad)).toEqual(['bir ay geciken', 'bir gün bekleyen']);
  });

  it('sıra: üretimi durduran, geciken, en çok bekleyen; termin geçmeden ya da bir gün dolmadan gecikmez', () => {
    const is = (ad: string, ek: Partial<SiralananIs> = {}) => ({ ad, kategori: 'olcum' as const, durduran: false, termin: null, beklemeMs: null, ...ek });
    const l = [is('bilinmeyen'), is('yeni', { beklemeMs: GUN - 1 }), is('terminli', { termin: '2026-03-04', beklemeMs: 9 * GUN }), is('termini geçen', { termin: '2026-03-03' }), is('eski', { beklemeMs: 2 * GUN }), is('durduran', { durduran: true })];
    expect(sirala(l, '2026-03-04').map((x) => x.ad)).toEqual(['durduran', 'eski', 'termini geçen', 'terminli', 'yeni', 'bilinmeyen']);
    expect(l.filter((x) => gecikti(x, '2026-03-04')).map((x) => x.ad)).toEqual(['termini geçen', 'eski']);
  });
  it('her iş türü tek süzgeçtedir ve Tümü hepsini gösterir', () => {
    for (const kategori of Object.keys(KATEGORILER) as KategoriAnahtari[]) {
      const i: SiralananIs = { kategori, durduran: false, termin: null, beklemeMs: null };
      expect(SUZGECLER.filter((s) => s !== 'tumu' && suzgeceUyar(i, s, '2026-03-04')), kategori).toHaveLength(1);
      expect(suzgeceUyar(i, 'tumu', '2026-03-04')).toBe(true);
    }
  });
});

const cipler = () => within(screen.getByRole('group', { name: 'İş türü' })).getAllByRole('button').map((b) => b.textContent);
const adresi = () => new URLSearchParams(kmAramasi());

describe('Kalite işleri listesi (5365)', () => {
  it('çip sayısı satır sayısıdır; süzgeç adrese yazılır, Giriş kontrolünde satın alma sütunları gelir', async () => {
    ac();
    await isSatiri('ORN-UE-0007');
    expect(screen.queryByRole('region', { name: /Hızlı işler|Özet/ })).toBeNull();
    // Form bugünkü tarihlidir; fason dönüşü, muayene ve süresi geçen alet gecikmiştir.
    expect(cipler()).toEqual(['Tümü 4', 'Giriş kontrolü 2', 'Belge ve alet 2', 'Geciken 3']);
    expect((await isSatiri('CH-1')).textContent).toMatch(/Ölçü aleti.*Kumpas.*Gecikti/);
    fireEvent.click(screen.getByRole('button', { name: 'Giriş kontrolü 2' }));
    await waitFor(() => { expect(screen.queryByText(/CH-1/)).toBeNull(); });
    const tablo = screen.getByRole('table', { name: 'Kalite işleri' });
    expect(within(tablo).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Gelen', 'Tedarikçi ve sipariş', 'Sertifika']));
    expect((await isSatiri('ORN-UE-0008')).textContent).toMatch(/Deneme Isıl.*Var/);
    expect(within(tablo).getAllByRole('row')).toHaveLength(3);
    expect(adresi().get('suzgec')).toBe('giris');
  });

  it('arama sayıları daraltır; başka süzgeçte iş varsa Tümü önerilir', async () => {
    ac(false, { gorunum: '?suzgec=belge&ara=ORN-UE-0007' });
    expect(await screen.findByText('“ORN-UE-0007” için Belge ve alet süzgecinde bekleyen iş yok.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Tümünde 1 iş' }));
    await isSatiri('ORN-UE-0007');
    expect(cipler()).toEqual(['Tümü 1', 'Giriş kontrolü 1', 'Geciken 1']);
  });

  it('iş emri konunun hemen ardındadır; saati bilinmeyen işte bekleme "bugün" yazar, saati bilinende süre', async () => {
    ac(false, { ncr: NCR });
    expect(within(await screen.findByRole('table', { name: 'Kalite işleri' })).getAllByRole('columnheader').map((x) => x.textContent?.trim()).slice(0, 4)).toEqual(['İş', 'Konu', 'İş emri / lot', 'Parça']);
    expect((await isSatiri('NCR-1')).textContent).toMatch(/bugün/);
    expect((await isSatiri('ORN-UE-0007')).textContent).toMatch(/1 gün/);
    expect(screen.queryByText('0 dk')).toBeNull();
  });

  it('satırda düğme yoktur; satıra basınca işin penceresi açılır, başka sayfada biten iş yerini söyler', async () => {
    ac();
    const satir = await isSatiri('ORN-UE-0007');
    expect(within(satir).queryAllByRole('button')).toEqual([]);
    fireEvent.click(satir);
    expect(await screen.findByRole('button', { name: 'Kararı yaz ve sıradaki' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await isAc('ORN-UE-0008');
    expect(await screen.findByRole('button', { name: 'Muayeneyi onayla ve sıradaki' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await isAc('CH-1');
    expect(within(await screen.findByRole('dialog', { name: /Ölçü aleti · CH-1 Kumpas/ })).getByRole('button', { name: 'Kalibrasyon kaydet' })).toBeTruthy();
  });

  it('"sıradaki" aynı süzgeçte kalır: süzgecin son işi bitince liste açılır ve boş süzgeç Tümü\'yü önerir', async () => {
    const s = ac(true);
    await isSatiri('ORN-UE-0007');
    fireEvent.click(screen.getByRole('button', { name: 'Giriş kontrolü 1' }));
    await waitFor(() => { expect(screen.queryByText(/CH-1/)).toBeNull(); });
    await isAc('ORN-UE-0007');
    fireEvent.change(await screen.findByLabelText('Serbest'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/fason/71/karar')).toBe(true); });
    expect(await screen.findByText('Bu süzgeçte bekleyen iş yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tümünde 2 iş' }));
    await isSatiri('CH-1');
  });
});
