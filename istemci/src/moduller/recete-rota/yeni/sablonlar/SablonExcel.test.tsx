import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Sablon, SablonAdimDegeri } from '#paylasilan/sozlesme/rota.ts';
import { sablonYaz } from '../../../../ortak/excel/kitap.ts';
import { json, OKUYAN, ornekDurum, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type { RrDurumu } from '../veri.ts';
import { ADIM_SAYFASI, MALZEME_SAYFASI, rotaDosyasiTanimi } from '../rotalar/rotaDosyasi.ts';

// 5089: şablonun Excel dosyası. Veriler uydurmadır; dosyalar exceljs ile gerçekten yazılır ve okunur.
const BEKLE = { timeout: 4000 };
let inen: Blob[] = [];
beforeEach(() => {
  inen = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { inen.push(b); return 'blob:x'; }, revokeObjectURL: () => undefined }));
});
afterEach(async () => { cleanup(); await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); }); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const BOS: SablonAdimDegeri = {
  istasyonId: null, makineId: null, fason: false, fasonFirmaId: null, terminGun: null, hazirlikDk: null, ayarDk: null, islemSuresiDk: null,
  degisimSuresiDk: null, beklemeDk: null, bagimlilik: null, devirAdedi: null, firePayiYuzde: null, cevrimdeParca: null,
};
const TIP = { id: 21, kod: 'TOR', ad: 'Tornalama', aktif: true };
const DEGERLER: (SablonAdimDegeri | null)[] = [
  { ...BOS, istasyonId: 31, hazirlikDk: 10, ayarDk: 20, islemSuresiDk: 1.25, degisimSuresiDk: 0.5, beklemeDk: 30, bagimlilik: 'akisli', devirAdedi: 5, firePayiYuzde: 2.5, cevrimdeParca: 4 },
  { ...BOS, makineId: 51 }, null, { ...BOS, fason: true, fasonFirmaId: 71, terminGun: 7 },
];
const SABLON: Sablon = {
  id: 3, ad: 'Mil hattı', varsayilan: false, surum: 4, aciklama: null, oneriSozcukleri: [], aktif: true, kullanim: { revizyon: 0, son: null },
  adimlar: DEGERLER.map((deger, i) => ({ sira: i + 1, operasyonTipi: TIP, ad: `Adım ${String(i + 1)}`, deger })),
};
const durum = () => ({ ...ornekDurum(), fasonFirms: [{ id: '71', code: 'FF-1', name: 'Örnek fason' }] }) as ReturnType<typeof ornekDurum>;
const kur = (kisi = YONETICI) => sunucuKur(kisi, {
  durum: durum(),
  yazmalar: {
    'GET /rota/sablonlar': () => json(200, { sablonlar: [SABLON] }),
    'POST /rota/sablonlar/ekle': () => json(200, { sablon: { ...SABLON, id: 9, ad: 'Yeni' } }), 'POST /rota/sablonlar/3/kaydet': () => json(200, { sablon: { ...SABLON, surum: 5 } }),
  },
});
type Satir = { oncekiSira: number | null; deger: SablonAdimDegeri | null; ad: string };
const giden = (ist: ReturnType<typeof kur>, son: string) => ist.filter((x) => x.yontem === 'POST' && x.yol.endsWith(son)).map((x) => (x.govde as { adimlar: Satir[] }).adimlar);
const dosya = async (satirlar: Record<string, ExcelJS.CellValue>[], malzeme = false) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await sablonYaz(rotaDosyasiTanimi(durum() as unknown as RrDurumu)));
  const ws = wb.getWorksheet(ADIM_SAYFASI)!;
  const b = (ws.getRow(1).values as unknown[]).map((x) => (typeof x === 'string' ? x.replace(' *', '') : ''));
  satirlar.forEach((r, i) => { for (const [k, v] of Object.entries(r)) ws.getCell(i + 2, b.indexOf(k)).value = v; });
  if (malzeme) wb.getWorksheet(MALZEME_SAYFASI)!.getRow(2).values = [1, 'MM-0001', 2];
  return new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'sablon.xlsx');
};
const yukle = (f: File) => { fireEvent.change(screen.getByLabelText('Excel dosyası'), { target: { files: [f] } }); };
const panelAc = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Düzenle: Mil hattı' }, BEKLE));
  return screen.findByRole('region', { name: 'Mil hattı şablonunu düzenle' }, BEKLE);
};

describe('5089: Rota şablonları ve Excel', () => {
  it('dosyadan yeni şablon: malzeme sayfası alınmaz ve yazar; katalogdan dolan alan boş kaydedilir', async () => {
    const ist = kur();
    rrAc('/recete-rota/rota-sablonlari');
    fireEvent.click(await screen.findByRole('button', { name: "Excel'den şablon" }, BEKLE));
    const p = await screen.findByRole('dialog', { name: 'Excel ile şablon' });
    yukle(await dosya([{ Operasyon: 'TOR', 'Adım adı': 'Kaba', 'İşlem (dk)': 4.5 }, { Operasyon: 'TOR', Fason: 'Evet', 'Fason termin (gün)': 3 }], true));
    expect(await within(p).findByText('Giren malzemeler alınmadı; şablon malzeme taşımaz.', undefined, BEKLE)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: '2 adımı şablona al' }));
    const panel = await screen.findByRole('region', { name: 'Yeni şablon' }, BEKLE);
    expect(giden(ist, '/ekle')).toHaveLength(0);
    fireEvent.change(within(panel).getByLabelText('Ad'), { target: { value: 'Yeni' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(giden(ist, '/ekle')).toHaveLength(1); }, BEKLE);
    expect(giden(ist, '/ekle')[0]).toEqual([
      { operasyonTipiId: 21, ad: 'Kaba', oncekiSira: null, deger: { ...BOS, islemSuresiDk: 4.5 } }, { operasyonTipiId: 21, ad: 'Tornalama', oncekiSira: null, deger: { ...BOS, fason: true, terminGun: 3 } }]);
  }, 20000);

  it('dolu inen şablon değişmeden yüklenip kaydedilince değerler aynıdır; Kaydet\'e basılmadan yazılmaz', async () => {
    const ist = kur();
    rrAc('/recete-rota/rota-sablonlari');
    const panel = await panelAc();
    fireEvent.click(within(panel).getByRole('button', { name: "Excel'e indir ya da yükle" }));
    const p = await screen.findByRole('dialog', { name: 'Excel ile şablon' });
    fireEvent.click(within(p).getByRole('button', { name: /Bu şablonla dolu indir \(4 adım\)/ }));
    await waitFor(() => { expect(inen).toHaveLength(1); }, BEKLE);
    yukle(new File([inen[0]!], 'rota.xlsx'));
    fireEvent.click(await within(p).findByRole('button', { name: '4 adımla değiştir' }, BEKLE));
    expect(giden(ist, '/kaydet')).toHaveLength(0);
    fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(giden(ist, '/kaydet')).toHaveLength(1); }, BEKLE);
    const g = giden(ist, '/kaydet')[0]!;
    expect(g.map((x) => x.deger)).toEqual(DEGERLER.map((x) => x ?? BOS));
    expect(g.map((x) => x.oncekiSira)).toEqual([null, null, null, null]);
  }, 20000);

  it('elle sıra değişince değer adımıyla gider; Çoğalt değerleri de kopyalar', async () => {
    const ist = kur();
    rrAc('/recete-rota/rota-sablonlari');
    const panel = await panelAc();
    fireEvent.click(within(panel).getByRole('button', { name: 'Adım 2 sola' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(giden(ist, '/kaydet')).toHaveLength(1); }, BEKLE);
    expect(giden(ist, '/kaydet')[0]!.map((x) => [x.oncekiSira, x.deger])).toEqual([[2, DEGERLER[1]], [1, DEGERLER[0]], [3, null], [4, DEGERLER[3]]]);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Mil hattı şablonunu düzenle' }, BEKLE)).getByRole('button', { name: 'Çoğalt' }));
    await waitFor(() => { expect(giden(ist, '/ekle')).toHaveLength(1); }, BEKLE);
    expect(giden(ist, '/ekle')[0]!.map((x) => x.oncekiSira)).toEqual([null, null, null, null]);
    expect(giden(ist, '/ekle')[0]!.filter((x) => x.deger !== null)).toHaveLength(3);
  }, 20000);

  it('kullanımdan kalkmış istasyon ve firma kartta ve düzenleme panelinde nedeniyle yazar', async () => {
    const d = durum();
    sunucuKur(YONETICI, {
      durum: { ...d, fasonFirms: [], stations: (d.stations ?? []).filter((x) => x.id !== '31') } as ReturnType<typeof ornekDurum>,
      yazmalar: { 'GET /rota/sablonlar': () => json(200, { sablonlar: [SABLON] }) },
    });
    rrAc('/recete-rota/rota-sablonlari');
    const liste = await screen.findByRole('list', { name: 'Rota şablonları' }, BEKLE);
    const panel = await panelAc();
    for (const yer of [liste, panel]) {
      expect(yer.textContent).toContain('istasyon kapalı');
      expect(yer.textContent).toContain('fason: firma kullanımda değil');
      expect(yer.textContent).not.toContain('firma seçilmedi');
    }
  }, 20000);

  it('kart şablonun kendi değerlerini gösterir; yazma yetkisi olmayanda Excel yoktur', async () => {
    kur(OKUYAN);
    rrAc('/recete-rota/rota-sablonlari');
    const liste = await screen.findByRole('list', { name: 'Rota şablonları' }, BEKLE);
    const metin = liste.textContent.replace(/\u00a0/g, ' ');
    expect(metin).toContain('hazırlık 10 dk · ayar 20 dk · işlem 1,25 dk · değişim 0,5 dk');
    expect(metin).toContain('fason: ');
    expect(screen.queryByRole('button', { name: /Excel/ })).toBeNull();
  });
});
