import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FasonFazlasiKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ApiHatasi } from '../veri/api.ts';
import { FasonFazlasiPenceresi, fasonFazlasiBilgisi, fasonFazlasiDugmesi, fasonFazlasiSonucu, fasonFazlasiniOnayla } from './FasonFazlasiPenceresi.tsx';

afterEach(cleanup);
const kalem = (d: Partial<FasonFazlasiKalemi> = {}): FasonFazlasiKalemi =>
  ({ satir: 0, isEmriId: 7, emirNo: 'ORN-UE-7', opNo: 40, firmaAd: 'ORN Fason', firmada: 10, girilen: 12, islenecek: 10, fazla: 2, tasinmamis: 0, ...d });

describe('fason dönüşünde firmadakinden çok girilen adet (4827)', () => {
  it('yalnız kendi ayrıntısını tanır; başka onay ve hata null', () => {
    const hata = (kod: string, ayrinti?: unknown) => new ApiHatasi(409, { kod, mesaj: 'x', ayrinti } as never);
    expect(fasonFazlasiBilgisi(hata('ONAY_GEREKLI', { fasonFazlasi: [kalem()] }))).toEqual([kalem()]);
    expect([hata('ONAY_GEREKLI', { mevcut: '3' }), hata('CAKISMA', { fasonFazlasi: [kalem()] }), hata('ONAY_GEREKLI', { fasonFazlasi: [] }), new Error('x')].map(fasonFazlasiBilgisi)).toEqual([null, null, null, null]);
  });

  it('onay işin tek satırına yazılır, eski onay silinir; başka iş ve fasonsuz satır değişmez, girilen adet korunur', () => {
    const g: MalKabulGovdesi = { tur: 'satin_alma', satirlar: [
      { malzemeId: 1, miktar: '5' }, { malzemeId: 2, miktar: '8', fasonIsi: { isEmriId: 7 } },
      { malzemeId: 2, miktar: '4', fasonIsi: { isEmriId: 7, hasarAdet: 1, fazlaBildirimi: 1 } }, { malzemeId: 3, miktar: '6', fasonIsi: { isEmriId: 9, fazlaBildirimi: 1 } },
    ] };
    expect(fasonFazlasiniOnayla(g, [kalem({ satir: 1, tasinmamis: 3 })]).satirlar).toEqual([
      g.satirlar[0], { malzemeId: 2, miktar: '8', fasonIsi: { isEmriId: 7, fazlaBildirimi: 2, tasinmamisOnayi: 3 } },
      { malzemeId: 2, miktar: '4', fasonIsi: { isEmriId: 7, hasarAdet: 1 } }, g.satirlar[3],
    ]);
  });

  it('düğme ve sonuç metinleri', () => {
    const tasinmamis = kalem({ girilen: 10, islenecek: 8, fazla: 0, tasinmamis: 2 });
    expect([[kalem()], [tasinmamis], [kalem(), kalem({ isEmriId: 8 })], [tasinmamis, tasinmamis]].map(fasonFazlasiDugmesi))
      .toEqual(['10 işle, 2 fazlayı bildir', '8 işle', 'Görünenleri işle, fazlaları bildir', 'Görünenleri işle']);
    expect(fasonFazlasiSonucu(undefined)).toBeNull();
    expect(fasonFazlasiSonucu([kalem(), tasinmamis])).toBe('ORN-UE-7 OP 40: 10 adet yazıldı, 2 fazla bildirildi. ORN-UE-7 OP 40: 8 adet yazıldı, 2 adet firmada açık kaldı.');
  });

  it('pencere: sayılar ve hasarlı görünür; ilk odak Adedi düzelt; taşınmamış adet fazla diye anılmaz', () => {
    const onayla = vi.fn(), vazgec = vi.fn();
    const { rerender } = render(<FasonFazlasiPenceresi kalemler={[kalem({ girilen: 13 })]} yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    const p = screen.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' });
    expect(p.textContent).toContain('Firmada 10 görünüyor, 13 girdiniz.');
    expect(p.textContent).toContain('Hasarlı1');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Adedi düzelt' }));
    fireEvent.click(screen.getByRole('button', { name: '10 işle, 2 fazlayı bildir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adedi düzelt' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 1]);
    rerender(<FasonFazlasiPenceresi kalemler={[kalem({ girilen: 10, islenecek: 8, fazla: 0, tasinmamis: 2 })]} yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    const t = screen.getByRole('dialog', { name: 'Firmadaki adet stokta eksik' });
    expect(t.textContent).toContain('2 adet stokta firmada görünmüyor');
    expect(t.textContent).toContain('İşin kaydında firmada 10, 10 girdiniz.');
    expect(t.textContent).not.toContain('Fazla');
    expect(t.textContent).not.toContain('Gidiş yazıldı');
    rerender(<FasonFazlasiPenceresi kalemler={[kalem()]} yazilan="Gidiş yazıldı." yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    expect(screen.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' }).textContent).toContain('Gidiş yazıldı. Dönüş henüz kaydedilmedi.');
  });
});
