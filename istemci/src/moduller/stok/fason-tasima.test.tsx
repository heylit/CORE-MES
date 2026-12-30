import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakiyeSatiri, FasonTasimaCevabi, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { MUDUR, ac, json, sunucuKur } from './test-ortak.tsx';
import { okutulanBirakmalar, okutulanParca } from './fason-teslim-kurallar.ts';
import { fasonsuzKalan } from './KonumAyrinti.tsx';

// 5031: fasona gidecek parçanın sevkiyat alanına alınması ve alan ekranının iki bölümü. Veriler uydurmadır (ORN-).
describe('Fasona gidecek parça sevkiyat alanına', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const kaynak = { konumId: 7, istasyonId: null, ad: 'ORN Torna 1', malzemeId: 51, statuId: null, dallar: [], kalan: 7, birakilabilir: 7, alinir: true };
  const ALAN = { konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' };
  const bilgi = (o: Partial<FasonTasimaCevabi> = {}): FasonTasimaCevabi => ({
    isEmriId: 70, uretimEmriId: 9, emirNo: 'ORN-UE-9', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Fason', alanda: 0, kaynaklar: [kaynak], alanlar: [ALAN], birakmalar: [], teslimAlir: true, ...o,
  });
  const OKU = 'GET /stok/fason-adimlari/70/tasima';
  const YAZ = 'POST /stok/fason-adimlari/70/alana-tasi';
  const YAZILDI = { teslimler: [], birakmaId: null, etiketler: [], uyari: null };
  const pencere = async () => { ac('/stok?pencere=fason-alana&fasonIsEmri=70'); return within(await screen.findByRole('dialog')); };

  it('kalan adet hazır gelir; gövde ekranın gördüğü kalanı taşır', async () => {
    const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi()), [YAZ]: () => json(200, YAZILDI) });
    const p = await pencere();
    const adet = await p.findByLabelText<HTMLInputElement>('Adet');
    expect(adet.value).toBe('7');
    expect(p.getByText('Sevkiyat alanı, ORN-B1 L2-M3')).toBeTruthy();
    fireEvent.change(adet, { target: { value: '8' } });
    expect(p.getByRole('button', { name: 'Sevkiyat alanına al' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(adet, { target: { value: '3' } });
    fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına al' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol.endsWith('/alana-tasi'))).toBe(true));
    expect(istekler.find((i) => i.yol.endsWith('/alana-tasi'))!.govde).toMatchObject({ kaynakKonumId: 7, malzemeId: 51, statuId: null, hedefKonumId: 90, adet: 3, gorulenKalan: 7, birakilmislar: true });
  });

  it('iki yerde duran parçada depo ilk yeri görür; seçilen yer liste değişince kaymaz', async () => {
    let ilkVar = true;
    const ikinci = { ...kaynak, konumId: 8, ad: 'ORN Torna 2', kalan: 5 };
    const istekler = sunucuKur(MUDUR, {
      [OKU]: () => json(200, bilgi({ kaynaklar: ilkVar ? [kaynak, ikinci, { ...kaynak, konumId: 9, ad: 'ORN Torna 3', kalan: 2 }] : [ikinci, { ...kaynak, konumId: 9, ad: 'ORN Torna 3', kalan: 2 }] })),
      [YAZ]: () => { if (ilkVar) { ilkVar = false; return json(409, { kod: 'CAKISMA', mesaj: 'Adet değişti.' }); } return json(200, YAZILDI); },
    });
    const p = await pencere();
    const nereden = await p.findByLabelText<HTMLSelectElement>('Nereden');
    expect(nereden.selectedOptions[0]!.textContent).toBe('ORN Torna 1 · 7 adet');
    fireEvent.change(nereden, { target: { value: [...nereden.options].find((o) => o.textContent.startsWith('ORN Torna 2'))!.value } });
    expect(p.getByLabelText<HTMLInputElement>('Adet').value).toBe('5');
    expect(p.getByText('ORN Torna 2 · 5 adet', { selector: '.tc-stok-not' })).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına al' }));
    await waitFor(() => expect(p.getByLabelText<HTMLSelectElement>('Nereden').options).toHaveLength(2));
    fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına al' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { kaynakKonumId: number }).kaynakKonumId)).toEqual([8, 8]);
  });

  it('başkası az önce taşıdıysa pencere açık kalır ve yeni kalanı gösterir', async () => {
    let kalan = 7;
    sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ kaynaklar: [{ ...kaynak, kalan }], alanda: 7 - kalan })), [YAZ]: () => { kalan = 4; return json(409, { kod: 'CAKISMA', mesaj: 'Burada şimdi 4 adet var.' }); } });
    const p = await pencere();
    fireEvent.click(await p.findByRole('button', { name: 'Sevkiyat alanına al' }));
    await waitFor(() => expect(p.getByLabelText<HTMLInputElement>('Adet').value).toBe('4'));
  });
  it('5415: reddedilen taşımada kişinin yazdığı adet durur, yerdekinin tamamına dönmez', async () => {
    let kalan = 7;
    sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ kaynaklar: [{ ...kaynak, kalan }] })), [YAZ]: () => { kalan = 6; return json(409, { kod: 'CAKISMA', mesaj: 'Burada şimdi 6 adet var.' }); } });
    const p = await pencere();
    fireEvent.change(await p.findByLabelText('Adet'), { target: { value: '3' } });
    fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına al' }));
    expect(await p.findByText('ORN Torna 1 · 6 adet')).toBeTruthy();
    expect(p.getByLabelText<HTMLInputElement>('Adet').value).toBe('3');
  });

  it('birden çok sevkiyat alanında kişi seçer; alan yoksa, parça alandaysa ve yetki yoksa neden yazar', async () => {
    sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ alanlar: [ALAN, { ...ALAN, konumId: 91, alanId: 16, kod: 'ALAN-16', yer: null }] })) });
    const p = await pencere();
    expect((await p.findByRole('button', { name: 'Sevkiyat alanına al' })).hasAttribute('disabled')).toBe(true);
    const nereye = await p.findByLabelText<HTMLSelectElement>('Nereye');
    expect([...nereye.options].map((x) => x.textContent)).toEqual(['Sevkiyat alanı seçin', 'Sevkiyat alanı · ALAN-15 · ORN-B1 L2-M3', 'Sevkiyat alanı · ALAN-16']);
    fireEvent.change(nereye, { target: { value: '90' } });
    expect(p.getByText('Sevkiyat alanı, ORN-B1 L2-M3')).toBeTruthy();
    fireEvent.change(nereye, { target: { value: '91' } });
    expect(p.getByRole('button', { name: 'Sevkiyat alanına al' }).hasAttribute('disabled')).toBe(false);
    const durumlar: [Partial<FasonTasimaCevabi>, RegExp][] = [
      [{ alanlar: [] }, /çizili sevkiyat alanı yok/], [{ kaynaklar: [], alanda: 7 }, /7 adet zaten sevkiyat alanında/], [{ kaynaklar: [{ ...kaynak, alinir: false }] }, /yetkiniz yok/],
    ];
    for (const [o, metin] of durumlar) {
      cleanup();
      sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi(o)) });
      const q = await pencere();
      expect((await q.findByRole('alert')).textContent).toMatch(metin);
    }
  });

  const birakma = (o: Partial<FasonTasimaCevabi['birakmalar'][number]> = {}): FasonTasimaCevabi['birakmalar'][number] => ({
    id: 301, no: 'ORN-FD-1', konumId: 7, istasyonId: 2, yerAd: 'ORN Tesviye', malzemeId: 51, statuId: null, hedef: null, ilkAdet: 4, adet: 4, alinan: 0, eksikNedeni: null, kisiAd: 'ORN Operatör',
    zaman: '2026-12-28T07:00:00Z', etiketler: ['ORN-ET-1'], geriCekilir: false, alinir: true, lotlar: ['ORN-LT-1'], lotsuz: false, ...o,
  });
  describe('5415: bırakılan parçayı depo teslim alır', () => {
    const AL = 'POST /stok/fason-devirleri/301/teslim-al';
    const alPenceresi = async () => { ac('/stok?pencere=fason-teslim&fasonIsEmri=70'); return within(await screen.findByRole('dialog')); };
    const okut = (p: Awaited<ReturnType<typeof alPenceresi>>, kod: string) => {
      const alanKutusu = p.getByRole<HTMLInputElement>('textbox', { name: /Kod/ });
      fireEvent.change(alanKutusu, { target: { value: kod } });
      fireEvent.submit(alanKutusu.closest('form')!);
    };

    it('etiket okutulunca bırakma seçilir; gövde okutulduğunu, görülen adedi ve alanı taşır', async () => {
      const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: [birakma({ id: 300, lotlar: ['ORN-LT-9'], etiketler: ['ORN-ET-9'], yerAd: 'ORN Torna' }), birakma()] })), [AL]: () => json(200, YAZILDI) });
      const p = await alPenceresi();
      await p.findByLabelText('Hangi parça');
      expect(p.queryByLabelText('Gördüğünüz adet')).toBeNull();
      okut(p, 'CM1/MLZ:51/UE:9/ADT:4/OP:20/LOT:ORN-BASKA');
      expect(await p.findByText(/Bu işin etiketi değil/)).toBeTruthy();
      okut(p, 'CM1/MLZ:51/UE:9/ADT:4/OP:20/LOT:ORN-LT-1');
      expect(await p.findByText('Etiket okutuldu')).toBeTruthy();
      expect(p.getByText('ORN Tesviye: 4 adet çıkış alanında, depo alacak')).toBeTruthy();
      expect(p.getByLabelText<HTMLInputElement>('Gördüğünüz adet').value).toBe('4');
      fireEvent.click(p.getByRole('button', { name: '4 adet teslim al' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ alinan: 4, gorulenKalan: 4, neden: null, okutuldu: true, hedefKonumId: 90 });
    });

    it('eksik alınca neden seçilmeden yazılmaz; etiket okutulmadan alınan elle yazılır', async () => {
      const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: [birakma({ hedef: { konumId: 90, ad: 'Sevkiyat alanı', yer: null } })] })), [AL]: () => json(200, YAZILDI) });
      const p = await alPenceresi();
      const adet = await p.findByLabelText('Gördüğünüz adet');
      const dugme = () => p.getByRole('button', { name: /teslim al|elle al|Alınamadığını kaydet/i });
      expect(dugme().textContent).toBe('4 adedi elle al');
      expect(p.getByText('Etiket okutulmadı; elle alındığı kayda yazılır.')).toBeTruthy();
      fireEvent.change(adet, { target: { value: '5' } });
      expect(dugme().hasAttribute('disabled')).toBe(true);
      fireEvent.change(adet, { target: { value: '0' } });
      expect([dugme().textContent, dugme().hasAttribute('disabled')]).toEqual(['Alınamadığını kaydet', true]);
      expect(p.getByText('Kalan 4 adet operatörde açık kalır.')).toBeTruthy();
      fireEvent.change(p.getByLabelText('Neden eksik'), { target: { value: 'Yerinde yok' } });
      fireEvent.click(dugme());
      await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
      expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ alinan: 0, gorulenKalan: 4, neden: 'Yerinde yok', okutuldu: false, hedefKonumId: 90 });
      expect(await screen.findByText('Parça alınmadı; nedeniyle kaydedildi, sorumlusu operatör.')).toBeTruthy();
    });

    it('Test G2: iki lotlu bırakmada okutulan etiketlerin lotları okutma sırasıyla gider; okutulmazsa hangi lotun alınacağını yazar', async () => {
      const iki = birakma({ lotlar: ['ORN-LT-1', 'ORN-LT-2'], etiketler: ['ORN-ET-1', 'ORN-ET-2'] });
      const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: [iki] })), [AL]: () => json(200, YAZILDI) });
      const p = await alPenceresi();
      fireEvent.change(await p.findByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
      expect(p.getByText('Aldığınız parçanın etiketini okutun; okutulmazsa önce ORN-LT-1 lotu alınır.')).toBeTruthy();
      for (const kod of ['CM1/MLZ:51/UE:9/ADT:2/OP:20/LOT:ORN-LT-2', 'CM1/MLZ:51/UE:9/ADT:2/OP:20/LOT:ORN-LT-2', 'ORN-ET-1']) okut(p, kod);
      expect(await p.findByText('Önce etiketini okuttuğunuz lot alınır.')).toBeTruthy();
      fireEvent.change(p.getByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
      fireEvent.change(p.getByLabelText('Neden eksik'), { target: { value: 'Yerinde eksik' } });
      fireEvent.click(p.getByRole('button', { name: '2 adet teslim al' }));
      await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
      expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ alinan: 2, okutulanlar: ['ORN-LT-2', 'ORN-ET-1'], okutuldu: true });
      expect([okutulanParca('CM1/MLZ:51/UE:9/ADT:2/OP:20', iki), okutulanParca('ORN-BASKA', iki)]).toEqual([null, null]);
    });

    it('ret gelince yazılan adet ve neden durur; ikinci basış görülmeyen parçayı almaz', async () => {
      let adet = 7;
      const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: [birakma({ adet })] })), [AL]: () => { adet = adet === 7 ? 6 : 4; return json(409, { kod: 'CAKISMA', mesaj: 'Bırakılan adet değişti.' }); } });
      const p = await alPenceresi();
      fireEvent.change(await p.findByLabelText('Gördüğünüz adet'), { target: { value: '5' } });
      fireEvent.change(p.getByLabelText('Neden eksik'), { target: { value: 'Yerinde eksik' } });
      fireEvent.click(p.getByRole('button', { name: '5 adedi elle al' }));
      expect(await p.findByText('Kalan 1 adet operatörde açık kalır.')).toBeTruthy();
      expect([p.getByLabelText<HTMLInputElement>('Gördüğünüz adet').value, p.getByLabelText<HTMLSelectElement>('Neden eksik').value]).toEqual(['5', 'Yerinde eksik']);
      fireEvent.click(p.getByRole('button', { name: '5 adedi elle al' }));
      expect(await p.findByText('4 adet bırakılmış.')).toBeTruthy();
      expect(p.getByRole('button', { name: 'Teslim al' }).hasAttribute('disabled')).toBe(true);
      expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toMatchObject([{ alinan: 5, gorulenKalan: 7, neden: 'Yerinde eksik' }, { alinan: 5, gorulenKalan: 6, neden: 'Yerinde eksik' }]);
    });

    it('seçilen bırakma ret sırasında kalkarsa öteki kendiliğinden seçilmez; kişi yeniden seçmeden hiçbir şey yazılmaz', async () => {
      const [secilen, oteki] = [birakma({ adet: 3 }), birakma({ id: 302, adet: 3, yerAd: 'ORN Torna', etiketler: ['ORN-ET-2'], lotlar: ['ORN-LT-2'] })];
      for (const ilk of [[secilen, oteki], [secilen]]) {
        let kalan = ilk;
        const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: kalan })), [AL]: () => { kalan = [oteki]; return json(409, { kod: 'CAKISMA', mesaj: 'Bu bırakmada bekleyen parça kalmadı.' }); } });
        const p = await alPenceresi();
        if (ilk.length > 1) fireEvent.change(await p.findByLabelText('Hangi parça'), { target: { value: String(secilen.id) } });
        fireEvent.change(await p.findByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
        fireEvent.change(p.getByLabelText('Neden eksik'), { target: { value: 'Yerinde eksik' } });
        fireEvent.click(p.getByRole('button', { name: '2 adedi elle al' }));
        expect(await p.findByText(/Seçtiğiniz parça az önce alınmış ya da geri çekilmiş/)).toBeTruthy();
        expect([p.getByLabelText<HTMLSelectElement>('Hangi parça').value, p.queryByLabelText('Gördüğünüz adet')]).toEqual(['', null]);
        expect(p.getByRole('button', { name: 'Teslim al' }).hasAttribute('disabled')).toBe(true);
        fireEvent.change(p.getByLabelText('Hangi parça'), { target: { value: '302' } });
        expect(p.getByLabelText<HTMLInputElement>('Gördüğünüz adet').value).toBe('3');
        expect([p.queryByLabelText('Neden eksik'), p.queryByText(/Seçtiğiniz parça az önce/)]).toEqual([null, null]);
        expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
        fireEvent.click(p.getByRole('button', { name: '3 adedi elle al' }));
        await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
        const [once, sonra] = istekler.filter((i) => i.yontem === 'POST').map((i) => ({ yol: i.yol, ...(i.govde as { kaynakKimligi: string; alinan: number }) }));
        expect([sonra!.yol.includes('/302/'), sonra!.alinan, sonra!.kaynakKimligi === once!.kaynakKimligi]).toEqual([true, 3, false]);
        cleanup();
      }
    });

    it('alınacak parça kalmadıysa ve çizili alan yoksa neden yazar', async () => {
      for (const [o, metin] of [[{ birakmalar: [] }, /kalmadı/], [{ birakmalar: [birakma({ alinir: false })] }, /kalmadı/], [{ birakmalar: [birakma()], alanlar: [] }, /Teslim alınamaz/]] as [Partial<FasonTasimaCevabi>, RegExp][]) {
        sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi(o)) });
        const p = await alPenceresi();
        expect((await p.findByRole('alert')).textContent).toMatch(metin);
        expect(p.getByRole('button', { name: 'Teslim al' }).hasAttribute('disabled')).toBe(true);
        cleanup();
      }
    });

    it('okutulan etiket lotuyla, lotu yazmıyorsa emriyle, elle yazılan numara etiket numarasıyla bulunur', () => {
      const d = { uretimEmriId: 9, birakmalar: [birakma(), birakma({ id: 302, lotlar: ['ORN-LT-2'], etiketler: ['ORN-ET-2'] }), birakma({ id: 303, malzemeId: 52, etiketler: [] })] };
      const idler = (kod: string) => okutulanBirakmalar(kod, d).map((b) => b.id);
      expect(idler('CM1/MLZ:51/UE:9/LOT:orn-lt-1')).toEqual([301]);
      expect(idler('CM1/RP:77/UE:9/LOT:ORN-LT-1')).toEqual([301, 303]);
      expect(idler('CM1/MLZ:51/UE:9/ADT:4')).toEqual([301, 302]);
      expect(idler('CM1/MLZ:51/UE:8/ADT:4')).toEqual([]);
      expect(idler(' orn-et-2 ')).toEqual([302]);
      expect([idler('MLZ:51'), idler('ORN')]).toEqual([[], []]);
    });

    it('5703: eskiden basılmış, lot yazan etiket lotsuz bırakmayı da bulur; yanında o lotun bırakması varsa kişi seçer', () => {
      const lotsuz = birakma({ id: 304, lotlar: [], lotsuz: true, etiketler: ['ORN-ET-4'] });
      const idler = (kod: string, ...l: ReturnType<typeof birakma>[]) => okutulanBirakmalar(kod, { uretimEmriId: 9, birakmalar: l }).map((b) => b.id);
      const eski = 'CM1/MLZ:51/UE:9/ADT:4/OP:20/LOT:ORN-LT-1';
      expect(idler(eski, lotsuz)).toEqual([304]);
      expect(idler(eski, birakma(), lotsuz)).toEqual([301, 304]);
      expect(idler('CM1/MLZ:51/UE:8/LOT:ORN-LT-1', lotsuz)).toEqual([]);
      expect(idler('CM1/MLZ:52/UE:9/LOT:ORN-LT-1', lotsuz)).toEqual([]);
      expect(idler('CM1/MLZ:51/UE:9/ADT:4/OP:20', birakma(), lotsuz)).toEqual([301, 304]);
      expect(okutulanParca(eski, lotsuz)).toBeNull();
    });

    it('5703: bir kısmının lotu bilinmeyen bırakma bunu yazar; eksik alınırken etiket numarası istenir ve yazılan numara gider', async () => {
      const karisik = birakma({ lotsuz: true, etiketler: ['ORN-ET-1', 'ORN-ET-2'] });
      const istekler = sunucuKur(MUDUR, { [OKU]: () => json(200, bilgi({ birakmalar: [karisik] })), [AL]: () => json(200, YAZILDI) });
      const p = await alPenceresi();
      expect(await p.findByText('ORN-LT-1, lotu bilinmeyen parça')).toBeTruthy();
      okut(p, 'CM1/MLZ:51/UE:9/ADT:2/OP:20');
      fireEvent.change(p.getByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
      expect(p.getByText('Bir kısmının lotu bilinmiyor. Doğru parça düşsün diye etiketteki ET- numarasını yukarıdaki Kod alanına yazın.')).toBeTruthy();
      okut(p, 'ORN-ET-2');
      expect(await p.findByText('Önce etiketini okuttuğunuz parça alınır.')).toBeTruthy();
      fireEvent.change(p.getByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
      fireEvent.change(p.getByLabelText('Neden eksik'), { target: { value: 'Yerinde eksik' } });
      fireEvent.click(p.getByRole('button', { name: '2 adet teslim al' }));
      await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
      expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ alinan: 2, okutulanlar: ['ORN-ET-2'] });
    });
  });

  it('alan ekranında fasona gidecek ayrı bölümdedir; satırın kalanı müşteriye gidecek bölümünde kalır', async () => {
    const satir = (id: number, miktar: string): BakiyeSatiri => ({
      id, malzemeId: 51, malzemeAd: 'ORN Flanş', konumId: 90, konumKod: 'ORN-SVK', partiId: id, partiEtiketi: `ORN-LOT-${String(id)}`, miktar, ilkGiris: '2026-12-20T08:00:00Z', ambalaj: null, statuId: null,
    });
    const fasonlar: NonNullable<KonumAyrintiCevabi['fasonlar']> = [
      { bakiyeId: 1, miktar: '4', emirNo: 'ORN-UE-9', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Fason', kapali: false },
      { bakiyeId: 2, miktar: '2', emirNo: 'ORN-UE-10', opNo: null, adim: null, firmaAd: null, kapali: true },
    ];
    const bakiyeler = [satir(1, '7'), satir(2, '2'), satir(3, '5')];
    expect(fasonsuzKalan(bakiyeler, fasonlar).map((b) => [b.id, b.miktar])).toEqual([[1, '3'], [3, '5']]);
    const konum: KonumAyrintiCevabi = {
      konum: { id: 90, kod: 'ORN-SVK', tur: 'sevkiyat', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 3, haritaGozId: null, haritaAlanId: null, surum: 1 } as KonumAyrintiCevabi['konum'],
      raf: null, bakiyeler, haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90, fasonlar,
    };
    sunucuKur(MUDUR, { 'GET /stok/konumlar/90': () => json(200, konum) });
    ac('/stok/konumlar/90');
    const fason = await screen.findByRole('table', { name: 'Fasona gidecek' });
    expect(within(fason).getByText('OP 20 ORN Kaplama')).toBeTruthy();
    expect(within(fason).getByText('Fasonu kalktı')).toBeTruthy();
    const kalan = screen.getByRole('table', { name: 'Gözdeki stok' });
    expect(within(kalan).queryByText('ORN-LOT-2')).toBeNull();
    expect(within(kalan).getByText('ORN-LOT-1')).toBeTruthy();
    // Sayımda iki parça da görünür ama miktarı yazmaz; sayım satırı ayrı tablodadır.
    fireEvent.click(screen.getByRole('tab', { name: 'Sayım' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kör sayım' }));
    const sayimda = await screen.findByRole('table', { name: 'Fasona gidecek' });
    expect(within(sayimda).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Malzeme', 'Lot', 'Üretim emri', 'Fason', 'Firma']);
    expect(await screen.findByLabelText(/^Sayılan ORN Flanş ORN-LOT-2/)).toBeTruthy();
    expect(sayimda.textContent).not.toMatch(/[42] ?adet/);
  });

  it('alanda yalnız fasona gidecek parça varken alan boş denmez', async () => {
    const konum: KonumAyrintiCevabi = {
      konum: { id: 90, kod: 'ORN-SVK', tur: 'sevkiyat', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1 } as KonumAyrintiCevabi['konum'],
      raf: null, haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
      bakiyeler: [{ id: 1, malzemeId: 51, malzemeAd: 'ORN Flanş', konumId: 90, konumKod: 'ORN-SVK', partiId: 1, partiEtiketi: 'ORN-LOT-1', miktar: '4', ilkGiris: '2026-12-20T08:00:00Z', ambalaj: null, statuId: null }],
      fasonlar: [{ bakiyeId: 1, miktar: '4', emirNo: 'ORN-UE-9', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Fason', kapali: false }],
    };
    sunucuKur(MUDUR, { 'GET /stok/konumlar/90': () => json(200, konum) });
    ac('/stok/konumlar/90');
    expect(await screen.findByText('Müşteriye gidecek parça yok.')).toBeTruthy();
    expect(screen.queryByText('Bu konum boş.')).toBeNull();
  });
});
