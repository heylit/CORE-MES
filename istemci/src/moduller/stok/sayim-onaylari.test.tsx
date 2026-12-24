import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakiyeSatiri, KonumAyrintiCevabi, SayimFarki, SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// Kör sayım ve sayım farkı onayı (1279 a, 1691 teyit).
const ONAYCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.sayim', 'stok.sayim-onayla'] };
const bakiye: BakiyeSatiri = {
  id: 501, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000',
  ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
};
const KONUM: KonumAyrintiCevabi = {
  konum: { id: 41, kod: 'A-01-1', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 3 },
  raf: null, bakiyeler: [bakiye], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
};
const fark = (o: Partial<SayimFarki>): SayimFarki => ({
  id: 9, konumId: 41, konumKod: 'A-01-1', depoId: 1, malzemeId: 921, malzemeAd: 'Deneme flanş', partiId: 77, partiEtiketi: 'LOT-DENEME-77', sistemMiktar: '10.000',
  sayilanMiktar: '7.000', fark: '-3', guncelMiktar: '8.000', sayanKisiId: 5, sayanAd: 'Deneme Depocu', sayimZamani: '2026-11-01T09:00:00+03:00', durum: 'bekliyor',
  kararAd: null, kararZamani: null, kararNotu: null, hareketId: null, surum: 1, kaynak: 'sayim', neden: null, aciklama: null, dortGozsuz: false, acikEmirNo: null, baskaDurumda: false,
  statuId: null, kaliteDurumu: 'serbest', yalnizRet: false, ayiranlar: [], notlar: [], ...o,
});
// Dört göz açık: 1279 a'nın eski davranışı.
const LISTE: SayimFarklariCevabi = {
  dortGoz: true,
  farklar: [fark({}), fark({ id: 10, sayanKisiId: 7, sayanAd: 'Deneme Müdür', malzemeAd: 'Deneme mil' }), fark({ id: 3, durum: 'reddedildi', kararAd: 'Deneme Müdür', kararZamani: '2026-10-31T10:00:00+03:00', kararNotu: 'Yeniden say', surum: 2 })],
  esikler: [{ depoId: 1, depoKod: 'ANA', depoAd: 'Ana depo', esikYuzde: '0.00', surum: 4 }],
};

describe('Kör sayım ve sayım onayları (1279 a)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('konumda kör sayım: sistem miktarı sayım kipinde gizlenir, gövde beklenen miktar taşımaz; onaya giden fark bildirilir', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/hareketler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
      'POST /stok/sayim': () => json(200, { hareketIdler: [], farkSayisi: 0, onayaGiden: 1 }),
    });
    ac('/stok/konumlar/41');
    const tablo = await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(within(tablo).getByText('10')).toBeTruthy();
    expect(within(tablo).queryByLabelText(/^Sayılan/)).toBeNull();
    // 4927: miktarın yanında sayım başlamaz; Sayım bölümünde miktar yazmaz.
    expect(screen.queryByRole('button', { name: /Kör sayım/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Sayım/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Kör sayım/ }));
    const sayim = await screen.findByRole('table', { name: 'Sayılacak satırlar' });
    expect(within(sayim).queryByText('10')).toBeNull();
    expect(within(sayim).queryByText('Sistemde')).toBeNull();
    fireEvent.change(within(sayim).getByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: /Sayımı kaydet/ }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/sayim')!.govde).toEqual({ konumId: 41, okunanHareketId: 90, satirlar: [{ malzemeId: 921, partiId: 77, sayilanMiktar: '7' }] });
    expect(await screen.findByText(/1 fark onaya gitti; onay yetkisi olan biri onaylayınca/)).toBeTruthy();
  });

  it('4997: farkın durumu, ayıran emir ve notlar yazar; yalnız reddedilebilen fark onaylanamaz', async () => {
    sunucuKur(ONAYCI, {
      'GET /stok/sayim-farklari': () => json(200, { ...LISTE, farklar: [
        fark({ id: 21, malzemeAd: 'Deneme burç', kaliteDurumu: 'karar_bekliyor', ayiranlar: [{ emirNo: 'ORN-UE-9', miktar: '2.000' }], notlar: ['Deneme notu'] }),
        fark({ id: 22, malzemeAd: 'Deneme kovan', yalnizRet: true }),
      ] }),
    });
    ac('/stok/sayim-onaylari');
    const burc = (await screen.findByText(/Deneme burç/)).closest('tr')!;
    expect(burc.textContent).toContain('Karar bekliyor');
    expect(burc.textContent).toContain('Ayıran: ORN-UE-9 (2)');
    expect(burc.textContent).toContain('Deneme notu');
    expect(within(burc).getByRole<HTMLButtonElement>('button', { name: /Onayla/ }).disabled).toBe(false);
    const kovan = screen.getByText(/Deneme kovan/).closest('tr')!;
    expect(within(kovan).getByRole<HTMLButtonElement>('button', { name: /Onayla/ }).disabled).toBe(true);
    expect(within(kovan).getByRole<HTMLButtonElement>('button', { name: /Reddet/ }).disabled).toBe(false);
  });

  it('onaylayan başkasının farkını onaylar, kendi sayımını onaylayamaz; red nedensiz gitmez; eşik sürümle kaydedilir', async () => {
    const istekler = sunucuKur(ONAYCI, {
      'GET /stok/sayim-farklari': () => json(200, LISTE),
      'POST /stok/sayim-farklari/9/onayla': () => json(200, LISTE),
      'POST /stok/sayim-farklari/9/reddet': () => json(200, LISTE),
      'POST /stok/depolar/1/sayim-esigi': () => json(200, LISTE),
    });
    ac('/stok/sayim-onaylari');
    const bekleyen = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    expect(bekleyen.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(bekleyen).getByRole('columnheader', { name: 'Konum' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(within(bekleyen).getByRole('columnheader', { name: 'Sayan / zaman' })).toBeTruthy();
    expect(within(bekleyen).getAllByText('-3')).toHaveLength(2);
    expect(within(bekleyen).getByText('Kendi sayımınız')).toBeTruthy();
    expect(within(bekleyen).getAllByRole('button', { name: /Onayla/ })).toHaveLength(1);
    fireEvent.click(within(bekleyen).getByRole('button', { name: /Onayla/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sayim-farklari/9/onayla')?.govde).toEqual({ surum: 1 }));

    fireEvent.click(within(bekleyen).getByRole('button', { name: /Reddet/ }));
    const pencere = await waitFor(() => {
      const ic = screen.getAllByRole('dialog').filter((d) => d !== screen.getByRole('dialog', { name: 'Sayım ve düzeltme' }));
      expect(ic).toHaveLength(1);
      return ic[0]!;
    });
    expect((within(pencere).getByRole('button', { name: /Reddet/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Red nedeni'), { target: { value: 'Yeniden say' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Reddet/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sayim-farklari/9/reddet')?.govde).toEqual({ surum: 1, neden: 'Yeniden say' }));

    expect(within(screen.getByRole('table', { name: 'Karara bağlanan sayım farkları' })).getByText('Reddedildi')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('ANA sayım eşiği (%)'), { target: { value: '2,5' } });
    fireEvent.click(within(screen.getByRole('table', { name: 'Sayım eşikleri' })).getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/depolar/1/sayim-esigi')?.govde).toEqual({ surum: 4, esikYuzde: '2.5' }));
  });

  // 4815: dört göz açıkken onay yetkilisinin kendi saydığı her fark onaya gider; yazı yalnız ona ve yalnız ayar açıkken değişir.
  it('4815 eşik kartı ve sayım yazıları: ayar açıkken onay yetkilisine "her fark", ötekilere ve ayar kapalıyken eşik söylenir', async () => {
    const KART_NOTU = /Onay yetkisi olan kişinin kendi sayımı eşiğe bakılmadan onaya gider/;
    for (const dortGoz of [true, false]) {
      for (const kim of [ONAYCI, DEPOCU]) {
        const kendi = dortGoz && kim === ONAYCI;
        const uclar = {
          'GET /stok/sayim-farklari': () => json(200, { ...LISTE, dortGoz }), 'GET /stok/konumlar/41': () => json(200, KONUM),
          'GET /stok/konumlar': () => json(200, { satirlar: [KONUM.konum], toplam: 1 }), 'GET /stok/hareketler': () => json(200, { satirlar: [], toplam: 0 }),
        };
        const ad = `${kim.ad}, dört göz ${dortGoz ? 'açık' : 'kapalı'}`;
        sunucuKur(kim, uclar);
        ac('/stok/sayim-onaylari');
        await screen.findByRole('table', { name: 'Sayım eşikleri' });
        expect(screen.queryByText(KART_NOTU) !== null, ad).toBe(dortGoz);
        cleanup();
        sunucuKur(kim, uclar);
        ac('/stok/konumlar/41?bolum=sayim');
        expect(await screen.findByText(kendi ? /gizlenir; kendi saydığınız her fark ikinci yetkili onaylayınca/ : dortGoz ? /gizlenir; eşiği aşan fark ikinci yetkili onaylayınca/ : /gizlenir; eşiği aşan fark onay yetkisi olan biri onaylayınca/), ad).toBeTruthy();
        cleanup();
        sunucuKur(kim, uclar);
        ac('/stok/sayim-duzeltme?sekme=say');
        await screen.findByRole('option', { name: /A-01-1/ });
        fireEvent.change(screen.getByLabelText('Göz'), { target: { value: '41' } });
        expect(await screen.findByText(kendi ? /sayılır\. Kendi saydığınız her fark onaya gider; sayımı yapan kişi kendi/ : dortGoz ? /sayılır\. Eşiği aşan fark onaya gider; sayımı yapan kişi kendi/ : /sayılır\. Eşiği aşan fark onaya gider; onay yetkisi olan biri onaylar/), ad).toBeTruthy();
        cleanup();
      }
    }
  });

  // 4745: dört göz kapalı.
  const KAPALI: SayimFarklariCevabi = {
    ...LISTE, dortGoz: false,
    farklar: [
      fark({ sayilanMiktar: '12.000', fark: '2' }), fark({ id: 10, sayanKisiId: 7, sayanAd: 'Deneme Müdür', malzemeAd: 'Deneme mil', acikEmirNo: 'ORN-UE-10' }),
      fark({ id: 3, durum: 'reddedildi', kararAd: 'Deneme Müdür', surum: 2, sayanKisiId: 7, dortGozsuz: true }), fark({ id: 4, durum: 'onaylandi', kararAd: 'Deneme Müdür', surum: 2, sayanKisiId: 7, dortGozsuz: true }),
      fark({ id: 5, durum: 'onaylandi', kararAd: 'Deneme Müdür', surum: 2 }),
    ],
  };
  const satiri = (tablo: HTMLElement, metin: string) => within(tablo).getByText(metin).closest('tr')!;

  it('5003: gözde işlem görmüş ya da kararı bekleyen parça varken fazla seçilemez ve onaylanamaz, reddedilebilir; eksikte uyarı durur, onay açıktır', async () => {
    sunucuKur(ONAYCI, { 'GET /stok/sayim-farklari': () => json(200, { ...KAPALI, farklar: [
      fark({ sayilanMiktar: '12.000', fark: '2', baskaDurumda: true }), fark({ id: 10, malzemeAd: 'Deneme mil', baskaDurumda: true }), fark({ id: 11, malzemeAd: 'Deneme burç' })] }) });
    ac('/stok/sayim-onaylari');
    const bekleyen = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    const [fazla, eksik, yalin] = ['Deneme flanş', 'Deneme mil', 'Deneme burç'].map((m) => satiri(bekleyen, m));
    const onay = (s: HTMLElement) => (within(s).getByRole('button', { name: /Onayla/ }) as HTMLButtonElement).disabled;
    expect(within(fazla!).queryByRole('checkbox')).toBeNull();
    expect([onay(fazla!), onay(eksik!), onay(yalin!)]).toEqual([true, false, false]);
    expect(within(fazla!).getByText(/onaylanmaz, reddedip yeniden saydırın/)).toBeTruthy();
    expect((within(fazla!).getByRole('button', { name: /Reddet/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(eksik!).getByRole('checkbox')).toBeTruthy();
    expect(within(eksik!).getByText(/eksiği ona göre denetleyin/)).toBeTruthy();
    expect(within(yalin!).queryByText(/kararı bekleyen/)).toBeNull();
  });

  it('4745 kapalıyken kendi satırı: rozet durur, Onayla penceresi yazılacak satırı ve açık emri gösterir; vazgeçilince gitmez, onaylanınca sürümle gider', async () => {
    const istekler = sunucuKur(ONAYCI, { 'GET /stok/sayim-farklari': () => json(200, KAPALI), 'POST /stok/sayim-farklari/10/onayla': () => json(200, KAPALI) });
    ac('/stok/sayim-onaylari');
    const bekleyen = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    const kendi = satiri(bekleyen, 'Deneme mil');
    expect(within(kendi).getByText('Kendi sayımınız')).toBeTruthy();
    expect(within(kendi).getByRole('checkbox')).toBeTruthy();
    expect(within(kendi).getByRole('button', { name: /Reddet/ })).toBeTruthy();
    fireEvent.click(within(kendi).getByRole('button', { name: /Onayla/ }));
    let pencere = await screen.findByRole('dialog', { name: 'Kendi farkınızı onaylıyorsunuz' });
    for (const m of ['Deneme mil', 'A-01-1 · LOT-DENEME-77', '3 düşecek', 'Bu lot ORN-UE-10 emrine ait ve emir açık.']) expect(within(pencere).getByText(m)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: /Vazgeç/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Kendi farkınızı onaylıyorsunuz' })).toBeNull());
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(kendi).getByRole('button', { name: /Onayla/ }));
    pencere = await screen.findByRole('dialog', { name: 'Kendi farkınızı onaylıyorsunuz' });
    fireEvent.click(within(pencere).getByRole('button', { name: /Onayla/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sayim-farklari/10/onayla')?.govde).toEqual({ surum: 1 }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Kendi farkınızı onaylıyorsunuz' })).toBeNull());
  });

  it('4745 toplu onayda kendi satırı varsa tek pencere bütün satırları listeler; yalnız başkasınınkiler pencere açmaz', async () => {
    const istekler = sunucuKur(ONAYCI, {
      'GET /stok/sayim-farklari': () => json(200, KAPALI),
      'POST /stok/sayim-farklari/toplu-onayla': () => json(200, { ...KAPALI, sonuclar: [{ id: 9, tamam: true, ileti: null }, { id: 10, tamam: true, ileti: null }] }),
      'POST /stok/sayim-farklari/9/onayla': () => json(200, KAPALI),
    });
    ac('/stok/sayim-onaylari');
    const bekleyen = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    const [baskasi, kendi] = within(bekleyen).getAllByRole('checkbox');
    fireEvent.click(baskasi!); fireEvent.click(kendi!);
    fireEvent.click(screen.getByRole('button', { name: /Seçilenleri onayla/ }));
    const pencere = await screen.findByRole('dialog', { name: '2 farkı onaylıyorsunuz' });
    expect(within(pencere).getAllByRole('listitem')).toHaveLength(2);
    for (const m of ['2 eklenecek', '3 düşecek']) expect(within(pencere).getByText(m)).toBeTruthy();
    expect(within(pencere).getByText(/^1 farkı siz gönderdiniz/)).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: /Onayla/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sayim-farklari/toplu-onayla')?.govde).toEqual({ farklar: [{ id: 9, surum: 1 }, { id: 10, surum: 1 }] }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '2 farkı onaylıyorsunuz' })).toBeNull());
    fireEvent.click(within(satiri(bekleyen, 'Deneme flanş')).getByRole('button', { name: /Onayla/ }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sayim-farklari/9/onayla')).toBe(true));
  });

  it('4745 karara bağlananlarda tek kişinin kararı rozetle görünür; başkasının kararı olağan', async () => {
    sunucuKur(ONAYCI, { 'GET /stok/sayim-farklari': () => json(200, KAPALI) });
    ac('/stok/sayim-onaylari');
    const kararli = await screen.findByRole('table', { name: 'Karara bağlanan sayım farkları' });
    for (const m of ['Tek kişi reddetti', 'Tek kişi onayladı', 'Onaylandı']) expect(within(kararli).getAllByText(m)).toHaveLength(1);
  });

  it('sayan listeyi görür, düğme görmez; eşik salt okunur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/sayim-farklari': () => json(200, LISTE) });
    ac('/stok/sayim-onaylari');
    const bekleyen = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    expect(within(bekleyen).queryByRole('button', { name: /^(Onayla|Reddet)/ })).toBeNull();
    expect(screen.queryByLabelText('ANA sayım eşiği (%)')).toBeNull();
    expect(screen.getByText('%0')).toBeTruthy();
  });

  it('kör sayım düğmesi sayım yetkisi olmayanda yok', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/konumlar/41': () => json(200, KONUM) });
    ac('/stok/konumlar/41');
    await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(screen.queryByRole('button', { name: /Kör sayım/ })).toBeNull();
  });
});
