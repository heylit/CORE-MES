import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { BirimSecenekleriCevabi, MalzemeSecenegi, MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { yapistirilanKalemler } from './kalem-yapistir.ts';
import { KART_ONAY_IPUCU } from './MalzemeSecici.tsx';
import { rotalar } from './rotalar.tsx';

// 5044: kalem kodla girilir; tam kod kartı kendiliğinden seçer, karta bağlanmamış kod kaydı durdurur. Veriler uydurmadır (ORN-).
const kart = (no: number, kod: string, ek: Partial<MalzemeSecenegi> = {}): MalzemeSecenegi => ({
  no, kod, ad: `Ad ${kod}`, tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null, ...ek,
});
const rev = (yururlukte: boolean) => ({ etiket: yururlukte ? 'R02' : 'R01', yururlukte, yururluktekiNo: 62, yururluktekiKodu: 'ORN-R2', yururluktekiEtiketi: 'R02' });
const KARTLAR: MalzemeSecenegi[] = [
  kart(61, 'ORN-R1', { revizyon: rev(false) }), kart(62, 'ORN-R2', { revizyon: rev(true) }), kart(71, 'ORN-TASLAK', { onayBekliyor: true }), kart(81, 'ORN-KILO', { birim: 'kg' }),
  kart(100, 'ORN-A100', { aciklamalar: ['Kart aciklamasi'] }), kart(200, 'ORN-A200'), kart(300, 'ORN-A300'), kart(12, 'ORN-I12'),
  kart(41, 'ORN-CIFT'), kart(42, 'ORN-CIFT', { onayBekliyor: true }), kart(51, 'ORN-IKI'), kart(52, 'ORN-IKI'),
  // "S-1" bu kodların hepsinin içinde geçer ve sıralamada sona düşer: ilk sayfada yoktur.
  ...Array.from({ length: 60 }, (_, i) => kart(1000 + i, `ORN-${String(i).padStart(2, '0')}S-1`)), kart(9, 'S-1'),
];
const FIRMALAR = { firmalar: [{ id: 7, kod: 'ORN-7', ad: 'ORN Musteri', tur: 'musteri', paraBirimi: 'TRY', vadeGunu: null }] } satisfies FirmaSecimCevabi;
const YANIT = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });
const YAZAR: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'siparisler.rfq-yaz'];

interface Ayar { beklet?: Record<string, Promise<void>>; hatali?: Set<string>; islemler?: Islem[]; ret?: { kod: string; mesaj: string; alan: string } }
function kur({ beklet = {}, hatali = new Set(), islemler = YAZAR, ret }: Ayar = {}) {
  const yazmalar: { yol: string; govde: { satirlar: Record<string, unknown>[] } }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return YANIT(200, { kullanici: { id: 3, ad: 'ORN Yazar', islemler } });
    if (s?.method === 'POST') { yazmalar.push({ yol, govde: JSON.parse(String(s.body)) as never }); return ret === undefined ? YANIT(409, { kod: 'CAKISMA', mesaj: 'deneme' }) : YANIT(400, { ...ret, alanlar: [{ alan: ret.alan, mesaj: ret.mesaj }] }); }
    if (yol.startsWith('/musteri-tedarikci/firmalar/secim')) return YANIT(200, FIRMALAR);
    if (yol.startsWith('/siparisler/rfq?')) return YANIT(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
    if (yol === '/siparisler/birim-secenekleri') return YANIT(200, { birimler: [{ kod: 'adet', logo: 'ADET' }, { kod: 'kg', logo: 'KG' }] } satisfies BirimSecenekleriCevabi);
    if (yol === '/siparisler/odeme-secenekleri') return YANIT(200, { secenekler: [] });
    if (yol.startsWith('/siparisler/malzeme-secenekleri')) {
      const p = new URLSearchParams(yol.split('?')[1]);
      const ara = p.get('ara') ?? '';
      const sayfa = Number(p.get('sayfa') ?? '1');
      await beklet[ara];
      if (hatali.has(ara)) return YANIT(500, { kod: 'SUNUCU', mesaj: 'deneme' });
      const duz = (k: string) => k.replace(/[iıİ]/g, 'I').toUpperCase();
      const uyan = KARTLAR.filter((k) => duz(k.kod).includes(duz(ara))).sort((a, b) => a.kod.localeCompare(b.kod));
      return YANIT(200, { satirlar: uyan.slice((sayfa - 1) * 50, sayfa * 50), toplam: uyan.length, sayfa, sayfaBoyu: 50 } satisfies MalzemeSecenekleriCevabi);
    }
    return YANIT(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return yazmalar;
}
function ac(adres: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const kutu = (sira: number) => screen.getByRole('combobox', { name: new RegExp(`^Kalem ${String(sira)} malzeme kodu`) }) as HTMLInputElement;
const alan = (ad: RegExp) => screen.getByLabelText(ad) as HTMLInputElement;
const yaz = (o: HTMLElement, value: string) => { fireEvent.change(o, { target: { value } }); };
const tus = (o: HTMLElement, key: string) => { fireEvent.keyDown(o, { key }); };
const odakla = (o: HTMLElement) => { act(() => { o.focus(); }); };
const yapistir = (o: HTMLElement, value: string) => { fireEvent.input(o, { target: { value }, inputType: 'insertFromPaste' }); };
const etkinAd = () => document.activeElement?.closest('.tc-alan')?.querySelector('label')?.textContent ?? '';
const kodGir = (sira: number, kod: string) => { odakla(kutu(sira)); yaz(kutu(sira), kod); tus(kutu(sira), 'Enter'); };
// Kutudan Tab'la çıkış: odak ad kutusuna geçer.
const tabla = (sira: number) => { tus(kutu(sira), 'Tab'); odakla(alan(new RegExp(`^Kalem ${String(sira)} (malzeme adı|tanım)`))); };
const kapi = () => { let ac_ = () => {}; const p = new Promise<void>((c) => { ac_ = c; }); return { p, ac: () => { ac_(); } }; };
const ses = (ms = 40) => act(() => new Promise<void>((c) => { setTimeout(c, ms); }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5044 sipariş kaleminde malzeme kodu', () => {
  const formAc = async () => { ac('/siparisler/yeni'); await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }); };

  it('T1, T2: listeyi beklemeden Enter: yazılan kodun kartı seçilir, ad dolar, odak miktarda; küçük harf ve boşluk fark etmez', async () => {
    kur();
    await formAc();
    kodGir(1, ' orn-a100 ');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
    expect(kutu(1).value).toBe('ORN-A100');
    expect(etkinAd()).toMatch(/^Kalem 1 miktar/);
    expect(alan(/^Kalem 1 açıklama/).placeholder).toBe('Kart aciklamasi');
  });

  it('T1: Tab ile çıkınca da seçilir ve odak miktara iner; kişi başka alana geçtiyse odak çekilmez', async () => {
    const k = kapi();
    kur({ beklet: { 'ORN-A200': k.p } });
    await formAc();
    odakla(kutu(1)); yaz(kutu(1), 'ORN-A100'); tabla(1);
    await waitFor(() => expect(etkinAd()).toMatch(/^Kalem 1 miktar/));
    odakla(kutu(1)); yaz(kutu(1), 'ORN-A200'); tabla(1);
    odakla(alan(/^Kalem 1 termin/));
    k.ac();
    await waitFor(() => expect(kutu(1).value).toBe('ORN-A200'));
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A200'));
    expect(etkinAd()).toMatch(/^Kalem 1 termin/);
  });

  it('yapıştırılan kod Enter beklemeden kartı seçer', async () => {
    kur();
    await formAc();
    odakla(kutu(1)); yapistir(kutu(1), 'ORN-A300');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A300'));
  });

  it('T3: cevap gelmeden kod değişirse geç gelen kart seçilmez', async () => {
    const k = kapi();
    kur({ beklet: { 'ORN-A200': k.p } });
    await formAc();
    odakla(kutu(1)); yapistir(kutu(1), 'ORN-A200');
    yaz(kutu(1), 'ORN-A300');
    k.ac();
    await ses();
    expect([kutu(1).value, alan(/^Kalem 1 malzeme adı/).value]).toEqual(['ORN-A300', '']);
    tus(kutu(1), 'Enter');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A300'));
  });

  it('T4, T9: yarım kod tek sonuç olsa da kart seçmez; kutu söyler, kod silinmez ve kayıt gitmez', async () => {
    const yazmalar = kur();
    await formAc();
    kodGir(1, 'ORN-A10');
    expect(await screen.findByText('Bu kodda satılabilir kart yok; listeden seçin ya da kodu silin.')).toBeTruthy();
    expect([kutu(1).value, alan(/^Kalem 1 malzeme adı/).value]).toEqual(['ORN-A10', '']);
    fireEvent.click(screen.getByRole('button', { name: /^Taslak aç/ }));
    await ses();
    expect(yazmalar).toHaveLength(0);
    expect(kutu(1).getAttribute('aria-invalid')).toBe('true');
  });

  it('T6: "i" ve "ı" ile yazılan kod I harfli kartı bulur', async () => {
    kur();
    await formAc();
    kodGir(1, 'orn-i12');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-I12'));
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-A100'));
    kodGir(1, 'ORN-ı12');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-I12'));
  });

  it('T7: tam kod ilk sonuç sayfasında değilse sonraki sayfada bulunur', async () => {
    kur();
    await formAc();
    kodGir(1, 'S-1');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad S-1'));
  });

  it('T8: aynı kodda kullanımdaki kart onay bekleyene yeğlenir; iki kullanımdaki kartta seçim kişinindir', async () => {
    const yazmalar = kur();
    await formAc();
    kodGir(1, 'ORN-IKI');
    expect(await screen.findByText('Bu kodda birden çok kart var; listeden seçin.')).toBeTruthy();
    expect(alan(/^Kalem 1 malzeme adı/).value).toBe('');
    kodGir(1, 'ORN-CIFT');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-CIFT'));
    expect(yazmalar).toHaveLength(0);
    await siparisiDoldur();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: 41 });
  });

  const siparisiDoldur = async () => {
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Termin( \*)?$/), '2099-12-31');
    yaz(alan(/^Kalem 1 miktar/), '2');
  };

  it('5502: kalem listesinin bütününe verilen ret siparişin başında yazar, girilenler durur', async () => {
    const yazmalar = kur({ ret: { kod: 'DOGRULAMA', mesaj: 'ORN liste reddi', alan: 'satirlar' } });
    await formAc();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
    await siparisiDoldur();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(await screen.findByText('ORN liste reddi')).toBeTruthy();
    expect(kutu(1).value).toBe('ORN-A100');
  });

  it('T10, T23: eski kart seçiliyken yazılan yeni kod çözülmeden kayıt gitmez; çözülünce yeni kart gider, soluk kart açıklaması gitmez', async () => {
    const k = kapi();
    const yazmalar = kur({ beklet: { 'ORN-A200': k.p } });
    await formAc();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
    await siparisiDoldur();
    odakla(kutu(1)); yaz(kutu(1), 'ORN-A200');
    fireEvent.click(screen.getByRole('button', { name: /^Taslak aç/ }));
    expect(await screen.findByText('Kod karta bağlanmadı; listeden seçin ya da kodu silin.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    tus(kutu(1), 'Enter'); tabla(1); k.ac();
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A200'));
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: 200, miktar: '2', aciklama: null });
  });

  it('T11: arama hata verince "kart yok" yazmaz; Enter yeniden dener', async () => {
    const hatali = new Set(['ORN-A100']);
    kur({ hatali });
    await formAc();
    odakla(kutu(1)); yapistir(kutu(1), 'ORN-A100');
    expect(await screen.findByText('Kod kontrol edilemedi; Enter ile yeniden deneyin.')).toBeTruthy();
    expect(screen.queryByText(/Bu kodda satılabilir kart yok/)).toBeNull();
    hatali.clear();
    tus(kutu(1), 'Enter');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
  });

  it('T14: siparişte boşaltılan kod kutudan çıkınca kartın koduna döner', async () => {
    kur();
    await formAc();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-A100'));
    odakla(kutu(1)); yaz(kutu(1), ''); tabla(1);
    expect([kutu(1).value, alan(/^Kalem 1 malzeme adı/).value]).toEqual(['ORN-A100', 'Ad ORN-A100']);
  });

  it('T15, T17: Enter formu göndermez; dolu son kalemde tek yeni kalem açar, boş kalemde açmaz; geç çözülen kart yeni kaleme yazılanı silmez', async () => {
    const k = kapi();
    const yazmalar = kur({ beklet: { 'ORN-A100': k.p } });
    await formAc();
    kodGir(1, 'ORN-A100');
    expect(etkinAd()).toMatch(/^Kalem 1 miktar/);
    yaz(alan(/^Kalem 1 miktar/), '5');
    tus(alan(/^Kalem 1 miktar/), 'Enter');
    expect(etkinAd()).toMatch(/^Kalem 2 malzeme kodu/);
    yaz(kutu(2), 'ORN-A3');
    k.ac();
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
    expect([alan(/^Kalem 1 miktar/).value, kutu(2).value, etkinAd().slice(0, 21)]).toEqual(['5', 'ORN-A3', 'Kalem 2 malzeme kodu *'.slice(0, 21)]);
    yaz(kutu(2), '');
    tus(alan(/^Kalem 2 miktar/), 'Enter');
    expect(document.querySelectorAll('.tc-kt-kalem')).toHaveLength(2);
    expect(yazmalar).toHaveLength(0);
  });

  it('T17: art arda okutulan iki kod aynı anda çözülünce ikisi de kendi kalemine girer', async () => {
    const k = kapi();
    kur({ beklet: { 'ORN-A100': k.p, 'ORN-A200': k.p } });
    await formAc();
    kodGir(1, 'ORN-A100');
    yaz(alan(/^Kalem 1 miktar/), '5');
    tus(alan(/^Kalem 1 miktar/), 'Enter');
    kodGir(2, 'ORN-A200');
    k.ac();
    await waitFor(() => expect(alan(/^Kalem 2 malzeme adı/).value).toBe('Ad ORN-A200'));
    expect([alan(/^Kalem 1 malzeme adı/).value, alan(/^Kalem 1 miktar/).value]).toEqual(['Ad ORN-A100', '5']);
  });

  it('T12, T13: eski revizyonun kodu yürürlüktekini seçer; onay bekleyen kart uyarısıyla seçilir', async () => {
    kur();
    await formAc();
    kodGir(1, 'ORN-R1');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-R2'));
    expect(screen.getByRole('button', { name: 'Eski revizyonu kullan' })).toBeTruthy();
    expect(screen.queryAllByText(KART_ONAY_IPUCU)).toHaveLength(0);
    kodGir(1, 'ORN-TASLAK');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-TASLAK'));
    expect(screen.getAllByText(KART_ONAY_IPUCU).length).toBeGreaterThan(0);
  });

  it('5502: Ctrl+Enter kalemden de kaydeder, yeni kalem açmaz; ok tuşu aynı sütunda kalemler arasında gezer; hazır gün termini doldurur', async () => {
    const yazmalar = kur();
    await formAc();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100'));
    yaz(alan(/^Kalem 1 miktar/), '5');
    odakla(alan(/^Kalem 1 miktar/)); tus(alan(/^Kalem 1 miktar/), 'Enter');
    expect(document.querySelectorAll('.tc-kt-kalem')).toHaveLength(2);
    odakla(alan(/^Kalem 1 miktar/)); tus(alan(/^Kalem 1 miktar/), 'ArrowDown');
    expect(document.activeElement).toBe(alan(/^Kalem 2 miktar/));
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 2 sil' }));
    await siparisiDoldur();
    const termin = () => alan(/^Termin( \*)?$/).value;
    const once = termin();
    fireEvent.click(screen.getByRole('button', { name: '60' }));
    expect(termin()).not.toBe(once);
    expect(screen.getByLabelText<HTMLInputElement>('Termin süresi (gün)').value).toBe('60');
    fireEvent.keyDown(alan(/^Kalem 1 miktar/), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(document.querySelectorAll('.tc-kt-kalem').length).toBeLessThanOrEqual(1);
  });

  it('5502: kod kutusunda Shift+Enter öncekine döner, ilerletmez ve yeni kalem açmaz', async () => {
    kur();
    await formAc();
    odakla(kutu(1));
    fireEvent.keyDown(kutu(1), { key: 'Enter', shiftKey: true });
    const o = document.activeElement!;
    expect(o).not.toBe(kutu(1));
    expect(o.compareDocumentPosition(kutu(1)) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    // Okla gelinen seçenek Shift+Enter'da seçilmez.
    odakla(kutu(1)); yaz(kutu(1), 'ORN-A');
    await screen.findByRole('option', { name: /ORN-A300/ });
    tus(kutu(1), 'ArrowDown');
    fireEvent.keyDown(kutu(1), { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(o);
    expect(kutu(1).value).toBe('ORN-A');
    expect(alan(/^Kalem 1 malzeme adı/).value).toBe('');
    expect(document.querySelectorAll('.tc-kt-kalem')).toHaveLength(1);
  });

  it('T16: seçim kutusunda Enter yeni kalem açmaz ve kaydetmez, sıradaki alana geçer', async () => {
    const yazmalar = kur();
    await formAc();
    yaz(alan(/^Kalem 1 miktar/), '5');
    odakla(alan(/^Kalem 1 karşılama/)); tus(alan(/^Kalem 1 karşılama/), 'Enter');
    expect(document.querySelectorAll('.tc-kt-kalem')).toHaveLength(1);
    expect(document.activeElement).not.toBe(alan(/^Kalem 1 karşılama/));
    expect(yazmalar).toHaveLength(0);
  });

  it('T5: ad kutusuna yazılan metin kaydedilmez; çıkınca kartın adı döner', async () => {
    kur();
    await formAc();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-A100'));
    const ad = alan(/^Kalem 1 malzeme adı/);
    odakla(ad); yaz(ad, 'baska'); odakla(alan(/^Kalem 1 termin/));
    expect([kutu(1).value, ad.value]).toEqual(['ORN-A100', 'Ad ORN-A100']);
  });
});

describe('5044 kalemin alt satırı', () => {
  // jsdom ölçü vermez: 11 harften uzun değer kutusuna sığmıyor sayılır.
  const olcuKur = () => {
    const uzunluk = (o: Element) => (o instanceof HTMLInputElement ? o.value : o.textContent).length;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(11);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function olc(this: HTMLElement) { return uzunluk(this); });
  };
  afterEach(() => { vi.restoreAllMocks(); });
  const ek = () => document.querySelector<HTMLElement>('.tc-spk-ek');

  it('sığmayan ad ve yazılan açıklama satırın altında tam okunur; sığınca satır yer tutmaz', async () => {
    olcuKur();
    kur();
    ac('/siparisler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    expect(ek()?.hidden).toBe(true);
    kodGir(1, 'S-1');
    await waitFor(() => expect(kutu(1).value).toBe('S-1'));
    expect(ek()?.hidden).toBe(true);
    kodGir(1, 'ORN-00S-1');
    await waitFor(() => expect(ek()?.textContent).toBe('Ad ORN-00S-1'));
    expect(ek()?.hidden).toBe(false);
    yaz(alan(/^Kalem 1 açıklama/), 'ORN uzun aciklama');
    expect(ek()?.textContent).toBe('Ad ORN-00S-1 · ORN uzun aciklama');
  });

  it('"Aynı" dışında seçilen proje sütunda kısalsa da adıyla okunur', async () => {
    kur();
    ac('/siparisler/teklifler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    fireEvent.change(alan(/^Kalem 1 proje/), { target: { value: 'yeni' } });
    expect(ek()?.textContent).toBe('Proje: Ayrı yeni proje');
    yaz(alan(/^Kalem 1 tanım/), 'ORN ozel parca');
    expect(ek()?.textContent).toBe('Kartsız kalem: siparişe dönüşmeden malzeme seçilir. · Proje: Ayrı yeni proje');
  });
});

describe('5044 teklif ve RFQ kaleminde malzeme kodu', () => {
  it('T26, T27: karta bağlanmayan kod teklifi de durdurur; kart kodu boşaltılınca kart gider, tanım kalır', async () => {
    const yazmalar = kur();
    ac('/siparisler/teklifler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Konu/), 'ORN ihtiyac');
    yaz(alan(/^Kalem 1 miktar/), '3');
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 tanım/).value).toBe('Ad ORN-A100'));
    odakla(kutu(1)); yaz(kutu(1), 'ORN-YOK'); tabla(1);
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    await ses();
    expect(yazmalar).toHaveLength(0);
    odakla(kutu(1)); yaz(kutu(1), ''); tabla(1);
    expect([kutu(1).value, alan(/^Kalem 1 tanım/).value]).toEqual(['', 'Ad ORN-A100']);
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: null, tanim: 'Ad ORN-A100', miktar: '3', birim: 'adet' });
  });

  it('T28: RFQ girişinde de tam kod kartı seçer, yarım kod seçmez', async () => {
    kur();
    ac('/siparisler/rfq/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    kodGir(1, 'ORN-A10');
    expect(await screen.findByText(/Bu kodda satılabilir kart yok/)).toBeTruthy();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 tanım/).value).toBe('Ad ORN-A100'));
  });

  it('T27, T28: RFQ\'da da karta bağlanmayan kod kaydı durdurur; kod boşaltılınca kart gider, tanım ve kartın birimi kalır', async () => {
    const yazmalar = kur();
    ac('/siparisler/rfq/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Müşteri RFQ no/), 'ORN-RFQ-1');
    yaz(alan(/^Konu/), 'ORN ihtiyac');
    yaz(alan(/^Kalem 1 miktar/), '3');
    kodGir(1, 'ORN-KILO');
    await waitFor(() => expect(alan(/^Kalem 1 tanım/).value).toBe('Ad ORN-KILO'));
    odakla(kutu(1)); yaz(kutu(1), 'ORN-YOK'); tabla(1);
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç (1 eksik)" }));
    await ses();
    expect(yazmalar).toHaveLength(0);
    odakla(kutu(1)); yaz(kutu(1), ''); tabla(1);
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect((yazmalar[0]?.govde as unknown as { kalemler: unknown[] }).kalemler[0]).toMatchObject({ malzemeNo: null, tanim: 'Ad ORN-KILO', miktar: '3', birim: 'kg' });
  });

  it('T27: teklifte kod boşaltılınca kartın birimi kalır', async () => {
    kur();
    ac('/siparisler/teklifler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    kodGir(1, 'ORN-KILO');
    await waitFor(() => expect(alan(/^Kalem 1 tanım/).value).toBe('Ad ORN-KILO'));
    odakla(kutu(1)); yaz(kutu(1), ''); tabla(1);
    await waitFor(() => expect(alan(/^Kalem 1 birim( \*)?$/).value).toBe('kg'));
  });
});

describe('5044 D3: teklif kaleminin açıklaması ve müşteri kodu', () => {
  const teklifAc = async (ayar?: Ayar) => {
    const yazmalar = kur(ayar);
    ac('/siparisler/teklifler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Konu/), 'ORN ihtiyac');
    yaz(alan(/^Kalem 1 tanım/), 'ORN ozel parca');
    yaz(alan(/^Kalem 1 miktar/), '3');
    return yazmalar;
  };
  const kaydet = async () => { fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ })); await ses(); };

  it('5502: kalem listesinin bütününe verilen ret teklifin başında yazar, girilenler durur', async () => {
    const yazmalar = await teklifAc({ ret: { kod: 'DOGRULAMA', mesaj: 'ORN liste reddi', alan: 'satirlar' } });
    await kaydet();
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(await screen.findByText('ORN liste reddi')).toBeTruthy();
    expect(alan(/^Kalem 1 tanım/).value).toBe('ORN ozel parca');
  });

  it('kartı bulunmayan kod, arama bitince müşteri kodu olarak kaydedilir ve bu kalemin altında yazar; yazılan açıklama gider', async () => {
    const yazmalar = await teklifAc();
    kodGir(1, ' ORN-MK-1 ');
    expect(await screen.findByText(/Kartı yok: ORN-MK-1 müşteri kodu olarak kaydedilir/)).toBeTruthy();
    yaz(alan(/^Kalem 1 açıklama/), ' Sert eloksal ');
    await kaydet();
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: null, tanim: 'ORN ozel parca', musteriKodu: 'ORN-MK-1', aciklama: 'Sert eloksal' });
  });

  it('arama sürerken, düşünce ya da birden çok kart bulununca kod müşteri kodu sayılmaz, kayıt durur', async () => {
    let birak = () => {};
    const yazmalar = await teklifAc({ beklet: { 'ORN-GEC': new Promise<void>((r) => { birak = r; }) }, hatali: new Set(['ORN-DUSEN']) });
    kodGir(1, 'ORN-GEC');
    await kaydet();
    expect(yazmalar).toHaveLength(0);
    birak();
    expect(await screen.findByText(/Kartı yok: ORN-GEC/)).toBeTruthy();
    for (const kod of ['ORN-DUSEN', 'ORN-IKI']) {
      kodGir(1, kod);
      await ses();
      await kaydet();
      expect(yazmalar).toHaveLength(0);
      expect(screen.queryByText(/müşteri kodu olarak kaydedilir/)).toBeNull();
    }
  });

  it('60 karakteri aşan müşteri kodu ve 400 karakteri aşan açıklama kendi kutusunda yazar, kayıt gitmez', async () => {
    const yazmalar = await teklifAc();
    kodGir(1, 'K'.repeat(61));
    await screen.findByText(/müşteri kodu olarak kaydedilir/);
    yaz(alan(/^Kalem 1 açıklama/), 'x'.repeat(401));
    await kaydet();
    expect([yazmalar.length, screen.queryAllByText('Müşteri kodu en çok 60 karakter.').length > 0, screen.queryAllByText('En çok 400 karakter.').length > 0]).toEqual([0, true, true]);
  });

  it('kartın açıklaması yalnız yer tutucudur, kaydedilmez; kart seçilirken yazılmış yanlış kod müşteri kodu olmaz', async () => {
    const yazmalar = await teklifAc();
    kodGir(1, 'ORN-YANLIS');
    await screen.findByText(/Kartı yok: ORN-YANLIS/);
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(alan(/^Kalem 1 açıklama/).placeholder).toBe('Kart aciklamasi'));
    await kaydet();
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: 100, aciklama: null, musteriKodu: null });
  });
});

describe('5044 D4: Excel\'den kalem yapıştırma', () => {
  const tablo = (o: HTMLElement, metin: string) => fireEvent.paste(o, { clipboardData: { getData: () => metin } });
  const acSiparis = async () => { ac('/siparisler/yeni'); await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }); };
  const kalemSayisi = () => document.querySelectorAll('.tc-kt-kalem').length;

  it('T33: tek hücre olağan yapıştırmadır; boş satır kalem açmaz, yalnız formun para birimi silinir', () => {
    expect(yapistirilanKalemler('ORN-A100', 'TRY')).toBeNull();
    expect(yapistirilanKalemler('ORN-A100\r\n', 'TRY')).toBeNull();
    expect(yapistirilanKalemler('ORN-A100\t5\t₺1.250,50\r\n\r\n ORN-A200 \t1 000\t12 EUR\r\n\t\t\r\n', 'TRY')).toEqual([
      { kod: 'ORN-A100', miktar: '5', fiyat: '1.250,50' }, { kod: 'ORN-A200', miktar: '1000', fiyat: '12EUR' },
    ]);
  });

  it('T32: üç satır üç kalem olur, kartlar çözülür, odak ilk miktarda; bulunmayan kod kendi satırında işaretlidir', async () => {
    kur();
    await acSiparis();
    odakla(kutu(1));
    expect(tablo(kutu(1), 'ORN-A100\t5\t10,5\nORN-YOK\t6\t\nORN-A300\t7\t12')).toBe(false);
    await waitFor(() => expect(alan(/^Kalem 3 malzeme adı/).value).toBe('Ad ORN-A300'));
    expect(kalemSayisi()).toBe(3);
    expect([1, 2, 3].map((i) => [kutu(i).value, alan(new RegExp(`^Kalem ${String(i)} miktar`)).value, alan(new RegExp(`^Kalem ${String(i)} birim fiyat`)).value]))
      .toEqual([['ORN-A100', '5', '10,5'], ['ORN-YOK', '6', ''], ['ORN-A300', '7', '12']]);
    expect(alan(/^Kalem 1 malzeme adı/).value).toBe('Ad ORN-A100');
    await waitFor(() => expect(kutu(2).getAttribute('aria-invalid')).toBe('true'));
    expect([kutu(1).getAttribute('aria-invalid'), kutu(3).getAttribute('aria-invalid')]).not.toContain('true');
    expect(etkinAd()).toMatch(/^Kalem 1 miktar/);
  });

  it('T33: okunamayan ve belirsiz sayı işaretlenir, kayıt gitmez', async () => {
    const yazmalar = kur();
    await acSiparis();
    tablo(kutu(1), 'ORN-A100\tabc\t12 EUR\nORN-A200\t1.250\t');
    // Kart arkada çözülünce kalem değişir ve alan hataları temizlenir; kaydet ondan sonra basılır.
    await waitFor(() => expect([1, 2].map((i) => alan(new RegExp(`^Kalem ${String(i)} malzeme adı`)).value)).toEqual(['Ad ORN-A100', 'Ad ORN-A200']));
    fireEvent.click(screen.getByRole('button', { name: /^Taslak aç/ }));
    expect(await screen.findAllByText('Sayı okunamadı; yalnız rakam yazın.')).toHaveLength(1);
    expect(screen.getByText('Fiyat EUR, form TRY; tutarı TRY olarak yazın.')).toBeTruthy();
    expect(screen.getAllByText(/^Noktanın binlik mi ondalık mı/)).toHaveLength(1);
    expect(yazmalar).toHaveLength(0);
  });

  it('T33: İngilizce biçimli tablodaki 1,250 ve 1,250.5 sessizce okunmaz; virgülün ondalık olduğu belliyse sorulmaz', async () => {
    const oku = (m: string) => (yapistirilanKalemler(m, 'TRY') ?? []).map((k) => [k.miktar, k.fiyat]);
    expect(oku('A\t1,250\t12\nB\t1,250,000\t145.50')).toEqual([['1.250', '12'], ['1.250.000', '145.50']]);
    expect(oku('A\t1,250\t145,50\nB\t2\t3')).toEqual([['1,250', '145,50'], ['2', '3']]);
    expect(oku('A\t1,250\t\nB\t0,125\t')).toEqual([['1,250', ''], ['0,125', '']]);
    expect(oku('A\t1,250\t1.250,125\n')).toEqual([['1,250', '1.250,125']]);
    const yazmalar = kur();
    await acSiparis();
    tablo(kutu(1), 'ORN-A100\t1,250\t1,250.5\nORN-A200\t3\t');
    await waitFor(() => expect([1, 2].map((i) => alan(new RegExp(`^Kalem ${String(i)} malzeme adı`)).value)).toEqual(['Ad ORN-A100', 'Ad ORN-A200']));
    fireEvent.click(screen.getByRole('button', { name: /^Taslak aç/ }));
    expect(await screen.findAllByText(/^Noktanın binlik mi ondalık mı/)).toHaveLength(1);
    expect(screen.getAllByText(/^Virgülden sonra nokta olmaz/)).toHaveLength(1);
    expect(yazmalar).toHaveLength(0);
  });

  it('T34: dolu kalem ezilmez, yapıştırılanlar altına girer; 200 sınırını aşan yapıştırma hiç eklenmez ve söylenir', async () => {
    kur();
    await acSiparis();
    kodGir(1, 'ORN-A100');
    await waitFor(() => expect(kutu(1).value).toBe('ORN-A100'));
    yaz(alan(/^Kalem 1 miktar/), '9');
    tablo(kutu(1), 'ORN-A200\t1\nORN-A300\t2');
    expect([kalemSayisi(), kutu(1).value, alan(/^Kalem 1 miktar/).value, kutu(2).value, kutu(3).value]).toEqual([3, 'ORN-A100', '9', 'ORN-A200', 'ORN-A300']);
    tablo(kutu(1), Array.from({ length: 198 }, () => 'ORN-A200\t1').join('\n'));
    expect(await screen.findByText('En çok 200 kalem olabilir; yapıştırılan 198 satırla 201 oluyor. Hiçbiri eklenmedi.')).toBeTruthy();
    expect(kalemSayisi()).toBe(3);
  });

  it('T34: fiyat yetkisi olmayan kişide fiyat sütunu yok sayılır', async () => {
    const yazmalar = kur({ islemler: YAZAR.filter((x) => x !== 'siparisler.fiyat-oku') });
    ac('/siparisler/teklifler/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    tablo(kutu(1), 'ORN-A100\t4\t99');
    await waitFor(() => expect(alan(/^Kalem 1 tanım/).value).toBe('Ad ORN-A100'));
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Konu/), 'ORN ihtiyac');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(JSON.stringify(yazmalar[0]?.govde)).not.toContain('99');
    expect(yazmalar[0]?.govde.satirlar[0]).toMatchObject({ malzemeNo: 100, miktar: '4' });
  });

  // Sipariş gövdesi fiyatı yetkiye bakmadan taşır; görmediği fiyatı kaydetmesin diye yapıştırmada hiç alınmaz.
  it('T34: siparişte de fiyat yetkisi olmayan kişinin yapıştırdığı fiyat gitmez', async () => {
    const yazmalar = kur({ islemler: YAZAR.filter((x) => x !== 'siparisler.fiyat-oku') });
    await acSiparis();
    const musteri = screen.getByRole('combobox', { name: /^Müşteri/ });
    odakla(musteri); yaz(musteri, 'ORN');
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri/ }));
    yaz(alan(/^Termin \*$/), '2099-01-15');
    tablo(kutu(1), 'ORN-A100\t4\t99\nORN-A200\t5\t98');
    await waitFor(() => expect([1, 2].map((i) => alan(new RegExp(`^Kalem ${String(i)} malzeme adı`)).value)).toEqual(['Ad ORN-A100', 'Ad ORN-A200']));
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde.satirlar.map((x) => [x['malzemeNo'], x['miktar'], x['birimFiyat']])).toEqual([[100, '4', null], [200, '5', null]]);
  });

  it('T32: RFQ\'da da yapıştırılan satırlar kalem olur', async () => {
    kur();
    ac('/siparisler/rfq/yeni');
    await screen.findByRole('combobox', { name: /^Kalem 1 malzeme kodu/ });
    tablo(kutu(1), 'ORN-A100\t5\nORN-KILO\t2,5');
    await waitFor(() => expect([1, 2].map((i) => alan(new RegExp(`^Kalem ${String(i)} tanım`)).value)).toEqual(['Ad ORN-A100', 'Ad ORN-KILO']));
    expect([1, 2].map((i) => alan(new RegExp(`^Kalem ${String(i)} miktar`)).value)).toEqual(['5', '2,5']);
    expect(kalemSayisi()).toBe(2);
  });
});
