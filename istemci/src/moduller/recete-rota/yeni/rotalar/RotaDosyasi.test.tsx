import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { sablonYaz } from '../../../../ortak/excel/kitap.ts';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type { RrDurumu } from '../veri.ts';
import { ADIM_SAYFASI, rotaDosyasiTanimi } from './rotaDosyasi.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 5089: Excel'den ürün rotası. Veriler uydurmadır; dosya exceljs ile gerçekten yazılır.
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });
const BEKLE = { timeout: 4000 };
interface Govde { adimlar: { opNo: number | null; ad: string; kaynak: unknown; hazirlikDk: number | null; ayarDk: number | null; islemSuresiDk: number | null; bagimlilik: string }[] }
type Adimlar = ReturnType<typeof adimOrnegi>[];

const kur = (kendi: Adimlar, kisi = YONETICI, durumu: 'yururlukte' | 'onay' = 'yururlukte') => {
  const kayitlar: Govde[] = [];
  let taslak: Adimlar | null = null;
  sunucuKur(kisi, {
    durum: () => json(200, rotaDurumu([...(kendi.length ? [revizyonOrnegi('71', 'A', durumu, 3, kendi)] : []), ...(taslak ? [revizyonOrnegi('72', 'B', 'taslak', 1, taslak)] : [])])),
    yazmalar: {
      'GET /rota/sablonlar': () => json(200, { sablonlar: [] }),
      'POST /rota/urunler/11/taslak-ac': () => { taslak = kendi; return json(200, { id: 72, durum: 'taslak', surum: 1 }); },
      'POST /rota/revizyonlar/72/kaydet': (g) => { kayitlar.push(g as Govde); return json(200, { id: 72, durum: 'taslak', surum: 1 + kayitlar.length }); },
    },
  });
  return kayitlar;
};
const dosya = async (satirlar: Record<string, ExcelJS.CellValue>[]) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await sablonYaz(rotaDosyasiTanimi(rotaDurumu([]) as unknown as RrDurumu, [], '11')));
  const ws = wb.getWorksheet(ADIM_SAYFASI)!;
  const b = (ws.getRow(1).values as unknown[]).map((x) => (typeof x === 'string' ? x.replace(' *', '') : ''));
  satirlar.forEach((r, i) => { for (const [k, v] of Object.entries(r)) ws.getCell(i + 2, b.indexOf(k)).value = v; });
  return new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'deneme.xlsx');
};
const bolgeAc = async () => { rrAc('/recete-rota/schema?urun=11'); return screen.findByRole('region', { name: 'Ürün ve rotalar' }); };
const yukle = (f: File) => { fireEvent.change(screen.getByLabelText('Excel dosyası'), { target: { files: [f] } }); };
const MADDE = "Bu rotayı Excel'den yükle ya da indir";
const bosPencere = async () => {
  const b = await bolgeAc();
  fireEvent.click(await within(b).findByRole('button', { name: "Excel'den yükle" }, BEKLE));
  return screen.findByRole('dialog', { name: 'Excel ile rota' });
};
const doluPencere = async () => {
  const b = await bolgeAc();
  fireEvent.click(await within(b).findByRole('button', { name: 'Rota işlemleri' }, BEKLE));
  fireEvent.click(screen.getByRole('menuitem', { name: MADDE }));
  return screen.findByRole('dialog', { name: 'Excel ile rota' });
};
const IKI = [{ Operasyon: 'TOR', 'Adım adı': 'Kaba', 'Hazırlık (dk)': 10, 'Ayar (dk)': 20, 'İşlem (dk)': 4.5, 'Değişim (dk)': 0.5 }, { Operasyon: 'TOR', 'Adım adı': 'İnce', 'Bağımlılık': 'Bağımsız' }];

describe('5089 boş rotaya dosyadan başlama', () => {
  it.each([[true, 1], [false, 0]])('malzeme listesi kesilmişse (%s) pencere bunu yazar', async (kesildi, sayi) => {
    sunucuKur(YONETICI, { durum: () => json(200, { ...rotaDurumu([]), malzemeKesildi: kesildi }), yazmalar: { 'GET /rota/sablonlar': () => json(200, { sablonlar: [] }) } });
    expect(within(await bosPencere()).queryAllByText(/Malzeme listesi eksik/)).toHaveLength(sayi);
  });

  it('önizleme yazılan her değeri adıyla, katalogdan dolanı ayrı gösterir; onaylayınca bir kez yazılır', async () => {
    const kayitlar = kur([]);
    const p = await bosPencere();
    // Boş rotada indirilecek dolu dosya yoktur.
    expect(within(p).queryByRole('button', { name: /dolu indir/ })).toBeNull();
    yukle(await dosya(IKI));
    const l = await within(p).findByRole('list', { name: 'Dosyadaki adımlar' }, BEKLE);
    const [bir, iki] = within(l).getAllByRole('listitem').map((x) => x.textContent.replace(/\u00a0/g, ' '));
    expect(bir).toContain('hazırlık 10 dkayar 20 dkişlem 4,5 dkdeğişim 0,5 dk');
    expect(bir).toContain('TZ1 Torna 1 katalogdan');
    expect(iki).toContain('ayar 30 dk katalogdanişlem 5 dk katalogdan');
    expect(iki).toContain('bağımsız');
    expect(iki).not.toContain('hazırlık');
    await sessiz(900);
    expect(kayitlar).toHaveLength(0);
    const d = within(p).getByRole('button', { name: '2 adımla başla' });
    fireEvent.click(d); fireEvent.click(d);
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    await sessiz(900);
    expect(kayitlar).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Excel ile rota' })).toBeNull();
    expect(kayitlar[0]!.adimlar.map((x) => [x.ad, x.kaynak, x.hazirlikDk, x.ayarDk, x.islemSuresiDk, x.bagimlilik])).toEqual([
      ['Kaba', { tur: 'istasyon', id: 31 }, 10, 20, 4.5, 'bekleyen'], ['İnce', { tur: 'istasyon', id: 31 }, 0, 30, 5, 'bagimsiz']]);
  }, 20000);

  it('hatalı dosyada satır numarası ve değer yazar, uygulama düğmesi yoktur; doğru dosya yeniden seçilir', async () => {
    const kayitlar = kur([]);
    const p = await bosPencere();
    yukle(await dosya([IKI[0]!, { Operasyon: 'YOK9' }]));
    const h = await within(p).findByRole('list', { name: 'Dosyadaki hatalar' }, BEKLE);
    expect(h.textContent).toBe('Rota adımları, 3. satır Operasyon: "YOK9" listede yok; listeden seçin.');
    expect(within(p).getByRole('alert').textContent).toContain('1 hata var, hiçbir adım alınmadı');
    expect(within(p).queryByRole('button', { name: /adımla başla/ })).toBeNull();
    yukle(await dosya([IKI[0]!]));
    expect(await within(p).findByRole('button', { name: '1 adımla başla' }, BEKLE)).toBeTruthy();
    expect(within(p).queryByRole('list', { name: 'Dosyadaki hatalar' })).toBeNull();
    expect(kayitlar).toHaveLength(0);
  }, 20000);

  it('başka sayfanın dosyası ve .xls reddedilir', async () => {
    kur([]);
    const p = await bosPencere();
    const t = rotaDosyasiTanimi(rotaDurumu([]) as unknown as RrDurumu);
    yukle(new File([await sablonYaz({ ...t, ad: 'baska' })], 'baska.xlsx'));
    expect((await within(p).findByRole('alert', undefined, BEKLE)).textContent).toContain('Bu dosya "Rota" şablonu değil');
    yukle(new File(['x'], 'eski.xls'));
    await waitFor(() => { expect(within(p).getByRole('alert').textContent).toContain('Yalnız .xlsx dosyası yüklenir'); }, BEKLE);
  });
});

describe('5089 dolu rotaya dosyadan ekleme', () => {
  it('sona eklenir, tek Geri al ile döner', async () => {
    const kayitlar = kur([adimOrnegi()]);
    const p = await doluPencere();
    expect(within(p).getByRole('button', { name: /Bu rotayla dolu indir \(1 adım\)/ })).toBeTruthy();
    yukle(await dosya(IKI));
    fireEvent.click(await within(p).findByRole('button', { name: '2 adımı ekle' }, BEKLE));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(kayitlar[0]!.adimlar.map((x) => [x.opNo, x.ad])).toEqual([[10, 'Tornalama'], [null, 'Kaba'], [null, 'İnce']]);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Yatay hat' }), { key: 'z', ctrlKey: true });
    await sessiz(100);
    expect(screen.queryByRole('button', { name: 'OP 20 Tornalama' })).toBeNull();
  }, 20000);

  it('"yerine" seçilince silinecek dal ve bilgiler yazar; var olan OP numarası yeni adıma geçmez', async () => {
    const kayitlar = kur([adimOrnegi({ dal: 'A', ins: [] }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, birlesen: ['A'], split: 'bol', ins: [] })]);
    const p = await doluPencere();
    expect(within(p).queryByRole('button', { name: /dolu indir/ })).toBeNull();
    expect(within(p).getByText('Dallı rota dolu indirilmez; dallar dosyada taşınmaz.')).toBeTruthy();
    yukle(await dosya([IKI[0]!]));
    fireEvent.click(await within(p).findByRole('radio', { name: 'Var olan adımların yerine' }, BEKLE));
    expect(within(p).getByRole('status').textContent).toBe('Var olan 2 adım silinir; Geri al ile döner. Dosyada olmadığı için birlikte silinecek: dallar, makine kullanımı. '
      + 'Silinen adımların talimat, şartname ve ekipmanı yeni adımlara geçmez.');
    fireEvent.click(within(p).getByRole('button', { name: '1 adımla değiştir' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(kayitlar[0]!.adimlar.map((x) => [x.opNo, x.ad])).toEqual([[null, 'Kaba']]);
  }, 20000);

  it('yalnız okuyanda ve onay bekleyen rotada yükleme yoktur', async () => {
    kur([adimOrnegi()], OKUYAN);
    let b = await bolgeAc();
    fireEvent.click(await within(b).findByRole('button', { name: 'Rota işlemleri' }, BEKLE));
    expect(screen.queryByRole('menuitem', { name: MADDE })).toBeNull();
    cleanup();
    kur([], OKUYAN);
    b = await bolgeAc();
    await within(b).findByText('Rota yok.', undefined, BEKLE);
    expect(within(b).queryByRole('button', { name: "Excel'den yükle" })).toBeNull();
    cleanup();
    kur([adimOrnegi()], YONETICI, 'onay');
    b = await bolgeAc();
    fireEvent.click(await within(b).findByRole('button', { name: 'Rota işlemleri' }, BEKLE));
    expect(screen.queryByRole('menuitem', { name: MADDE })).toBeNull();
  }, 20000);
});
