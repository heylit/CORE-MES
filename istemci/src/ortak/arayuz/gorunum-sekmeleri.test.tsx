import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { kapiKur, sahteHesap, yanit } from '../veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../veri/tablo-tercihi.ts';
import { GorunumSekmeleri } from './GorunumSekmeleri.tsx';

// 5240: kayıtlı görünüm kişinin hesabındadır.
const TABLO = 'ornek:liste';
const anahtar = (tur: 'gorunumler' | 'gorunum-tasindi' | 'gorunum-kalan', kisi = 7, tablo = TABLO) => `tmi:kullanici:${String(kisi)}:tablo:${tur}:${tablo}`;
const depodaki = (a: string) => (JSON.parse(localStorage.getItem(a) ?? '[]') as { ad: string; deger: unknown }[]);
const tarayiciya = (liste: { ad: string; deger: unknown }[], kisi = 7, tablo = TABLO) => { localStorage.setItem(anahtar('gorunumler', kisi, tablo), JSON.stringify(liste)); };
const g = (ad: string, ara = ad) => ({ ad, deger: { ara } });

let simdiki: unknown = { ara: 'mil' };
const uygula = vi.fn();
interface EkranOzellikleri { kisi?: number; tablo?: string; profil?: Kullanici['cihazProfili'] }
function Ekran({ kisi = 7, tablo = TABLO, profil }: EkranOzellikleri) {
  const istemci = new QueryClient();
  istemci.setQueryData(['oturum'], { id: kisi, ad: 'ORNEK Kişi', islemler: [], ...(profil ? { cihazProfili: profil } : {}) });
  return (
    <QueryClientProvider client={istemci}>
      <GorunumSekmeleri etiket="Görünümler" tablo={tablo} hazir={[{ ad: 'Tümü', deger: { ara: '' } }]} simdiki={() => simdiki} uygula={uygula} />
    </QueryClientProvider>
  );
}
// Sayfa yeniden açılır: bellek boşalır, tarayıcı deposu durur.
function ac(o: EkranOzellikleri = {}) { cleanup(); tabloTercihleriniSifirla(); return render(<Ekran {...o} />); }
const sekme = (ad: string) => screen.queryByRole('button', { name: ad });
const sekmeler = () => [...document.querySelectorAll('.tc-gorunum:not(.tc-gorunum-ekle)')].map((d) => d.textContent);
// Hesapta olmayan görünümün sekmesi yanında bunu yazar.
const burada = (ad: string) => `${ad}yalnız bu tarayıcıda`;
const buradaki = (ad: string) => screen.getAllByRole('button').find((d) => d.textContent === burada(ad))!;
// Hesaba geçememek uyarıdır; hesaba yazmayan cihazda kaydetmek olağandır.
const uyariRenginde = (ad: string) => buradaki(ad).querySelector('.tc-gorunum-gecmedi') !== null;
const bekleSekmeler = (beklenen: string[]) => waitFor(() => { expect(sekmeler()).toEqual(beklenen); });
const adYaz = (ad: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Görünümü kaydet' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: ad } });
};
const kaydet = (ad: string) => { adYaz(ad); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); };
const kutu = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Görünüm adı' });
const dur = () => new Promise((r) => { setTimeout(r, 30); });
const telefonEkrani = () => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })); };

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); uygula.mockClear(); simdiki = { ara: 'mil' }; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('hesaba kaydetme', () => {
  it('kaydedilen görünüm hesaba yazılır ve seçilir; başka bilgisayarda açılan listede de vardır, silinince ikisinden de kalkar', async () => {
    const hesap = sahteHesap(); hesap.kur();
    ac();
    kaydet('Miller');
    await bekleSekmeler(['Tümü', 'Miller']);
    expect(sekme('Miller')?.getAttribute('aria-pressed')).toBe('true');
    expect(kutu()).toBeNull();
    expect(hesap.liste(TABLO)).toEqual([{ ad: 'Miller', deger: { ara: 'mil' } }]);
    localStorage.clear();
    ac();
    await bekleSekmeler(['Tümü', 'Miller']);
    fireEvent.click(sekme('Miller')!);
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'mil' });
    fireEvent.click(sekme('Görünümü sil: Miller')!);
    await bekleSekmeler(['Tümü']);
    expect(hesap.liste(TABLO)).toEqual([]);
    expect(localStorage.getItem(anahtar('gorunumler'))).toBeNull();
  });

  it('aynı adla kaydetmek yerinde yeniler; sınırda sunucunun nedeni yazar, sekme eklenmez, yazılan ad kutuda kalır', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A'), g('B')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A', 'B']);
    kaydet('A');
    await waitFor(() => { expect(hesap.liste(TABLO)[0]).toEqual({ ad: 'A', deger: { ara: 'mil' } }); });
    await bekleSekmeler(['Tümü', 'A', 'B']);
    await waitFor(() => { expect(kutu()).toBeNull(); });
    hesap.listeler.set(TABLO, [...hesap.liste(TABLO), ...Array.from({ length: 10 }, (_, i) => g(`D${String(i)}`))]);
    kaydet('Fazla');
    expect((await screen.findByRole('alert')).textContent).toBe('Bu listede en çok 12 görünüm saklanır, önce birini silin.');
    expect(sekmeler()).toEqual(['Tümü', 'A', 'B']);
    expect(kutu()?.value).toBe('Fazla');
  });

  it('bağlantı yokken kaydedilen görünüm kaydedilmiş gibi durmaz: bir kez daha denenir, sonra neden yazar', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A']);
    hesap.red = (i) => { if (i.uc === 'oku') return null; throw new TypeError('Failed to fetch'); };
    kaydet('B');
    expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toContain('Sunucuya şu an ulaşılamıyor');
    expect(hesap.sayi('kaydet')).toBe(2);
    expect(sekmeler()).toEqual(['Tümü', 'A']);
    expect(kutu()?.value).toBe('B');
  });

  it('silme başarısızsa sekme ve seçim yerinde kalır, neden yazar', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A']);
    fireEvent.click(sekme('A')!);
    // Okuma da düşer: sekme hesaptan geri gelmiş olmasın.
    hesap.red = (i) => (i.uc === 'sil' ? yanit(422, { kod: 'GECERSIZ', mesaj: 'Silinemedi.' }) : yanit(500));
    fireEvent.click(sekme('Görünümü sil: A')!);
    expect((await screen.findByRole('alert')).textContent).toBe('A: Silinemedi.');
    expect(sekme('A')?.getAttribute('aria-pressed')).toBe('true');
    expect((sekme('Görünümü sil: A') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Kaydet\'e iki kez basılınca tek istek gider', async () => {
    const hesap = sahteHesap(); hesap.kur();
    ac();
    adYaz('Tek');
    const form = kutu()!.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await bekleSekmeler(['Tümü', 'Tek']);
    expect(hesap.sayi('kaydet')).toBe(1);
  });

  it('ilk kaydın cevabı ikincisinden sonra gelir: iki görünüm de kalır, sonuç açık kutuya karışmaz', async () => {
    const hesap = sahteHesap(); hesap.kur();
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
    const kapi = kapiKur();
    hesap.kapi = (i) => (i.ad === 'Birinci' ? kapi.bekle : undefined);
    kaydet('Birinci');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    kaydet('İkinci');
    await waitFor(() => { expect(sekme('İkinci')).not.toBeNull(); });
    adYaz('Üçüncü');
    kapi.ac();
    await waitFor(() => { expect(sekme('Birinci')).not.toBeNull(); });
    expect(sekme('İkinci')?.getAttribute('aria-pressed')).toBe('true');
    expect(kutu()?.value).toBe('Üçüncü');
  });

  it('kayıttan önce başlayıp sonra gelen eski liste yeni sekmeyi silmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    const kapi = kapiKur();
    let ilk = true;
    hesap.kapi = (i) => { if (i.uc !== 'oku' || !ilk) return undefined; ilk = false; return kapi.bekle; };
    localStorage.setItem(anahtar('gorunum-tasindi'), '1');
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
    hesap.red = (i) => (i.uc === 'oku' ? yanit(500) : null);
    kaydet('Yeni');
    await waitFor(() => { expect(sekme('Yeni')).not.toBeNull(); });
    kapi.ac();
    await dur();
    expect(sekme('Yeni')).not.toBeNull();
  });

  it('kaydın cevabı ekran kapandıktan sonra gelirse, daha da geç gelen eski liste son kopyadan yeni görünümü silmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    const okuma = kapiKur();
    const kayit = kapiKur();
    hesap.kapi = (i) => (i.uc === 'oku' ? okuma.bekle : kayit.bekle);
    localStorage.setItem(anahtar('gorunum-tasindi'), '1');
    tarayiciya([g('A')]);
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
    kaydet('Yeni');
    await waitFor(() => { expect(hesap.sayi('kaydet')).toBe(1); });
    cleanup();
    kayit.ac();
    await dur();
    okuma.ac();
    await dur();
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['A', 'Yeni']);
  });

  it('kişi ad yazarken gelen liste kutuyu ve yazıyı bozmaz; kutu kapanınca görünür', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    const kapi = kapiKur();
    hesap.kapi = (i) => (i.uc === 'oku' ? kapi.bekle : undefined);
    ac();
    adYaz('Yarım ka');
    kapi.ac();
    await dur();
    expect(kutu()?.value).toBe('Yarım ka');
    expect(sekmeler()).toEqual(['Tümü']);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await bekleSekmeler(['Tümü', 'A']);
  });

  it('hesaptaki ad hazır görünümle aynıysa ayrı yazılır ve silinebilir', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Tümü', 'eski')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'Tümü (kayıtlı)']);
    fireEvent.click(sekme('Tümü (kayıtlı)')!);
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'eski' });
    expect(sekme('Tümü')?.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(sekme('Görünümü sil: Tümü')!);
    await bekleSekmeler(['Tümü']);
  });
});

describe('tarayıcıdakilerin hesaba geçmesi', () => {
  it('her kişi ve her liste için bir kez geçer; hesapta silinen geri gelmez, tarayıcıda son kopya durur', async () => {
    const hesap = sahteHesap(); hesap.kur();
    tarayiciya([g('A'), g('B')]);
    tarayiciya([g('Öteki liste')], 7, 'ornek:baska');
    tarayiciya([g('Sekizin')], 8);
    ac();
    await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['A', 'B']); });
    await waitFor(() => { expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1'); });
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['A', 'B']);
    // Başka bilgisayarda A silindi.
    hesap.listeler.set(TABLO, [g('B')]);
    ac();
    await bekleSekmeler(['Tümü', 'B']);
    expect(hesap.sayi('tasi')).toBe(1);
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['B']);
    ac({ tablo: 'ornek:baska' });
    await waitFor(() => { expect(hesap.adlar('ornek:baska')).toEqual(['Öteki liste']); });
    hesap.listeler.clear();
    ac({ kisi: 8 });
    await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['Sekizin']); });
    expect(hesap.sayi('tasi')).toBe(3);
  });

  it('cevap gelmeden taşındı sayılmaz; taşınamayan açılışta kopya durur, sonraki açılışta yeniden denenir', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Hesaptaki')] }); hesap.kur();
    tarayiciya([g('A')]);
    hesap.red = (i) => (i.uc === 'tasi' ? yanit(404) : null);
    ac();
    await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
    await dur();
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBeNull();
    expect(sekmeler()).toEqual(['Tümü', 'A']);
    // Bu arada kaydedilen de kopyayı ezmez.
    kaydet('Yeni');
    await waitFor(() => { expect(sekme('Yeni')).not.toBeNull(); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü', 'A', 'Yeni']);
    hesap.red = null;
    const kapi = kapiKur();
    hesap.kapi = (i) => (i.uc === 'tasi' ? kapi.bekle : undefined);
    ac();
    await waitFor(() => { expect(hesap.adlar(TABLO)).toContain('A'); });
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBeNull();
    kapi.ac();
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Yeni', 'A']);
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1');
  });

  it('sığmayan görünüm "yalnız bu tarayıcıda" diye kalır, yeniden denenmez; aynı adla kaydedilince hesaba geçer, istenirse silinir', async () => {
    const dolu = Array.from({ length: 11 }, (_, i) => g(`H${String(i)}`));
    const hesap = sahteHesap({ [TABLO]: dolu }); hesap.kur();
    tarayiciya([g('Sığan'), g('Sığmayan'), g('İstenmeyen')]);
    const hepsi = ['Tümü', ...dolu.map((d) => d.ad), 'Sığan'];
    ac();
    await bekleSekmeler([...hepsi, burada('Sığmayan'), burada('İstenmeyen')]);
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(2); });
    await bekleSekmeler([...hepsi, burada('Sığmayan'), burada('İstenmeyen')]);
    expect(hesap.sayi('tasi')).toBe(1);
    expect(buradaki('Sığmayan').title).toContain('Görünümü seçip yeniden kaydedin');
    expect(uyariRenginde('Sığmayan')).toBe(true);
    fireEvent.click(sekme('Görünümü sil: İstenmeyen')!);
    await bekleSekmeler([...hepsi, burada('Sığmayan')]);
    expect(hesap.sayi('sil')).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /^Sığmayan/ }));
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'Sığmayan' });
    hesap.listeler.set(TABLO, [g('H0')]);
    kaydet('Sığmayan');
    await bekleSekmeler(['Tümü', 'H0', 'Sığmayan']);
    expect(localStorage.getItem(anahtar('gorunum-kalan'))).toBeNull();
  });

  it('taşındıktan sonra hesap okunamazsa görünümler son kopyadan, sığmayan bir kez çizilir', async () => {
    const hesap = sahteHesap({ [TABLO]: Array.from({ length: 11 }, (_, i) => g(`H${String(i)}`)) }); hesap.kur();
    tarayiciya([g('Sığan'), g('Sığmayan')]);
    hesap.red = (i) => (i.uc === 'oku' ? yanit(500) : null);
    ac();
    await waitFor(() => { expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1'); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü', 'Sığan', 'Sığmayanyalnız bu tarayıcıda']);
  });

  it('saklanamayan karakter ve sınırı aşan görünüm isteği düşürmesin diye gönderilmez, tarayıcıda kalır', async () => {
    const hesap = sahteHesap(); hesap.kur();
    tarayiciya([g('Nul', 'a\u0000b'), g('Büyük', 'x'.repeat(65_536)), g('Geçerli')]);
    ac();
    await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['Geçerli']); });
    expect(hesap.istekler.find((i) => i.uc === 'tasi')?.gorunumler?.map((x) => x.ad)).toEqual(['Geçerli']);
    await bekleSekmeler(['Tümü', 'Geçerli', 'Nulyalnız bu tarayıcıda', 'Büyükyalnız bu tarayıcıda']);
  });
});

describe('hesap okunamayınca', () => {
  it.each([['404', () => yanit(404)], ['500', () => yanit(500)], ['biçimsiz cevap', () => yanit(200, {})], ['bağlantı yok', () => { throw new TypeError('Failed to fetch'); }]])('%s: son kopya görünür, uyarı çıkmaz; kopya yoksa yalnız hazır görünümler', async (_ad, red) => {
    const hesap = sahteHesap(); hesap.kur();
    hesap.red = red;
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü']);
    localStorage.setItem(anahtar('gorunum-tasindi'), '1');
    tarayiciya([g('Son kopya')]);
    ac();
    expect(sekmeler()).toEqual(['Tümü', 'Son kopya']);
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(2); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü', 'Son kopya']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

});

describe('Telefon profilindeki cihaz (PRF-16)', () => {
  const hesaptanSilinebilir = (ad: string) => sekme(`Görünümü sil: ${ad}`) !== null;

  it('hesaptakiyle burada kaydedileni yan yana çizer; kaydetme ve silme tarayıcıdadır, hesaba yalnız okuma gider, taşındı işareti konmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Hesaptaki', 'hesaptan'), g('Mil', 'hesaptan')] }); hesap.kur();
    tarayiciya([g('Eski')]);
    ac({ profil: 'telefon' });
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Mil', burada('Eski')]);
    expect(hesaptanSilinebilir('Hesaptaki')).toBe(false);
    expect(buradaki('Eski').title).toBe('Bu cihazda kaydedildi. Cihaz hesaba yazmaz; görünüm yalnız bu tarayıcıda durur.');
    expect(uyariRenginde('Eski')).toBe(false);
    // Hesabın listesi sonradan gelir: seçim ve ekranın süzgeci yerindedir.
    expect(sekme('Tümü')?.getAttribute('aria-pressed')).toBe('true');
    expect(uygula).not.toHaveBeenCalled();
    kaydet('Mil');
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Mil', burada('Eski'), burada('Mil')]);
    // Seçili olan hesaptaki değil, şimdi kaydedilendir.
    await waitFor(() => { expect(buradaki('Mil').getAttribute('aria-pressed')).toBe('true'); });
    expect(sekme('Mil')?.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(sekme('Mil')!);
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'hesaptan' });
    fireEvent.click(buradaki('Mil'));
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'mil' });
    fireEvent.click(sekme('Görünümü sil: Eski')!);
    fireEvent.click(sekme('Görünümü sil: Mil')!);
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Mil']);
    kaydet('Burada');
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Mil', burada('Burada')]);
    expect(hesap.istekler.map((i) => i.uc)).toEqual(['oku']);
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBeNull();
    // Cihaz Tam profile dönünce burada kaydedilen hesaba geçer.
    ac();
    await bekleSekmeler(['Tümü', 'Hesaptaki', 'Mil', 'Burada']);
  });

  it('Tam profilden geçen cihaz hesaptakileri bir kez çizer; o sırada okunan tarayıcıya yazılmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: ['A', 'B', 'C', 'D', 'E'].map((ad) => g(ad)) }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A', 'B', 'C', 'D', 'E']);
    const kopya = localStorage.getItem(anahtar('gorunumler'));
    hesap.listeler.set(TABLO, [g('A', 'telefondayken değişti'), g('Yeni')]);
    // Sayfa yenilenmeden profil değişir: az önceki okuma bu cihazın belleğine sayılmaz.
    cleanup();
    render(<Ekran profil="telefon" />);
    await bekleSekmeler(['Tümü', 'A', 'Yeni']);
    kaydet('Cepten');
    await bekleSekmeler(['Tümü', 'A', 'Yeni', burada('Cepten')]);
    expect(depodaki(anahtar('gorunumler'))).toEqual([...(JSON.parse(kopya!) as unknown[]), { ad: 'Cepten', deger: { ara: 'mil' } }]);
    expect(Object.values(localStorage).join()).not.toContain('telefondayken değişti');
  });

  it('burada hesaptakiyle aynı adla kaydedilen, cihaz Tam profile dönünce hesaptakini değiştirmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Mil', 'hesaptan')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'Mil']);
    ac({ profil: 'telefon' });
    kaydet('Mil');
    await bekleSekmeler(['Tümü', 'Mil', burada('Mil')]);
    ac();
    await bekleSekmeler(['Tümü', 'Mil', 'Mil (2)']);
    expect(hesap.liste(TABLO)).toEqual([g('Mil', 'hesaptan'), { ad: 'Mil (2)', deger: { ara: 'mil' } }]);
  });

  it('kişi değişince öncekinin hesabından okunan çizilmez, geç gelen cevabı da', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Birincinin')] }); hesap.kur();
    const { rerender } = ac({ profil: 'telefon' });
    await bekleSekmeler(['Tümü', 'Birincinin']);
    hesap.listeler.set(TABLO, []);
    rerender(<Ekran kisi={8} profil="telefon" />);
    expect(sekmeler()).toEqual(['Tümü']);
    await waitFor(() => { expect(hesap.istekler.map((i) => i.kisiId)).toEqual([7, 8]); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü']);

    const kapi = kapiKur();
    hesap.listeler.set(TABLO, [g('Birincinin')]);
    hesap.kapi = (i) => (i.kisiId === 7 ? kapi.bekle : undefined);
    const ikinci = ac({ profil: 'telefon' });
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(3); });
    hesap.listeler.set(TABLO, []);
    ikinci.rerender(<Ekran kisi={8} profil="telefon" />);
    kapi.ac();
    await dur();
    expect(sekmeler()).toEqual(['Tümü']);
  });

  it('hesap okunamazsa yalnız burada kaydedilenler çizilir, uyarı çıkmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Hesaptaki')] }); hesap.kur();
    hesap.red = () => yanit(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem bu cihazda yapılamaz.' });
    tarayiciya([g('Eski')]);
    ac({ profil: 'telefon' });
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü', burada('Eski')]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('kişi ad yazarken gelen liste kutuyu bozmaz; kutu kapanınca görünür', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Hesaptaki')] }); hesap.kur();
    const kapi = kapiKur();
    hesap.kapi = () => kapi.bekle;
    ac({ profil: 'telefon' });
    adYaz('Yarım');
    kapi.ac();
    await dur();
    expect([sekmeler(), kutu()?.value]).toEqual([['Tümü'], 'Yarım']);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await bekleSekmeler(['Tümü', 'Hesaptaki']);
  });

  it('sınır yalnız burada kaydedilenleri sayar; 12\'de neden yazar', async () => {
    const hesap = sahteHesap({ [TABLO]: Array.from({ length: 12 }, (_, i) => g(`H${String(i)}`)) }); hesap.kur();
    ac();
    await waitFor(() => { expect(sekmeler()).toHaveLength(13); });
    ac({ profil: 'telefon' });
    await waitFor(() => { expect(sekmeler()).toHaveLength(13); });
    for (let i = 0; i < 12; i += 1) {
      kaydet(`G${String(i)}`);
      await waitFor(() => { expect(sekmeler()).toHaveLength(14 + i); });
      await waitFor(() => { expect(kutu()).toBeNull(); });
    }
    kaydet('Fazla');
    expect((await screen.findByRole('alert')).textContent).toBe('Bu listede en çok 12 görünüm saklanır, önce birini silin.');
    expect(sekmeler()).toHaveLength(25);
  });

  it('hesaba sığmayıp burada kalan ada kaydetmek onu yeniler, ikinci kez çizilmez', async () => {
    const hesap = sahteHesap(); hesap.kur();
    localStorage.setItem(anahtar('gorunum-kalan'), JSON.stringify([g('Kalan', 'eski')]));
    ac({ profil: 'telefon' });
    await bekleSekmeler(['Tümü', burada('Kalan')]);
    kaydet('Kalan');
    await waitFor(() => { expect(kutu()).toBeNull(); });
    expect(sekmeler()).toEqual(['Tümü', burada('Kalan')]);
    expect(depodaki(anahtar('gorunumler'))).toEqual([{ ad: 'Kalan', deger: { ara: 'mil' } }]);
  });

  it('dar ekranda sütun düzeni ne ekrandan ne de hesaptakinin eski kopyasından alınır; burada düzenle kaydedilmişse o durur', async () => {
    const duzen = { gizli: ['raf'], duzen: { sira: ['no'] } };
    const hesap = sahteHesap({ [TABLO]: [{ ad: 'Geniş', deger: { ara: 'hesaptan', ...duzen } }] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'Geniş']);
    // Tablet: geniş ekranda burada kaydedilen, ekranın düzenini taşır.
    simdiki = { ara: 'tablet', ...duzen };
    ac({ profil: 'telefon' });
    kaydet('Tabletten');
    await waitFor(() => { expect(kutu()).toBeNull(); });
    telefonEkrani();
    ac({ profil: 'telefon' });
    await bekleSekmeler(['Tümü', 'Geniş', burada('Tabletten')]);
    simdiki = { ara: 'cep', gizli: ['ad'], duzen: { sira: [] } };
    for (const ad of ['Geniş', 'Tabletten']) {
      kaydet(ad);
      await waitFor(() => { expect(kutu()).toBeNull(); });
    }
    expect(depodaki(anahtar('gorunumler'))).toEqual([{ ad: 'Geniş', deger: { ara: 'cep' } }, { ad: 'Tabletten', deger: { ara: 'cep', ...duzen } }]);
  });

  it('burada kaydedilip silinen ad, cihaz Tam profile dönünce hesaptaki aynı adlıya dokunmaz, taşınacak bir şey de kalmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Mil', 'hesaptan')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'Mil']);
    ac({ profil: 'telefon' });
    kaydet('Mil');
    await bekleSekmeler(['Tümü', 'Mil', burada('Mil')]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Görünümü sil: Mil' }).at(-1)!);
    await bekleSekmeler(['Tümü', 'Mil']);
    ac();
    await bekleSekmeler(['Tümü', 'Mil']);
    expect(hesap.liste(TABLO)).toEqual([g('Mil', 'hesaptan')]);
    expect(hesap.istekler.every((i) => i.uc === 'oku')).toBe(true);
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1');
  });

  it('Tam profilde hesaba sığmayanı silmek, hesaptaki aynı adlının sekmesini kaldırmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Mil', 'hesaptan')] }); hesap.kur();
    localStorage.setItem(anahtar('gorunum-tasindi'), '1');
    localStorage.setItem(anahtar('gorunum-kalan'), JSON.stringify([g('Mil', 'sığmayan')]));
    ac();
    await bekleSekmeler(['Tümü', 'Mil', burada('Mil')]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Görünümü sil: Mil' }).at(-1)!);
    await waitFor(() => { expect(sekmeler()).not.toContain(burada('Mil')); });
    expect(sekmeler()).toEqual(['Tümü', 'Mil']);
    expect(hesap.istekler.map((i) => i.uc)).toEqual(['oku']);
  });
});

describe('telefonda sütun düzeni', () => {
  const BILGISAYAR = { ara: 'mil', gizli: ['raf'], duzen: { sira: ['no'] } };
  it('gizleme ve düzen uygulanmaz, yeni kayda yazılmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [{ ad: 'Geniş', deger: BILGISAYAR }] }); hesap.kur();
    telefonEkrani();
    ac();
    await bekleSekmeler(['Tümü', 'Geniş']);
    fireEvent.click(sekme('Geniş')!);
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'mil' });
    simdiki = { ara: 'cep', gizli: ['ad'], duzen: { sira: [] } };
    kaydet('Cepten');
    await waitFor(() => { expect(hesap.liste(TABLO)[1]).toEqual({ ad: 'Cepten', deger: { ara: 'cep' } }); });
  });

  it('var olan ada kaydederken bilgisayarın o anki düzeni korunur; hesap okunamazsa kaydedilmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [{ ad: 'Geniş', deger: BILGISAYAR }] }); hesap.kur();
    telefonEkrani();
    ac();
    await bekleSekmeler(['Tümü', 'Geniş']);
    // Telefon açıkken bilgisayarda düzen değişti.
    const yeni = { gizli: ['raf', 'lot'], duzen: { sira: ['ad', 'no'] } };
    hesap.listeler.set(TABLO, [{ ad: 'Geniş', deger: { ara: 'eski', ...yeni } }]);
    simdiki = { ara: 'cep', gizli: [], duzen: {} };
    kaydet('Geniş');
    await waitFor(() => { expect(hesap.liste(TABLO)).toEqual([{ ad: 'Geniş', deger: { ara: 'cep', ...yeni } }]); });
    await waitFor(() => { expect(kutu()).toBeNull(); });
    hesap.red = (i) => (i.uc === 'oku' ? yanit(500, { kod: 'SUNUCU', mesaj: 'Okunamadı.' }) : null);
    const once = hesap.sayi('kaydet');
    kaydet('Geniş');
    expect((await screen.findByRole('alert')).textContent).toBe('Okunamadı.');
    expect(hesap.sayi('kaydet')).toBe(once);
  });
});

it('iki okumanın cevabı ters sırada gelirse yeni okumanın listesi durur', async () => {
  telefonEkrani();
  const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
  const kapi = kapiKur();
  let ilk = true;
  hesap.kapi = (i) => { if (i.uc !== 'oku' || !ilk) return undefined; ilk = false; return kapi.bekle; };
  localStorage.setItem(anahtar('gorunum-tasindi'), '1');
  ac();
  await waitFor(() => { expect(hesap.sayi('oku')).toBe(1); });
  // Telefon kaydetmeden önce yeniden okur; kayıt düşer, okunan liste kutu kapanınca görünür.
  hesap.listeler.set(TABLO, [g('A'), g('B')]);
  hesap.red = (i) => (i.uc === 'kaydet' ? yanit(422, { kod: 'GECERSIZ', mesaj: 'Olmadı.' }) : null);
  kaydet('Yeni');
  await screen.findByText('Olmadı.');
  kapi.ac();
  await dur();
  fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
  expect(sekmeler()).toEqual(['Tümü', 'A', 'B']);
});

it('oturumdaki kişi değişince önceki kişinin görünümü çizilmez', async () => {
  const hesap = sahteHesap({ [TABLO]: [g('Yedinin')] }); hesap.kur();
  const { rerender } = ac();
  await bekleSekmeler(['Tümü', 'Yedinin']);
  hesap.listeler.set(TABLO, [g('Sekizin')]);
  rerender(<Ekran kisi={8} />);
  expect(sekmeler()).toEqual(['Tümü']);
  await bekleSekmeler(['Tümü', 'Sekizin']);
});

it('önceki kişinin yarım kalan taşıması yeni kişinin hesabına gitmez; kendi açılışında geçer', async () => {
  const hesap = sahteHesap(); hesap.kur();
  tarayiciya([g('Yedinin')]);
  let kesik = true;
  hesap.red = (i) => { if (i.uc === 'tasi' && kesik) { kesik = false; throw new TypeError('Failed to fetch'); } return null; };
  const { rerender } = ac();
  await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
  rerender(<Ekran kisi={8} />);
  // Yeniden deneme bir saniye sonradır.
  await new Promise((r) => { setTimeout(r, 1300); });
  expect(hesap.sayi('tasi')).toBe(1);
  expect(hesap.liste(TABLO)).toEqual([]);
  expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBeNull();
  ac();
  await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['Yedinin']); });
});

it('sunucunun tanımadığı liste adı geliştirmede hemen düşer', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const ad of ['Stok', 'stok kartlar', 'satış']) expect(() => ac({ tablo: ad }), ad).toThrow(/Liste adı kurala uymuyor/);
  vi.restoreAllMocks();
});

describe('öteki sekmede başkası girince (PRF-15)', () => {
  it('taşınmamış görünüm onun hesabına gitmez, kopyası ve bekleyişi durur; kendi oturumunda geçer', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Sekizin')] }); hesap.kur();
    hesap.kisi = 8;
    tarayiciya([g('Yedinin')]);
    ac();
    await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
    await dur();
    expect(hesap.adlar(TABLO)).toEqual(['Sekizin']);
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBeNull();
    expect(sekmeler()).toEqual(['Tümü', 'Yedinin']);
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['Yedinin']);

    hesap.kisi = 7;
    hesap.listeler.clear();
    ac();
    await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['Yedinin']); });
    await bekleSekmeler(['Tümü', 'Yedinin']);
  });

  it('listesi okunmaz; kaydetmek ve silmek nedenini yazar, iki kişinin görünümü de değişmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Yedinin')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'Yedinin']);
    hesap.kisi = 8;
    hesap.listeler.set(TABLO, [g('Sekizin')]);
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(2); });
    await dur();
    expect(sekmeler()).toEqual(['Tümü', 'Yedinin']);
    fireEvent.click(sekme('Görünümü sil: Yedinin')!);
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(/^Yedinin: Bu tarayıcıda başka biri oturum açmış/); });
    kaydet('Yeni');
    await screen.findByText('Bu tarayıcıda başka biri oturum açmış. Sayfayı yenileyin.');
    expect(sekmeler()).toEqual(['Tümü', 'Yedinin']);
    expect(hesap.adlar(TABLO)).toEqual(['Sekizin']);
  });
});

describe('5240: kopya, işaret ve kişi ayrımı', () => {
  // Bellek boşalmadan yeniden açılan liste (sayfa yenilenmedi).
  const yenidenAc = (o: EkranOzellikleri = {}) => { cleanup(); return render(<Ekran {...o} />); };

  it('taşınmadan önce telefon ekranında yapılan kayıt, hesaba geçmemiş görünümleri kopyadan silmez', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('Hesaptaki')] }); hesap.kur();
    tarayiciya([g('Taşınmamış')]);
    hesap.red = (i) => (i.uc === 'tasi' ? yanit(404) : null);
    telefonEkrani();
    ac();
    await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
    kaydet('Cepten');
    await waitFor(() => { expect(kutu()).toBeNull(); });
    expect(sekmeler()).toEqual(['Tümü', 'Taşınmamış', 'Cepten']);
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['Taşınmamış', 'Cepten']);
  });

  it('hesaba geçmiş cihaz Telefon profiline alınıp geri dönünce orada kaydedilen de hesaba geçer', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A']);
    expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1');
    ac({ profil: 'telefon' });
    kaydet('Cepten');
    await bekleSekmeler(['Tümü', 'A', burada('Cepten')]);
    kaydet('İkinci');
    await bekleSekmeler(['Tümü', 'A', burada('Cepten'), burada('İkinci')]);
    ac();
    await waitFor(() => { expect(hesap.adlar(TABLO)).toEqual(['A', 'Cepten', 'İkinci']); });
    await bekleSekmeler(['Tümü', 'A', 'Cepten', 'İkinci']);
  });

  it('öteki sekme taşıdıysa bu sekme yeniden taşımaz: hesapta silinen geri gelmez', async () => {
    const hesap = sahteHesap(); hesap.kur();
    tarayiciya([g('Silinen'), g('Kalan')]);
    hesap.red = (i) => (i.uc === 'tasi' ? yanit(404) : null);
    ac();
    await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
    await dur();
    // Öteki sekme taşıdı, kişi orada birini sildi.
    hesap.red = null;
    localStorage.setItem(anahtar('gorunum-tasindi'), '1');
    hesap.listeler.set(TABLO, [g('Kalan')]);
    yenidenAc();
    await bekleSekmeler(['Tümü', 'Kalan']);
    expect(hesap.sayi('tasi')).toBe(1);
  });

  it('kişi taşıma sürerken değişirse önceki kişinin okuması gitmez; yeni kişinin görünümü onun kopyasına yazılmaz', async () => {
    const hesap = sahteHesap(); hesap.kur();
    tarayiciya([g('Yedinin')]);
    const kapi = kapiKur();
    hesap.kapi = (i) => (i.uc === 'tasi' ? kapi.bekle : undefined);
    const { rerender } = ac();
    await waitFor(() => { expect(hesap.sayi('tasi')).toBe(1); });
    hesap.listeler.set(TABLO, [g('Sekizin')]);
    rerender(<Ekran kisi={8} />);
    await bekleSekmeler(['Tümü', 'Sekizin']);
    const once = hesap.sayi('oku');
    kapi.ac();
    await dur();
    expect(hesap.sayi('oku')).toBe(once);
    expect(depodaki(anahtar('gorunumler')).map((k) => k.ad)).toEqual(['Yedinin']);
  });

  it('kutusu kapatılan kayıt başarısız olursa neden yine yazar', async () => {
    const hesap = sahteHesap(); hesap.kur();
    ac();
    const kapi = kapiKur();
    hesap.kapi = (i) => (i.uc === 'kaydet' ? kapi.bekle.then(() => { throw new TypeError('Failed to fetch'); }) : undefined);
    kaydet('Kapanan');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    kapi.ac();
    expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toMatch(/^Kapanan: /);
  });

  it('aynı listeyi çizen iki şerit ve hemen yeniden açılan liste hesabı bir kez okur', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A')] }); hesap.kur();
    ac();
    render(<Ekran />);
    await bekleSekmeler(['Tümü', 'A', 'Tümü', 'A']);
    yenidenAc();
    await dur();
    expect(hesap.sayi('oku')).toBe(1);
  });

  it('ikinci taşımada sığmayan, ilk taşımadan kalanın üstüne yazılmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: Array.from({ length: 12 }, (_, i) => g(`H${String(i)}`)) }); hesap.kur();
    localStorage.setItem(anahtar('gorunum-kalan'), JSON.stringify([g('İlk kalan')]));
    ac({ profil: 'telefon' });
    kaydet('Cepten');
    await waitFor(() => { expect(kutu()).toBeNull(); });
    ac();
    await waitFor(() => { expect(localStorage.getItem(anahtar('gorunum-tasindi'))).toBe('1'); });
    await waitFor(() => { expect(depodaki(anahtar('gorunum-kalan')).map((k) => k.ad)).toEqual(['İlk kalan', 'Cepten']); });
  });

  it('Telefon profilinden dönen cihaz, bu arada hesapta silineni geri getirmez; orada kaydedilen kaybolmaz', async () => {
    const hesap = sahteHesap({ [TABLO]: [g('A'), g('B')] }); hesap.kur();
    ac();
    await bekleSekmeler(['Tümü', 'A', 'B']);
    ac({ profil: 'telefon' });
    kaydet('Cepten');
    await bekleSekmeler(['Tümü', 'A', 'B', burada('Cepten')]);
    hesap.listeler.set(TABLO, [g('B')]);
    ac();
    await waitFor(() => { expect(hesap.sayi('oku')).toBe(3); });
    await waitFor(() => { expect(sekme('A')).toBeNull(); });
    expect(hesap.adlar(TABLO)).not.toContain('A');
    expect(sekmeler().some((x) => x?.startsWith('Cepten'))).toBe(true);
  });
});
