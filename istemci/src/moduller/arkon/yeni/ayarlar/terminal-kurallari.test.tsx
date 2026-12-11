import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';

// 4213: Arkon Ayarlar › Üretim › Üretim Terminali başlatma ve bitirme kuralları. Kip yazma terminal kuralı yetkisindedir (karar 3);
// yetkisiz kişi satırları kilitli görür. Değişmeyen engeller kilitli listede durur.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const satir = (anahtar: string, tur: 'secim' | 'boolean', deger: string | boolean) => ({
  ayar: tur === 'secim'
    ? { anahtar, tur, deger, baslik: 'Üretim Terminali: refakat kartı okutmadan başlatma', aciklama: 'Durdur ya da sorarak geç.', secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }], degistirenEkran: 'Arkon' }
    : { anahtar, tur, deger, baslik: 'Üretim Terminali: başlatırken eksik malzeme için otomatik istek', aciklama: 'Açık ya da kapalı.', degistirenEkran: 'Arkon' },
  guncelleyen: null, zaman: null,
});
const KARTSIZ = 'uretim-emirleri.terminal-kartsiz-baslatma';
const OTOMATIK = 'uretim-emirleri.terminal-otomatik-malzeme-istegi';

const UC = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];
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
  etkiSatiri('uretim-emirleri.terminal-hedef-asimi', 'hedefi aşan sağlam sayım', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-eksik-bitirme', 'hedefe ulaşmadan bitirme', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-talimat-eksigi', 'zorunlu talimat maddesi işaretlenmemiş', 'gec'),
  etkiSatiri('uretim-emirleri.terminal-durusta-sayim', 'duruştaki işte sayım', 'durdur', IKI),
  etkiSatiri('uretim-emirleri.terminal-muayene-belgesi', 'muayene adımında zorunlu belge eksik', 'durdur', IKI),
  etkiSatiri('uretim-emirleri.terminal-kisi-karti', 'ortak cihazda kişi kartı', 'gec', IKI),
  etkiSatiri('uretim-emirleri.terminal-malzeme-yok', 'malzeme istasyonda yok', 'gec', IKI),
];
const madde = (kod: string, ad: string, etki: string, kurulum: string, o: { kilitli?: boolean; acik?: boolean; sistem?: boolean } = {}) => ({
  kod, ad, kisa: ad, sistem: o.sistem ?? true, acik: o.acik ?? true, etki, kurulum, kilitli: o.kilitli ?? false, surum: 3,
});
const MADDELER = [
  madde('cizim', 'Çizim revizyonu', 'durdur', 'durdur', { kilitli: true }), madde('yayin', 'Terminale gönderildi', 'durdur', 'durdur', { kilitli: true }),
  madde('cnc', 'NC program', 'gec', 'gec'), madde('talimat-okundu', 'Talimat okundu', 'gec', 'durdur'),
  madde('aparat', 'Aparat', 'gec', 'gec', { acik: false }), madde('orn-ozel', 'ORN özel madde', 'gec', 'gec', { sistem: false }),
];

function sahteSunucu(yazabilir: boolean, etkiler = etkiAyarlari()) {
  sunucuKur(YONETICI);
  const asil = globalThis.fetch;
  const yazilan: { yol: string; govde: unknown }[] = [];
  let kip = 'durdur';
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

async function kart() {
  window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
  arkonAc('/arkon/ayarlar');
  const b = await screen.findByRole('region', { name: 'Ayarlar' }, { timeout: 10000 });
  const baslik = await within(b).findByRole('heading', { name: 'Başlatma ve bitirme kuralları' }, { timeout: 10000 });
  return baslik.closest('.tc-ay6-kart') as HTMLElement;
}

describe('4213 Üretim Terminali kuralları', () => {
  it('varsayılan Durdur gelir; "Sorarak geç" seçilince ekranın gördüğü değerle yazılır', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    const grup = await within(k).findByRole('group', { name: 'Refakat kartı okutmadan başlatma' }, { timeout: 10000 });
    expect(within(grup).getByRole('button', { name: 'Durdur' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: 'Sorarak geç' }));
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: `/uretim-emirleri/terminal-kurallari/${KARTSIZ}/degistir`, govde: { deger: 'sor', beklenen: 'durdur' } }]);
    }, { timeout: 10000 });
    await waitFor(() => { expect(within(grup).getByRole('button', { name: 'Sorarak geç' }).getAttribute('aria-pressed')).toBe('true'); }, { timeout: 10000 });
    expect(within(k).getByText(/Değişmeyen öteki engeller \(11\)/)).toBeTruthy();
  }, 30000);

  it('yetkisiz kişi kipleri kilitli görür, yazamaz', async () => {
    const yazilan = sahteSunucu(false);
    const k = await kart();
    expect(await within(k).findByText(/Salt okunur: kuralları yalnız yönetici değiştirir/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(k).getByText('Şu an: Durdur')).toBeTruthy();
    // 4273 madde 3: üretim müdürü de yalnız görür; ön ayar düğmesi yok, etki düğmeleri kilitli.
    expect(within(k).queryByRole('button', { name: 'Alışma ön ayarı' })).toBeNull();
    const kapsam = within(k).getByRole('group', { name: 'İstasyon kapsamı dışında' });
    for (const d of within(kapsam).getAllByRole('button')) expect(d.hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(kapsam).getByRole('button', { name: 'Durdurur' }));
    const sor = within(k).getByRole('button', { name: 'Sorarak geç' });
    expect(sor.hasAttribute('disabled')).toBe(true);
    expect(within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(sor);
    expect(yazilan).toEqual([]);
  }, 30000);
});

// 4273 (karar 07.12 madde 1-3): satır başına etki; düğmeler gevşekten sıkıya; kurulumdan gevşek satır işaretli; kilitli madde düğmesiz.
describe('4273 satır başına etki', () => {
  it('bölümler, kilitli madde, gevşek işareti; satır ve madde etkisi ekranın gördüğü sürümle yazılır', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    const kapsam = await within(k).findByRole('group', { name: 'İstasyon kapsamı dışında' }, { timeout: 10000 });
    expect(within(kapsam).getAllByRole('button').map((d) => d.textContent)).toEqual(['Uyarır', 'Gerekçeyle geç', 'Durdurur']);
    expect(within(kapsam).getByRole('button', { name: 'Uyarır' }).getAttribute('aria-pressed')).toBe('true');
    const satirKapsam = kapsam.closest('.tc-ay6-satir') as HTMLElement;
    expect(within(satirKapsam).getByText('● Varsayılan: Durdurur · alışma ön ayarından')).toBeTruthy();
    // Kurulumdaki satırda işaret yok; iki etkili satırda Gerekçeyle geç yok.
    const yetkinlik = within(k).getByRole('group', { name: 'İstasyon yetkinliği yok' }).closest('.tc-ay6-satir') as HTMLElement;
    expect(within(yetkinlik).queryByText(/Varsayılan:/)).toBeNull();
    expect(within(within(k).getByRole('group', { name: 'Duruştaki işte sayım' })).getAllByRole('button').map((d) => d.textContent)).toEqual(['Uyarır', 'Durdurur']);
    expect(within(k).getByRole('group', { name: 'Başlatırken' }).textContent).toContain('12 kural');
    expect(within(k).getByRole('group', { name: 'Üretim sırasında' }).textContent).toContain('7 kural + 2 kilitli');
    // 4390: malzeme yok kilitli listeden çıktı, Üretim sırasında Uyarır / Durdurur satırıdır (kullanıcı 11.12: kurulum Uyarır, işaretsiz).
    const malzeme = within(k).getByRole('group', { name: 'Malzeme istasyonda yok' });
    expect(within(malzeme).getAllByRole('button').map((d) => d.textContent)).toEqual(['Uyarır', 'Durdurur']);
    expect(within(malzeme).getByRole('button', { name: 'Uyarır' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(malzeme.closest('.tc-ay6-satir') as HTMLElement).queryByText(/Varsayılan:/)).toBeNull();
    expect(within(k).queryByText('Malzeme istasyona gelmeden sayım')).toBeNull();
    // Kilitli madde düğmesiz, kapalı madde listelenmez, özel madde ayarlıdır.
    const cizim = within(k).getByText('Çizim revizyonu').closest('.tc-ay6-satir') as HTMLElement;
    expect(within(cizim).queryAllByRole('button')).toHaveLength(0);
    expect(within(cizim).getByText('Kilitli · Yanlış revizyonla üretilir.')).toBeTruthy();
    expect(within(k).queryByRole('group', { name: 'Aparat' })).toBeNull();
    expect(within(k).getByText(/Kapalı hazırlık maddesi 1/)).toBeTruthy();
    expect(within(k).getByRole('group', { name: 'ORN özel madde' })).toBeTruthy();
    expect(within(k).getByText(/Varsayılandan farklı 3 satır · son 7 günde 12 geçiş/)).toBeTruthy();

    fireEvent.click(within(kapsam).getByRole('button', { name: 'Durdurur' }));
    fireEvent.click(within(within(k).getByRole('group', { name: 'NC program' })).getByRole('button', { name: 'Gerekçeyle geç' }));
    await waitFor(() => {
      expect(yazilan).toEqual([
        { yol: `/uretim-emirleri/terminal-kurallari/${KAPSAM}/degistir`, govde: { deger: 'durdur', beklenen: 'gec' } },
        { yol: '/uretim-emirleri/terminal-kurallari/madde/cnc/etki', govde: { etki: 'sor', surum: 3 } },
      ]);
    }, { timeout: 10000 });
  }, 40000);

  it('ön ayar: pencere değişecek satırları gösterir; Uygula yazar, Vazgeç yazmaz', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    fireEvent.click(await within(k).findByRole('button', { name: 'Alışma ön ayarı' }, { timeout: 10000 }));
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
      'İstasyon kapsamı dışındaUyarır → Durdurur', 'Ortak cihazda kişi kartıUyarır → Durdurur', 'Talimat okunduUyarır → Durdurur',
    ]);
    fireEvent.click(within(p2).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/on-ayar', govde: { on: 'kurulum' } }]); }, { timeout: 10000 });
  }, 40000);

  it('ön ayar (P14): Alışma penceresinde Uygula alışma ön ayarını gönderir', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    fireEvent.click(await within(k).findByRole('button', { name: 'Alışma ön ayarı' }, { timeout: 10000 }));
    const p = await screen.findByRole('dialog', { name: 'Alışma ön ayarı uygulansın mı?' });
    fireEvent.click(within(p).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/on-ayar', govde: { on: 'alisma' } }]); }, { timeout: 10000 });
  }, 40000);

  it('ön ayar (P7): değişecek satır yoksa Uygula pasif, yazılmaz', async () => {
    const alismada = new Set(['yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi'].map((a) => `uretim-emirleri.terminal-${a}`));
    const yazilan = sahteSunucu(true, etkiAyarlari().map((x) => (alismada.has(x.ayar.anahtar) ? { ...x, ayar: { ...x.ayar, deger: 'gec' } } : x)));
    const k = await kart();
    fireEvent.click(await within(k).findByRole('button', { name: 'Alışma ön ayarı' }, { timeout: 10000 }));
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
    const kapsam = await within(k).findByRole('group', { name: 'İstasyon kapsamı dışında' }, { timeout: 10000 });
    expect(within(kapsam).getByRole('button', { name: 'Durdurur' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(kapsam).getByRole('button', { name: 'Uyarır' }).getAttribute('aria-pressed')).toBe('false');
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

// 4275 (kart madde 6; karar 07.12 SM3 "c"): Elle üretim girişi kartı. Engel başına Durdur / Uyarıyla geç (malzeme yok dahil, D2c); yazma
// terminal kurallarının ucundan, ekranın gördüğü değerle; yetkisiz salt okunur.
const ELLE_IKI = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'uyar', etiket: 'Uyarıyla geç' }];
const elleSatirlari = (uyaran: readonly string[] = []) => ['ilk-parca', 'makine-dolu', 'istasyon-dolu', 'yetkinlik', 'kapsam', 'smartes-makinesi', 'hazirlik', 'cizim', 'malzeme-yok',
  'atama-disi', 'makine-ayrimi']
  .map((k) => ({
    ayar: { anahtar: `uretim-emirleri.elle-engel-${k}`, tur: 'secim', deger: uyaran.includes(k) ? 'uyar' : 'durdur', baslik: `Elle üretim girişi: ${k}`, aciklama: `ORN ${k} açıklaması.`, secenekler: ELLE_IKI, degistirenEkran: 'Arkon' },
    guncelleyen: null, zaman: null,
  }));
async function elleKarti() {
  window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
  arkonAc('/arkon/ayarlar');
  const b = await screen.findByRole('region', { name: 'Ayarlar' }, { timeout: 10000 });
  const baslik = await within(b).findByRole('heading', { name: 'Elle üretim girişi' }, { timeout: 10000 });
  const k = baslik.closest('.tc-ay6-kart') as HTMLElement;
  await within(k).findByRole('group', { name: 'İlk parça kararı bekleniyor' }, { timeout: 10000 });
  return k;
}

describe('4275 Elle üretim girişi kartı', () => {
  it('on bir engel Durdur / Uyarıyla geç (malzeme yok dahil), uyaran sayısı; seçim ekranın gördüğü değerle yazılır', async () => {
    const yazilan = sahteSunucu(true, [...etkiAyarlari(), ...elleSatirlari(['makine-dolu'])]);
    const k = await elleKarti();
    expect(within(k).getAllByRole('group')).toHaveLength(11);
    expect(within(k).getByText('1 engel uyarıyla geçer')).toBeTruthy();
    const dolu = within(k).getByRole('group', { name: 'Makine o saatte dolu' });
    expect(within(dolu).getByRole('button', { name: 'Uyarıyla geç' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(k).getByText('ORN ilk-parca açıklaması.')).toBeTruthy();
    const malzeme = within(k).getByRole('group', { name: 'Malzeme istasyonda yok' });
    expect(within(malzeme).getAllByRole('button').map((d) => d.textContent)).toEqual(['Durdur', 'Uyarıyla geç']);
    expect(within(k).getByText(/makinede elle girişin kapalı olması ve Hazırlık'ta elle "eksik" işareti her zaman durdurur/)).toBeTruthy();
    const ilk = within(k).getByRole('group', { name: 'İlk parça kararı bekleniyor' });
    fireEvent.click(within(ilk).getByRole('button', { name: 'Durdur' }));
    fireEvent.click(within(ilk).getByRole('button', { name: 'Uyarıyla geç' }));
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: '/uretim-emirleri/terminal-kurallari/uretim-emirleri.elle-engel-ilk-parca/degistir', govde: { deger: 'uyar', beklenen: 'durdur' } }]);
    }, { timeout: 10000 });
  }, 30000);

  it('hepsi Durdur iken "Hepsi durdurur"; yetkisiz salt okunur, düğmeler kilitli, yazılmaz', async () => {
    const yazilan = sahteSunucu(false, [...etkiAyarlari(), ...elleSatirlari()]);
    const k = await elleKarti();
    expect(within(k).getByText('Hepsi durdurur')).toBeTruthy();
    expect(within(k).getByText(/Salt okunur: elle giriş kurallarını yalnız yönetici değiştirir/)).toBeTruthy();
    const smartes = within(k).getByRole('group', { name: 'SmartES makinesi' });
    for (const d of within(smartes).getAllByRole('button')) expect(d.hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(smartes).getByRole('button', { name: 'Uyarıyla geç' }));
    expect(yazilan).toEqual([]);
  }, 30000);
});
