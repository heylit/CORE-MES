import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import type { CikisOnerisiCevabi, KaliteDurumu, LotBekleyenKartlarCevabi, MalzemeIstegi, TeslimKutusuCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import { izli } from './takip-ornek.ts';
import { DEPOCU, OKUYUCU, ac, json, ornekTeslim, sunucuKur } from './test-ortak.tsx';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { basilanTeslimleriSifirla } from './teslim-etiketi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); basilanTeslimleriSifirla(); });

const ISTEK: MalzemeIstegi = {
  id: 31, no: 'MI-000031', kaynakKimligi: 'k', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '3.000', karsilanan: null, istasyonId: 4, istasyonAd: 'Torna 1',
  uretimEmriId: null, aciklama: null, durum: 'stok_yok', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'Deneme Operatör', kapatanKisiAd: null, surum: 2,
  toplamaId: null, toplamaNo: null,
};
const KISIYE: MalzemeIstegi = { ...ISTEK, id: 32, no: 'MI-000032', istasyonId: null, istasyonAd: null, durum: 'acik' };
const LISTEDE: MalzemeIstegi = { ...ISTEK, id: 33, no: 'MI-000033', durum: 'hazirlaniyor', toplamaId: 3, toplamaNo: 'TL-000003' };
const liste = (satirlar: MalzemeIstegi[]) => ({ satirlar: satirlar.map((i) => izli(i)), toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });
const BOS_LISTELER = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 20 };
const KUTU: TeslimKutusuCevabi = { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [{ id: 4, kod: 'T1', ad: 'Torna 1' }], depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null };
const KABUL_ARA = () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'KABUL', ad: 'Mal kabul', satirSayisi: 2 }] });

async function konumSec(kap: HTMLElement, etiket: string, yaz: string, secenek: string) {
  fireEvent.change(within(kap).getByRole('combobox', { name: new RegExp(etiket) }), { target: { value: yaz } });
  fireEvent.click(await within(await within(kap).findByRole('listbox', { name: `${etiket} için bulunanlar` })).findByRole('option', { name: new RegExp(secenek) }));
}

// 3187 a: istasyona giden istek önce teslim penceresinde açılır; bu testler bugünkü (elle konum seçilen) pencereyi dener.
// 4470 D8b: istekler Depo işleri'nin "Malzeme istekleri" penceresidir; teslim penceresi onun üstünde açılır.
const icPencere = (): Promise<HTMLElement> => waitFor(() => {
  const dis = screen.getByRole('dialog', { name: 'Malzeme istekleri' });
  const ic = screen.getAllByRole('dialog').filter((d) => d !== dis);
  expect(ic).toHaveLength(1);
  return ic[0]!;
});
async function elleAc(): Promise<HTMLElement> {
  const ilk = await icPencere();
  const elle = within(ilk).queryByRole('button', { name: 'Konumu elle seç' });
  if (elle === null) return ilk;
  fireEvent.click(elle);
  return icPencere();
}

describe('Hazırlık: malzeme istekleri', () => {
  it('izi gelmeyen istek (kişinin görüşü dışında) isteğin kendi alanlarıyla çizilir, ayrıntısı açılır', async () => {
    const izsiz: MalzemeIstegi = { ...ISTEK, id: 40, no: 'MI-000040', malzemeAd: 'ORN izsiz', durum: 'acik', istasyonId: null, istasyonAd: null };
    sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, { ...liste([]), satirlar: [izsiz, { ...izsiz, id: 41, no: 'MI-000041', malzemeAd: 'ORN yolda', yoldaTeslim: { id: 7, no: 'TS-000007' } }, izli(ISTEK)], toplam: 3 }),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    });
    ac('/stok/hazirlik');
    const satir = (await screen.findByText('ORN izsiz')).closest('tr')!;
    expect(satir.textContent).toContain('Depo hazırlayacak');
    expect(satir.textContent).toContain('Deneme Operatör (kişiye)');
    expect(screen.getByText('ORN yolda').closest('tr')!.textContent).toContain('Yolda, Deneme Operatör alacak');
    fireEvent.click(within(satir).getByRole('button', { name: 'MI-000040: ayrıntı ve diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Ayrıntıyı gör' }));
    expect(await screen.findByRole('dialog', { name: 'ORN izsiz ayrıntısı' })).toBeTruthy();
  });

  it('istasyona giden istek konum aranarak teslim edilir', async () => {
    const yerdeki: YerdekiStokCevabi = { satirlar: [
      { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' },
      { malzemeId: 902, kod: 'HM-2', ad: 'Başka', partiId: null, partiEtiketi: null, statuId: null, miktar: '1' },
    ] };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK, KISIYE])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, yerdeki),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    });
    ac('/stok/hazirlik');
    const satir = (await screen.findByText('MI-000031')).closest('tr')!;
    expect(within(satir).getByText('Stokta yok')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ });
    expect(within(parti).queryAllByRole('option')).toHaveLength(2);
    fireEvent.change(parti, { target: { value: '8:-' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 901, miktar: '3', partiId: 8, statuId: null, kaynak: { konumId: 5 }, hedef: { istasyonId: 4 }, istekId: 31,
    }));
  });

  it('telefonda istek karttır: başlıkta seçim ve malzeme; miktar, nerede olduğu, iş, isteyen ve Teslim et yana kaydırmadan görünür', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK, LISTEDE])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    });
    ac('/stok/hazirlik');
    const kart = (await screen.findByText('MI-000031')).closest('tr')!;
    expect(kart.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    const gorunur = (b: string) => kart.querySelector(`td[data-baslik="${b}"]:not([data-kart-gizli])`);
    expect(within(gorunur('İstek, malzeme') as HTMLElement).getByRole('checkbox', { name: 'MI-000031 seç' })).toBeTruthy();
    expect(gorunur('İstek, malzeme')?.textContent).toBe('Deneme sacMI-000031');
    expect(gorunur('Miktar')?.textContent).toBe('3 adet');
    expect(gorunur('Şimdi')?.querySelector('small')?.textContent).toBe('Stokta yok, gelmesi bekleniyor');
    expect(gorunur('İş, nereye')?.textContent).toContain('→ Torna 1');
    expect(gorunur('Açılış')).toBeNull();
    expect(within(kart).getAllByRole('button', { name: 'MI-000031: teslim et' })).toHaveLength(1);
    const listede = screen.getByText('MI-000033').closest('tr')!;
    expect(within(listede).queryByRole('checkbox')).toBeNull();
    expect(within(listede).queryByRole('button', { name: /teslim et/ })).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'MI-000031: teslim et' }));
    expect(await icPencere()).toBeTruthy();
  });

  it('Akış A provası D1: yolda teslimi olan istek "Yolda" görünür, yeniden teslim edilemez', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([{ ...KISIYE, istasyonId: 4, istasyonAd: 'Torna 1', yoldaTeslim: { id: 7, no: 'TS-000007' } }, ISTEK])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    });
    ac('/stok/hazirlik');
    const yolda = (await screen.findByText('MI-000032')).closest('tr')!;
    expect(within(yolda).getByText('ORN Depocu getiriyor')).toBeTruthy();
    expect(within(yolda).queryByRole('button', { name: /teslim et/ })).toBeNull();
    expect(within(screen.getByText('MI-000031').closest('tr')!).getByRole('button', { name: 'MI-000031: teslim et' })).toBeTruthy();
  });

  it('4746: bir kısmı yolda olan istek kalanıyla teslim edilir, listeye alınmaz', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([{ ...ISTEK, durum: 'acik' as const, miktar: '100', yoldaTeslim: { id: 7, no: 'TS-000007' }, yoldaKismi: { yolda: '30', kalan: '70' } }])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    });
    ac('/stok/hazirlik');
    const satir = (await screen.findByText('MI-000031')).closest('tr')!;
    expect(within(satir).getByText('Depo 70 adet hazırlayacak')).toBeTruthy();
    expect(within(satir).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    expect((within(pencere).getByRole('textbox', { name: /Gönderilen miktar/ }) as HTMLInputElement).value).toBe('70');
  });

  it('çıkış önerisi konumu kendiliğinden seçer; tek parti satırı seçili gelir ve eksiksiz teslim gider', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/malzemeler/901/cikis-onerisi': () => json(200, { veriYetersiz: false, yeterli: true, mevcut: '83', oneriler: [
        { bakiyeId: 2, konumId: 5, konumKod: 'KABUL', partiId: 8, partiEtiketi: 'TP-8', miktar: '3' },
      ] } satisfies CikisOnerisiCevabi),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' }] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    });
    ac('/stok/hazirlik');
    fireEvent.click(within((await screen.findByText('MI-000031')).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /Hangi konumdan/ }) as HTMLInputElement).value).toBe('KABUL'));
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement).value).toBe('8:-'));
    expect(istekler.some((i) => i.yol === '/stok/malzemeler/901/cikis-onerisi?miktar=3.000')).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ partiId: 8, kaynak: { konumId: 5 }, istekId: 31 }));
  });

  it('birden çok konumda en eski girişli konum önerilir; birden çok parti satırında seçim boş kalır ve eksik seçim alan hatası verir', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/malzemeler/901/cikis-onerisi': () => json(200, { veriYetersiz: false, yeterli: true, mevcut: '83', oneriler: [
        { bakiyeId: 9, konumId: 7, konumKod: 'KS-01-1-1', partiId: 8, partiEtiketi: 'TP-8', miktar: '2' },
        { bakiyeId: 2, konumId: 5, konumKod: 'KABUL', partiId: 9, partiEtiketi: 'TP-9', miktar: '1' },
      ] } satisfies CikisOnerisiCevabi),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' },
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 9, partiEtiketi: 'TP-9', statuId: null, miktar: '5' },
      ] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    });
    ac('/stok/hazirlik');
    fireEvent.click(within((await screen.findByText('MI-000031')).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /Hangi konumdan/ }) as HTMLInputElement).value).toBe('KS-01-1-1'));
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ });
    expect((parti as HTMLSelectElement).value).toBe('');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et (1 eksik)' }));
    expect((await within(pencere).findAllByRole('alert')).map((a) => a.textContent)).toContain('Parti ve statüyü seçin.');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('parti seçimi kimlikle tutulur: liste yeniden gelip sırası değişse de seçilen parti gönderilir', async () => {
    const tp8 = { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' };
    const tp9 = { ...tp8, partiId: 9, partiEtiketi: 'TP-9' };
    let cagri = 0;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: cagri++ === 0 ? [tp8, tp9] : [tp9, tp8] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    });
    ac('/stok/hazirlik');
    fireEvent.click(within((await screen.findByText('MI-000031')).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement;
    fireEvent.change(parti, { target: { value: within(parti).getByRole('option', { name: /TP-9/ }).getAttribute('value') } });
    const once = cagri;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(cagri).toBeGreaterThan(once));
    await waitFor(() => expect(parti.selectedOptions[0]?.textContent).toMatch(/TP-9/));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ partiId: 9, kaynak: { konumId: 5 }, istekId: 31 }));
    focusManager.setFocused(undefined);
  });

  // 4845: aynı lotun kaliteleri ayrı satırdır.
  const lotSatiri = (kaliteDurumu: KaliteDurumu, miktar: string): YerdekiStokCevabi['satirlar'][number] => ({ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, kaliteDurumu, miktar });
  async function lotluPencere(istek: MalzemeIstegi, yerdeki: () => YerdekiStokCevabi['satirlar']) {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([istek])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: yerdeki() }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
      'POST /stok/malzeme-istekleri/32/teslim-et': () => json(200, {}),
    });
    ac('/stok/hazirlik');
    fireEvent.click(within((await screen.findByText(istek.no)).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    return { istekler, pencere };
  }
  const secenekler = (p: HTMLSelectElement) => [...p.options].slice(1).map((x) => x.textContent);
  const verilemeyen = (p: HTMLElement) => within(within(p).getByRole('list', { name: 'Verilemeyen parça' })).getAllByRole('listitem').map((x) => x.textContent);
  const gonderilen = (l: { yontem: string; govde: unknown }[]) => l.find((i) => i.yontem === 'POST')?.govde;

  it('4845: aynı lotun serbest ve şartlı satırı ayrı seçilir; şartlı kendi kalitesiyle, serbest bugünkü gövdeyle gider', async () => {
    for (const [sec, kalite] of [[/Şartlı/, 'sartli'], [/^5 · .*TP-8$/, undefined]] as const) {
      const { istekler, pencere } = await lotluPencere(ISTEK, () => [lotSatiri('serbest', '5'), lotSatiri('sartli', '2')]);
      const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement;
      expect(parti.value).toBe('');
      expect(secenekler(parti)).toEqual([expect.stringMatching(/^5 · .*TP-8$/), '2 · TP-8 · Şartlı']);
      expect(within(pencere).queryByRole('list', { name: 'Verilemeyen parça' })).toBeNull();
      fireEvent.change(parti, { target: { value: within(parti).getByRole('option', { name: sec }).getAttribute('value') } });
      expect(parti.selectedOptions[0]?.textContent).toMatch(sec);
      fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
      await waitFor(() => expect(gonderilen(istekler)).toMatchObject({ partiId: 8, statuId: null, miktar: '3', kaynak: { konumId: 5 } }));
      expect((gonderilen(istekler) as { kaliteDurumu?: string }).kaliteDurumu).toBe(kalite);
      cleanup();
      vi.unstubAllGlobals();
    }
  });
  it('4845: karar bekleyen ve red satır seçenek değildir, nedeniyle altta durur; serbest satır tek kalınca kendiliğinden seçilir', async () => {
    const { istekler, pencere } = await lotluPencere(ISTEK, () => [lotSatiri('serbest', '5'), lotSatiri('karar_bekliyor', '3'), lotSatiri('red', '1')]);
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement;
    await waitFor(() => expect(parti.value).toBe('8:-'));
    expect(secenekler(parti)).toEqual([expect.stringMatching(/^5 · /)]);
    expect(verilemeyen(pencere)).toEqual(['3 · TP-8 Karar bekliyorKarar verilince teslim edilir.', '1 · TP-8 RedTeslim edilmez.']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(gonderilen(istekler)).toMatchObject({ partiId: 8 }));
    expect(gonderilen(istekler)).not.toHaveProperty('kaliteDurumu');
  });
  it('4845: konumda yalnız karar bekleyen varsa hiçbir satır seçilmez, nedeni yazar, teslim gitmez', async () => {
    const { istekler, pencere } = await lotluPencere(ISTEK, () => [lotSatiri('karar_bekliyor', '3')]);
    expect(await within(pencere).findByText('Bu konumda verilebilir malzeme yok')).toBeTruthy();
    expect(within(pencere).queryByRole('combobox', { name: /Parti ve statü/ })).toBeNull();
    expect(verilemeyen(pencere)).toHaveLength(1);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et (1 eksik)' }));
    await new Promise((r) => { setTimeout(r, 30); });
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });
  it('4845: liste yenilenince seçili satırın kalitesi değiştiyse seçim düşer, eski kaliteyle gönderilmez', async () => {
    let satirlar = [lotSatiri('serbest', '5'), lotSatiri('sartli', '2')];
    const { istekler, pencere } = await lotluPencere(ISTEK, () => satirlar);
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement;
    fireEvent.change(parti, { target: { value: within(parti).getByRole('option', { name: /Şartlı/ }).getAttribute('value') } });
    satirlar = [lotSatiri('serbest', '5'), { ...lotSatiri('serbest', '1'), partiId: 9, partiEtiketi: 'TP-9' }, lotSatiri('red', '2')];
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(verilemeyen(pencere)).toHaveLength(1));
    expect((within(pencere).getByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement).value).toBe('');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et (1 eksik)' }));
    expect((await within(pencere).findAllByRole('alert')).map((a) => a.textContent)).toContain('Parti ve statüyü seçin.');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    focusManager.setFocused(undefined);
  });
  it('4845: kişiye teslimde yalnız serbest satır seçilir; şartlı satır nedeniyle altta durur', async () => {
    const { istekler, pencere } = await lotluPencere(KISIYE, () => [lotSatiri('sartli', '2'), lotSatiri('serbest', '5')]);
    const parti = await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement;
    await waitFor(() => expect(parti.value).toBe('8:-'));
    expect(verilemeyen(pencere)).toEqual(['2 · TP-8 ŞartlıKişiye verilmez; istasyona teslim edilir.']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim edildi' }));
    await waitFor(() => expect(gonderilen(istekler)).toMatchObject({ kaynakKonumId: 5, partiId: 8, statuId: null }));
  });

  it('istasyonsuz istek seçilen konumdan kişinin istasyonuna taşınarak kapanır; istasyon seçilmezse sunucu bulur', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([KISIYE])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' }] }),
      'POST /stok/malzeme-istekleri/32/teslim-et': () => json(200, {}),
    });
    ac('/stok/hazirlik');
    const satir = (await screen.findByText('MI-000032')).closest('tr')!;
    expect(within(satir).getByText(/kişiye/)).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    const dugme = within(pencere).getByRole('button', { name: 'Teslim edildi (1 eksik)' });
    fireEvent.click(dugme);
    expect((await within(pencere).findAllByRole('alert')).map((a) => a.textContent)).toContain('Teslimin çıkacağı konumu seçin.');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    fireEvent.change(await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }), { target: { value: '8:-' } });
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({
      surum: 2, karsilanan: '3', kaynakKonumId: 5, partiId: 8, statuId: null, istasyonId: null,
    }));
  });

  it('seçilen istekler tek listede açılır; tek istasyonun istekleri o istasyona hedeflenir', async () => {
    const AYRINTI = {
      toplama: { id: 3, no: 'TL-000003', ad: 'Torna 1 hazırlığı', durum: 'topluyor', acilis: '2026-10-14T09:00:00+03:00', kapanis: null, kisiAd: 'D', kapatanKisiAd: null, adimSayisi: 0, toplanan: 0, eksikVar: false, surum: 1 },
      kalemler: [], adimlar: [], hedef: { konumId: 20, kod: 'IST-4', ad: 'Torna 1', istasyonId: 4 }, istekler: [],
    };
    const ikinci = { ...ISTEK, id: 34, no: 'MI-000034', malzemeId: 902, durum: 'acik' as const };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK, ikinci, LISTEDE])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'POST /stok/toplamalar': () => json(200, AYRINTI),
      'GET /stok/toplamalar/3': () => json(200, AYRINTI),
    });
    ac('/stok/hazirlik');
    await screen.findByText('MI-000031');
    expect(screen.queryByRole('checkbox', { name: 'MI-000033 seç' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'MI-000031 seç' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'MI-000034 seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liste aç' }));
    const pencere = await screen.findByRole('dialog', { name: '2 istek için liste' });
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /İstasyon/ }) as HTMLSelectElement).value).toBe('4'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Listeyi aç' }));
    expect(await screen.findByRole('heading', { name: 'Toplama listesi TL-000003' })).toBeTruthy();
    expect(istekler.find((i) => i.yol === '/stok/toplamalar' && i.yontem === 'POST')!.govde).toEqual({ ad: 'Torna 1 hazırlığı', istekIdler: [31, 34], hedef: { istasyonId: 4 } });
  });

  // 4706: kart, lotu doğuran ekranda basılır (hazırlığın bitişi ve kişiye teslim); numarasız refakat kaydı basılmaz.
  const KART_BASAN: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'etiket-merkezi.bas'] };
  const KART_YOLU = '/etiket-merkezi/sablonlar/teslim-100x100/bas';
  const DOGAN = [{ id: 80, etiket: 'UL-2600001', uretimLotu: true }, { id: 81, etiket: 'UL-2600002', uretimLotu: true }, { id: 70, etiket: 'ORN-UE-7-P70' }];
  const teslimYazicisi = () => cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'teslim-100x100', sablonAd: 'Malzeme kartı 100x100' });
  const kartlar = (istekler: { yol: string; govde?: unknown }[]) => istekler.filter((i) => i.yol === KART_YOLU).map((i) => i.govde);
  const listeAyrintisi = async () => {
    const AYRINTI = {
      toplama: { id: 3, no: 'TL-000003', ad: 'Torna 1 hazırlığı', durum: 'topluyor', acilis: '2026-10-14T09:00:00+03:00', kapanis: null, kisiAd: 'D', kapatanKisiAd: null, adimSayisi: 0, toplanan: 0, eksikVar: false, surum: 1 },
      kalemler: [], adimlar: [], hedef: { konumId: 20, kod: 'HZR', ad: 'Hazırlık', istasyonId: null }, istekler: [],
    };
    const istekler = sunucuKur(KART_BASAN, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([])), 'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/toplamalar/3': () => json(200, AYRINTI),
      'POST /stok/toplamalar/3/kapat': () => json(200, { ...AYRINTI, toplama: { ...AYRINTI.toplama, durum: 'bitti' }, acilanKartlar: DOGAN }),
      [`POST ${KART_YOLU}`]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ac('/stok/hazirlik/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Bitir' }));
    return istekler;
  };
  it('4706: hazırlık bitince doğan lotların malzeme kartı bu cihazda basılır', async () => {
    teslimYazicisi();
    const istekler = await listeAyrintisi();
    expect(await screen.findByText('Liste kapatıldı. Malzeme kartı basıldı · UL-2600001, UL-2600002')).toBeTruthy();
    await waitFor(() => expect(kartlar(istekler)).toEqual([{ yaziciId: 3, adet: 1, kayit: { tur: 'malzeme-karti', idler: [80, 81] } }]));
  });

  it('4706: yazıcı yoksa kartlar Basılacaklar\'da bekler, liste yine kapanır', async () => {
    const istekler = await listeAyrintisi();
    expect(await screen.findByText("Liste kapatıldı. Malzeme kartı (UL-2600001, UL-2600002) Basılacaklar'da (bu cihazda yazıcı seçili değil).")).toBeTruthy();
    expect(kartlar(istekler)).toEqual([]);
  });

  it('4927: emri kapandığı için düşen istek liste kapanınca söylenir', async () => {
    const AYRINTI = {
      toplama: { id: 3, no: 'TL-000003', ad: 'Torna 1 hazırlığı', durum: 'topluyor', acilis: '2026-10-14T09:00:00+03:00', kapanis: null, kisiAd: 'D', kapatanKisiAd: null, adimSayisi: 0, toplanan: 0, eksikVar: false, surum: 1, malzemeSayisi: 0, malzemeAd: null, istenen: null, birim: null },
      kalemler: [], adimlar: [], hedef: null, istekler: [],
    };
    sunucuKur(DEPOCU, {
      'GET /stok/toplamalar/3': () => json(200, AYRINTI),
      'POST /stok/toplamalar/3/kapat': () => json(200, { ...AYRINTI, dusenIstekler: [{ no: 'MI-000007', emirNo: 'ORN-UE-7' }] }),
    });
    ac('/stok/hazirlik/3');
    fireEvent.click(await screen.findByRole('button', { name: 'İptal' }));
    expect(await screen.findByText('Emri kapandığı için iptal olan istek: MI-000007 (ORN-UE-7).')).toBeTruthy();
  });

  it('4706: kişiye teslimde doğan lotun kartı basılır', async () => {
    teslimYazicisi();
    const istekler = sunucuKur(KART_BASAN, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([KISIYE])), 'GET /stok/toplamalar': () => json(200, BOS_LISTELER), 'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' }] }),
      'POST /stok/malzeme-istekleri/32/teslim-et': () => json(200, { istek: KISIYE, acilanKartlar: [DOGAN[0]] }),
      [`POST ${KART_YOLU}`]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ac('/stok/hazirlik');
    fireEvent.click(within((await screen.findByText('MI-000032')).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    fireEvent.change(await within(pencere).findByRole('combobox', { name: /Parti ve statü/ }), { target: { value: '8:-' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim edildi' }));
    expect(await screen.findByText('MI-000032 teslim edildi; malzeme istasyona taşındı. Malzeme kartı basıldı · UL-2600001')).toBeTruthy();
    await waitFor(() => expect(kartlar(istekler)).toEqual([{ yaziciId: 3, adet: 1, kayit: { tur: 'malzeme-karti', idler: [80] } }]));
  });

  it('depo işlemi olmayan listeyi görür, düğme ve seçim görmez', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK])), 'GET /stok/toplamalar': () => json(200, BOS_LISTELER) });
    ac('/stok/hazirlik');
    expect(await screen.findByText('MI-000031')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /teslim et/i })).toBeNull();
    expect(within(screen.getByRole('table', { name: 'Malzeme istekleri' })).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'İsteksiz liste' })).toBeNull();
  });

  it('istekler ve toplama listeleri tek satırlı kayan tablo: seçim kutusu ilk sütunda, malzeme solda, işlem sağda yapışık; toplama listesi Hazırlanıyor sekmesinde', async () => {
    const TOPLAMA = { id: 3, no: 'TL-000003', ad: 'Sabah turu', acilis: '2026-10-14T08:10:00+03:00', kisiAd: 'Deneme Depocu', durum: 'topluyor', toplanan: 1, adimSayisi: 2, eksikVar: false, surum: 1, hedefKonumId: null, hedefKonumKod: null };
    sunucuKur(DEPOCU, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([{ ...ISTEK, aciklama: 'Yarın ilk iş', karsilanan: '1.000' }, LISTEDE])),
      'GET /stok/toplamalar': () => json(200, { ...BOS_LISTELER, satirlar: [TOPLAMA], toplam: 1 }),
    });
    ac('/stok/hazirlik');
    const tablo = await screen.findByRole('table', { name: 'Malzeme istekleri' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(
      ['', 'İstek, malzeme', 'Miktar', 'Şimdi', 'İş, nereye', 'İsteyen', 'Açıklama', 'İşlem']);
    const [, ilk, ikinci] = within(tablo).getAllByRole('row');
    const h = within(ilk!).getAllByRole('cell');
    expect(within(h[0]!).getByRole('checkbox', { name: 'MI-000031 seç' })).toBeTruthy();
    expect(h[1]!.classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(h[1]!.textContent).toBe('Deneme sacMI-000031');
    expect(h[2]!.textContent).toBe('1/3 geldi');
    expect(within(h[3]!).getAllByRole('listitem')).toHaveLength(4);
    expect(h[6]!.textContent).toBe('Yarın ilk iş');
    expect(h[7]!.classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(within(h[7]!).getByRole('button', { name: 'MI-000031: teslim et' })).toBeTruthy();
    expect(h).toHaveLength(8);
    const h2 = within(ikinci!).getAllByRole('cell');
    expect(within(h2[0]!).queryByRole('checkbox')).toBeNull();
    expect(within(h2[7]!).queryByRole('button', { name: /teslim et/ })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Malzeme istekleri görünümleri' })).getByRole('button', { name: /^Hazırlanıyor/ }));
    expect(await screen.findByRole('link', { name: 'TL-000003' })).toBeTruthy();
    const listeler = await screen.findByRole('table', { name: 'Toplama listeleri' });
    expect(listeler.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(listeler).getByRole('columnheader', { name: 'Liste' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
  });

  it('eski malzeme istekleri adresi hazırlığa yönlenir', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/malzeme-istekleri': () => json(200, liste([])), 'GET /stok/toplamalar': () => json(200, BOS_LISTELER) });
    ac('/stok/istekler');
    expect(await screen.findByRole('heading', { name: 'Malzeme istekleri' })).toBeTruthy();
  });
});

// 2931 a, 4595 a: kart sunucuda açılır ve söylenmez; kâğıt isteğe bağlıdır. Reçete dışı uyarısı kart-bildirimi.test.tsx'te.
describe('Hazırlık: emre giden teslimde refakat kartı bildirimi', () => {
  const EMRIN: MalzemeIstegi = { ...ISTEK, uretimEmriId: 77 };
  const KART: RefakatPartisi = {
    id: 51, qr: 'RP:51', etiket: 'UE-000077-P1', uretimEmriId: 77, emirNo: 'UE-000077', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'adet',
    partiId: 8, lotNo: 'LT-8', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '3', adet: null, durum: 'acik', surum: 1,
    kayitZamani: '2026-11-11T08:00:00Z', ust: null, birlestigi: null, birlesmeZamani: null,
  };
  const MERKEZLI: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] };
  const kur = (kullanici: Kullanici, istek: MalzemeIstegi, kartlar = () => json(200, { partiler: [{ ...KART, id: 50, partiId: 9 }, KART] })) => sunucuKur(kullanici, {
    'GET /stok/malzeme-istekleri': () => json(200, liste([istek])),
    'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    'GET /stok/ara': KABUL_ARA,
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' }] }),
    'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    'POST /stok/malzeme-istekleri/32/teslim-et': () => json(200, {}),
    'GET /stok/uretim-emirleri/77/refakat-partileri': kartlar,
    'GET /adimli-emirler/77': () => json(200, { emir: { emirNo: 'UE-000077', isEmirleri: [
      { id: 7701, opNo: 10, ad: 'Kesim', istasyon: { id: 9, ad: 'Testere' }, durum: 'tamam' },
      { id: 7702, opNo: 20, ad: 'Torna', istasyon: { id: 4, ad: 'Torna 1' }, durum: 'bekliyor' },
    ] } }),
  });
  const teslimEt = async () => {
    fireEvent.click(within((await screen.findByText('MI-000031')).closest('tr')!).getByRole('button', { name: /: teslim et$/ }));
    const pencere = await elleAc();
    await konumSec(pencere, 'Hangi konumdan', 'KAB', 'KABUL');
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /Parti ve statü/ }) as HTMLSelectElement).value).toBe('8:-'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teslim et' }));
  };

  it('4595 a: teslimden sonra uyarısız refakat kaydı söylenmez; kart okunmaz, Etiket Merkezi açılmaz', async () => {
    const istekler = kur(MERKEZLI, EMRIN);
    ac('/stok/hazirlik');
    await teslimEt();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/teslimler/gonder')).toBe(true));
    expect(screen.queryByText(/Refakat kayd|Refakat kartı/)).toBeNull();
    expect(istekler.some((i) => i.yol.includes('refakat-partileri') || i.yol.startsWith('/etiket-merkezi/'))).toBe(false);
  });

  // 4404: depo teslimi (DEPO -> OP) malzeme etiketidir; bu cihazın varsayılan yazıcısına bir kez basılır.
  it('4404: depo teslimi açılan teslimin malzeme etiketini bu cihazda basar', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi · teslim 100x50' });
    const BASAN: Kullanici = { ...MERKEZLI, islemler: [...MERKEZLI.islemler, 'etiket-merkezi.bas'] };
    const istekler = sunucuKur(BASAN, {
      'GET /stok/malzeme-istekleri': () => json(200, liste([ISTEK])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/ara': KABUL_ARA,
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '5' }] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ac('/stok/hazirlik');
    await teslimEt();
    expect(await screen.findByText('MI-000031 için teslim gönderildi. Etiket basıldı · TS-000900')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/etiket-merkezi/sablonlar/teslim-100x50/bas').map((i) => i.govde)).toMatchObject([{ kayit: { tur: 'teslim', idler: [900] } }]));
  });

  it('4475 D3: elle teslimde istegin istasyonundaki adim kendiliginden gider ve pencerede yazar', async () => {
    const istekler = kur(MERKEZLI, EMRIN);
    ac('/stok/hazirlik');
    await teslimEt();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ istekId: 31, hedef: { istasyonId: 4 }, isEmriId: 7702 }));
  });
});

describe('Hazırlık: lot bekleyen kartlar (kart #154)', () => {
  it('lotsuz düşülen kartlar listelenir, Aç kartı açar; liste boşken bölüm görünmez', async () => {
    const kart = {
      id: 12, qr: 'RP:12', etiket: 'UE-000001-P2', uretimEmriId: 1, emirNo: 'UE-000001', sira: 2, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'kg',
      partiId: null, lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '0', adet: null, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-23T08:00:00+03:00',
      lotaBaglanmaZamani: null, ust: null, birlestigi: null, birlesmeZamani: null,
    };
    const cevap: LotBekleyenKartlarCevabi = { kartlar: [{ refakat: kart, bekleyen: '4' }] };
    sunucuKur(DEPOCU, {
      'GET /stok/lot-bekleyen-kartlar': () => json(200, cevap),
      'GET /stok/malzeme-istekleri': () => json(200, liste([])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
      'GET /stok/refakat-partileri/12/kart': () => json(200, { refakat: kart, kart: { emirId: 1, qr: 'UE:1', emirNo: 'UE-000001', urun: { kod: 'P-1', ad: 'Deneme parça' }, adet: 10, teslim: null, parti: { ustEmirNo: null, bolunmeSira: null }, adimlar: [] } }),
    });
    ac('/stok/hazirlik');
    const tablo = await screen.findByRole('table', { name: 'Lot bekleyen kartlar' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    const satir = within(tablo).getByText('UE-000001-P2').closest('tr')!;
    const hucreler = within(satir).getAllByRole('cell');
    expect(hucreler[0]!.classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(hucreler[1]!.querySelector('.tc-tablo-kes')?.getAttribute('title')).toBe('Deneme sac');
    expect(hucreler[4]!.classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(within(satir).getByText(/4/)).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Aç' }));
    expect(await screen.findByRole('region', { name: 'Lota bağla' })).toBeTruthy();
    cleanup();
    sunucuKur(DEPOCU, {
      'GET /stok/lot-bekleyen-kartlar': () => json(200, { kartlar: [] }),
      'GET /stok/malzeme-istekleri': () => json(200, liste([])),
      'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    });
    ac('/stok/hazirlik');
    await screen.findByText(/Üretimin istediği malzemeyi/);
    await waitFor(() => expect(screen.queryByRole('table', { name: 'Lot bekleyen kartlar' })).toBeNull());
  });
});

// 3033 a: iptal satırda değil "diğer işlemler" menüsünde ve onay sorar; sekmeler bekleyen sayıyı söyler; akış anlatımı kapalı gelir.
describe('Malzeme istekleri sade düzen (3033)', () => {
  const ACIK: MalzemeIstegi = { ...ISTEK, id: 40, no: 'MI-000040', durum: 'acik', surum: 3 };
  const kur = () => sunucuKur(DEPOCU, {
    'GET /stok/malzeme-istekleri': () => json(200, liste([ACIK])),
    'GET /stok/malzeme-istekleri?durum=acik&sayfaBoyu=1': () => json(200, { ...liste([ACIK]), toplam: 3 }),
    'GET /stok/malzeme-istekleri?durum=stok_yok&sayfaBoyu=1': () => json(200, { ...liste([]), toplam: 2 }),
    'GET /stok/malzeme-istekleri?durum=hazirlaniyor&sayfaBoyu=1': () => json(200, { ...liste([]), toplam: 0 }),
    'GET /stok/toplamalar': () => json(200, BOS_LISTELER),
    'POST /stok/malzeme-istekleri/40/iptal-et': () => json(200, {}),
  });

  it('satırda kırmızı İptal yok; menüden seçilince onay sorar, Vazgeç bir şey göndermez, onay sürümle gönderir', async () => {
    const istekler = kur();
    ac('/stok/hazirlik');
    const tablo = await screen.findByRole('table', { name: 'Malzeme istekleri' });
    expect(within(tablo).queryByRole('button', { name: 'İptal' })).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'MI-000040: ayrıntı ve diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'İsteği iptal et' }));
    const pencere = await screen.findByRole('dialog', { name: 'MI-000040 iptal edilsin mi?' });
    expect(pencere.textContent).toContain('Deneme sac');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'MI-000040 iptal edilsin mi?' })).toBeNull());
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(tablo).getByRole('button', { name: 'MI-000040: ayrıntı ve diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'İsteği iptal et' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'MI-000040 iptal edilsin mi?' })).getByRole('button', { name: 'İsteği iptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/malzeme-istekleri/40/iptal-et', govde: { surum: 3 } }));
  });

  it('bekleyen sekmeler sayıyı söyler; sıfır sayı rozet çizmez', async () => {
    kur();
    ac('/stok/hazirlik');
    const sekmeler = await screen.findByRole('group', { name: 'Malzeme istekleri görünümleri' });
    await waitFor(() => expect(within(sekmeler).getByRole('button', { name: /^Açık/ }).textContent).toContain('3'));
    expect(within(sekmeler).getByRole('button', { name: /^Stokta yok/ }).textContent).toContain('2');
    expect(within(sekmeler).getByRole('button', { name: /^Hazırlanıyor/ }).querySelector('.tc-stok-gorunum-sayi')).toBeNull();
  });

  it('"Nasıl çalışır" kapalı gelir, düğmeyle açılır', async () => {
    kur();
    ac('/stok/hazirlik');
    const dugme = await screen.findByRole('button', { name: 'Nasıl çalışır' });
    expect(screen.queryByRole('list', { name: 'Nasıl çalışır' })).toBeNull();
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    expect(within(screen.getByRole('list', { name: 'Nasıl çalışır' })).getAllByRole('listitem')).toHaveLength(4);
  });
});
