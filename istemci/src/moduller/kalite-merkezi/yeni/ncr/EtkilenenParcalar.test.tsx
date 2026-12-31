import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmEtkilenenSorusu, KmYazGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { TASLAK_ONEKI } from '../AdimliForm.tsx';
import { kmAc, YONETICI, type SunucuSecenegi } from '../test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

type Soru = KmEtkilenenSorusu['etkilenenParcalar'];
type Satir = Soru['satirlar'][number];
const BASLIK = 'Hangi parçalar etkilendi?';
const DEGISTI = 'Lottaki parçalar bu arada değişti, kayıt yazılmadı. Yeni adetlere bakıp yeniden kaydedin.';
const satir = (anahtar: string, hal: Satir['hal'], enCok: string, o: Partial<Satir> = {}): Satir => ({ anahtar, hal, enCok, parca: `ORN ${anahtar}`, aciklama: `Göz ${anahtar}`, birim: 'adet', ...o });
const TORNA = satir('torna', 'serbest', '50', { parca: 'OP 10 Torna bitmiş' });
const BEKLEYEN = satir('bekleyen', 'karar_bekliyor', '1');
const HAM = satir('ham', 'serbest', '20', { parca: 'İşlenmemiş malzeme' });
const KIRMIZI = satir('kirmizi', 'kirmizi', '2', { aciklama: 'Göz kirmizi, ilk parçada reddedildi' });
const YOLDA = satir('yolda', 'yolda', '8');
const HATALI = satir('hatali', 'hatali', '1');
const KENDI = satir('kendi', 'kendi', '3');

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const sor = (o: Partial<Soru>, mesaj = 'Lotta farklı durumda parçalar var, kayıt yazılmadı.') => () =>
  json(409, { kod: 'ONAY_GEREKLI', mesaj, ayrinti: { etkilenenParcalar: { lotlar: ['ORN-L1'], miktar: '5', onceki: null, birim: 'adet', satirlar: [], ...o } } satisfies KmEtkilenenSorusu });
const yazildi = () => json(200, { surum: 9 });

// Yeni uygunsuzluk formunu doldurup kaydeder; `/yaz` isteklerine sırayla verilen cevaplar.
async function kaydet(...cevaplar: (() => Response)[]) {
  const istekler: KmYazGovdesi[] = [];
  const uc: SunucuSecenegi['uc'] = (yontem, yol, govde) => {
    if (yontem !== 'POST' || !/^\/kalite-merkezi\/kayitlar\/ncr\/[^/]+\/yaz$/.test(yol)) return null;
    istekler.push(govde as KmYazGovdesi);
    return cevaplar[istekler.length - 1]!();
  };
  kmAc('uygunsuzluklar', YONETICI, {}, { uc });
  fireEvent.click(await screen.findByRole('button', { name: 'Uygunsuzluk bildir' }));
  const form = await screen.findByRole('dialog', { name: 'Uygunsuzluk bildir' });
  const alan = (etiket: RegExp, value: string) => fireEvent.change(within(form).getByLabelText(etiket), { target: { value } });
  alan(/^Parça no/, 'ORN-P1');
  alan(/^Hata tipi/, 'Boyutsal');
  alan(/^Ne gördünüz/, 'Çap ölçü dışı');
  fireEvent.click(within(form).getByRole('button', { name: 'Bildir' }));
  return { form, istekler };
}
const pencere = () => screen.findByRole('dialog', { name: BASLIK });
const kutular = (p: HTMLElement) => within(p).queryAllByRole<HTMLInputElement>('textbox');
const kutu = (p: HTMLElement, s: Satir) => within(p).getByRole<HTMLInputElement>('textbox', { name: new RegExp(`${s.parca}.*${s.aciklama}: etkilenen`) });
const yaz = (p: HTMLElement, s: Satir, value: string) => fireEvent.change(kutu(p, s), { target: { value } });
const bas = (p: HTMLElement, name: string) => fireEvent.click(within(p).getByRole('button', { name }));
const toplam = (p: HTMLElement) => p.querySelector('.tc-km-etkilenen-toplam')!;

describe('5385 etkilenen parçaların penceresi', () => {
  it('satırlar sunucunun sırasıyla ve boş gelir; hâli, yeri ve adedi yazar, yoldaki, kararı hatalı parça kaydında bekleyen ve bu kaydın ayırdığı seçilemez', async () => {
    await kaydet(sor({ satirlar: [TORNA, BEKLEYEN, HAM, KIRMIZI, YOLDA, HATALI, KENDI] }));
    const p = await pencere();
    within(p).getByText('ORN-L1 lotunda farklı durumda parçalar var. Etkilenen 5 adet hangileriyse yanına yazın.');
    expect(within(p).getAllByRole('listitem').map((l) => l.querySelector('.tc-km-etkilenen-parca')!.textContent)).toEqual([
      'OP 10 Torna bitmişSerbestGöz torna, 50 adet', 'ORN bekleyenKarar bekliyorGöz bekleyen, 1 adet', 'İşlenmemiş malzemeSerbestGöz ham, 20 adet',
      'ORN kirmiziZaten kırmızıGöz kirmizi, ilk parçada reddedildi, 2 adet', 'ORN yoldaYoldaGöz yolda, 8 adet; teslim alınınca ayrı uygunsuzluk açın',
      "ORN hataliKarar bekliyorGöz hatali, 1 adet; kararı Hatalı parçalar'da verilir",
      'ORN kendiBu kayıttaGöz kendi, 3 adet; bu kayıtla ayrıldı',
    ]);
    expect(kutular(p).map((k) => k.value), 'öneri dolu gelmez').toEqual(['', '', '', '']);
    expect(kutular(p)).not.toContain(document.activeElement);
    expect(toplam(p).textContent).toBe('Yazılan 0 / 5Kırmızı olacak 0, zaten kırmızı 0');
  });

  it('birden çok lotta cümle tek lot söylemez; eklenen miktarda daha önce belirlenen yazılır', async () => {
    await kaydet(sor({ lotlar: ['ORN-L1', 'ORN-L2'], miktar: '2.5', onceki: '1.5', birim: 'kg', satirlar: [TORNA, HAM] }));
    within(await pencere()).getByText('Bu kayda uyan lotlarda farklı durumda parçalar var. Daha önce 1,5 kg belirlendi; kalan 2,5 kg hangileriyse yanına yazın.');
  });

  it('yazdıkça toplam değişir; seçilen aynı kayıt ve sürümle gider, boş satır gitmez', async () => {
    const { istekler } = await kaydet(sor({ satirlar: [TORNA, HAM, KIRMIZI] }), yazildi);
    const p = await pencere();
    yaz(p, TORNA, '1,5');
    expect(toplam(p).textContent).toBe('Yazılan 1,5 / 5Kırmızı olacak 1,5, zaten kırmızı 0, 3,5 adet ayrılmayacak');
    yaz(p, KIRMIZI, '2');
    expect(toplam(p).textContent).toBe('Yazılan 3,5 / 5Kırmızı olacak 1,5, zaten kırmızı 2, 1,5 adet ayrılmayacak');
    bas(p, 'Kaydet');
    await screen.findByText(/^NCR-.* açıldı/);
    expect(istekler.map((i) => i.etkilenenParcalar)).toEqual([undefined, [{ anahtar: 'torna', miktar: '1.5' }, { anahtar: 'kirmizi', miktar: '2' }]]);
    expect(istekler[1]).toMatchObject({ surum: istekler[0]!.surum, govde: { no: istekler[0]!.govde.no, tanim: 'Çap ölçü dışı' } });
    expect(screen.queryByRole('dialog', { name: BASLIK })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Uygunsuzluk bildir' })).toBeNull();
  });

  it('hiç yazılmadan kaydedilmez, nedeni toplamın yerinde yazar; hiçbiri etkilenmediyse 0 yeter', async () => {
    const { istekler } = await kaydet(sor({ satirlar: [TORNA, HAM] }), yazildi);
    const p = await pencere();
    bas(p, 'Kaydet');
    expect(within(p).getByRole('alert').textContent).toBe('Yazılan 0 / 5En az bir satıra adet yazın; hiçbiri etkilenmediyse 0 yazın.');
    yaz(p, HAM, '0');
    expect(within(p).queryByRole('alert')).toBeNull();
    bas(p, 'Kaydet');
    await screen.findByText(/^NCR-.* açıldı/);
    expect(istekler[1]!.etkilenenParcalar).toEqual([{ anahtar: 'ham', miktar: '0' }]);
  });

  it('satır hatası ve fazla toplam göndermez: hatalı kutuya gider, fazlada nedeni yazar', async () => {
    const { istekler } = await kaydet(sor({ satirlar: [TORNA, HAM, KIRMIZI] }));
    const p = await pencere();
    yaz(p, TORNA, '1');
    yaz(p, KIRMIZI, '3');
    within(p).getByText('En çok 2.');
    bas(p, 'Kaydet');
    expect(document.activeElement).toBe(kutu(p, KIRMIZI));
    yaz(p, KIRMIZI, 'iki');
    within(p).getByText('Sayı yazın, en çok üç ondalık.');
    bas(p, 'Kaydet');
    yaz(p, KIRMIZI, '');
    yaz(p, TORNA, '6');
    expect(within(p).getByRole('alert').textContent).toBe("Yazılan 6 / 5Etkilenen miktar 5. Adetleri azaltın; miktarı değiştirmek için Vazgeç'e basın.");
    bas(p, 'Kaydet');
    expect(screen.getByRole('dialog', { name: BASLIK })).toBe(p);
    expect(istekler).toHaveLength(1);
  });

  it('Vazgeç hiçbir şey yazmaz: form ve taslak durur, kırmızı bildirim çıkmaz', async () => {
    const { form, istekler } = await kaydet(sor({ satirlar: [TORNA, HAM] }));
    const p = await pencere();
    yaz(p, TORNA, '5');
    bas(p, 'Vazgeç');
    const ileti = await screen.findByText('Kaydedilmedi; yazdıklarınız formda duruyor.');
    expect(ileti.closest('[role="alert"]'), 'düzeltip kaydettikten sonra ekranda kalmasın').toBeNull();
    expect(form.isConnected && form.closest('[data-kapaniyor]') === null).toBe(true);
    expect(within(form).getByLabelText<HTMLInputElement>(/^Ne gördünüz/).value).toBe('Çap ölçü dışı');
    await waitFor(() => expect(localStorage.getItem(`${TASLAK_ONEKI}ncr`)).toContain('Çap ölçü dışı'));
    expect(istekler).toHaveLength(1);
  });

  it('pencere açıkken stok değiştiyse iletiyle yeniden sorar; hâlâ sığan cevap durur, sığmayan ve satırı kalkan silinir', async () => {
    const { istekler } = await kaydet(
      sor({ satirlar: [TORNA, BEKLEYEN, HAM, KIRMIZI] }),
      sor({ satirlar: [{ ...TORNA, enCok: '2' }, { ...HAM, enCok: '1' }, KIRMIZI] }, DEGISTI), yazildi,
    );
    const ilk = await pencere();
    expect(within(ilk).queryByRole('alert')).toBeNull();
    yaz(ilk, TORNA, '1,5');
    yaz(ilk, BEKLEYEN, '1');
    yaz(ilk, HAM, '2');
    bas(ilk, 'Kaydet');
    const ikinci = await waitFor(() => { const p = screen.getByRole('dialog', { name: BASLIK }); within(p).getByText(DEGISTI); return p; });
    expect(kutular(ikinci).map((k) => k.value)).toEqual(['1,5', '', '']);
    bas(ikinci, 'Kaydet');
    await screen.findByText(/^NCR-.* açıldı/);
    expect(istekler[2]!.etkilenenParcalar).toEqual([{ anahtar: 'torna', miktar: '1.5' }]);
  });

  it('ekranın tanımadığı soruda pencere açılmaz, sunucunun iletisi görünür', async () => {
    const { istekler } = await kaydet(sor({ satirlar: [{ ...TORNA, hal: 'yeni-hal' as Satir['hal'] }] }));
    await screen.findByText(/Lotta farklı durumda parçalar var, kayıt yazılmadı/);
    expect(screen.queryByRole('dialog', { name: BASLIK })).toBeNull();
    expect(istekler).toHaveLength(1);
  });
});
