import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';

// 4213, 4471: Arkon Ayarlar › Üretim › Üretim kuralları (satır kural, sütun aşama). Kip yazma terminal kuralı yetkisindedir (karar 3);
// yetkisiz kişi satırları kilitli görür. Değişmeyen engeller kilitli listede durur.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const UC = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];
const satir = (anahtar: string, tur: 'secim' | 'boolean', deger: string | boolean) => ({
  ayar: tur === 'secim'
    ? { anahtar, tur, deger, baslik: 'Üretim Terminali: malzemesi istasyonda görünmeyen işi kartsız başlatma', aciklama: 'ORN açıklama.', secenekler: UC, degistirenEkran: 'Arkon' }
    : { anahtar, tur, deger, baslik: 'Üretim Terminali: başlatırken eksik malzeme için otomatik istek', aciklama: 'Açık ya da kapalı.', degistirenEkran: 'Arkon' },
  guncelleyen: null, zaman: null,
});
const KARTSIZ = 'uretim-emirleri.terminal-kartsiz-baslatma';
const OTOMATIK = 'uretim-emirleri.terminal-otomatik-malzeme-istegi';

const IKI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'gec', etiket: 'Uyarır' }];
const etkiSatiri = (anahtar: string, baslik: string, deger: string, secenekler = UC) => ({
  ayar: { anahtar, tur: 'secim', deger, baslik: `Üretim Terminali: ${baslik}`, aciklama: 'ORN açıklama.', secenekler, degistirenEkran: 'Arkon' }, guncelleyen: null, zaman: null,
});
const KAPSAM = 'uretim-emirleri.terminal-kapsam-disi';
// 4273: yedi alışma satırından kapsam ve kişi kartı Uyarır (alışma ön ayarından), ötekiler kurulumda.
const etkiAyarlari = () => [
  etkiSatiri('uretim-emirleri.terminal-makine-ayrimi', 'makine bu saatte başka işe ayrılmış', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-atama-disi', 'iş başka kişiye ya da makineye atanmış', 'gec'),
  etkiSatiri(KAPSAM, 'istasyon kapsamı dışında', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-yetkinlik', 'istasyon yetkinliği yok', 'durdur'),
  etkiSatiri('uretim-emirleri.terminal-makine-yetkinligi', 'makine yetkinliği yok', 'durdur'),
  etkiSatiri('uretim-emirleri.terminal-makine-secilmeli', 'makine seçilmemiş', 'durdur'),
  etkiSatiri('uretim-emirleri.terminal-hedef-asimi', 'hedefi aşan sağlam sayım', 'sor'),
  etkiSatiri('uretim-emirleri.terminal-eksik-bitirme', 'hedefe ulaşmadan bitirme', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-talimat-eksigi', 'zorunlu talimat maddesi işaretlenmemiş', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-durusta-sayim', 'duruştaki işte sayım', 'durdur', IKI),
  etkiSatiri('uretim-emirleri.terminal-muayene-belgesi', 'muayene adımında zorunlu belge eksik', 'durdur', IKI),
  etkiSatiri('uretim-emirleri.terminal-kisi-karti', 'ortak cihazda kişi kartı', 'gec', IKI),
  etkiSatiri('uretim-emirleri.terminal-malzeme-yok', 'malzeme istasyonda yok', 'gec', IKI),
  // 4471 D3: ilk parça satırı Üretim sırasında, iki etki; elle girişte hücresi aynı satırda.
  etkiSatiri('uretim-emirleri.terminal-ilk-parca-bitirme', 'ilk parça kararı beklerken bitirme', 'durdur', IKI),
  // 4471: gönderme satırları kurulumda Uyarır; teknik resim Durdurur'a sıkılaştırılmış (gevşek değil).
  etkiSatiri('uretim-emirleri.gonderme-adim', 'operasyon adımı yok', 'gec'),
  etkiSatiri('uretim-emirleri.gonderme-resim', 'teknik resim yok', 'durdur'),
];
const madde = (kod: string, ad: string, etki: string, kurulum: string, o: { kilitli?: boolean; acik?: boolean; sistem?: boolean } = {}) => ({
  kod, ad, kisa: ad, sistem: o.sistem ?? true, acik: o.acik ?? true, etki, kurulum, kilitli: o.kilitli ?? false, surum: 3,
});
const MADDELER = [
  madde('cizim', 'Çizim revizyonu', 'durdur', 'durdur', { kilitli: true }), madde('yayin', 'Terminale gönderildi', 'durdur', 'durdur', { kilitli: true }),
  madde('cnc', 'NC program', 'gec', 'gec'), madde('talimat-okundu', 'Talimat okundu', 'gec', 'durdur'),
  madde('aparat', 'Aparat', 'gec', 'gec', { acik: false }), madde('orn-ozel', 'ORN özel madde', 'gec', 'gec', { sistem: false }),
];

function sahteSunucu(yazabilir: boolean, etkiler: readonly unknown[] = etkiAyarlari()) {
  sunucuKur(YONETICI);
  const asil = globalThis.fetch;
  const yazilan: { yol: string; govde: unknown }[] = [];
  let kip = 'gec';
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = String(adres);
    if (yol.endsWith('/uretim-emirleri/terminal-kurallari')) {
      return new Response(JSON.stringify({
        ayarlar: [satir(KARTSIZ, 'secim', kip), ...etkiler, satir(OTOMATIK, 'boolean', true)], maddeler: MADDELER, yazabilir, gevsek: 3, sonYediGunGecis: 12,
      }), { status: 200 });
    }
    if (yol.includes('/uretim-emirleri/terminal-kurallari/')) {
      const govde = JSON.parse(String(istek?.body)) as { deger?: string };
      yazilan.push({ yol: yol.slice(yol.indexOf('/uretim-emirleri')), govde });
      if (yol.includes(KARTSIZ) && govde.deger) kip = govde.deger;
      return new Response(JSON.stringify(yol.includes('on-ayar') ? { degisen: [] } : satir(KARTSIZ, 'secim', kip)), { status: 200 });
    }
    return asil(adres, istek);
  });
  return yazilan;
}

// 4275 (kart madde 6; karar 07.12 SM3 "c"): Elle üretim girişi kartı. Engel başına Durdur / Uyarıyla geç (malzeme yok dahil, D2c); yazma
// terminal kurallarının ucundan, ekranın gördüğü değerle; yetkisiz salt okunur.
const ELLE_IKI = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'uyar', etiket: 'Uyarıyla geç' }];
const elleSatirlari = (uyaran: readonly string[] = []) => ['ilk-parca', 'makine-dolu', 'istasyon-dolu', 'yetkinlik', 'kapsam', 'smartes-makinesi', 'hazirlik', 'cizim', 'malzeme-yok',
  'atama-disi', 'makine-ayrimi', 'hammadde-once']
  .map((k) => ({
    ayar: { anahtar: `uretim-emirleri.elle-engel-${k}`, tur: 'secim', deger: uyaran.includes(k) ? 'uyar' : 'durdur', baslik: `Elle üretim girişi: ${k}`, aciklama: `ORN ${k} açıklaması.`, secenekler: ELLE_IKI, degistirenEkran: 'Arkon' },
    guncelleyen: null, zaman: null,
  }));
async function kart() {
  window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
  arkonAc('/arkon/ayarlar');
  const b = await screen.findByRole('region', { name: 'Ayarlar' }, { timeout: 10000 });
  const baslik = await within(b).findByRole('heading', { name: 'Üretim kuralları' }, { timeout: 10000 });
  const k = baslik.closest('.tc-ay6-kart') as HTMLElement;
  await within(k).findByRole('table', { name: 'Üretim kuralları' }, { timeout: 10000 });
  return k;
}
const hucre = (k: HTMLElement, ad: string) => within(k).getByRole('combobox', { name: ad }) as HTMLSelectElement;
const satirOf = (k: HTMLElement, ad: string) => within(within(k).getByRole('table', { name: 'Üretim kuralları' })).getByRole('rowheader', { name: new RegExp(`^${ad}`) }).closest('tr') as HTMLElement;

describe('4213 Üretim Terminali kuralları', () => {
  it('4706: kartsız başlatma tabloda üç etkili satırdır; kurulum Uyarır, seçilen etki ekranın gördüğü değerle yazılır', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    expect(within(k).queryByRole('heading', { name: 'Başlatma ve bitirme kuralları' })).toBeNull();
    const secim = () => hucre(k, 'Malzemesi istasyonda görünmeyen işi kartsız başlatma: Başlatırken');
    expect([...secim().options].map((x) => x.textContent)).toEqual(['Uyarır', 'Gerekçeyle geç', 'Durdurur']);
    expect(secim().value).toBe('gec');
    expect(secim().hasAttribute('data-gevsek'), 'kurulum değeri gevşek sayılmaz').toBe(false);
    expect(within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.change(secim(), { target: { value: 'durdur' } });
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: `/uretim-emirleri/terminal-kurallari/${KARTSIZ}/degistir`, govde: { deger: 'durdur', beklenen: 'gec' } }]);
    }, { timeout: 10000 });
    await waitFor(() => { expect(secim().value).toBe('durdur'); }, { timeout: 10000 });
  }, 30000);

  it('4697: önceki adım satırları hatalı ve teslim sırasıyla üç seçenekle durur; seçilen değer kendi satırına yazılır', async () => {
    const UC_GECIS = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'uyar', etiket: 'Uyarıyla geç' }, { deger: 'direkt', etiket: 'Direkt geç' }];
    const HATALI = 'uretim-emirleri.onceki-hatali-gecisi';
    const TESLIM = 'uretim-emirleri.onceki-teslim-gecisi';
    const yazilan = sahteSunucu(true, [etkiSatiri(TESLIM, 'önceki adımın parçası teslim alınmadı', 'durdur', UC_GECIS), etkiSatiri(HATALI, 'önceki adımda hatalı parça var', 'uyar', UC_GECIS)]);
    const k = await kart();
    const gruplar = ['Önceki adımda hatalı parça var', 'Önceki adımın parçası teslim alınmadı'].map((ad) => within(k).getByRole('group', { name: ad }));
    for (const [i, g] of gruplar.entries()) if (i > 0) expect(gruplar[i - 1]!.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const [hatali, teslim] = gruplar as [HTMLElement, HTMLElement];
    expect(within(teslim).getAllByRole('button').map((b) => b.textContent)).toEqual(['Durdur', 'Uyarıyla geç', 'Direkt geç']);
    expect(within(hatali).getByRole('button', { name: 'Uyarıyla geç' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(teslim).getByRole('button', { name: 'Direkt geç' }));
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: `/uretim-emirleri/terminal-kurallari/${TESLIM}/degistir`, govde: { deger: 'direkt', beklenen: 'durdur' } }]);
    }, { timeout: 10000 });
  }, 30000);

  it('yetkisiz kişi hücreleri salt okunur metin görür, yazamaz', async () => {
    const yazilan = sahteSunucu(false);
    const k = await kart();
    expect(within(k).getByText(/Salt okunur: kuralları yalnız yönetici değiştirir/)).toBeTruthy();
    // 4273 madde 3: üretim müdürü de yalnız görür; ön ayar düğmesi yok, hücrede seçim yok.
    expect(within(k).queryByRole('button', { name: 'Alışma ön ayarı' })).toBeNull();
    expect(within(k).queryAllByRole('combobox')).toHaveLength(0);
    const kapsam = satirOf(k, 'İstasyon kapsamı dışında');
    expect(within(kapsam).getByText('Uyarır').className).toContain('tc-uk-salt');
    expect(within(satirOf(k, 'Malzemesi istasyonda görünmeyen işi kartsız başlatma')).getByText('Uyarır').className).toContain('tc-uk-salt');
    const istek = within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' });
    expect(istek.hasAttribute('disabled')).toBe(true);
    fireEvent.click(istek);
    expect(yazilan).toEqual([]);
  }, 30000);
});

// 4273, 4471 (T18): hücre başına etki; seçenekler gevşekten sıkıya; kurulumdan gevşek hücre "Kurulum: X" notuyla; kilitli hücre seçimsiz;
// geçmeyen aşama "—"; hücre değişince yalnız o aşamanın anahtarı yazılır.
describe('4471 Üretim kuralları tablosu', () => {
  it('aşama sütunları, gruplar, kilitli ve boş hücre, gevşek işareti; hücre doğru anahtarla ekranın gördüğü değerle yazılır', async () => {
    const yazilan = sahteSunucu(true, [...etkiAyarlari(), ...elleSatirlari(['makine-dolu', 'kapsam'])]);
    const k = await kart();
    const tablo = within(k).getByRole('table', { name: 'Üretim kuralları' });
    expect([...tablo.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Kural', 'Gönderirken', 'Başlatırken', 'Üretim sırasında', 'Elle girişte']);
    expect(within(tablo).getByText(/^Gönderirken eksik bilgi/)).toBeTruthy();
    expect(within(tablo).getByText(/^Yalnız elle girişte/)).toBeTruthy();

    // Başlatırken ve elle girişte aynı kural, ayrı hücre.
    const kapsam = hucre(k, 'İstasyon kapsamı dışında: Başlatırken');
    expect([...kapsam.options].map((o) => o.textContent)).toEqual(['Uyarır', 'Gerekçeyle geç', 'Durdurur']);
    expect(kapsam.value).toBe('gec');
    expect(within(satirOf(k, 'İstasyon kapsamı dışında')).getAllByText('Kurulum: Durdurur')).toHaveLength(1);
    expect(hucre(k, 'İstasyon kapsamı dışında: Elle girişte').value).toBe('uyar');
    // Test M2: elle girişte "Uyarıyla geç" gevşek işaretlidir (kurulum Durdur), "Durdur" değildir.
    expect(hucre(k, 'İstasyon kapsamı dışında: Elle girişte').hasAttribute('data-gevsek')).toBe(true);
    expect(hucre(k, 'İstasyon yetkinliği yok: Elle girişte').value).toBe('durdur');
    expect(hucre(k, 'İstasyon yetkinliği yok: Elle girişte').hasAttribute('data-gevsek')).toBe(false);
    expect(hucre(k, 'İstasyon kapsamı dışında: Başlatırken').hasAttribute('data-gevsek')).toBe(true);
    expect(within(satirOf(k, 'İstasyon kapsamı dışında')).getAllByText('—')).toHaveLength(2);
    // Kurulumdaki hücrede işaret yok; iki etkili satırda Gerekçeyle geç yok.
    expect(within(satirOf(k, 'İstasyon yetkinliği yok')).queryByText(/^Kurulum:/)).toBeNull();
    expect([...hucre(k, 'Duruştaki işte sayım: Üretim sırasında').options].map((o) => o.textContent)).toEqual(['Uyarır', 'Durdurur']);
    expect([...hucre(k, 'Malzeme istasyonda yok: Üretim sırasında').options].map((o) => o.textContent)).toEqual(['Uyarır', 'Durdurur']);
    // Gönderme satırı: seçim, Durdurur'a sıkılaştırılmış hücre gevşek sayılmaz.
    expect(hucre(k, 'Teknik resim yok: Gönderirken').value).toBe('durdur');
    expect(within(satirOf(k, 'Teknik resim yok')).queryByText(/^Kurulum:/)).toBeNull();
    expect(hucre(k, 'Operasyon adımı yok: Gönderirken').value).toBe('gec');
    // Kilitli madde ve kilitli kural seçimsiz, nedeni yazılı.
    const cizim = satirOf(k, 'Çizim revizyonu');
    expect(within(cizim).queryByRole('combobox', { name: 'Çizim revizyonu: Başlatırken' })).toBeNull();
    expect(within(cizim).getByText('Yalnız Durdurur: Yanlış revizyonla üretilir.')).toBeTruthy();
    expect(hucre(k, 'Çizim revizyonu: Elle girişte').value).toBe('durdur');
    const fason = satirOf(k, 'Fason adım');
    expect(within(fason).queryAllByRole('combobox')).toHaveLength(0);
    expect(within(fason).getByTitle('Gidiş ve dönüş stok kaydıyla ilerler.')).toBeTruthy();
    // Elle girişte terminal karşılığı olmayan engel kendi satırındadır; uyaran hücre gevşek işaretli değil (kurulum notu yalnız etki hücresinde).
    expect(hucre(k, 'Makine o saatte dolu: Elle girişte').value).toBe('uyar');
    expect(hucre(k, 'Üretim, hammadde girişinden önce: Elle girişte')).toBeTruthy();
    expect(within(k).queryByRole('combobox', { name: 'Aparat: Başlatırken' })).toBeNull();
    expect(within(k).getByText(/Kapalı hazırlık maddesi 1/)).toBeTruthy();
    expect(hucre(k, 'ORN özel madde: Başlatırken')).toBeTruthy();
    expect(within(k).getByText(/Kurulum varsayılanlarından farklı 4 satır · son 7 günde 12 geçiş/)).toBeTruthy();

    fireEvent.change(kapsam, { target: { value: 'durdur' } });
    fireEvent.change(hucre(k, 'NC program: Başlatırken'), { target: { value: 'sor' } });
    fireEvent.change(hucre(k, 'İlk parça kararı beklerken bitirme: Elle girişte'), { target: { value: 'uyar' } });
    fireEvent.change(hucre(k, 'Operasyon adımı yok: Gönderirken'), { target: { value: 'durdur' } });
    await waitFor(() => {
      expect(yazilan).toEqual([
        { yol: `/uretim-emirleri/terminal-kurallari/${KAPSAM}/degistir`, govde: { deger: 'durdur', beklenen: 'gec' } },
        { yol: '/uretim-emirleri/terminal-kurallari/madde/cnc/etki', govde: { etki: 'sor', surum: 3 } },
        { yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.elle-engel-ilk-parca/degistir', govde: { deger: 'uyar', beklenen: 'durdur' } },
        { yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.gonderme-adim/degistir', govde: { deger: 'durdur', beklenen: 'gec' } },
      ]);
    }, { timeout: 10000 });
  }, 40000);

  it('4471 D2 (T27): "Emir beklemede" Başlatırken hücresinde üç etkili seçim, kurulumdan gevşek işaretli; öteki kilitli satırlar seçimsiz', async () => {
    const yazilan = sahteSunucu(true, [...etkiAyarlari(), etkiSatiri('uretim-emirleri.terminal-emir-beklemede', 'emir beklemede', 'sor')]);
    const k = await kart();
    const h = hucre(k, 'Emir beklemede: Başlatırken');
    expect([...h.options].map((o) => o.textContent)).toEqual(['Uyarır', 'Gerekçeyle geç', 'Durdurur']);
    expect(h.value).toBe('sor');
    expect(h.hasAttribute('data-gevsek')).toBe(true);
    const satir = satirOf(k, 'Emir beklemede');
    expect(within(satir).getAllByText('Kurulum: Durdurur')).toHaveLength(1);
    expect(within(satir).getAllByText('—')).toHaveLength(3);
    expect(satir.closest('tbody')!.textContent).toMatch(/İş, istasyon ve makine/);
    for (const ad of ['Kalite kararı ya da otomatik kontrol adımı', 'Fason adım', 'İstasyonsuz adım', 'SmartES makinesi olan istasyonda makine seçmeden başlatma', 'Okutulan malzeme kartı yok ya da iptal']) {
      const r = satirOf(k, ad);
      expect(within(r).queryAllByRole('combobox'), ad).toHaveLength(0);
      expect(r.querySelector('td[data-asama="Başlatırken"] .tc-tk-kilitli-rozet'), `${ad}: kilit Başlatırken sütununda`).not.toBeNull();
      expect(r.querySelector('td[data-asama="Üretim sırasında"]')!.hasAttribute('data-bos'), ad).toBe(true);
    }
    expect(within(k).getAllByRole('rowheader', { name: /^Emir beklemede/ })).toHaveLength(1);
    fireEvent.change(h, { target: { value: 'durdur' } });
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.terminal-emir-beklemede/degistir', govde: { deger: 'durdur', beklenen: 'sor' } }]);
    }, { timeout: 10000 });
  }, 40000);

  it('4471 D3 (T38): ilk parça satırı Üretim sırasında iki etkili seçim, elle girişte aynı satırda; öteki Üretim sırasında kilitleri seçimsiz', async () => {
    const yazilan = sahteSunucu(true, [...etkiAyarlari().filter((x) => x.ayar.anahtar !== 'uretim-emirleri.terminal-ilk-parca-bitirme'),
      etkiSatiri('uretim-emirleri.terminal-ilk-parca-bitirme', 'ilk parça kararı beklerken bitirme', 'gec', IKI), ...elleSatirlari(['ilk-parca'])]);
    const k = await kart();
    const h = hucre(k, 'İlk parça kararı beklerken bitirme: Üretim sırasında');
    expect([...h.options].map((o) => o.textContent)).toEqual(['Uyarır', 'Durdurur']);
    expect(h.value).toBe('gec');
    expect(h.hasAttribute('data-gevsek')).toBe(true);
    expect(hucre(k, 'İlk parça kararı beklerken bitirme: Elle girişte').value).toBe('uyar');
    const satir = satirOf(k, 'İlk parça kararı beklerken bitirme');
    expect(within(satir).getAllByText('—')).toHaveLength(2);
    expect(satir.closest('tbody')!.textContent).toMatch(/Sayım ve bitirme/);
    expect(within(k).queryByRole('rowheader', { name: /^İlk parça kararı bekleniyor/ }), 'elle hücresi ayrı satırda değil').toBeNull();
    for (const ad of ['Önceki adım bitmeden bitirme', 'Yeniden ilk parça açıkken ikinci sağlam sayım', 'Birleşme partisi gelmeden bitirme',
      'SmartES makinesinde elle sayım', 'Mal kabul adımında kabul yazmadan bitirme', 'Başlamamış işte sayım']) {
      expect(within(satirOf(k, ad)).queryAllByRole('combobox', { name: `${ad}: Üretim sırasında` }), ad).toHaveLength(0);
    }
    fireEvent.change(h, { target: { value: 'durdur' } });
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.terminal-ilk-parca-bitirme/degistir', govde: { deger: 'durdur', beklenen: 'gec' } }]);
    }, { timeout: 10000 });
  }, 40000);

  it('ön ayar: pencere değişecek satırları gösterir (gönderme dahil); Uygula yazar, Vazgeç yazmaz', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    fireEvent.click(within(k).getByRole('button', { name: 'Alışma ön ayarı' }));
    const p = await screen.findByRole('dialog', { name: 'Alışma ön ayarı uygulansın mı?' });
    expect(within(p).getByText(/^5 satır Uyarır olur/)).toBeTruthy();
    expect(within(p).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'İstasyon yetkinliği yokDurdurur → Uyarır', 'Makine yetkinliği yokDurdurur → Uyarır', 'Makine seçilmemişDurdurur → Uyarır',
      'Duruştaki işte sayımDurdurur → Uyarır', 'Muayene adımında zorunlu belge eksikDurdurur → Uyarır',
    ]);
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    expect(yazilan).toEqual([]);
    fireEvent.click(within(k).getByRole('button', { name: 'Kurulum varsayılanları' }));
    const p2 = await screen.findByRole('dialog', { name: 'Kurulum varsayılanlarına dönülsün mü?' });
    expect(within(p2).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'İstasyon kapsamı dışındaUyarır → Durdurur', 'Ortak cihazda kişi kartıUyarır → Durdurur', 'Teknik resim yokDurdurur → Uyarır', 'Talimat okunduUyarır → Durdurur',
    ]);
    fireEvent.click(within(p2).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/on-ayar', govde: { on: 'kurulum' } }]); }, { timeout: 10000 });
  }, 40000);

  it('ön ayar (P14): Alışma penceresinde Uygula alışma ön ayarını gönderir', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    fireEvent.click(within(k).getByRole('button', { name: 'Alışma ön ayarı' }));
    const p = await screen.findByRole('dialog', { name: 'Alışma ön ayarı uygulansın mı?' });
    fireEvent.click(within(p).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/on-ayar', govde: { on: 'alisma' } }]); }, { timeout: 10000 });
  }, 40000);

  it('ön ayar (P7): değişecek satır yoksa Uygula pasif, yazılmaz', async () => {
    const alismada = new Set(['yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi'].map((a) => `uretim-emirleri.terminal-${a}`));
    const yazilan = sahteSunucu(true, etkiAyarlari().map((x) => (alismada.has(x.ayar.anahtar) ? { ...x, ayar: { ...x.ayar, deger: 'gec' } } : x)));
    const k = await kart();
    fireEvent.click(within(k).getByRole('button', { name: 'Alışma ön ayarı' }));
    const p = await screen.findByRole('dialog', { name: 'Alışma ön ayarı uygulansın mı?' });
    expect(within(p).queryAllByRole('listitem')).toHaveLength(0);
    const uygula = within(p).getByRole('button', { name: 'Uygula' });
    expect(uygula.hasAttribute('disabled')).toBe(true);
    fireEvent.click(uygula);
    await new Promise((r) => setTimeout(r, 300));
    expect(yazilan).toEqual([]);
  }, 40000);

  it('okunamayan etki değeri (P13) Durdurur görünür', async () => {
    sahteSunucu(true, etkiAyarlari().map((x) => (x.ayar.anahtar === KAPSAM ? { ...x, ayar: { ...x.ayar, deger: 'xyz' } } : x)));
    const k = await kart();
    expect(hucre(k, 'İstasyon kapsamı dışında: Başlatırken').value).toBe('durdur');
  }, 40000);

  it('elle girişte iki seçenek; yetkisiz salt okunur metin, yazılmaz', async () => {
    const yazilan = sahteSunucu(false, [...etkiAyarlari(), ...elleSatirlari(['smartes-makinesi'])]);
    const k = await kart();
    const smartes = satirOf(k, 'SmartES makinesinde elle sayım');
    expect(within(smartes).getByText('Uyarıyla geç').className).toContain('tc-uk-salt');
    expect(yazilan).toEqual([]);
  }, 40000);
});

// 4271 madde 3, 4273 madde 5: geçilen kurallar kişi, emir, etki ve gerekçeyle listelenir; liste açılınca okunur, sayfalanır.
describe('4273 geçilen kurallar', () => {
  it('açılınca okunur; kural adı, kişi, emir, etki ve gerekçe görünür; "Daha eski" önceki sayfayı ister', async () => {
    sahteSunucu(true);
    const asil = globalThis.fetch;
    const okunan: string[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const yol = String(adres);
      if (yol.includes('/uretim-emirleri/alisma-gecisleri')) {
        okunan.push(yol.slice(yol.indexOf('/uretim-emirleri')));
        const ortak = { uretimEmriId: 3, emirNo: 'UE-ORN-3', isEmriId: null, opNo: 10, kisi: 'ORN Operatör', eylem: 'baslat', zaman: '2026-01-02T08:00:00.000Z' };
        const satirlar = yol.includes('onceki=') ? [] : [
          { ...ortak, id: 8, kural: 'yetkinlik-yok', kip: 'sor', hazirlikMaddesi: null, gerekce: 'ORN usta yanımda', ayrinti: 'ORN ayrıntı' },
          { ...ortak, id: 7, kural: 'kapsam-disi', kip: 'gec', hazirlikMaddesi: null, gerekce: null, ayrinti: 'ORN ayrıntı' },
        ];
        return new Response(JSON.stringify({ satirlar, onceki: yol.includes('onceki=') ? null : 7 }), { status: 200 });
      }
      return asil(adres, istek);
    });
    const k = await kart();
    // Kart kurallar okunduktan sonra dolar; rastgele sırada önbellek soğuk olabilir (CI sıra tohumu 296324607).
    const d = (await within(k).findByText(/^Geçilen kurallar/, undefined, { timeout: 10000 })).closest('details') as HTMLDetailsElement;
    expect(okunan).toEqual([]);
    d.open = true;
    fireEvent(d, new Event('toggle'));
    expect(await within(d).findByText('İstasyon kapsamı dışında', undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).getAllByText(/ORN Operatör · UE-ORN-3 · Op 10/)).toHaveLength(2);
    expect(within(d).getByText('Gerekçeyle geç · "ORN usta yanımda"')).toBeTruthy();
    expect(within(d).getByText('Uyarır · ORN ayrıntı')).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: 'Daha eski' }));
    expect(await within(d).findByText('Geçilen kural yok.', undefined, { timeout: 10000 })).toBeTruthy();
    expect(okunan).toEqual(['/uretim-emirleri/alisma-gecisleri', '/uretim-emirleri/alisma-gecisleri?onceki=7']);
  }, 40000);
});


// 4672 (karar 21.12 madde 3 a): bilgi uyarıları ayrı bölümde açık/kapalı; yazma terminal kuralı ucundan, ekranın gördüğü değerle.
describe('4672 operatöre gösterilen uyarılar', () => {
  const uyariSatiri = (u: string, baslik: string, deger: boolean) => ({
    ayar: { anahtar: `uretim-emirleri.uyari-${u}`, tur: 'boolean', deger, baslik: `Operatöre uyarı: ${baslik}`, aciklama: 'ORN açıklama.', degistirenEkran: 'Arkon' },
    guncelleyen: null, zaman: null,
  });
  const ile = () => [...etkiAyarlari(), uyariSatiri('girdi-teslim', 'Girdi istasyona teslim edilmedi', false), uyariSatiri('sira-disi-baslatma', 'Önceki adım bitmeden başlatıldı', true)];

  it('bölümde açık sayısı ve satır başına anahtar; kapalı uyarı açılınca doğru anahtarla yazılır', async () => {
    const yazilan = sahteSunucu(true, ile());
    const k = await kart();
    const bolum = within(k).getByRole('region', { name: 'Operatöre gösterilen uyarılar' });
    expect(within(bolum).getByText('1 / 2 açık')).toBeTruthy();
    const teslim = within(bolum).getByRole('switch', { name: 'Girdi istasyona teslim edilmedi' });
    expect(teslim.getAttribute('aria-checked')).toBe('false');
    expect(within(bolum).getByRole('switch', { name: 'Önceki adım bitmeden başlatıldı' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(teslim);
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.uyari-girdi-teslim/degistir', govde: { deger: true, beklenen: false } }]);
    }, { timeout: 10000 });
  }, 30000);

  it('yetkisiz kişi anahtarları kilitli görür, yazamaz', async () => {
    const yazilan = sahteSunucu(false, ile());
    const k = await kart();
    const anahtar = within(within(k).getByRole('region', { name: 'Operatöre gösterilen uyarılar' })).getByRole('switch', { name: 'Girdi istasyona teslim edilmedi' });
    expect(anahtar.hasAttribute('disabled')).toBe(true);
    fireEvent.click(anahtar);
    expect(yazilan).toEqual([]);
  }, 30000);
});
