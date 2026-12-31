import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { sha256 } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { kuralBaglami } from '../kurallar/index.ts';
import { ORNEK_AYAR, ornekKayit } from '../ornek-veri.ts';
import type { KartKaydi, KatalogKarti } from '../tipler.ts';
import { MALZEMELER_YENI, ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import type * as Cizimler from '../../../cizimler/disari.ts';
import { DosyaPenceresi } from './DosyaPenceresi.tsx';

interface Giden { no: number; ad: string; tur: string; resimNo?: string | null; antetRev?: string | null; acilis?: boolean }
const sahne = vi.hoisted(() => ({ gidenler: [] as unknown[], belgeler: new Map<number, unknown[]>(), engel: null as ((ad: string) => Promise<void> | void) | null }));
vi.mock('../../../cizimler/disari.ts', async (asil) => ({
  ...await asil<typeof Cizimler>(),
  malzemeBelgeleriOku: (no: number) => Promise.resolve({ belgeler: sahne.belgeler.get(no) ?? [] }),
  malzemeBelgesiYukle: async (no: number, dosya: File, g: { tur: string }) => {
    await sahne.engel?.(dosya.name);
    sahne.gidenler.push({ no, ad: dosya.name, ...g });
    return { cevap: { belgeler: [{ id: 1, tur: g.tur, revizyonlar: [{ id: 5, durum: 'yayinda', ozet: 'x' }] }] }, revizyonId: 5, kareHatasi: null, taslakKaldi: false };
  },
}));
const gidenler = () => sahne.gidenler as Giden[];

const ORTAM = ortamKur(ORNEK_AYAR);
const b = kuralBaglami({ ortam: ORTAM, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ORTAM) });
const kart = (i: number, g: object, onay = 'taslak') => {
  const k = ornekKayit(`k${String(i)}`, `ORN-KOD-${String(i)}`, `ORN parça ${String(i)}`, 'mamul') as unknown as KartKaydi;
  return { kimlik: `k${String(i)}`, no: 100 + i, surum: 1, kayit: { ...k, g: { ...k.g, ad: `ORN parça ${String(i)}`, ...g }, onay: { durum: onay } } } as unknown as KatalogKarti;
};
const KARTLAR = [kart(1, { resim: 'ORN-10', rev: 'B' }), kart(2, { resim: 'ORN-20', rev: 'A' }), kart(3, { resim: 'ORN-30' }, 'aktif')];
const kapat = vi.fn();
async function ac(okuma: () => Promise<unknown> = () => Promise.resolve([])) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Sayfada kartlar pencereden önce okunmuştur.
  istemci.setQueryData([...MALZEMELER_YENI, 'kartlar'], []);
  function Kapsam() {
    useQuery({ queryKey: [...MALZEMELER_YENI, 'kartlar'], queryFn: okuma });
    return <DosyaPenceresi kartlar={KARTLAR} b={b} kapat={kapat} />;
  }
  render(<QueryClientProvider client={istemci}><Kapsam /></QueryClientProvider>);
  await screen.findByLabelText('PDF, STEP ve IGES dosyalarını seç');
}
const dosya = (ad: string, icerik = ad) => new File([icerik], ad);
const sec = (...l: File[]) => { fireEvent.change(screen.getByLabelText('PDF, STEP ve IGES dosyalarını seç'), { target: { files: l } }); };
const satir = (ad: string) => within(screen.getByRole('listitem', { name: ad }));
const yukle = (n: number) => { fireEvent.click(screen.getByRole('button', { name: `Yükle (${String(n)})` })); };

beforeEach(() => { sahne.gidenler.length = 0; sahne.belgeler.clear(); sahne.engel = null; kapat.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('toplu eklenen kartlara 3B model ve PDF', () => {
  test('dosyalar kartına eşlenir; "Yükle" denmeden gitmez, kartsız dosya gönderilmez', async () => {
    await ac();
    sec(dosya('ORN-10_B.pdf'), dosya('ORN-20.step'), dosya('baska.pdf'), dosya('parca.sldprt'));
    expect(await screen.findByText('2 dosya hazır, 1 dosya kart bekliyor.')).toBeTruthy();
    expect(screen.getByText('Yalnız PDF, STEP ve IGES eklenir. Alınmayan 1 dosya: parca.sldprt.')).toBeTruthy();
    expect(satir('ORN-10_B.pdf').getByText('ORN-10 · Rev B')).toBeTruthy();
    expect(satir('baska.pdf').getByText('Adından kart bulunamadı')).toBeTruthy();
    expect(gidenler()).toEqual([]);
    yukle(2);
    expect(await screen.findByText('1 dosya kart bekliyor, 2 dosya gitti.')).toBeTruthy();
    expect(gidenler()).toEqual([
      { no: 101, ad: 'ORN-10_B.pdf', tur: 'teknik-resim', resimNo: 'ORN-10', antetRev: 'B', acilis: true }, { no: 102, ad: 'ORN-20.step', tur: '3b-model', resimNo: 'ORN-20', antetRev: 'A', acilis: true },
    ]);
  });

  test('5817: IGES de 3B model olarak kartına gider', async () => {
    await ac();
    expect(screen.getByLabelText<HTMLInputElement>('PDF, STEP ve IGES dosyalarını seç').accept).toBe('.pdf,.step,.stp,.iges,.igs');
    sec(dosya('ORN-10_B.igs'), dosya('ORN-20.IGES'));
    yukle(2);
    expect(await screen.findByText('2 dosya gitti.')).toBeTruthy();
    expect(gidenler()).toMatchObject([{ no: 101, ad: 'ORN-10_B.igs', tur: '3b-model' }, { no: 102, ad: 'ORN-20.IGES', tur: '3b-model' }]);
  });

  test('5824: aynı kartın IGES\'i önce seçilse de STEP önce gider', async () => {
    await ac();
    sec(dosya('ORN-10_B.igs'), dosya('ORN-10_B.step'));
    fireEvent.click(satir('ORN-10_B.step').getByRole('button', { name: 'ORN-KOD-1 kartına bağla' }));
    yukle(2);
    expect(await screen.findByText('2 dosya gitti.')).toBeTruthy();
    expect(gidenler()).toMatchObject([{ no: 101, ad: 'ORN-10_B.step' }, { no: 101, ad: 'ORN-10_B.igs' }]);
  });

  test('revizyonu farklı dosya önerilen karta bağlanınca dosyadaki revizyonla gider; elle değiştirilebilir', async () => {
    await ac();
    sec(dosya('ORN-10 Rev C.pdf'), dosya('ORN-20 Rev D.pdf'));
    for (const [ad, kod] of [['ORN-10 Rev C.pdf', 'ORN-KOD-1'], ['ORN-20 Rev D.pdf', 'ORN-KOD-2']]) fireEvent.click(satir(ad!).getByRole('button', { name: `${kod!} kartına bağla` }));
    expect(satir('ORN-20 Rev D.pdf').getByRole('button', { name: /kartı/ })).toBe(document.activeElement);
    expect(satir('ORN-10 Rev C.pdf').getByText('ORN-10 · Rev C')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-20 Rev D.pdf resim no ve revizyonunu düzenle' }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Revizyon/ }), { target: { value: 'A' } });
    expect(document.activeElement).toBe(satir('ORN-20 Rev D.pdf').getByRole('textbox', { name: /^Teknik resim no/ }));
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'ORN-20 Rev D.pdf resim no ve revizyonunu düzenle' }));
    expect(satir('ORN-20 Rev D.pdf').getByText('ORN-20 · Rev A')).toBeTruthy();
    yukle(2);
    await waitFor(() => { expect(gidenler().map((x) => [x.no, x.antetRev])).toEqual([[101, 'C'], [102, 'A']]); });
  });

  test('ortadaki dosya reddedilince ötekiler gider; yeniden denemede yalnız düşen gider', async () => {
    sahne.engel = (ad) => { if (ad === 'ORN-20.pdf') throw new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'Dosya okunamadı.' }); };
    await ac();
    sec(dosya('ORN-10.pdf'), dosya('ORN-20.pdf'), dosya('ORN-30.pdf'));
    yukle(3);
    expect(await screen.findByText('1 dosya gönderilemedi, 2 dosya gitti.')).toBeTruthy();
    expect(satir('ORN-20.pdf').getByText('Dosya okunamadı.')).toBeTruthy();
    sahne.engel = null;
    yukle(1);
    expect(await screen.findByText('3 dosya gitti.')).toBeTruthy();
    expect(gidenler().map((x) => x.ad)).toEqual(['ORN-10.pdf', 'ORN-30.pdf', 'ORN-20.pdf']);
  });

  test('cevabı kaybolan dosya kartta duruyorsa ikinci kez gitmez; onaylı karta giden dosya açılış sayılmaz', async () => {
    sahne.belgeler.set(101, [{ id: 9, tur: 'teknik-resim', revizyonlar: [{ id: 4, durum: 'yayinda', ozet: await sha256(new TextEncoder().encode('ayni')) }] }]);
    await ac();
    sec(dosya('ORN-10.pdf', 'ayni'), dosya('ORN-30.step'));
    expect(await satir('ORN-10.pdf').findByText('Kartta zaten bir teknik resim var; dosya farklıysa ikinci belge olur.')).toBeTruthy();
    expect(satir('ORN-30.step').queryByText(/zaten bir/)).toBeNull();
    yukle(2);
    expect(await screen.findByText('2 dosya gitti.')).toBeTruthy();
    expect(satir('ORN-10.pdf').getByText('Bu dosya kartta zaten vardı.')).toBeTruthy();
    expect(gidenler().map((x) => [x.no, x.acilis])).toEqual([[103, false]]);
  });

  test('açılış işareti taslak kartın yalnız o türdeki ilk dosyasına konur', async () => {
    sahne.belgeler.set(101, [{ id: 9, tur: '3b-model', revizyonlar: [{ id: 4, durum: 'taslak', ozet: 'baska' }] }]);
    await ac();
    sec(dosya('ORN-10.pdf'), dosya('ORN-10.step'));
    yukle(2);
    await waitFor(() => { expect(gidenler().map((x) => [x.tur, x.acilis])).toEqual([['teknik-resim', true], ['3b-model', false]]); });
  });

  test('aynı içerik öteki türde ise yine gider; yürürlükten kalkmış olanı rozet söyler', async () => {
    const ozet = await sha256(new TextEncoder().encode('ayni'));
    sahne.belgeler.set(101, [{ id: 9, tur: '3b-model', revizyonlar: [{ id: 4, durum: 'yayinda', ozet }] }]);
    sahne.belgeler.set(102, [{ id: 8, tur: 'teknik-resim', revizyonlar: [{ id: 3, durum: 'eski', ozet }] }]);
    await ac();
    sec(dosya('ORN-10.pdf', 'ayni'), dosya('ORN-20.pdf', 'ayni'));
    yukle(2);
    expect(await screen.findByText('2 dosya gitti.')).toBeTruthy();
    expect(satir('ORN-20.pdf').getByText('Yürürlükte değil')).toBeTruthy();
    expect(gidenler().map((x) => x.no)).toEqual([101]);
  });

  test('bağlantı üst üste iki kez koparsa sıra durur; arada giden dosya sayacı sıfırlar', async () => {
    const kopan = new Set(['ORN-10.pdf', 'ORN-20.pdf', 'ORN-20.step']);
    sahne.engel = (ad) => { if (kopan.has(ad)) throw new TypeError('ağ'); };
    await ac();
    sec(dosya('ORN-10.pdf'), dosya('ORN-10.step'), dosya('ORN-20.pdf'), dosya('ORN-20.step'), dosya('ORN-30.pdf'));
    yukle(5);
    expect(await screen.findByText(/Kalan dosyalar gönderilmedi\.$/)).toBeTruthy();
    expect(gidenler().map((x) => x.ad)).toEqual(['ORN-10.step']);
    expect(satir('ORN-20.step').getByText('Gönderilemedi')).toBeTruthy();
    expect(satir('ORN-30.pdf').getByText('Bekliyor')).toBeTruthy();
  });

  test('sunucunun onay istediği dosya karttan eklenir', async () => {
    sahne.engel = () => { throw new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'Resim zaten yayında.' }); };
    await ac();
    sec(dosya('ORN-10.pdf'));
    yukle(1);
    expect(await screen.findByText('Resim zaten yayında. Bu dosyayı kartın kendi sayfasından ekle.')).toBeTruthy();
  });

  test('yetki ya da oturum sorunu sırayı durdurur', async () => {
    sahne.engel = () => { throw new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkin yok.' }); };
    await ac();
    sec(dosya('ORN-10.pdf'), dosya('ORN-20.pdf'));
    yukle(2);
    expect(await screen.findByText('Bu işlem için yetkin yok. Kalan dosyalar gönderilmedi.')).toBeTruthy();
    expect(satir('ORN-20.pdf').getByText('Bekliyor')).toBeTruthy();
  });

  test('Durdur süren dosyayı bitirir, sonrakini göndermez; sürerken kapatma sorar', async () => {
    let birak: () => void = () => {};
    sahne.engel = () => new Promise((r) => { birak = r; });
    await ac();
    sec(dosya('ORN-10.pdf'), dosya('ORN-20.pdf'));
    yukle(2);
    fireEvent.click(await screen.findByRole('button', { name: 'Durdur' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Durduruluyor' }).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(screen.getByRole('alert').textContent).toContain('Yükleme sürüyor.');
    expect(kapat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Kalsın' }));
    await waitFor(() => { birak(); expect(gidenler().map((x) => x.ad)).toEqual(['ORN-10.pdf']); });
    expect(await screen.findByText('Durduruldu. Kalan dosyalar gönderilmedi.')).toBeTruthy();
  });

  test('kartların bugünkü hâli okunamazsa eşleme yapılmaz', async () => {
    let bozuk = true;
    const okuma = () => (bozuk ? Promise.reject(new Error('yok')) : Promise.resolve([]));
    const p = ac(okuma);
    expect(await screen.findByText('Kartların bugünkü hâli okunamadı.')).toBeTruthy();
    expect(screen.queryByLabelText('PDF, STEP ve IGES dosyalarını seç')).toBeNull();
    bozuk = false;
    fireEvent.click(screen.getByRole('button', { name: /dene|yenile/i }));
    await p;
  });
});
