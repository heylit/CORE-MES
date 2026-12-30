import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DepoSevkCevabi, DepoSevkSatiri, EmirsizFasonSecenekleriCevabi, IsKutusuCevabi, MalKabulAyrintiCevabi, MalzemeOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { donusSecimiBilgisi, miktarHatasi } from './EmirsizFason.tsx';
import { BELIRSIZ_MIKTAR } from './gorunum.ts';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { gkkGiderMi, satirGovdesi, sevkSatiri } from './MalKabul.tsx';
import { DEPOCU, MUDUR, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4731 D2: üretim emri olmayan parçanın fasona gönderilmesi, dönüşünün kabulü ve firmada hurda. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const OZET = { ozet: { id: 933, tur: 'mamul', kod: 'ORN-933', ad: 'ORN Flanş', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi;
const SECENEK: EmirsizFasonSecenekleriCevabi = {
  birim: 'adet', yerler: [{ konumId: 7, konumKod: 'ORN-A-01', partiId: 71, lotNo: 'ORN-L-71', miktar: '12' }],
  firmalar: [{ id: 9, ad: 'ORN Kaplama' }, { id: 10, ad: 'ORN Isıl İşlem' }],
  siparisler: [{ siparisSatirId: 51, firmaId: 9, siparisNo: 'ORN-SIP-51', kalemAdi: 'ORN kaplama', kalan: '6', birim: 'adet' }],
};
const DONUS = isSatiri({ anahtar: 'sevk:62', tur: 'fason', no: 'Kalem 62', ozet: 'Fasondan dönecek', malzeme: 'ORN Flanş', miktar: '10', birim: 'adet', nereden: 'ORN Kaplama', nereye: 'Depo', aciklama: 'ORN çinko kaplama', durum: 'Fasonda',
  emirsizDonus: true, eylemler: [{ anahtar: 'kabul-et', kayitId: null }, { anahtar: 'fason-hurda', kayitId: 62 }] });
const sevk = (d: Partial<DepoSevkSatiri> = {}): DepoSevkSatiri => ({
  kalemId: 62, is: 'kabul', kaynak: 'elle', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: 933, malzemeAd: 'ORN Flanş', adet: '12', kabulAdet: '2.0000',
  firmaId: 9, firmaAd: 'ORN Kaplama', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null, emirsizDonus: { konumId: 88, partiId: 71, siparisNo: null }, ...d,
});
const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const LISTE = { 'GET /stok/isler': () => json(200, islerCevabi([DONUS])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/malzemeler/933/ozet': () => json(200, OZET) };
const pencereAc = async (): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Emirsiz fasona gönder' }));
  return screen.findByRole('dialog', { name: 'Emirsiz fasona gönder' });
};
const malzemeSec = (p: HTMLElement) => { fireEvent.change(within(p).getByRole('combobox', { name: /Malzeme/ }), { target: { value: '933' } }); };

describe('Emirsiz fasona gönder penceresi', () => {
  it('tek yer dolu gelir, sipariş yalnız kendi firmasında sorulur; eksikken gönderilmez, dönüş günü boş gidebilir', async () => {
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, SECENEK), 'POST /stok/emirsiz-fason': () => json(200, { kalemId: 61, donusKalemId: 62, hareketIdler: [] }) });
    ac('/stok');
    const p = await pencereAc();
    expect(within(p).queryByLabelText(/Nereden/)).toBeNull();
    malzemeSec(p);
    expect((await within(p).findByLabelText<HTMLSelectElement>(/Nereden/)).value).toBe('7:71');
    const biz = within(p).getByRole<HTMLButtonElement>('button', { name: /^Biz götürürüz/ });
    const firma = (ad: string) => { fireEvent.click(within(p).getByRole('button', { name: 'Firma' })); fireEvent.click(screen.getByRole('option', { name: ad })); };
    firma('ORN Isıl İşlem');
    expect(within(p).queryByLabelText(/Hizmet siparişi/)).toBeNull();
    firma('ORN Kaplama');
    fireEvent.change(within(p).getByLabelText(/Hizmet siparişi/), { target: { value: '51' } });
    // Firma değişip geri dönülünce önceki sipariş seçili kalmaz.
    firma('ORN Isıl İşlem');
    firma('ORN Kaplama');
    expect(within(p).getByLabelText<HTMLSelectElement>(/Hizmet siparişi/).value).toBe('');
    fireEvent.change(within(p).getByLabelText(/Hizmet siparişi/), { target: { value: '51' } });
    fireEvent.change(within(p).getByLabelText(/Yapılacak işlem/), { target: { value: ' ORN çinko ' } });
    fireEvent.change(within(p).getByLabelText(/^Miktar/), { target: { value: '12,5' } });
    expect(within(p).getByText('En çok 12 adet yazılır.')).toBeTruthy();
    fireEvent.click(biz);
    fireEvent.click(within(p).getByRole('button', { name: 'Firma alır' }));
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    expect(document.activeElement).toBe(within(p).getByLabelText(/^Miktar/));
    fireEvent.change(within(p).getByLabelText(/^Miktar/), { target: { value: '2,5' } });
    fireEvent.click(biz);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ malzemeId: 933, partiId: 71, konumId: 7, firmaId: 9, miktar: '2.5', islem: 'ORN çinko', donusTarihi: null, tasima: 'biz', siparisSatirId: 51 });
  });

  // Zorunlu alanları dolu pencere: tek yer kendiliğinden gelir.
  const doldur = async (): Promise<HTMLElement> => {
    ac('/stok');
    const p = await pencereAc();
    malzemeSec(p);
    fireEvent.click(await within(p).findByRole('button', { name: 'Firma' }));
    fireEvent.click(screen.getByRole('option', { name: 'ORN Kaplama' }));
    fireEvent.change(within(p).getByLabelText(/Yapılacak işlem/), { target: { value: 'ORN boya' } });
    fireEvent.change(within(p).getByLabelText(/^Miktar/), { target: { value: '2' } });
    return p;
  };
  const gonderimler = (istekler: { yontem: string; govde?: unknown }[]) => istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { tasima: string }).tasima);

  it('5502: eksik formda iki düğme de istek göndermez; ilk eksik işaretlenir, özet eksikleri sayar', async () => {
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, { ...SECENEK, yerler: [...SECENEK.yerler, { ...SECENEK.yerler[0]!, konumId: 8, konumKod: 'ORN-A-02' }] }) });
    ac('/stok');
    const p = await pencereAc();
    fireEvent.click(within(p).getByRole('button', { name: 'Firma alır' }));
    expect(within(p).getByText('Malzemeyi seçin.')).toBeTruthy();
    expect(document.activeElement).toBe(within(p).getByRole('combobox', { name: /Malzeme/ }));
    malzemeSec(p);
    // Birden çok yerde hiçbiri kendiliğinden seçilmez.
    expect((await within(p).findByLabelText<HTMLSelectElement>(/Nereden/)).value).toBe('');
    fireEvent.click(within(p).getByRole('button', { name: 'Biz götürürüz (4 eksik)' }));
    for (const ileti of ['Nereden gideceğini seçin.', 'Gidecek miktarı yazın.', 'Firmayı seçin.', 'Yapılacak işlemi yazın.']) expect(within(p).getByText(ileti)).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('5502: gönderim sürerken öteki düğme ikinci gönderim açmaz; ret pencerede yazar, yazılanlar durur', async () => {
    let coz: (c: Response) => void = () => undefined;
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, SECENEK), 'POST /stok/emirsiz-fason': () => new Promise<Response>((r) => { coz = r; }) });
    const p = await doldur();
    const firma = within(p).getByRole('button', { name: 'Firma alır' }), biz = within(p).getByRole('button', { name: 'Biz götürürüz' });
    fireEvent.click(firma);
    fireEvent.click(firma);
    fireEvent.click(biz);
    await waitFor(() => expect(gonderimler(istekler)).toEqual(['firma']));
    coz(json(409, { kod: 'CAKISMA', mesaj: 'ORN stok başka işe ayrıldı.' }));
    expect(await within(p).findByText('ORN stok başka işe ayrıldı.')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>(/^Miktar/).value).toBe('2');
    fireEvent.click(biz);
    await waitFor(() => expect(gonderimler(istekler)).toEqual(['firma', 'biz']));
  });

  it.each([['Firma alır', 'Biz götürürüz', 'firma'], ['Biz götürürüz', 'Firma alır', 'biz']])('5502: "%s" cevabı gelmezse yalnız aynı düğme basılır ve aynı istek kimliğiyle gider', async (basilan, oteki, tasima) => {
    let dussun = true;
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, SECENEK), 'POST /stok/emirsiz-fason': () => (dussun ? json(504, { kod: 'HATA', mesaj: 'ORN' }) : json(200, { kalemId: 61, donusKalemId: 62, hareketIdler: [] })) });
    const p = await doldur();
    fireEvent.click(within(p).getByRole('button', { name: basilan }));
    expect(await within(p).findByText(/^Cevap gelmedi, gönderim yazılmış olabilir\./, undefined, { timeout: 15_000 })).toBeTruthy();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: oteki }).disabled).toBe(true);
    dussun = false;
    fireEvent.click(within(p).getByRole('button', { name: basilan }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const kimlikler = vi.mocked(fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => new Headers(s?.headers).get('istek-kimligi'));
    expect(kimlikler.length).toBeGreaterThan(1);
    expect(kimlikler[0]).toBeTruthy();
    expect(new Set(kimlikler).size).toBe(1);
    expect(new Set(gonderimler(istekler))).toEqual(new Set([tasima]));
  }, 30_000);

  it('5502: sunucu ikinci onay isterse soru penceresi açılır, formda ret yazmaz; onay aynı gövdeyle gider', async () => {
    let n = 0;
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, SECENEK), 'POST /stok/emirsiz-fason': () => (++n === 1
      ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'ORN lotun tarihi geçmiş.', ayrinti: { sktOnayi: true, sonKullanma: '2026-12-01' } }) : json(200, { kalemId: 61, donusKalemId: 62, hareketIdler: [] })) });
    const p = await doldur();
    fireEvent.click(within(p).getByRole('button', { name: 'Biz götürürüz' }));
    const soru = await screen.findByRole('dialog', { name: 'Son kullanma tarihi geçmiş' });
    expect(within(p).queryByRole('alert')).toBeNull();
    expect(screen.queryByText('ORN lotun tarihi geçmiş.')).toBeNull();
    fireEvent.click(within(soru).getAllByRole('button', { name: /Onayla ve çıkar|Tamam/ })[0]!);
    expect(within(p).getByLabelText<HTMLInputElement>(/^Miktar/).value).toBe('2');
    expect(gonderimler(istekler)[0]).toBe('biz');
  });

  it('5502: kesin retten sonra yerdeki stok yeniden okunur, miktar yeni sınırla denetlenir', async () => {
    let miktar = '12';
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, { ...SECENEK, yerler: [{ ...SECENEK.yerler[0]!, miktar }] }), 'POST /stok/emirsiz-fason': () => { miktar = '1'; return json(409, { kod: 'CAKISMA', mesaj: 'ORN yerde 1 adet var.' }); } });
    const p = await doldur();
    fireEvent.click(within(p).getByRole('button', { name: 'Biz götürürüz' }));
    expect(await within(p).findByText('ORN yerde 1 adet var.')).toBeTruthy();
    expect(await within(p).findByText('En çok 1 adet yazılır.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/stok/emirsiz-fason/secenekler'))).toHaveLength(2);
  });

  it('5502: tek yer neden seçili geldiğini yazar; açık sipariş kendiliğinden seçilmez, seçilmeden siparişsiz gider', async () => {
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => json(200, SECENEK), 'POST /stok/emirsiz-fason': () => json(200, { kalemId: 61, donusKalemId: 62, hareketIdler: [] }) });
    const p = await doldur();
    const ozet = within(p).getByRole('complementary', { name: 'Özet' });
    expect(within(ozet).getByText('tek yer')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLSelectElement>(/Hizmet siparişi/).value).toBe('');
    fireEvent.click(within(p).getByRole('button', { name: 'Biz götürürüz' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).not.toHaveProperty('siparisSatirId');
  });

  it('çıkabilecek stok yoksa söylenir; okunamayan seçenek hata ve Yenile gösterir; yetkisi olmayana menüde yoktur', async () => {
    let n = 0;
    sunucuKur(DEPOCU, { ...LISTE, 'GET /stok/emirsiz-fason/secenekler': () => (++n === 1 ? json(500, { kod: 'HATA', mesaj: 'ORN okunamadı.' }) : json(200, { ...SECENEK, yerler: [] })) });
    ac('/stok');
    const p = await pencereAc();
    malzemeSec(p);
    expect(await within(p).findByText('ORN okunamadı.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: /Yen/ }));
    await waitFor(() => { expect(within(p).getByRole('alert').textContent).toBe('Bu malzemenin fasona çıkabilecek stoğu yok.'); });
    expect(within(p).queryByLabelText(/^Miktar/)).toBeNull();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Firma alır' }).disabled).toBe(true);
    cleanup();
    sunucuKur(OKUYUCU, LISTE);
    ac('/stok');
    fireEvent.click(await screen.findByRole('button', { name: 'Depo işleri: diğer işlemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Sayım yap' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Emirsiz fasona gönder' })).toBeNull();
  });
});

describe('Firmada hurda / kayıp', () => {
  it('kalanı aşan miktar ve boş neden yazılmaz; kalan beklemeye devam eder', async () => {
    const istekler = sunucuKur(DEPOCU, { ...LISTE, 'POST /stok/depo-sevk/62/hurda': () => json(200, { kalemId: 62, hareketId: 5, kalan: '7' }) });
    ac('/stok');
    const satir = (await screen.findByText('Kalem 62')).closest('tr')!;
    const dugme = within(satir).getByRole('button', { name: 'Firmada hurda / kayıp' });
    expect(dugme.textContent).toBe('Hurda');
    fireEvent.click(dugme);
    const p = await screen.findByRole('dialog', { name: 'Firmada hurda / kayıp' });
    const kaydet = within(p).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' });
    const miktar = (v: string) => fireEvent.change(within(p).getByLabelText(/Gelmeyecek miktar/), { target: { value: v } });
    fireEvent.change(within(p).getByLabelText(/Neden/), { target: { value: 'ORN kırıldı' } });
    miktar('11');
    expect(within(p).getByText('En çok 10 adet yazılır.')).toBeTruthy();
    expect(kaydet.disabled).toBe(true);
    miktar('10');
    expect(within(p).getByText('Bekleyen kalmaz, satır listeden düşer.')).toBeTruthy();
    miktar('3');
    expect(within(p).getByText('Kalan 7 adet beklemeye devam eder.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Neden/), { target: { value: ' ' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Neden/), { target: { value: 'ORN kırıldı' } });
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ miktar: '3', neden: 'ORN kırıldı' }));
  });
});

describe('Emirsiz fason dönüşünün kabulü', () => {
  const KABUL = {
    ...LISTE, 'GET /stok/konumlar': () => json(200, bos), 'GET /stok/mal-kabuller': () => json(200, bos), 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }),
    'GET /stok/malzemeler/933/goz-onerisi': () => json(200, { oneri: null }), 'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: null }),
    'GET /stok/depo-sevk': () => json(200, { satirlar: [sevk()] } satisfies DepoSevkCevabi),
  };
  it('Kabul et mal kabulü kalanla açar; birden çok gönderim varsa hangisi olduğu sorulur ve seçimle yeniden yazılır', async () => {
    let n = 0;
    const istekler = sunucuKur(DEPOCU, { ...KABUL, 'POST /stok/mal-kabul': () => (++n === 1
      ? json(409, { kod: 'CAKISMA', mesaj: 'Bu parçanın firmada birden çok gönderimi var.', ayrinti: { alan: 'satirlar.0.sevkKalemiId', kalemler: [
        { kalemId: 62, islem: 'ORN çinko', kalan: '10', birim: 'adet', gonderildi: '2026-12-20T09:00:00.000Z', siparisSatirId: null }, { kalemId: 64, islem: 'ORN boya', kalan: '2.5', birim: null, gonderildi: '2026-12-21T22:30:00.000Z', siparisSatirId: null }] } })
      : json(400, { kod: 'DOGRULAMA', mesaj: 'ORN sonraki ret.' })) });
    ac('/stok');
    fireEvent.click(within((await screen.findByText('Kalem 62')).closest('tr')!).getByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByText(/^Fasondan dönen:/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('10');
    const kabuller = () => istekler.filter((i) => i.yol === '/stok/mal-kabul').map((i) => (i.govde as { satirlar: Record<string, unknown>[] }).satirlar);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kabul et' }).at(-1)!);
    const p = await screen.findByRole('dialog', { name: 'Hangi gönderim döndü?' });
    expect(kabuller()).toEqual([[expect.objectContaining({ malzemeId: 933, miktar: '10', partiId: 71, sevkKalemiId: 62, fason: { malzemeId: 933, konumId: 88, partiId: 71 } })]]);
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN çinko · 10 adet bekleniyor · 20.12.2026 gitti', 'ORN boya · 2,5 adet bekleniyor · 22.12.2026 gitti']);
    fireEvent.click(within(p).getByRole('button', { name: /ORN boya/ }));
    await waitFor(() => expect(kabuller()).toHaveLength(2));
    expect(kabuller()[1]).toEqual([expect.objectContaining({ sevkKalemiId: 64, miktar: '10' })]);
    expect(await screen.findByText('ORN sonraki ret.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hangi gönderim döndü?' })).toBeNull();
    expect(screen.getByText(/^Fasondan dönen:/).textContent).toContain('ORN boya');
  });

  it('siparişli dönüş satın alma kabulü olarak siparişine bağlı yazılır; bağ kaldırılınca firmadan düşülmez', async () => {
    const siparisli = { 'GET /stok/depo-sevk': () => json(200, { satirlar: [sevk({ siparisSatirId: 51, emirsizDonus: { konumId: 88, partiId: 71, siparisNo: 'ORN-SIP-51' } })] } satisfies DepoSevkCevabi) };
    const istekler = sunucuKur(DEPOCU, { ...KABUL, ...siparisli, 'POST /stok/mal-kabul': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret.' }) });
    ac('/stok?pencere=mal-kabul&sevkKalemi=62');
    await screen.findByText(/^Fasondan dönen:/);
    const yaz = async (kacinci: number) => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Kabul et' }).at(-1)!);
      await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/mal-kabul')).toHaveLength(kacinci));
      return istekler.filter((i) => i.yol === '/stok/mal-kabul').at(-1)!.govde as { tur: string; satirlar: Record<string, unknown>[] };
    };
    const bagli = await yaz(1);
    expect(bagli).toMatchObject({ tur: 'satin_alma', satirlar: [{ siparisSatirId: 51, sevkKalemiId: 62, fason: { konumId: 88 } }] });
    fireEvent.click(within(screen.getByText(/^Fasondan dönen:/)).getByRole('button', { name: 'Bağı kaldır' }));
    const bagsiz = await yaz(2);
    expect(bagsiz.satirlar[0]).not.toHaveProperty('fason');
    expect(bagsiz.satirlar[0]).not.toHaveProperty('sevkKalemiId');
  });

  it('başka kartla dönen parça yeni lottur ve giden miktar sorulur; siparişli dönüş satırına bağlı gider', () => {
    const s = sevkSatiri(sevk());
    expect(satirGovdesi(s)).toMatchObject({ partiId: 71, fason: { malzemeId: 933, konumId: 88, partiId: 71 } });
    expect(satirGovdesi({ ...s, kart: '934', gidenMiktar: '4' })).toMatchObject({ malzemeId: 934, fason: { malzemeId: 933, miktar: '4' } });
    expect(satirGovdesi({ ...s, kart: '934' })).not.toHaveProperty('partiId');
    // Başka karttan geri dönülünce alan kapanır; görünmeyen sayı firmadan düşülmez.
    expect(satirGovdesi({ ...s, gidenMiktar: '4' }).fason).toEqual({ malzemeId: 933, konumId: 88, partiId: 71 });
    expect(satirGovdesi({ ...s, dokumNo: 'ORN-D' })).not.toHaveProperty('partiId');
    const partisiz = satirGovdesi(sevkSatiri(sevk({ emirsizDonus: { konumId: 88, partiId: null, siparisNo: 'ORN-SIP-51' }, siparisSatirId: 51 })));
    expect(partisiz).toMatchObject({ siparisSatirId: 51, fason: { malzemeId: 933, konumId: 88, partiId: null } });
    expect(partisiz).not.toHaveProperty('partiId');
    expect(gkkGiderMi('diger', true, s)).toBe(false);
  });

  it('başka kart seçilince giden miktar kendi birimiyle açılır; birim farklıysa yazılması istenir', async () => {
    const kart = (id: number, birim: string) => () => json(200, { ozet: { ...OZET.ozet, id, kod: `ORN-${String(id)}`, birim } } satisfies MalzemeOzetiCevabi);
    sunucuKur(DEPOCU, { ...KABUL, 'GET /stok/malzemeler/934/ozet': kart(934, 'adet'), 'GET /stok/malzemeler/935/ozet': kart(935, 'kg') });
    ac('/stok?pencere=mal-kabul&sevkKalemi=62');
    await screen.findByText(/^Fasondan dönen:/);
    expect(screen.queryByLabelText(/Giden miktar/)).toBeNull();
    const kartSec = (no: string) => { fireEvent.change(screen.getByRole('combobox', { name: /^Malzeme/ }), { target: { value: no } }); };
    kartSec('934');
    expect(await screen.findByLabelText(/^Giden miktar \(adet\)/)).toBeTruthy();
    expect(await screen.findByText('Boşsa dönen miktar kadar düşülür.')).toBeTruthy();
    kartSec('935');
    expect(await screen.findByText('Dönen kartın birimi farklı; giden miktarı yazın.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Giden miktar \(adet\)/).required).toBe(true);
  });

  it('kart yeniden giden karta çevrilince yazılmış giden miktar gönderilmez', async () => {
    const kart = (id: number) => () => json(200, { ozet: { ...OZET.ozet, id, kod: `ORN-${String(id)}` } } satisfies MalzemeOzetiCevabi);
    const istekler = sunucuKur(DEPOCU, { ...KABUL, 'GET /stok/malzemeler/934/ozet': kart(934), 'POST /stok/mal-kabul': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret.' }) });
    ac('/stok?pencere=mal-kabul&sevkKalemi=62');
    await screen.findByText(/^Fasondan dönen:/);
    const kartSec = (no: string) => { fireEvent.change(screen.getByRole('combobox', { name: /^Malzeme/ }), { target: { value: no } }); };
    kartSec('934');
    fireEvent.change(await screen.findByLabelText(/^Giden miktar/), { target: { value: '5' } });
    kartSec('933');
    expect(screen.queryByLabelText(/^Giden miktar/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kabul et' }).at(-1)!);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    const [satir] = (istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as { satirlar: { fason: object }[] }).satirlar;
    expect(satir!.fason).toEqual({ malzemeId: 933, konumId: 88, partiId: 71 });
  });

  it('telefonda "Gelmedi" denen kalem, gönderim seçilince de yeniden gönderilmez; seçim dönüş satırına yazılır', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const donus = sevkSatiri(sevk({ siparisSatirId: 51, emirsizDonus: { konumId: 88, partiId: 71, siparisNo: 'ORN-SIP-51' } }));
    const siparisli = { ...donus, anahtar: 901, emirsizDonus: false, sevkKalemiId: '', gidenKart: '', gidenParti: '', fasonKonumId: '', siparisSatirId: '41', siparisEtiketi: 'ORN-SIP-41 · ORN kalem', siparisDonusumu: { miktar: '3', kalanMiktar: '3', birim: 'adet', stokBirimi: 'adet', donusum: null } };
    const istekler = sunucuKur(DEPOCU, { ...KABUL, 'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: { govde: { tur: 'satin_alma', irsaliye: 'ORN-IRS', irsaliyeTarihi: '', satirlar: [siparisli, { ...siparisli, anahtar: 902, siparisSatirId: '42', miktar: '3' }, donus] }, surum: 1, guncellendi: '2026-12-22T09:00:00.000Z' } }),
      'POST /stok/mal-kabul-taslagi': () => json(200, { surum: 2 }),
      'POST /stok/mal-kabul': () => json(409, { kod: 'CAKISMA', mesaj: 'ORN birden çok.', ayrinti: { alan: 'satirlar.1.sevkKalemiId', kalemler: [{ kalemId: 64, islem: 'ORN boya', kalan: '2', birim: 'adet', gonderildi: '2026-12-21T09:00:00.000Z', siparisSatirId: 51 }] } }) });
    ac('/stok?pencere=mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: /Devam et/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem kalem say ve kabul et' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gelmedi' }));
    fireEvent.click(screen.getByRole('button', { name: /3 adet ile doldur/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Özete geç' }));
    fireEvent.click(screen.getAllByRole('button', { name: /kabul et/i }).at(-1)!);
    const giden = () => istekler.filter((i) => i.yol === '/stok/mal-kabul').map((i) => (i.govde as { satirlar: { sevkKalemiId?: number; siparisSatirId?: number }[] }).satirlar.map((x) => [x.siparisSatirId, x.sevkKalemiId]));
    await waitFor(() => expect(giden()).toEqual([[[42, undefined], [51, 62]]]));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Hangi gönderim döndü?' })).getByRole('button', { name: /ORN boya/ }));
    await waitFor(() => expect(giden()).toEqual([[[42, undefined], [51, 62]], [[42, undefined], [51, 64]]]));
    expect(screen.getAllByText(/^(Fasondan dönen|Sevkiyat kalemi):/).map((x) => x.textContent)).toEqual([expect.stringMatching(/^Fasondan dönen: ORN boya/)]);
  });

  it('siparişsiz dönüşün belgesi düzeltilirken satır gönderimine bağlı kalır', async () => {
    const belge = { id: 4, no: 'MK-000004', tur: 'diger', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-22T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null } as const;
    const satirlar: MalKabulAyrintiCevabi['satirlar'] = [{ sira: 1, malzemeId: 933, malzemeAd: 'ORN Flanş', sayilanMiktar: '10.000', partiId: 71, partiEtiketi: 'ORN-L-71', partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: 31, siparisSatirId: null,
      fason: { malzemeId: 933, malzemeAd: 'ORN Flanş', miktar: '10.000', konumId: 88, konumKod: 'ORN-FSN-9', hareketId: 32, hizmetMalzemeId: null, emirsizDonus: { kalemId: 62, partiId: 71 } }, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false }];
    const istekler = sunucuKur(MUDUR, { ...KABUL, 'GET /stok/mal-kabuller/4': () => json(200, { belge, satirlar } satisfies MalKabulAyrintiCevabi), 'POST /stok/mal-kabuller/4/duzelt': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret.' }) });
    ac('/stok/mal-kabul/4');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    expect(await screen.findByText(/^Fasondan dönen:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bağı kaldır' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect((istekler.find((i) => i.yontem === 'POST')!.govde as { satirlar: unknown[] }).satirlar).toEqual([
      expect.objectContaining({ malzemeId: 933, miktar: '8', partiId: 71, sevkKalemiId: 62, fason: { malzemeId: 933, konumId: 88, partiId: 71 } })]);
  });

  it('miktar sınırı ve seçim ayrıntısı: başka hatada seçim sorulmaz', () => {
    expect([miktarHatasi('2,5', '2.5', 'm'), miktarHatasi('0', '2.5', 'm'), miktarHatasi('2,6', '2.5', 'm')]).toEqual([null, 'En çok 2,5 m yazılır.', 'En çok 2,5 m yazılır.']);
    expect([miktarHatasi('1.250', '9000', 'kg'), miktarHatasi('1,2345', '9', 'kg'), miktarHatasi('1.250,5', '9000', 'kg')]).toEqual([BELIRSIZ_MIKTAR, 'En çok üç ondalık yazılır.', null]);
    expect(donusSecimiBilgisi(new Error('ORN'))).toBeNull();
  });
});

it('Depo sevk: elle iş stok değiştirmez der, emirsiz gönderimin gidişi ve dönüşü kendi adıyla görünür', async () => {
  sunucuKur(DEPOCU, { 'GET /stok/depo-sevk': () => json(200, { satirlar: [
    sevk({ kalemId: 1, is: 'cikis', kabulAdet: null, malzemeAd: 'ORN elle', emirsizDonus: undefined }), sevk({ kalemId: 2, is: 'cikis', kabulAdet: null, malzemeAd: 'ORN emirsiz', emirsizDonus: undefined, emirsizGidis: { konumKod: 'ORN-A-01' } }), sevk()] } satisfies DepoSevkCevabi) });
  ac('/stok/depo-sevk');
  const metin = async (ad: string, tabloAdi: string) => within(await screen.findByRole('table', { name: tabloAdi })).getByText(ad).closest('tr')!.textContent ?? '';
  expect(await metin('ORN elle', 'Gönderilmeyi bekleyen')).toMatch(/Elle iş.*Stok değişmez/);
  expect(await metin('ORN emirsiz', 'Gönderilmeyi bekleyen')).toMatch(/Fason gidişi.*Parça firmanın fason konumuna geçer/);
  expect(await metin('ORN Flanş', 'Kabul bekleyen')).toMatch(/Fason dönüşü.*Firmadaki stoktan giriş fişi/);
});
