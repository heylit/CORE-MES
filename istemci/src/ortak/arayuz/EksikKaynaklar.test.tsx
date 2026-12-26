import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgHatasi, ApiHatasi } from '../veri/api.ts';
import { EksikKaynaklar, gelmeyenKaynaklar, type EkranKaynagi } from './EksikKaynaklar.tsx';

afterEach(cleanup);
const kaynak = (ad: string, ek: Partial<EkranKaynagi['sorgu']> = {}): EkranKaynagi => ({ anahtar: ad, ad, sorgu: { data: undefined, isError: false, error: null, refetch: vi.fn(), ...ek } });
const YETKI = new ApiHatasi(403, { kod: 'YETKI', mesaj: 'Bu işlem için yetkiniz yok.' } as never);

describe('EksikKaynaklar', () => {
  it('alınamayanı ve yetkisi olmayanı ayrı söyler; yeniden deneme yalnız düşen isteği yineler', () => {
    const dusen = kaynak('Ön talepler', { isError: true, error: new AgHatasi('ORN') }), kapali = kaynak('Talepler', { isError: true, error: YETKI });
    render(<EksikKaynaklar kaynaklar={[dusen, kapali, kaynak('Gelen', { data: [] })]} etkisi="Liste eksiktir." />);
    expect(screen.getByRole('alert').textContent).toContain('Alınamadı: Ön talepler. Görme yetkiniz yok: Talepler. Liste eksiktir.');
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(dusen.sorgu.refetch).toHaveBeenCalledTimes(1);
    expect(kapali.sorgu.refetch).not.toHaveBeenCalled();
  });

  it('yalnız yetki yoksa düğme çıkmaz; bekleyen, gelen ve eski verisi duran kaynakta hiçbir şey çizilmez', () => {
    render(<EksikKaynaklar kaynaklar={[kaynak('Talepler', { isError: true, error: YETKI })]} />);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    const l = [kaynak('Bekleyen'), kaynak('Gelen', { data: null }), kaynak('Eski', { data: [1], isError: true, error: new AgHatasi('ORN') })];
    const { container } = render(<EksikKaynaklar kaynaklar={l} />);
    expect(container.childElementCount).toBe(0);
    expect([...gelmeyenKaynaklar(l)]).toEqual(['Bekleyen']);
  });
});
