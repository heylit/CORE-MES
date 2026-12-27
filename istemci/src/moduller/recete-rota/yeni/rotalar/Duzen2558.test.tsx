import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// Üç adımlı doğrusal rota: OP 10 > OP 20 > OP 30.
const ucAdim = () => rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
  adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }),
])]);
const kutu = (bolge: HTMLElement, no: number) => within(bolge).getByRole('button', { name: `OP ${String(no)} Tornalama` });

describe('Ürün ve rotalar düzeni: tek satır, rozet, sorunlar (2558-2)', () => {
  const ac = async (durum = ucAdim()) => {
    sunucuKur(YONETICI, { durum: () => json(200, durum) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' });
    return bolge;
  };

  it('alanlar açılışta açıktır: ekleme kutusu görünür, Düzenle, Bitir ve palet yok; tek birincil düğme (3295 a, 4878 a)', async () => {
    const bolge = await ac();
    // 4521: üst alan revizyon satırıyla tek satırdır (rota satırı).
    const ust = within(bolge).getByRole('toolbar', { name: 'Rota' });
    expect(within(ust).getByRole('button', { name: 'Üretim emri oluştur' }).className).toContain('tc-dugme-birincil');
    expect(bolge.querySelectorAll('.tc-dugme-birincil')).toHaveLength(1);
    expect(within(bolge).getByRole('combobox', { name: 'Operasyon ekle' })).toBeTruthy();
    expect(bolge.querySelector('.tc-rr1-top')).toBeNull();
    expect(within(bolge).queryByRole('button', { name: /^(Düzenle|Bitir)$/ })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: 'Operasyon paleti' })).toBeNull();
    // Yapılmış değişiklik yokken geri alma düğmesi yer kaplamaz.
    expect(within(bolge).queryByRole('button', { name: 'Geri al' })).toBeNull();
  });

  it('açık taslak durum satırında yazıyla belli olur; revizyon tek seçim kutusundadır (3295 a)', async () => {
    const bolge = await ac(rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 1)]));
    const rev = bolge.querySelector('.tc-rr1-revbar') as HTMLElement;
    const secim = within(rev).getByRole('combobox', { name: /gösterilen revizyon/ });
    expect([...(secim as HTMLSelectElement).options].map((x) => x.textContent)).toEqual(['Rev B · taslak', 'Rev A · yürürlükte']);
    expect(within(rev).getByText(/plan yürürlükteki Rev A ile devam ediyor|açık taslağı düzenlemek için onu seç/)).toBeTruthy();
    // Okurken de revizyon satırında sarı "Onaya gönder" varken üstteki "Üretim emri oluştur" ikincildir (2155-9 a, Arayüz ön bakışı).
    expect(within(rev).getByRole('button', { name: 'Onaya gönder' }).className).toContain('tc-dugme-birincil');
    expect(bolge.querySelectorAll('.tc-dugme-birincil')).toHaveLength(1);
  });

  it('"Eksikler: n": istasyonu ve süresi olmayan adımın eksiklerini sayar; seçilince adım seçilir; eksik yoksa nötr', async () => {
    const bolge = await ac(rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], stationId: null, proc: null }),
    ])]));
    fireEvent.click(within(bolge).getByRole('button', { name: 'Eksikler: 2' }));
    const oge = screen.getByRole('menuitem', { name: 'OP 20 Tornalama: işlem süresi yok' });
    fireEvent.click(oge);
    expect(kutu(bolge, 20).classList.contains('tc-rr1-secili')).toBe(true);
  });
});

