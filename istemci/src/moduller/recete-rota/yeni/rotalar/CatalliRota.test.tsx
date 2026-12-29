import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { hucreyeBas, tabloAc, tabloHucresi, tabloSatiri } from './test-tablo.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 2542 (kullanıcı b): çatallı rotada kol açma, birleştirme, kol çarpanı, çatal etiketi ve anlık denetim. Veri biçimi aynıdır: kayıt gövdesinde
// dal adım başına harf, birleşme birleşen listesidir. Kayıt 800 ms sonra gider. Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type Govde = { adimlar: { opNo: number | null; dal: string | null; birlesen: string[]; adetCarpani?: number | null }[] };
const bolumAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('[data-parca="R1"]')).not.toBeNull(); });
  // 2558 b/5: sayfa görüntüleme kipinde açılır; yazma yetkisi olan test "Düzenle" ile düzenleme kipine geçer.
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hat, .tc-rr1-emptycv, .tc-rr1-rt')).not.toBeNull(); });
  return bolge;
};
// Açık taslak (Rev B) düzenlenir; kayıt gövdesi yakalanır.
const kur = (adimlar = [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] })]) => {
  const k: { govde: Govde | null } = { govde: null };
  const taslak = revizyonOrnegi('72', 'B', 'taslak', 4, adimlar);
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), taslak]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => {
      const govde = g as Govde;
      k.govde = govde;
      // Adım sayısı aynıysa yazılan dal sonraki okumada gelir; gerçek sunucu da birleşmeyen dalı geri vermez.
      if (govde.adimlar.length === adimlar.length) taslak.data.steps = adimlar.map((a, i) => ({ ...a, dal: govde.adimlar[i]?.dal ?? null, birlesen: govde.adimlar[i]?.birlesen ?? [] }));
      return json(200, { id: 72, durum: 'taslak', surum: 5 });
    } },
  });
  return k;
};
const adimSec = async (bolge: HTMLElement, op: number) => {
  fireEvent.click(await within(bolge).findByRole('button', { name: `OP ${String(op)} Tornalama` }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};
const dallar = (g: Govde | null) => g?.adimlar.map((a) => [a.opNo, a.dal, a.birlesen.join('')]);

describe('2542 çatallı rota: izinli', () => {
  it('A: "Buradan kol aç" yeni harfle operasyon kutusunu açar; eklenen ilk adım o adımdan çatallanır, açık kol düzenlerken uyarılır (F)', async () => {
    const k = kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const panel = await adimSec(bolge, 20);
    const akis = within(panel).getByRole('tab', { name: /^Akış ve dal/ });
    if (akis.getAttribute('aria-selected') === 'false') fireEvent.click(akis);
    fireEvent.click(within(panel).getByRole('button', { name: 'Buradan kol aç' }));
    expect(within(bolge).getByRole('button', { name: 'Nereye eklensin: OP 20 ardından Dal A' })).toBeTruthy();
    fireEvent.click((await screen.findAllByRole('option', { name: /Tornalama/ })).find((x) => x.closest('[data-parca="operasyon-listesi"]'))!);
    // Yeni adım seçili kalır; ardına eklenecek adım Dal A'ya düşer (kural kurallar.test.ts kolaEkle'de).
    expect(within(bolge).getByRole('button', { name: 'Nereye eklensin: OP 30 ardına' })).toBeTruthy();
    // F: kayıt gitmeden (800 ms) hatta açık kol uyarısı, ayrıntıda çatal etiketi görünür.
    expect(within(bolge).getByText('Birleşmiyor')).toBeTruthy();
    expect(within(bolge).getByText('Dal A: OP 20 ardından başlar, birleşmiyor.')).toBeTruthy();
    // Birleşeceği adım seçilene kadar kayıt beklenir (5561).
    const son = await adimSec(bolge, 40);
    const sonAkis = within(son).getByRole('tab', { name: /^Akış ve dal/ });
    if (sonAkis.getAttribute('aria-selected') === 'false') fireEvent.click(sonAkis);
    fireEvent.click(within(son).getByRole('button', { name: 'Kolları burada birleştir (Dal A)' }));
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(dallar(k.govde)).toEqual([[10, null, ''], [20, null, ''], [null, 'A', ''], [30, null, 'A']]);
  }, 30000);

  it('B ve D: "Kolları burada birleştir" açık kolların hepsini işaretler; kol çarpanı dalın bütün adımlarına yazılır, etiket çatal ve birleşmeyi söyler', async () => {
    const k = kur([
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, dal: 'A', ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, dal: 'A', ins: [] }),
      adimOrnegi({ id: 'o40', seq: 40, opNo: 40, dal: 'B', ins: [] }), adimOrnegi({ id: 'o50', seq: 50, opNo: 50, ins: [] }),
    ]);
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    let panel = await adimSec(bolge, 10);
    expect(within(panel).getByText('Dal A: OP 10 ardından başlar, birleşmiyor.')).toBeTruthy();
    expect(within(panel).getByText('Dal B: OP 10 ardından başlar, birleşmiyor.')).toBeTruthy();
    panel = await adimSec(bolge, 50);
    const akis = within(panel).getByRole('tab', { name: /^Akış ve dal/ });
    if (akis.getAttribute('aria-selected') === 'false') fireEvent.click(akis);
    fireEvent.click(within(panel).getByRole('button', { name: 'Kolları burada birleştir (Dal A, Dal B)' }));
    expect(within(panel).queryByRole('button', { name: /Kolları burada birleştir/ })).toBeNull();
    panel = await adimSec(bolge, 20);
    expect(within(panel).getByText('Dal A: OP 10 ardından başlar, OP 50 adımında birleşir.')).toBeTruthy();
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar.at(-1)?.birlesen).toEqual(['A', 'B']);
    expect(within(panel).queryByRole('button', { name: 'Buradan kol aç' })).toBeNull();
    const carpan = within(panel).getByLabelText('Dal A: 1 mamul için adet');
    fireEvent.change(carpan, { target: { value: '3' } });
    fireEvent.blur(carpan);
    await waitFor(() => { expect(k.govde?.adimlar.map((a) => a.adetCarpani ?? null)).toEqual([null, 3, 3, null, null]); }, BEKLE);
  }, 30000);

  it('E: taşıma dalın çatalını değiştirecekse önce sorar; vazgeçilirse sıra değişmez, onaylanırsa yeni yer yazılır', async () => {
    const k = kur([
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, dal: 'A', ins: [] }), adimOrnegi({ id: 'o40', seq: 40, opNo: 40, birlesen: ['A'], ins: [] }),
    ]);
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    // Hatta taşıma dalın yerini değiştirmez; tablodaki ayrıntıda adım bütün sırada taşınır.
    const tablo = await tabloAc(bolge);
    hucreyeBas(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 20'), 'Operasyon'));
    fireEvent.click(within(bolge).getByRole('button', { name: 'Seçili adımın ayrıntısı' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Adım işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Yukarı taşı' }));
    const pencere = await screen.findByRole('dialog', { name: 'Dalın yeri değişsin mi?' });
    expect(within(pencere).getByText('Dal A: OP 20 ardından başlar, OP 40 adımında birleşir.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(k.govde).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Adım işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Yukarı taşı' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Dalın yeri değişsin mi?' })).getByRole('button', { name: 'Taşı' }));
    await waitFor(() => { expect(k.govde?.adimlar.map((a) => a.opNo)).toEqual([20, 10, 30, 40]); }, BEKLE);
  }, 30000);
});

describe('2542 çatallı rota: okuyan', () => {
  it('okuyan etiketi görür; kol açma, birleştirme düğmeleri yok', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, dal: 'A', ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }),
    ])]) });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const panel = await adimSec(bolge, 20);
    expect(within(panel).getByText('Dal A: OP 10 ardından başlar, birleşmiyor.')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Buradan kol aç' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: /Kolları burada birleştir/ })).toBeNull();
  }, 30000);
});

describe('3188: dal hatta görünür', () => {
  it('birleşmeyen dalın son adımının altında "Birleşmiyor" uyarısı durur; birleşen dalda durmaz', async () => {
    kur([adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, dal: 'A', ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, dal: 'B', ins: [] }), adimOrnegi({ id: 'o40', seq: 40, opNo: 40, birlesen: ['B'], ins: [] })]);
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const uyarilar = await within(bolge).findAllByText('Birleşmiyor');
    const sutun = (el: Element | null) => el?.closest<HTMLElement>('[data-k]')?.dataset.k;
    expect(uyarilar.map(sutun)).toEqual([sutun(within(bolge).getByRole('button', { name: 'OP 20 Tornalama' }))]);
  }, 30000);
});
