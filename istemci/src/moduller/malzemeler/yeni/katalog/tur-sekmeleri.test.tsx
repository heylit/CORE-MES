import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { KARMA, seciliSekme, sekmeSec, TUMU, TUR_SIRASI } from './tur-sekmeleri.ts';
import { OKUYAN, YAZAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

const STOKCU: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
type Kayit = Record<string, unknown>;
const kart = (no: number, tur: string, ek: Kayit = {}) => {
  const k = ornekKayit(`m${String(no)}`, `ORN-${tur.slice(0, 2).toUpperCase()}-${String(no)}`, `Örnek ${tur} ${String(no)}`, tur);
  return { kimlik: `m${String(no)}`, no, surum: 1, kayit: { ...k, ...ek } };
};
const KARTLAR = [
  kart(1, 'hammadde', { opts: { durum: 'Islah (+QT)' } }), kart(2, 'hammadde', { fam: 'plastik', cls: 'muhendislik', grade: 'POM-C' }), kart(3, 'sarf'),
  kart(4, 'mamul', { g: { ad: 'Örnek mamul 4', resim: 'ORN-R-4', rev: 'B' }, onay: { durum: 'onayda' } }),
];
const yollar = (satirlar = KARTLAR): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }),
  'GET /stok/malzeme-miktarlari': () => json(200, { satirlar: [] }),
});
const ac = async (k: Kullanici = OKUYAN, satirlar = KARTLAR) => {
  const istekler = sunucuKur(k, yollar(satirlar));
  yeniEkranAc('/malzemeler');
  await screen.findByRole('table', { name: 'Malzeme kataloğu' });
  return istekler;
};
const tablo = () => screen.getByRole('table', { name: 'Malzeme kataloğu' });
const basliklar = () => within(tablo()).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent?.trim());
const nolar = () => KARTLAR.map((k) => String((k.kayit['com'] as { kod: string }).kod)).filter((kod) => screen.queryByText(kod) !== null);
const sekmeler = () => within(screen.getByRole('tablist', { name: 'Malzeme türü' })).getAllByRole('tab').map((t) => t.textContent);
const sekme = (ad: RegExp) => screen.getByRole('tab', { name: ad });
const ara = (metin: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: metin } }); };
const ailedugmesi = () => screen.getAllByRole('button', { name: /^Aile/ }).find((d) => d.className.includes('tc-mk-suz-dugme'))!;
const diger = () => { fireEvent.click(screen.getByRole('button', { name: 'Diğer' })); return screen.getByRole('dialog', { name: 'Liste ayarları' }); };

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 Katalog: tür sekmeleri', () => {
  test('sekme kartı olan türler için sayısıyla çıkar; seçince liste o türe iner, Tümü geri getirir', async () => {
    await ac();
    expect(sekmeler()).toEqual(['Tümü 4', 'Hammadde 2', 'Mamul 1', 'Sarf malzemesi 1']);
    expect(sekme(/^Tümü/).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(sekme(/^Sarf/));
    expect(nolar()).toEqual(['ORN-SA-3']);
    expect(sekme(/^Sarf/).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('button', { name: /Tür: .*süzgecini kaldır/ })).toBeNull();
    fireEvent.click(sekme(/^Tümü/));
    expect(nolar()).toHaveLength(4);
  });

  test('sekme sayısı arama ve öteki süzgeçlerle birlikte değişir; boş kalan sekme 0 yazar', async () => {
    await ac();
    ara('mamul');
    await waitFor(() => { expect(sekmeler()).toEqual(['Tümü 1', 'Mamul 1']); });
    ara('');
    fireEvent.click(sekme(/^Sarf/));
    fireEvent.click(screen.getByRole('button', { name: /^Onay bekleyen/ }));
    expect(sekmeler()).toEqual(['Tümü 1', 'Mamul 1', 'Sarf malzemesi 0']);
    expect(nolar()).toEqual([]);
    fireEvent.click(sekme(/^Mamul/));
    expect(nolar()).toEqual(['ORN-MA-4']);
  });

  test('sekme değişince eski türün aile, sınıf ve hammadde süzgeci kalmaz; sayı basınca kalan kart sayısıdır', async () => {
    await ac();
    fireEvent.click(sekme(/^Hammadde/));
    fireEvent.click(ailedugmesi());
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Aile / kategori süzgeci' })).getByRole('checkbox', { name: /Metal/ }));
    expect(nolar()).toEqual(['ORN-HA-1']);
    expect(sekmeler()).toEqual(['Tümü 4', 'Hammadde 2', 'Mamul 1', 'Sarf malzemesi 1']);
    fireEvent.click(sekme(/^Mamul/));
    expect(nolar()).toEqual(['ORN-MA-4']);
    expect(screen.queryByRole('button', { name: /Metal süzgecini kaldır/ })).toBeNull();
  });

  test('sütunlar türe göre: hammaddede kalitenin yanında durum, mamulde resim; stok yalnız okuyana', async () => {
    await ac(STOKCU);
    expect(basliklar()).toEqual(['Malzeme kodu', 'Malzeme adı', 'Elde', 'Boşta', 'Kalite', 'Ölçü', 'Açan / düzenleyen', 'Onay', 'Onaylayan']);
    fireEvent.click(sekme(/^Hammadde/));
    expect(basliklar()).toEqual(['Malzeme kodu', 'Kalite', 'Form', 'Ölçü', 'Elde', 'Boşta', 'Açan / düzenleyen', 'Onay', 'Onaylayan']);
    expect(within(tablo()).getByText(/Islah|\+QT/)).toBeTruthy();
    const panel = diger();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Durum' }));
    expect(basliklar()).toContain('Durum');
    expect(within(tablo()).getAllByText(/Islah|\+QT/)).toHaveLength(1);
    fireEvent.click(sekme(/^Mamul/));
    expect(basliklar()).toEqual(['Malzeme kodu', 'Malzeme adı', 'Teknik resim', 'Revizyon', 'Müşteri parça no', 'Elde', 'Boşta', 'Açan / düzenleyen', 'Onay', 'Onaylayan']);
    cleanup();
    await ac(OKUYAN);
    fireEvent.click(sekme(/^Hammadde/));
    expect(basliklar()).not.toContain('Elde');
    expect(basliklar()).not.toContain('Boşta');
  });

  test('5047: her tür sekmesinde son üç sütun Açan / düzenleyen, Onay ve Onaylayandır', async () => {
    await ac(OKUYAN, TUR_SIRASI.map((tur, i) => kart(i + 1, tur)));
    const hepsi = within(screen.getByRole('tablist', { name: 'Malzeme türü' })).getAllByRole('tab');
    expect(hepsi).toHaveLength(TUR_SIRASI.length + 1);
    for (const s of hepsi) {
      fireEvent.click(s);
      expect(basliklar().slice(-3), s.textContent ?? '').toEqual(['Açan / düzenleyen', 'Onay', 'Onaylayan']);
    }
  });

  test('sekmede gizlenen sütun yalnız o türde gizlenir ve hatırlanır; sıfırlama sekmenin sütunlarına döner', async () => {
    await ac();
    fireEvent.click(sekme(/^Hammadde/));
    const panel = diger();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Kalite' }));
    expect(basliklar()).not.toContain('Kalite');
    fireEvent.click(sekme(/^Tümü/));
    expect(basliklar()).toContain('Kalite');
    cleanup();
    await ac();
    fireEvent.click(sekme(/^Hammadde/));
    expect(basliklar()).not.toContain('Kalite');
    fireEvent.click(within(diger()).getByRole('button', { name: 'Sütun düzenini sıfırla' }));
    expect(basliklar()).toEqual(['Malzeme kodu', 'Kalite', 'Form', 'Ölçü', 'Açan / düzenleyen', 'Onay', 'Onaylayan']);
  });

  test('yeni sekmede görünmeyen sütunun süzgeci kalkar; liste sessizce dar kalmaz', async () => {
    await ac();
    fireEvent.click(sekme(/^Hammadde/));
    fireEvent.click(screen.getByRole('button', { name: 'Form sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Form süzgeci' }), { target: { value: 'zzz' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Form süzgeci' }), { key: 'Enter' });
    expect(nolar()).toEqual([]);
    fireEvent.click(sekme(/^Tümü/));
    expect(nolar()).toHaveLength(4);
  });

  test('son çip kaldırılınca sekme yerinde kalır; "Tüm süzgeçleri temizle" Tümü\'ne döner', async () => {
    await ac();
    fireEvent.click(sekme(/^Hammadde/));
    const sec = () => {
      fireEvent.click(ailedugmesi());
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Aile / kategori süzgeci' })).getByRole('checkbox', { name: /Metal/ }));
      fireEvent.click(ailedugmesi());
    };
    sec();
    expect(nolar()).toEqual(['ORN-HA-1']);
    fireEvent.click(screen.getByRole('button', { name: /Metal süzgecini kaldır/ }));
    expect(nolar()).toEqual(['ORN-HA-1', 'ORN-HA-2']);
    sec();
    fireEvent.click(screen.getByRole('button', { name: 'Tüm süzgeçleri temizle' }));
    expect(nolar()).toHaveLength(4);
    expect(sekme(/^Tümü/).getAttribute('aria-selected')).toBe('true');
  });

  test('telefonda sıra Diğer panelinden seçilir; tabloda ayrı sıralama şeridi yoktur', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await ac();
    const sira = () => [...document.querySelectorAll('tr[data-satir] td[data-sutun="ad"]')].map((h) => h.textContent?.replace(/\D+/g, ''));
    fireEvent.change(within(diger()).getByRole('combobox', { name: 'Sırala' }), { target: { value: '1' } });
    expect(sira()).toEqual(['1', '2', '4', '3']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sırala' }), { target: { value: '2' } });
    expect(sira()).toEqual(['3', '4', '2', '1']);
    expect(screen.queryByRole('button', { name: /^Malzeme adı/ })).toBeNull();
  });

  test('kayıtlı görünüm seçimi Diğer kapanınca unutulmaz', async () => {
    await ac();
    const panel = diger();
    fireEvent.click(within(panel).getByRole('button', { name: 'Onay bekleyen' }));
    expect(nolar()).toEqual(['ORN-MA-4']);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    expect(screen.queryByRole('dialog', { name: 'Liste ayarları' })).toBeNull();
    expect(within(diger()).getByRole('button', { name: 'Onay bekleyen' }).getAttribute('aria-pressed')).toBe('true');
  });
});

test('birden çok tür seçiliyse (eski kayıtlı görünüm) hiçbir türün sekmesi seçili sayılmaz, seçim korunur', () => {
  const sec = { tur: ['sarf', 'mamul'], onay: ['taslak'] };
  expect(seciliSekme(sec)).toBe(KARMA);
  expect(sekmeSec(sec, KARMA)).toBe(sec);
  expect(sekmeSec(sec, 'sarf')).toEqual({ tur: ['sarf'], onay: ['taslak'] });
  expect(sekmeSec(sec, TUMU)).toEqual({ onay: ['taslak'] });
  const hm = { tur: ['hammadde'], aile: ['HM|metal'], sinif: ['metal|alasimli'], kalite: ['metal|42CrMo4'], form: ['cubuk'], olcu: { D: { min: 10 } }, ted: ['Örnek'] };
  expect(sekmeSec(hm, 'hammadde')).toEqual({ tur: ['hammadde'], kalite: hm.kalite, form: hm.form, olcu: hm.olcu, ted: hm.ted });
  expect(sekmeSec(hm, 'sarf')).toEqual({ tur: ['sarf'], ted: hm.ted });
});

describe('4715 Katalog: "yeni kart aç"', () => {
  const yeni = () => screen.queryByRole('button', { name: /için yeni kart aç/ });

  test('yalnız yazana ve metin yazılınca çıkar; çok sonuç varken çıkmaz', async () => {
    await ac(OKUYAN);
    ara('6082 çubuk');
    expect(yeni()).toBeNull();
    cleanup();
    await ac(YAZAN);
    expect(yeni()).toBeNull();
    ara('60');
    expect(yeni()).toBeNull();
    ara('6082 çubuk');
    expect(yeni()?.textContent).toContain('"6082 çubuk"');
    cleanup();
    await ac(YAZAN, Array.from({ length: 9 }, (_, i) => kart(i + 1, 'sarf')));
    ara('sarf 7');
    expect(yeni()).not.toBeNull();
    ara('Örnek sarf');
    await waitFor(() => { expect(sekmeler()[0]).toBe('Tümü 9'); });
    expect(yeni()).toBeNull();
  });

  test('ölçüsüne kadar anlaşılan metin dolu kartla Özet\'i açar; metin adreste kalmaz', async () => {
    await ac(YAZAN);
    ara('C45 Ø60x1500');
    fireEvent.click(yeni()!);
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getAllByText(/Ø60×1500/).length).toBeGreaterThan(0);
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
  });

  test('yazılmayan ölçü tahmin edilmez: form adımı açılır, ölçü boştur', async () => {
    await ac(YAZAN);
    ara('6082 çubuk');
    fireEvent.click(yeni()!);
    expect(await screen.findByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeTruthy();
    const deger = (ad: string) => (screen.getByRole('textbox', { name: ad }) as HTMLInputElement).value;
    expect([deger('Çap'), deger('Boy')]).toEqual(['', '']);
    expect(screen.getAllByText(/6082/).length).toBeGreaterThan(0);
  });

  test('anlaşılmayan metin arama kutusunda hazır gelir; tür seçiliyse ad olarak yazılır', async () => {
    await ac(YAZAN);
    ara('orn eldiven');
    fireEvent.click(yeni()!);
    expect(((await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" })) as HTMLInputElement).value).toBe('orn eldiven');
    cleanup();
    localStorage.clear();
    await ac(YAZAN);
    fireEvent.click(sekme(/^Mamul/));
    ara('orn kapak');
    fireEvent.click(yeni()!);
    expect(await screen.findByDisplayValue('orn kapak')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Tanım' })).toBeTruthy();
  });
});
