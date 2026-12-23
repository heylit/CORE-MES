import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4878: süre şeridi açılışta tek satırdır; bu dosya açık şeridi sınar.
beforeEach(() => { try { localStorage.setItem('tc-rr1-sure-seridi', '1'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 3248: ürün ve rotalar yatay hatla açılır. Üstte süre şeridi, ortada soldan sağa hat (dal kendi şeridinde), altta seçilen öğenin
// düzenleme alanı tam genişlikte. Veriler uydurmadır.
const bolumAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
  return bolge;
};
const dalli = () => [
  adimOrnegi(),
  adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
  adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [], dal: 'A' }),
  adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [] }),
  adimOrnegi({ id: 'o50', seq: 50, opNo: 50, ins: [], birlesen: ['A'] }),
];
const kur = (adimlar = dalli()) => {
  const k: { govde: unknown } = { govde: null };
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 4, adimlar)]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } },
  });
  return k;
};

describe('3248 yatay hat ekranı', () => {
  it('açılış yatay hattır: süre şeridi, hat ve düzenleme alanı birlikte; eski dikey şema düğmeyle açılır', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    expect(within(bolge).getByRole('button', { name: /Yatay hat/ }).getAttribute('aria-pressed')).toBe('true');
    const serit = within(bolge).getByRole('region', { name: 'Süre şeridi' });
    expect(within(serit).getByText('Ana hat')).toBeTruthy();
    expect(within(serit).getByText('Dal A')).toBeTruthy();
    expect(within(bolge).getByRole('group', { name: 'Yatay hat' })).toBeTruthy();
    // Düzenleme alanı çekmece değildir: seçim yokken de görünür, yan şerit ve Panel düğmesi yoktur.
    expect(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }).className).toContain('tc-rr1-insp');
    expect(within(bolge).queryByRole('button', { name: 'Düzenleme paneli' })).toBeNull();
    fireEvent.click(within(bolge).getByRole('button', { name: /Akış şeması/ }));
    await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol')).not.toBeNull(); });
    expect(localStorage.getItem('tc-rr1-gorunum')).toBe('dikey');
  }, 30000);

  it('adıma dokununca alttaki alan o adımı gösterir; süre şeridindeki çubuk da aynı adımı seçer', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    fireEvent.click(within(hat).getByRole('button', { name: 'OP 20 Tornalama' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel.textContent).toContain('OP 20');
    expect(within(hat).getByRole('button', { name: 'OP 20 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
    const serit = within(bolge).getByRole('region', { name: 'Süre şeridi' });
    fireEvent.click(within(serit).getByRole('button', { name: /^OP 40 Tornalama/ }));
    expect(within(hat).getByRole('button', { name: 'OP 40 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
  }, 30000);

  it('dalın ilk adımı dal etiketini taşır; adımın ardındaki + o adımın ardına operasyon listesi açar, palet yoktur (3295 a)', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    expect(within(hat).getByText(/Dal A · 1 adet \/ mamul/)).toBeTruthy();
    expect(within(bolge).queryByRole('button', { name: 'Operasyon paleti' })).toBeNull();
    fireEvent.click(within(hat).getByRole('button', { name: 'OP 20 ardına adım ekle' }));
    const liste = await within(bolge).findByRole('dialog', { name: 'Adım ekle' });
    expect(liste.textContent).toContain('OP 20 Tornalama ardına');
    expect(within(bolge).queryByRole('complementary', { name: 'Operasyon paleti' })).toBeNull();
    fireEvent.keyDown(liste, { key: 'Escape' });
    expect(within(bolge).queryByRole('dialog', { name: 'Adım ekle' })).toBeNull();
  }, 30000);

  it('yalnız okuyan kişide ekleme düğmeleri yoktur, bağlılık değiştirilemez', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, dalli())]) });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    expect(within(hat).queryByRole('button', { name: /ardına adım ekle/ })).toBeNull();
    expect(within(hat).queryByRole('button', { name: /Giren/ })).toBeNull();
    for (const b of hat.querySelectorAll('.tc-rr1-deppill')) expect((b as HTMLButtonElement).disabled).toBe(true);
  }, 30000);
});

describe('4528 yatay hatta operasyon kodu tür içinde sayılır', () => {
  it('araya başka tür girince ikinci torna T20 olur; OP numarası rotadaki sırayı yazar', async () => {
    const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, opId: '22', ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }),
    ])]);
    d.opdefs = [...(d.opdefs ?? []), { id: '22', code: 'FRZ', abbr: 'F', name: 'Frezeleme', group: 'talasli', groupName: 'Talaşlı', stationId: '31', setup: 30, cycle: 5, aktif: true }];
    sunucuKur(YONETICI, { durum: d });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    const bar = (ad: string) => within(hat).getByRole('button', { name: ad }).querySelector('.tc-rr1-hk-bar')?.textContent;
    expect([bar('OP 10 Tornalama'), bar('OP 20 Frezeleme'), bar('OP 30 Tornalama')]).toEqual(['T10OP 10', 'F10OP 20', 'T20OP 30']);
  }, 30000);
});
