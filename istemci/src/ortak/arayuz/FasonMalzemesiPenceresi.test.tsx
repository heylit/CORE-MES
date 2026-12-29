import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { FasonMalzemeKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ApiHatasi } from '../veri/api.ts';
import { FasonMalzemesiPenceresi, fasonMalzemesiBilgisi, fasonMalzemesiniYanitla, fasonMalzemesiYanitliMi } from './FasonMalzemesiPenceresi.tsx';

afterEach(cleanup);
const malzeme = (malzemeId: number, d: Partial<FasonMalzemeKalemi['malzemeler'][number]> = {}): FasonMalzemeKalemi['malzemeler'][number] => ({
  malzemeId, kod: `ORN-HM-${String(malzemeId)}`, ad: 'ORN çubuk', birim: 'kg', gereken: '45.0000', eksik: '0.0000',
  satirlar: [{ konumId: 3, konum: 'ORN-A1', partiId: 12, parti: 'ORN-L-12', kaliteDurumu: 'serbest', miktar: '45.0000' }], ...d,
});
const kalem = (d: Partial<FasonMalzemeKalemi> = {}): FasonMalzemeKalemi => ({ satir: 0, isEmriId: 7, emirNo: 'ORN-UE-7', opNo: 10, adet: 9, malzemeler: [malzeme(1)], ...d });
const YER = { konumId: 3, partiId: 12, kaliteDurumu: 'serbest', miktar: '45.0000' };

describe('fason dönüşünde malzemenin düşülmesi sorusu (5464)', () => {
  it('yalnız kendi ayrıntısını tanır', () => {
    const hata = (kod: string, ayrinti?: unknown) => new ApiHatasi(409, { kod, mesaj: 'x', ayrinti } as never);
    expect(fasonMalzemesiBilgisi(hata('ONAY_GEREKLI', { fasonMalzemesi: [kalem()] }))).toEqual([kalem()]);
    expect([hata('ONAY_GEREKLI', { mevcut: '3' }), hata('CAKISMA', { fasonMalzemesi: [kalem()] }), hata('ONAY_GEREKLI', { fasonMalzemesi: [] }), new Error('x')].map(fasonMalzemesiBilgisi)).toEqual([null, null, null, null]);
  });

  it('cevap dönüşün kendi satırına, görülen yerlerle yazılır; sorulmayan malzemenin eski cevabı durur, yeniden sorulanınki değişir', () => {
    const eski = [{ malzemeId: 1, karar: 'dusuldu' as const }, { malzemeId: 2, karar: 'dusuldu' as const }];
    const g: MalKabulGovdesi = { tur: 'satin_alma', satirlar: [
      { malzemeId: 5, miktar: '5' }, { malzemeId: 6, miktar: '9', fasonIsi: { isEmriId: 7, fazlaBildirimi: 1, malzemeler: eski } }, { malzemeId: 6, miktar: '2', fasonIsi: { isEmriId: 9 } },
    ] };
    const s = fasonMalzemesiniYanitla(g, [kalem({ satir: 1 })], { '1:1': 'dussun' }).satirlar;
    expect([s[0], s[2]]).toEqual([g.satirlar[0], g.satirlar[2]]);
    expect(s[1]!.fasonIsi).toEqual({ isEmriId: 7, fazlaBildirimi: 1, malzemeler: [{ malzemeId: 2, karar: 'dusuldu' }, { malzemeId: 1, karar: 'dussun', satirlar: [YER] }] });
    expect(fasonMalzemesiniYanitla({ isEmriId: 7 }, [kalem()], { '0:1': 'dusuldu' })).toEqual({ isEmriId: 7, malzemeler: [{ malzemeId: 1, karar: 'dusuldu' }] });
    expect([g, { satirlar: [g.satirlar[0]] }, { malzemeler: [] }, {}].map(fasonMalzemesiYanitliMi)).toEqual([true, false, true, false]);
  });

  it('hazır seçim yoktur; her malzeme seçilmeden kaydedilmez; yer, lot, şart ve eksik miktar yazar; soru değişince seçim boşalır', () => {
    const onayla = vi.fn(), vazgec = vi.fn();
    const iki = kalem({ malzemeler: [malzeme(1), malzeme(2, { eksik: '5.0000', satirlar: [{ konumId: 4, konum: 'ORN-B2', partiId: null, parti: null, kaliteDurumu: 'sartli', miktar: '40.0000' }] })] });
    const { rerender } = render(<FasonMalzemesiPenceresi kalemler={[iki]} yazilan="Gidiş yazıldı." yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    const p = within(screen.getByRole('dialog', { name: 'Malzeme stoktan düşülsün mü?' }));
    expect(document.activeElement).toBe(p.getByRole('button', { name: 'Vazgeç' }));
    expect(p.getByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeTruthy();
    expect(p.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false, false, false]);
    const kaydet = () => p.getByRole<HTMLButtonElement>('button', { name: 'Dönüşü kaydet' });
    const [a, b] = p.getAllByRole('group');
    expect([a!.textContent, b!.textContent]).toEqual([expect.stringContaining('ORN-A1 · ORN-L-1245 kg'), expect.stringContaining('ORN-B2 · şartlı40 kg')]);
    expect([a!.textContent, b!.textContent].map((x) => /5 kg stokta bulunamadı/.test(x))).toEqual([false, true]);
    fireEvent.click(within(a!).getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    expect([kaydet().disabled, document.getElementById(kaydet().getAttribute('aria-describedby')!)?.textContent]).toEqual([true, 'Kaydetmek için 1 malzemede seçim yapın.']);
    expect(kaydet().closest('footer')!.textContent).toContain('Kaydetmek için 1 malzemede seçim yapın.');
    fireEvent.click(within(b!).getByRole('radio', { name: /Zaten düşülmüş/ }));
    fireEvent.click(kaydet());
    expect(onayla).toHaveBeenCalledExactlyOnceWith({ '0:1': 'dussun', '0:2': 'dusuldu' });
    expect([kaydet().closest('footer')!.textContent, p.queryByText(/Stok bu arada değişti/)]).toEqual(['VazgeçDönüşü kaydet', null]);
    rerender(<FasonMalzemesiPenceresi kalemler={[kalem({ malzemeler: [malzeme(1, { eksik: '1.0000' })] })]} yenilendi yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    expect(screen.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false]);
    expect([screen.getByText(/Stok bu arada değişti/), screen.getByText(/Dönüş kaydedilmedi\. Yalnız yeri değişen malzeme/)].length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 1]);
  });
});
