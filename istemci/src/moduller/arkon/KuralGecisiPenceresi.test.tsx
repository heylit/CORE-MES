import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { KuralGecisiRedi } from './baglanti.ts';
import { kuralGecisiRetleri, tmiReddiBildirimleri } from './baglanti.ts';
import { KuralGecisiPenceresi } from './KuralGecisiPenceresi.tsx';

// 4213-2: "Sorarak geç" kipli engele takılan başlatma; bütün engeller tek pencerede, gerekçe en az 10 karakter.
const RED: KuralGecisiRedi = {
  cid: 'c1', ileti: 'Üretim Hazırlık bu işi ORN-TEZGAH-5 için verdi; iş yalnız orada başlar ve sürer.', emirId: 12, eylem: 'baslat',
  engeller: [
    { kural: 'atama-disi', metin: 'Üretim Hazırlık bu işi ORN-TEZGAH-5 için verdi; iş yalnız orada başlar ve sürer.' },
    { kural: 'makine-ayrimi', metin: 'ORN-TEZGAH-3 bu saatte başka işe ayrılmış.' },
  ],
};

describe('kural geçişi penceresi', () => {
  afterEach(cleanup);

  it('engelleri listeler; kısa gerekçede düğme kapalı, yeterli gerekçe kırpılarak onaylanır', () => {
    const onayla = vi.fn();
    render(<KuralGecisiPenceresi red={RED} yukleniyor={false} hata={null} onayla={onayla} vazgec={vi.fn()} />);
    const p = screen.getByRole('dialog');
    expect(within(p).getByText('İş başka yere atanmış')).toBeTruthy();
    expect(within(p).getByText('Makine başka işe ayrılmış')).toBeTruthy();
    const dugme = within(p).getByRole('button', { name: 'Gerekçeyle başlat' });
    const alan = within(p).getByLabelText(/Gerekçe/);
    expect(document.activeElement, 'ilk odak gerekçe alanı').toBe(alan);
    fireEvent.change(alan, { target: { value: '  Acil iş  ' } });
    expect(within(p).getByText('7 / en az 10')).toBeTruthy();
    expect(dugme.hasAttribute('disabled')).toBe(true);
    fireEvent.click(dugme);
    expect(onayla).not.toHaveBeenCalled();
    fireEvent.change(alan, { target: { value: ' ORN-ARIZA1 ' } });
    expect(dugme.hasAttribute('disabled'), 'tam 10 karakter yeter').toBe(false);
    fireEvent.change(alan, { target: { value: '  ORN-TEZGAH-5 arızalı  ' } });
    expect(dugme.hasAttribute('disabled')).toBe(false);
    fireEvent.click(dugme);
    expect(onayla).toHaveBeenCalledWith('ORN-TEZGAH-5 arızalı');
  });

  it('devamda düğme "Gerekçeyle devam et"; sunucu yine reddederse hata üstte, alan ve düğme kapalı', () => {
    render(<KuralGecisiPenceresi red={{ ...RED, eylem: 'devam' }} yukleniyor={false} hata="Kural az önce Durdur'a alındı." onayla={vi.fn()} vazgec={vi.fn()} />);
    const p = screen.getByRole('dialog');
    expect(within(p).getByRole('alert').textContent).toMatch(/Durdur'a alındı/);
    expect(within(p).getByRole('button', { name: 'Gerekçeyle devam et' }).hasAttribute('disabled')).toBe(true);
    expect((within(p).getByLabelText(/Gerekçe/) as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('cevaptaki ret pencereye gider, bildirim olarak ayrıca söylenmez; işleyicisiz yolda bildirim kalır', () => {
    const cevap = { durum: 200, govde: { reddedilen: [{ cid: 'c1', ileti: RED.ileti, kuralGecisi: { emirId: 12, eylem: 'baslat', engeller: RED.engeller } }] } };
    expect(kuralGecisiRetleri(cevap)).toEqual([RED]);
    expect(tmiReddiBildirimleri(cevap, true, true)).toEqual([]);
    expect(tmiReddiBildirimleri(cevap, true, false)).toHaveLength(1);
  });

  it('4471 D2 (T28): beklemedeki emir engeli pencerede "Emir beklemede" adıyla ve nedeniyle', () => {
    render(<KuralGecisiPenceresi red={{ cid: 'c2', ileti: 'Emir beklemede: Malzeme bekleniyor', emirId: 12, eylem: 'baslat',
      engeller: [{ kural: 'emir-beklemede', metin: 'Emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)' }] }} yukleniyor={false} hata={null} onayla={vi.fn()} vazgec={vi.fn()} />);
    const p = screen.getByRole('dialog');
    expect(within(p).getByText('Emir beklemede')).toBeTruthy();
    expect(within(p).getByText('Emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)')).toBeTruthy();
  });

  it('red yokken çizilmez', () => {
    render(<KuralGecisiPenceresi red={null} yukleniyor={false} hata={null} onayla={vi.fn()} vazgec={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
