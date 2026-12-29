import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SoforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { MalKabulTaslagiCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import type { AcikSiparisSatiri, DepoSevkSatiri, MalKabulAyrintiCevabi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import { gecerliGetiren, getirenAlanlari, getirenMetni, getirenOnerisi } from './getiren.ts';
import { HizliMalKabul, kabulGovdesi } from './HizliMalKabul.tsx';
import { MalKabul } from './MalKabul.tsx';
import { PanelMalKabul } from './PanelMalKabul.tsx';
import { FasonKabulOnayi, type KabulIsi } from './TerminalKabul.tsx';
import { DEPOCU, MUDUR, ac, acEkran, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 5416: mal gelince "Kim getirdi?" sorulur. Siparişte yazan işaretli gelir, cevap kabulü durdurmaz. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const siparis = (id: number, ek: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id, siparisNo: `ORN-SA-${String(id)}`, talepNo: null, tedarikciAdi: 'ORN Tedarikçi', malzemeId: 900 + id, malzemeTur: 'ticari_mal', kalemAdi: `ORN kalem ${String(id)}`, miktar: '7', kalanMiktar: '7', birim: 'adet', beklenenTeslim: null, isEmriId: null, uygulananMalzeme: null, ...ek,
} as AcikSiparisSatiri);
const PLANCI = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.oku' as const, 'sevkiyat.plan-yaz' as const] };
const arac = (id: number, aktif = true) => ({ id, ad: `ORN Araç ${String(id)}`, tur: 'kamyonet', plaka: `ORN 0${String(id)}`, aktif });
const ARACLAR = { 'GET /sevkiyat/araclar': () => json(200, { araclar: [arac(1), arac(2), arac(3, false)], ornekMaliyetler: null }),
  'GET /sevkiyat/soforler': () => json(200, { soforler: [{ id: 7, ad: 'ORN Şoför A', yok: false }, { id: 8, ad: 'ORN Şoför B', yok: false }], sonSoforler: [{ aracId: 1, kisiId: 8 }] } satisfies SoforlerCevabi) };
const BELGE = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-12-28T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
const TAMAM = { 'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }) };
const secenek = (ad: string) => screen.getByRole<HTMLInputElement>('radio', { name: ad });
const isaretli = () => ['Firma getirdi', 'Bizim araç'].map((x) => secenek(x).checked);
const UYARI = 'Araç bu malı almaya gidecek görünüyor (ORN Kamyonet). Sevkiyata haber verin, plandan çıkarsın.';
const UYARILI = { 'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [31], uyarilar: [UYARI] }) };
const gidenler = (l: Istek[], yol = '/stok/mal-kabul') => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde as Record<string, unknown>);
const getirenleri = (l: Istek[], yol?: string) => gidenler(l, yol).map((g) => Object.fromEntries(Object.entries(g).filter(([k]) => k.startsWith('getiren'))));
const BOS = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };

describe('5416 kim getirdi: kararlar', () => {
  it('belgedeki siparişler aynı değeri yazıyorsa o önerilir, farklıysa seçilmez; kişinin seçimi öneriyi yener', () => {
    expect([getirenOnerisi([]), getirenOnerisi([null, undefined]), getirenOnerisi(['biz', null, 'biz']), getirenOnerisi(['biz', 'firma'])]).toEqual([null, null, 'biz', 'farkli']);
    expect([gecerliGetiren(null, 'farkli').kim, gecerliGetiren(null, 'firma').kim, gecerliGetiren({ kim: 'biz', aracId: 1, soforKisiId: null }, 'firma').kim]).toEqual([null, 'firma', 'biz']);
  });
  it('araç ve şoför yalnız "Bizim araç"ta gönderilir; bilinmeyen getiren hiç gönderilmez', () => {
    expect([getirenAlanlari({ kim: null, aracId: 1, soforKisiId: 7 }), getirenAlanlari({ kim: 'firma', aracId: 1, soforKisiId: 7 }), getirenAlanlari({ kim: 'biz', aracId: 1, soforKisiId: null })])
      .toEqual([{}, { getiren: 'firma' }, { getiren: 'biz', getirenAracId: 1, getirenSoforKisiId: null }]);
    expect(getirenMetni({ kim: 'biz', arac: { id: 1, ad: 'ORN Araç 1', plaka: 'ORN 01' }, sofor: { id: 7, ad: 'ORN Şoför A' } })).toBe('Getiren: bizim araç (ORN Araç 1, ORN 01), şoför ORN Şoför A');
  });
});

function formAc({ satirlar = [siparis(41, { getiren: 'biz' })], kisi = PLANCI, adres, ek = {}, taslak = { taslak: null } }: {
  satirlar?: AcikSiparisSatiri[]; kisi?: typeof DEPOCU; adres?: string; ek?: Parameters<typeof sunucuKur>[1]; taslak?: MalKabulTaslagiCevabi;
} = {}) {
  const istekler = sunucuKur(kisi, {
    ...ARACLAR, ...TAMAM, 'GET /stok/konumlar': () => json(200, BOS), 'GET /stok/mal-kabuller': () => json(200, BOS), 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar }),
    'GET /stok/mal-kabul-taslagi': () => json(200, taslak), 'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 9, guncellendi: '2026-12-28T09:45:00+03:00' }), ...ek,
  });
  if (adres === undefined) acEkran(<MalKabul gomulu siparisSatirId={satirlar[0]!.id} />); else ac(adres);
  return istekler;
}
const kabulEt = async () => {
  const d = await screen.findByRole<HTMLButtonElement>('button', { name: 'Kabul et' });
  await waitFor(() => expect(d.disabled).toBe(false));
  fireEvent.click(d);
};

describe('5416 kim getirdi: mal kabul formu', () => {
  it('27: siparişte yazan değer işaretli ve kaynağıyla gelir, dokunulmadan kabul edilir; onay istenmez', async () => {
    const istekler = formAc();
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    expect(screen.getByText('Siparişte böyle yazıyor')).toBeTruthy();
    await kabulEt();
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{ getiren: 'biz', getirenAracId: null, getirenSoforKisiId: null }]));
  });

  it('27, 52: kişi değiştirir; siparişteki değer yine yazar; araçta pasif araç yoktur, son şoför işaretlidir ama seçilmez', async () => {
    const istekler = formAc({ satirlar: [siparis(41, { getiren: 'firma' })] });
    await waitFor(() => expect(isaretli()).toEqual([true, false]));
    expect(screen.queryByRole('combobox', { name: 'Araç' })).toBeNull();
    fireEvent.click(secenek('Bizim araç'));
    expect(screen.getByText('Siparişte: Firma getirdi')).toBeTruthy();
    const kutu = (ad: string) => screen.getByRole<HTMLSelectElement>('combobox', { name: ad });
    await waitFor(() => expect([...kutu('Araç').options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'ORN 01 · ORN Araç 1', 'ORN 02 · ORN Araç 2']));
    fireEvent.change(kutu('Araç'), { target: { value: '1' } });
    expect([kutu('Şoför').value, [...kutu('Şoför').options].map((o) => o.textContent)]).toEqual(['', ['Seçilmedi', 'ORN Şoför A', 'ORN Şoför B (son şoför)']]);
    fireEvent.change(kutu('Şoför'), { target: { value: '8' } });
    await kabulEt();
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{ getiren: 'biz', getirenAracId: 1, getirenSoforKisiId: 8 }]));
  });

  it('28: siparişte yazmıyorsa hiçbiri işaretli değildir ve kabul durmaz', async () => {
    const istekler = formAc({ satirlar: [siparis(41)] });
    await screen.findByRole('group', { name: 'Kalem 1' });
    expect([isaretli(), screen.queryByText(/Siparişte/)]).toEqual([[false, false], null]);
    await kabulEt();
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{}]));
  });

  it('işaretli gelen değer "Bilmiyorum" ile bırakılır; siparişteki yine yazar', async () => {
    const istekler = formAc();
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    fireEvent.click(secenek('Bilmiyorum'));
    expect([isaretli(), secenek('Bilmiyorum').checked]).toEqual([[false, false], true]);
    expect(screen.getByText('Siparişte: Bizim araç')).toBeTruthy();
    await kabulEt();
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{}]));
  });

  it('alma işi uyarısı sonucun yanında kalır; form uzunsa sonuç ekranın dışında kalacağından bildirimle de çıkar', async () => {
    formAc({ ek: UYARILI });
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    await kabulEt();
    await waitFor(() => expect(screen.getAllByText(UYARI)).toHaveLength(2));
    const uyarilar = screen.getAllByText(UYARI);
    expect([uyarilar.filter((e) => e.closest('form')).length, uyarilar.filter((e) => e.closest('.tc-bildirimler')).length]).toEqual([1, 1]);
  });

  it('araç yetkisi ya da listesi yoksa kabul durmaz', async () => {
    formAc({ kisi: DEPOCU });
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    expect(screen.queryByRole('combobox', { name: 'Araç' })).toBeNull();
    cleanup();
    const istekler = formAc({ ek: { 'GET /sevkiyat/araclar': () => json(500, { kod: 'SUNUCU', mesaj: 'ORN' }) } });
    expect(await screen.findByText('Araç listesi okunamadı; seçmeden kabul edebilirsiniz.')).toBeTruthy();
    await kabulEt();
    await waitFor(() => expect(gidenler(istekler)).toHaveLength(1));
  });

  it('sevkiyat kaleminden gelen kabulde kalemdeki taşıma işaretlidir', async () => {
    const kalem = { kalemId: 32, is: 'kabul', kaynak: 'alim', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: 941, malzemeAd: 'ORN sac', adet: '7', kabulAdet: null,
      firmaId: 9, firmaAd: 'ORN Tedarikçi', tasima: 'biz', tetiklendi: '2026-12-28T09:00:00+03:00', erken: false, siparisSatirId: 41 } satisfies DepoSevkSatiri;
    formAc({ satirlar: [siparis(41)], adres: '/stok/mal-kabul?sevkKalemi=32', ek: { 'GET /stok/depo-sevk': () => json(200, { satirlar: [kalem] }) } });
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
  });

  it('sipariş bağı kaldırılan satırda siparişin getireni de kalkar', async () => {
    formAc({ satirlar: [siparis(41, { malzemeTur: 'hizmet', getiren: 'biz' })] });
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    fireEvent.click(screen.getByRole('button', { name: 'Bağı kaldır' }));
    await waitFor(() => expect([isaretli(), screen.queryByText('Siparişte böyle yazıyor')]).toEqual([[false, false], null]));
  });

  it('yarım kalan kabulde seçim saklanır ve geri gelir; müşteri iadesinde soru yoktur', async () => {
    const istekler = formAc({ satirlar: [siparis(41)] });
    await screen.findByRole('group', { name: 'Kalem 1' });
    fireEvent.click(secenek('Firma getirdi'));
    await waitFor(() => expect((gidenler(istekler, '/stok/mal-kabul-taslagi/kaydet').at(-1)?.govde as { getiren?: unknown } | undefined)?.getiren).toEqual({ kim: 'firma', aracId: null, soforKisiId: null }), { timeout: 4000 });
    const govde = (gidenler(istekler, '/stok/mal-kabul-taslagi/kaydet').at(-1) as { govde: NonNullable<MalKabulTaslagiCevabi['taslak']>['govde'] }).govde;
    cleanup();
    formAc({ satirlar: [siparis(41)], adres: '/stok/mal-kabul', taslak: { taslak: { govde, surum: 3, guncellendi: '2026-12-28T09:41:00+03:00' } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await waitFor(() => expect(isaretli()).toEqual([true, false]));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Firma getirdi' })).toBeNull());
  }, 10000);

  it('telefonda kalem kalem sayımda soru özet adımındadır ve cevabı aynı kabulle gider', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const istekler = formAc({ ek: UYARILI });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem kalem say ve kabul et' }));
    const akis = within(await screen.findByRole('dialog'));
    expect(akis.queryByRole('radio', { name: 'Bizim araç' })).toBeNull();
    fireEvent.click(akis.getByRole('button', { name: 'Kalan 7 adet ile doldur' }));
    fireEvent.click(akis.getByRole('button', { name: 'Özete geç' }));
    fireEvent.click(akis.getByRole('radio', { name: 'Firma getirdi' }));
    fireEvent.click(akis.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{ getiren: 'firma' }]));
    expect(await akis.findByText('1 kalem kabul edildi.')).toBeTruthy();
    expect(akis.getByText(UYARI)).toBeTruthy();
    expect(document.querySelector('.tc-bildirimler')?.textContent ?? '').not.toContain(UYARI);
  });
});

describe('5416 kim getirdi: hızlı kabul, terminal ve düzeltme', () => {
  it('Okut: siparişte yazan işaretli gelir; raf okutmak için bekletilen kabul seçimi taşır', async () => {
    const istekler = sunucuKur(DEPOCU, { ...TAMAM, 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis(41, { malzemeId: 901, getiren: 'biz' })] }) });
    const bekleyenAc = vi.fn<(b: Parameters<typeof kabulGovdesi>[0]) => void>();
    acEkran(<HizliMalKabul malzeme={{ id: 901, kod: 'ORN-901', ad: 'ORN sac', birim: 'adet', tur: 'ticari_mal', gkk: false } as Parameters<typeof HizliMalKabul>[0]['malzeme']} konumId={null} siparisSatirId={41} bekleyenAc={bekleyenAc} bitti={() => undefined} />);
    fireEvent.change(await screen.findByLabelText(/^Sayılan miktar/), { target: { value: '7' } });
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    fireEvent.click(screen.getByRole('button', { name: 'Rafı okut' }));
    expect(kabulGovdesi(bekleyenAc.mock.calls[0]![0], 7)).toMatchObject({ getiren: 'biz', getirenAracId: null });
    fireEvent.click(secenek('Firma getirdi'));
    fireEvent.click(screen.getByRole('button', { name: 'Mal kabul alanına teslim al' }));
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{ getiren: 'firma' }]));
  });

  it('terminal ve Okut: uyarı kabulün sonucuyla gelir', async () => {
    const panel = { ...UYARILI, 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis(41, { malzemeId: 901, getiren: 'biz' })] }),
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: { id: 901, kod: 'ORN-901', ad: 'ORN sac', birim: 'adet', tur: 'ticari_mal', gkk: false } }) };
    const kabulEdildi = vi.fn();
    for (const ek of [{}, { kabulEdildi }]) {
      cleanup();
      sunucuKur(DEPOCU, panel);
      acEkran(<PanelMalKabul kod="" satir={{ malzemeId: 901, siparisSatirId: 41 }} {...ek} />);
      fireEvent.change(await screen.findByLabelText(/^Sayılan miktar/), { target: { value: '7' } });
      fireEvent.click(screen.getByRole('button', { name: 'Mal kabul alanına teslim al' }));
      if ('kabulEdildi' in ek) await waitFor(() => expect(kabulEdildi).toHaveBeenCalledWith({ belgeId: BELGE.id, belgeNo: BELGE.no, uyarilar: [UYARI] }));
      else expect((await screen.findAllByText(UYARI)).map((e) => e.closest('.tc-bildirimler'))).toEqual([null]);
    }
  });

  it('terminalde fason dönüşü siparişteki değerle yazılır; "Malzeme dönmedi" getiren yazmaz', async () => {
    const satir = siparis(41, { malzemeId: 950, malzemeTur: 'hizmet', isEmriId: 77, emirNo: 'ORN-UE-1', getiren: 'firma' });
    const is: KabulIsi = { satir, tur: 'fason', hedef: 48, fason: { isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 40, adim: 'Kaplama', gonderilen: 60, donen: 10, hurda: 2, donenKart: { malzemeId: 960, kod: 'ORN-FL-K', ad: 'ORN Flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk' } };
    const istekler = sunucuKur(DEPOCU, TAMAM);
    acEkran(<FasonKabulOnayi is={is} kabul={40} vazgec={() => undefined} yazildi={() => undefined} />);
    expect(isaretli()).toEqual([true, false]);
    fireEvent.click(screen.getByRole('button', { name: /Kabulü yaz/ }));
    await waitFor(() => expect(getirenleri(istekler)).toEqual([{ getiren: 'firma' }]));
    cleanup();
    const donmeyen = sunucuKur(DEPOCU, TAMAM);
    acEkran(<FasonKabulOnayi is={is} kabul={0} vazgec={() => undefined} yazildi={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme dönmedi' }));
    fireEvent.click(screen.getByRole('button', { name: /Tekrar dokunun/ }));
    await waitFor(() => expect(getirenleri(donmeyen)).toEqual([{}]));
  });

  it('belgede kimin getirdiği yazar; düzeltmede artık pasif araç seçili kalır, dokunulmazsa boş gönderilmez', async () => {
    const getiren: MalKabulOzeti['getiren'] = { kim: 'biz', arac: { id: 3, ad: 'ORN Araç 3', plaka: 'ORN 03' }, sofor: { id: 7, ad: 'ORN Şoför A' } };
    const satirlar: MalKabulAyrintiCevabi['satirlar'] = [{ sira: 1, malzemeId: 933, malzemeAd: 'ORN Flanş', sayilanMiktar: '10.000', partiId: null, partiEtiketi: null, partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: null,
      fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }];
    const duzelt = async (g: MalKabulOzeti['getiren']) => {
      const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'sevkiyat.oku', 'sevkiyat.plan-yaz'] }, { ...ARACLAR, 'GET /stok/mal-kabuller/12': () => json(200, { belge: { ...BELGE, irsaliyeTarihi: null, getiren: g }, satirlar }), 'POST /stok/mal-kabuller/12/duzelt': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret.' }) });
      ac('/stok/mal-kabul/12');
      fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
      return istekler;
    };
    const istekler = await duzelt(getiren);
    expect(screen.getByText(/Getiren: bizim araç \(ORN Araç 3, ORN 03\), şoför ORN Şoför A/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Araç' }).selectedOptions[0]?.textContent).toBe('ORN 03 · ORN Araç 3'));
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(getirenleri(istekler, '/stok/mal-kabuller/12/duzelt')).toEqual([{ getiren: 'biz', getirenAracId: 3, getirenSoforKisiId: 7 }]));
    cleanup();
    const eski = await duzelt(null);
    expect(isaretli()).toEqual([false, false]);
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(getirenleri(eski, '/stok/mal-kabuller/12/duzelt')).toEqual([{}]));
    cleanup();
    const silinen = await duzelt(getiren);
    await waitFor(() => expect(isaretli()).toEqual([false, true]));
    fireEvent.click(secenek('Bilmiyorum'));
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(getirenleri(silinen, '/stok/mal-kabuller/12/duzelt')).toEqual([{ getiren: null }]));
  });
});
