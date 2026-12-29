import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmFasonGkkSatiri, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import { ayEkle, bugun } from '../kurallar.ts';
import { kmAc, MUHENDIS } from '../test-ortak.tsx';
import { kategoriCipleri } from './kategoriler.ts';

// 4644: Kalite işleri tek tabloda, kategori sütunu ve kategori çipleriyle. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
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

const satir = (tablo: HTMLElement, metin: string) => within(tablo).getByText(metin).closest('tr')!;

describe('4877 D5: şeritteki sayı', () => {
  // Kabuk sayıyı menü maddesinin anahtarıyla arar: beklenen anahtarlar menünün kendisinden okunur.
  const anahtar = (baslik: string) => KALITE_MERKEZI_IKINCI_MENU.gruplar.flatMap<{ anahtar: string; baslik: string }>((g) => g.maddeler).find((m) => m.baslik === baslik)!.anahtar;
  const sayilar = (isler: number | null) => ({ [anahtar('İşler')]: isler, [anahtar('Uygunsuzluk')]: 1 });
  it('İşler sayısı listedeki satır sayısıdır, Uygunsuzluk sayısı açık kayıttır; başka bölümde de aynıdır', async () => {
    const s = ac(false, { ncr: NCR });
    const tablo = await screen.findByRole('table', { name: 'Kalite işleri' });
    await within(tablo).findByText('ORN-UE-0007 · Op 30');
    const n = within(tablo).getAllByRole('row').length - 1;
    expect(screen.getByText(new RegExp(`, ${String(n)} iş bekliyor$`))).toBeTruthy();
    await waitFor(() => { expect(s.serit.sayaclar).toEqual(sayilar(n)); });
    s.unmount();
    expect(s.serit.sayaclar).toBeNull();
    const b = ac(false, { gorunum: 'belgeler', ncr: NCR });
    await waitFor(() => { expect(b.serit.sayaclar).toEqual(sayilar(n)); });
  });

  it('bir kaynak alınamazsa eksik toplam yazılmaz', async () => {
    const s = ac(false, { gorunum: 'belgeler', bozuk: '/kalite-merkezi/kurullar', ncr: NCR });
    await screen.findByRole('heading', { level: 2, name: /Belgeler/ });
    await waitFor(() => { expect(s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/kalite-merkezi/kurullar')).length).toBeGreaterThan(0); });
    await waitFor(() => { expect(s.serit.sayaclar).toEqual(sayilar(null)); });
  });
});

describe('Kalite işleri tek tablo (4644)', () => {
  it('çipler Tümü ve yalnız işi olan kategorileri sayısıyla verir, sıra sabit', () => {
    expect(kategoriCipleri([{ kategori: 'kalibrasyon' }, { kategori: 'gkk' }, { kategori: 'gkk' }]).map((c) => c.baslik))
      .toEqual(['Tümü 3', 'GKK 2', 'Kalibrasyon 1']);
    expect(kategoriCipleri([]).map((c) => c.baslik)).toEqual(['Tümü 0']);
  });

  it('kalibrasyon, form ve GKK işleri aynı tabloda kategorisiyle; çip kategoriye süzer, Tümü geri getirir', async () => {
    ac();
    expect(await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'Kalite işleri' });
    await within(tablo).findByText('ORN-UE-0007 · Op 30');
    expect(screen.getAllByRole('table')).toHaveLength(1);
    // Tek doğru sayı (Arayüz 4644): özetteki karar bekleyen, tablonun karar satırlarıdır (burada iki GKK satırı; kalibrasyon ve form sayılmaz).
    const karar = within(screen.getByRole('region', { name: 'Özet' })).getByText('Kalite kararı bekleyen').closest('button')!;
    expect(within(karar).getByText('2')).toBeTruthy();
    expect(within(satir(tablo, 'CH-1 Kumpas')).getByText('Kalibrasyon')).toBeTruthy();
    expect(within(satir(tablo, 'CH-1 Kumpas')).getAllByText('Geçersiz').length).toBeGreaterThan(0);
    expect(within(satir(tablo, 'KF-05 Deneme formu')).getByText('Form onayı')).toBeTruthy();
    expect(within(satir(tablo, 'ORN-UE-0007 · Op 30')).getByText('Fason dönüşü')).toBeTruthy();
    expect(within(satir(tablo, 'ORN-UE-0008 · Op 20')).getByText('Kaynağında muayene')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'GKK 2' }));
    await waitFor(() => { expect(within(tablo).queryByText('CH-1 Kumpas')).toBeNull(); });
    expect(within(tablo).getByText('ORN-UE-0007 · Op 30')).toBeTruthy();
    expect(within(tablo).queryByText('KF-05 Deneme formu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Kalibrasyon 1' }));
    await waitFor(() => { expect(within(tablo).queryByText('ORN-UE-0007 · Op 30')).toBeNull(); });
    expect(within(tablo).getByText('CH-1 Kumpas')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Tümü/ }));
    await waitFor(() => { expect(within(tablo).getByText('ORN-UE-0007 · Op 30')).toBeTruthy(); });
    expect(within(tablo).getByText('CH-1 Kumpas')).toBeTruthy();
  });

  it('fason dönüşü kararı ve kaynağında muayene pencereleri tablodan, GKK sayfasına gitmeden açılır', async () => {
    ac();
    const tablo = await screen.findByRole('table', { name: 'Kalite işleri' });
    await within(tablo).findByText('ORN-UE-0007 · Op 30');
    fireEvent.click(within(satir(tablo, 'ORN-UE-0007 · Op 30')).getByRole('button', { name: 'Karar ver' }));
    expect(await screen.findByRole('button', { name: /Kararı yaz/ })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    fireEvent.click(within(satir(tablo, 'ORN-UE-0008 · Op 20')).getByRole('button', { name: 'Muayene' }));
    expect(await screen.findByRole('button', { name: 'Muayeneyi onayla' })).toBeTruthy();
  });

  it('seçili kategorinin son işi bitince çip kalkar ve tablo Tümü satırlarını gösterir (boş süzgeçte kalmaz)', async () => {
    const s = ac(true);
    const tablo = await screen.findByRole('table', { name: 'Kalite işleri' });
    await within(tablo).findByText('ORN-UE-0007 · Op 30');
    fireEvent.click(screen.getByRole('button', { name: 'GKK 1' }));
    await waitFor(() => { expect(within(tablo).queryByText('CH-1 Kumpas')).toBeNull(); });
    fireEvent.click(within(satir(tablo, 'ORN-UE-0007 · Op 30')).getByRole('button', { name: 'Karar ver' }));
    fireEvent.change(await screen.findByLabelText('Serbest'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/fason/71/karar')).toBe(true); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: /^GKK \d/ })).toBeNull(); });
    expect(within(tablo).getByText('CH-1 Kumpas')).toBeTruthy();
    expect(within(tablo).getByText('KF-05 Deneme formu')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('true');
  });
});
