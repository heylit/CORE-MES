import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { KiminMalzemesiCevabi, MalKabulAyrintiCevabi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import type { MalKabulTaslagiCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import { HizliMalKabul, kabulGovdesi } from './HizliMalKabul.tsx';
import { karttakiSahip, KIMIN_SECIN } from './KiminMalzemesi.tsx';
import { bosSatir } from './MalKabul.tsx';
import { DEPOCU, MUDUR, ac, acEkran, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 5459: hem bizim hem müşterinin malı olabilen kartta mal kabul kimin olduğunu sorar. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
type Sorulan = KiminMalzemesiCevabi['sorulanlar'][number];
const A = { id: 71, ad: 'ORN Müşteri A' }, B = { id: 72, ad: 'ORN Müşteri B' };
const soru = (malzemeId: number, musteri: Sorulan['musteri']): Sorulan => ({ malzemeId, musteri });
const OKUYAN = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'musteri-tedarikci.oku' as const] };
const BELGE = { id: 12, no: 'MK-000012', tur: 'diger', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-29T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
const ORTAK = {
  'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }), 'POST /stok/mal-kabul': () => json(200, { belge: BELGE, hareketIdler: [1] }),
  'GET /musteri-tedarikci/firmalar/secim': () => json(200, { firmalar: [{ ...B, kod: 'ORN-B', tur: 'musteri' }] }),
};
const radyo = (ad: string) => screen.getByRole<HTMLInputElement>('radio', { name: ad });
const gidenler = (l: Istek[], yol = '/stok/mal-kabul') => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde as Record<string, unknown>);

describe('5459 kimin malzemesi: karar', () => {
  it('kartlarda tek müşteri yazılıysa o önerilir; farklıysa ya da birinde yazmıyorsa kişi seçer', () => {
    expect([karttakiSahip([soru(1, A)]), karttakiSahip([soru(1, A), soru(2, A)]), karttakiSahip([soru(1, A), soru(2, B)]), karttakiSahip([soru(1, A), soru(2, null)]), karttakiSahip([soru(1, null)]), karttakiSahip([])])
      .toEqual([A, A, undefined, undefined, undefined, undefined]);
  });
  it('rafı sonra okutulan girişte seçim taşınır; sorulmadıysa gövdede yoktur', () => {
    const b = { malzemeId: 901, ad: 'ORN', miktar: '2', parti: '', ambalaj: 'oto' as const, ambalajSayisi: '', siparisSatirId: null };
    expect([kabulGovdesi({ ...b, sahipFirmaId: 71 }, 4).sahipFirmaId, kabulGovdesi({ ...b, sahipFirmaId: null }, 4).sahipFirmaId, 'sahipFirmaId' in kabulGovdesi(b, 4)]).toEqual([71, null, false]);
  });
});

function hizli(sorulanlar: Sorulan[], kisi = OKUYAN) {
  const istekler = sunucuKur(kisi, { ...ORTAK, 'GET /stok/kimin-malzemesi': () => json(200, { sorulanlar }) });
  acEkran(<HizliMalKabul malzeme={{ id: 901, kod: 'ORN-901', ad: 'ORN çubuk', birim: 'adet', tur: 'ticari_mal', gkk: false } as Parameters<typeof HizliMalKabul>[0]['malzeme']} konumId={null} bekleyenAc={() => undefined} bitti={() => undefined} />);
  return istekler;
}
const teslimAl = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Mal kabul alanına teslim al' });
const miktarYaz = () => fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '5' } });

describe('5459 kimin malzemesi: okutarak kabul', () => {
  it('kartta yazılı müşteri işaretli gelir ve öyle yazılır; "Bizim" seçilince sahipsiz gider', async () => {
    const istekler = hizli([soru(901, A)]);
    await waitFor(() => expect(radyo('ORN Müşteri A').checked).toBe(true));
    expect(screen.getByText('Kartta yazılı müşteri işaretli geldi')).toBeTruthy();
    miktarYaz();
    fireEvent.click(teslimAl());
    await waitFor(() => expect(gidenler(istekler)).toMatchObject([{ tur: 'diger', sahipFirmaId: 71 }]));
    cleanup();
    const bizim = hizli([soru(901, A)]);
    await waitFor(() => expect(radyo('ORN Müşteri A').checked).toBe(true));
    fireEvent.click(radyo('Bizim'));
    expect(screen.queryByText('Kartta yazılı müşteri işaretli geldi')).toBeNull();
    miktarYaz();
    fireEvent.click(teslimAl());
    await waitFor(() => expect(gidenler(bizim)).toMatchObject([{ sahipFirmaId: null }]));
  });
  it('kartta müşteri yazmıyorsa seçilmeden kabul edilmez; başka müşteri aranıp seçilir', async () => {
    const istekler = hizli([soru(901, null)]);
    fireEvent.click(await screen.findByRole('radio', { name: 'Müşterinin' }));
    expect([teslimAl().disabled, screen.getByText(KIMIN_SECIN).id]).toEqual([true, teslimAl().getAttribute('aria-describedby')]);
    fireEvent.change(screen.getByPlaceholderText('Kod ya da ad'), { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByText('ORN Müşteri B'));
    await waitFor(() => expect(teslimAl().disabled).toBe(false));
    miktarYaz();
    fireEvent.click(teslimAl());
    await waitFor(() => expect(gidenler(istekler)).toMatchObject([{ sahipFirmaId: 72 }]));
  });
  it('müşterileri görmeyen adı görmez ve başka müşteri arayamaz, kartta yazılı müşteriyi seçebilir', async () => {
    const istekler = hizli([soru(901, { id: 71, ad: null })], DEPOCU);
    await waitFor(() => expect(radyo('Kartta yazılı müşterinin').checked).toBe(true));
    expect(screen.queryByRole('radio', { name: /Başka müşterinin/ })).toBeNull();
    miktarYaz();
    fireEvent.click(teslimAl());
    await waitFor(() => expect(gidenler(istekler)).toMatchObject([{ sahipFirmaId: 71 }]));
  });
  it('kartında müşteri malzemesi seçili olmayan malda soru çıkmaz, alan gönderilmez', async () => {
    const istekler = hizli([]);
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/kimin-malzemesi?malzemeler=901'))).toBe(true));
    await waitFor(() => expect(teslimAl().disabled).toBe(false));
    expect(screen.queryByText('Kimin malzemesi?')).toBeNull();
    miktarYaz();
    fireEvent.click(teslimAl());
    await waitFor(() => expect(gidenler(istekler)).toHaveLength(1));
    expect('sahipFirmaId' in gidenler(istekler)[0]!).toBe(false);
  });
});

describe('5459 kimin malzemesi: mal kabul formu ve düzeltme', () => {
  const formAc = (sahip?: { id: number; ad: string } | null) => {
    const govde = { tur: 'diger' as const, irsaliye: '', ...(sahip === undefined ? {} : { sahip }), satirlar: [{ ...bosSatir(), kart: '901', miktar: '5' }] };
    const istekler = sunucuKur(OKUYAN, { ...ORTAK, 'GET /stok/kimin-malzemesi': () => json(200, { sorulanlar: [soru(901, A)] }), 'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
      'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { govde, surum: 3, guncellendi: '2026-12-29T09:41:00+03:00' } } satisfies MalKabulTaslagiCevabi), 'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 4, guncellendi: '2026-12-29T09:45:00+03:00' }) });
    ac('/stok/mal-kabul');
    return istekler;
  };
  const devam = async () => fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
  it('yalnız "Diğer" türünde sorulur; taslaktaki seçim geri gelir ve kabulle gider', async () => {
    const istekler = formAc(null);
    await devam();
    await waitFor(() => expect(radyo('Bizim').checked).toBe(true));
    fireEvent.click(radyo('ORN Müşteri A'));
    await waitFor(() => expect((gidenler(istekler, '/stok/mal-kabul-taslagi/kaydet').at(-1)?.govde as { sahip?: unknown } | undefined)?.sahip).toEqual(A), { timeout: 4000 });
    fireEvent.click(radyo('Başka müşterinin'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(true);
    fireEvent.click(radyo('ORN Müşteri A'));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(gidenler(istekler)).toMatchObject([{ tur: 'diger', sahipFirmaId: 71 }]));
    cleanup();
    formAc();
    await devam();
    await waitFor(() => expect(radyo('ORN Müşteri A').checked).toBe(true));
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    await waitFor(() => expect(screen.queryByText('Kimin malzemesi?')).toBeNull());
  }, 10000);

  it('kayıttan sonra seçim sıfırlanır: aynı pencerede sonraki malzeme önceki müşteriye yazılmaz, yeniden sorulur', async () => {
    const govde = { tur: 'diger' as const, irsaliye: '', sahip: B, satirlar: [{ ...bosSatir(), kart: '901', miktar: '5' }] };
    const istekler = sunucuKur(OKUYAN, { ...ORTAK, 'GET /stok/kimin-malzemesi': () => json(200, { sorulanlar: [soru(901, null), soru(902, null)] }), 'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
      'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { govde, surum: 3, guncellendi: '2026-12-29T09:41:00+03:00' } } satisfies MalKabulTaslagiCevabi), 'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 4, guncellendi: '2026-12-29T09:45:00+03:00' }) });
    ac('/stok/mal-kabul');
    await devam();
    const kabul = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Kabul et/ });
    await waitFor(() => expect(radyo('Müşterinin').checked).toBe(true));
    fireEvent.click(kabul());
    await waitFor(() => expect(gidenler(istekler)).toMatchObject([{ sahipFirmaId: 72 }]));
    await screen.findByText('MK-000012 kaydedildi.');
    fireEvent.change(await screen.findByLabelText(/^Malzeme/, { selector: 'input' }), { target: { value: '902' } });
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '3' } });
    expect(await screen.findByText(KIMIN_SECIN)).toBeTruthy();
    expect([radyo('Bizim').checked, radyo('Müşterinin').checked, kabul().disabled]).toEqual([false, false, true]);
  }, 10000);

  // 5588 ile birleşen yol: siparişten beklenen mal her zaman bizimdir, "Diğer"de seçilen müşteri siparişe taşınmaz.
  it('"Diğer"de müşteri seçiliyken reddedilen alım siparişinden doldurulunca soru kalkar, müşteri gönderilmez', async () => {
    const govde = { tur: 'diger' as const, irsaliye: '', sahip: A, satirlar: [{ ...bosSatir(), kart: '901', miktar: '5', sevkKalemiId: '32' }] };
    const siparis = { id: 41, siparisNo: 'ORN-SIP-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 901, malzemeTur: 'hammadde', kalemAdi: 'ORN çubuk', miktar: '7', kalanMiktar: '7', birim: 'adet', beklenenTeslim: null, isEmriId: null, uygulananMalzeme: null };
    const istekler = sunucuKur(OKUYAN, { ...ORTAK, 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis] }), 'GET /stok/kimin-malzemesi': () => json(200, { sorulanlar: [soru(901, A)] }),
      'GET /stok/konumlar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }), 'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { govde, surum: 3, guncellendi: '2026-12-29T09:41:00+03:00' } } satisfies MalKabulTaslagiCevabi),
      'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 4, guncellendi: '2026-12-29T09:45:00+03:00' }),
      'POST /stok/mal-kabul': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Sipariş satırından kabul edin.', ayrinti: { alan: 'satirlar.0.sevkKalemiId', siparisSatirIdleri: [41] } }) });
    ac('/stok/mal-kabul');
    await devam();
    await waitFor(() => expect(radyo('ORN Müşteri A').checked).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sipariş satırlarını doldur' }));
    await waitFor(() => expect(screen.queryByText('Kimin malzemesi?')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(gidenler(istekler)).toHaveLength(2));
    const [ilk, son] = gidenler(istekler);
    expect(ilk).toMatchObject({ tur: 'diger', sahipFirmaId: 71 });
    expect(son).toMatchObject({ tur: 'satin_alma', satirlar: [{ siparisSatirId: 41, sevkKalemiId: 32, miktar: '5' }] });
    expect('sahipFirmaId' in son!).toBe(false);
  });
  it('belgede sahip yazar; düzeltmede dokunulmazsa gönderilmez, değişirse gönderilir', async () => {
    const satirlar: MalKabulAyrintiCevabi['satirlar'] = [{ sira: 1, malzemeId: 901, malzemeAd: 'ORN çubuk', sayilanMiktar: '10.000', partiId: null, partiEtiketi: null, partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: null,
      fason: null, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }];
    const duzelt = async (sahip: MalKabulOzeti['sahip']) => {
      const istekler = sunucuKur({ ...MUDUR, islemler: [...MUDUR.islemler, 'musteri-tedarikci.oku'] }, { 'GET /stok/kimin-malzemesi': () => json(200, { sorulanlar: [soru(901, A)] }),
        'GET /stok/mal-kabuller/12': () => json(200, { belge: { ...BELGE, sahip }, satirlar }), 'POST /stok/mal-kabuller/12/duzelt': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret.' }) });
      ac('/stok/mal-kabul/12');
      fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
      await screen.findByText('Kimin malzemesi?');
      return istekler;
    };
    const gonder = () => fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    const yol = '/stok/mal-kabuller/12/duzelt';
    const kalan = await duzelt(B);
    expect(screen.getByText(/Müşterinin malı: ORN Müşteri B/)).toBeTruthy();
    expect(radyo('Başka müşterinin').checked).toBe(true);
    gonder();
    await waitFor(() => expect(gidenler(kalan, yol)).toHaveLength(1));
    expect('sahipFirmaId' in gidenler(kalan, yol)[0]!).toBe(false);
    cleanup();
    const degisen = await duzelt(null);
    expect([radyo('Bizim').checked, screen.queryByText(/Müşterinin malı/)]).toEqual([true, null]);
    fireEvent.click(radyo('ORN Müşteri A'));
    gonder();
    await waitFor(() => expect(gidenler(degisen, yol)).toMatchObject([{ sahipFirmaId: 71 }]));
  });
});
