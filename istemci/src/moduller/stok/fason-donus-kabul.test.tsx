import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, DepoSevkCevabi, DepoSevkSatiri, FasonIsleriCevabi, KonumlarCevabi, MalKabulGovdesi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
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
const BELGE = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };
const RED = (): Response => json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.' });
const kur = (siparisler: AcikSiparisSatiri[], isler: Is[] = [is()], kabul: (govde: unknown) => Response = RED) => sunucuKur(DEPOCU, {
  'GET /stok/depo-sevk': () => json(200, { satirlar: [kalem()] } satisfies DepoSevkCevabi),
  'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
  'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
  'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: siparisler } satisfies AcikSiparisSatirlariCevabi),
  'GET /stok/fason-isleri': () => json(200, { isler } satisfies FasonIsleriCevabi),
  'POST /stok/mal-kabul': kabul,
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

  it('4827: firmada görünenden çok adet yazmadan sorulur; Adedi düzelt formu korur, onay formdaki adetle gider ve sonuç söylenir', async () => {
    const istekler = kur([], [is()], (g) => {
      const miktar = Number((g as MalKabulGovdesi).satirlar[0]!.miktar);
      const kalem = { satir: 0, isEmriId: 70, emirNo: 'DENEME-UE-12', opNo: 40, firmaAd: 'Örnek Fason', firmada: 7, girilen: miktar, islenecek: 7, fazla: miktar - 7, tasinmamis: 0 };
      return (g as MalKabulGovdesi).satirlar[0]!.fasonIsi?.fazlaBildirimi === miktar - 7
        ? json(200, { belge: BELGE, hareketIdler: [1], fasonFazlalari: [kalem] }) : json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Deneme sorusu.', ayrinti: { fasonFazlasi: [kalem] } });
    });
    ac('/stok/mal-kabul?sevkKalemi=41');
    const adet = await screen.findByLabelText<HTMLInputElement>(/Dönen adet/);
    fireEvent.change(adet, { target: { value: '9' } });
    await gonderilen(istekler);
    const p = await screen.findByRole('dialog', { name: 'Firmadakinden fazla girdiniz' });
    expect(p.textContent).toContain('Firmada 7 görünüyor, 9 girdiniz.');
    expect(screen.queryByText('Yetersiz stok')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Adedi düzelt' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Firmadakinden fazla girdiniz' })).toBeNull());
    expect(screen.getByLabelText<HTMLInputElement>(/Dönen adet/).value).toBe('9');
    fireEvent.change(screen.getByLabelText(/Dönen adet/), { target: { value: '8' } });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    fireEvent.click(await screen.findByRole('button', { name: '7 işle, 1 fazlayı bildir' }));
    expect(await screen.findByText('Mal kabul kaydedildi. DENEME-UE-12 OP 40: 7 adet yazıldı, 1 fazla bildirildi.')).toBeTruthy();
    const son = istekler.filter((i) => i.yontem === 'POST').at(-1)!.govde as MalKabulGovdesi;
    expect(son.satirlar).toEqual([{ malzemeId: 933, miktar: '8', parti: null, fasonIsi: { isEmriId: 70, fazlaBildirimi: 1 }, ambalaj: null, sevkKalemiId: 41 }]);
  });

  it('4827 ve 4820: fason fazlası ve sipariş aşımı art arda sorulur, son gönderimde iki onay birliktedir; onaylının cevabı yitirilirse pencere açık kalır ve aynı istek yinelenir', async () => {
    const kalem = { satir: 0, isEmriId: 70, emirNo: 'DENEME-UE-12', opNo: 40, firmaAd: 'Örnek Fason', firmada: 7, girilen: 9, islenecek: 7, fazla: 2, tasinmamis: 0 };
    const asim = { siparisSatirId: 5, siparisNo: 'DENEME-SA-5', kalemAdi: 'Deneme kaplama hizmeti', birim: 'adet', siparis: '5.0000', onceki: '0.0000', simdiki: '7.0000', fazla: '2.0000', tekrar: false };
    let kopuk = true;
    const istekler = kur([siparis()], [is()], (g) => {
      const k = g as MalKabulGovdesi;
      if (k.satirlar[0]!.fasonIsi?.fazlaBildirimi === undefined) return json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Fason sorusu.', ayrinti: { fasonFazlasi: [kalem] } });
      if (kopuk) return json(503, null);
      if (k.asimOnayi === undefined) return json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Sipariş sorusu.', ayrinti: { kabulAsimi: [asim] } });
      return json(200, { belge: BELGE, hareketIdler: [1], fasonFazlalari: [kalem] });
    });
    ac('/stok/mal-kabul?sevkKalemi=41');
    fireEvent.change(await screen.findByLabelText(/Dönen adet/), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    const isle = async () => { fireEvent.click(await screen.findByRole('button', { name: '7 işle, 2 fazlayı bildir' })); };
    await isle();
    await screen.findByText(/Kaydedilemedi|yanıt|sunucu/i, { selector: '[role="alert"] *, [role="alert"]' }, { timeout: 9000 });
    kopuk = false;
    await isle();
    const p = await screen.findByRole('dialog', { name: 'Siparişten fazla mal kabul' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Firmadakinden fazla girdiniz' })).toBeNull());
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de kaydet' }));
    await screen.findByText(/7 adet yazıldı, 2 fazla bildirildi/);
    const son = istekler.filter((i) => i.yontem === 'POST').at(-1)!.govde as MalKabulGovdesi;
    expect([son.satirlar[0]!.fasonIsi, son.asimOnayi]).toEqual([{ isEmriId: 70, fazlaBildirimi: 2 }, [{ siparisSatirId: 5, fazla: '2.0000', tekrar: false }]]);
    const onayli = vi.mocked(fetch).mock.calls.filter(([, i]) => i?.method === 'POST' && String(i.body).includes('fazlaBildirimi') && !String(i.body).includes('asimOnayi'));
    expect(onayli.length).toBeGreaterThan(1);
    expect(new Set(onayli.map(([, i]) => new Headers(i!.headers).get('istek-kimligi'))).size).toBe(1);
  }, 15_000);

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

// 5526: firmada kaynağında muayene. Dönen adet kabul ve ret edilenlerdir; ret ayrı, hasar ayrı yazılır.
describe('5526 firmada muayeneli dönüş', () => {
  const muayeneli = is({ gonderilen: 13, donen: 2, donusYolu: 'adet-hasar', kontrolModeli: 'karantina', muayene: { kabul: 5, ret: 2, bekleyen: 4 } });
  it('öneri karar verilen parçadır; bekleyen söylenir, ret adedi dolu gelir ve gövdeyle gider', async () => {
    const istekler = kur([], [muayeneli]);
    ac('/stok/mal-kabul?sevkKalemi=41');
    const adet = await screen.findByLabelText<HTMLInputElement>(/Dönen adet/);
    expect(adet.value).toBe('7');
    expect(screen.getByText('Firmada 5 kabul, 2 ret; 4 parça muayene kararı bekliyor, karar yazılmadan dönemez.')).toBeTruthy();
    const ret = screen.getByLabelText<HTMLInputElement>(/Ret adedi/);
    expect(ret.value).toBe('2');
    fireEvent.change(adet, { target: { value: '1' } });
    expect(screen.getAllByText('Ret adedi dönen adetten büyük olamaz.')).toHaveLength(2);
    expect(screen.getByRole('complementary', { name: 'Özet' }).textContent).toContain('Ret adedi dönen adetten büyük olamaz.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(true);
    fireEvent.change(adet, { target: { value: '6' } });
    fireEvent.change(ret, { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Hasarlı adet/), { target: { value: '1' } });
    expect((await gonderilen(istekler)).satirlar).toEqual([{ malzemeId: 933, miktar: '6', parti: null, fasonIsi: { isEmriId: 70, hasarAdet: 1, retAdet: 1 }, ambalaj: null, sevkKalemiId: 41 }]);
  });
  it('hepsi hasarlıysa dönen adet sıfır yazılır; ret yokken ret sorulmaz', async () => {
    const istekler = kur([], [{ ...muayeneli, muayene: { kabul: 3, ret: 0, bekleyen: 0 } }]);
    ac('/stok/mal-kabul?sevkKalemi=41');
    fireEvent.change(await screen.findByLabelText(/Dönen adet/), { target: { value: '0' } });
    expect(screen.queryByLabelText(/Ret adedi/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Hasarlı adet/), { target: { value: '3' } });
    expect((await gonderilen(istekler)).satirlar).toEqual([{ malzemeId: 933, miktar: '0', parti: null, fasonIsi: { isEmriId: 70, hasarAdet: 3 }, ambalaj: null, sevkKalemiId: 41 }]);
  });
});
