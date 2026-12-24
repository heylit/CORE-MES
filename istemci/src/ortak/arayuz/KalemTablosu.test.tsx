import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { KalemTablosu, type KalemSutunu } from './KalemTablosu.tsx';
import { SayfaIciForm } from './SayfaIciForm.tsx';

afterEach(cleanup);

interface K { id: number; ad: string; not: string | null; hatali: boolean }
const SUTUNLAR: readonly KalemSutunu[] = [
  { anahtar: 'ad', baslik: 'Malzeme kartı', genislik: 'genis', zorunlu: true },
  { anahtar: 'tutar', baslik: 'Tutar', genislik: 'kisa', hizala: 'sag' },
];
const iki: K[] = [{ id: 1, ad: 'ORN-A', not: 'birinci not', hatali: false }, { id: 2, ad: 'ORN-B', not: null, hatali: true }];

function ciz(satirlar: readonly K[], sil = vi.fn()) {
  render(
    <KalemTablosu
      etiket="Kalem" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(k) => k.id}
      hucre={(k, _i, s) => (s === 'ad' ? <input aria-label={`${k.ad} kart`} defaultValue={k.ad} /> : '—')}
      ayrinti={(k) => (k.not === null && !k.hatali ? null : <p>{k.not ?? 'hatalı ayrıntı'}</p>)}
      ayrintiOzeti={(k) => k.not}
      ayrintiAcik={(k) => k.hatali}
      altNot={(k) => (k.id === 1 ? <p>alt not</p> : null)}
      sil={sil} silinir={() => satirlar.length > 1}
      ekle={{ metin: 'Kalem ekle', yap: vi.fn() }}
      bosMesaj="Kalem yok."
    />,
  );
  return sil;
}

describe('4423 ortak kalem tablosu', () => {
  it('alt not kendi kaleminin içinde, ayrıntı kapalıyken de görünür; sütun adı başlıkta ve hücrede taşınır', () => {
    ciz(iki);
    expect(screen.getByText('alt not').closest('li')?.getAttribute('aria-label')).toBe('Kalem 1');
    expect(screen.queryByText('birinci not')).toBeNull();
    expect(document.querySelectorAll('[data-sutun="ad"]')).toHaveLength(3);
  });

  it('sütun başlığı bir kez çizilir; her kalem bir satır, hücrede kartta okunan başlık durur', () => {
    ciz(iki);
    const tablo = screen.getByRole('group', { name: 'Kalem' });
    expect(tablo.querySelectorAll('.tc-kt-baslik')).toHaveLength(1);
    const kalemler = within(tablo).getAllByRole('listitem');
    expect(kalemler.map((k) => k.getAttribute('aria-label'))).toEqual(['Kalem 1', 'Kalem 2']);
    expect([...kalemler[0]!.querySelectorAll('.tc-kt-satir > [data-baslik]')].map((h) => [h.getAttribute('data-baslik'), h.className]))
      .toEqual([['Malzeme kartı *', 'tc-kt-hucre tc-kt-genis'], ['Tutar', 'tc-kt-hucre tc-kt-kisa tc-kt-sag']]);
  });

  it('ayrıntı düğmesi özetiyle okunur, açılıp kapanır; hatalı kalemin ayrıntısı açık ve kapatılamaz', () => {
    ciz(iki);
    const ac = screen.getByRole('button', { name: 'Kalem 1 ayrıntı: birinci not' });
    expect(ac.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('birinci not')).toBeNull();
    fireEvent.click(ac);
    expect(ac.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('birinci not')).toBeTruthy();
    fireEvent.click(ac);
    expect(screen.queryByText('birinci not')).toBeNull();
    const zorla = screen.getByRole('button', { name: 'Kalem 2 ayrıntı' });
    expect(zorla.getAttribute('aria-expanded')).toBe('true');
    expect((zorla as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('hatalı ayrıntı')).toBeTruthy();
  });

  it('ayrıntısı olmayan kalemde düğme yok; tek kalemde sil yok, çok kalemde sil sırayı verir', () => {
    const sil = ciz([{ id: 7, ad: 'ORN-C', not: null, hatali: false }]);
    expect(screen.queryByRole('button', { name: /ayrıntı/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kalem 1 sil' })).toBeNull();
    cleanup();
    const sil2 = ciz(iki, sil);
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 2 sil' }));
    expect(sil2).toHaveBeenCalledWith(1);
  });

  it('kalem yoksa boş cümle yazar, ekle düğmesi kalır', () => {
    ciz([]);
    expect(screen.getByText('Kalem yok.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kalem ekle' })).toBeTruthy();
  });
});

describe('4423 sayfa içi form', () => {
  it('başlıklı bölgedir; X kapat işini çağırır', () => {
    const kapat = vi.fn();
    render(<SayfaIciForm baslik="Yeni satış siparişi" alt="ORN açıklama" kapat={kapat}><p>alanlar</p></SayfaIciForm>);
    const b = screen.getByRole('region', { name: 'Yeni satış siparişi' });
    expect(within(b).getByRole('heading', { level: 2, name: 'Yeni satış siparişi' })).toBeTruthy();
    expect(within(b).getByText('ORN açıklama')).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'Yeni satış siparişi: kapat' }));
    expect(kapat).toHaveBeenCalledTimes(1);
  });
});
