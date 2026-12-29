import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { AraclaGonderPenceresi } from './AraclaGonder.tsx';
import { useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { enCokGidecek, gidecekMalzemeler, istasyondanAlinacak, teslimEngeli } from './gonderim.ts';
import { useIslem } from './ortak.tsx';
import { DEPOCU, acEkran, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5415 D8.7: teslim alınmamış parça gönderim penceresinde teslim alınır. Veriler uydurmadır.
const TESLIM: NonNullable<DepoGonderimBilgisi['teslim']> = {
  alir: true, siralar: [[{ istasyonda: false, adet: 4 }, { istasyonda: true, adet: 3 }]], yerler: [{ yer: 'Çıkış alanı: ORN Torna 1', adet: 2, birakan: 'ORN Operatör' }, { yer: 'ORN Torna 1 (bırakılmadı)', adet: 1, birakan: null }],
};
const G: FasonGonderimi = { birak: 'fason:9', kalemId: null, emir: 'ORN-UE-9-30', parca: 'ORN Flanş', firma: 'ORN Kaplama', siparis: null, adet: 7, adetSabit: false, erken: false };
const SEVKIYATCI = { ...DEPOCU, islemler: DEPOCU.islemler.filter((i) => i !== 'stok.transfer') };

function Ekran({ g }: { g: FasonGonderimi }) {
  const f = useFasonGonder();
  return <>{useIslem('sayfa.stok') && <button onClick={() => f.ac(g)}>Aç</button>}{f.pencere}</>;
}
async function pencereAc(ek: Partial<DepoGonderimBilgisi>, kisi: typeof DEPOCU = DEPOCU) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma', teslim: TESLIM, ...ek })), 'GET /sevkiyat/soforler': () => json(200, { soforler: [], sonSoforler: [] }),
    'POST /stok/depo-gonderim': () => json(200, { kalemId: 77, hareketIdler: [7] }),
  });
  acEkran(<Ekran g={G} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
  const p = await screen.findByRole('dialog', { name: 'Fasona gönder' });
  await within(p).findByRole('radio', { name: 'Firma alır' });
  return {
    p, yazilan: () => istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde), dugmeler: () => [...p.querySelectorAll('.tc-pencere-alt button')].map((b) => b.textContent),
    dugme: (ad: string) => within(p).getByRole<HTMLButtonElement>('button', { name: ad }), yaz: (m: string) => fireEvent.change(within(p).getByRole('textbox', { name: /Gidecek adet/ }), { target: { value: m } }),
  };
}

describe('teslim al ve gönder', () => {
  it('istasyondan alınacak adet: sunucunun verdiği sırayla, önündeki yetiyorsa sıfır, adet bilinmiyorsa istasyondakinin hepsi', () => {
    const b = { teslim: TESLIM };
    expect([4, 5, 7, 9, null].map((n) => istasyondanAlinacak(b, n))).toEqual([0, 1, 3, 3, 3]);
    expect(istasyondanAlinacak({ teslim: null }, 5)).toBe(0);
    // Sağlam parça istasyondayken alandaki şartlı sonra gider; birleştirmede en çok istasyondan alan dal sayılır.
    const [ist, depo] = [{ istasyonda: true, adet: 3 }, { istasyonda: false, adet: 4 }];
    expect([2, 4, null].map((n) => istasyondanAlinacak({ teslim: { ...TESLIM, siralar: [[ist, depo]] } }, n))).toEqual([2, 3, 3]);
    expect(istasyondanAlinacak({ teslim: { ...TESLIM, siralar: [[depo, ist], [ist, depo]] } }, 5)).toBe(3);
    expect([teslimEngeli(b, 3), teslimEngeli({ teslim: { ...TESLIM, alir: false } }, 0), teslimEngeli({ teslim: null }, 0)]).toEqual([null, null, null]);
    // Teslim almadan gidebilecek adet: birleştirmede en az veren dal belirler; istasyondaki öndeyse hiçbiri gidemez.
    const yetkisiz = (siralar: NonNullable<DepoGonderimBilgisi['teslim']>['siralar']) => teslimEngeli({ teslim: { ...TESLIM, alir: false, siralar } }, 3);
    expect(yetkisiz([[depo, ist], [{ istasyonda: false, adet: 2 }, ist]])).toBe('Şimdi en çok 2 adet gönderebilirsiniz; kalan 3 parçayı önce depo teslim almalı.');
    expect(yetkisiz([[ist, depo]])).toBe('Bu 3 parçayı önce depo teslim almalı. Teslim alma yetkiniz yok.');
  });
  it('düğme "Teslim al ve gönder" olur, parçanın yeri ve bırakan yazar; adet alandakine inince soru kalkar; tek istek gider', async () => {
    const x = await pencereAc({});
    expect(x.dugmeler()).toEqual(['Teslim al ve gönder']);
    expect(x.p.textContent).toContain('3 parça henüz teslim alınmadı.');
    expect(within(x.p).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Çıkış alanı: ORN Torna 1: 2 adet · bırakan ORN Operatör', 'ORN Torna 1 (bırakılmadı): 1 adet']);
    x.yaz('4');
    expect(x.dugmeler()).toEqual(['Gönder']);
    expect(x.p.textContent).not.toContain('teslim alınmadı');
    x.yaz('5');
    expect(x.p.textContent).toContain('1 parça henüz teslim alınmadı.');
    fireEvent.click(x.dugme('Teslim al ve gönder'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(x.yazilan()).toEqual([{ birak: 'fason:9', gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 5 }]);
  });
  it('ilk operasyonu fason işte gidecek malzeme, miktarı ve yeri yazar; adet azalınca baştan alınır, eksik söylenir', async () => {
    const malzemeler = [{ malzemeId: 4, ad: 'ORN-HM', birim: 'kg', adet: 9, miktar: '45', yeten: 6, kirmizi: '0', bekleyen: '0', yerler: [{ yer: null, parti: null, miktar: '5' }, { yer: 'A-01', parti: 'L-1', miktar: '15' }, { yer: 'A-02', parti: null, miktar: '10' }] }];
    const x = await pencereAc({ teslim: null, malzemeler });
    expect(x.p.textContent).toContain('Henüz gönderilmeyen 7 adet.');
    const satir = () => within(x.p).getAllByRole('listitem').map((l) => l.textContent);
    expect(x.dugmeler()).toEqual(['Gönder']);
    x.yaz('7');
    expect(satir()).toEqual(['ORN-HM 35 kg: işe verilmiş 5 kg, A-01 (L-1) 15 kg, A-02 10 kg5 kg boşta yok']);
    expect(x.p.textContent).toContain('Eksik malzemeyle de gönderebilirsiniz');
    x.yaz('3');
    expect(satir()).toEqual(['ORN-HM 15 kg: işe verilmiş 5 kg, A-01 (L-1) 10 kg']);
    expect(x.p.textContent).not.toContain('Eksik');
    expect(gidecekMalzemeler({}, 3)).toEqual([]);
    expect(gidecekMalzemeler({ malzemeler: [{ ...malzemeler[0]!, miktar: '2.997' }] }, 4)[0]!.miktar).toBe(1.332);
  });
  it('eksiği kırmızı ya da kararını bekleyen malzemeyse nedeni ve gidebilecek adedi yazar; yalnız adedi belirleyen malzemeye bakar', async () => {
    const m = (ek: object) => ({ malzemeId: 4, ad: 'ORN-HM', birim: 'kg', adet: 9, miktar: '45', yeten: 6, kirmizi: '0', bekleyen: '0', yerler: [1, 2, 3, 4].map((n) => ({ yer: `A-0${String(n)}`, parti: null, miktar: '7.5' })), ...ek });
    const x = await pencereAc({ teslim: null, malzemeler: [m({ kirmizi: '2', bekleyen: '2' })] });
    for (const y of ['2 kg kırmızı, 2 kg kararını bekliyor, 1 kg boşta yok', 'En çok 6 adet gönderilebilir.', 'A-04 7,5 kg']) expect(x.p.textContent).toContain(y);
    expect(within(x.p).getByText('1 yer daha göster').closest('details')!.open).toBe(false);
    expect(x.p.textContent).not.toContain('Eksik malzemeyle');
    x.yaz('6');
    expect(x.p.textContent).not.toMatch(/kırmızı|gönderilebilir/i);
    const kirmizi = m({ kirmizi: '10' });
    expect([enCokGidecek({ malzemeler: [kirmizi] }, 7), enCokGidecek({ malzemeler: [kirmizi, m({ yeten: 4 })] }, 7), enCokGidecek({ malzemeler: [kirmizi, m({ yeten: 9 })] }, null), enCokGidecek({}, 3)]).toEqual([6, null, 6, null]);
  });
  it('istasyondaki yerlerin en çok üçü yazılır, kalanı sayıyla', async () => {
    const x = await pencereAc({ teslim: { ...TESLIM, yerler: [1, 2, 3, 4, 5, 6].map((n) => ({ yer: `ORN Torna ${String(n)}`, adet: n, birakan: null })) } });
    expect(x.p.textContent).toContain('İstasyonda duranlar:');
    expect(within(x.p).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['ORN Torna 1: 1 adet', 'ORN Torna 2: 2 adet', 'ORN Torna 3: 3 adet', 've 3 yer daha']);
  });
  it('plan 47: pencere kapatılırsa hiçbir istek yazılmaz; bizim araçta plansız gönderim de teslim alır', async () => {
    const x = await pencereAc({ tasima: 'biz' });
    expect(x.dugmeler()).toEqual(['Teslim al ve plansız gönder']);
    fireEvent.click(within(x.p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(x.yazilan()).toEqual([]);
  });
  it('plan 42: teslim alma yetkisi olmayan istasyondakini gönderemez, nedeni yazar; alandakini gönderir', async () => {
    const x = await pencereAc({ teslim: { ...TESLIM, alir: false } }, SEVKIYATCI);
    expect([x.dugmeler(), x.dugme('Gönder').disabled]).toEqual([['Gönder'], true]);
    expect(x.p.textContent).toContain('Şimdi en çok 4 adet gönderebilirsiniz; kalan 3 parçayı önce depo teslim almalı.');
    x.yaz('4');
    expect(x.dugme('Gönder').disabled).toBe(false);
  });
  it('birlikte gönderimde her satır istasyondan alınacağını yazar; alınamayan satır çıkarılınca gönderim açılır', async () => {
    const ikinci: FasonGonderimi = { ...G, birak: 'fason:10', parca: 'ORN Kapak', adet: 2 };
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.plan-yaz', 'sevkiyat.onayla'] }, {
      'GET /stok/depo-gonderim?birak=fason%3A9': () => json(200, ornekGonderim({ teslim: TESLIM })), 'GET /stok/depo-gonderim?birak=fason%3A10': () => json(200, ornekGonderim({ teslim: { alir: false, siralar: [[{ istasyonda: true, adet: 2 }]], yerler: [] } })),
    });
    acEkran(<AraclaGonderPenceresi gonderimler={[G, ikinci]} kapat={() => undefined} />);
    const satirlar = within(await screen.findByRole('list', { name: 'Gönderilecek satırlar' }));
    await waitFor(() => expect(satirlar.getAllByRole('listitem')[0]!.textContent).toContain('3 parça istasyonda; gönderince teslim alınmış yazılır.'));
    expect(satirlar.getAllByRole('listitem')[1]!.textContent).toContain('Bu 2 parçayı önce depo teslim almalı.');
    fireEvent.click(screen.getByRole('button', { name: 'Gönderilemeyen 1 satırı çıkar' }));
    expect(satirlar.getAllByRole('listitem')).toHaveLength(1);
  });
});
