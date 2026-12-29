import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { kirliAdlar } from '../../../../ortak/rota/kaydedilmemis-is.ts';
import { acikDallar } from './kurallar.ts';
import { tabloAc, tabloHucresi, tabloSatiri } from './test-tablo.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 5561: yarım kalan dal hata gibi görünmez; malzemesiz ilk operasyon olmayan bir önceki operasyondan söz etmez. Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
const sonraki = (no: number, ek: Parameters<typeof adimOrnegi>[0] = {}) => adimOrnegi({ id: `o${String(no)}`, seq: no, opNo: no, ins: [], ...ek });
type Govde = { adimlar: { dal: string | null; birlesen: string[] }[] };
const kur = async (adimlar = [adimOrnegi(), sonraki(20), sonraki(30)], ek: Record<string, (g: unknown) => Response> = {}, durumu: 'taslak' | 'onay' = 'taslak') => {
  const k: { yazilan: Govde[] } = { yazilan: [] };
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', durumu, 4, adimlar)]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.yazilan.push(g as Govde); return json(200, { id: 72, durum: 'taslak', surum: 5 }); }, ...ek },
  });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hat')).not.toBeNull(); });
  return { k, bolge };
};
const adimSec = async (bolge: HTMLElement, op: number, sekme: RegExp) => {
  fireEvent.click(await within(bolge).findByRole('button', { name: `OP ${String(op)} Tornalama` }));
  const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
  const t = within(panel).getByRole('tab', { name: sekme });
  if (t.getAttribute('aria-selected') === 'false') fireEvent.click(t);
  return panel;
};
const gecikme = () => new Promise((r) => { setTimeout(r, 1200); });
const dalAc = async (bolge: HTMLElement) => {
  const panel = await adimSec(bolge, 20, /^Akış ve dal/);
  fireEvent.change(within(panel).getByLabelText('Bu adımın dalı'), { target: { value: 'A' } });
};

describe('5561: birleşeceği operasyon seçilmemiş dal', () => {
  it('hata göstermeden bekler, sunucuya gitmez; birleşme seçilince hepsi kendiliğinden kaydedilir', async () => {
    const { k, bolge } = await kur();
    await dalAc(bolge);
    expect(await within(bolge).findByText(/Dal A birleşeceği operasyonu bekliyor/)).toBeTruthy();
    expect(kirliAdlar()).toEqual(['Birleşeceği operasyon seçilmemiş dal']);
    await gecikme();
    expect(k.yazilan).toEqual([]);
    expect(within(bolge).queryByText(/kaydedilemedi/)).toBeNull();
    expect(bolge.querySelector('.tc-rr1-warnbox-hata')).toBeNull();
    const panel = await adimSec(bolge, 30, /^Akış ve dal/);
    fireEvent.click(within(panel).getByRole('button', { name: 'Kolları burada birleştir (Dal A)' }));
    await waitFor(() => { expect(k.yazilan.at(-1)?.adimlar.map((a) => [a.dal, a.birlesen.join('')])).toEqual([[null, ''], ['A', ''], [null, 'A']]); }, BEKLE);
    await waitFor(() => { expect(within(bolge).queryByText(/birleşeceği operasyonu bekliyor/)).toBeNull(); }, BEKLE);
    expect(kirliAdlar()).toEqual([]);
  }, 30000);

  it('onaya gönderilince gitmez ve dalı söyler; "Değişikliği bırak" kayıtlı rotaya döner', async () => {
    const { k, bolge } = await kur();
    await dalAc(bolge);
    await within(bolge).findByText(/Dal A birleşeceği operasyonu bekliyor/);
    fireEvent.click(within(bolge).getByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => { expect(screen.getByText(/Onaya gönderilmedi: Dal A birleşeceği operasyonu bekliyor/)).toBeTruthy(); }, BEKLE);
    expect(k.yazilan).toEqual([]);
    expect(within(bolge).queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Değişikliği bırak' }));
    await waitFor(() => { expect(within(bolge).queryByText('Birleşmiyor')).toBeNull(); }, BEKLE);
  }, 30000);

  it('başka eksik varsa kırmızı uyarı yalnız onu yazar, taslağın kaydedildiğini söylemez', async () => {
    const { bolge } = await kur([adimOrnegi({ ins: [] }), sonraki(20), sonraki(30)]);
    await dalAc(bolge);
    await within(bolge).findByText(/Dal A birleşeceği operasyonu bekliyor/);
    const kirmizi = bolge.querySelector('.tc-rr1-warnbox-hata')?.textContent ?? '';
    expect(kirmizi).toContain('giren (hammadde ya da yarı mamul) seçilmeli');
    expect(kirmizi).not.toMatch(/birleşmiyor|Taslak kaydedilir/);
  }, 30000);

  it('tabloda da hata değil bilgi yazar', async () => {
    const { bolge } = await kur();
    await dalAc(bolge);
    const tablo = await tabloAc(bolge);
    const not = await within(tablo).findByText(/Dal A birleşeceği operasyonu bekliyor/);
    expect(not.getAttribute('role')).toBe('status');
    await gecikme();
    expect(within(tablo).queryByText(/Kaydedilmedi/)).toBeNull();
  }, 30000);

  it('yalnız açıkta kalan dal bekler; bozuk dal kuralı beklemez', () => {
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' }), sonraki(30, { dal: 'B' }), sonraki(40)])).toEqual(['A', 'B']);
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' }), sonraki(30, { birlesen: ['A'] })])).toEqual([]);
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' })])).toEqual([]);
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' }), sonraki(30, { birlesen: ['A'] }), sonraki(40, { dal: 'A' }), sonraki(50)])).toEqual([]);
  });
});

describe('5561: malzemesiz operasyonun Malzeme sekmesi', () => {
  it('ilk operasyonda malzemenin buraya yazılacağını, sonrakinde önceki adımın çıktısını söyler', async () => {
    const { bolge } = await kur([adimOrnegi({ ins: [] }), sonraki(20), sonraki(30, { dep: 'bagimsiz' })]);
    let panel = await adimSec(bolge, 10, /^Malzeme/);
    expect(within(panel).getByText(/Bu ilk operasyon: işleyeceği ham madde/)).toBeTruthy();
    expect(within(panel).queryByText(/önceki adımın çıktısıyla/)).toBeNull();
    panel = await adimSec(bolge, 20, /^Malzeme/);
    expect(within(panel).getByText(/önceki adımın çıktısıyla devam eder/)).toBeTruthy();
    panel = await adimSec(bolge, 30, /^Malzeme/);
    expect(within(panel).getByText(/Bu operasyon öncekini beklemiyor: işleyeceği ham madde/)).toBeTruthy();
  }, 30000);
});

describe('5561: süresi yazılı, istasyonu boş operasyon', () => {
  it('kart ve süre şeridi süreyi değil istasyonu eksik sayar', async () => {
    const { bolge } = await kur([adimOrnegi(), sonraki(20, { stationId: null, machineId: null })]);
    const kart = await within(bolge).findByRole('button', { name: 'OP 20 Tornalama' });
    expect(kart.textContent).toContain('Süre bekliyor');
    expect(kart.textContent).not.toContain('Süre yok');
    const dilim = within(bolge).getByRole('option', { name: /^OP 20/ });
    expect(dilim.querySelector('small')?.textContent).toBe('istasyon yok');
    expect(within(bolge).getByText('1 adımın istasyonu yok')).toBeTruthy();
    expect(within(bolge).queryByText(/adımın süresi yok/)).toBeNull();
  }, 30000);
});

const ayar = (gun: number) => ({ 'GET /plan/motor-ayarlari': () => json(200, { guncel: { surumId: null, degerler: { fasonGun: gun }, yazan: null, zaman: null }, gecmis: [], taslak: null }) });
const fasonAdim = (ek: Parameters<typeof adimOrnegi>[0] = {}) => sonraki(20, { stationId: null, machineId: null, fason: true, fasonId: null, terminGun: null, proc: null, ...ek });

describe('5561: firması bilinmeyen fason', () => {
  it('kart ve şerit hata göstermez, planın saydığı günü yazar; dokununca kutusuna gider', async () => {
    const { k, bolge } = await kur([adimOrnegi(), fasonAdim()], ayar(9));
    const kart = await within(bolge).findByRole('button', { name: 'OP 20 Tornalama' });
    await waitFor(() => { expect(kart.textContent).toContain('9 gün (ayar)'); }, BEKLE);
    expect(kart.textContent).toContain('Firma sonra seçilir');
    expect(kart.querySelector('[data-eksik="firma"], [data-eksik="termin"]')).toBeNull();
    expect(within(bolge).getByRole('button', { name: /^Eksikler/ }).textContent).toBeTruthy();
    const dilim = within(bolge).getByRole('option', { name: /^OP 20/ });
    expect(dilim.querySelector('small')?.textContent).toBe('9 gün (ayar)');
    expect(dilim.hasAttribute('data-eksik')).toBe(false);
    expect(within(bolge).getByText('9 gün').parentElement?.textContent).toContain('dışarıda');
    fireEvent.click(within(kart).getByText('Firma sonra seçilir'));
    await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toBe('Fason firma'); }, BEKLE);
    fireEvent.click(within(kart).getByText('9 gün (ayar)'));
    await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toBe('Termin (gün)'); }, BEKLE);
    expect(within(bolge).getByText(/plan Motor ayarlarındaki fason süresini \(9 gün\) sayar/)).toBeTruthy();
    expect(k.yazilan).toEqual([]);
  }, 30000);

  it('ayarı okuma izni yoksa gün uydurulmaz; yazılı termin olduğu gibi durur', async () => {
    const { bolge } = await kur([adimOrnegi(), fasonAdim(), fasonAdim({ id: 'o30', seq: 30, opNo: 30, terminGun: 4 })], { 'GET /plan/motor-ayarlari': () => json(403, { kod: 'YETKISIZ', mesaj: 'Yetkiniz yok.' }) });
    const kart = await within(bolge).findByRole('button', { name: 'OP 20 Tornalama' });
    expect(kart.textContent).toContain('gün ayardan');
    expect(within(bolge).getByRole('button', { name: 'OP 30 Tornalama' }).textContent).toContain('4 gün');
    expect(within(bolge).getByRole('button', { name: 'OP 30 Tornalama' }).textContent).not.toContain('ayar');
  }, 30000);

  it('tabloda boş gün soluk yazar, değer sayılmaz ve eksik boyanmaz', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'rota-tablosu');
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'A', 'taslak', 4, [adimOrnegi(), fasonAdim()])]), yazmalar: ayar(9) });
    rrAc('/recete-rota/schema');
    const tablo = await screen.findByRole('grid', { name: 'Rota tablosu' }, BEKLE);
    const h = (s: string) => tabloHucresi(tablo, tabloSatiri(tablo, 'OP 20'), s);
    await waitFor(() => { expect(h('Gün').querySelector('.tc-ht-ornek')?.textContent).toBe('ayar 9'); }, BEKLE);
    expect(h('İstasyon / fason firma').textContent).toBe('Fason firma sonra');
    expect([h('Gün'), h('İstasyon / fason firma')].map((x) => x.outerHTML).join()).not.toMatch(/eksik/i);
  }, 30000);
});

describe('5561: hazırlık ve işlem kartta ayrı yazar', () => {
  it('ikisi adıyla okunur; dokunulan süre kendi kutusunu açar', async () => {
    const { bolge } = await kur([adimOrnegi({ setup: 12, proc: 3.5 }), sonraki(20, { proc: null })]);
    const kart = await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' });
    fireEvent.click(within(kart).getByText('Hazırlık 12 dk'));
    await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Hazırlık \/ /); }, BEKLE);
    fireEvent.click(within(kart).getByText('İşlem 3,5 dk'));
    await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^İşlem \/ /); }, BEKLE);
    expect(within(bolge).getByRole('button', { name: 'OP 20 Tornalama' }).textContent).toContain('İşlem boş');
  }, 30000);
});

// Kullanıcı kararı 5561 b: hiçbir şey durmaz, gönderen ve onaylayan görür.
describe('5561 b: istasyonsuz operasyon onayda söylenir', () => {
  const yersizli = () => [adimOrnegi(), sonraki(20, { stationId: null, machineId: null })];
  const komut = (giden: string[], ad: string, durum: string) => ({ [`POST /rota/revizyonlar/72/${ad}`]: () => { giden.push(ad); return json(200, { id: 72, durum, surum: 5 }); } });

  it('gönderilir ve gönderene hangi operasyon olduğu yazılır', async () => {
    const giden: string[] = [];
    const { bolge } = await kur(yersizli(), komut(giden, 'onaya-gonder', 'onay'));
    fireEvent.click(within(bolge).getByRole('button', { name: 'Onaya gönder' }));
    expect(await screen.findByText(/OP 20 Tornalama: istasyon seçilmemiş\. Emir açılır/, {}, BEKLE)).toBeTruthy();
    expect(giden).toEqual(['onaya-gonder']);
  }, 30000);

  it.each([['Onayla', yersizli(), true], ['Onayla', [adimOrnegi(), sonraki(20)], false]] as const)('onay penceresi yalnız eksik varken yazar (%#)', async (_ad, adimlar, yazar) => {
    const { bolge } = await kur([...adimlar], {}, 'onay');
    fireEvent.click(await within(bolge).findByRole('button', { name: 'Onayla' }));
    const p = await screen.findByRole('dialog', {}, BEKLE);
    expect(within(p).queryByText('OP 20 Tornalama: istasyon seçilmemiş.') !== null).toBe(yazar);
    expect((within(p).getByRole('button', { name: 'Onayla ve yürürlüğe al' }) as HTMLButtonElement).disabled).toBe(false);
  }, 30000);

  it('"Yalnızca onayla" da eksik varken pencereyle sorar', async () => {
    const { bolge } = await kur(yersizli(), {}, 'onay');
    fireEvent.click(await within(bolge).findByRole('button', { name: 'Rota işlemleri' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Yalnızca onayla/ }));
    expect(within(await screen.findByRole('dialog', {}, BEKLE)).getByText('OP 20 Tornalama: istasyon seçilmemiş.')).toBeTruthy();
  }, 30000);
});
