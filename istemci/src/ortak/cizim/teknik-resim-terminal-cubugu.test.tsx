import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BildirimSaglayici } from '../arayuz/index.ts';
import { TeknikResim, type NotTaslagi, type TeknikResimKontrolu } from './TeknikResim.tsx';

// 4478: Üretim Terminali'nin (besliCubuk) yan araç çubuğunda yalnız Ölçümler, Yakınlaştır, Uzaklaştır, Sığdır ve Odak modu durur; "Diğer"
// menüsü ve Dokümanlar yoktur. Öteki ekranların çubuğu değişmez (Dokümanlar durur).
afterEach(() => { cleanup(); });

const kontrol: TeknikResimKontrolu = {
  anahtar: 'orn', dosyalar: [], anaResim: null, balonlar: [], balonlarYaz: () => {}, olcumler: {}, olcumlerYaz: () => {}, saltOkunur: true,
};
const cubuk = () => screen.getByRole('toolbar', { name: 'Teknik resim araçları' });
const adlar = () => within(cubuk()).getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('terminal teknik resim çubuğu (4478)', () => {
  it('yalnız beş araç; Diğer ve Dokümanlar yok; Odak modu tam ekranı açıp kapatır', () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol} besliCubuk /></BildirimSaglayici>);
    expect(adlar()).toEqual(['Ölçüm listesi', 'Yakınlaştır', 'Uzaklaştır', 'Sığdır', 'Odak modu · tam ekran']);
    expect(screen.queryByRole('button', { name: 'Dokümanlar' })).toBeNull();
    expect(within(cubuk()).getByRole('button', { name: 'Uzaklaştır' }).textContent).toBe('Uzaklaştır');
    // Örnek pakette resim yok: yakınlaştırma araçları pasif, Odak modu açık kalır.
    expect((within(cubuk()).getByRole('button', { name: 'Uzaklaştır' }) as HTMLButtonElement).disabled).toBe(true);
    const odak = within(cubuk()).getByRole('button', { name: 'Odak modu · tam ekran' });
    expect(odak.textContent).toBe('Odak');
    fireEvent.click(odak);
    expect(within(cubuk()).getByRole('button', { name: 'Odak modundan çık' }).textContent).toBe('Çık');
    expect(screen.getByRole('region', { name: 'Teknik resim' }).className).toContain('tc-ay5-tam');
    fireEvent.click(within(cubuk()).getByRole('button', { name: 'Odak modundan çık' }));
    expect(screen.getByRole('region', { name: 'Teknik resim' }).className).not.toContain('tc-ay5-tam');
  });

  it('terminal dışındaki çubukta Dokümanlar durur', () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol} /></BildirimSaglayici>);
    expect(screen.getByRole('button', { name: 'Dokümanlar' })).toBeTruthy();
    expect(adlar()).not.toContain('Diğer araçlar');
  });

  it('ölçümü de balonu da değişmeyen resimde kapalı "Balon ekle" durmaz; ölçüm yazılan resimde durur (5682)', () => {
    const ana = { ...kontrol, anaResim: undefined as unknown as null };
    const { unmount } = render(<BildirimSaglayici><TeknikResim kontrol={{ ...ana, olcumYok: true }} /></BildirimSaglayici>);
    expect(screen.queryByRole('button', { name: 'Balon ekle' })).toBeNull();
    unmount();
    render(<BildirimSaglayici><TeknikResim kontrol={ana} /></BildirimSaglayici>);
    expect(screen.getByRole('button', { name: 'Balon ekle' })).toBeTruthy();
  });
});

describe('yarım not (4870 C5, C21)', () => {
  it('görüntüleyici yeniden kurulunca not durur; başka işe ya da kişiye geçince o anahtarın notu gelir', () => {
    const notlar = new Map<string, NotTaslagi | null>();
    const ciz = (anahtar: string) => (
      <BildirimSaglayici><TeknikResim besliCubuk kontrol={{ ...kontrol, saltOkunur: false, notBirak: () => {},
        taslak: { anahtar, olcu: () => ({ oku: () => '', yaz: () => {} }), notOku: () => notlar.get(anahtar) ?? null, notYaz: (n) => { notlar.set(anahtar, n); } } }} /></BildirimSaglayici>
    );
    notlar.set('3|is-1', { x: 5, y: 5, text: '', tags: [] });
    const { rerender, unmount } = render(ciz('3|is-1'));
    const alan = () => screen.queryByLabelText('Açıklama (isteğe bağlı)') as HTMLInputElement | null;
    fireEvent.change(alan()!, { target: { value: 'Deneme not' } });
    rerender(ciz('3|is-2'));
    expect(alan()).toBeNull();
    rerender(ciz('3|is-1'));
    expect(alan()?.value).toBe('Deneme not');
    rerender(ciz('4|is-1'));
    expect(alan()).toBeNull();
    unmount();
    expect([notlar.get('3|is-1')?.text, notlar.get('3|is-2') ?? null, notlar.get('4|is-1') ?? null]).toEqual(['Deneme not', null, null]);
    render(ciz('3|is-1'));
    expect(alan()?.value).toBe('Deneme not');
  });
});
