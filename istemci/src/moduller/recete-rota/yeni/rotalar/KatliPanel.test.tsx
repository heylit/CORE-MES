import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ }
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 3844 a: adım panelinin beş bölümü sekmedir; aynı anda biri görünür, seçilen sekme korunur. Veriler uydurmadır (ORN-).
const kisi = { id: 1, ad: 'Deneme 1' };
const sartname = {
  id: 7, kod: 'ORN-SRT', ad: 'Deneme şartname', kategoriId: 1, kapsam: 'ic', kaynak: 'varsayilan', musteriFirma: null, musteriBelgeNo: null,
  aktif: true, surum: 1, yururlukteSurumNo: 1, taslakSurumNo: null, kullanim: 0,
};
const surumu = {
  id: 21, surumNo: 1, durum: 'yururlukte', istenenBelgeler: [], terminalNotu: null, degisiklikNotu: null, acan: kisi, acilma: '2026-10-28T08:00:00.000Z',
  yayinlayan: kisi, yayin: '2026-10-28T09:00:00.000Z', atiflar: [], parametreler: [],
};
const kur = (ilk = adimOrnegi()) => {
  const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, [ilk, adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] })])]);
  sunucuKur(YONETICI, {
    durum: { ...d, items: [...(d.items ?? []), { id: '14', kayitNo: 14, code: 'ORN-YM-0101', name: 'Deneme YM', type: 'yari', unit: 'adet', cost: null, stock: null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }] },
    yazmalar: {
      'GET /rota/revizyonlar/72/sartnameler': () => json(200, { adimlar: [{ opNo: 10, sartnameler: [{ sira: 1, sartname, degerler: {}, yururlukte: surumu, eksikler: [], kapsamUyumsuz: false }] }] }),
      'GET /rota/urunler/11/talimatlar/10': () => json(200, { surumler: [], taslak: null }),
    },
  });
};
const adimPaneli = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  const dugme = within(bolge).queryByRole('button', { name: 'Düzenle' });
  if (dugme) fireEvent.click(dugme);
  fireEvent.click((await within(bolge).findAllByRole('button', { name: 'OP 10 Tornalama' }))[0]!);
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};
const sekme = (panel: HTMLElement, ad: RegExp) => within(panel).getByRole('tab', { name: ad });

describe('3844 a adım paneli sekmeli bölümler', () => {
  it('iş sırasıyla beş sekme; ilk açılışta Operasyon ve yer, öteki sekmelerin alanı erişilemez; sayı ve özet sekmede', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const panel = await adimPaneli();
    const adlar = within(panel).getAllByRole('tab').map((t) => t.getAttribute('aria-label'));
    expect(adlar.map((x) => x?.split(',')[0])).toEqual(['Operasyon ve yer', 'Malzeme', 'Akış ve dal', 'Planlama', 'Belgeler']);
    expect(sekme(panel, /^Operasyon ve yer/).getAttribute('aria-selected')).toBe('true');
    for (const ad of [/^Malzeme/, /^Akış ve dal/, /^Planlama/, /^Belgeler/]) expect(sekme(panel, ad).getAttribute('aria-selected')).toBe('false');
    expect(sekme(panel, /^Malzeme/).getAttribute('aria-label')).toBe('Malzeme, 1');
    expect(sekme(panel, /^Planlama/).getAttribute('title')).toMatch(/Fire %0 · tek makine · alternatif yok/);
    expect(within(panel).queryByRole('combobox', { name: 'Makine kullanımı' })).toBeNull();
    await waitFor(() => { expect(sekme(panel, /^Belgeler/).getAttribute('aria-label')).toBe('Belgeler, 1'); });
    expect(within(panel).getByLabelText('Hazırlık / parti')).toBeTruthy();
    expect(within(panel).getByRole('tabpanel', { name: /^Operasyon ve yer/ })).toBeTruthy();
  });

  it('seçilen sekme sonraki açılışta ve başka adımda korunur; ok tuşları sekmeler arasında gezer', async () => {
    kur();
    rrAc('/recete-rota/schema');
    let panel = await adimPaneli();
    fireEvent.click(sekme(panel, /^Planlama/));
    expect(within(panel).getByRole('combobox', { name: 'Makine kullanımı' })).toBeTruthy();
    expect(within(panel).queryByRole('combobox', { name: 'Operasyon' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: /^Sonraki adım: / }));
    expect(sekme(panel, /^Planlama/).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(sekme(panel, /^Planlama/), { key: 'ArrowRight' });
    expect(sekme(panel, /^Belgeler/).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(sekme(panel, /^Belgeler/));
    fireEvent.keyDown(sekme(panel, /^Belgeler/), { key: 'Home' });
    fireEvent.click(sekme(panel, /^Planlama/));
    cleanup();
    kur();
    rrAc('/recete-rota/schema');
    panel = await adimPaneli();
    expect(sekme(panel, /^Planlama/).getAttribute('aria-selected')).toBe('true');
    expect(sekme(panel, /^Operasyon ve yer/).getAttribute('aria-selected')).toBe('false');
  });

  it('başlıktaki gezinme gideceği adımı yazar; ilk adımda Önceki kapalı', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const panel = await adimPaneli();
    expect(within(panel).getByRole('button', { name: 'Önceki adım yok' })).toHaveProperty('disabled', true);
    fireEvent.click(within(panel).getByRole('button', { name: /^Sonraki adım: .* 20$/ }));
    await waitFor(() => { expect(within(panel).getByRole('button', { name: /^Önceki adım: .* 10$/ })).toBeTruthy(); });
  });

  it('gireni eksik ilk adımda uyarı noktası Malzeme sekmesindedir; öteki sekmelerde nokta yok', async () => {
    kur(adimOrnegi({ ins: [] }));
    rrAc('/recete-rota/schema');
    const panel = await adimPaneli();
    expect(sekme(panel, /^Malzeme/).getAttribute('aria-label')).toMatch(/^Malzeme, 0, dikkat: OP 10 .*giren/);
    for (const ad of [/^Operasyon ve yer/, /^Akış ve dal/, /^Planlama/, /^Belgeler/]) expect(sekme(panel, ad).getAttribute('aria-label')).not.toMatch(/dikkat/);
    expect(within(panel).getByRole('alert').textContent).toMatch(/giren/);
  });

  it('başlıktaki çıktı şeridi Malzeme sekmesini açar ve çıktı alanına götürür; seçici tek yerde', async () => {
    kur();
    rrAc('/recete-rota/schema');
    const panel = await adimPaneli();
    expect(within(panel).queryByRole('textbox', { name: 'Çıktı malzemesi' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: /^Adımın çıktısı: .*Malzeme bölümündeki çıktı alanına git/ }));
    expect(sekme(panel, /^Malzeme/).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => { expect(document.activeElement).toBe(within(panel).getByLabelText('Çıktı malzemesi')); });
    expect(within(panel).getAllByRole('textbox', { name: 'Çıktı malzemesi' })).toHaveLength(1);
  });
});
