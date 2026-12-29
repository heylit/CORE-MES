import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AracSecimiCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoGonderimBilgisi, IsKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bugun } from '../sevkiyat/disari.ts';
import { useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { useIslem } from './ortak.tsx';
import { DEPOCU, ac, acEkran, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5416: aracı depodan onaylayarak gönderme. Veriler uydurmadır.
const ONAYLAYAN = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.plan-yaz' as const, 'sevkiyat.onayla' as const] };
const ARACLA = 'POST /stok/depo-gonderim/aracla';
type Arac = AracSecimiCevabi['araclar'][number];
const arac = (id: number, ek: Partial<Arac> = {}): Arac => ({
  id, ad: `ORN Araç ${String(id)}`, plaka: null, durum: 'bos', engel: null, yeniSefer: false, soforKisiId: null, cikisSaati: null, sonSoforKisiId: null, yukler: [], ...ek,
});
const yuk = (isId: number, ek: Partial<Arac['yukler'][number]> = {}): Arac['yukler'][number] => ({ isId, ad: `ORN Parça ${String(isId)}`, firmaAd: 'ORN Alıcı', adet: '4', birim: null, hazir: true, onayiDurdurur: false, cikti: false, ...ek });
const secimi = (araclar: Arac[], ek: Partial<AracSecimiCevabi> = {}): AracSecimiCevabi => ({
  tarih: bugun(), surum: 3, engel: null, soforler: [{ id: 7, ad: 'ORN Şoför A', yok: false }, { id: 8, ad: 'ORN Şoför B', yok: true }], araclar, ...ek,
});
const ARACLAR = [
  arac(1, { plaka: 'ORN 01', sonSoforKisiId: 7 }), arac(2, { durum: 'onayli', soforKisiId: 7, cikisSaati: '09:30', yukler: [yuk(31, { cikti: true }), yuk(32, { hazir: false })] }),
  arac(3, { durum: 'taslak', yukler: [yuk(33, { hazir: false, onayiDurdurur: true })] }), arac(4, { durum: 'yolda', engel: 'Araç yolda.' }),
];
const secimYolu = `GET /sevkiyat/planlar/${bugun()}/arac-secimi`;
const BIZ = ornekGonderim({ tasima: 'biz' });
const G: FasonGonderimi = { birak: null, kalemId: 77, emir: 'ORN-UE-9-30', parca: 'ORN Flanş', firma: 'ORN Kaplama', adet: 15, adetSabit: false, erken: false };
// Düğmenin neden kapalı olduğu, neyi birlikte onayladığı ve ret, kaydırılan içerikte değil düğmelerle aynı sabit bölümdedir.
const altBilgi = (p: HTMLElement) => [...p.querySelectorAll('.tc-pencere-alt > .tc-stok-alt-bilgi')].map((x) => x.textContent).join(' | ') || null;
const kap = (p: HTMLElement) => ({
  kutu: (ad: string) => within(p).getByRole<HTMLSelectElement>('combobox', { name: ad }),
  sec: (ad: string, deger: string) => fireEvent.change(within(p).getByRole('combobox', { name: ad }), { target: { value: deger } }),
  dugme: (ad: string | RegExp) => within(p).getByRole<HTMLButtonElement>('button', { name: ad }),
});

function Ekran({ yuk: g }: { yuk: FasonGonderimi }) {
  const f = useFasonGonder();
  return <>{useIslem('sayfa.stok') && <button onClick={() => f.ac(g)}>Aç</button>}{f.pencere}</>;
}
async function tekAc(bilgi: DepoGonderimBilgisi = BIZ, { kisi = ONAYLAYAN, cevaplar = {}, yuk: g = G }: { kisi?: typeof DEPOCU; yuk?: FasonGonderimi; cevaplar?: Parameters<typeof sunucuKur>[1] } = {}) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/depo-gonderim': () => json(200, bilgi), 'POST /stok/depo-gonderim': () => json(200, { kalemId: 77, hareketIdler: [7] }), 'GET /sevkiyat/soforler': () => json(200, { soforler: [], sonSoforler: [] }),
    [secimYolu]: () => json(200, secimi(ARACLAR)), [ARACLA]: () => json(200, { kalemIdler: [77] }), ...cevaplar,
  });
  acEkran(<Ekran yuk={g} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
  const p = await screen.findByRole('dialog', { name: /önder|Sevk et/ });
  await within(p).findByRole('radio', { name: 'Bizim araç' });
  return { p, istekler, ...kap(p), yazilan: () => istekler.filter((i) => i.yontem === 'POST') };
}
const kapandi = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('5416 araçla gönderim: tek satır', () => {
  it('15: araç ve şoför seçilince "Aracı onayla ve gönder" birincildir; seçilmeden kapalı, plansız açık; son şoför önerilir, seçilmez', async () => {
    const x = await tekAc();
    await within(x.p).findByRole('combobox', { name: 'Araç' });
    expect([...x.kutu('Araç').options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'ORN Araç 1 · ORN 01 · boş', 'ORN Araç 2 · 2 iş, onaylı', 'ORN Araç 3 · 1 iş, onay bekliyor', 'ORN Araç 4 · yolda']);
    expect([x.dugme('Aracı onayla ve gönder').disabled, x.dugme('Plansız gönder').disabled]).toEqual([true, false]);
    x.sec('Araç', '1');
    expect(x.kutu('Şoför').value).toBe('');
    expect(x.p.textContent).toContain('Son şoför: ORN Şoför A');
    expect([...x.kutu('Şoför').options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'ORN Şoför A', 'ORN Şoför B (o gün yok)']);
    expect(x.dugme('Aracı onayla ve gönder').disabled).toBe(true);
    x.sec('Şoför', '7');
    expect([x.dugme('Aracı onayla ve gönder').className.includes('birincil'), x.dugme('Plansız gönder').className.includes('birincil')]).toEqual([true, false]);
    fireEvent.click(x.dugme('Aracı onayla ve gönder'));
    await kapandi();
    expect(x.yazilan().map((i) => [i.yol, i.govde])).toEqual([['/stok/depo-gonderim/aracla', {
      tarih: bugun(), aracId: 1, soforKisiId: 7, cikisSaati: null, surum: 3, yeniSefer: false, satirlar: [{ kalemId: 77, gorulenIsId: null, adet: 15 }],
    }]]);
    expect(await screen.findByText(/15 adet fasona gönderildi · ORN Kaplama · ORN Araç 1/)).toBeTruthy();
  });

  it('16, 40: araçtaki öteki işler hazır olup olmadığıyla görünür; onaylı aracın onayı yenilenir; hazır olmayan ürün ve yoldaki araç nedeniyle durdurur', async () => {
    const x = await tekAc();
    await within(x.p).findByRole('combobox', { name: 'Araç' });
    x.sec('Araç', '2');
    expect(x.kutu('Şoför').value).toBe('7');
    const liste = within(x.p).getByRole('list', { name: 'Araçtaki öteki işler' });
    expect(within(liste).getAllByRole('listitem').map((l) => l.textContent)).toEqual([expect.stringMatching(/ORN Parça 32.*Hazır değil/), expect.stringMatching(/ORN Parça 31.*Yüklendi/)]);
    expect(altBilgi(x.p)).toBe('ORN Araç 2: araçta 2 iş daha var; onayı yenilenir, onların durumu değişmez.');
    expect(x.dugme('Aracı onayla ve gönder').disabled).toBe(false);
    x.sec('Araç', '3');
    x.sec('Şoför', '7');
    expect(altBilgi(x.p)).toContain('ORN Parça 33 hazır değil; araçtan alınmadan araç onaylanmaz.');
    expect([x.dugme('Aracı onayla ve gönder').disabled, x.dugme('Plansız gönder').disabled]).toEqual([true, false]);
    x.sec('Araç', '4');
    expect(altBilgi(x.p)).toBe('Araç yolda.');
    expect(x.dugme('Aracı onayla ve gönder').disabled).toBe(true);
  });

  it('38: araç onaylanamazsa pencere, araç, şoför ve adet kalır, neden yazar; seçim değişince neden kalkar', async () => {
    const x = await tekAc(BIZ, { cevaplar: { [ARACLA]: () => json(409, { kod: 'CAKISMA', mesaj: 'Araç onaylanmadı.', ayrinti: { satirlar: [], arac: 'ORN şoför başka araçta.' } }) } });
    await within(x.p).findByRole('combobox', { name: 'Araç' });
    x.sec('Araç', '1');
    x.sec('Şoför', '7');
    fireEvent.click(x.dugme('Aracı onayla ve gönder'));
    await waitFor(() => expect(altBilgi(x.p)).toBe('Araç onaylanmadı: ORN şoför başka araçta.'));
    // Kalıcı bildirim 768'de düğmeyi örter; neden pencerededir.
    expect(document.querySelector('.tc-bildirim')).toBeNull();
    expect([x.kutu('Araç').value, x.kutu('Şoför').value]).toEqual(['1', '7']);
    x.sec('Şoför', '');
    expect(within(x.p).queryByText(/Araç onaylanmadı:/)).toBeNull();
  });

  it('18: onaylama yetkisi olmayan aracı onaylayamaz, plansız gönderir; onaylı araçtaki yük planıyla gider', async () => {
    const x = await tekAc(BIZ, { kisi: { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.plan-yaz' as const] } });
    expect(within(x.p).queryByRole('button', { name: 'Aracı onayla ve gönder' })).toBeNull();
    expect(x.dugme('Plansız gönder').disabled).toBe(false);
    expect(x.istekler.some((i) => i.yol.includes('arac-secimi'))).toBe(false);
    cleanup();
    const y = await tekAc({ ...BIZ, is: { id: 5, tarih: bugun(), belgeNo: null, arac: { id: 2, ad: 'ORN Araç 2', plaka: null }, sofor: { id: 7, ad: 'ORN Şoför A' }, onayli: true, firmaEngeli: null, bizdeKalir: true } });
    expect(within(y.p).queryByRole('button', { name: 'Aracı onayla ve gönder' })).toBeNull();
    expect(y.dugme('Gönder').disabled).toBe(false);
  });

  it('38: retten sonra yenilenen araç kapalıysa düğmenin nedeni reddin altında yazar', async () => {
    let kapali = false;
    const x = await tekAc(BIZ, { cevaplar: {
      [secimYolu]: () => json(200, secimi([arac(1, kapali ? { engel: 'ORN Araç 1 serviste.' } : {})])),
      [ARACLA]: () => { kapali = true; return json(409, { kod: 'CAKISMA', mesaj: 'ORN plan değişti.' }); },
    } });
    await within(x.p).findByRole('combobox', { name: 'Araç' });
    x.sec('Araç', '1');
    x.sec('Şoför', '7');
    fireEvent.click(x.dugme('Aracı onayla ve gönder'));
    await waitFor(() => expect(altBilgi(x.p)).toBe('ORN plan değişti. | ORN Araç 1 serviste.'));
    expect(x.dugme('Aracı onayla ve gönder').disabled).toBe(true);
  });

  it('39: tek satır reddedilirse nedeni ya da genel hata düğmelerin üstünde yazar; işe alınmış sipariş kaleminde azaltılan adedin kalanı söylenir', async () => {
    let n = 0;
    const x = await tekAc(BIZ, { cevaplar: { [ARACLA]: () => { n += 1; return n === 1 ? json(409, { kod: 'CAKISMA', mesaj: '1 satır gönderilemiyor; hiçbiri yazılmadı.', ayrinti: { satirlar: [{ sira: 0, neden: 'ORN stok yetmiyor.' }], arac: null } }) : json(409, { kod: 'CAKISMA', mesaj: 'ORN plan değişti.' }); } } });
    await within(x.p).findByRole('combobox', { name: 'Araç' });
    x.sec('Araç', '1');
    x.sec('Şoför', '7');
    for (const neden of ['Gönderilmedi: ORN stok yetmiyor.', 'ORN plan değişti.']) {
      await waitFor(() => expect(x.dugme('Aracı onayla ve gönder').disabled).toBe(false));
      fireEvent.click(x.dugme('Aracı onayla ve gönder'));
      await waitFor(() => expect(altBilgi(x.p)).toBe(neden));
    }
    expect(x.p.textContent).not.toContain('araca bağlı kalmaz');
    // Ret eski adedindir; adet değişince kalkar.
    fireEvent.change(within(x.p).getByRole('textbox', { name: /^Gidecek/ }), { target: { value: '3' } });
    expect(altBilgi(x.p)).toBeNull();
    cleanup();
    const is = { id: 5, tarih: bugun(), belgeNo: null, arac: null, sofor: null, onayli: false, firmaEngeli: null, bizdeKalir: true };
    const y = await tekAc({ ...BIZ, is }, { yuk: { ...G, siparisKalemi: true } });
    fireEvent.change(within(y.p).getByRole('textbox', { name: /^Gidecek/ }), { target: { value: '12' } });
    expect(y.p.textContent).toContain('Kalan 3 adet araca bağlı kalmaz; yeniden sevkiyata bırakılınca gider.');
  });

  it('araçlar okunamazsa neden yazar, plansız gönderim açık kalır', async () => {
    const x = await tekAc(BIZ, { cevaplar: { [secimYolu]: () => json(500, { kod: 'SUNUCU', mesaj: 'ORN okunamadı' }) } });
    expect(await within(x.p).findByRole('alert')).toBeTruthy();
    expect([x.dugme('Aracı onayla ve gönder').disabled, x.dugme('Plansız gönder').disabled]).toEqual([true, false]);
  });
});

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const gider = (id: number) => isSatiri({ anahtar: `fason:${String(id)}`, tur: 'fason', no: `ORN-SA-${String(id)}`, malzeme: `ORN Parça ${String(id)}`, miktar: '3', birim: 'adet', nereye: 'ORN Kaplama', durum: 'Gidecek',
  eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }], birak: `fason:${String(id)}`, emir: { id, no: `ORN-UE-${String(id)}`, urun: null, opNo: 30 } });
const KABUL = isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] });
async function listeAc(kisi: typeof DEPOCU, satirlar = [gider(1), gider(2), gider(3), KABUL], cevaplar: Parameters<typeof sunucuKur>[1] = {}) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/isler': () => json(200, islerCevabi(satirlar)), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/depo-gonderim': () => json(200, BIZ),
    [secimYolu]: () => json(200, secimi(ARACLAR)), [ARACLA]: () => json(200, { kalemIdler: [1, 2] }), ...cevaplar,
  });
  ac('/stok');
  await screen.findByText(satirlar[0]!.no);
  return { istekler, isaretle: (no: string) => fireEvent.click(within(screen.getByText(no).closest('tr')!).getByRole('checkbox')) };
}
const topluAc = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Araçla gönder' }));
  return screen.findByRole('dialog', { name: /Araçla gönder/ });
};

describe('5416 araçla gönderim: seçilen satırlar', () => {
  it('17: işaretlenen satırlar aracı ve şoförü bir kez seçerek tek istekte gider; gönderilecek işi olmayan satır seçilmez', async () => {
    const x = await listeAc(ONAYLAYAN);
    x.isaretle('ORN-SA-1');
    x.isaretle('ORN-SA-2');
    x.isaretle('SA-000007');
    expect(screen.getByText('2 seçili')).toBeTruthy();
    const p = await topluAc(), k = kap(p);
    fireEvent.change(within(p).getByRole('textbox', { name: /ORN Parça 2 .*miktarı/ }), { target: { value: '2' } });
    await within(p).findByRole('combobox', { name: 'Araç' });
    k.sec('Araç', '1');
    k.sec('Şoför', '7');
    await waitFor(() => expect(k.dugme('Aracı onayla ve gönder').disabled).toBe(false));
    fireEvent.click(k.dugme('Aracı onayla ve gönder'));
    await kapandi();
    expect(x.istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{
      tarih: bugun(), aracId: 1, soforKisiId: 7, cikisSaati: null, surum: 3, yeniSefer: false, satirlar: [{ birak: 'fason:1', gorulenIsId: null, adet: 3 }, { birak: 'fason:2', gorulenIsId: null, adet: 2 }],
    }]);
  });

  it('39: gönderilemeyen satır nedenini yanında yazar; çıkarılınca kalanlar aynı araç, şoför ve adetle gider', async () => {
    let n = 0;
    const x = await listeAc(ONAYLAYAN, undefined, { [ARACLA]: () => { n += 1; return n === 1 ? json(409, { kod: 'CAKISMA', mesaj: '1 satır gönderilemedi.', ayrinti: { satirlar: [{ sira: 1, neden: 'ORN stok yetmiyor.' }], arac: null } }) : json(200, { kalemIdler: [1, 3] }); } });
    for (const no of ['ORN-SA-1', 'ORN-SA-2', 'ORN-SA-3']) x.isaretle(no);
    const p = await topluAc(), k = kap(p);
    await within(p).findByRole('combobox', { name: 'Araç' });
    k.sec('Araç', '1');
    k.sec('Şoför', '7');
    fireEvent.change(within(p).getByRole('textbox', { name: /ORN Parça 3 .*miktarı/ }), { target: { value: '1' } });
    await waitFor(() => expect(k.dugme('Aracı onayla ve gönder').disabled).toBe(false));
    fireEvent.click(k.dugme('Aracı onayla ve gönder'));
    const neden = await within(p).findByText('ORN stok yetmiyor.');
    expect(neden.closest('li')!.textContent).toContain('ORN Parça 2');
    fireEvent.click(k.dugme('Gönderilemeyen 1 satırı çıkar'));
    expect(within(p).queryByText('ORN stok yetmiyor.')).toBeNull();
    await waitFor(() => expect(k.dugme('Aracı onayla ve gönder').disabled).toBe(false));
    fireEvent.click(k.dugme('Aracı onayla ve gönder'));
    await kapandi();
    expect(x.istekler.filter((i) => i.yontem === 'POST').at(-1)!.govde).toMatchObject({ aracId: 1, soforKisiId: 7, satirlar: [{ birak: 'fason:1', adet: 3 }, { birak: 'fason:3', adet: 1 }] });
  });

  it('yetkisi eksik kişide seçim yoktur; yirmiden çok satırda pencere açılmaz, nedeni yazar', async () => {
    await listeAc({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.plan-yaz' as const] });
    expect(within(screen.getByRole('table', { name: 'Bekleyen depo işleri' })).queryByRole('checkbox')).toBeNull();
    cleanup();
    await listeAc(ONAYLAYAN, Array.from({ length: 21 }, (_, i) => gider(i + 1)));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Araçla gönder' }));
    expect(await screen.findByText('Bir seferde en çok 20 satır gönderilir; 21 satır seçili.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
