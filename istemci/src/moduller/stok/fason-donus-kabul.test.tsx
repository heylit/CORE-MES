import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, DepoSevkCevabi, DepoSevkSatiri, FasonIsleriCevabi, KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { FASON_SIPARISSIZ, fasonSevkSatiri, satirGovdesi } from './MalKabul.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4708: Depo işlerindeki fason dönüşü "Kabul et" ile açılan form fason işini sunucuya yazar; yazmazsa sunucu her dönüşü reddeder.
const bosListe = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const kalem = (d: Partial<DepoSevkSatiri> = {}): DepoSevkSatiri => ({
  kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 12, emirNo: 'DENEME-UE-12', isEmriId: 70, opNo: 40, malzemeId: 921, malzemeAd: 'Deneme flanş', adet: '9.0000', kabulAdet: '2.0000',
  firmaId: 9, firmaAd: 'Örnek Fason', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null, ...d,
});
type Is = FasonIsleriCevabi['isler'][number];
const is = (d: Partial<Is> = {}): Is => ({
  isEmriId: 70, emirNo: 'DENEME-UE-12', opNo: 40, adim: 'Kaplama', gonderilen: 9, donen: 2, hurda: 0, donenKart: { malzemeId: 933, kod: 'YM-933', ad: 'Deneme flanş kaplı', birim: 'adet' },
  statulu: false, donusYolu: 'gkk', ...d,
});
const siparis = (d: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id: 5, siparisNo: 'DENEME-SA-5', talepNo: 'DENEME-ST-5', tedarikciAdi: 'Örnek Fason', malzemeId: 800, malzemeTur: 'hizmet', kalemAdi: 'Deneme kaplama hizmeti', miktar: '10', kalanMiktar: '8', birim: 'adet',
  beklenenTeslim: null, isEmriId: 70, uygulananMalzeme: { no: 933, kod: 'YM-933', ad: 'Deneme flanş kaplı' }, ...d,
} as AcikSiparisSatiri);
const kur = (siparisler: AcikSiparisSatiri[], isler: Is[] = [is()]) => sunucuKur(DEPOCU, {
  'GET /stok/depo-sevk': () => json(200, { satirlar: [kalem()] } satisfies DepoSevkCevabi),
  'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
  'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
  'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: siparisler } satisfies AcikSiparisSatirlariCevabi),
  'GET /stok/fason-isleri': () => json(200, { isler } satisfies FasonIsleriCevabi),
  'POST /stok/mal-kabul': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.' }),
});
const gonderilen = async (istekler: { yontem: string; yol: string; govde?: unknown }[]) => {
  fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
  await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
  return istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde as { tur: string; satirlar: unknown[] };
};

describe('4708 Depo işlerinden fason dönüşü', () => {
  it('siparişsiz dönüş satın alma kabulünde fason işiyle ve kalemiyle gider; ekran siparişe bağlı olmadığını söyler', async () => {
    const istekler = kur([]);
    ac('/stok/mal-kabul?sevkKalemi=41');
    const adet = await screen.findByLabelText<HTMLInputElement>(/Dönen adet/);
    expect(adet.value).toBe('7');
    expect(screen.getByText('YM-933 · Deneme flanş kaplı')).toBeTruthy();
    expect(screen.getByText(FASON_SIPARISSIZ)).toBeTruthy();
    expect(screen.queryByText(/her satır bir sipariş satırına bağlanır/)).toBeNull();
    fireEvent.change(adet, { target: { value: '4' } });
    const g = await gonderilen(istekler);
    expect(g.tur).toBe('satin_alma');
    expect(g.satirlar).toEqual([{ malzemeId: 933, miktar: '4', parti: null, fasonIsi: { isEmriId: 70 }, ambalaj: null, sevkKalemiId: 41 }]);
  });

  it('işin tek açık siparişi varsa dönüş ona da bağlanır; bağ kaldırılınca aynı satır siparişsiz gider', async () => {
    const istekler = kur([siparis(), siparis({ id: 6, isEmriId: 71 })]);
    ac('/stok/mal-kabul?sevkKalemi=41');
    expect((await screen.findByLabelText<HTMLInputElement>(/Dönen adet/)).value).toBe('7');
    expect(screen.getByText('DENEME-SA-5')).toBeTruthy();
    expect(screen.queryByText(FASON_SIPARISSIZ)).toBeNull();
    const g = await gonderilen(istekler);
    expect([g.tur, g.satirlar]).toEqual(['satin_alma', [{ malzemeId: 933, miktar: '7', parti: null, siparisSatirId: 5, fasonIsi: { isEmriId: 70 }, ambalaj: null, sevkKalemiId: 41 }]]);
    fireEvent.click(screen.getByTitle('Sipariş bağını kaldır'));
    expect(await screen.findByText(FASON_SIPARISSIZ)).toBeTruthy();
    istekler.length = 0;
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(false));
    expect((await gonderilen(istekler)).satirlar).toEqual([{ malzemeId: 933, miktar: '7', parti: null, fasonIsi: { isEmriId: 70 }, ambalaj: null, sevkKalemiId: 41 }]);
  });

  it('4746: sevkiyat kalemi olmayan dönüş yalnız fason işiyle açılır; firmadaki adetle dolar, tek siparişi varsa ona bağlanır', async () => {
    for (const [siparisler, bag] of [[[], {}], [[siparis()], { siparisSatirId: 5 }]] as const) {
      cleanup();
      const istekler = kur([...siparisler]);
      ac('/stok/mal-kabul?fasonIsEmri=70');
      expect((await screen.findByLabelText<HTMLInputElement>(/Dönen adet/)).value).toBe('7');
      const g = await gonderilen(istekler);
      expect([g.tur, g.satirlar]).toEqual(['satin_alma', [{ malzemeId: 933, miktar: '7', parti: null, ...bag, fasonIsi: { isEmriId: 70 }, ambalaj: null }]]);
    }
  });

  it.each(['sevkKalemi=41', 'fasonIsEmri=70'])('fason işi açık değilse satır dolmaz, neden yazılır (%s)', async (adres) => {
    kur([], []);
    ac(`/stok/mal-kabul?${adres}`);
    expect(await screen.findByText(/Fason işi açık değil/)).toBeTruthy();
    expect(screen.queryByLabelText(/Dönen adet/)).toBeNull();
  });

  it('adet kalemin kalanıdır, firmada kalanı geçmez; iki sipariş varsa hiçbirine, malzeme siparişine hiç bağlanmaz; hasar adedi işle gider', () => {
    const adet = (k: Partial<DepoSevkSatiri>, i: Partial<Is>) => fasonSevkSatiri(kalem(k), is(i), []).miktar;
    expect([adet({}, { gonderilen: 20 }), adet({ adet: '9.0000', kabulAdet: null }, { donen: 6 }), adet({ adet: null }, {}), adet({}, { donen: 9 })]).toEqual(['7', '3', '7', '']);
    const iki = fasonSevkSatiri(kalem(), is(), [siparis(), siparis({ id: 6 })]);
    expect([iki.siparisSatirId, iki.hizmetKarti, iki.fasonIsEmriId]).toEqual(['', '', '70']);
    // Aynı işin malzeme siparişi (hizmet değil) fason dönüşünün siparişi sayılmaz: tek başına bağlanmaz, hizmet siparişinin seçimini de bozmaz.
    const malzeme = siparis({ id: 7, malzemeId: 922, malzemeTur: 'hammadde', uygulananMalzeme: null });
    expect([[malzeme], [malzeme, siparis()]].map((l) => fasonSevkSatiri(kalem(), is(), l).siparisSatirId)).toEqual(['', '5']);
    expect(satirGovdesi({ ...fasonSevkSatiri(kalem(), is({ donusYolu: 'adet-hasar' }), []), hasarAdet: '2' }).fasonIsi).toEqual({ isEmriId: 70, hasarAdet: 2 });
  });
});
