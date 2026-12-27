import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 3248: ürün ve rotalar yatay hatla açılır. Üstte süre şeridi, ortada soldan sağa hat (dal kendi şeridinde); seçilen öğenin
// düzenleme alanı geniş ekranda hattın yanında, darda altında. Veriler uydurmadır.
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
  it('açılış yatay hattır: süre şeridi ve hat; düzenleme alanı seçince açılır, kapanınca yer tutmaz; öteki görünüm yalnız tablodur', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    expect(within(bolge).getByRole('button', { name: /Yatay hat/ }).getAttribute('aria-pressed')).toBe('true');
    const serit = within(bolge).getByRole('region', { name: 'Süre şeridi' });
    expect(within(serit).getAllByRole('option')).toHaveLength(5);
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    const panel = () => within(bolge).queryByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel()).toBeNull();
    fireEvent.click(within(hat).getByRole('button', { name: 'OP 20 Tornalama' }));
    expect(panel()?.textContent).toContain('OP 20');
    fireEvent.click(within(panel()!).getByRole('button', { name: /kapat/i }));
    expect(panel()).toBeNull();
    expect(within(within(bolge).getByRole('group', { name: 'Görünüm' })).getAllByRole('button').map((x) => x.textContent)).toEqual(['Yatay hat', 'Tablo']);
    const kart = within(hat).getByRole('button', { name: 'OP 20 Tornalama' });
    fireEvent.click(kart);
    fireEvent.keyDown(within(panel()!).getAllByRole('tab')[0]!, { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(kart);
  }, 30000);

  it.each([['dikey', 'Yatay hat'], ['tablo', 'Tablo'], ['patlamis', 'Tablo'], ['bilinmeyen', 'Yatay hat']])('kalkan görünümün tercihi (%s) en yakın görünümü açar: %s', async (eski, yeni) => {
    localStorage.setItem('tc-rr1-gorunum', eski);
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    const grup = await within(bolge).findByRole('group', { name: 'Görünüm' });
    expect(within(grup).getAllByRole('button').filter((x) => x.getAttribute('aria-pressed') === 'true').map((x) => x.textContent)).toEqual([yeni]);
  }, 30000);

  it('adıma dokununca düzenleme alanı o adımı gösterir; süre şeridindeki dilim de aynı adımı seçer', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    fireEvent.click(within(hat).getByRole('button', { name: 'OP 20 Tornalama' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel.textContent).toContain('OP 20');
    expect(within(hat).getByRole('button', { name: 'OP 20 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
    const serit = within(bolge).getByRole('region', { name: 'Süre şeridi' });
    fireEvent.click(within(serit).getByRole('option', { name: /^OP 40 Tornalama/ }));
    expect(within(hat).getByRole('button', { name: 'OP 40 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
  }, 30000);

  it('dalın ilk adımı dal etiketini taşır; adımın ardındaki + operasyon kutusunu o yer için açar, palet yoktur', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    const dal = within(hat).getByText('Dal A, OP 50 ile birleşir');
    expect(dal.title).toContain('1 adet / mamul');
    expect(within(bolge).queryByRole('button', { name: 'Operasyon paleti' })).toBeNull();
    fireEvent.click(within(hat).getByRole('button', { name: 'OP 20 ardına adım ekle' }));
    expect(await screen.findByRole('listbox', { name: 'Operasyonlar' })).toBeTruthy();
    expect(within(bolge).getByRole('button', { name: 'Nereye eklensin: OP 20 ardına' })).toBeTruthy();
    expect(within(bolge).queryByRole('complementary', { name: 'Operasyon paleti' })).toBeNull();
    // Vazgeçince eklenecek yer yeniden ana hattın sonudur.
    fireEvent.keyDown(within(bolge).getByRole('combobox', { name: 'Operasyon ekle' }), { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Operasyonlar' })).toBeNull();
    expect(within(bolge).getByRole('button', { name: 'Nereye eklensin: OP 50 ardına' })).toBeTruthy();
  }, 30000);

  it('yalnız okuyan kişide ekleme düğmeleri yoktur, bağlılık değiştirilemez', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, dalli())]) });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const hat = within(bolge).getByRole('group', { name: 'Yatay hat' });
    expect(within(hat).queryByRole('button', { name: /ardına adım ekle/ })).toBeNull();
    expect(within(hat).queryByRole('button', { name: /^(Giren|Yan ürün) ekle/ })).toBeNull();
    expect(within(bolge).queryByRole('combobox', { name: 'Operasyon ekle' })).toBeNull();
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
