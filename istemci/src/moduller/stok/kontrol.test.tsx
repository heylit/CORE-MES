import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AgHatasi, ApiHatasi } from '../../ortak/veri/api.ts';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { acEkran, kontrolKutusu, kontrolSatirlari, onayla } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Yaz = (anahtar: string, kimlik: string) => Promise<unknown>;
const satir = (anahtar: string, yaz: Yaz, ek: Partial<KontrolIsi> = {}): KontrolIsi => ({ anahtar, ad: `Malzeme ${anahtar}`, is: 'Mil · UE-1', miktar: '5 adet', nereden: 'Depo', nereye: 'Freze 2', yaz: (k) => yaz(anahtar, k), ...ek });
const hata = (durum: number, kod = 'CAKISMA', mesaj = 'Teslim geri çekilmiş.') => new ApiHatasi(durum, { kod, mesaj } as ConstructorParameters<typeof ApiHatasi>[1]);

let degistir: (isler: KontrolIsi[]) => void = () => undefined;
let kaldir: () => void = () => undefined;
function kur(ilk: KontrolIsi[], secenek: { bitti?: (n: number) => void; yap?: () => void } = {}) {
  function Liste() {
    const [isler, setIsler] = useState(ilk);
    degistir = (l) => { act(() => { setIsler(l); }); };
    const { sor, pencere } = useKontrol({ baslik: 'Teslim al', dugme: 'Al', isler, ...(secenek.bitti ? { bitti: secenek.bitti } : {}) });
    return <><button type="button" onClick={() => sor(undefined, secenek.yap ?? null)}>Teslim al</button>{pencere}</>;
  }
  function Ekran() {
    const [var_, setVar] = useState(true);
    kaldir = () => { act(() => { setVar(false); }); };
    return var_ ? <Liste /> : null;
  }
  acEkran(<Ekran />);
  fireEvent.click(screen.getByRole('button', { name: 'Teslim al' }));
}
const kapandi = () => waitFor(() => { expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull(); });

describe('4843 kontrol kutusu', () => {
  it('ilk basışta yazmaz: malzeme, iş, sayı, nereden nereye; onayla bir kez yazar ve kapanır', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    const bitti = vi.fn();
    kur([satir('a', yaz)], { bitti });
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Malzeme a', 'Mil · UE-1', '5 adet', 'Depo → Freze 2']]);
    expect(yaz).not.toHaveBeenCalled();
    await onayla('Al');
    await kapandi();
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(bitti).toHaveBeenCalledWith(1, 0);
  });

  it('Vazgeç ve Esc yazmaz', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    kur([satir('a', yaz)]);
    await onayla('Vazgeç');
    await kapandi();
    fireEvent.click(screen.getByRole('button', { name: 'Teslim al' }));
    fireEvent.keyDown(await kontrolKutusu(), { key: 'Escape' });
    await kapandi();
    expect(yaz).not.toHaveBeenCalled();
  });

  it('düğmeye çift dokunmanın ikincisi onayın üstüne düşse yazmaz, perdeye düşse kutuyu kapatmaz; sonraki dokunuş yazar', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    kur([satir('a', yaz)]);
    const onay = within(await kontrolKutusu()).getByRole('button', { name: 'Al' });
    fireEvent.mouseDown(document.querySelector('.tc-perde')!, { detail: 2 });
    fireEvent.click(onay, { detail: 2 });
    await act(async () => { await Promise.resolve(); });
    expect(yaz).not.toHaveBeenCalled();
    fireEvent.click(onay, { detail: 1 });
    await kapandi();
    expect(yaz).toHaveBeenCalledTimes(1);
  });

  it('onaya iki hızlı dokunuş tek yazma', async () => {
    let bitir: () => void = () => undefined;
    const yaz = vi.fn<Yaz>(() => new Promise<void>((r) => { bitir = r; }));
    kur([satir('a', yaz)]);
    const onay = within(await kontrolKutusu()).getByRole('button', { name: 'Al' });
    // Tek act: ikinci dokunuş, ilkinin sonucu çizilmeden gelir.
    act(() => { onay.click(); onay.click(); });
    expect(yaz).toHaveBeenCalledTimes(1);
    act(() => { bitir(); });
    await kapandi();
    expect(yaz).toHaveBeenCalledTimes(1);
  });

  it('kutu açıkken sayı değişirse eskisi yazılmaz, gösterilen sessizce değişmez; yenisi görülüp onaylanınca yazılır', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    kur([satir('a', yaz)]);
    const kutu = await kontrolKutusu();
    degistir([satir('a', yaz, { miktar: '3 adet' })]);
    expect(kontrolSatirlari(kutu)[0]![2]).toBe('5 adet');
    expect(within(kutu).getByRole('alert').textContent).toBe('Sayı değişti: şimdi 3 adet. Kaydedilmedi.');
    await onayla('Yeni hâlini göster');
    expect(yaz).not.toHaveBeenCalled();
    expect(kontrolSatirlari(await kontrolKutusu())[0]![2]).toBe('3 adet');
    await onayla('Al');
    await kapandi();
    expect(yaz).toHaveBeenCalledTimes(1);
  });

  it('kutu açıkken satır listeden düşerse yazılmaz; ekranla birlikte kalkarsa bildirilir', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    kur([satir('a', yaz)]);
    const kutu = await kontrolKutusu();
    degistir([]);
    expect(within(kutu).getByRole('alert').textContent).toMatch(/^Artık bu listede değil/);
    await onayla('Tamam');
    await kapandi();
    degistir([satir('a', yaz)]);
    fireEvent.click(screen.getByRole('button', { name: 'Teslim al' }));
    await kontrolKutusu();
    kaldir();
    expect(await screen.findByText('Malzeme a: artık bu listede değil. Kaydedilmedi.')).toBeTruthy();
    expect(yaz).not.toHaveBeenCalled();
  });

  it('toplu: ortadaki reddedilirse ötekiler yazılır, sonuç satırda kalır; yeniden deneme yalnız kalanı, aynı kimlikle', async () => {
    let red = true;
    const cagri: [string, string][] = [];
    const yaz: Yaz = (a, k) => { cagri.push([a, k]); return a === 'b' && red ? Promise.reject(hata(409)) : Promise.resolve(); };
    kur(['a', 'b', 'c'].map((x) => satir(x, yaz)));
    await onayla('Al (3)');
    const kutu = await kontrolKutusu();
    expect(await within(kutu).findByText('Teslim geri çekilmiş.')).toBeTruthy();
    expect(within(kutu).getAllByRole('listitem').map((l) => l.getAttribute('data-durum'))).toEqual(['yazildi', 'red', 'yazildi']);
    // Yazılan satırlar listeden düşer; bu değişiklik sayılmaz.
    degistir([satir('b', yaz)]);
    red = false;
    await onayla('Yeniden dene (1)');
    await kapandi();
    expect(cagri.map(([a]) => a)).toEqual(['a', 'b', 'c', 'b']);
    expect(cagri[3]![1]).toBe(cagri[1]![1]);
    expect(new Set(cagri.map(([, k]) => k)).size).toBe(3);
  });

  it('cevap kaybolursa yeniden deneme aynı kimlikle, satır listeden düşmüş olsa da; yazılınca aynı komutun sonraki onayı yeni kimlikle', async () => {
    const kimlikler: string[] = [];
    let kes = true;
    const yaz: Yaz = (_a, k) => { kimlikler.push(k); return kes ? Promise.reject(new AgHatasi(new Error('ağ'))) : Promise.resolve(); };
    kur([satir('a', yaz)]);
    await onayla('Al');
    await screen.findByRole('button', { name: 'Yeniden dene' });
    degistir([]);
    kes = false;
    await onayla('Yeniden dene');
    await kapandi();
    degistir([satir('a', yaz)]);
    fireEvent.click(screen.getByRole('button', { name: 'Teslim al' }));
    await onayla('Al');
    await kapandi();
    expect(kimlikler).toHaveLength(3);
    expect(kimlikler[1]).toBe(kimlikler[0]);
    expect(kimlikler[2]).not.toBe(kimlikler[0]);
  });

  it('cevap kaybolup kutu kapatılınca aynı komut eski kimliğiyle yeniden sorulur; sayı değişince ya da sunucu reddedince yeni kimlik', async () => {
    const kimlikler: string[] = [];
    let sonuc: Error | null = new ApiHatasi(503, { kod: 'KULLANILAMIYOR', mesaj: 'Sunucu yanıt vermiyor.' } as unknown as ConstructorParameters<typeof ApiHatasi>[1]);
    const yaz: Yaz = (_a, k) => { kimlikler.push(k); return sonuc ? Promise.reject(sonuc) : Promise.resolve(); };
    const dene = async () => {
      await onayla('Al');
      fireEvent.click(await within(await kontrolKutusu()).findByText('Kapat'));
      await kapandi();
      fireEvent.click(screen.getByRole('button', { name: 'Teslim al' }));
    };
    kur([satir('a', yaz)]);
    await dene();
    // Yazılmış olabilir: kaynakta kalan azalır, kişinin onayladığı aynı komuttur.
    degistir([satir('a', yaz, { imza: '6' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni hâlini göster' }));
    await dene();
    expect(kimlikler[1], 'aynı komut').toBe(kimlikler[0]);
    degistir([satir('a', yaz, { imza: '6', miktar: '4 adet' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni hâlini göster' }));
    sonuc = hata(409);
    await dene();
    expect(kimlikler[2], 'başka sayı').not.toBe(kimlikler[0]);
    sonuc = null;
    await onayla('Al');
    await kapandi();
    expect(kimlikler[3], 'reddedilen komut').not.toBe(kimlikler[2]);
  });

  it('topluda cevabı yitirilen satır, başka satır değişip kutu yenilense de aynı kimlikle sorulur', async () => {
    const cagri: [string, string][] = [];
    let kes = true;
    const yaz: Yaz = (a, k) => { cagri.push([a, k]); return a === 'a' && kes ? Promise.reject(new AgHatasi(new Error('ağ'))) : a === 'b' && kes ? Promise.reject(hata(409)) : Promise.resolve(); };
    kur([satir('a', yaz), satir('b', yaz)]);
    await onayla('Al (2)');
    await screen.findByRole('button', { name: 'Yeniden dene (2)' });
    // a yazılmış ama cevabı gelmemiştir: listeden düşer. b'nin sayısı değişir.
    degistir([satir('b', yaz, { miktar: '3 adet' })]);
    kes = false;
    await onayla('Yeni hâlini göster');
    const kutu = await kontrolKutusu();
    expect(within(kutu).queryByText(/Kaydedilmedi/)).toBeNull();
    await onayla(/\(2\)$/);
    await kapandi();
    const a = cagri.filter(([x]) => x === 'a');
    expect(a).toHaveLength(2);
    expect(a[1]![1]).toBe(a[0]![1]);
  });

  it('sunucu ikinci onay isterse: tek satırda kutu kapanır (soru kendi penceresinde), topluda satırda yazar', async () => {
    const yaz: Yaz = (a) => (a === 'a' ? Promise.reject(hata(409, 'ONAY_GEREKLI', 'Yetersiz')) : Promise.resolve());
    kur([satir('a', yaz)]);
    await onayla('Al');
    await kapandi();
    cleanup();
    kur([satir('a', yaz), satir('b', yaz)]);
    await onayla('Al (2)');
    expect(await screen.findByText('Onay istiyor; kendi kartından yapın.')).toBeTruthy();
  });

  it('kendi komutu olan ekranda onay kutuyu kapatır ve o komutu bir kez çalıştırır; satırların komutu çalışmaz', async () => {
    const yaz = vi.fn<Yaz>(() => Promise.resolve());
    const yap = vi.fn();
    kur([satir('a', yaz), satir('b', yaz)], { yap });
    const onay = within(await kontrolKutusu()).getByRole('button', { name: 'Al (2)' });
    fireEvent.click(onay);
    fireEvent.click(onay);
    await kapandi();
    expect(yap).toHaveBeenCalledTimes(1);
    expect(yaz).not.toHaveBeenCalled();
  });
});
