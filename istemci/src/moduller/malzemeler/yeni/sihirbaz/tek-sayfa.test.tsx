import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YAZAN, bolumAc, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const genel = (tur: string, g: Record<string, unknown>, ek: Record<string, unknown> = {}) => ({
  ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN kart', tur), fam: null, cls: null, grade: null, form: null, dims: {}, g, onay: { durum: 'taslak' }, ...ek,
});
async function kartiAc(kayit: Record<string, unknown>, malzemeAyari: Record<string, unknown> = {}): Promise<void> {
  sunucuKur(YAZAN, {
    'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, malzeme: { ...ORNEK_AYAR.malzeme, ...malzemeAyari } }),
    'GET /malzeme-musterileri': () => json(200, { musteriler: [{ id: 41, ad: 'ORN Müşteri A', kod: 'ORNA' }, { id: 42, ad: 'ORN Müşteri B', kod: null }] }),
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, { kimlik: 'mdz1', no: 100, kayit, surum: 3 }], toplam: 4 }),
  });
  yeniEkranAc('/malzemeler/yeni?kart=mdz1');
  await screen.findByRole('group', { name: 'Kart bölümleri' });
}
const bolumler = () => within(screen.getByRole('group', { name: 'Kart bölümleri' }));
const baslik = (ad: RegExp) => bolumler().getByRole('button', { name: ad });
const deger = (ad: RegExp) => baslik(ad).querySelector('.tc-my-tek-deger')?.textContent;
const ozet = () => within(screen.getByRole('complementary', { name: 'Kart özeti' }));

describe('4715: kapalı bölüm değerini başlığında yazar', () => {
  test('hammadde: tür, kalite, form, elle girilen teknik değer sayısı ve birim', async () => {
    await kartiAc({ ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN çubuk'), dims: { d: 51, l: 1000 }, ov: { yogunluk: '7,9' }, onay: { durum: 'taslak' } });
    bolumAc(/Özet ve kayıt/);
    expect(deger(/Tür ve aile/)).toContain('Metal');
    expect(deger(/Kalite ve standart/)).toContain('C45');
    expect(deger(/Form, ölçü, tolerans/)).toContain('51');
    expect(deger(/Teknik özellikler/)).toBe('1 değer elle girildi');
    expect(baslik(/Özet ve kayıt/).querySelector('.tc-my-tek-deger')).toBeNull();
    bolumAc(/Kalite ve standart/);
    expect(deger(/Özet ve kayıt/)).toContain('C45 yuvarlak çubuk');
  });

  test('sarf: kategori, dolu ilk üç alan; ticari bölümde birim', async () => {
    await kartiAc(genel('sarf', { kat: 'kaynak', tur: 'Gazaltı teli (MIG/MAG)', sinif: 'ORN-SINIF', marka: 'ORN marka' }));
    bolumAc(/Özet ve kayıt/);
    expect(deger(/Malzeme türü/)).toBe('Sarf malzemesi · Kaynak sarfı');
    expect(deger(/Özellikler/)).toContain('ORN-SINIF');
    expect(deger(/Ticari bilgiler/)).toMatch(/adet/i);
  });

  test('dolu alan çoksa yalnız ilk üçü yazar', async () => {
    await kartiAc(genel('yarimamul', { ad: 'ORN flanş', tip: 'Tornalanmış parça', boy: 41, en: 42, yuk: 43, net: 44 }));
    bolumAc(/Özet ve kayıt/);
    const d = deger(/Ölçü ve kalite/) ?? '';
    expect(d.split(' · ')).toHaveLength(3);
    expect(d).toMatch(/41.*42.*43/);
    expect(d).not.toContain('44');
  });

  test('yarı mamul: operasyon sayısı; operasyon yoksa isteğe bağlı', async () => {
    const op = (no: number) => ({ no, kod: 'torna', ad: 'ORN torna', yer: 'ic', not: '' });
    await kartiAc(genel('yarimamul', { ad: 'ORN flanş', tip: 'Tornalanmış parça' }, { ops: [op(10), op(20)] }));
    bolumAc(/Özet ve kayıt/);
    expect(deger(/Operasyon/)).toBe('2 operasyon');
    cleanup(); vi.unstubAllGlobals(); localStorage.clear();
    await kartiAc(genel('yarimamul', { ad: 'ORN flanş', tip: 'Tornalanmış parça' }));
    bolumAc(/Özet ve kayıt/);
    expect(deger(/Operasyon/)).toBe('İsteğe bağlı');
  });
});

describe('4715: bölüm açma ve kart özeti', () => {
  test('öteki türlerde üçüncü bölümden sonraki zorunlu alan da listededir; Kaydet satırı kartın taslak kalacağını söyler', async () => {
    await kartiAc(genel('yarimamul', { ad: 'ORN flanş', tip: 'Tornalanmış parça' }), { kurallar: { yarimamul: { zorunlu: { tol: true } } } });
    bolumAc(/Özet ve kayıt/);
    const eksikler = within(ozet().getByRole('region', { name: 'Boş zorunlu alanlar' }));
    expect(eksikler.getAllByRole('listitem').map((x) => x.textContent)).toEqual(['Ölçü ve kaliteBoş: Genel tolerans.']);
    expect(document.querySelector('.tc-my-tek-durum')?.textContent).toBe('Boş zorunlu alan var; kart taslak kalır.');
    fireEvent.click(eksikler.getByRole('button', { name: 'Ölçü ve kalite' }));
    expect(baslik(/Ölçü ve kalite/).getAttribute('aria-expanded')).toBe('true');
  });

  test('açık bölümün başlığına basmak onu kapatır; hepsi kapalıyken Kaydet durur', async () => {
    await kartiAc(genel('mamul', { ad: 'ORN pompa' }));
    bolumAc(/Tanım/);
    fireEvent.click(baslik(/Tanım/));
    expect(baslik(/Tanım/).getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.tc-my-tek-govde')).toBeNull();
    expect(screen.getByRole('button', { name: 'Değişiklikleri kaydet' })).toBeTruthy();
  });

  test('"Sonraki bölüm"den sonra odak açılan bölümün başlığındadır', async () => {
    await kartiAc(genel('mamul', { ad: 'ORN pompa' }));
    bolumAc(/Tanım/);
    const d = screen.getByRole('button', { name: 'Sonraki bölüm' });
    d.focus();
    fireEvent.click(d);
    const acik = bolumler().getAllByRole('button').find((x) => x.getAttribute('aria-expanded') === 'true');
    expect(acik?.textContent).not.toContain('Tanım');
    // Aynı düğme yeni bölümde de çizilir ama başka bölümün düğmesidir: odak belgeye düşmez.
    expect(document.activeElement).toBe(acik);
  });

  test('kart özeti adı ve kodu her bölümde yazar; benzer kart uyarısı yalnız özettedir', async () => {
    await kartiAc({ ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN çubuk'), onay: { durum: 'taslak' } });
    bolumAc(/Özet ve kayıt/);
    expect(ozet().getByText('ORN-KOD-7')).toBeTruthy();
    expect(document.querySelector('.tc-my-tek-kart-ad')?.textContent).toContain('C45');
    expect(screen.getAllByText(/^(Benzer kartlar var|Bu kart katalogda zaten var gibi görünüyor)$/)).toHaveLength(1);
    expect(ozet().getByRole('button', { name: 'HM-MET-C45-0001' })).toBeTruthy();
    expect(ozet().queryByRole('img')).toBeNull();
    bolumAc(/Kalite ve standart/);
    expect(ozet().getByRole('button', { name: 'HM-MET-C45-0001' })).toBeTruthy();
  });

  test('uyum notu yalnız özettedir; "Düzelt" ilgili bölümü açar', async () => {
    await kartiAc({ ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN çubuk'), form: 'granul', dims: {}, onay: { durum: 'taslak' } });
    bolumAc(/Özet ve kayıt/);
    const duzelt = screen.getAllByRole('button', { name: 'Düzelt' });
    expect(duzelt.every((x) => x.closest('aside') !== null)).toBe(true);
    fireEvent.click(duzelt[0]!);
    expect(baslik(/Form, ölçü, tolerans/).getAttribute('aria-expanded')).toBe('true');
    expect(baslik(/Form, ölçü, tolerans/).textContent).toContain('uyumsuz seçim var');
  });
});

describe('5459: Tedarik tipi birden çok seçilir', () => {
  const secili = (kutu: HTMLElement) => within(kutu).getAllByRole('button').filter((x) => x.getAttribute('aria-pressed') === 'true').map((x) => x.textContent?.trim());
  const kutu = () => screen.getByRole('group', { name: 'Tedarik tipi' });

  test('eski kartın tek değeri seçili gelir, ikinci seçim onu silmez', async () => {
    await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: 'Üretim' }));
    bolumAc(/Ticari bilgiler/);
    expect(secili(kutu())).toEqual(['Üretim']);
    fireEvent.click(within(kutu()).getByRole('button', { name: 'Müşteri malzemesi' }));
    expect(secili(kutu())).toEqual(['Üretim', 'Müşteri malzemesi']);
    fireEvent.click(within(kutu()).getByRole('button', { name: 'Üretim' }));
    expect(secili(kutu())).toEqual(['Müşteri malzemesi']);
  });

  describe('müşteri malzemesinin sahibi', () => {
    const MUSTERI = 'Müşteri malzemesi';
    const sahip = () => screen.queryByRole('button', { name: /^Müşteri( \*)?$/ }) as HTMLButtonElement | null;
    const sahipSec = (ad: RegExp) => {
      fireEvent.click(sahip()!);
      fireEvent.click(within(screen.getByRole('listbox', { name: /^Müşteri/ })).getByRole('option', { name: ad }));
    };
    const EKSIK = 'Kimin malzemesi: müşteriyi seçin.';
    const neden = () => screen.queryByLabelText(/Sahibi neden değişti/);
    const listeli = () => waitFor(() => { expect(sahip()!.disabled).toBe(false); });

    test('alan yalnız Müşteri malzemesi seçiliyken çıkar; etkisini yazar, birlikte seçilince sahibin mal kabulde sorulduğunu söyler', async () => {
      await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: 'Üretim' }));
      bolumAc(/Ticari bilgiler/);
      expect(sahip()).toBeNull();
      fireEvent.click(within(kutu()).getByRole('button', { name: MUSTERI }));
      expect(screen.getByText('Kimin malzemesi')).toBeTruthy();
      expect(screen.getByText(/müşterinin lotu yalnız onun işine verilir/)).toBeTruthy();
      fireEvent.click(within(kutu()).getByRole('button', { name: 'Üretim' }));
      expect(screen.getByRole('button', { name: 'Müşteri *' })).toBeTruthy();
      expect(screen.getByText('Kimin malzemesi *')).toBeTruthy();
      expect(screen.getByText(/satın alınmaz, maliyette sıfırdır/)).toBeTruthy();
    });

    test('kayıtlı sahip değişince neden sorulur, geri alınca sorulmaz; ilk yazımda sorulmaz', async () => {
      await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: [MUSTERI], sahipId: 41 }));
      bolumAc(/Ticari bilgiler/);
      await listeli();
      expect([sahip()!.textContent?.trim(), neden()]).toEqual(['ORN Müşteri A (ORNA)', null]);
      sahipSec(/Müşteri B/);
      fireEvent.change(neden()!, { target: { value: 'Yanlış yazılmış' } });
      sahipSec(/Müşteri A/);
      expect(neden()).toBeNull();
      sahipSec(/Müşteri B/);
      expect((neden() as HTMLInputElement).value).toBe('');
      cleanup();
      await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: [MUSTERI] }));
      bolumAc(/Ticari bilgiler/);
      await listeli();
      sahipSec(/Müşteri B/);
      expect(neden()).toBeNull();
    });

    test('müşteri boşken eksik alt çubukta ve listede yazar, Kaydet göndermez; seçilince ya da birlikte seçilince kalkar', async () => {
      await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: 'Üretim' }));
      bolumAc(/Ticari bilgiler/);
      await waitFor(() => { expect(screen.getAllByText('Zorunlu bölümler tamam.').length).toBeGreaterThan(0); });
      fireEvent.click(within(kutu()).getByRole('button', { name: MUSTERI }));
      expect(screen.queryByText(EKSIK)).toBeNull();
      fireEvent.click(within(kutu()).getByRole('button', { name: 'Üretim' }));
      expect(within(screen.getByRole('region', { name: 'Eksikler' })).getByText(new RegExp(EKSIK))).toBeTruthy();
      expect(screen.queryByText('Zorunlu bölümler tamam.')).toBeNull();
      const istek = vi.mocked(fetch).mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }));
      expect(await screen.findByText(EKSIK, { selector: '.tc-bildirim-mesaj' })).toBeTruthy();
      expect(vi.mocked(fetch).mock.calls.slice(istek).filter(([, x]) => (x?.method ?? 'GET') !== 'GET')).toEqual([]);
      await waitFor(() => { expect(document.activeElement).toBe(sahip()); });
      await listeli();
      sahipSec(/Müşteri A/);
      expect(screen.queryByRole('region', { name: 'Eksikler' })).toBeNull();
    });

    test('sahibi yazılmadan önce böyle kaydedilmiş kart eksik sayılmaz', async () => {
      await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: [MUSTERI] }));
      expect(screen.queryByText(new RegExp(EKSIK))).toBeNull();
    });

    test('hammaddede de müşteri istenir', async () => {
      await kartiAc({ ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN çubuk'), onay: { durum: 'taslak' } });
      bolumAc(/Ticari/);
      fireEvent.click(within(kutu()).getByRole('button', { name: MUSTERI }));
      expect(screen.getAllByText(new RegExp(EKSIK)).length).toBeGreaterThan(0);
    });
  });

  test('onaylı kartta seçip vazgeçince değişiklik talebi oluşmaz', async () => {
    await kartiAc(genel('mamul', { ad: 'ORN pompa', tedarik: 'Üretim' }, { onay: { durum: 'aktif' } }));
    bolumAc(/Ticari bilgiler/);
    for (const x of ['Üretim', 'Üretim']) fireEvent.click(within(kutu()).getByRole('button', { name: x }));
    expect(secili(kutu())).toEqual(['Üretim']);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    expect(await screen.findByText(/değişiklik yok/i)).toBeTruthy();
  });

  test('hammaddede alan ticari bölümdedir ve zorunlu değildir', async () => {
    await kartiAc({ ...ornekKayit('mdz1', 'ORN-KOD-7', 'ORN çubuk'), onay: { durum: 'taslak' } });
    bolumAc(/Ticari/);
    expect(within(kutu()).getAllByRole('button').map((x) => x.textContent?.trim())).toEqual(['Satın alma', 'Müşteri malzemesi']);
    expect(secili(kutu())).toEqual([]);
  });
});
