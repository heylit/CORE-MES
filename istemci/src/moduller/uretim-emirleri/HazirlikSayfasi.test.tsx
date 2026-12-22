import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { AdimMatrisiCevabi, HazirlikMaddeleriCevabi, HazirlikSablonuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { HazirlikSayfasi } from './HazirlikSayfasi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4627: Hazırlık listesi ve şablonu tek sayfada. Adlar uydurmadır (ORN).
type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
const adim = (isEmriId: number, opNo: number, ad: string, operasyonTipiId: number | null, sablondanFark = 0, hal: 'eksik' | 'tamam' = 'eksik'): Adim =>
  ({ isEmriId, opNo, ad, operasyonTipiId, durum: 'bekliyor', hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu: 'baslayabilir', elle: null, sablondanFark,
    maddeler: [{ madde: 'cnc', hal, ham: hal, elle: null }] });
const emir = (emirId: number, emirNo: string, adimlar: Adim[]): Emir =>
  ({ emirId, emirNo, urun: { kod: `ORN-U${String(emirId)}`, ad: `ORN ürün ${String(emirId)}` }, durum: 'planli', teslim: null, adimlar });
const MATRIS: AdimMatrisiCevabi = {
  yazabilir: false,
  emirler: [emir(1, 'UE-ORN-1', [adim(11, 10, 'Tornalama', 7), adim(12, 20, 'Frezeleme', 9, 2, 'tamam')]), emir(2, 'UE-ORN-2', [adim(21, 10, 'Tornalama', 7)])],
};
const tur = (operasyonTipiId: number | null, ad: string): HazirlikSablonuCevabi['turler'][number] =>
  ({ operasyonTipiId, grup: null, ad, surum: null, kisiAdi: null, an: null, gerekce: null, satirlar: [], oneri: null });
const SABLON: HazirlikSablonuCevabi = { yazar: false, durduranAcabilir: false, turler: [tur(null, 'Varsayılan (türü olmayan adım)'), tur(7, 'ORN torna'), tur(9, 'ORN freze')] };
const MADDELER: HazirlikMaddeleriCevabi = { maddeler: [{ kod: 'cnc', ad: 'CNC kurulumu', kisa: 'CNC', sira: 1, acik: true, sistem: true, durduran: true, sahip: 'ORN', isEmriDuzeyi: true, surum: 1 }], yazabilir: false } as HazirlikMaddeleriCevabi;
const ADRES = '/uretim-emirleri/hazirlik-listesi';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function kur(adres = ADRES, matris: AdimMatrisiCevabi = MATRIS) {
  const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
    'GET /adimli-emirler/adim-matrisi': () => json(200, matris),
    'GET /hazirlik-sablonu': () => json(200, SABLON),
    'GET /hazirlik-maddeleri': () => json(200, MADDELER),
    'GET /adimli-emirler/1/hazirlik-sablonu-ozel': () => json(200, { farklar: [] }),
  });
  ac([{ yol: ADRES, ekran: HazirlikSayfasi }], adres);
  return istekler;
}

describe('4627 Hazırlık sayfası', () => {
  it('sayfa listeyle açılır; Şablon düğmesi şablonu, Listeye dön listeyi getirir', async () => {
    kur();
    await screen.findByRole('table', { name: 'Hazırlık listesi' });
    fireEvent.click(screen.getByRole('button', { name: 'Şablon' }));
    expect(await screen.findByText("Emre ve OP'ye özel farklar")).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Hazırlık listesi' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Listeye dön' }));
    expect(await screen.findByRole('table', { name: 'Hazırlık listesi' })).toBeTruthy();
  });

  it('adresteki tür şablonu o türün adıyla süzülü açar', async () => {
    kur(`${ADRES}?sekme=sablon&tur=ORN%20freze`);
    expect((await screen.findByRole('searchbox', { name: 'Ara' }) as HTMLInputElement).value).toBe('ORN freze');
  });

  it("Şablonda şablondan ayrılan OP'ler listelenir, ilk ayrılan emrin emre özel farkı açılır", async () => {
    const istekler = kur(`${ADRES}?sekme=sablon`);
    const liste = await screen.findByRole('list', { name: "Şablondan ayrılan OP'ler" });
    expect(within(liste).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['UE-ORN-1ORN ürün 1OP 20 Frezeleme: 2 fark']);
    expect(await screen.findByText('Bu emirde şablondan farklar')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/adimli-emirler/1/hazirlik-sablonu-ozel')).toBe(true);
  });

  it("ayrılan OP yoksa şablon bunu söyler, liste çizilmez", async () => {
    const tek = { ...MATRIS, emirler: [emir(2, 'UE-ORN-2', [adim(21, 10, 'Tornalama', 7)])] };
    kur(`${ADRES}?sekme=sablon`, tek);
    expect(await screen.findByText("Bütün açık OP'ler şablonu aynen izliyor.")).toBeTruthy();
    expect(screen.queryByRole('list', { name: "Şablondan ayrılan OP'ler" })).toBeNull();
  });
});
