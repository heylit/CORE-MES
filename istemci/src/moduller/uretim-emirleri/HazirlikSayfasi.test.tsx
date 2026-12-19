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
const grupBasliklari = () => [...document.querySelectorAll('.tc-hl-grup th')].map((h) => h.querySelector('b')?.textContent ?? h.querySelector('a')?.textContent);

describe('4627 Hazırlık sayfası', () => {
  it('açılış Liste sekmesi, emre göre; sekmeler Liste ve Şablon', async () => {
    kur();
    await screen.findByRole('table', { name: 'Hazırlık listesi' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Liste', 'Şablon']);
    expect(screen.getByRole('tab', { name: 'Liste' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Emre göre' }).getAttribute('aria-pressed')).toBe('true');
    expect(grupBasliklari()).toEqual(['UE-ORN-1', 'UE-ORN-2']);
  });

  it('Operasyona göre: adımlar türle gruplu, satır emir noyu taşır; grup başlığında adım ve emir sayısı', async () => {
    kur();
    await screen.findByRole('table', { name: 'Hazırlık listesi' });
    fireEvent.click(screen.getByRole('button', { name: 'Operasyona göre' }));
    expect(await screen.findByText('ORN torna')).toBeTruthy();
    expect(grupBasliklari()).toEqual(['ORN torna', 'ORN freze']);
    const torna = screen.getByText('ORN torna').closest('th') as HTMLElement;
    expect(torna.textContent).toContain('2 adım · 2 emir');
    // Eksikli grup kaç adımda eksik olduğunu, eksiksiz grup "Hepsi hazır" der.
    expect(torna.textContent).toContain('2 adımda eksik');
    expect(torna.textContent).not.toContain('Hepsi hazır');
    const freze = screen.getByText('ORN freze').closest('th') as HTMLElement;
    expect(freze.textContent).toContain('Hepsi hazır');
    expect(freze.textContent).not.toContain('eksik');
    expect(screen.getAllByRole('rowheader').filter((h) => h.getAttribute('scope') === 'row').map((h) => h.querySelector('a')?.textContent)).toEqual(['UE-ORN-1', 'UE-ORN-2', 'UE-ORN-1']);
  });

  it('grup başlığındaki Şablon düğmesi Şablon sekmesini o türün adıyla süzülü açar', async () => {
    kur(`${ADRES}?gore=operasyon`);
    const freze = (await screen.findByText('ORN freze')).closest('th') as HTMLElement;
    fireEvent.click(within(freze).getByRole('button', { name: 'Şablon' }));
    expect((await screen.findByRole('searchbox', { name: 'Ara' }) as HTMLInputElement).value).toBe('ORN freze');
    expect(screen.getByRole('tab', { name: 'Şablon' }).getAttribute('aria-selected')).toBe('true');
  });

  it("Şablon sekmesinde şablondan ayrılan OP'ler listelenir, ilk ayrılan emrin emre özel farkı açılır", async () => {
    const istekler = kur(`${ADRES}?sekme=sablon`);
    const liste = await screen.findByRole('list', { name: "Şablondan ayrılan OP'ler" });
    expect(within(liste).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['UE-ORN-1ORN ürün 1OP 20 Frezeleme: 2 fark']);
    expect(await screen.findByText('Bu emirde şablondan farklar')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/adimli-emirler/1/hazirlik-sablonu-ozel')).toBe(true);
  });

  it("ayrılan OP yoksa Şablon sekmesi bunu söyler, liste çizilmez", async () => {
    const tek = { ...MATRIS, emirler: [emir(2, 'UE-ORN-2', [adim(21, 10, 'Tornalama', 7)])] };
    kur(`${ADRES}?sekme=sablon`, tek);
    expect(await screen.findByText("Bütün açık OP'ler şablonu aynen izliyor.")).toBeTruthy();
    expect(screen.queryByRole('list', { name: "Şablondan ayrılan OP'ler" })).toBeNull();
  });
});
