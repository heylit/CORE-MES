import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { kirliAdlar } from '../rota/ayrilma-uyarisi.tsx';
import { api } from '../veri/api.ts';
import { dosyaYukle } from '../veri/dosya-aktarimi.ts';
import { useForm } from '../veri/form.ts';
import { Girdi } from './Alan.tsx';
import { FormPenceresi } from './FormPenceresi.tsx';
import { KodOkuyucu, Pencere, Sayfalama } from './index.ts';

// Yazılanın sorulmadan silinmemesi (kart 5237).
const SORU = 'Yazdıklarınız kaydedilmedi';
const soru = () => screen.queryByRole('dialog', { name: SORU });
let cevap: () => Response;

function Sonda({ kapat, kayitDegil, bitince, yaziSorusu }: { kapat: () => void; kayitDegil?: boolean; bitince?: () => void; yaziSorusu?: boolean }) {
  const [ad, adYaz] = useState('Kira');
  const [ara, araYaz] = useState('');
  const [not, notYaz] = useState('');
  return (
    <Pencere acik kapat={kapat} baslik="Kayıt" yaziSorusu={yaziSorusu} alt={<button type="button" onClick={kapat}>Vazgeç</button>}>
      <label>Ad<input value={ad} onChange={(o) => { adYaz(o.target.value); }} /></label>
      <label>Ara<input type="search" value={ara} onChange={(o) => { araYaz(o.target.value); }} /></label>
      <label>Not<textarea value={not} onChange={(o) => { notYaz(o.target.value); }} /></label>
      <label>Gün<input type="date" defaultValue="" /></label>
      <label>Tür<select defaultValue="a"><option value="a">a</option><option value="b">b</option></select></label>
      <label>Dosya<input type="file" /></label>
      <button type="button" onClick={() => { void api.post('/orn/kaydet', { ad }, { kayitDegil }).then(bitince, () => undefined); }}>Kaydet</button>
    </Pencere>
  );
}
const yaz = (etiket: string, deger: string) => {
  const alan = screen.getByLabelText(etiket);
  alan.focus();
  fireEvent.input(alan, { target: { value: deger } });
};
const YOLLAR: [string, () => void][] = [
  ['Esc', () => { fireEvent.keyDown(screen.getByRole('dialog', { name: 'Kayıt' }), { key: 'Escape' }); }],
  ['çarpı', () => { fireEvent.click(screen.getByRole('button', { name: 'Kapat' })); }],
  ['perde', () => { fireEvent.mouseDown(document.querySelector('.tc-perde') as HTMLElement); }],
];
const carpi = (YOLLAR[1] as [string, () => void])[1];

beforeEach(() => {
  cevap = () => new Response('{}', { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async () => cevap()));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Pencere: yazılan sorulmadan silinmez', () => {
  it.each(YOLLAR)('%s: yazılmamışsa hemen kapanır, yazılmışsa önce sorar', (_ad, bas) => {
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    bas();
    expect(kapat).toHaveBeenCalledOnce();
    yaz('Ad', 'Elektrik');
    bas();
    expect(kapat).toHaveBeenCalledOnce();
    expect(soru()).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Yazmaya dön');
    fireEvent.click(screen.getByRole('button', { name: 'Yazmaya dön' }));
    expect(soru()).toBeNull();
    expect((screen.getByLabelText('Ad') as HTMLInputElement).value).toBe('Elektrik');
    bas();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(kapat).toHaveBeenCalledTimes(2);
  });

  it.each([['Not', 'a'], ['Gün', '2026-03-04'], ['Tür', 'b']])('%s alanı da yazılan bilgidir', (etiket, deger) => {
    render(<Sonda kapat={vi.fn()} />);
    yaz(etiket, deger);
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('arama kutusu ve ilk hâline döndürülen alan soru çıkarmaz', () => {
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    yaz('Ara', 'orn');
    yaz('Ad', 'Elektrik');
    yaz('Ad', 'Kira');
    carpi();
    expect(kapat).toHaveBeenCalledOnce();
    expect(soru()).toBeNull();
  });

  it('telefonda aşağı çekmek de sorar ve pencere yerine döner', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    yaz('Ad', 'Elektrik');
    const tutamak = document.querySelector('.tc-pencere-tutamak') as HTMLElement;
    for (const [olay, y] of [['pointerdown', 100], ['pointermove', 300], ['pointerup', 300]] as const) {
      const o = new Event(olay, { bubbles: true });
      Object.defineProperties(o, { clientY: { value: y }, pointerId: { value: 1 }, button: { value: 0 } });
      fireEvent(tutamak, o);
    }
    expect(kapat).not.toHaveBeenCalled();
    expect(soru()).toBeTruthy();
    expect((document.querySelector('.tc-pencere') as HTMLElement).style.getPropertyValue('--pencere-cek')).toBe('0px');
  });

  it('dosyanın yüklenmesi yazılan metnin kaydı değildir', async () => {
    cevap = () => new Response(JSON.stringify({ eksikler: ['x'], tamam: true }), { status: 200 });
    const kapat = vi.fn();
    let ozet: Promise<string> | null = null;
    render(<div onInput={(o) => { if ((o.target as HTMLInputElement).type === 'file') ozet = dosyaYukle(new Uint8Array([1, 2, 3]), () => undefined); }}><Sonda kapat={kapat} /></div>);
    yaz('Not', 'Fiyat ektedir');
    fireEvent.input(screen.getByLabelText('Dosya'));
    await act(async () => { await ozet; });
    expect(vi.mocked(fetch).mock.calls.map(([yol]) => String(yol).split('/').at(-1))).toEqual(['eksikler', 'parca']);
    carpi();
    expect(kapat).not.toHaveBeenCalled();
    expect(soru()).toBeTruthy();
  });

  it('sürüklenip bırakılan dosyanın yüklenmesi de metnin kaydı değildir', async () => {
    cevap = () => new Response(JSON.stringify({ eksikler: ['x'], tamam: true }), { status: 200 });
    render(<Sonda kapat={vi.fn()} />);
    yaz('Not', 'Fiyat ektedir');
    fireEvent.focusOut(screen.getByLabelText('Not'));
    await act(async () => { await dosyaYukle(new Uint8Array([1, 2, 3]), () => undefined); });
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('sürüklenip bırakılan dosyayı bağlayan istek metni kaydedilmiş saymaz', async () => {
    render(<Sonda kapat={vi.fn()} />);
    yaz('Not', 'Fiyat ektedir');
    fireEvent.focusOut(screen.getByLabelText('Not'));
    fireEvent.drop(screen.getByLabelText('Dosya'), { dataTransfer: { files: [new File(['a'], 'orn.pdf')] } });
    await act(async () => { await api.post('/orn/belge-bagla', {}); });
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('dosyayı bağlayan istek yalnız dosyanın kaydıdır; yükleme sürerken başka alana geçilse de metin sorulur, sonra Kaydet hepsini kaydeder', async () => {
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    yaz('Not', 'Fiyat ektedir');
    fireEvent.input(screen.getByLabelText('Dosya'));
    fireEvent.click(screen.getByLabelText('Ad'));
    yaz('Ad', 'Elektrik');
    fireEvent.keyDown(screen.getByLabelText('Not'), { key: 'Enter' });
    await act(async () => { await api.post('/orn/belge-bagla', {}); });
    carpi();
    expect(soru()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yazmaya dön' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); });
    carpi();
    expect(soru()).toBeNull();
    expect(kapat).toHaveBeenCalledOnce();
  });

  it('kod okutma, tablo sıralaması ve sayfa boyu bakmak içindir, soru çıkarmaz', () => {
    const kapat = vi.fn();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    render(
      <Pencere acik kapat={kapat} baslik="Kayıt">
        <KodOkuyucu okundu={() => undefined} />
        <Sayfalama etiket="Sayfalar" sayfa={1} sayfaBoyu={50} toplam={300} degistir={() => undefined} boy={{ secenekler: [50, 100], degistir: () => undefined }} />
      </Pencere>,
    );
    yaz('Kod', 'ORN-1');
    yaz('Sayfa boyu', '100');
    carpi();
    expect(soru()).toBeNull();
    expect(kapat).toHaveBeenCalledOnce();
  });

  it('pencerenin kendi Vazgeç düğmesi açık karardır, sormaz', () => {
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    yaz('Ad', 'Elektrik');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kapat).toHaveBeenCalledOnce();
  });

  it('tarayıcının Geri uyarısı da aynı bilgiye bakar', () => {
    render(<Sonda kapat={vi.fn()} />);
    expect(kirliAdlar()).toEqual([]);
    yaz('Ad', 'Elektrik');
    expect(kirliAdlar()).toEqual(['Kayıt']);
    yaz('Ad', 'Kira');
    expect(kirliAdlar()).toEqual([]);
  });
});

describe('Pencere: kayıttan sonra gereksiz soru yok', () => {
  const kaydet = async (kapat: () => void, ek: { kayitDegil?: boolean; bitince?: () => void } = {}) => {
    const bitince = ek.bitince ?? vi.fn();
    render(<Sonda kapat={kapat} kayitDegil={ek.kayitDegil} bitince={bitince} />);
    yaz('Ad', 'Elektrik');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); await Promise.resolve(); });
    return bitince;
  };

  it('kayıt bitip pencere açık kalırsa sormadan kapanır; sonra yazılan yeniden sorar', async () => {
    const kapat = vi.fn();
    const bitince = await kaydet(kapat);
    await waitFor(() => { expect(bitince).toHaveBeenCalled(); });
    carpi();
    expect(soru()).toBeNull();
    expect(kapat).toHaveBeenCalledOnce();
    yaz('Ad', 'Su');
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('ekran kayıt bitince kapatırsa soru çıkmaz', async () => {
    const kapat = vi.fn();
    await kaydet(kapat, { bitince: kapat });
    await waitFor(() => { expect(kapat).toHaveBeenCalledOnce(); });
    expect(soru()).toBeNull();
  });

  it('kayıt hata verirse yazılan hâlâ korunur', async () => {
    cevap = () => new Response(JSON.stringify({ kod: 'GECERSIZ', mesaj: 'Olmadı.' }), { status: 400 });
    const kapat = vi.fn();
    await kaydet(kapat);
    await act(async () => { await new Promise((c) => { setTimeout(c, 0); }); });
    carpi();
    expect(soru()).toBeTruthy();
    expect(kapat).not.toHaveBeenCalled();
  });

  it('kayıt olmadığını söyleyen istek (önizleme, denetim) izi silmez', async () => {
    const bitince = await kaydet(vi.fn(), { kayitDegil: true });
    await waitFor(() => { expect(bitince).toHaveBeenCalled(); });
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('soru açıkken kayıt biterse soru kendiliğinden kalkar', async () => {
    let birak: (c: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((c) => { birak = c; })));
    await kaydet(vi.fn());
    carpi();
    expect(soru()).toBeTruthy();
    await act(async () => { birak(new Response('{}', { status: 200 })); await Promise.resolve(); });
    await waitFor(() => { expect(soru()).toBeNull(); });
  });
});

describe('Pencere: soru sorulmayan yerler', () => {
  it.each(['/uretim-terminali', '/uretim-terminali/12', '/arkon/operator'])('%s: operatör durdurulmaz', (yol) => {
    window.history.replaceState(null, '', yol);
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} />);
    yaz('Ad', 'Elektrik');
    expect(kirliAdlar()).toEqual([]);
    carpi();
    expect(kapat).toHaveBeenCalledOnce();
    expect(soru()).toBeNull();
  });

  it('adı benzeyen adres terminal sayılmaz', () => {
    window.history.replaceState(null, '', '/uretim-terminali-ayarlari');
    render(<Sonda kapat={vi.fn()} />);
    yaz('Ad', 'Elektrik');
    carpi();
    expect(soru()).toBeTruthy();
  });

  it('kendi sorusu olan pencere ikinci kez sormaz', () => {
    const kapat = vi.fn();
    render(<Sonda kapat={kapat} yaziSorusu={false} />);
    yaz('Ad', 'Elektrik');
    carpi();
    expect(kapat).toHaveBeenCalledOnce();
  });

  it('FormPenceresi yalnız kendi sorusunu gösterir', () => {
    function Form() {
      const form = useForm({ ilk: { ad: 'Kira' }, hataIletisi: 'Kaydedilemedi.', kaydet: async () => ({}) });
      return <FormPenceresi acik kapat={() => undefined} baslik="Kayıt" form={form}><Girdi etiket="Ad" {...form.alan('ad')} /></FormPenceresi>;
    }
    render(<Form />);
    yaz('Ad', 'Elektrik');
    carpi();
    expect(screen.getAllByRole('dialog', { hidden: true })).toHaveLength(2);
    expect(soru()).toBeNull();
  });

  it('çok adımlı pencerede ilk adımda yazılıp ekrandan kalkan alanı da sorar', () => {
    function Adimli({ kapat }: { kapat: () => void }) {
      const [adim, adimYaz] = useState(1);
      const [ad, adYaz] = useState('');
      return (
        <Pencere acik kapat={kapat} baslik="Kayıt">
          {adim === 1 ? <label>Ad<input value={ad} onChange={(o) => { adYaz(o.target.value); }} /></label> : <p>İkinci adım</p>}
          <button type="button" onClick={() => { adimYaz(2); }}>İleri</button>
        </Pencere>
      );
    }
    const kapat = vi.fn();
    render(<Adimli kapat={kapat} />);
    yaz('Ad', 'Elektrik');
    fireEvent.click(screen.getByRole('button', { name: 'İleri' }));
    expect(screen.queryByLabelText('Ad')).toBeNull();
    carpi();
    expect(kapat).not.toHaveBeenCalled();
    expect(soru()).toBeTruthy();
  });
});
