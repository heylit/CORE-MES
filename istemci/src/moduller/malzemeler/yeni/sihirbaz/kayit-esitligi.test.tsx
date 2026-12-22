import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { hizmetKartiYolu } from '../../../satin-alma/disari.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YAZAN, json, sunucuKur, yeniEkranAc, type Istek } from '../test-ortak.tsx';

// 4715: tek sayfa kayıt yolunu değiştirmez. Aynı girdi adımlı ekranda ve tek sayfada doldurulur; giden istekler (yöntem, yol, gövde, sürüm)
// birebir aynı olmalıdır. Veriler uydurmadır (ORN-).
const duzen = vi.hoisted(() => ({ tek: true }));
vi.mock('./duzen.ts', () => ({ get TEK_SAYFA() { return duzen.tek; } }));

type Kayit = Record<string, unknown> & { g: Record<string, unknown>; com: Record<string, unknown>; opts: Record<string, unknown>; dims: Record<string, unknown> };
interface Govde { kayit: Kayit; surum: number | null; ozet: Record<string, unknown> }
interface EkKart { kimlik: string; kayit: Record<string, unknown>; surum?: number }

const AN = new Date('2026-01-15T09:00:00Z');

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

// --- Ekranı kullanma: iki düzende yalnız bölüme gitme ve kaydetme yolu ayrılır.
const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bolumDugmesi = (ad: string) => (duzen.tek ? within(screen.getByRole('group', { name: 'Kart bölümleri' })) : within(screen.getByRole('navigation', { name: 'Adımlar' })))
  .getByRole('button', { name: new RegExp(kacir(ad)) }) as HTMLButtonElement;
const acikMi = (ad: string) => screen.queryAllByRole('heading', { name: ad, level: 2 }).length > 0;
const bolum = (ad: string) => { if (!acikMi(ad)) fireEvent.click(bolumDugmesi(ad)); expect(acikMi(ad)).toBe(true); };
const govde = () => document.querySelector<HTMLElement>(duzen.tek ? '.tc-my-tek-govde' : '.tc-my-govde')!;
const bas = (metin: string) => {
  const d = within(govde()).getAllByRole('button').find((x) => x.textContent?.trim().startsWith(metin));
  if (!d) throw new Error(`Düğme yok: ${metin}`);
  fireEvent.click(d);
};
const yaz = (etiket: string, deger: string) => { fireEvent.change(within(govde()).getAllByLabelText(new RegExp(`^${kacir(etiket)}`))[0]!, { target: { value: deger } }); };
const sec = (grup: string, deger: string) => { fireEvent.click(within(within(govde()).getByRole('radiogroup', { name: grup })).getByRole('radio', { name: deger })); };
const isaretle = (grup: string, deger: string) => { fireEvent.click(within(within(govde()).getAllByRole('group', { name: grup })[0]!).getByRole('button', { name: deger })); };
const aile = (k: string) => { fireEvent.click(document.querySelector(`button.tc-my-kart[data-aile="${k}"]`)!); };
const kategori = (ad: string) => { fireEvent.click([...document.querySelectorAll('.tc-my-kart-kat')].find((x) => x.textContent === ad)!); };
const sonBolum = 'Özet ve kayıt';
const kaydetDugmesi = async () => {
  if (!duzen.tek && !acikMi(sonBolum)) fireEvent.click(bolumDugmesi(sonBolum));
  return screen.findByRole('button', { name: /^(Kataloğa kaydet|Değişiklikleri kaydet|\d+ varyantı kataloğa kaydet)$/ });
};

const TICARI = 'Ticari ve sertifika';
const KALITE = 'Kalite ve standart';
const FORM = 'Form, ölçü, tolerans';
const DURUM = 'Kondisyon, üretim, yüzey';
const cubuk = () => { aile('metal'); bolum(KALITE); bas('Islah, otomat'); bas('C45'); bolum(FORM); bas('Yuvarlak çubuk'); };

async function ekraniKur(adres: string, kartlar: readonly EkKart[], taslak: string | null = null): Promise<Istek[]> {
  vi.useFakeTimers({ toFake: ['Date'], now: AN });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  localStorage.clear();
  if (taslak !== null) localStorage.setItem('tmi-malzemeler-yarim-taslak', taslak);
  const satirlar = [...ORNEK_KARTLAR.satirlar, ...kartlar.map((k, i) => ({ kimlik: k.kimlik, no: 100 + i, kayit: k.kayit, surum: k.surum ?? 7 }))];
  const istekler = sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }) });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (a: string, secenek?: RequestInit) => {
    const m = /\/malzeme-katalogu-kartlari\/([^/]+)\/(kaydet|revizyon-olarak-bagla|recete-rota-kopyasi)$/.exec(a);
    if (m && secenek?.method === 'POST') {
      istekler.push({ yontem: 'POST', yol: a.replace('/api', ''), govde: JSON.parse(String(secenek.body)) as unknown });
      return json(200, m[2] === 'kaydet' ? { id: decodeURIComponent(m[1]!), stok_kodu: 'ORN-KOD-1', surum: 8 } : { id: decodeURIComponent(m[1]!), durum: 'acildi' });
    }
    return asil(a, secenek);
  }));
  yeniEkranAc(adres);
  await screen.findByRole(duzen.tek ? 'group' : 'navigation', { name: duzen.tek ? 'Kart bölümleri' : 'Adımlar' });
  return istekler;
}
const yazmalar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET').map(({ yontem, yol, govde: g }) => ({ yontem, yol, govde: g }));

async function gonderilen(tek: boolean, adres: string, kartlar: readonly EkKart[], doldur: () => void | Promise<void>): Promise<ReturnType<typeof yazmalar>> {
  duzen.tek = tek;
  const istekler = await ekraniKur(adres, kartlar);
  await doldur();
  fireEvent.click(await kaydetDugmesi());
  await waitFor(() => { expect(yazmalar(istekler).some((i) => i.yol.endsWith('/kaydet'))).toBe(true); });
  await new Promise((r) => { setTimeout(r, 30); });
  const y = yazmalar(istekler);
  cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
  return y;
}
const kayitlar = (l: ReturnType<typeof yazmalar>) => l.filter((i) => i.yol.endsWith('/kaydet')).map((i) => i.govde as Govde);

const mamul = (kimlik: string, rev: string, ek: Record<string, unknown> = {}) => ({
  ...ornekKayit(kimlik, `MM-ORN-${rev}`, 'ORN mamul', 'mamul'), g: { ad: 'ORN mamul', resim: 'ORN-DWG-1', rev }, onay: { durum: 'aktif' }, ...ek,
});
const sarf = (kimlik: string, onay: string, ek: Record<string, unknown> = {}) => ({
  ...ornekKayit(kimlik, 'SF-ORN-00001', 'ORN sarf', 'sarf'), fam: null, cls: null, grade: null, form: null, dims: {},
  g: { kat: 'kaynak', tur: 'Gazaltı teli (MIG/MAG)', sinif: 'AWS A5.18 ER70S-6', marka: 'ORN marka' }, onay: { durum: onay }, ...ek,
});

interface Satir { ad: string; adres: string; kartlar?: readonly EkKart[]; doldur: () => void | Promise<void>; bekle: (g: Govde, hepsi: ReturnType<typeof yazmalar>) => void }

const YENI: readonly Satir[] = [
  { ad: 'hammadde çubuk', adres: '/malzemeler/yeni', doldur: () => { cubuk(); yaz('Çap', '63'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ fam: 'metal', grade: 'C45', dims: { d: 63 } }); expect(g.surum).toBeNull(); } },
  {
    ad: 'hammadde levha', adres: '/malzemeler/yeni',
    doldur: () => { aile('metal'); bolum(KALITE); bas('Alüminyum (dövme / hadde)'); bas('EN AW-6082'); bolum(FORM); bas('Levha / sac'); yaz('Kalınlık', '12'); },
    bekle: (g) => { expect(g.kayit).toMatchObject({ grade: '6082', dims: { t: 12 } }); },
  },
  {
    ad: 'hammadde boru', adres: '/malzemeler/yeni',
    doldur: () => { aile('metal'); bolum(KALITE); bas('Paslanmaz çelik'); bas('1.4301'); bolum(FORM); bas('Boru'); },
    bekle: (g) => { expect(g.kayit.form).toBe('boru'); },
  },
  {
    ad: 'hammadde polimer', adres: '/malzemeler/yeni',
    doldur: () => { aile('plastik'); bolum(KALITE); bas('Mühendislik'); fireEvent.click(document.querySelector<HTMLElement>('.tc-my-kaliteler .tc-my-kalite')!); bolum(FORM); bas('Levha'); },
    bekle: (g) => { expect(g.kayit.fam).toBe('plastik'); },
  },
  { ad: 'yarı mamul', adres: '/malzemeler/yeni?tur=yarimamul', doldur: () => { bolum('Tanım'); yaz('Parça adı', 'ORN flanş'); sec('Parça tipi', 'Tornalanmış parça'); yaz('Teknik resim no', 'ORN-DWG-9'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'yarimamul', g: { ad: 'ORN flanş', resim: 'ORN-DWG-9' } }); } },
  { ad: 'mamul', adres: '/malzemeler/yeni?tur=mamul', doldur: () => { bolum('Tanım'); yaz('Ürün adı', 'ORN pompa'); bolum('Ticari bilgiler'); yaz('Yerlilik oranı', '70'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'mamul', g: { ad: 'ORN pompa', yerlilik: 70 } }); } },
  { ad: 'sarf', adres: '/malzemeler/yeni?tur=sarf', doldur: () => { kategori('Kaynak sarfı'); bolum('Özellikler'); sec('Tür', 'TIG çubuğu'); yaz('Sınıflandırma', 'ORN-SINIF'); bolum('Ticari bilgiler'); yaz('Marka', 'ORN marka'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'sarf', g: { kat: 'kaynak', marka: 'ORN marka' } }); } },
  { ad: 'demirbaş', adres: '/malzemeler/yeni?tur=demirbas', doldur: () => { kategori('El aleti ve elektrikli alet'); bolum('Kimlik ve konum'); yaz('Demirbaş adı', 'ORN matkap'); bolum('Satın alma ve garanti'); yaz('Alış tarihi', '2025-05-04'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'demirbas', g: { ad: 'ORN matkap', alis: '2025-05-04' } }); } },
  { ad: 'ticari mal', adres: '/malzemeler/yeni?tur=ticari_mal', doldur: () => { bolum('Tanım'); yaz('Ürün adı', 'ORN sensör'); bolum('Ticari bilgiler'); yaz('Menşei', 'ORN ülke'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'ticari_mal', g: { ad: 'ORN sensör', mensei: 'ORN ülke' } }); } },
  { ad: 'hizmet', adres: '/malzemeler/yeni?tur=hizmet', doldur: () => { kategori('Fason işçilik'); bolum('Hizmet tanımı'); sec('Hizmet yönü', 'Alınan'); sec('Çeşit', 'Taşlama'); yaz('Hizmet adı', 'ORN taşlama'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'hizmet', g: { kat: 'fason', yon: 'Alınan', cesit: 'Taşlama' } }); } },
  {
    ad: 'yedi eksenin hepsi dolu hammadde', adres: '/malzemeler/yeni',
    doldur: () => {
      cubuk(); yaz('Çap', '80'); yaz('Tolerans', 'h9');
      bolum(DURUM); sec('Mekanik dayanım', 'EN 10277'); sec('Isıl işlem / temper durumu', 'Normalized'); sec('Üretim yöntemi', 'Serbest dövme');
      sec('Ultrasonik muayene (UT) kabul sınıfı', 'EN 10308 Kalite 3'); sec('Yüzey durumu', 'Kabuk soyulmuş'); sec('Kaplama standardı', 'ISO 2081');
      bolum('Teknik özellikler'); fireEvent.change(within(govde()).getAllByRole('textbox')[0]!, { target: { value: '7,9' } });
      bolum(TICARI); isaretle('Sertifika ve uygunluk', 'EN 10204 3.1'); yaz('Notlar', 'ORN not');
      bolum(sonBolum); yaz('Açıklama 2', 'ORN AÇIKLAMA');
    },
    bekle: (g) => {
      expect(g.kayit).toMatchObject({ tol: 'h9', dims: { d: 80 }, com: { not: 'ORN not', ac2: 'ORN AÇIKLAMA' }, acManual: [false, true, false] });
      expect(Object.keys(g.kayit['ov'] as object)).toHaveLength(1);
      expect(g.kayit.opts).toMatchObject({ mekstd: 'EN 10277', uretim: 'Serbest dövme', ut: 'EN 10308 Kalite 3', yuzey: 'Kabuk soyulmuş', kaplamastd: 'ISO 2081' });
      expect(g.kayit.com['sertifika']).toHaveLength(1);
    },
  },
];

const ACILISLAR: readonly Satir[] = [
  { ad: 'kopya', adres: '/malzemeler/yeni?kopya=mornek1', doldur: () => { bolum(FORM); yaz('Çap', '72'); }, bekle: (g) => { expect(g.kayit.dims).toMatchObject({ d: 72 }); expect(g.kayit['id']).not.toBe('mornek1'); } },
  {
    ad: 'revizyon', adres: '/malzemeler/yeni?revizyon=mr2&ana=mana', kartlar: [{ kimlik: 'mana', kayit: mamul('mana', 'R01') }, { kimlik: 'mr2', kayit: mamul('mr2', 'R02') }],
    doldur: () => { bolum('Tanım'); yaz('Revizyon', 'R03'); },
    bekle: (g, hepsi) => { expect(g.kayit.g['rev']).toBe('R03'); expect(hepsi.some((i) => i.yol.endsWith('/revizyon-olarak-bagla'))).toBe(true); },
  },
  {
    ad: 'talepten hizmet kartı (4701)', adres: hizmetKartiYolu({ ad: 'ORN kaplama', birim: 'saat', kategori: 'Nakliye', kalem: '3' }),
    doldur: () => { bolum('Hizmet tanımı'); sec('Çeşit', 'Yurt içi'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'hizmet', g: { ad: 'ORN kaplama', yon: 'Alınan' }, com: { birim: 'saat' } }); },
  },
  {
    ad: 'Logo satırından hizmet kartı (4654)', adres: hizmetKartiYolu({ ad: 'ORN taşıma', logoKodu: 'ORN-LGH-1', kategori: 'Nakliye' }),
    doldur: () => { bolum('Hizmet tanımı'); sec('Çeşit', 'Yurt içi'); }, bekle: (g) => { expect(g.kayit.com['eskiKod']).toBe('ORN-LGH-1'); },
  },
  { ad: 'katalogdan metinle, ölçülü', adres: `/malzemeler/yeni?metin=${encodeURIComponent('42CrMo4 Ø77x3000 ıslah')}`, doldur: () => undefined, bekle: (g) => { expect(g.kayit).toMatchObject({ grade: '42CRMO4', dims: { d: 77 } }); } },
  { ad: 'katalogdan metinle, ölçüsüz', adres: `/malzemeler/yeni?metin=${encodeURIComponent('C45 lama')}`, doldur: () => { bolum(FORM); yaz('Kalınlık', '13'); yaz('Genişlik', '61'); yaz('Boy', '900'); }, bekle: (g) => { expect(g.kayit).toMatchObject({ grade: 'C45', dims: { a: 61, b: 13, l: 900 } }); } },
];

const DUZENLEME: readonly Satir[] = [
  {
    ad: 'taslak kartta bir alan', adres: '/malzemeler/yeni?kart=mdz1', kartlar: [{ kimlik: 'mdz1', kayit: sarf('mdz1', 'taslak'), surum: 11 }],
    doldur: () => { bolum('Ticari bilgiler'); yaz('Marka', 'ORN yeni marka'); }, bekle: (g) => { expect(g.surum).toBe(11); expect(g.kayit.g['marka']).toBe('ORN yeni marka'); },
  },
  {
    ad: 'taslak kart hiç değişmeden', adres: '/malzemeler/yeni?kart=mdz1', kartlar: [{ kimlik: 'mdz1', kayit: sarf('mdz1', 'taslak'), surum: 11 }],
    doldur: () => undefined, bekle: (g) => { expect(g.surum).toBe(11); expect(g.kayit.g['marka']).toBe('ORN marka'); },
  },
  {
    ad: 'onaylı kartta bir alan (talep)', adres: '/malzemeler/yeni?kart=mdz2', kartlar: [{ kimlik: 'mdz2', kayit: sarf('mdz2', 'aktif'), surum: 5 }],
    doldur: () => { bolum('Ticari bilgiler'); yaz('Marka', 'ORN yeni marka'); }, bekle: (g) => { expect(g.surum).toBe(5); expect(g.kayit['talep']).toMatchObject({ durum: 'beklemede', yeni: { g: { marka: 'ORN yeni marka' } } }); expect(g.kayit.g['marka']).toBe('ORN marka'); },
  },
  {
    ad: 'bekleyen talepli kart (4628)', adres: '/malzemeler/yeni?kart=mdz3',
    kartlar: [{ kimlik: 'mdz3', surum: 6, kayit: sarf('mdz3', 'aktif', { talep: { durum: 'beklemede', by: 7, byAd: 'Deneme Yazan', t: 1, farklar: [], yeni: sarf('mdz3', 'aktif', { g: { kat: 'kaynak', tur: 'Gazaltı teli (MIG/MAG)', sinif: 'ORN-BEKLEYEN', marka: 'ORN marka' } }) } }) }],
    doldur: () => { bolum('Ticari bilgiler'); yaz('Marka', 'ORN üçüncü marka'); },
    bekle: (g) => { expect(g.kayit['talep']).toMatchObject({ yeni: { g: { marka: 'ORN üçüncü marka', sinif: 'ORN-BEKLEYEN' } } }); },
  },
];

describe('4715: adımlı ekran ve tek sayfa aynı kaydı gönderir', () => {
  test.each([...YENI, ...ACILISLAR, ...DUZENLEME])('$ad', async (s) => {
    const eski = await gonderilen(false, s.adres, s.kartlar ?? [], s.doldur);
    const yeni = await gonderilen(true, s.adres, s.kartlar ?? [], s.doldur);
    s.bekle(kayitlar(yeni)[0]!, yeni);
    expect(yeni).toEqual(eski);
  });
});

const SIZINTI: readonly Satir[] = [
  {
    ad: 'kalite değişince elle girilen teknik değer kalmaz', adres: '/malzemeler/yeni',
    doldur: () => { cubuk(); bolum('Teknik özellikler'); fireEvent.change(within(govde()).getAllByRole('textbox')[0]!, { target: { value: '7,1' } }); bolum(KALITE); bas('42CrMo4'); },
    bekle: (g) => { expect(g.kayit['grade']).toBe('42CRMO4'); expect(g.kayit['ov']).toEqual({}); },
  },
  {
    ad: 'form değişince önceki formun ölçüsü kalmaz', adres: '/malzemeler/yeni',
    doldur: () => { cubuk(); yaz('Çap', '91'); bas('Levha / sac'); yaz('Kalınlık', '14'); },
    bekle: (g) => { expect(g.kayit['form']).toBe('levha'); expect(g.kayit.dims).not.toHaveProperty('d'); expect(g.kayit.dims).toMatchObject({ t: 14 }); },
  },
  {
    ad: 'aile değişince kalite, form ve seçimler kalmaz', adres: '/malzemeler/yeni',
    doldur: () => {
      cubuk(); bolum(DURUM); sec('Isıl işlem / temper durumu', 'Normalized'); bolum('Tür ve aile'); aile('plastik');
      bolum(KALITE); fireEvent.click(document.querySelector<HTMLElement>('.tc-my-kaliteler .tc-my-kalite')!); bolum(FORM); bas('Levha');
    },
    bekle: (g) => { expect(g.kayit).toMatchObject({ fam: 'plastik', form: 'levha' }); expect(JSON.stringify(g.kayit.opts)).not.toContain('Normalize'); },
  },
  {
    ad: 'tür değişince önceki türün alanları kalmaz', adres: '/malzemeler/yeni?tur=sarf',
    doldur: () => {
      kategori('Kaynak sarfı'); bolum('Özellikler'); sec('Tür', 'TIG çubuğu'); bolum('Malzeme türü');
      fireEvent.click(document.querySelector('button.tc-my-kart[data-tur="ticari_mal"]')!); bolum('Tanım'); yaz('Ürün adı', 'ORN sensör');
    },
    bekle: (g) => { expect(g.kayit).toMatchObject({ tur: 'ticari_mal', g: { ad: 'ORN sensör' } }); expect(g.kayit.g).not.toHaveProperty('kat'); expect(g.kayit.g).not.toHaveProperty('tur'); },
  },
];

describe('4715: doldurma sırası', () => {
  const ticari = () => { bolum(TICARI); isaretle('Sertifika ve uygunluk', 'EN 10204 3.1'); yaz('Notlar', 'ORN not'); };
  const durum = () => { bolum(DURUM); sec('Üretim yöntemi', 'Serbest dövme'); };

  test('aynı girdi iki sırayla aynı gövdeyi verir', async () => {
    const duz = await gonderilen(true, '/malzemeler/yeni', [], () => { cubuk(); yaz('Çap', '64'); durum(); ticari(); });
    const ters = await gonderilen(true, '/malzemeler/yeni', [], () => { cubuk(); ticari(); durum(); bolum(FORM); yaz('Çap', '64'); });
    expect(kayitlar(duz)[0]!.kayit).toMatchObject({ dims: { d: 64 }, com: { not: 'ORN not' }, opts: { uretim: 'Serbest dövme' } });
    expect(ters).toEqual(duz);
  });

  test.each([false, true])('zorunlular bitmeden sonraki bölümlere geçilmez (tek sayfa: %s)', async (tek) => {
    duzen.tek = tek;
    await ekraniKur('/malzemeler/yeni', []);
    aile('metal');
    expect(bolumDugmesi(FORM).disabled).toBe(true);
    expect(bolumDugmesi(TICARI).disabled).toBe(true);
    bolum(KALITE); bas('Islah, otomat'); bas('C45');
    expect(bolumDugmesi(FORM).disabled).toBe(false);
    expect(bolumDugmesi(TICARI).disabled).toBe(true);
  });

  test.each(SIZINTI)('$ad', async (s) => {
    const eski = await gonderilen(false, s.adres, [], s.doldur);
    const yeni = await gonderilen(true, s.adres, [], s.doldur);
    s.bekle(kayitlar(yeni)[0]!, yeni);
    expect(yeni).toEqual(eski);
  });
});

describe('4715: tek sayfada kaydet kapısı', () => {
  beforeEach(() => { duzen.tek = true; });
  const kaydet = async () => { fireEvent.click(await kaydetDugmesi()); };

  test('eksikle Kaydet istek atmaz, bölüm kapalı olsa da ilk eksiği açar ve söyler', async () => {
    const istekler = await ekraniKur('/malzemeler/yeni', []);
    aile('metal');
    fireEvent.click(bolumDugmesi(KALITE));
    expect(acikMi(KALITE)).toBe(false);
    await kaydet();
    expect(acikMi(KALITE)).toBe(true);
    expect(await screen.findByText('Önce kalite ve standart bölümünü tamamla.')).toBeTruthy();
    expect(yazmalar(istekler)).toEqual([]);
  });

  test('kayıttan sonra özet bölümü açılır ve sonuç bandı görünür', async () => {
    await ekraniKur('/malzemeler/yeni?tur=mamul', []);
    bolum('Tanım'); yaz('Ürün adı', 'ORN pompa');
    await kaydet();
    expect(await screen.findByText(/^Kataloğa kaydedildi/)).toBeTruthy();
    expect(acikMi(sonBolum)).toBe(true);
    expect(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' })).toBeTruthy();
  });

  test('sürüm çakışmasında ileti çıkar; açık bölüm ve girilen değer durur', async () => {
    const asilKartlar = [{ kimlik: 'mdz1', kayit: sarf('mdz1', 'taslak'), surum: 11 }];
    await ekraniKur('/malzemeler/yeni?kart=mdz1', asilKartlar);
    const once = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (a: string, i?: RequestInit) => (a.endsWith('/kaydet') ? json(409, { kod: 'CAKISMA', mesaj: 'Kart arada değişti; yenileyip tekrar dene.' }) : once(a, i))));
    bolum('Ticari bilgiler'); yaz('Marka', 'ORN yarım marka');
    await kaydet();
    expect(await screen.findByText('Kart arada değişti; yenileyip tekrar dene.')).toBeTruthy();
    expect(acikMi('Ticari bilgiler')).toBe(true);
    expect((within(govde()).getByLabelText('Marka') as HTMLInputElement).value).toBe('ORN yarım marka');
  });

  test('kaydedilmemiş değişiklikle çıkış sorar; vazgeçilirse girilen durur', async () => {
    await ekraniKur('/malzemeler/yeni?tur=mamul', []);
    bolum('Tanım'); yaz('Ürün adı', 'ORN pompa');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByTestId('adres').textContent).toContain('/malzemeler/yeni');
    expect((within(govde()).getByLabelText(/^Ürün adı/) as HTMLInputElement).value).toBe('ORN pompa');
  });

  test('adımlı ekranda yarım kalan taslak tek sayfada aynı bölümde sürer ve aynı kaydı verir', async () => {
    duzen.tek = false;
    await ekraniKur('/malzemeler/yeni', []);
    cubuk(); yaz('Çap', '58');
    const taslak = localStorage.getItem('tmi-malzemeler-yarim-taslak');
    expect(taslak).toContain('58');
    cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
    duzen.tek = true;
    const istekler = await ekraniKur('/malzemeler/yeni', [], taslak);
    expect(acikMi(FORM)).toBe(true);
    expect((within(govde()).getAllByLabelText(/^Çap/)[0] as HTMLInputElement).value).toBe('58');
    await kaydet();
    await waitFor(() => { expect(yazmalar(istekler)).toHaveLength(1); });
    expect(yazmalar(istekler)).toEqual(await gonderilen(false, '/malzemeler/yeni', [], () => { cubuk(); yaz('Çap', '58'); }));
  });
});
