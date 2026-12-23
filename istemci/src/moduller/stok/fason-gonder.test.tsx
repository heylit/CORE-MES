import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { isSatirindanGonderim, useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { useIslem } from './ortak.tsx';
import { DEPOCU, acEkran, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BIRAK = '/sevkiyat/tum-isler/serbest-birak';
const CIKIS = '/stok/depo-sevk/77/cikis';
const G: FasonGonderimi = { birak: 'fason:9', kalemId: null, emir: 'ORN-UE-9-30', parca: 'ORN Flanş', firma: 'ORN Kaplama', siparis: 'ORN-SA-1', adet: 15, adetSabit: false, erken: false };
const KALEM: FasonGonderimi = { ...G, birak: null, kalemId: 77 };
const BASARILI = { [`POST ${BIRAK}`]: () => json(200, { kalemIdleri: [77] }), [`POST ${CIKIS}`]: () => json(200, { kalemId: 77, hareketIdler: [] }) };
function Ekran({ g }: { g: FasonGonderimi }) {
  const f = useFasonGonder();
  // Oturum okunmadan yetki yoktur; düğme okununca çizilir.
  return <>{useIslem('sayfa.stok') && <button onClick={() => f.ac(g)}>Aç</button>}{f.pencere}</>;
}
async function pencereAc(g: FasonGonderimi, cevaplar: Parameters<typeof sunucuKur>[1] = BASARILI, kisi = DEPOCU, baslik = 'Fasona gönder') {
  const istekler = sunucuKur(kisi, cevaplar);
  acEkran(<Ekran g={g} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
  const p = await screen.findByRole('dialog', { name: baslik });
  return {
    p, yazilan: () => istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde]),
    alan: () => within(p).getByRole('textbox', { name: /Gidecek adet/ }) as HTMLInputElement,
    yaz: (deger: string) => fireEvent.change(within(p).getByRole('textbox', { name: /Gidecek adet/ }), { target: { value: deger } }),
    dugme: (ad: string) => within(p).getByRole('button', { name: ad }) as HTMLButtonElement,
  };
}
const kapandi = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('4708 Fasona gönder penceresi', () => {
  it('emir, parça, firma, sipariş ve adet; firma alırsa bırakma ve yazılan adedin çıkışı aynı hamlede', async () => {
    const { p, alan, yaz, dugme, yazilan } = await pencereAc(G);
    expect([...p.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['ORN-UE-9-30', 'ORN Flanş', 'ORN Kaplama', 'ORN-SA-1']);
    expect(alan().value).toBe('15');
    expect(p.textContent).toContain('Üretilip henüz gönderilmeyen 15 adet.');
    yaz('10');
    expect(p.textContent).toContain('Kalan 5 adet bu listede bekler.');
    fireEvent.click(dugme('Firma alır'));
    await kapandi();
    expect(yazilan()).toEqual([[BIRAK, { anahtarlar: ['fason:9'], tasima: 'firma' }], [CIKIS, { adet: 10 }]]);
    expect(await screen.findByText('10 adet fasona gönderildi · ORN Kaplama')).toBeTruthy();
  });

  it('sıfır, fazla, kesirli ya da boş adet gönderilmez; biz götürürsek adet çıkışa kalır', async () => {
    const { p, yaz, dugme, yazilan } = await pencereAc(G);
    for (const deger of ['0', '16', '2,5', '']) {
      yaz(deger);
      expect(within(p).getByRole('alert').textContent, deger).toBe('1 ile 15 arasında tam sayı yazın.');
      expect(dugme('Firma alır').disabled, deger).toBe(true);
    }
    fireEvent.click(dugme('Biz götürürüz'));
    await kapandi();
    expect(yazilan()).toEqual([[BIRAK, { anahtarlar: ['fason:9'], tasima: 'biz' }]]);
  });

  it('çıkış yetkisi yoksa adet yazılmaz, firma alırsa yalnız bırakılır', async () => {
    const { p, dugme, yazilan } = await pencereAc(G, BASARILI, { ...DEPOCU, islemler: DEPOCU.islemler.filter((i) => i !== 'stok.cikis') });
    expect(within(p).queryByRole('textbox')).toBeNull();
    expect(p.textContent).toContain('Firma alırsa satır son çıkış bekler.');
    fireEvent.click(dugme('Firma alır'));
    await kapandi();
    expect(yazilan()).toEqual([[BIRAK, { anahtarlar: ['fason:9'], tasima: 'firma' }]]);
  });

  it('son çıkış bekleyen kalemde taşıma sorulmaz, yalnız adet kesinleşir; uyarı görünür', async () => {
    const { p, yaz, dugme, yazilan } = await pencereAc(KALEM, { [`POST ${CIKIS}`]: () => json(200, { kalemId: 77, hareketIdler: [], uyarilar: ['ORN uyarı'] }) });
    expect(within(p).queryByRole('button', { name: 'Biz götürürüz' })).toBeNull();
    yaz('4');
    fireEvent.click(dugme('Gönder'));
    await kapandi();
    expect(yazilan()).toEqual([[CIKIS, { adet: 4 }]]);
    expect(await screen.findByText('ORN uyarı')).toBeTruthy();
  });

  it('gidişi önceden yazılmış kalemin adedi değişmez; adedi bilinmeyen kalemde adet uydurulmaz', async () => {
    const sabit = await pencereAc({ ...KALEM, adetSabit: true, adet: 4 });
    expect(within(sabit.p).queryByRole('textbox')).toBeNull();
    expect(sabit.p.textContent).toContain('Bu gidiş daha önce yazılmış; aynı adetle çıkar.');
    fireEvent.click(sabit.dugme('Gönder'));
    await kapandi();
    expect(sabit.yazilan()).toEqual([[CIKIS, { adet: 4 }]]);
    cleanup();
    const bilinmez = await pencereAc({ ...KALEM, adet: null });
    expect(bilinmez.p.textContent).not.toContain('Gidecek adet');
    fireEvent.click(bilinmez.dugme('Gönder'));
    await kapandi();
    expect(bilinmez.yazilan()).toEqual([[CIKIS, {}]]);
  });

  it('4746: ürün çıkışında adet yazılır, kalanı söyler; adedi bilinmeyen erken çıkışta boş bırakılabilir', async () => {
    const URUN: FasonGonderimi = { birak: null, kalemId: 77, emir: 'ORN-UE-9', parca: 'ORN Flanş', firma: 'ORN Müşteri', adet: 10, adetSabit: false, erken: false, urun: true };
    const u = await pencereAc(URUN, BASARILI, DEPOCU, 'Sevk et');
    expect(u.alan().value).toBe('10');
    expect(u.p.textContent).not.toContain('Sipariş');
    u.yaz('11');
    expect(u.dugme('Sevk et').disabled).toBe(true);
    u.yaz('6');
    expect(u.p.textContent).toContain('Kalan 4 adet "Sevkiyata bırakılacak" olarak bu listede bekler.');
    fireEvent.click(u.dugme('Sevk et'));
    await kapandi();
    expect(u.yazilan()).toEqual([[CIKIS, { adet: 6 }]]);
    expect(await screen.findByText('6 adet sevk edildi · ORN Müşteri')).toBeTruthy();
    for (const [metin, govde] of [['', {}], ['2', { adet: 2 }]] as const) {
      cleanup();
      const erken = await pencereAc({ ...URUN, adet: null, erken: true }, BASARILI, DEPOCU, 'Sevk et');
      erken.yaz('0');
      expect(erken.dugme('Sevk et').disabled).toBe(true);
      erken.yaz(metin);
      fireEvent.click(erken.dugme('Sevk et'));
      await kapandi();
      expect(erken.yazilan()).toEqual([[CIKIS, govde]]);
    }
  });

  it('bırakıldıktan sonra çıkış yazılamazsa bunu söyler ve kapanır; bırakma yazılamazsa adet durur', async () => {
    const red = { kod: 'CAKISMA', mesaj: 'Gidecek adet değişti: ekranda 15, şimdi 12. Listeyi yenileyin.' };
    const yarim = await pencereAc(G, { ...BASARILI, [`POST ${CIKIS}`]: () => json(409, red) });
    fireEvent.click(yarim.dugme('Firma alır'));
    await kapandi();
    expect(await screen.findByText(/^Sevkiyata bırakıldı, çıkış yazılamadı: Gidecek adet değişti: ekranda 15, şimdi 12\./)).toBeTruthy();
    cleanup();
    const hic = await pencereAc(G, { ...BASARILI, [`POST ${BIRAK}`]: () => json(400, { kod: 'GECERSIZ', mesaj: 'ORN bırakma hatası' }) });
    hic.yaz('10');
    fireEvent.click(hic.dugme('Firma alır'));
    expect(await screen.findByText(/ORN bırakma hatası/)).toBeTruthy();
    expect(hic.alan().value).toBe('10');
    expect(hic.yazilan().map(([yol]) => yol)).toEqual([BIRAK]);
  });

  it('satırdan: siparişsiz satırın no\'su emrindir, Sipariş yok yazar; bırakılacak parçası olmayan satır pencere açmaz', () => {
    const s = { no: 'ORN-UE-9', malzeme: 'ORN Flanş', nereye: 'ORN Kaplama', miktar: '15', durum: 'Gidecek', birak: 'fason:9', emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 30 } } as IsSatiri;
    expect(isSatirindanGonderim(s, null)).toEqual({ ...G, siparis: null });
    expect(isSatirindanGonderim({ ...s, no: 'ORN-SA-1', durum: 'Erken', adetSabit: true }, 77)).toEqual({ ...KALEM, erken: true, adetSabit: true });
    expect(isSatirindanGonderim({ ...s, birak: null }, null)).toBeNull();
  });
});

describe('4819 siparişten fazla çıkış', () => {
  const URUN: FasonGonderimi = { birak: null, kalemId: 77, emir: 'ORN-UE-9', parca: 'ORN Flanş', firma: 'ORN Müşteri', adet: 13, adetSabit: false, erken: false, urun: true };
  const soru = (fazla: number) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Siparişten fazla sevk onay ister.', ayrinti: { fazlaSevk: [{
    satirId: 31, takvimId: null, siparisNo: 'ORN-SIP-1', kalemSira: 1, teslimSira: null, teslimSayisi: 0, birim: 'adet', siparis: 10, onceki: 0, simdiki: 10 + fazla, satirdaSayilan: 0, fazla,
  }] } });
  // Sunucu, gövdedeki onay `fazla`yı karşılayana kadar sorar.
  const sorar = (...fazlalar: number[]) => {
    let i = 0;
    return () => (i < fazlalar.length ? soru(fazlalar[i++]!) : json(200, { kalemId: 77, hareketIdler: [7] }));
  };
  const onayi = (fazla: number) => [{ satirId: 31, takvimId: null, fazla }];
  const soruPenceresi = () => screen.findByRole('dialog', { name: 'Siparişten fazla sevk' });

  it('fazla sorulur; vazgeçince pencere açık kalır ve adet azaltılabilir; onaylanınca görülen fazlayla çıkar, büyüyen fazla yeniden sorulur', async () => {
    const u = await pencereAc(URUN, { [`POST ${CIKIS}`]: sorar(3, 3, 5) }, DEPOCU, 'Sevk et');
    fireEvent.click(u.dugme('Sevk et'));
    const ilk = await soruPenceresi();
    expect(ilk.textContent).toContain('ORN-SIP-1 kalem 1');
    expect(ilk.textContent).toContain('Vazgeçerseniz çıkış yapılmaz.');
    fireEvent.click(within(ilk).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Siparişten fazla sevk' })).toBeNull());
    await waitFor(() => expect(u.dugme('Sevk et').disabled).toBe(false));
    expect(u.alan().value).toBe('13');
    expect(screen.queryByText(/Kaydedilemedi|sevk edildi|onay ister/)).toBeNull();
    fireEvent.click(u.dugme('Sevk et'));
    fireEvent.click(within(await soruPenceresi()).getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Siparişten fazla sevk' }).textContent).toContain('5 adet'));
    fireEvent.click(within(await soruPenceresi()).getByRole('button', { name: 'Yine de sevk et' }));
    await kapandi();
    expect(u.yazilan()).toEqual([[CIKIS, { adet: 13 }], [CIKIS, { adet: 13 }], [CIKIS, { adet: 13, fazlaOnayi: onayi(3) }], [CIKIS, { adet: 13, fazlaOnayi: onayi(5) }]]);
    expect(await screen.findByText('13 adet sevk edildi · ORN Müşteri')).toBeTruthy();
  });

  it('Risk K4: bırak ve gönderde onaydan sonra yalnız çıkış yinelenir; vazgeçilirse bırakılmış kaldığı söylenir', async () => {
    const BIRAKILACAK: FasonGonderimi = { ...URUN, kalemId: null, birak: 'urun:9' };
    const birakma = { [`POST ${BIRAK}`]: () => json(200, { kalemIdleri: [77] }) };
    const u = await pencereAc(BIRAKILACAK, { ...birakma, [`POST ${CIKIS}`]: sorar(3) }, DEPOCU, 'Sevk et');
    fireEvent.click(u.dugme('Firma alır'));
    fireEvent.click(within(await soruPenceresi()).getByRole('button', { name: 'Yine de sevk et' }));
    await kapandi();
    expect(u.yazilan()).toEqual([[BIRAK, { anahtarlar: ['urun:9'], tasima: 'firma' }], [CIKIS, { adet: 13 }], [CIKIS, { adet: 13, fazlaOnayi: onayi(3) }]]);
    cleanup();

    const v = await pencereAc(BIRAKILACAK, { ...birakma, [`POST ${CIKIS}`]: sorar(3) }, DEPOCU, 'Sevk et');
    fireEvent.click(v.dugme('Firma alır'));
    const p = await soruPenceresi();
    expect(p.textContent).toContain('Vazgeçerseniz çıkış yapılmaz; parça sevkiyata bırakılmış kalır.');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await kapandi();
    expect(v.yazilan()).toHaveLength(2);
    expect(await screen.findByText('Sevkiyata bırakıldı, çıkış yapılmadı. Satırdaki "Sevk et" ile çıkarabilirsiniz.')).toBeTruthy();
  });
});
