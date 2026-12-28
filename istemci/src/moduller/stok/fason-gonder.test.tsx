import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SoforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoGonderimBilgisi, DepoSevkSatiri, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { isSatirindanGonderim, sevkSatirindanGonderim, useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { useIslem } from './ortak.tsx';
import { DEPOCU, acEkran, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const GONDER = '/stok/depo-gonderim';
const BIRAK = '/sevkiyat/tum-isler/serbest-birak';
const G: FasonGonderimi = { birak: 'fason:9', kalemId: null, emir: 'ORN-UE-9-30', parca: 'ORN Flanş', firma: 'ORN Kaplama', siparis: 'ORN-SA-1', adet: 15, adetSabit: false, erken: false };
const KALEM: FasonGonderimi = { ...G, birak: null, kalemId: 77 };
const URUN: FasonGonderimi = { birak: null, kalemId: 77, emir: 'ORN-UE-9', parca: 'ORN Flanş', firma: 'ORN Müşteri', adet: 10, adetSabit: false, erken: false, urun: true };
const PLANCI = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sevkiyat.plan-yaz' as const] };
const ARACLAR = [{ id: 1, ad: 'ORN Kamyonet', plaka: 'ORN 01' }, { id: 2, ad: 'ORN Panelvan', plaka: null }];
const SECEN = { yer: 'satin-alma' as const, zaman: '2026-12-27T14:05:00+03:00', kisiAd: 'ORN Alımcı' };
const FIRMA = ornekGonderim({ tasima: 'firma', secen: SECEN });
const BIZ = ornekGonderim({ tasima: 'biz', secen: SECEN, araclar: ARACLAR });
const PLANDA = (is: Partial<NonNullable<DepoGonderimBilgisi['is']>> = {}): DepoGonderimBilgisi => ({
  ...BIZ, is: { id: 5, tarih: '2026-12-28', belgeNo: null, arac: ARACLAR[0]!, sofor: null, onayli: false, firmaEngeli: null, bizdeKalir: true, ...is },
});
const SOFORLER: SoforlerCevabi = { soforler: [{ id: 7, ad: 'ORN Şoför A', yok: false }, { id: 8, ad: 'ORN Şoför B', yok: true }], sonSoforler: [{ aracId: 2, kisiId: 7 }] };

function Ekran({ g }: { g: FasonGonderimi }) {
  const f = useFasonGonder();
  // Oturum okunmadan yetki yoktur; düğme okununca çizilir.
  return <>{useIslem('sayfa.stok') && <button onClick={() => f.ac(g)}>Aç</button>}{f.pencere}</>;
}
async function pencereAc(g: FasonGonderimi, bilgi: DepoGonderimBilgisi | (() => Response) = ornekGonderim(), { cevaplar = {}, kisi = DEPOCU }: { cevaplar?: Parameters<typeof sunucuKur>[1]; kisi?: typeof DEPOCU } = {}) {
  const istekler = sunucuKur(kisi, {
    [`GET ${GONDER}`]: typeof bilgi === 'function' ? bilgi : () => json(200, bilgi), 'GET /sevkiyat/soforler': () => json(200, SOFORLER),
    [`POST ${GONDER}`]: () => json(200, { kalemId: 77, hareketIdler: [7] }), [`POST ${BIRAK}`]: () => json(200, { kalemIdleri: [77] }), ...cevaplar,
  });
  acEkran(<Ekran g={g} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
  const p = await screen.findByRole('dialog', { name: g.urun || g.siparisKalemi ? 'Sevk et' : 'Fasona gönder' });
  if (typeof bilgi !== 'function') await within(p).findByRole('radio', { name: 'Firma alır' });
  return {
    p, istekler, yazilan: () => istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde),
    alan: () => within(p).getByRole('textbox', { name: /Gidecek adet/ }) as HTMLInputElement,
    yaz: (deger: string) => fireEvent.change(within(p).getByRole('textbox', { name: /Gidecek adet/ }), { target: { value: deger } }),
    dugme: (ad: string) => within(p).getByRole('button', { name: ad }) as HTMLButtonElement,
    dugmeler: () => [...p.querySelectorAll('.tc-pencere-alt button')].map((b) => b.textContent),
    kim: (ad: 'Firma alır' | 'Bizim araç') => fireEvent.click(within(p).getByRole('radio', { name: ad })),
    secili: () => within(p).getAllByRole<HTMLInputElement>('radio').filter((x) => x.checked).length,
    sec: (ad: 'Araç' | 'Şoför', deger: string) => fireEvent.change(within(p).getByRole('combobox', { name: ad }), { target: { value: deger } }),
    kutu: (ad: 'Araç' | 'Şoför') => within(p).getByRole<HTMLSelectElement>('combobox', { name: ad }),
  };
}
const kapandi = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('5416 gönderim penceresi: kim götürüyor', () => {
  it('taşıması seçilmemiş gidiş: seçmeden gönderilemez; firma alırsa yazılan adet tek istekte çıkar', async () => {
    const x = await pencereAc(G);
    expect([...x.p.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['ORN-UE-9-30', 'ORN Flanş', 'ORN Kaplama', 'ORN-SA-1']);
    expect([x.alan().value, x.secili(), x.dugme('Gönder').disabled]).toEqual(['15', 0, true]);
    for (const m of ['Üretilip henüz gönderilmeyen 15 adet.', 'Henüz seçilmedi.', 'Önce kimin götürdüğünü seçin.']) expect(x.p.textContent).toContain(m);
    x.yaz('10');
    expect(x.p.textContent).toContain('Kalan 5 adet bu listede bekler.');
    expect(x.p.textContent).toContain('Henüz seçilmedi.');
    x.kim('Firma alır');
    expect(x.p.textContent).not.toContain('Henüz seçilmedi.');
    expect(x.dugmeler()).toEqual(['Gönder']);
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ birak: 'fason:9', gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 10 }]);
    expect(await screen.findByText('10 adet fasona gönderildi · ORN Kaplama')).toBeTruthy();
  });

  it('bizim araç: plansız gönderilir ya da araç planına bırakılır; bırakınca stok yazan adet gitmez', async () => {
    const x = await pencereAc(G);
    x.kim('Bizim araç');
    expect(x.dugmeler()).toEqual(['Plansız gönder', 'Araç planına bırak']);
    fireEvent.click(x.dugme('Araç planına bırak'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ birak: 'fason:9', gorulenIsId: null, tasima: 'biz', eylem: 'plana-birak' }]);
    expect(await screen.findByText('Araç planına bırakıldı; stok değişmedi.')).toBeTruthy();
    cleanup();
    const y = await pencereAc(G);
    y.kim('Bizim araç');
    fireEvent.click(y.dugme('Plansız gönder'));
    await kapandi();
    expect(y.yazilan()).toEqual([{ birak: 'fason:9', gorulenIsId: null, tasima: 'biz', eylem: 'gonder', adet: 15 }]);
  });

  it('önceden seçilen taşıma işaretli gelir, seçen yazar ve değiştirilebilir; araç bekleyen yeniden plana bırakılmaz', async () => {
    const x = await pencereAc(KALEM, BIZ);
    expect(within(x.p).getByRole<HTMLInputElement>('radio', { name: 'Bizim araç' }).checked).toBe(true);
    expect(x.p.textContent).toContain('Seçen: Siparişten geldi · ORN Alımcı · 27.12.2026 14:05');
    expect(x.dugmeler()).toEqual(['Plansız gönder']);
    // Araç seçme yetkisi yoksa seçim çizilmez.
    expect(within(x.p).queryByRole('combobox')).toBeNull();
    // Kişi başkasını işaretleyince satır önceki seçimi söyler.
    x.kim('Firma alır');
    expect(x.p.textContent).toContain('Önceki seçim: Bizim araç · Siparişten geldi · ORN Alımcı · 27.12.2026 14:05');
    expect(x.p.textContent).not.toContain('Seçen:');
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ kalemId: 77, gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 15 }]);
  });

  it('sıfır, fazla, kesirli ya da boş adet gönderilmez', async () => {
    const x = await pencereAc(KALEM, FIRMA);
    for (const deger of ['0', '16', '2,5', '']) {
      x.yaz(deger);
      expect(within(x.p).getByRole('alert').textContent, deger).toBe('1 ile 15 arasında tam sayı yazın.');
      expect(x.dugme('Gönder').disabled, deger).toBe(true);
    }
  });

  it('araç ve şoför plan yazma yetkisiyle seçilir, seçilmesi şart değildir; son şoför ve izinli olan işaretlidir', async () => {
    const x = await pencereAc(KALEM, BIZ, { kisi: PLANCI });
    await waitFor(() => expect(x.kutu('Şoför').disabled).toBe(false));
    x.sec('Araç', '2');
    expect([...x.kutu('Şoför').options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'ORN Şoför A (son şoför)', 'ORN Şoför B (bugün yok)']);
    expect(x.kutu('Şoför').value).toBe('');
    x.sec('Şoför', '7');
    fireEvent.click(x.dugme('Plansız gönder'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ kalemId: 77, gorulenIsId: null, tasima: 'biz', eylem: 'gonder', aracId: 2, soforKisiId: 7, adet: 15 }]);
  });

  it('araç seçilip firma alıra dönülürse araç gitmez', async () => {
    const x = await pencereAc(KALEM, BIZ, { kisi: PLANCI });
    x.sec('Araç', '2');
    x.kim('Firma alır');
    expect(within(x.p).queryByRole('combobox')).toBeNull();
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ kalemId: 77, gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 15 }]);
  });

  it('onaysız araçtaki kalem: plandaki araç ve şoför gelir; firma alırsa araçtan düşeceği, kalanın da düşeceği yazar', async () => {
    const x = await pencereAc(KALEM, PLANDA({ sofor: { id: 7, ad: 'ORN Şoför A' }, belgeNo: 'ORN-I-1' }), { kisi: PLANCI });
    expect([x.kutu('Araç').value, x.kutu('Şoför').value, x.kutu('Şoför').disabled]).toEqual(['1', '7', true]);
    expect(x.p.textContent).toContain('Araç onayı beklenmeden gider. ORN Kamyonet aracının 28.12.2026 planında yüklenmiş sayılır.');
    x.yaz('4');
    x.kim('Firma alır');
    for (const m of ['ORN Kamyonet aracının 28.12.2026 planından düşer.', 'Kalan 11 adet de araçtan düşer; yeniden planlanır.', 'Bu işin irsaliye numarası (ORN-I-1) işle birlikte kapanır.']) expect(x.p.textContent).toContain(m);
    x.kim('Bizim araç');
    fireEvent.click(x.dugme('Plansız gönder'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ kalemId: 77, gorulenIsId: 5, tasima: 'biz', eylem: 'gonder', adet: 4 }]);
  });

  it('onaylı araçtaki kalem planıyla gider; işinden ayrılamıyorsa firma alır göndermez, nedeni yazar', async () => {
    const x = await pencereAc(KALEM, PLANDA({ onayli: true, sofor: { id: 7, ad: 'ORN Şoför A' }, firmaEngeli: 'İş onaylı araçta.' }), { kisi: PLANCI });
    expect(within(x.p).queryByRole('combobox')).toBeNull();
    expect(x.p.textContent).toContain('Araç: ORN 01 · ORN Kamyonet · Şoför: ORN Şoför A');
    expect(x.dugmeler()).toEqual(['Gönder']);
    x.kim('Firma alır');
    expect(x.dugme('Gönder').disabled).toBe(true);
    expect(x.p.textContent).toContain('İş onaylı araçta.');
  });

  it('ön bilgi okunamazsa gönderilemez, yenilenince açılır; şoför listesi okunamazsa şoförsüz gönderilir', async () => {
    let n = 0;
    const x = await pencereAc(KALEM, () => { n += 1; return n === 1 ? json(500, { kod: 'SUNUCU', mesaj: 'ORN okunamadı' }) : json(200, FIRMA); });
    await within(x.p).findByRole('alert');
    expect(x.dugme('Gönder').disabled).toBe(true);
    fireEvent.click(within(x.p).getByRole('button', { name: /[Yy]enile|dene/ }));
    await waitFor(() => expect(x.dugme('Gönder').disabled).toBe(false));
    cleanup();
    const y = await pencereAc(KALEM, BIZ, { kisi: PLANCI, cevaplar: { 'GET /sevkiyat/soforler': () => json(500, { kod: 'SUNUCU', mesaj: 'olmadı' }) } });
    expect(await within(y.p).findByText('Şoför listesi okunamadı; şoför seçmeden gönderebilirsiniz.')).toBeTruthy();
    expect(y.dugme('Plansız gönder').disabled).toBe(false);
  });
});

describe('gönderim penceresi: yetki, miktar ve hata', () => {
  const YALNIZ_TRANSFER = { ...DEPOCU, islemler: DEPOCU.islemler.filter((i) => i !== 'stok.cikis') };
  it('çıkış yetkisi yoksa adet yazılmaz, gidiş yalnız bırakılır; bırakılmış kalemde düğme yoktur', async () => {
    const x = await pencereAc(G, ornekGonderim(), { kisi: YALNIZ_TRANSFER });
    expect(within(x.p).queryByRole('textbox')).toBeNull();
    expect(x.p.textContent).toContain('parça bırakılır, çıkışı depo yazar');
    x.kim('Firma alır');
    fireEvent.click(x.dugme('Sevkiyata bırak'));
    await kapandi();
    expect(x.yazilan()).toEqual([{ anahtarlar: ['fason:9'], tasima: 'firma' }]);
    cleanup();
    const y = await pencereAc(KALEM, FIRMA, { kisi: YALNIZ_TRANSFER });
    expect(y.dugmeler()).toEqual([]);
  });

  it('gidişi önceden yazılmış ya da üretim emri olmayan gönderimin adedi değişmez; adedi bilinmeyen kalemde adet uydurulmaz', async () => {
    for (const [g, metin] of [[{ ...KALEM, adetSabit: true, adet: 4 }, 'Bu gidiş daha önce yazılmış; aynı adetle çıkar.'], [{ ...KALEM, emirsiz: true, adet: 4 }, 'Üretim emri olmayan gönderim bölünmez; hepsi birlikte çıkar.']] as const) {
      const x = await pencereAc(g, FIRMA);
      expect(within(x.p).queryByRole('textbox')).toBeNull();
      expect(x.p.textContent).toContain(metin);
      fireEvent.click(x.dugme('Gönder'));
      await kapandi();
      expect(x.yazilan()).toMatchObject([{ kalemId: 77, adet: 4 }]);
      cleanup();
    }
    const bilinmez = await pencereAc({ ...KALEM, adet: null }, FIRMA);
    expect(bilinmez.p.textContent).not.toContain('Gidecek adet');
    fireEvent.click(bilinmez.dugme('Gönder'));
    await kapandi();
    expect(bilinmez.yazilan()[0]).not.toHaveProperty('adet');
  });

  it('4746: ürün çıkışında adet yazılır, kalanı söyler; adedi bilinmeyen erken çıkışta boş bırakılabilir', async () => {
    const u = await pencereAc(URUN, FIRMA);
    expect(u.alan().value).toBe('10');
    expect([...u.p.querySelectorAll('dt')].map((x) => x.textContent)).toEqual(['Emir', 'Parça', 'Firma']);
    u.yaz('11');
    expect(u.dugme('Sevk et').disabled).toBe(true);
    u.yaz('6');
    expect(u.p.textContent).toContain('Kalan 4 adet bu listede bekler.');
    fireEvent.click(u.dugme('Sevk et'));
    await kapandi();
    expect(u.yazilan()).toMatchObject([{ adet: 6 }]);
    expect(await screen.findByText('6 adet sevk edildi · ORN Müşteri')).toBeTruthy();
    for (const [metin, adet] of [['', undefined], ['2', 2]] as const) {
      cleanup();
      const erken = await pencereAc({ ...URUN, adet: null, erken: true }, FIRMA);
      erken.yaz('0');
      expect(erken.dugme('Sevk et').disabled).toBe(true);
      erken.yaz(metin);
      fireEvent.click(erken.dugme('Sevk et'));
      await kapandi();
      expect((erken.yazilan()[0] as { adet?: number }).adet).toBe(adet);
    }
  });

  it('eskiyen pencere kapanır ve nedeni yazar; öteki hatada seçim ve adet durur', async () => {
    const x = await pencereAc(KALEM, FIRMA, { cevaplar: { [`POST ${GONDER}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'İş bu sırada değişti; yeniden açıp deneyin.' }) } });
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(await screen.findByText(/İş bu sırada değişti/)).toBeTruthy();
    cleanup();
    const y = await pencereAc(G, ornekGonderim(), { cevaplar: { [`POST ${GONDER}`]: () => json(400, { kod: 'GECERSIZ', mesaj: 'ORN gönderim hatası' }) } });
    y.yaz('10');
    y.kim('Firma alır');
    fireEvent.click(y.dugme('Gönder'));
    expect(await screen.findByText(/ORN gönderim hatası/)).toBeTruthy();
    expect([y.alan().value, y.secili()]).toEqual(['10', 1]);
  });

  it('5432: parçanın bir kısmı gidemiyorsa pencere açık kalır, neden yazar ve hazır adet kutuya gelir; hemen ardından gelen dokunuş göndermez', async () => {
    let n = 0;
    const RET = 'Gönderilemedi: 5 adet gönderilebilir. 10 parça kararını bekliyor.';
    const x = await pencereAc(G, ornekGonderim(), { cevaplar: { [`POST ${GONDER}`]: () => { n += 1; return n === 1 ? json(409, { kod: 'CAKISMA', mesaj: RET, ayrinti: { hazirAdet: 5 } }) : json(200, { kalemId: 31, hareketIdler: [7] }); } } });
    x.kim('Firma alır');
    fireEvent.click(x.dugme('Gönder'));
    expect((await screen.findByText(new RegExp(RET))).textContent).toContain('Adet 5 yapıldı');
    expect([x.alan().value, x.dugme('Gönder').disabled]).toEqual(['5', true]);
    fireEvent.click(x.dugme('Gönder'));
    await waitFor(() => expect(x.dugme('Gönder').disabled).toBe(false), { timeout: 3000 });
    expect(n).toBe(1);
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(x.yazilan().map((g) => (g as { adet?: number }).adet)).toEqual([15, 5]);
  });

  it('5432: adet elle değişince "Adet … yapıldı" iletisi kalkar', async () => {
    const x = await pencereAc(G, ornekGonderim(), { cevaplar: { [`POST ${GONDER}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'Gönderilemedi: 5 adet gönderilebilir.', ayrinti: { hazirAdet: 5 } }) } });
    x.kim('Firma alır');
    fireEvent.click(x.dugme('Gönder'));
    await screen.findByText(/Adet 5 yapıldı/);
    fireEvent.change(x.alan(), { target: { value: '3' } });
    expect(screen.queryByText(/yapıldı; yeniden gönderin/)).toBeNull();
  });

  it('5432: hazır parça hiç yoksa pencere eskisi gibi kapanır ve nedeni yazar', async () => {
    const x = await pencereAc(G, ornekGonderim(), { cevaplar: { [`POST ${GONDER}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'Gönderilemedi: gönderilebilecek sağlam parça yok.', ayrinti: { hazirAdet: 0 } }) } });
    x.kim('Firma alır');
    fireEvent.click(x.dugme('Gönder'));
    await kapandi();
    expect(await screen.findByText(/sağlam parça yok/)).toBeTruthy();
  });

  it('kontrol listesi çıkıştan önce sorulur; plandaki aracıyla giden yükte sorulmaz', async () => {
    const maddeler = [{ id: 1, metin: 'ORN madde' }];
    const x = await pencereAc(KALEM, { ...FIRMA, maddeler });
    fireEvent.click(x.dugme('Gönder'));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN madde' }));
    expect(x.yazilan()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, çıkışı yaz' }));
    await kapandi();
    expect(x.yazilan()).toMatchObject([{ adet: 15, kontrol: { isaretler: [{ maddeId: 1, isaretli: true }] } }]);
    cleanup();
    const y = await pencereAc(KALEM, { ...PLANDA({ onayli: true }), maddeler });
    fireEvent.click(y.dugme('Gönder'));
    await kapandi();
    expect(y.yazilan()[0]).not.toHaveProperty('kontrol');
  });

  it('kontrol listesinden vazgeçince odak basılan düğmeye döner: sonraki Escape gönderim penceresini kapatır', async () => {
    const x = await pencereAc(KALEM, { ...FIRMA, maddeler: [{ id: 1, metin: 'ORN madde' }] });
    x.dugme('Gönder').focus();
    fireEvent.click(x.dugme('Gönder'));
    fireEvent.keyDown(await screen.findByRole('checkbox', { name: 'ORN madde' }), { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(x.dugme('Gönder')));
    expect(x.yazilan()).toEqual([]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await kapandi();
  });

  it('kalem bu arada gönderildiyse yeniden deneme önerilmez: liste yenilenir, pencere kapanır', async () => {
    const x = await pencereAc(KALEM, () => json(409, { kod: 'CAKISMA', mesaj: 'ORN kalem artık listede değil.' }));
    expect((await within(x.p).findByRole('alert')).textContent).toBe('ORN kalem artık listede değil.Listeyi yenile');
    fireEvent.click(within(x.p).getByRole('button', { name: 'Listeyi yenile' }));
    await kapandi();
    expect(x.yazilan()).toEqual([]);
  });
});

describe('listeden pencereye', () => {
  it('siparişsiz satırın no\'su emrindir; bırakılacak parçası olmayan satır pencere açmaz', () => {
    const s = { no: 'ORN-UE-9', tur: 'fason', malzeme: 'ORN Flanş', nereye: 'ORN Kaplama', miktar: '15', durum: 'Gidecek', birak: 'fason:9', emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 30 } } as IsSatiri;
    expect(isSatirindanGonderim(s, null)).toEqual({ ...G, siparis: null });
    expect(isSatirindanGonderim({ ...s, no: 'ORN-SA-1', durum: 'Erken', adetSabit: true }, 77)).toEqual({ ...KALEM, erken: true, adetSabit: true });
    expect(isSatirindanGonderim({ ...s, birak: null }, null)).toBeNull();
  });

  it('ürün, sipariş kalemi ve emirsiz gönderim iki listeden aynı pencereye gider', () => {
    const is = { no: 'ORN-UE-9', tur: 'sevk', malzeme: 'ORN Flanş', nereye: 'ORN Müşteri', miktar: '4', durum: 'Gidecek', emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: null } } as IsSatiri;
    const sevk = { kalemId: 77, emirNo: 'ORN-UE-9', opNo: null, malzemeAd: 'ORN Flanş', firmaAd: 'ORN Müşteri', adet: '4', erken: false, birim: 'kg' } as DepoSevkSatiri;
    for (const [a, b] of [
      [{ urunCikisi: true }, { kaynak: 'urun' }], [{ siparisCikisi: { birim: 'kg' } }, { kaynak: 'siparis' }], [{ emirsizGidis: true }, { kaynak: 'elle', emirsizGidis: { konumKod: null } }],
    ] as [Partial<IsSatiri>, Partial<DepoSevkSatiri>][]) expect(isSatirindanGonderim({ ...is, ...a }, 77)).toEqual(sevkSatirindanGonderim({ ...sevk, ...b }));
  });
});

describe('4819 siparişten fazla çıkış', () => {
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
    const u = await pencereAc({ ...URUN, kalemId: null, birak: 'kalem:9', adet: 13 }, FIRMA, { cevaplar: { [`POST ${GONDER}`]: sorar(3, 3, 5) } });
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
    const govde = { birak: 'kalem:9', gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 13 };
    expect(u.yazilan()).toEqual([govde, govde, { ...govde, fazlaOnayi: onayi(3) }, { ...govde, fazlaOnayi: onayi(5) }]);
    expect(await screen.findByText('13 adet sevk edildi · ORN Müşteri')).toBeTruthy();
  });
});
