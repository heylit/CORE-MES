import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { aramaliSec, json, KAPI, sunucuKur, yeniEmirAc } from '../test-ortak.tsx';
import { onizlemeOrnegi } from '../rotalar/onizleme-ornegi.ts';
import { rotaDurumu } from '../rotalar/test-veri.ts';
import { projeSecenekleri } from './ProjeSecimi.tsx';

// Yeni üretim emri formunun ara hâlleri (5691): kilit, kapalı bölme bölümü, kendiliğinden açılma, proje listesi. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kisi: Kullanici = { id: 9, ad: 'Deneme 9', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'rota.emre-kopyala', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.bol'] as Kullanici['islemler'] };
const KOPYA = '/rota/revizyonlar/71/emre-kopyala';
const DAGIT = '/adimli-emirler/62/partilere-dagit';
const DERS = '/uretim-emirleri/62/ders-onayla';
const PROJESIZ = { projeZorunlu: false, rotasizAcik: true, projeler: [] };
const emir62 = { id: 62, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null }, isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }], surum: 4 };
type Uc = (govde: unknown) => Response;
// Cevabı testin verdiği uç: istek gider, cevap `birak` çağrılana kadar bekler.
function bekleten(cevap: () => Response) {
  let birak: () => void = () => undefined;
  const soz = new Promise<void>((r) => { birak = r; });
  return { uc: (() => soz.then(cevap)) as unknown as Uc, birak: async () => { await act(async () => { birak(); await soz; }); } };
}
function sunucu({ katmanli = false, acilis = PROJESIZ, uclar = {} }: { katmanli?: boolean; acilis?: object; uclar?: Record<string, Uc> } = {}) {
  const durum = rotaDurumu();
  const ornek = durum.emirler!.orders[0]!;
  durum.items = [...(durum.items ?? []), { ...durum.items![0]!, id: '13', kayitNo: 13, code: 'MM-0013', name: 'Örnek rotasız' }];
  durum.emirler = { ...durum.emirler!, orders: [...durum.emirler!.orders, { ...ornek, id: '62', kayitNo: 62, no: 'UE-0062', surum: 4 }] };
  return sunucuKur(kisi, {
    durum,
    yazmalar: {
      'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
      'GET /rota/revizyonlar/71/patlatma-onizleme': () => json(200, katmanli ? onizlemeOrnegi() : onizlemeOrnegi({ dugumler: onizlemeOrnegi().dugumler.slice(-1) })),
      'GET /adimli-emirler/acilis-secenekleri': () => json(200, acilis), 'GET /adimli-emirler/62': () => json(200, { emir: emir62 }),
      [`POST ${KOPYA}`]: () => json(200, { uretimEmriId: 62, isEmriIdleri: [1] }),
      [`POST ${DAGIT}`]: () => json(200, { emir: emir62, altEmirIdleri: [64], ayriEmirIdleri: [], anaIptal: false }),
      ...uclar,
    },
  });
}
const ac = async (...p: Parameters<typeof yeniEmirAc>) => {
  yeniEmirAc(...p);
  const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
  await waitFor(() => { expect(within(form).queryByText('Proje', { selector: 'label, span' })).toBeNull(); });
  return form;
};
const olustur = (form: HTMLElement) => within(form).getByRole('button', { name: /^Emri oluştur/ });
const miktar = (form: HTMLElement) => within(form).getByLabelText('Miktar *') as HTMLInputElement;
const bolme = (form: HTMLElement) => within(form).getByText('Bölme', { selector: 'summary > b' }).closest('details') as HTMLDetailsElement;
const baslik = (form: HTMLElement) => bolme(form).querySelector('summary > small')?.textContent;
// jsdom özete basınca bölümü kendisi açmaz.
const bolmeAcKapa = (form: HTMLElement, acik: boolean) => { const b = bolme(form); b.open = acik; fireEvent(b, new Event('toggle')); };
const postlar = (istekler: ReturnType<typeof sunucu>, yol: string) => istekler.filter((i) => i.yontem === 'POST' && i.yol === yol);
const partileriYaz = (form: HTMLElement) => {
  fireEvent.click(within(form).getByRole('button', { name: 'Partilere böl' }));
  fireEvent.change(within(form).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '40' } });
  fireEvent.change(within(form).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '60' } });
};

describe('yeni emir formunun kilidi', () => {
  it('emir açıldıktan sonra bölme sürerken basılan düğme ikinci emri açmaz', async () => {
    const dagitim = bekleten(() => json(200, { emir: emir62, altEmirIdleri: [64], ayriEmirIdleri: [], anaIptal: false }));
    const istekler = sunucu({ uclar: { [`POST ${DAGIT}`]: dagitim.uc } });
    const kapat = vi.fn();
    const form = await ac('11', kapat);
    await within(form).findByRole('button', { name: 'Partilere böl' });
    partileriYaz(form);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(postlar(istekler, DAGIT)).toHaveLength(1); });
    fireEvent.click(olustur(form));
    fireEvent.submit(form.querySelector('form')!);
    fireEvent.keyDown(miktar(form), { key: 'Enter', ctrlKey: true });
    await dagitim.birak();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(postlar(istekler, KOPYA)).toHaveLength(1);
  });

  // Not onayı emir komutu değildir: komutun meşgul hâline bağlı kilit burada açılmış olurdu.
  it('okunan notun onayı sürerken basılan düğme ikinci emri açmaz; onay yazılamazsa da emrin sayfasına gidilir', async () => {
    const onay = bekleten(() => json(500, { kod: 'IC_HATA', mesaj: 'Hata.' }));
    const ders = { id: 2, malzemeNo: 11, emirId: 5, emirNo: 'UE-000005', opNo: 30, kategori: 'fikstur', metin: 'Örnek not.', etki: 'uygulanmali', revizyonKodu: null, yazan: 'Deneme', zaman: '2026-11-14T08:00:00.000Z', kaldirabilir: false };
    const istekler = sunucu({ uclar: { 'GET /uretim-emirleri/parca-ogrenilenleri': () => json(200, { malzemeNo: 11, yazabilir: false, emirler: [], dersler: [ders] }), [`POST ${DERS}`]: onay.uc } });
    const kapat = vi.fn();
    const form = await ac('11', kapat);
    fireEvent.click(await within(form).findByRole('checkbox', { name: /^Okudum/ }));
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(postlar(istekler, DERS)).toHaveLength(1); });
    fireEvent.click(olustur(form));
    fireEvent.submit(form.querySelector('form')!);
    await onay.birak();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(postlar(istekler, KOPYA)).toHaveLength(1);
    expect(await screen.findByText('Emir açıldı ama okunan notların onayı yazılamadı; emir sayfasında yeniden onaylayın.')).toBeTruthy();
  });

  it('sunucu reddedince ileti formun içinde yazar, form dolu kalır, yeniden basınca ileti kalkar ve yeniden gider', async () => {
    let n = 0;
    const ikinci = bekleten(() => json(200, { uretimEmriId: 62, isEmriIdleri: [1] }));
    const istekler = sunucu({ uclar: { [`POST ${KOPYA}`]: (g) => (n++ === 0 ? json(409, { kod: 'CAKISMA', mesaj: 'Örnek ret nedeni.' }) : ikinci.uc(g)) } });
    const kapat = vi.fn();
    const form = await ac('11', kapat);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(within(form).getByRole('alert').textContent).toBe('Örnek ret nedeni.'); });
    expect(form.querySelector('.tc-ozf-ana')?.contains(within(form).getByRole('alert'))).toBe(true);
    expect(miktar(form).value).toBe('100');
    expect(kapat).not.toHaveBeenCalled();
    await waitFor(() => { expect((olustur(form) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(within(form).queryByRole('alert')).toBeNull(); });
    await ikinci.birak();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(postlar(istekler, KOPYA)).toHaveLength(2);
  });

  it('emir açılıp bölünemezse form açık kalmaz: emrin sayfasına gidilir ve bildirilir', async () => {
    const istekler = sunucu({ uclar: { [`POST ${DAGIT}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'Örnek bölme reddi.' }) } });
    const kapat = vi.fn();
    const form = await ac('11', kapat);
    await within(form).findByRole('button', { name: 'Partilere böl' });
    partileriYaz(form);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(await screen.findByText('Emir açıldı ama bölünemedi; emrin içinden yeniden bölün.')).toBeTruthy();
    expect(postlar(istekler, KOPYA)).toHaveLength(1);
  });

  it('geçmiş teslim sorusundayken Ctrl+Enter emri açmaz', async () => {
    const istekler = sunucu();
    const form = await ac();
    fireEvent.change(within(form).getByLabelText('Teslim *'), { target: { value: '2020-01-01' } });
    fireEvent.click(olustur(form));
    const soru = await screen.findByRole('dialog', { name: 'Teslim tarihi geçmişte' });
    fireEvent.keyDown(within(soru).getByRole('button', { name: 'Yine de aç' }), { key: 'Enter', ctrlKey: true });
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(postlar(istekler, KOPYA)).toHaveLength(0);
  });
});

describe('yeni emir formunun Bölme bölümü', () => {
  it('kapalı gelir ve ne gideceği başlığında yazar; ürün değişince sıfırlanır', async () => {
    sunucu();
    const form = await ac();
    await within(form).findByRole('button', { name: 'Partilere böl' });
    expect([bolme(form).open, baslik(form)]).toEqual([false, 'Tek emir']);
    bolmeAcKapa(form, true);
    partileriYaz(form);
    bolmeAcKapa(form, false);
    expect([bolme(form).open, baslik(form)]).toEqual([false, '2 parti']);
    await aramaliSec(form, 'Ürün', 'MM-0013');
    await aramaliSec(form, 'Ürün', 'MM-0001');
    await waitFor(() => { expect(baslik(form)).toBe('Tek emir'); });
  });

  it('eksik bölmede istek gitmez; kapalı bölüm açılır ve nedeni orada yazar', async () => {
    const istekler = sunucu();
    const form = await ac();
    fireEvent.click(await within(form).findByRole('button', { name: 'Partilere böl' }));
    expect(bolme(form).open).toBe(false);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(bolme(form).open).toBe(true); });
    expect(within(bolme(form)).getAllByRole('alert').length).toBeGreaterThan(0);
    expect(postlar(istekler, KOPYA)).toHaveLength(0);
  });

  it('partiler emrin adedini tamamlayana kadar özette eksiktir; adet yokken ne eksik denir ne tik konur', async () => {
    sunucu();
    const form = await ac();
    await within(form).findByRole('button', { name: 'Partilere böl' });
    const satir = () => {
      const s = [...form.querySelectorAll('.tc-ozf-ozet [data-durum]')].find((x) => x.textContent?.startsWith('Bölme'));
      return [s?.getAttribute('data-durum'), olustur(form).textContent];
    };
    expect(satir()).toEqual(['varsayilan', 'Emri oluştur']);
    fireEvent.click(within(form).getByRole('button', { name: 'Partilere böl' }));
    expect(satir()).toEqual(['eksik', 'Emri oluştur (1 eksik)']);
    fireEvent.change(within(form).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '40' } });
    fireEvent.change(within(form).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '50' } });
    expect(satir()).toEqual(['eksik', 'Emri oluştur (1 eksik)']);
    fireEvent.change(within(form).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '60' } });
    expect(satir()).toEqual(['tamam', 'Emri oluştur']);
    fireEvent.change(miktar(form), { target: { value: '' } });
    expect(satir()).toEqual(['varsayilan', 'Emri oluştur (1 eksik)']);
  });

  it('önce yazılmış partiler çok katmanlı işaretlenince dağıtılmaz', async () => {
    const istekler = sunucu({ katmanli: true });
    const kapat = vi.fn();
    const form = await ac('11', kapat, null);
    fireEvent.change(miktar(form), { target: { value: '100' } });
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    if (kutu.checked) fireEvent.click(kutu);
    partileriYaz(form);
    expect(baslik(form)).toBe('2 parti');
    fireEvent.click(kutu);
    expect([baslik(form), olustur(form).textContent]).toEqual(['Çok katmanlı', 'Emri oluştur']);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect([postlar(istekler, KOPYA).length, postlar(istekler, DAGIT).length]).toEqual([1, 0]);
  });

  it('çok katmanlı üründe geç açılır, imleci almaz; kişi kapattıysa miktar değişince yeniden açılmaz ama gövde değişir', async () => {
    const onizleme = bekleten(() => json(200, onizlemeOrnegi()));
    const istekler = sunucu({ uclar: { 'GET /rota/revizyonlar/71/patlatma-onizleme': onizleme.uc } });
    const form = await ac('11', undefined, null);
    await within(form).findByRole('button', { name: 'Partilere böl' });
    miktar(form).focus();
    fireEvent.change(miktar(form), { target: { value: '1' } });
    expect(bolme(form).open).toBe(false);
    await onizleme.birak();
    await waitFor(() => { expect(bolme(form).open).toBe(true); });
    expect([document.activeElement, miktar(form).value]).toEqual([miktar(form), '1']);
    const kutu = () => within(form).getByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    expect(kutu().checked).toBe(false);
    bolmeAcKapa(form, false);
    fireEvent.change(miktar(form), { target: { value: '100000' } });
    fireEvent.blur(miktar(form));
    // Stok yetmeyince kutu kapalı bölümde de kendiliğinden işaretlenir; başlık bunu söyler.
    await waitFor(() => { expect(kutu().checked).toBe(true); });
    expect([bolme(form).open, baslik(form)]).toEqual([false, 'Çok katmanlı']);
    fireEvent.click(olustur(form));
    await waitFor(() => { expect(postlar(istekler, KOPYA)[0]?.govde).toMatchObject({ adet: 100000, cokKatmanli: true }); });
  });
});

const proje = (id: number, satirlar: number, firmaAd: string | null = null) => ({
  id, kod: `ORN-${String(id)}`, ad: `Örnek ${String(id)}`, firmaAd,
  satirlar: Array.from({ length: satirlar }, (_, i) => ({ id: id * 10 + i, siparisNo: 'ORN-SS-1', satirNo: i + 1, adet: '5', acikEmirAdedi: '0', termin: null, partiler: [] })),
});

describe('yeni emir formunun proje kutusu', () => {
  it('siparişi olan projeler önce gelir, gruptaki sıra korunur; siparişi olmayan bunu her satırda yazmaz', () => {
    const projeler = [proje(1, 0, 'ORN Firma'), proje(2, 2), proje(3, 0), proje(4, 1, 'ORN Firma')] as never;
    expect(projeSecenekleri(projeler)).toEqual([
      { deger: '2', baslik: 'ORN-2 · Örnek 2', alt: '2 sipariş satırı' },
      { deger: '4', baslik: 'ORN-4 · Örnek 4', alt: '1 sipariş satırı · ORN Firma' },
      { deger: '1', baslik: 'ORN-1 · Örnek 1', alt: 'ORN Firma' },
      { deger: '3', baslik: 'ORN-3 · Örnek 3' },
    ]);
  });

  it('seçenekler okunurken kapalıdır ve bunu yazar; gelince seçilmemiş ve Enter durağıdır', async () => {
    const acilis = bekleten(() => json(200, { ...PROJESIZ, projeZorunlu: true, projeler: [proje(1, 0), proje(2, 1)] }));
    sunucu({ uclar: { 'GET /adimli-emirler/acilis-secenekleri': acilis.uc } });
    yeniEmirAc();
    const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    const kutu = await within(form).findByRole('button', { name: 'Proje' }) as HTMLButtonElement;
    expect([kutu.textContent, kutu.disabled, kutu.dataset.durak]).toEqual(['Projeler okunuyor', true, undefined]);
    expect(olustur(form).textContent).toBe('Emri oluştur');
    await acilis.birak();
    await waitFor(() => { expect([kutu.textContent, kutu.disabled, kutu.dataset.durak]).toEqual(['Proje seçin', false, 'bos']); });
    expect(olustur(form).textContent).toBe('Emri oluştur (1 eksik)');
    await aramaliSec(form, 'Proje', 'ORN-2');
    expect([kutu.textContent, kutu.dataset.durak]).toEqual(['ORN-2 · Örnek 2', 'dolu']);
    expect((within(form).getByRole('button', { name: 'Ürün' })).dataset.durak).toBe('dolu');
  });

  it('tür değişince kutunun hatası da silinir', async () => {
    sunucu({ acilis: { ...PROJESIZ, projeZorunlu: true, projeler: [proje(1, 0), proje(2, 1)] } });
    yeniEmirAc();
    const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    const kutu = await within(form).findByRole('button', { name: 'Proje' });
    await waitFor(() => { expect(kutu.textContent).toBe('Proje seçin'); });
    fireEvent.click(olustur(form));
    expect(await within(form).findByText('Proje seçin.')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Emir türü', { selector: 'select' }), { target: { value: 'numune' } });
    await waitFor(() => { expect(within(form).queryByText('Proje seçin.')).toBeNull(); });
  });
});
