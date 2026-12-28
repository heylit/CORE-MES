import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatirlariCevabi, DepoSevkCevabi, DepoSevkSatiri, KonumlarCevabi, MalKabullerCevabi, MalzemeAyrintiCevabi, MalzemeOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, OKUYUCU, ac, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const bosListe = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const satir = (s: Partial<DepoSevkSatiri> & Pick<DepoSevkSatiri, 'kalemId' | 'is' | 'kaynak'>): DepoSevkSatiri => ({
  uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: 921, malzemeAd: 'Deneme flanş', adet: '40.0000', kabulAdet: null,
  firmaId: 9, firmaAd: 'Örnek Firma B', tasima: 'biz', tetiklendi: '2026-10-28T09:00:00+03:00', erken: false, siparisSatirId: null, ...s,
});
const LISTE = {
  satirlar: [
    satir({ kalemId: 31, is: 'cikis', kaynak: 'fason', uretimEmriId: 12, emirNo: 'DENEME-UE-12', isEmriId: 70, opNo: 40, erken: true }),
    satir({ kalemId: 32, is: 'kabul', kaynak: 'alim', malzemeId: 922, malzemeAd: 'Deneme çubuk', adet: '25.0000', kabulAdet: '10.0000', siparisSatirId: 5, tasima: 'firma' }),
  ],
} satisfies DepoSevkCevabi;
const ozet = { ozet: { id: 922, tur: 'hammadde', kod: 'HM-922', ad: 'Deneme çubuk', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } } satisfies MalzemeOzetiCevabi;
const AYRINTI = {
  satir: { malzemeId: 922, kod: 'HM-922', ad: 'Deneme çubuk', tur: 'hammadde', birim: 'adet', toplam: '0', durum: 'tanimsiz', kritikSeviye: null, serbest: '0' },
  bakiyeler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [],
  tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} as unknown as MalzemeAyrintiCevabi;

describe('Depo sevk', () => {
  it('son çıkış listeden yazılır; kabul mal kabule kalemle gider ve satır kalem bağını taşır', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, LISTE),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma' })),
      'POST /stok/depo-gonderim': () => json(200, { kalemId: 31, hareketIdler: [7], uyarilar: ['Eldeki kadar çıktı; 2 adet eksik.'] }),
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/malzemeler/922/ozet': () => json(200, ozet),
      'GET /stok/malzemeler/922': () => json(200, AYRINTI),
      'GET /stok/malzemeler/922/goz-onerisi': () => json(200, { oneri: null }),
      'POST /stok/mal-kabul': () => json(200, { belge: { id: 4, no: 'MK-000004', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-10-28T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [4] }),
    });
    ac('/stok/depo-sevk');
    const cikacak = await screen.findByRole('table', { name: 'Gönderilmeyi bekleyen' });
    expect(within(cikacak).getByText('Erken çıkış')).toBeTruthy();
    expect(within(cikacak).getByText('Fason gidişi')).toBeTruthy();
    expect(within(cikacak).getByText('DENEME-UE-12 · OP 40')).toBeTruthy();
    expect(cikacak.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(cikacak).getByRole('columnheader', { name: 'Kalem' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    fireEvent.click(within(cikacak).getByRole('button', { name: 'Gönder' }));
    // 4708: fason gidişinde adet pencerede yazılır; liste siparişi bilmez, uydurmaz.
    const pencere = await screen.findByRole('dialog', { name: 'Fasona gönder' });
    expect(within(pencere).queryByText('Sipariş')).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gidecek adet/ }), { target: { value: '25' } });
    await within(pencere).findByRole('radio', { name: 'Firma alır' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ kalemId: 31, gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 25 }));
    expect(await screen.findByText('Eldeki kadar çıktı; 2 adet eksik.')).toBeTruthy();

    const girecek = screen.getByRole('table', { name: 'Kabul bekleyen' });
    expect(within(girecek).getByText('Firma getirir')).toBeTruthy();
    expect(within(girecek).getByText('10 / 25')).toBeTruthy();
    expect(girecek.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(girecek).getByRole('columnheader', { name: 'Kalem' }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    // Düğme dar pencerede de kaydırılmadan görünsün diye kalemin yanındadır.
    for (const [liste, ad] of [[cikacak, 'Gönder'], [girecek, 'Kabul et']] as const) expect(within(liste).getByRole('button', { name: ad }).closest('td')?.previousElementSibling?.textContent, ad).toMatch(/^Deneme/);
    fireEvent.click(within(girecek).getByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByText(/^Sevkiyat kalemi:/)).toBeTruthy();
    await waitFor(() => expect((screen.getAllByLabelText(/Sayılan miktar/) as HTMLInputElement[]).map((k) => k.value)).toEqual(['15']));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    const govde = istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as { tur: string; satirlar: unknown[] };
    expect(govde.tur).toBe('satin_alma');
    expect(govde.satirlar).toEqual([expect.objectContaining({ malzemeId: 922, miktar: '15', siparisSatirId: 5, sevkKalemiId: 32 })]);
  });

  it('4746: ürün çıkışında adet pencerede yazılır; elle iş tek basışla çıkar', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [satir({ kalemId: 33, is: 'cikis', kaynak: 'urun', uretimEmriId: 12, emirNo: 'DENEME-UE-12' }), satir({ kalemId: 34, is: 'cikis', kaynak: 'elle' })] } satisfies DepoSevkCevabi),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma' })),
      'POST /stok/depo-gonderim': () => json(200, { kalemId: 33, hareketIdler: [7] }), 'POST /stok/depo-sevk/34/cikis': () => json(200, { kalemId: 34, hareketIdler: [] }),
    });
    ac('/stok/depo-sevk');
    const cikacak = within(await screen.findByRole('table', { name: 'Gönderilmeyi bekleyen' }));
    fireEvent.click(cikacak.getByRole('button', { name: 'Çıkışı yap' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/depo-sevk/34/cikis')).toBe(true));
    fireEvent.click(cikacak.getByRole('button', { name: 'Sevk et' }));
    const pencere = await screen.findByRole('dialog', { name: 'Sevk et' });
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gidecek adet/ }), { target: { value: '15' } });
    await within(pencere).findByRole('radio', { name: 'Firma alır' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sevk et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/depo-gonderim' && i.yontem === 'POST')?.govde).toMatchObject({ kalemId: 33, adet: 15 }));
  });

  it('4819: satış kaleminin çıkışı siparişi aşarsa önce sorulur; vazgeçilince hiçbir ileti çıkmaz, onaylanınca görülen fazlayla yazılır', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [satir({ kalemId: 35, is: 'cikis', kaynak: 'siparis' })] } satisfies DepoSevkCevabi),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma' })),
      'POST /stok/depo-gonderim': (govde) => ((govde as { fazlaOnayi?: unknown }).fazlaOnayi ? json(200, { kalemId: 35, hareketIdler: [7] }) : json(409, {
        kod: 'ONAY_GEREKLI', mesaj: 'Siparişten fazla sevk onay ister.', ayrinti: { fazlaSevk: [{
          satirId: 31, takvimId: 4, siparisNo: 'ORN-SIP-1', kalemSira: 1, teslimSira: 2, teslimSayisi: 3, birim: 'adet', siparis: 30, onceki: 0, simdiki: 40, satirdaSayilan: 0, fazla: 10,
        }] },
      })),
    });
    ac('/stok/depo-sevk');
    fireEvent.click(within(await screen.findByRole('table', { name: 'Gönderilmeyi bekleyen' })).getByRole('button', { name: 'Sevk et' }));
    const pencere = await screen.findByRole('dialog', { name: 'Sevk et' });
    await within(pencere).findByRole('radio', { name: 'Firma alır' });
    const dugme = within(pencere).getByRole('button', { name: 'Sevk et' });
    fireEvent.click(dugme);
    const p = await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' });
    expect(p.textContent).toContain('Teslim 2/3');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(dugme.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('dialog', { name: 'Siparişten fazla sevk' })).toBeNull();
    expect(screen.queryByText(/sevk edildi|onay ister/)).toBeNull();
    fireEvent.click(dugme);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText('40 adet sevk edildi · Örnek Firma B')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toMatchObject([{ adet: 40 }, { adet: 40 }, { adet: 40, fazlaOnayi: [{ satirId: 31, takvimId: 4, fazla: 10 }] }]);
  });

  it('4935: stoktan giden sipariş kaleminde miktar pencerede yazılır; kalanın yeniden talep olduğu söylenir', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [satir({ kalemId: 35, is: 'cikis', kaynak: 'siparis', adet: '100.0000', birim: 'kg' })] } satisfies DepoSevkCevabi),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma' })),
      'POST /stok/depo-gonderim': () => json(200, { kalemId: 35, hareketIdler: [7] }),
    });
    ac('/stok/depo-sevk');
    fireEvent.click(within(await screen.findByRole('table', { name: 'Gönderilmeyi bekleyen' })).getByRole('button', { name: 'Sevk et' }));
    const pencere = await screen.findByRole('dialog', { name: 'Sevk et' });
    await within(pencere).findByRole('radio', { name: 'Firma alır' });
    const alan = within(pencere).getByRole<HTMLInputElement>('textbox', { name: /^Gidecek miktar \(kg\)/ });
    expect(alan.value).toBe('100');
    expect(pencere.textContent).not.toContain('Emir');
    fireEvent.change(alan, { target: { value: '100,5' } });
    expect(within(pencere).getByRole('button', { name: 'Sevk et' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(alan, { target: { value: '33,333' } });
    expect(pencere.textContent).toContain('Kalan 66,667 kg yeniden sevk talebi olur.');
    const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/stok/depo-sevk').length;
    const once = okuma();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sevk et' }));
    expect(await screen.findByText('33,333 kg sevk edildi · Örnek Firma B')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toMatchObject([{ kalemId: 35, adet: 33.333 }]);
    await waitFor(() => expect(okuma()).toBe(once + 1));
  });

  it('yetkisiz okuyucu listeyi görür, çıkış ve kabul düğmesi görmez', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler] }, { 'GET /stok/depo-sevk': () => json(200, LISTE) });
    ac('/stok/depo-sevk');
    await screen.findByRole('table', { name: 'Gönderilmeyi bekleyen' });
    expect(screen.queryByRole('button', { name: /Çıkışı yap|Gönder|Sevk et/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kabul et' })).toBeNull();
  });

  it('kalem kabul beklemiyorsa mal kabul uyarır, satır doldurmaz', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [] } satisfies DepoSevkCevabi),
      'GET /stok/konumlar': () => json(200, bosListe satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bosListe satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
    });
    ac('/stok/mal-kabul?sevkKalemi=99');
    expect(await screen.findByText(/Sevkiyat kalemi kabul beklemiyor/)).toBeTruthy();
    expect(screen.queryByText(/^Sevkiyat kalemi:/)).toBeNull();
  });
});
