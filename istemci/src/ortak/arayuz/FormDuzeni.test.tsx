import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Dugme } from './Dugme.tsx';
import { FormBolumu, FormEylemleri, FormHucre, FormIzgara } from './FormDuzeni.tsx';

afterEach(cleanup);

describe('4088 ortak form düzeni', () => {
  it('bölüm adıyla bölge olur; araçlar başlığın yanında', () => {
    render(<FormBolumu baslik="Kalemler" araclar={<Dugme>Tümüne uygula</Dugme>}><p>içerik</p></FormBolumu>);
    const b = screen.getByRole('region', { name: 'Kalemler' });
    expect(within(b).getByRole('heading', { name: 'Kalemler' })).toBeTruthy();
    expect(within(b.querySelector('header')!).getByRole('button', { name: 'Tümüne uygula' })).toBeTruthy();
  });

  it('hücre genişliği sınıfa yazılır', () => {
    const { container } = render(<FormIzgara><FormHucre genislik="kisa">a</FormHucre><FormHucre genislik="tam">b</FormHucre></FormIzgara>);
    expect([...container.querySelectorAll('.tc-fhucre')].map((h) => h.className)).toEqual(['tc-fhucre tc-fhucre-kisa', 'tc-fhucre tc-fhucre-tam']);
  });

  it('4423: ızgara ölçüsünü kabından alır; eşit dizilişte sınıf eklenir, hücre genişliği yok sayılır', () => {
    const { container } = render(
      <>
        <FormIzgara><FormHucre genislik="yarim">a</FormHucre></FormIzgara>
        <FormIzgara esit><FormHucre genislik="kisa">b</FormHucre><span>c</span></FormIzgara>
      </>,
    );
    const izgaralar = [...container.querySelectorAll('.tc-fizgara')];
    expect(izgaralar.map((i) => [i.parentElement?.className, i.className])).toEqual([
      ['tc-fizgara-kap', 'tc-fizgara'],
      ['tc-fizgara-kap', 'tc-fizgara tc-fizgara-esit'],
    ]);
  });

  it('hata yoksa özet çizilmez; birincil düğme en sondadır', () => {
    render(<FormEylemleri><Dugme>Vazgeç</Dugme><Dugme tur="birincil">Kaydet</Dugme></FormEylemleri>);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('button').map((d) => d.textContent)).toEqual(['Vazgeç', 'Kaydet']);
  });

  it('özet hatayı sayar ve bağlantı alana odaklar; hedefsiz madde düz metindir', () => {
    render(
      <>
        <input id="alan-a" aria-label="A" />
        <div id="hucre-b"><input aria-label="B" /></div>
        <FormEylemleri hatalar={[{ metin: 'A eksik', hedef: 'alan-a' }, { metin: 'B eksik', hedef: 'hucre-b' }, { metin: 'C eksik' }]}><Dugme>Kaydet</Dugme></FormEylemleri>
      </>,
    );
    const ozet = screen.getByRole('alert');
    expect(ozet.textContent).toContain('Gönderilmedi: 3 alanı düzeltin.');
    // Yapışan çubukta yalnız düğmeler durur; özet hemen üstünde akışta kalır (telefonda alanı örtmesin).
    expect(ozet.closest('.tc-feylem')).toBeNull();
    expect(ozet.nextElementSibling?.className).toBe('tc-feylem');
    expect(within(ozet).queryByRole('link', { name: 'C eksik' })).toBeNull();
    fireEvent.click(within(ozet).getByRole('link', { name: 'B eksik' }));
    expect(document.activeElement).toBe(screen.getByLabelText('B'));
    fireEvent.click(within(ozet).getByRole('link', { name: 'A eksik' }));
    expect(document.activeElement).toBe(screen.getByLabelText('A'));
  });

  it('tek hata "bir alanı" der; genel hata ayrıca yazar', () => {
    render(<FormEylemleri hatalar={[{ metin: 'A eksik' }]} genelHata="Sunucu kaydetmedi."><Dugme>Kaydet</Dugme></FormEylemleri>);
    const ozet = screen.getByRole('alert');
    expect(ozet.textContent).toContain('Sunucu kaydetmedi.');
    expect(ozet.textContent).toContain('Gönderilmedi: bir alanı düzeltin.');
  });
});
