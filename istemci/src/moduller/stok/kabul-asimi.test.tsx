import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikSiparisSatiri, KabulAsimi, KodCozCevabi, MalKabulAyrintiCevabi, OlagandisiMiktar } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { HizliMalKabul } from './HizliMalKabul.tsx';
import { asimOnaylari, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { MalKabul } from './MalKabul.tsx';
import { FasonKabulOnayi } from './TerminalKabul.tsx';
import { PanelMalKabul } from './PanelMalKabul.tsx';
import { DEPOCU, MUDUR, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4820 D2: siparişi aşan ya da kopya görünen kabul kaydedilmeden önce sorulur. Değerler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const siparis = (d: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id: 41, siparisNo: 'ORN-SIP-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'Örnek Tedarikçi', malzemeId: 901, malzemeTur: 'hammadde', kalemAdi: 'Deneme sac', miktar: '7', kalanMiktar: '7', birim: 'adet',
  beklenenTeslim: null, isEmriId: null, uygulananMalzeme: null, ...d,
} as AcikSiparisSatiri);
const ASIM: KabulAsimi = { siparisSatirId: 41, siparisNo: 'ORN-SIP-41', kalemAdi: 'Deneme sac', birim: 'adet', siparis: '7.0000', onceki: '4.0000', simdiki: '6.0000', fazla: '3.0000', tekrar: false };
const KOPYA: KabulAsimi = { ...ASIM, siparis: '14.0000', onceki: '0.0000', simdiki: '14.0000', fazla: null, tekrar: true };
const asimCevabi = (l: KabulAsimi[]) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { kabulAsimi: l } });
const BELGE = { id: 12, no: 'ORN-MK-12', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };
const tamam = () => json(200, { belge: BELGE, hareketIdler: [1] });
const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
type Govde = { satirlar: { miktar: string; parti: unknown }[]; irsaliyeNo?: string; eksiOnay?: boolean; asimOnayi?: unknown; miktarOnayi?: unknown };
const kabuller = (l: Istek[], yol = '/stok/mal-kabul') => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde as Govde);

function kur(cevaplar: (() => Response | Promise<Response>)[], ek: Parameters<typeof sunucuKur>[1] = {}, kisi = DEPOCU) {
  let n = 0;
  const kabul = () => cevaplar[Math.min(n++, cevaplar.length - 1)]!();
  return sunucuKur(kisi, {
    'GET /stok/konumlar': () => json(200, bos),
    'GET /stok/mal-kabuller': () => json(200, bos),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis()] }),
    'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: null }),
    'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 9, guncellendi: '2026-12-23T09:45:00+03:00' }),
    'POST /stok/mal-kabul': kabul,
    ...ek,
  });
}
const ciz = (e: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={['/stok']}>{e}</MemoryRouter></BildirimSaglayici></QueryClientProvider>,
);
const pencere = () => screen.findByRole('dialog', { name: 'Siparişten fazla mal kabul' });
const bas = (kok: HTMLElement, ad: string) => { fireEvent.click(within(kok).getByRole('button', { name: ad })); };
const sayilar = (kok: HTMLElement) => within(kok).getAllByRole('definition').map((d) => d.textContent);
async function formuGonder(miktar = '6') {
  ciz(<MalKabul gomulu siparisSatirId={41} />);
  fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: miktar } });
  fireEvent.change(screen.getByLabelText('İrsaliye no'), { target: { value: 'ORN-IRS-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
}
const YETERSIZ = 'Yetersiz stok';

describe('4820 mal kabul formu', () => {
  it('aşım kendi penceresiyle sayılarını gösterir; "Yine de kaydet" gördüğü fazlayı onaylar, "Yetersiz stok" açılmaz', async () => {
    const istekler = kur([() => asimCevabi([ASIM]), tamam]);
    await formuGonder();
    const p = await pencere();
    expect(within(p).getByText('Deneme sac')).toBeTruthy();
    expect(within(p).getByText('ORN-SIP-41')).toBeTruthy();
    expect(within(p).getByText(/^Bu mal kabul henüz kaydedilmedi\./)).toBeTruthy();
    expect(within(p).getAllByRole('term').map((d) => d.textContent)).toEqual(['Sipariş', 'Daha önce alınan', 'Bu belgede', 'Fazla']);
    expect(sayilar(p)).toEqual(['7', '4', '6', '3 adet']);
    expect(screen.queryByRole('dialog', { name: YETERSIZ })).toBeNull();
    bas(p, 'Yine de kaydet');
    await screen.findByText('ORN-MK-12 kaydedildi.');
    const [ilk, ikinci] = kabuller(istekler);
    expect(ilk).not.toHaveProperty('asimOnayi');
    expect(ikinci).toEqual({ ...ilk, asimOnayi: [{ siparisSatirId: 41, fazla: '3.0000', tekrar: false }] });
    expect(ikinci).not.toHaveProperty('eksiOnay');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Siparişten fazla mal kabul' })).toBeNull());
  });

  it('"Düzelt" formu olduğu gibi bırakır, hata göstermez; miktar düşürülünce onaysız gider', async () => {
    const istekler = kur([() => asimCevabi([ASIM]), tamam]);
    await formuGonder();
    bas(await pencere(), 'Düzelt');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Siparişten fazla mal kabul' })).toBeNull());
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('6');
    expect(screen.getByLabelText<HTMLInputElement>('İrsaliye no').value).toBe('ORN-IRS-1');
    expect(screen.queryByText(/onay bekliyor/)).toBeNull();
    expect(kabuller(istekler)).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await screen.findByText('ORN-MK-12 kaydedildi.');
    const son = kabuller(istekler)[1]!;
    expect(son.satirlar[0]!.miktar).toBe('3');
    expect(son).not.toHaveProperty('asimOnayi');
  });

  it('araya başka kabul girip fazla büyürse yeni sayıyla yeniden sorar ve yeni sayı onaylanır', async () => {
    const istekler = kur([() => asimCevabi([ASIM]), () => asimCevabi([{ ...ASIM, onceki: '6.0000', fazla: '5.0000' }]), tamam]);
    await formuGonder();
    bas(await pencere(), 'Yine de kaydet');
    await waitFor(async () => expect(sayilar(await pencere())).toEqual(['7', '6', '6', '5 adet']));
    bas(await pencere(), 'Yine de kaydet');
    await screen.findByText('ORN-MK-12 kaydedildi.');
    expect(kabuller(istekler).map((g) => g.asimOnayi)).toEqual([undefined, [{ siparisSatirId: 41, fazla: '3.0000', tekrar: false }], [{ siparisSatirId: 41, fazla: '5.0000', tekrar: false }]]);
  });

  it('yalnız kopyada başlık ve not kopyayı söyler, fazla yazmaz; iki kalem tek pencerede iki satırdır', async () => {
    kur([() => asimCevabi([KOPYA])]);
    await formuGonder('7');
    const p = await screen.findByRole('dialog', { name: 'Aynı satır birden çok kez girilmiş' });
    expect(within(p).getByText(/Aynı lot ve miktar birden çok satırda/)).toBeTruthy();
    expect(within(p).queryByText('Fazla')).toBeNull();
    cleanup();
    kur([() => asimCevabi([ASIM, { ...ASIM, siparisSatirId: 42, kalemAdi: 'Deneme mil', tekrar: true }])]);
    await formuGonder();
    expect(within(await pencere()).getAllByRole('listitem')).toHaveLength(2);
  });

  it('hem aşım hem yetersiz stok: iki ayrı pencere, son gönderimde iki onay birliktedir', async () => {
    const eksi = () => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok.', ayrinti: { mevcut: '2.000' } });
    const onay = [{ siparisSatirId: 41, fazla: '3.0000', tekrar: false }];
    for (const sira of ['eksi önce', 'aşım önce']) {
      const once = sira === 'eksi önce';
      const istekler = kur([once ? eksi : () => asimCevabi([ASIM]), once ? () => asimCevabi([ASIM]) : eksi, tamam]);
      await formuGonder();
      const eksiOnayla = async () => { bas(await screen.findByRole('dialog', { name: YETERSIZ }), 'Yine de yaz'); };
      const asimOnayla = async () => { bas(await pencere(), 'Yine de kaydet'); };
      await (once ? eksiOnayla : asimOnayla)();
      await (once ? asimOnayla : eksiOnayla)();
      await screen.findByText('ORN-MK-12 kaydedildi.');
      expect(kabuller(istekler)[2], sira).toMatchObject({ eksiOnay: true, asimOnayi: onay });
      cleanup();
    }
  });

  it('onaylı kabulün cevabı yitirilirse pencere açık kalır; yeniden basış aynı gövde ve aynı istek kimliğiyle gider', async () => {
    let kopuk = true;
    const istekler = kur([() => asimCevabi([ASIM]), () => (kopuk ? json(503, null) : tamam())]);
    await formuGonder();
    bas(await pencere(), 'Yine de kaydet');
    await screen.findByText(/Kaydedilemedi|yanıt|sunucu/i, { selector: '[role="alert"] *, [role="alert"]' }, { timeout: 9000 });
    kopuk = false;
    bas(await pencere(), 'Yine de kaydet');
    await screen.findByText('ORN-MK-12 kaydedildi.');
    const onayli = vi.mocked(fetch).mock.calls.filter(([a, s]) => String(a).endsWith('/stok/mal-kabul') && s?.method === 'POST' && String(s.body).includes('asimOnayi'));
    expect(onayli.length).toBeGreaterThan(1);
    expect(new Set(onayli.map(([, s]) => String(s!.body))).size).toBe(1);
    expect(new Set(onayli.map(([, s]) => new Headers(s!.headers).get('istek-kimligi'))).size).toBe(1);
    expect(kabuller(istekler)[0]).not.toHaveProperty('asimOnayi');
  }, 15_000);

  it('"Yine de kaydet" iki kez hızlı basılırsa tek onaylı istek gider', async () => {
    let bitir: (r: Response) => void = () => {};
    const istekler = kur([() => asimCevabi([ASIM]), () => new Promise<Response>((r) => { bitir = r; })]);
    await formuGonder();
    const d = within(await pencere()).getByRole('button', { name: 'Yine de kaydet' });
    fireEvent.click(d);
    await waitFor(() => expect(kabuller(istekler)).toHaveLength(2));
    fireEvent.click(d);
    fireEvent.click(d);
    expect(kabuller(istekler)).toHaveLength(2);
    bitir(tamam());
    await screen.findByText('ORN-MK-12 kaydedildi.');
    expect(kabuller(istekler)).toHaveLength(2);
  });
});

describe('4820 öteki mal kabul ekranları', () => {
  const MALZEME = { id: 901, kod: 'ORN-1', ad: 'Deneme sac', birim: 'adet', tur: 'hammadde', gkk: false } as unknown as Extract<KodCozCevabi, { tur: 'malzeme' }>['ozet'];

  it('hızlı kabul aynı pencereyi açar', async () => {
    const istekler = kur([() => asimCevabi([ASIM]), tamam]);
    const bitti = vi.fn();
    ciz(<HizliMalKabul malzeme={MALZEME} konumId={7} siparisSatirId={41} bekleyenAc={() => {}} bitti={bitti} />);
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aktif konuma teslim al' }));
    bas(await pencere(), 'Yine de kaydet');
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
    expect(kabuller(istekler)[1]!.asimOnayi).toEqual(asimOnaylari([ASIM]));
  });

  const rafla = async (cevaplar: (() => Response)[], sorulan = pencere) => {
    const istekler = kur(cevaplar, {
      'GET /stok/malzemeler/901/ozet': () => json(200, { ozet: MALZEME }),
      'GET /stok/malzemeler/901/goz-onerisi': () => json(200, { oneri: { konumId: 7, kod: 'A-02-01' } }),
    });
    ciz(<PanelMalKabul kod="" satir={{ malzemeId: 901, siparisSatirId: 41 }} />);
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rafı okut' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Önerilen: A-02-01' }));
    return { istekler, p: await sorulan() };
  };
  it('rafı okut: onay aynı rafa yazar', async () => {
    const { istekler, p } = await rafla([() => asimCevabi([ASIM]), tamam]);
    expect(screen.queryByText('Mal kabul onay bekliyor.')).toBeNull();
    bas(p, 'Yine de kaydet');
    await screen.findByText(/rafa girdi \(ORN-MK-12\)/);
    const [ilk, ikinci] = kabuller(istekler);
    expect(ikinci).toEqual({ ...ilk, asimOnayi: asimOnaylari([ASIM]) });
  });
  it('rafı okut: parça rafa değil karantinaya girdiyse sonuç "rafa girdi" demez, sunucunun nedenini yazar', async () => {
    const neden = 'Kalite bakana kadar karantinada bekler: Deneme sac.';
    const { p } = await rafla([() => asimCevabi([ASIM]), () => json(200, { belge: BELGE, hareketIdler: [1], uyarilar: [neden] })]);
    bas(p, 'Yine de kaydet');
    expect(await screen.findByText(/teslim alındı \(ORN-MK-12\)\./)).toBeTruthy();
    expect(screen.getByText(neden)).toBeTruthy();
    expect(screen.queryByText(/rafa girdi/)).toBeNull();
  });
  it('rafı okut: Düzelt miktarın yazıldığı forma döner, yazılan durur', async () => {
    const { istekler, p } = await rafla([() => asimCevabi([ASIM])]);
    bas(p, 'Düzelt');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('6');
    expect(kabuller(istekler)).toHaveLength(1);
  });

  it('terminal fason kabulü: soru hata gibi görünmez, onay aynı kabulü bir kez yazar; Düzelt onay ekranına döner', async () => {
    const fason = { isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 40, adim: 'Kaplama', gonderilen: 60, donen: 10, hurda: 2, donenKart: { malzemeId: 960, kod: 'ORN-FL-K', ad: 'Flanş kaplamalı', birim: 'adet' }, statulu: false, donusYolu: 'gkk' as const };
    const satir = siparis({ malzemeId: 950, malzemeTur: 'hizmet', kalemAdi: 'ORN-Flanş', isEmriId: 77 } as Partial<AcikSiparisSatiri>);
    const istekler = kur([() => asimCevabi([ASIM]), () => asimCevabi([ASIM]), tamam]);
    const yazildi = vi.fn();
    ciz(<FasonKabulOnayi is={{ satir, tur: 'fason', fason, hedef: 48 }} kabul={40} vazgec={() => undefined} yazildi={yazildi} />);
    fireEvent.click(screen.getByRole('button', { name: /Kabulü yaz/ }));
    bas(await pencere(), 'Düzelt');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(yazildi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Kabulü yaz/ }));
    bas(await pencere(), 'Yine de kaydet');
    await waitFor(() => expect(yazildi).toHaveBeenCalledTimes(1));
    const l = kabuller(istekler);
    expect(l.map((g) => g.asimOnayi)).toEqual([undefined, undefined, asimOnaylari([ASIM])]);
    expect(l[2]).toMatchObject(l[0]!);
  });

  const duzeltmeKur = (soru: () => Response) => {
    const satir = { sira: 1, malzemeId: 901, malzemeAd: 'Deneme sac', sayilanMiktar: '6.000', partiId: 12, partiEtiketi: 'ORN-LT-1', partiBelgeleri: [], konumKod: 'KABUL', hareketId: 31, siparisSatirId: 41,
      fason: null, hedefKonum: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false } as unknown as MalKabulAyrintiCevabi['satirlar'][number];
    let n = 0;
    const istekler = kur([tamam], {
      'GET /stok/mal-kabuller/12': () => json(200, { belge: BELGE, satirlar: [satir] }),
      'POST /stok/mal-kabuller/12/duzelt': () => (n++ === 0 ? soru() : tamam()),
    }, MUDUR);
    ac('/stok/mal-kabul/12');
    return istekler;
  };
  it('belge düzeltmesi de sorar', async () => {
    const istekler = duzeltmeKur(() => asimCevabi([ASIM]));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzeltme belgesi aç' }));
    bas(await pencere(), 'Yine de kaydet');
    await waitFor(() => expect(kabuller(istekler, '/stok/mal-kabuller/12/duzelt').map((g) => g.asimOnayi)).toEqual([undefined, asimOnaylari([ASIM])]));
  });

  // 4927: siparişsiz satırda alışılmıştan çok büyük miktar aynı yazma yollarında kendi penceresiyle sorulur.
  const BUYUK: OlagandisiMiktar = { malzemeId: 901, ad: 'Deneme sac', birim: 'kg', miktar: '1000000.000', enBuyuk: '500.000' };
  const MIKTAR_ONAYI = [{ malzemeId: 901, miktar: '1000000.000' }];
  const buyukCevabi = (x = BUYUK) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { olagandisiMiktar: [x] } });
  const miktarPenceresi = () => screen.findByRole('dialog', { name: 'Miktar alışılmıştan çok büyük' });
  const hizliGonder = async (bitti = vi.fn()) => {
    ciz(<HizliMalKabul malzeme={MALZEME} konumId={7} siparisSatirId={41} bekleyenAc={() => {}} bitti={bitti} />);
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: '1000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aktif konuma teslim al' }));
    return bitti;
  };

  it('4927 pencere iki sayıyı birimiyle yazar, sipariş yazmaz; "Yine de kaydet" görülen miktarı onaylar, "Düzelt" yazılanı bırakır', async () => {
    const istekler = kur([buyukCevabi, buyukCevabi, tamam]);
    const bitti = await hizliGonder();
    const p = await miktarPenceresi();
    expect(within(p).getAllByRole('term').map((d) => d.textContent)).toEqual(['Bugüne dek en büyük kabul', 'Yazılan miktar']);
    expect(sayilar(p)).toEqual(['500 kg', '1.000.000 kg']);
    expect(screen.queryByRole('dialog', { name: YETERSIZ })).toBeNull();
    bas(p, 'Düzelt');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/onay bekliyor/)).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('1000000');
    fireEvent.click(screen.getByRole('button', { name: 'Aktif konuma teslim al' }));
    bas(await miktarPenceresi(), 'Yine de kaydet');
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
    expect(kabuller(istekler).map((g) => g.miktarOnayi)).toEqual([undefined, undefined, MIKTAR_ONAYI]);
  });

  it('4927 sipariş aşımıyla art arda sorulunca ilk onay düşmez; bağlantı koparsa pencere açık kalır', async () => {
    let kopuk = true;
    const istekler = kur([() => asimCevabi([ASIM]), buyukCevabi, () => (kopuk ? json(503, null) : tamam())]);
    const bitti = await hizliGonder();
    bas(await pencere(), 'Yine de kaydet');
    bas(await miktarPenceresi(), 'Yine de kaydet');
    await screen.findByText(/Kaydedilemedi|yanıt|sunucu/i, { selector: '[role="alert"] *, [role="alert"]' }, { timeout: 9000 });
    kopuk = false;
    bas(await miktarPenceresi(), 'Yine de kaydet');
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
    expect(kabuller(istekler).at(-1)).toMatchObject({ asimOnayi: asimOnaylari([ASIM]), miktarOnayi: MIKTAR_ONAYI });
  }, 15_000);

  it('4927 mal kabul formu soruyu hata gibi göstermez; rafı okut ve belge düzeltmesi de sorar', async () => {
    let istekler = kur([buyukCevabi, tamam]);
    await formuGonder();
    const p = await miktarPenceresi();
    expect(screen.queryByText('Mal kabul onay bekliyor.')).toBeNull();
    bas(p, 'Yine de kaydet');
    await screen.findByText('ORN-MK-12 kaydedildi.');
    expect(kabuller(istekler).map((g) => g.miktarOnayi)).toEqual([undefined, MIKTAR_ONAYI]);
    cleanup();
    const raf = await rafla([buyukCevabi, tamam], miktarPenceresi);
    expect(screen.queryByText('Mal kabul onay bekliyor.')).toBeNull();
    bas(raf.p, 'Yine de kaydet');
    await screen.findByText(/rafa girdi \(ORN-MK-12\)/);
    expect(kabuller(raf.istekler)[1]).toEqual({ ...kabuller(raf.istekler)[0], miktarOnayi: MIKTAR_ONAYI });
    cleanup();
    istekler = duzeltmeKur(buyukCevabi);
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzeltme belgesi aç' }));
    bas(await miktarPenceresi(), 'Yine de kaydet');
    await waitFor(() => expect(kabuller(istekler, '/stok/mal-kabuller/12/duzelt').map((g) => g.miktarOnayi)).toEqual([undefined, MIKTAR_ONAYI]));
  });
});

it('4820 aşım yalnız kendi ayrıntısından okunur; başka onaylar ve bozuk ayrıntı aşım sayılmaz', () => {
  const hata = (ayrinti: unknown, kod = 'ONAY_GEREKLI') => new ApiHatasi(409, { kod, mesaj: 'x', ayrinti } as never);
  expect(kabulAsimiBilgisi(hata({ kabulAsimi: [ASIM] }))).toEqual([ASIM]);
  for (const a of [{ mevcut: '2' }, { kabulAsimi: [] }, { kabulAsimi: 'x' }, null, undefined]) expect(kabulAsimiBilgisi(hata(a))).toBeNull();
  expect(kabulAsimiBilgisi(hata({ kabulAsimi: [ASIM] }, 'CAKISMA'))).toBeNull();
  expect(kabulAsimiBilgisi(new Error('x'))).toBeNull();
});
