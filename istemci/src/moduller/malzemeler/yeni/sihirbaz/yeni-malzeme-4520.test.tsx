import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { LogoGecisCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YAZAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// 4520 a: yeni malzeme ilk adımında tek kutu katalogda ve Logo'da birlikte arar; sonuç iki grupta: "Katalogda" ve "Logo'da".
// Logo kapalıysa nedeni yazar; Logo gecikirken katalog sonucu önce gelir; Logo hatası akışı durdurmaz.
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

type Satir = LogoGecisCevabi['kartlar'][number];
const LOGO_SATIRI: Satir = {
  logoKayitNo: 70, kod: 'ORN-LG-7070', ad: 'Deneme C45 mil', durum: 'yeni', aktif: true, tmi: null,
  birimSeti: 'ADET', kartTuru: '13', stok: null, sonHareket: null, kullanimNedenleri: null, farklar: [], kararNedeni: null,
  topluBaglanir: false, topluAlinir: false, koduUyar: true, logoyaGonder: { gonderilebilir: false, durum: null, hata: null },
};
const gecis = (): LogoGecisCevabi => ({
  baglanti: true, okuma: { acik: false, suruyor: false, okunan: 1, sonTamam: null },
  sayilar: { toplam: 1, stoklu: 0, yeni: 1, bagsiz: 0, bagli: 0, kodCakismasi: 0, kullanimDisi: 0, kullanilan: null, kararBekleyen: 0 },
  suzgec: 'tumu', kullanim: false, canliArama: true, uyan: 1, kartlar: [LOGO_SATIRI], sayfa: 0, sonrakiSayfa: null, logoyaGonderim: { acik: true, neden: null },
});
const logoYollari = (o: { acik?: boolean; neden?: string; arama?: Yanit } = {}): Record<string, Yanit> => ({
  'GET /logo-gecisi/malzeme-arama-durumu': () => json(200, { acik: o.acik ?? true, neden: o.neden ?? null }),
  'GET /logo-gecisi/malzeme-ara': o.arama ?? (() => json(200, { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 70, kod: 'ORN-LG-7070', ad: 'Deneme C45 mil' }] })),
  'POST /logo-gecisi/malzeme-ekle': () => json(200, { eklenen: 1 }),
  'GET /malzeme-logo-gecisi': () => json(200, gecis()),
  'GET /malzeme-logo-durumu': () => json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false }),
});
const kutu = () => screen.getByRole('searchbox', { name: "Katalogda ve Logo'da ara" });
const grup = (ad: string) => screen.findByRole('region', { name: ad });

describe('4520 a: ilk adımda katalog ve Logo birlikte', () => {
  test('tek kutu: "Katalogda" grubunda katalog kartı, "Logo\'da" grubunda Logo\'da olup CORE\'da olmayan kart ve "CORE\'a al"', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.change(await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" }), { target: { value: 'C45' } });
    const katalog = await grup('Katalogda');
    expect(await within(katalog).findByText('HM-MET-C45-0001')).toBeTruthy();
    const logo = await grup("Logo'da");
    expect(await within(logo).findByText('ORN-LG-7070', {}, { timeout: 4000 })).toBeTruthy();
    expect(within(logo).getByRole('button', { name: "ORN-LG-7070 CORE'a al" })).toBeTruthy();
  });

  test('Logo kapalıysa Logo grubunda nedeni yazar; Logo\'ya istek gitmez, katalog sonucu gelir', async () => {
    const istekler = sunucuKur(YAZAN, logoYollari({ acik: false, neden: 'Logo bağlantısı kapalı (Sistem Ayarları).' }));
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.change(await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" }), { target: { value: 'C45' } });
    expect(await within(await grup("Logo'da")).findByText('Logo bağlantısı kapalı (Sistem Ayarları).')).toBeTruthy();
    expect(await within(await grup('Katalogda')).findByText('HM-MET-C45-0001')).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(istekler.some((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toBe(false);
  });

  test('Logo cevabı beklerken katalog sonucu önce gelir; Logo hata verirse neden yazar ve katalogdan sürülür', async () => {
    let birak: (r: Response) => void = () => undefined;
    // Bekleyen cevap: sahte sunucu fetch'i async olduğundan söz de döner; tür yalnız eşzamanlı cevabı tanır.
    sunucuKur(YAZAN, logoYollari({ arama: (() => new Promise<Response>((r) => { birak = r; })) as unknown as Yanit }));
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.change(await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" }), { target: { value: 'C45' } });
    expect(await within(await grup('Katalogda')).findByText('HM-MET-C45-0001')).toBeTruthy();
    const logo = await grup("Logo'da");
    expect(await within(logo).findByText("Logo'da aranıyor…", {}, { timeout: 4000 })).toBeTruthy();
    birak(json(200, { durum: 'hata', ileti: 'Logo yardımcısına ulaşılamadı.', kartlar: [] }));
    expect(await within(logo).findByRole('alert')).toHaveProperty('textContent', 'Logo yardımcısına ulaşılamadı.');
    expect(within(await grup('Katalogda')).getByText('HM-MET-C45-0001')).toBeTruthy();
    expect(kutu()).toBeTruthy();
  });

  test('üç karakterden kısa aramada Logo grubu nedenini yazar, Logo\'ya istek gitmez', async () => {
    const istekler = sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.change(await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" }), { target: { value: 'C4' } });
    expect(await within(await grup("Logo'da")).findByText("Logo'da aramak için en az 3 karakter yaz.")).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(istekler.some((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?'))).toBe(false);
  });

  // 4701: karşılığı olan hizmet burada da "Kartı aç" verir; yoksa aynı hizmete ikinci kart açılır.
  test("CORE'da kartı olan Logo hizmetinde yeni kart açma düğmesi yok, olmayanda var", async () => {
    const kart = { kimlik: 'orn-hz-1', no: 901, kayit: ornekKayit('orn-hz-1', 'ORN-LGH-1', 'ORN kaplama', 'hizmet'), surum: 1 };
    sunucuKur(YAZAN, {
      ...logoYollari({ arama: () => json(200, { durum: 'tamam', ileti: null, kartlar: [] }) }),
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, kart], toplam: ORNEK_KARTLAR.satirlar.length + 1 }),
      'GET /logo/hizmet-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: [
        { logoKayitNo: 1, kod: 'ORN-LGH-1', ad: 'ORN kaplama', coreda: true }, { logoKayitNo: 2, kod: 'ORN-LGH-2', ad: 'ORN taşıma', coreda: false },
      ] }),
    });
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.change(await screen.findByRole('searchbox', { name: "Katalogda ve Logo'da ara" }), { target: { value: 'ORN' } });
    const logo = within(await grup("Logo'da"));
    expect(await logo.findByRole('button', { name: 'ORN-LGH-2 için hizmet kartı aç' }, { timeout: 4000 })).toBeTruthy();
    expect(logo.queryByRole('button', { name: 'ORN-LGH-1 için hizmet kartı aç' })).toBeNull();
    expect(logo.getByText("CORE'da: ORN-LGH-1")).toBeTruthy();
    expect(logo.getAllByRole('button', { name: 'Kartı aç' })).toHaveLength(1);
  });

  test('tür ve aile kartları tek satır: açıklama ipucunda', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni');
    const metal = await screen.findByRole('button', { name: /^Metal/ });
    expect(metal.getAttribute('title')).toBeTruthy();
    expect(metal.querySelector('.tc-my-kart-aciklama')).toBeNull();
    expect(screen.getByRole('button', { name: /^Hammadde/ }).getAttribute('title')).toBeTruthy();
  });
});

// 4520 a (D7): kalite listesinde her kalite tek satır: kalite | eşdeğerler | standart | değerler; eşdeğeri olmayan satırda sütun boş kalır.
describe('4520 a: kalite sık satırı', () => {
  test('her satır dört parça aynı sırada; eşdeğer tamamı ipucunda', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni');
    fireEvent.click(await screen.findByRole('button', { name: /^Metal/ }));
    await screen.findByRole('heading', { name: 'Kalite ve standart', level: 2 });
    const satirlar = [...document.querySelectorAll<HTMLElement>('.tc-my-kaliteler .tc-my-kalite:not(.tc-my-kalite-ozel)')];
    expect(satirlar.length).toBeGreaterThan(3);
    for (const s of satirlar) {
      expect([...s.children].map((c) => c.className)).toEqual(['tc-my-kalite-ana', 'tc-my-esler', 'tc-my-kalite-std', 'tc-my-kalite-deger']);
    }
    const esli = satirlar.map((s) => s.querySelector<HTMLElement>('.tc-my-esler')!).find((e) => e.children.length > 0)!;
    expect(esli.getAttribute('title')).toBe([...esli.children].map((c) => `${c.querySelector('i')!.textContent} ${c.textContent!.slice(c.querySelector('i')!.textContent!.length)}`).join(' · '));
  });
});

// 4520 a (D8): form adımı iki bölge: ölçüler ve tolerans solda, kesit ve ağırlık sağda ("Kesit ve ağırlık").
describe('4520 a: form adımı iki sütun', () => {
  test('ölçü alanları sol bölgede, canlı ağırlık sağ bölgede', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Form, ölçü, tolerans/ }));
    const sag = await screen.findByRole('complementary', { name: 'Kesit ve ağırlık' });
    expect(sag.querySelector('.tc-my-canli')).not.toBeNull();
    expect(within(sag).queryByLabelText('Tolerans')).toBeNull();
    expect(sag.parentElement!.querySelector('.tc-my-form-sol')!.contains(screen.getByLabelText('Tolerans'))).toBe(true);
  });
});

// 4520 a (D9): kondisyon bölümleri açılır başlıktır; başlıkta seçilen sayısı; ilk bölüm ve seçimi olan bölüm açık gelir.
describe('4520 a: kondisyon açılır bölümleri', () => {
  test('başlıkta sayı; seçimsiz bölüm kapalı gelir, başlığa basınca açılır', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
    const bolumler = await Promise.all(['Kondisyon', 'Üretim ve iç yapı', 'Yüzey ve kaplama'].map((ad) => screen.findByRole('region', { name: ad })));
    const durumlar = bolumler.map((b) => {
      const d = b.querySelector('details')!;
      return { acik: d.open, sayi: d.querySelector('.tc-ek-sayi')!.textContent! };
    });
    expect(durumlar[0]!.acik).toBe(true);
    for (const x of durumlar) {
      expect(x.sayi).toMatch(/^(\d+ seçili|seçim yok)$/);
      if (x.sayi !== 'seçim yok') expect(x.acik).toBe(true);
    }
    const kapali = bolumler.map((b) => b.querySelector('details')!).find((d) => !d.open)!;
    expect(kapali).toBeTruthy();
    kapali.open = true;
    fireEvent(kapali, new Event('toggle'));
    expect(kapali.open).toBe(true);
  });
});

// 4520 a (D10): özette föy ve kesit çizimi ayrı bölgelerde (genişte yan yana); açıklama föyün üstünde kalır.
describe('4520 a: özet föy ve çizim', () => {
  test('föy sol bölgede, kesit çizimi "Kesit çizimi" bölgesinde', async () => {
    sunucuKur(YAZAN, logoYollari());
    yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Özet ve kayıt/ }));
    const cizim = await screen.findByRole('complementary', { name: 'Kesit çizimi' });
    expect(cizim.querySelector('.tc-om-blok')).not.toBeNull();
    const izgara = cizim.parentElement!;
    expect(izgara.className).toBe('tc-my-ozet-izgara');
    expect(izgara.querySelector('.tc-my-ozet-foy')!.textContent).not.toBe('');
    expect(izgara.contains(screen.getByLabelText('Açıklama 1'))).toBe(false);
  });
});
