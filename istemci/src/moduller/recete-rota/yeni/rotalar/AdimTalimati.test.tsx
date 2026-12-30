import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { TalimatlarCevabi, TalimatSablonlariCevabi, TalimatSablonuCevabi } from '#paylasilan/sozlesme/rota.ts';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../../../ortak/veri/cakisma-test-ortak.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// Uydurma talimat: yayında 2. sürüm (tek adım) ve bir şablon.
const kisi = { id: 1, ad: 'Deneme 1' };
const YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'rota.talimat-yaz'] };
const yayin = (baslik: string) => ({ sira: 1, baslik, metin: null, kontrol: { tur: 'onay' as const }, zorunlu: true, medya: [], asama: 'uretim' as const, hedefSureDk: null });
const YAYINDA: TalimatlarCevabi = {
  surumler: [{ surum: 2, metin: 'Programı doğrula', yazan: kisi, yazma: '2026-10-28T10:00:00.000Z', adimli: true, adimlar: [yayin('Programı doğrula')], koken: null }],
  taslak: null,
};
const SABLONLAR: TalimatSablonlariCevabi = { sablonlar: [{ id: 3, kod: 'TS-DNM', ad: 'Deneme işleme', sartname: null, aktif: true, surum: 1, adimSayisi: 1, kontrolSayisi: 0, resimSayisi: 0, videoSayisi: 0, operasyonTipi: null, emreGelir: false }] };
const SABLON: TalimatSablonuCevabi = {
  sablon: { ...SABLONLAR.sablonlar[0]!, adimlar: [{ sira: 1, baslik: 'Çapak al', metin: null, kontrol: { tur: 'yok' }, zorunlu: false, medya: [], asama: 'uretim', hedefSureDk: null, sahneHareketi: null }] },
};

function kur(kullanici: Kullanici) {
  let liste = YAYINDA;
  const yazilan: { yol: string; govde: unknown }[] = [];
  sunucuKur(kullanici, {
    durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3)])),
    yazmalar: {
      'GET /rota/sartnameler': () => json(200, { kategoriler: [], standartlar: [], sartnameler: [] }),
      'GET /rota/revizyonlar/71/sartnameler': () => json(200, { adimlar: [] }),
      'GET /rota/urunler/11/talimatlar/10': () => json(200, liste),
      'GET /rota/talimat-sablonlari': () => json(200, SABLONLAR),
      'GET /rota/talimat-sablonlari/3': () => json(200, SABLON),
      'POST /rota/urunler/11/talimat-taslak-kaydet': (g) => {
        yazilan.push({ yol: 'kaydet', govde: g });
        const x = g as { adimlar: { baslik: string }[] };
        liste = { ...liste, taslak: { surum: 1, tabanSurum: 2, yazan: kisi, yazma: '2026-10-29T08:00:00.000Z', adimlar: x.adimlar.map((a, i) => ({ ...yayin(a.baslik), sira: i + 1 })), koken: null } };
        return json(200, liste);
      },
      'POST /rota/urunler/11/talimat-yayinla': (g) => {
        yazilan.push({ yol: 'yayinla', govde: g });
        liste = { surumler: [{ ...YAYINDA.surumler[0]!, surum: 3, adimlar: liste.taslak?.adimlar ?? [] }, ...YAYINDA.surumler], taslak: null };
        return json(200, liste);
      },
    },
  });
  return yazilan;
}

const adimAc = async () => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};

describe('Rota adımının talimatı: taslak ve yayın (1193 a, 1194 b)', () => {
  it('yayındaki sürüm özetlenir; şablondan eklenen adım yayınlanınca önce taslağa yazılır, sonra yayınlanır', async () => {
    const yazilan = kur(YAZAN);
    const panel = await adimAc();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    await within(panel).findByText('Talimat · yayında sürüm 2');
    expect(within(panel).getByText('Programı doğrula')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Talimatı düzenle' }));

    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/yeni taslak · yayında s2/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şablondan başla' }));
    fireEvent.click(await within(pencere).findByRole('button', { name: 'TS-DNM · Deneme işleme · 1 adım' }));
    await within(pencere).findByText('2 / 30 adım');
    fireEvent.click(within(pencere).getByRole('button', { name: "Sürüm 3'i yayınla" }));

    await waitFor(() => { expect(yazilan.map((x) => x.yol)).toEqual(['kaydet', 'yayinla']); });
    expect(yazilan[0]?.govde).toMatchObject({ opNo: 10, okunanSurum: 2, taslakSurum: null });
    expect((yazilan[0]?.govde as { adimlar: { baslik: string }[] }).adimlar.map((a) => a.baslik)).toEqual(['Programı doğrula', 'Çapak al']);
    expect(yazilan[1]?.govde).toEqual({ opNo: 10, revizyonId: 71, taslakSurum: 1 });
    await within(panel).findByText('Talimat · yayında sürüm 3');
  });

  it('taslak kaydedilince panelde yayınlanmamış taslak görünür; yalnız okuyan kullanıcı düzenleyemez', async () => {
    const yazilan = kur(YAZAN);
    const panel = await adimAc();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Talimatı düzenle' }));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByRole('button', { name: 'Taslağı kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    await within(panel).findByText(/Yayınlanmamış taslak: 1 adım/);
    expect(within(panel).getByRole('button', { name: 'Taslağı düzenle' })).toBeTruthy();
    cleanup();

    kur(OKUYAN);
    const okuyan = await adimAc();
    await within(okuyan).findByText('Talimat · yayında sürüm 2');
    expect(within(okuyan).queryByRole('button', { name: /Talimatı düzenle|Taslağı düzenle/ })).toBeNull();
  });

  it('4210 A: 3D Atölyesi\'ni görebilen stüdyoyu orada açar (bağlantı adımın OP\'si ve revizyonuyla); göremeyen burada açar', async () => {
    kur({ ...YAZAN, islemler: [...YAZAN.islemler, 'sayfa.geometri'] });
    const panel = await adimAc();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    const bag = await within(panel).findByRole('link', { name: "3D Atölyesi'nde aç" });
    expect(bag.getAttribute('href')).toBe('/geometri/talimat?urun=11&op=10&revizyon=71');
    expect(within(panel).queryByRole('button', { name: '3B adım stüdyosu' })).toBeNull();
    cleanup();

    kur(YAZAN);
    const yerinde = await adimAc();
    fireEvent.click(within(yerinde).getByRole('tab', { name: /^Belgeler/ }));
    expect(await within(yerinde).findByRole('button', { name: '3B adım stüdyosu' })).toBeTruthy();
    expect(within(yerinde).queryByRole('link', { name: "3D Atölyesi'nde aç" })).toBeNull();
  });
});

// 4472: kendi talimatı olmayan adımda operasyon tipinin emre gelen şablonu panelde ve hat kartında görünür.
describe('Rota adımında şablondan gelen talimat (4472)', () => {
  const tipli = (emreGelir: boolean, aktif = true): TalimatSablonlariCevabi => ({
    sablonlar: [{ ...SABLONLAR.sablonlar[0]!, aktif, emreGelir, operasyonTipi: { id: 21, kod: 'TRN', ad: 'Tornalama' } }],
  });
  type Secenek = { sablonlar: TalimatSablonlariCevabi; kendi?: boolean; adimlar?: ReturnType<typeof adimOrnegi>[]; ozet?: number[]; taslak?: boolean; muayene?: boolean };
  function sablonluKur(kullanici: Kullanici, o: Secenek) {
    const taslak: TalimatlarCevabi['taslak'] = o.taslak
      ? { surum: 1, tabanSurum: null, yazan: kisi, yazma: '2026-10-29T08:00:00.000Z', adimlar: [{ ...yayin('Taslak madde'), sira: 1 }], koken: null } : null;
    let liste: TalimatlarCevabi = o.kendi ? YAYINDA : { surumler: [], taslak };
    const ozet = o.ozet ?? (o.kendi ? [10] : []);
    const yazilan: unknown[] = [];
    const istekler = sunucuKur(kullanici, {
      durum: () => { const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, o.adimlar)]); return json(200, o.muayene ? { ...d, opdefs: (d.opdefs ?? []).map((x) => ({ ...x, kaynaktaMuayene: true })) } : d); },
      yazmalar: {
        'GET /rota/sartnameler': () => json(200, { kategoriler: [], standartlar: [], sartnameler: [] }),
        'GET /rota/revizyonlar/71/sartnameler': () => json(200, { adimlar: [] }),
        'GET /rota/urunler/11/talimatlar/10': () => json(200, liste),
        'GET /rota/urunler/11/talimat-ozeti': () => json(200, { adimlar: ozet.map((opNo) => ({ opNo, surum: 2 })) }),
        'GET /rota/urunler/11/talimatlar/20': () => json(200, YAYINDA),
        'GET /rota/talimat-sablonlari': () => json(200, o.sablonlar),
        'GET /rota/talimat-sablonlari/3': () => json(200, { sablon: { ...SABLON.sablon, ...o.sablonlar.sablonlar[0]! , adimlar: SABLON.sablon.adimlar } }),
        'POST /rota/urunler/11/talimat-taslak-kaydet': (g) => {
          yazilan.push(g);
          const x = g as { adimlar: { baslik: string }[] };
          liste = { surumler: [], taslak: { surum: 1, tabanSurum: null, yazan: kisi, yazma: '2026-10-29T08:00:00.000Z', adimlar: x.adimlar.map((a, i) => ({ ...yayin(a.baslik), sira: i + 1 })), koken: null } };
          return json(200, liste);
        },
      },
    });
    return { yazilan, istekler };
  }
  const belgeler = async () => {
    const panel = await adimAc();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    return panel;
  };

  it('şablon maddeleri salt okunur görünür, hat kartı "Şablondan" der; özelleştir maddeleri kökeniyle parçanın taslağına kopyalar', async () => {
    const { yazilan, istekler } = sablonluKur(YAZAN, { sablonlar: tipli(true) });
    const panel = await belgeler();
    await within(panel).findByText('Talimat · şablondan');
    expect(within(panel).getByText('Şablondan: TS-DNM, 1 madde')).toBeTruthy();
    await within(panel).findByText('Çapak al');
    expect(within(panel).queryByRole('button', { name: 'Talimat yaz' })).toBeNull();
    const bolge = screen.getByRole('region', { name: 'Ürün ve rotalar' });
    await within(bolge).findByText('Şablondan', { selector: '.tc-rr1-hk-tl' });
    // Özet tek okumadır: adım başına istek yok.
    expect(istekler.filter((x) => x.yol === '/rota/urunler/11/talimat-ozeti').length).toBeLessThanOrEqual(2);

    fireEvent.click(within(panel).getByRole('button', { name: 'Bu parçaya özelleştir' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toMatchObject({ opNo: 10, revizyonId: 71, okunanSurum: null, taslakSurum: null, kaynakSablon: { id: 3, surum: 1 } });
    expect((yazilan[0] as { adimlar: { baslik: string }[] }).adimlar.map((a) => a.baslik)).toEqual(['Çapak al']);
    await screen.findByRole('dialog');
  });

  it('emre gelmeyen ya da pasif şablon gelmez: panel ve hat kartı "Talimat yok" uyarısı verir', async () => {
    for (const sablonlar of [tipli(false), tipli(true, false)]) {
      sablonluKur(YAZAN, { sablonlar });
      const panel = await belgeler();
      await within(panel).findByText(/Talimat yok: bu parçanın talimatı da operasyon tipinin emre gelen şablonu da yok/);
      expect(within(panel).queryByText(/^Şablondan:/)).toBeNull();
      await within(screen.getByRole('region', { name: 'Ürün ve rotalar' })).findByText('Talimat yok', { selector: '.tc-rr1-hk-tl' });
      cleanup();
    }
  });

  it('kendi talimatı olan adımda şablon gösterilmez ve hat kartı "Kendi talimatı" der', async () => {
    sablonluKur(YAZAN, { sablonlar: tipli(true), kendi: true });
    const panel = await belgeler();
    await within(panel).findByText('Talimat · yayında sürüm 2');
    expect(within(panel).queryByText(/^Şablondan:/)).toBeNull();
    await within(screen.getByRole('region', { name: 'Ürün ve rotalar' })).findByText('Kendi talimatı', { selector: '.tc-rr1-hk-tl' });
  });

  it('başka tipin emre gelen şablonu bu adıma gelmez: "Talimat yok"', async () => {
    sablonluKur(YAZAN, { sablonlar: { sablonlar: [{ ...tipli(true).sablonlar[0]!, operasyonTipi: { id: 99, kod: 'FRZ', ad: 'Frezeleme' } }] } });
    const panel = await belgeler();
    await within(panel).findByText(/Talimat yok: bu parçanın talimatı da/);
    expect(within(panel).queryByText(/^Şablondan:/)).toBeNull();
  });

  it('fason adımda talimat işareti, şablon ve "Talimat yok" uyarısı çıkmaz; panel talimat gerekmez der', async () => {
    sablonluKur(YAZAN, { sablonlar: tipli(true), adimlar: [adimOrnegi({ fasonId: '41', stationId: null })] });
    const panel = await belgeler();
    const bolge = screen.getByRole('region', { name: 'Ürün ve rotalar' });
    await within(panel).findByText('Fason adım terminale gitmez; talimat gerekmez.');
    expect(within(panel).queryByText(/^Şablondan:/)).toBeNull();
    expect(within(panel).queryByText(/Talimat yok: bu parçanın/)).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Bu parçaya özelleştir' })).toBeNull();
    expect(bolge.querySelector('.tc-rr1-hk-tl')).toBeNull();
  });

  it('5526: kaynağında muayene terminalde açılmaz; hat kartında talimat işareti çıkmaz', async () => {
    for (const muayene of [false, true]) {
      sablonluKur(YAZAN, { sablonlar: tipli(false), muayene });
      await belgeler();
      const isaret = screen.getByRole('region', { name: 'Ürün ve rotalar' }).querySelectorAll('.tc-rr1-hk-tl');
      expect(isaret).toHaveLength(muayene ? 0 : 1);
      cleanup();
    }
  });

  it('hat kartında "Kendi talimatı" yalnız özette OP numarası olan adımda; öteki adım şablondan', async () => {
    sablonluKur(YAZAN, { sablonlar: tipli(true), ozet: [20], adimlar: [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20 })] });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    const isaret = async (op: number) => {
      const kart = (await within(bolge).findByRole('button', { name: `OP ${String(op)} Tornalama` })).closest('.tc-rr1-hk');
      await waitFor(() => { expect(kart?.querySelector('.tc-rr1-hk-tl')).toBeTruthy(); });
      return kart?.querySelector('.tc-rr1-hk-tl')?.textContent;
    };
    await waitFor(async () => { expect(await isaret(20)).toBe('Kendi talimatı'); });
    expect(await isaret(10)).toBe('Şablondan');
  });

  it('taslak varken "Bu parçaya özelleştir" görünmez (taslak ezilmez); "Taslağı düzenle" kalır', async () => {
    sablonluKur(YAZAN, { sablonlar: tipli(true), taslak: true });
    const panel = await belgeler();
    await within(panel).findByText(/^Yayınlanmamış taslak: 1 adım/);
    expect(within(panel).queryByRole('button', { name: 'Bu parçaya özelleştir' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Taslağı düzenle' })).toBeTruthy();
  });

  it('talimat yazma yetkisi olmayan şablonu görür, özelleştiremez', async () => {
    sablonluKur(OKUYAN, { sablonlar: tipli(true) });
    const panel = await belgeler();
    await within(panel).findByText('Çapak al');
    expect(within(panel).queryByRole('button', { name: 'Bu parçaya özelleştir' })).toBeNull();
  });
});

acikFormSinavi('Adım talimatı', {
  ac: async () => {
    kur(YAZAN);
    const yeni: TalimatlarCevabi = { ...YAYINDA, taslak: { surum: 1, tabanSurum: 2, yazan: kisi, yazma: '2026-10-29T09:00:00.000Z', adimlar: [yayin('Başkasının adımı')], koken: null } };
    const d = cakismaSunucusu<{ taslakSurum: number | null }>({
      oku: (y) => y.startsWith('/rota/urunler/11/talimatlar/10'), yeni, yaz: /talimat-taslak-kaydet$/, yeniSurum: 1, surumu: (g) => g.taslakSurum,
    });
    const panel = await adimAc();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Belgeler/ }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Talimatı düzenle' }));
    return d;
  },
  yaz: () => { fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Başlık/), { target: { value: 'Benim adımım' } }); },
  kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Taslağı kaydet' })); },
  gorur: () => { expect(within(screen.getByRole('dialog')).getByLabelText<HTMLInputElement>(/^Başlık/).value).toBe('Başkasının adımı'); },
});
