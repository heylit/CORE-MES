import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmFasonGkkSatiri, KmGirisAyrintisi, KmGirisKaydi, KmHataliIncelemeCevabi, KmHataliSatiri, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { kmAc, MUHENDIS, type TestKullanicisi, isAc } from '../test-ortak.tsx';

// 4877 D2: iş listede biter ve sıradaki açılır. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const hatali = (id: number, adet: number, ek: Partial<KmHataliSatiri> = {}): KmHataliSatiri => ({
  id, uretimEmri: { id: id * 10, emirNo: `ORN-UE-000${String(id)}`, parcaNo: `ORN-P-0${String(id)}`, parcaAd: 'Deneme mil' }, isEmri: { id: id * 100, opNo: 20, ad: 'Tornalama' },
  hedefEmir: { id: id * 10 + 1, emirNo: `ORN-UE-000${String(id)}-K1` }, kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Takım kırılması' },
  adet, aciklama: null, kisi: { id: 9, ad: 'Deneme Operatör' }, makine: null, zaman: `2026-03-04T0${String(id)}:00:00.000Z`,
  karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, lot: { karantina: null, dogan: null, kaynak: null }, ...ek,
});
const oneri = (durum: ReworkOnerisi['durum'], neden: string | null = null): ReworkOnerisi => ({
  id: 5, hataliKaydiId: 1, surum: 1, durum, ciddiyet: 'Minör', not: null, sartnameId: null, operasyonTipiId: null, aciklama: null, oneren: { id: 2, ad: 'Deneme Kalite' },
  onerildi: '2026-03-04T06:00:00.000Z', onayaDustu: '2026-03-04T06:00:00.000Z', kapanis: neden === null ? null : { kisi: { id: 4, ad: 'Deneme Planlama' }, zaman: '2026-03-04T06:30:00.000Z', neden },
});
const GKK: KmGirisKaydi = {
  malKabulSatirId: 11, gkkNo: null, gkkTuru: 'hammadde', malKabulNo: 'MK-0001', zaman: '2026-03-03T08:00:00.000Z', malzemeId: 901, malzemeKod: 'ORN-HM-01', malzemeAd: 'Deneme çubuk', birim: 'kg',
  partiId: 4, partiEtiketi: 'LT-000123', sertifikaVar: true, tedarikciAdi: 'Deneme Tedarikçi', siparisNo: 'SA-0001', miktar: '10.000', durum: 'gkk_bekliyor',
  kabulMiktar: null, hataliMiktar: null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
};
const AYRINTI: KmGirisAyrintisi = {
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-2026-0001', cinsi: null, kalite: null, form: null, durum: null, yuzey: null, standartlar: [], tolerans: null,
  istenenSertifikalar: [], mensei: null, olculer: [], resimNo: null, revizyon: null, islemler: [], dokumNo: null, tedarikciPartiNo: null, sertifikaNo: null, kontrol: null,
};
const FASON: KmFasonGkkSatiri = {
  fasonIsEmriId: 71, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 30, parcaNo: 'ORN-P-07', parcaAd: 'Deneme flanş', firmaAdi: 'Deneme Kaplama', malzemeKod: 'ORN-P-07', malzemeAd: 'Deneme flanş',
  birim: 'adet', gelen: '10.000', bekleyen: '10.000', gelenAdet: 10, bekleyenAdet: 10, sonZaman: '2026-03-02T08:00:00.000Z', malKabulNo: 'MK-0101', gkkAdimi: true,
};
const EMIR: KmIlkParcaBekleyenCevabi['emirler'][number] = {
  uretimEmriId: 6, isEmriId: 60, opNo: 20, emirNo: 'ORN-UE-0006', parcaNo: 'ORN-P-06', parcaAd: 'Deneme burç', adet: 20, kararBekleyenAdet: 6,
  olcu: { durum: 'tam', beklenen: 0, girilen: 0, sinirDisi: 0, gerekceGerekli: false, olcen: null, sonOlcumId: 90 },
};

interface Durum { ayrinti?: KmGirisAyrintisi; hatalilar?: KmHataliSatiri[]; giris?: KmGirisKaydi[]; fason?: KmFasonGkkSatiri[]; fasonUyarisi?: string; emirler?: typeof EMIR[]; kararOncesi?: (v: Durum) => Response | null; yazici?: () => Response }
// Karar yazılınca kayıt listeden düşer; `kararOncesi` araya giren öteki kişidir.
function ac(v: Durum, ekIslem: string[] = []) {
  const s = kmAc('', { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, ...ekIslem] } } as TestKullanicisi, {}, {
    uc: (yontem, yol, govde) => {
      const yaz = (cevap: () => unknown) => {
        s.yazmalar.push({ yol, govde });
        return v.kararOncesi?.(v) ?? json(200, cevap());
      };
      const h = /^\/kalite-merkezi\/hatali\/(\d+)(\/karar)?$/.exec(yol);
      if (h) {
        const k = v.hatalilar?.find((x) => x.id === Number(h[1]));
        if (k === undefined) return json(404, {});
        if (!h[2]) return json(200, { kayit: k, saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: { kayit: 0, adet: 0, sonZaman: null }, makineNeden: null }, incelemeler: [], ncrNo: null, reworkSecenekleri: { operasyonlar: [{ id: 61, ad: 'FRZ Freze' }], sablonlar: [{ id: 71, ad: 'ORN-TKR Deneme tamiri' }] }, kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' } } satisfies KmHataliIncelemeCevabi);
        return yaz(() => { if ((govde as { karar: string }).karar === 'rework') { k.oneri = oneri('bekliyor'); return { kayit: k, uyari: null, ncrNo: null, kurul: null, oneri: k.oneri }; } k.karar = (govde as { karar: 'hurda' }).karar; return { kayit: k, uyari: null, ncrNo: `NCR-2026-000${String(k.id)}`, kurul: null }; });
      }
      if (yol.startsWith('/etiket-merkezi/') && yol.endsWith('/bas')) { s.yazmalar.push({ yol: 'etiket', govde }); return v.yazici!(); }
      if (yol === '/kalite-merkezi/hatali/bekleyenler') return json(200, { kayitlar: (v.hatalilar ?? []).filter((x) => x.karar === null) });
      if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: (v.giris ?? []).filter((x) => x.durum !== 'kapandi'), fason: v.fason ?? [], kaynakta: [] });
      if (yol === '/kalite-merkezi/giris/11') return json(200, { kayit: v.giris![0], ayrinti: v.ayrinti ?? AYRINTI });
      if (yol === '/kalite-merkezi/giris/11/iade-karari') return yaz(() => ({ kayit: v.giris![0], ayrinti: AYRINTI }));
      if (yol === '/kalite-merkezi/giris/11/gkk') {
        return yaz(() => { v.giris = [{ ...GKK, durum: 'kapandi', gkkNo: 'GKK-2026-0002', kabulMiktar: '10.000', hataliMiktar: '0.000' }]; return { kayit: v.giris[0], ayrinti: AYRINTI }; });
      }
      if (yol === '/kalite-merkezi/giris/fason/71/karar') return yaz(() => { v.fason = []; return { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null, uyari: v.fasonUyarisi }; });
      if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json(200, { emirler: v.emirler ?? [] });
      if (yol.startsWith('/kalite-merkezi/ilk-parca/6/olculer')) return json(200, { malzemeNo: 5, opNo: 20, numuneId: 41, olculer: [], sonOlcumId: 90 });
      if (yol === '/kalite-merkezi/ilk-parca/6/karar') return yaz(() => { v.emirler = []; return { adet: 6 }; });
      return null;
    },
  });
  return s;
}
const panel = (ad: string | RegExp) => screen.findByRole('dialog', { name: ad });
const bas = (p: HTMLElement, ad: string | RegExp) => { fireEvent.click(within(p).getByRole('button', { name: ad })); };
const kapali = (p: HTMLElement, ad: string | RegExp) => within(p).getByRole<HTMLButtonElement>('button', { name: ad }).disabled;
const adresler = (s: ReturnType<typeof ac>) => s.yazmalar.map((y) => y.yol.replace('/kalite-merkezi/', ''));

describe('hatalı parça kararı listede verilir, sıradaki açılır', () => {
  it('karar, ciddiyet, yaz; sonuç sıradaki panelin üstünde yazar, son işten sonra pencere kapanır', async () => {
    const s = ac({ hatalilar: [hatali(1, 5), hatali(2, 3)] });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    expect(kapali(p, 'Kararı yaz')).toBe(true);
    bas(p, /^Hurda/);
    expect(within(p).getByText('Ciddiyet seçin.')).toBeTruthy();
    bas(p, 'Minör');
    expect(within(p).getByText(/5 adet emirden eksilir.*Karar geri alınamaz/)).toBeTruthy();
    const yaz = within(p).getByRole('button', { name: 'Hurda: 5 adet' });
    act(() => { yaz.click(); yaz.click(); });
    const p2 = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    expect(s.yazmalar[0]!.govde).toMatchObject({ karar: 'hurda', ciddiyet: 'Minör', not: null });
    expect(within(p2).getByText('ORN-UE-0001: 5 adet hurdaya ayrıldı, NCR-2026-0001 açıldı')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /ORN-UE-0001/ })).toBeNull();
    // Önceki seçim sıradaki işe taşınmaz.
    expect(kapali(p2, 'Kararı yaz')).toBe(true);
    bas(p2, /^Rework/);
    bas(p2, 'Minör');
    await waitFor(() => { expect(kapali(p2, 'Planlamaya öner: 3 adet')).toBe(false); });
    bas(p2, 'Planlamaya öner: 3 adet');
    expect(await screen.findByText(/ORN-UE-0002: 3 adet için rework önerildi, planlama onayını bekliyor.*Burada bitirilecek başka iş kalmadı/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(adresler(s)).toEqual(['hatali/1/karar', 'hatali/2/karar']);
  });

  it('5453: geri verilen önerinin nedeni pencerenin başındadır; rework işi isteğe bağlı önerilir, majörde önce kurul imzası yazar', async () => {
    const s = ac({ hatalilar: [hatali(1, 5, { oneri: oneri('geri_verildi', 'ORN makine arızalı') })] });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    expect(within(p).getByRole('note').textContent).toMatch(/geri verdi: ORN makine arızalı \(Deneme Planlama, 04\.03\.2026 06:30\)/);
    bas(p, /^Hurda/);
    expect(within(p).queryByLabelText(/Önerilen operasyon/)).toBeNull();
    bas(p, /^Rework/);
    bas(p, 'Majör');
    expect(within(p).getByText(/5 adet planlamanın onayını bekler.*stok ve plan değişmez\. Önce kurul imzası, sonra planlama onayı gerekir\.$/)).toBeTruthy();
    bas(p, 'Minör');
    expect(within(p).getByText('Tek imza yeter; planlama onaylayınca uygulanır.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Önerilen operasyon/), { target: { value: '61' } });
    fireEvent.change(within(p).getByLabelText(/Rework şablonu/), { target: { value: '71' } });
    fireEvent.change(within(p).getByLabelText(/Planlamaya not/), { target: { value: 'ORN çapak alınsın' } });
    bas(p, 'Planlamaya öner: 5 adet');
    await screen.findByText(/5 adet için rework önerildi/);
    expect(s.yazmalar[0]!.govde).toMatchObject({ karar: 'rework', ciddiyet: 'Minör', not: 'ORN çapak alınsın', onerilenIs: { sartnameId: 71, operasyonTipiId: 61 } });
  });

  it('şartlı kabul şart ister; yazılan şart sorulmadan silinmez', async () => {
    const s = ac({ hatalilar: [hatali(1, 5)] });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Şartlı kabul/);
    bas(p, 'Kritik');
    expect(within(p).getByText('Şartı yazın.')).toBeTruthy();
    expect(kapali(p, 'Kurula gönder, Şartlı kabul: 5 adet')).toBe(true);
    fireEvent.change(within(p).getByLabelText(/^Şart/), { target: { value: 'Yalnız deneme montajında' } });
    expect(kapali(p, 'Kurula gönder, Şartlı kabul: 5 adet')).toBe(false);
    bas(p, 'Kapat');
    bas(await panel('Karar yazılmadı'), 'Geri dön');
    expect(within(p).getByLabelText<HTMLTextAreaElement>(/^Şart/).value).toBe('Yalnız deneme montajında');
    bas(p, 'Kapat');
    bas(await panel('Karar yazılmadı'), 'Kaydetmeden kapat');
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: /Hatalı parça/ })).toBeNull(); });
    expect(s.yazmalar).toHaveLength(0);
  });

  it('biten işin satırındaki düğme, açık işte yazılan varken sormadan başka sayfaya götürmez', async () => {
    ac({ hatalilar: [hatali(1, 5), hatali(2, 3)] }, ['uretim-emirleri.emir-ac']);
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 5 adet');
    const p2 = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    fireEvent.change(within(p2).getByLabelText('Gerekçe'), { target: { value: 'Deneme' } });
    bas(p2, 'Telafi emri aç');
    bas(await panel('Karar yazılmadı'), 'Geri dön');
    expect(within(p2).getByLabelText<HTMLTextAreaElement>('Gerekçe').value).toBe('Deneme');
    bas(p2, 'Telafi emri aç');
    bas(await panel('Karar yazılmadı'), 'Kaydetmeden geç');
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: /Hatalı parça/ })).toBeNull(); });
  });

  it('ortadaki iş bitince ardındaki açılır, baştaki değil', async () => {
    ac({ hatalilar: [hatali(1, 5), hatali(2, 3), hatali(3, 4)] });
    await isAc('ORN-UE-0002');
    const p = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 3 adet');
    await panel('Hatalı parça · ORN-UE-0003 · Op 20');
  });

  it('ortadaki işi başkası bitirdiyse "Sıradaki iş" onun yerine geçeni açar', async () => {
    ac({
      hatalilar: [hatali(1, 5), hatali(2, 3), hatali(3, 4)],
      kararOncesi: (v) => { v.hatalilar![1] = { ...v.hatalilar![1]!, karar: 'red', kararKisi: { id: 8, ad: 'Deneme Kalite' }, kararZamani: '2026-03-04T06:59:00.000Z' }; return json(409, { kod: 'CAKISMA', mesaj: 'Karar verilmiş.' }); },
    });
    await isAc('ORN-UE-0002');
    const p = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 3 adet');
    await screen.findByText(/Bu iş bitti: Red, Deneme Kalite/);
    fireEvent.click(screen.getByRole('button', { name: 'Sıradaki iş' }));
    await panel('Hatalı parça · ORN-UE-0003 · Op 20');
  });

  it('sıradaki işi bu arada başkası bitirdiyse o iş açılmaz, ondan sonraki açılır', async () => {
    ac({ hatalilar: [hatali(1, 5), hatali(2, 3), hatali(3, 4)], kararOncesi: (v) => { v.hatalilar![1]!.karar = 'red'; return null; } });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 5 adet');
    await panel('Hatalı parça · ORN-UE-0003 · Op 20');
    expect(screen.queryByRole('dialog', { name: /ORN-UE-0002/ })).toBeNull();
  });

  it('aynı anda iki karar: ikincisi yazılmaz, kimin ne karar verdiği görünür ve sıradakine geçilir', async () => {
    const s = ac({
      hatalilar: [hatali(1, 5), hatali(2, 3)],
      kararOncesi: (v) => { v.hatalilar![0] = { ...v.hatalilar![0]!, karar: 'red', kararKisi: { id: 8, ad: 'Deneme Kalite' }, kararZamani: '2026-03-04T06:59:00.000Z' }; return json(409, { kod: 'CAKISMA', mesaj: 'Karar verilmiş.' }); },
    });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 5 adet');
    expect(await screen.findByText(/Bu iş bitti: Red, Deneme Kalite/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sıradaki iş' }));
    await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    expect(adresler(s)).toEqual(['hatali/1/karar']);
  });

  it('stokta karşılığı yoksa neden panelde yazar, seçim ve gerekçe durur', async () => {
    ac({ hatalilar: [hatali(1, 5)], kararOncesi: () => json(409, { kod: 'CAKISMA', mesaj: 'Stokta yeterli miktar yok.' }) });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    fireEvent.change(within(p).getByLabelText('Gerekçe'), { target: { value: 'Deneme' } });
    bas(p, 'Hurda: 5 adet');
    expect((await within(p).findByRole('alert')).textContent).toBe('Stokta yeterli miktar yok.');
    expect(kapali(p, 'Hurda: 5 adet')).toBe(false);
    expect(within(p).getByLabelText<HTMLTextAreaElement>('Gerekçe').value).toBe('Deneme');
  });
});

describe('4877 D2b: hatalı partinin bir kısmına karar', () => {
  // Sunucunun bölmesi: ayrılan yeni kayda, kalan eski kayda geçer.
  const bol = (v: Durum, adet: number, karantina: string | null = null): Response => {
    const k = v.hatalilar![0]!;
    const kalan = k.adet - adet;
    v.hatalilar![0] = { ...k, adet: kalan };
    const kayit = { ...k, id: 99, adet, karar: 'hurda', lot: { karantina, dogan: null, kaynak: null } };
    return json(200, { kayit, uyari: null, ncrNo: 'NCR-2026-0099', kurul: null, kalan: { kayitId: k.id, adet: kalan } });
  };
  const adetAlani = (p: HTMLElement) => within(p).getByLabelText<HTMLInputElement>('Karar verilecek adet');
  const adetYaz = (p: HTMLElement, d: string) => { fireEvent.change(adetAlani(p), { target: { value: d } }); };
  const PANEL = 'Hatalı parça · ORN-UE-0001 · Op 20';
  async function acik(v: Durum, islem: string[] = []) {
    const s = ac(v, islem);
    await isAc('ORN-UE-0001');
    const p = await panel(PANEL);
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    return { s, p };
  }

  it('adet kaydın tamamıyla gelir; azaltılınca kalan yazar, geçersiz adette düğme kapalı ve neden alanın altında', async () => {
    const { p } = await acik({ hatalilar: [hatali(1, 5)] });
    expect(adetAlani(p).value).toBe('5');
    expect(within(p).queryByText(/adet karar bekler/)).toBeNull();
    adetYaz(p, '2');
    expect(kapali(p, 'Hurda: 2 adet')).toBe(false);
    expect(within(p).getByText('3 adet karar bekler')).toBeTruthy();
    expect(within(p).getByText(/^2 adet emirden eksilir.*Kalan 3 adet karar bekler\. Karar geri alınamaz/)).toBeTruthy();
    bas(p, /^Red/);
    expect(adetAlani(p).value).toBe('2');
    for (const d of ['', '0', '6', '2,5', '-1']) {
      adetYaz(p, d);
      expect(kapali(p, 'Red')).toBe(true);
      expect(within(p).getByText('1 ile 5 arasında tam sayı yazın.')).toBeTruthy();
    }
    adetYaz(p, '5');
    expect(kapali(p, 'Red: 5 adet')).toBe(false);
    expect(within(p).queryByText(/adet karar bekler/)).toBeNull();
  });

  it('tek parçada ve arşivdeki emirde adet sorulmaz', async () => {
    for (const k of [hatali(1, 1), hatali(1, 5, { arsivde: true })]) {
      const { p } = await acik({ hatalilar: [k] });
      expect(within(p).queryByLabelText('Karar verilecek adet')).toBeNull();
      cleanup();
    }
  });

  it('bir kısmına karar: görülen adet de gider, kalan aynı kayıtla sıradaki iş olarak açılır; tamamında adet gitmez', async () => {
    const { s, p } = await acik({ hatalilar: [hatali(1, 5), hatali(2, 3)], kararOncesi: (v) => (v.hatalilar![0]!.adet === 5 ? bol(v, 2) : null) }, ['uretim-emirleri.emir-ac']);
    adetYaz(p, '2');
    bas(p, 'Hurda: 2 adet');
    const son = await screen.findByText('ORN-UE-0001: 2 adet hurdaya ayrıldı, NCR-2026-0099 açıldı; 3 adet karar bekliyor');
    const p2 = await panel(PANEL);
    expect(p2.contains(son)).toBe(true);
    expect(within(p2).queryByRole('button', { name: /Etiket|Telafi/ })).toBeNull();
    expect(adetAlani(p2).value).toBe('3');
    // Önceki seçim kalana taşınmaz.
    expect(kapali(p2, 'Kararı yaz')).toBe(true);
    bas(p2, /^Kabul/);
    bas(p2, 'Minör');
    await waitFor(() => { expect(kapali(p2, 'Kabul: 3 adet')).toBe(false); });
    bas(p2, 'Kabul: 3 adet');
    const p3 = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    // 4871: kabul edilen parçaya yeni etiket basılmaz; eskisi üstünde kalmasın.
    expect(within(p3).getByText(/3 adet kabul edildi, NCR-\d{4}-\d{4} açıldı\. Parçadaki hatalı etiketini sökün$/)).toBeTruthy();
    expect(adresler(s)).toEqual(['hatali/1/karar', 'hatali/1/karar']);
    expect(s.yazmalar[0]!.govde).toMatchObject({ karar: 'hurda', adet: 2, beklenenAdet: 5 });
    expect(s.yazmalar[1]!.govde).toMatchObject({ karar: 'kabul', beklenenAdet: 3 });
    expect(s.yazmalar[1]!.govde).not.toHaveProperty('adet');
  });

  it('4871: bir kısmı kabul edilince iki parça da yeni etiket alır; "etiketini sökün" yazmaz', async () => {
    const { p } = await acik({ hatalilar: [hatali(1, 5)], kararOncesi: (v) => bol(v, 2, 'ORN-UL-0001-H02') });
    bas(p, /^Kabul/);
    adetYaz(p, '2');
    bas(p, 'Kabul: 2 adet');
    expect((await screen.findByText(/2 adet kabul edildi, NCR-2026-0099 açıldı; 3 adet karar bekliyor$/)).textContent).not.toContain('sökün');
    expect(screen.getByText(/^Etiket Basılacaklar'da \(basma izni yok\)/)).toBeTruthy();
  });

  it('bu arada başkası bir kısmına karar verdiyse not ve seçim durur, ekran kalan adede döner', async () => {
    const { s, p } = await acik({
      hatalilar: [hatali(1, 5)], kararOncesi: (v) => { if (v.hatalilar![0]!.adet === 3) return null; v.hatalilar![0] = hatali(1, 3); return json(409, { kod: 'CAKISMA', mesaj: '3 adet kaldı; ekran yenilendi, kararı kalan adede göre yazın.' }); },
    });
    fireEvent.change(within(p).getByLabelText('Gerekçe'), { target: { value: 'Deneme' } });
    bas(p, 'Hurda: 5 adet');
    expect((await within(p).findByRole('alert')).textContent).toMatch(/^3 adet kaldı/);
    await waitFor(() => { expect(kapali(p, 'Hurda: 3 adet')).toBe(false); });
    expect(adetAlani(p).value).toBe('3');
    expect(within(p).getByLabelText<HTMLTextAreaElement>('Gerekçe').value).toBe('Deneme');
    bas(p, 'Hurda: 3 adet');
    await waitFor(() => { expect(s.yazmalar).toHaveLength(2); });
    expect(s.yazmalar[1]!.govde).toMatchObject({ beklenenAdet: 3 });
  });

  it('yazılan adet pencere kapanırken sorulmadan silinmez', async () => {
    ac({ hatalilar: [hatali(1, 5)] });
    await isAc('ORN-UE-0001');
    const p = await panel(PANEL);
    adetYaz(p, '2');
    bas(p, 'Kapat');
    await panel('Karar yazılmadı');
  });

  it('iki yeni etiket kalanın panelinden basılır; yazıcı hatası kararı geri almaz, yazıcısız cihazda Basılacaklar söylenir', async () => {
    const cevaplar = [json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Kâğıt bitti.', etiketSayisi: 0 }), json(200, { baskiId: 2, sonuc: 'gonderildi', ileti: null, etiketSayisi: 2 })];
    const durum = (): Durum => ({ hatalilar: [hatali(1, 5)], kararOncesi: (v) => bol(v, 2, 'ORN-UL-0001-H02'), yazici: () => cevaplar.shift()! });
    localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify({ 'hatali-parca': { yaziciId: 1, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'hatali-parca-100x50', sablonAd: 'ORN şablon' } }));
    const { s, p } = await acik(durum(), ['etiket-merkezi.bas']);
    adetYaz(p, '2');
    bas(p, 'Hurda: 2 adet');
    // İki yeni etiket kendiliğinden, tek baskıda gider; sonuç kalanın panelinde yazar.
    expect(await screen.findByText('Etiket (ORN-UL-0001-H02, ORN-UE-0001) basılmadı: Kâğıt bitti.')).toBeTruthy();
    const yeniden = screen.getByRole('button', { name: 'Yeniden bas' });
    act(() => { yeniden.click(); yeniden.click(); });
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-UL-0001-H02, ORN-UE-0001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden bas' })).toBeNull();
    expect(s.yazmalar.map((y) => y.yol.split('/').at(-1))).toEqual(['karar', 'etiket', 'etiket']);
    expect(s.yazmalar[1]!.govde).toMatchObject({ kayit: { tur: 'hatali-parca', idler: [99, 1] } });
    cleanup();
    localStorage.clear();
    const { p: p2 } = await acik(durum(), ['etiket-merkezi.bas']);
    adetYaz(p2, '2');
    bas(p2, 'Hurda: 2 adet');
    expect(await screen.findByText(/^Etiket Basılacaklar'da \(yazıcı seçili değil\)/)).toBeTruthy();
    // Etiket Merkezi'ne giden düğme, kalanın panelinde yazılanı sormadan silmez.
    fireEvent.change(within(await panel(PANEL)).getByLabelText('Gerekçe'), { target: { value: 'Deneme' } });
    expect(screen.getByText('Basılmadı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Etiket Merkezi'nde aç" }));
    await panel('Karar yazılmadı');
  });
});

describe('5678: karardan sonra etiket kendiliğinden basılır; yazıcıya giden iş sayılır', () => {
  const yaziciSec = (...turler: string[]) => {
    localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify(Object.fromEntries(turler.map((t) => [t, { yaziciId: 1, yaziciAd: 'ORN yazıcı', sablonAnahtar: `${t}-100x50`, sablonAd: 'ORN şablon' }]))));
  };
  const gitti = () => json(200, { baskiId: 2, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 });
  const baskilar = (s: ReturnType<typeof ac>) => s.yazmalar.filter((y) => y.yol === 'etiket').map((y) => (y.govde as { kayit: { tur: string; idler: number[] } }).kayit);
  const FASON_PANELI = 'Fason dönüşü kararı · ORN-UE-0007 · Op 30';
  const ETIKETLER = [{ tur: 'kalite-durum', id: 501, ad: 'ORN-UL-0007 K-01' }, { tur: 'kalite-durum', id: 502, ad: 'ORN-UL-0007 K-02' }, { tur: 'hatali-parca', id: 9, ad: 'ORN-UL-0007-H' }];
  const fasonKarari = async (v: Durum, islem = ['etiket-merkezi.bas']) => {
    const s = ac({ fason: [FASON], emirler: [EMIR], kararOncesi: (d) => { d.fason = []; return json(200, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null, etiketler: ETIKETLER }); }, ...v }, islem);
    await isAc('ORN-UE-0007');
    const p = await panel(FASON_PANELI);
    bas(p, 'Tamamı serbest (10)');
    const yaz = within(p).getByRole('button', { name: /^Kararı yaz \(10 adet\)/ });
    act(() => { yaz.click(); yaz.click(); });
    return s;
  };

  it('T6, T7: tür başına bir baskı gider; panel sıradaki işe geçse de yinelenmez, çıkmayan tek başına yeniden basılır', async () => {
    yaziciSec('kalite-durum', 'hatali-parca');
    let bitir: (r: Response) => void = () => undefined;
    const cevaplar: (Response | Promise<Response>)[] = [new Promise<Response>((t) => { bitir = t; }), json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Kâğıt bitti.', etiketSayisi: 0 }), gitti()];
    const s = await fasonKarari({ yazici: () => cevaplar.shift()! as Response });
    const ilk = await panel('İlk parça · ORN-UE-0006 · Op 20');
    expect(within(ilk).getByText('Etiket basılıyor: ORN-UL-0007 K-01, ORN-UL-0007 K-02')).toBeTruthy();
    expect(await within(ilk).findByText('Etiket (ORN-UL-0007-H) basılmadı: Kâğıt bitti.')).toBeTruthy();
    expect(within(ilk).getByText('Basılmadı')).toBeTruthy();
    await act(async () => { bitir(gitti()); await Promise.resolve(); });
    expect(await within(ilk).findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-UL-0007 K-01, ORN-UL-0007 K-02')).toBeTruthy();
    expect(baskilar(s)).toEqual([{ tur: 'kalite-durum', idler: [501, 502] }, { tur: 'hatali-parca', idler: [9] }]);
    fireEvent.click(within(ilk).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(ilk).findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-UL-0007-H')).toBeTruthy();
    expect(baskilar(s).slice(2)).toEqual([{ tur: 'hatali-parca', idler: [9] }]);
  });

  it('T6: cevabı gelmeyen baskı kendiliğinden yinelenmez; yeniden basmadan önce yazıcıya bakılması sorulur', async () => {
    yaziciSec('kalite-durum', 'hatali-parca');
    const cevaplar: (() => Response)[] = [() => { throw new TypeError('ag yok'); }, gitti, gitti];
    const s = await fasonKarari({ yazici: () => cevaplar.shift()!() });
    expect(await screen.findByText(/çıktı mı bilinmiyor, yazıcıya bakın/)).toBeTruthy();
    expect([screen.queryByText('Yazıcıya bakın') !== null, screen.queryByText('Basılmadı')]).toEqual([true, null]);
    expect(baskilar(s)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden bas' }));
    bas(await panel('Etiket yazıcıdan çıktı mı?'), 'Çıktı');
    expect(baskilar(s)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden bas' }));
    bas(await panel('Etiket yazıcıdan çıktı mı?'), 'Çıkmadı, yeniden bas');
    await waitFor(() => { expect(baskilar(s)).toHaveLength(3); });
  });

  it('yazıcısı seçilmemiş tür Basılacaklar\'da kalır; basma izni olmayana ek satır yazılmaz', async () => {
    const s = await fasonKarari({ yazici: gitti });
    expect(await screen.findByText("Etiket Basılacaklar'da (yazıcı seçili değil): ORN-UL-0007 K-01, ORN-UL-0007 K-02")).toBeTruthy();
    expect(screen.getByText("Etiket Basılacaklar'da (yazıcı seçili değil): ORN-UL-0007-H")).toBeTruthy();
    expect(baskilar(s)).toEqual([]);
    cleanup();
    const t = await fasonKarari({ yazici: gitti }, []);
    await panel('İlk parça · ORN-UE-0006 · Op 20');
    expect(screen.queryByText(/[Ee]tiket/)).toBeNull();
    expect(baskilar(t)).toEqual([]);
  });

  it('bağlantı koparsa istek aynı kimlikle yinelenir, etiket bir kez basılır; reddedilen kararda basılmaz', async () => {
    yaziciSec('kalite-durum', 'hatali-parca');
    let kez = 0;
    const s = await fasonKarari({ yazici: gitti, kararOncesi: (d) => { kez += 1; if (kez === 1) throw new TypeError('ag yok'); d.fason = []; return json(200, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null, etiketler: ETIKETLER.slice(2) }); } });
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-UL-0007-H', {}, { timeout: 8000 })).toBeTruthy();
    expect([kez, baskilar(s).length]).toEqual([2, 1]);
    cleanup();
    const t = await fasonKarari({ yazici: gitti, kararOncesi: () => json(409, { kod: 'CAKISMA', mesaj: 'Karar az önce verildi.' }) });
    expect(await screen.findByText('Karar az önce verildi.')).toBeTruthy();
    expect(baskilar(t)).toEqual([]);
  }, 15_000);

  const gkkYaz = async (etiketler: unknown, islem: string[]) => {
    const s = ac({ giris: [GKK], fason: [FASON], yazici: gitti, kararOncesi: (d) => {
      d.giris = [{ ...GKK, durum: 'kapandi', gkkNo: 'GKK-2026-0002', kabulMiktar: '10.000', hataliMiktar: '0.000' }];
      return json(200, { kayit: d.giris[0], ayrinti: AYRINTI, ...(etiketler === undefined ? {} : { etiketler }) });
    } }, islem);
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, 'Kalanı uygun');
    bas(p, "GKK'yı kaydet");
    const onay = await panel("GKK'yı kaydet");
    act(() => { const d = within(onay).getByRole('button', { name: 'Kaydet' }); d.click(); d.click(); });
    return { s, f: await panel(FASON_PANELI) };
  };
  it('GKK kaydedilince lotun yeni etiketi bir kez basılır, ayrıca "Etiketi bas" sorulmaz; basılacak yoksa ya da kişi basamıyorsa düğme kalır', async () => {
    const lot = [{ tur: 'kalite-durum', id: 31, ad: 'LT-000123 KBL-01' }];
    yaziciSec('kalite-durum');
    const { s, f } = await gkkYaz(lot, ['etiket-merkezi.bas', 'sayfa.etiket-merkezi']);
    expect(await within(f).findByText('Etiket basıldı, eskisinin üstüne yapıştırın: LT-000123 KBL-01')).toBeTruthy();
    expect(baskilar(s)).toEqual([{ tur: 'kalite-durum', idler: [31] }]);
    expect(within(f).queryByRole('button', { name: 'Etiketi bas' })).toBeNull();
    for (const [etiketler, islem] of [[undefined, ['etiket-merkezi.bas', 'sayfa.etiket-merkezi']], [lot, ['sayfa.etiket-merkezi']]] as const) {
      cleanup();
      const t = await gkkYaz(etiketler, [...islem]);
      expect(within(t.f).getByRole('button', { name: 'Etiketi bas' })).toBeTruthy();
      expect(baskilar(t.s)).toEqual([]);
    }
  });

  it('onaylanan ilk parçanın etiketi basılır; sırada iş kalmayınca sonucu listenin üstündedir', async () => {
    yaziciSec('kalite-durum');
    const cevaplar = [json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Kâğıt bitti.', etiketSayisi: 0 }), gitti()];
    const s = ac({ emirler: [EMIR], yazici: () => cevaplar.shift()!, kararOncesi: (d) => { d.emirler = []; return json(200, { adet: 6, etiketler: ETIKETLER.slice(0, 1) }); } }, ['etiket-merkezi.bas']);
    await isAc('ORN-UE-0006');
    const onay = await within(await panel('İlk parça · ORN-UE-0006 · Op 20')).findByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    await waitFor(() => { expect(onay.disabled).toBe(false); });
    fireEvent.click(onay);
    expect(await screen.findByText('Etiket (ORN-UL-0007 K-01) basılmadı: Kâğıt bitti.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const yeniden = screen.getByRole('button', { name: 'Yeniden bas' });
    act(() => { yeniden.click(); yeniden.click(); });
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-UL-0007 K-01')).toBeTruthy();
    expect(baskilar(s)).toEqual([{ tur: 'kalite-durum', idler: [501] }, { tur: 'kalite-durum', idler: [501] }]);
  });

  it('sırada iş kalmayınca: çıktığı bilinmeyen baskı kendiliğinden yinelenmez; basma izni olmayana etiketten söz edilmez', async () => {
    yaziciSec('kalite-durum');
    const listeden = async (yazici: () => Response, islem: string[]) => {
      const s = ac({ emirler: [EMIR], yazici, kararOncesi: (d) => { d.emirler = []; return json(200, { adet: 6, etiketler: ETIKETLER.slice(0, 1) }); } }, islem);
      await isAc('ORN-UE-0006');
      const onay = await within(await panel('İlk parça · ORN-UE-0006 · Op 20')).findByRole<HTMLButtonElement>('button', { name: 'Onayla' });
      await waitFor(() => { expect(onay.disabled).toBe(false); });
      fireEvent.click(onay);
      return s;
    };
    const s = await listeden(() => { throw new TypeError('ag yok'); }, ['etiket-merkezi.bas']);
    expect(await screen.findByText(/çıktı mı bilinmiyor, yazıcıya bakın/)).toBeTruthy();
    expect(baskilar(s)).toHaveLength(1);
    cleanup();
    const t = await listeden(gitti, []);
    await waitFor(() => { expect(adresler(t)).toEqual(['ilk-parca/6/karar']); });
    expect(await screen.findByText(/onaylandı/)).toBeTruthy();
    expect(screen.queryByText(/[Ee]tiket/)).toBeNull();
    expect(baskilar(t)).toEqual([]);
  });

  it('T5: kurula giden kararda basılmaz; tamamı kabul edilip yola çıkan parçanın teslim etiketi basılır, "yapıştırın" denmez', async () => {
    yaziciSec('hatali-parca', 'teslim');
    const kabul = async (cevap: (k: KmHataliSatiri) => unknown) => {
      const s = ac({ hatalilar: [hatali(1, 5)], yazici: gitti, kararOncesi: (d) => { const k = d.hatalilar![0]!; d.hatalilar = []; return json(200, cevap(k)); } }, ['etiket-merkezi.bas']);
      await isAc('ORN-UE-0001');
      const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
      bas(p, /^Kabul/); bas(p, 'Minör'); bas(p, 'Kabul: 5 adet');
      await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/karar'))).toBe(true); });
      return s;
    };
    const s = await kabul((k) => ({ kayit: k, uyari: null, ncrNo: null, kurul: { id: 3, bekleyenler: ['Üretim'] } }));
    expect(await screen.findByText(/kurula gönderildi/)).toBeTruthy();
    expect(baskilar(s)).toEqual([]);
    cleanup();
    const t = await kabul((k) => ({ kayit: { ...k, karar: 'kabul', sonraki: { durum: 'yolda', teslimId: 77 } }, uyari: null, ncrNo: 'NCR-2026-0001', kurul: null }));
    expect(await screen.findByText('Teslim etiketi basıldı: ORN-UE-0001')).toBeTruthy();
    expect(baskilar(t)).toEqual([{ tur: 'teslim', idler: [77] }]);
  });
});

describe('çift dokunuş sıradaki işe karar yazmaz', () => {
  it('kendiliğinden açılan ilk parçanın onayı kısa süre kapalıdır; satırdan açılanınki açıktır', async () => {
    const s = ac({ emirler: [EMIR], fason: [FASON] });
    await isAc('ORN-UE-0007');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    bas(f, 'Tamamı serbest (10)');
    bas(f, 'Kararı yaz (10 adet) ve sıradaki');
    const ilk = await panel('İlk parça · ORN-UE-0006 · Op 20');
    const onay = await within(ilk).findByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    expect(onay.disabled).toBe(true);
    fireEvent.click(onay);
    expect(adresler(s)).toEqual(['giris/fason/71/karar']);
    await waitFor(() => { expect(onay.disabled).toBe(false); }, { timeout: 2000 });
    fireEvent.click(onay);
    await waitFor(() => { expect(adresler(s)).toEqual(['giris/fason/71/karar', 'ilk-parca/6/karar']); });
    cleanup();
    ac({ emirler: [EMIR] });
    await isAc('ORN-UE-0006');
    expect((await within(await panel('İlk parça · ORN-UE-0006 · Op 20')).findByRole<HTMLButtonElement>('button', { name: 'Onayla' })).disabled).toBe(false);
  });
});

describe('gelen malzeme ve dış işlem dönüşü', () => {
  const kabul = (p: HTMLElement) => within(p).getByRole('button', { name: /^Kabul/ }).getAttribute('aria-pressed');

  it('5839: reddedilen parçadan yapılmış, bulunamayan ürün sıradaki işe geçince de söylenir', async () => {
    const fasonUyarisi = 'Reddedilen alt parçadan ORN-UE-0009 işinde 2 adet yapılmıştı, bekleyenler arasında bulunamadı; bakın.';
    ac({ fason: [FASON], fasonUyarisi });
    await isAc('ORN-UE-0007');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    bas(f, 'Tamamı serbest (10)');
    bas(f, 'Kararı yaz (10 adet)');
    expect(await screen.findByText((m) => m.includes(fasonUyarisi))).toBeTruthy();
  });

  it('bütün maddeler uygun ve sertifika varsa Kabul seçili gelir; kayıttan sonra dış işlem dönüşü açılır', async () => {
    const s = ac({ giris: [GKK], fason: [FASON] });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    expect(kabul(p)).toBe('false');
    expect(within(p).getByText(/kontrole bakılmadı/)).toBeTruthy();
    bas(p, 'Kalanı uygun');
    expect(kabul(p)).toBe('true');
    expect(within(p).getByText('10 kg kabul.')).toBeTruthy();
    bas(p, "GKK'yı kaydet");
    bas(await panel("GKK'yı kaydet"), 'Kaydet');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    expect(s.yazmalar[0]!.govde).toMatchObject({ kabul: '10', hatali: '0', karar: null });
    expect(within(f).getByText(/GKK-2026-0002 verildi: Kabul/)).toBeTruthy();
    // Kısmi red: kalan adet bekler, fazlası yazılmaz.
    await waitFor(() => { expect(within(f).getByText('En az bir adede karar verin.')).toBeTruthy(); });
    fireEvent.change(within(f).getByLabelText('Serbest'), { target: { value: '7' } });
    fireEvent.change(within(f).getByLabelText('Red'), { target: { value: '4' } });
    expect(within(f).getByRole('alert').textContent).toMatch(/Toplam 11 adet, bekleyen 10 adedi aşıyor/);
    expect(kapali(f, 'Kararı yaz (11 adet)')).toBe(true);
    fireEvent.change(within(f).getByLabelText('Red'), { target: { value: '2' } });
    expect(within(f).getByText('9 adet karar yazılır; 1 adet bekler.')).toBeTruthy();
  });

  it('sertifika eksikse ya da bir madde uygun değilse Kabul seçili gelmez', async () => {
    ac({ giris: [{ ...GKK, sertifikaVar: false }] });
    await isAc('MK-0001');
    let p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, 'Kalanı uygun');
    expect(kabul(p)).toBe('false');
    const sertifikaMaddesi = within(p).getByRole('group', { name: 'Malzeme sertifikası var; kalite ve standart kartla aynı' });
    expect(within(sertifikaMaddesi).getByRole('button', { name: 'Uygun' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(p).getByText('Sertifika eklenmemiş; sertifika maddelerini ve sonucu kendiniz seçin.')).toBeTruthy();
    cleanup();
    ac({ giris: [GKK] });
    await isAc('MK-0001');
    p = await panel(/^Giriş kontrolü · MK-0001/);
    const madde = within(p).getByRole('group', { name: 'İrsaliye ve sipariş uyumlu' });
    fireEvent.click(within(madde).getByRole('button', { name: 'Uygun değil' }));
    bas(p, 'Kalanı uygun');
    expect(within(madde).getByRole('button', { name: 'Uygun değil' }).getAttribute('aria-pressed')).toBe('true');
    expect(kabul(p)).toBe('false');
    expect(within(p).getByText('Sonuç seçin.')).toBeTruthy();
    // Bakılan maddeler sorulmadan silinmez.
    bas(p, 'Kapat');
    await panel('Karar yazılmadı');
  });
});

describe('gelen malzemede ölçü, çift dokunuş ve yazılan değer', () => {
  const IADE: KmGirisKaydi = {
    ...GKK, siparisNo: null, tedarikciAdi: null, iade: true, durum: 'karar_bekliyor', kabulMiktar: '5.000', hataliMiktar: '5.000', iadeKarari: { bekleyen: '5.000', yenidenIslenen: '0', ozet: null, satirlar: [] },
  };
  const iadeYaz = async () => {
    const s = ac({ giris: [IADE] });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    fireEvent.change(within(p).getByRole('combobox', { name: /^Karar/ }), { target: { value: 'hurda' } });
    fireEvent.change(within(p).getByRole('textbox', { name: /^Miktar/ }), { target: { value: '2' } });
    fireEvent.change(within(p).getByRole('textbox', { name: /^Gerekçe/ }), { target: { value: 'Deneme' } });
    return { s, p };
  };
  // Üstteki çarpı; altta aynı adlı düğme de olabilir.
  const kapat = (p: HTMLElement) => { fireEvent.click(within(p).getAllByRole('button', { name: 'Kapat' })[0]!); };
  const ciftBas = async (s: ReturnType<typeof ac>, d: HTMLElement) => {
    act(() => { d.click(); d.click(); });
    await waitFor(() => { expect(s.yazmalar.length).toBeGreaterThan(0); });
    await act(() => new Promise((r) => { setTimeout(r, 50); }));
  };

  it('kart ölçüsü girilmeden Kabul seçili gelmez; ölçü sınır içindeyse gelir', async () => {
    ac({ giris: [GKK], ayrinti: { ...AYRINTI, olculer: [{ ad: 'Kalınlık', deger: '10 mm' }] } });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, 'Kalanı uygun');
    const kabul = () => within(p).getByRole('button', { name: /^Kabul/ }).getAttribute('aria-pressed');
    expect(kabul()).toBe('false');
    expect(within(p).getByText('1 kontrole bakılmadı; sonucu siz seçin.')).toBeTruthy();
    for (const [ad, deger] of [['alt sınır', '9'], ['üst sınır', '11'], ['ölçülen', '10']]) fireEvent.change(within(p).getByLabelText(`Kalınlık ${ad!}`), { target: { value: deger } });
    expect(kabul()).toBe('true');
  });

  it('girişi başkası bitirdiyse kayıt salt okunur görünür ve sıradaki işe geçilir', async () => {
    ac({
      giris: [GKK], fason: [FASON],
      kararOncesi: (v) => { v.giris = [{ ...GKK, durum: 'kapandi', gkkNo: 'GKK-2026-0009', kabulMiktar: '10.000', hataliMiktar: '0.000' }]; return json(409, { kod: 'CAKISMA', mesaj: 'Yazılmış.' }); },
    });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, 'Kalanı uygun');
    bas(p, "GKK'yı kaydet");
    bas(await panel("GKK'yı kaydet"), 'Kaydet');
    await within(p).findByText('GKK-2026-0009');
    bas(p, 'Sıradaki iş');
    await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
  });

  it('iade kararı ve dış işlem kararı çift dokunuşta bir kez gider', async () => {
    const { s, p } = await iadeYaz();
    bas(p, 'Kararı yaz');
    await ciftBas(s, within(await panel('Kararı yaz')).getByRole('button', { name: 'Kararı yaz' }));
    expect(adresler(s)).toEqual(['giris/11/iade-karari']);
    cleanup();
    const s2 = ac({ fason: [FASON] });
    await isAc('ORN-UE-0007');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    bas(f, 'Tamamı serbest (10)');
    await ciftBas(s2, within(f).getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    expect(adresler(s2)).toEqual(['giris/fason/71/karar']);
  });

  it('yazılan iade kararı ve seçilen ret miktarı sorulmadan silinmez', async () => {
    kapat((await iadeYaz()).p);
    await panel('Karar yazılmadı');
    cleanup();
    ac({ giris: [GKK] });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, /^Kısmi/);
    fireEvent.change(within(p).getByLabelText(/^Uygunsuz/), { target: { value: '3' } });
    kapat(p);
    await panel('Karar yazılmadı');
  });
});

describe('sıradaki iş görünen listeden gelir', () => {
  it('bir kısmı bekleyen iş kendini yeniden açmaz; ondan sonraki açılır', async () => {
    ac({
      fason: [FASON, { ...FASON, fasonIsEmriId: 72, uretimEmriId: 8, emirNo: 'ORN-UE-0008' }],
      kararOncesi: (v) => { v.fason = [{ ...FASON, bekleyen: '1.000', bekleyenAdet: 1 }, v.fason![1]!]; return json(200, { bekleyenAdet: 1, adimKapandi: false, acikKaldi: null }); },
    });
    await isAc('ORN-UE-0007');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    fireEvent.change(within(f).getByLabelText('Serbest'), { target: { value: '9' } });
    bas(f, 'Kararı yaz (9 adet) ve sıradaki');
    expect(await within(await panel('Fason dönüşü kararı · ORN-UE-0008 · Op 30')).findByText(/9 serbest, 1 adet bekliyor$/)).toBeTruthy();
  });

  it('5389: karardan sonra açık kalan operasyonun nedeni sonuç satırında yazar', async () => {
    ac({ fason: [FASON, { ...FASON, fasonIsEmriId: 72, uretimEmriId: 8, emirNo: 'ORN-UE-0008' }],
      kararOncesi: (v) => { v.fason = [v.fason![1]!]; return json(200, { bekleyenAdet: 0, adimKapandi: false, acikKaldi: 'katılacak parça bekleniyor' }); } });
    await isAc('ORN-UE-0007');
    const f = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    bas(f, 'Tamamı serbest (10)');
    bas(f, 'Kararı yaz (10 adet) ve sıradaki');
    expect(await within(await panel('Fason dönüşü kararı · ORN-UE-0008 · Op 30')).findByText(/10 serbest\. Operasyon açık kaldı: katılacak parça bekleniyor\./)).toBeTruthy();
  });

  it('süzülmüş listede yalnız görünen işler sıradadır', async () => {
    ac({ hatalilar: [hatali(1, 5)], fason: [FASON] });
    fireEvent.change(await screen.findByPlaceholderText('Parça, iş emri, lot, kişi'), { target: { value: 'ORN-UE-0001' } });
    await waitFor(() => { expect(screen.queryByText('ORN-UE-0007')).toBeNull(); });
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 5 adet');
    expect(await screen.findByText(/Burada bitirilecek başka iş kalmadı/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('son işin sonucu düğmesiyle listenin üstünde kalır; yeni iş açılınca kalkar', async () => {
    ac({ hatalilar: [hatali(1, 5)], kararOncesi: (v) => { v.fason = [FASON]; return null; } }, ['uretim-emirleri.emir-ac']);
    await isAc('ORN-UE-0001');
    const p = await panel('Hatalı parça · ORN-UE-0001 · Op 20');
    bas(p, /^Hurda/);
    bas(p, 'Minör');
    bas(p, 'Hurda: 5 adet');
    const satir = (await screen.findByText('Bitti')).closest('div')!;
    expect(within(satir).getByRole('button', { name: 'Telafi emri aç' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await isAc('ORN-UE-0007');
    await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    expect(screen.queryByText('Bitti')).toBeNull();
  });
});

describe('müşteri iadesi', () => {
  const iade = { ...GKK, siparisNo: null, tedarikciAdi: null, iade: true } satisfies KmGirisKaydi;
  it('bütün maddeler uygun olsa da Sağlam seçili gelmez', async () => {
    ac({ giris: [iade] });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, 'Kalanı uygun');
    expect(within(p).getByRole('button', { name: /^Sağlam/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('hatalı adet yazılınca kararı aynı pencerede sorulur, sıradaki işe geçilmez', async () => {
    const bekler: KmGirisKaydi = { ...iade, durum: 'karar_bekliyor', gkkNo: 'GKK-2026-0003', kabulMiktar: '0.000', hataliMiktar: '10.000', iadeKarari: { bekleyen: '10.000', yenidenIslenen: '0', ozet: null, satirlar: [] } };
    ac({ giris: [iade], fason: [FASON], kararOncesi: (v) => { v.giris = [bekler]; return json(200, { kayit: bekler, ayrinti: AYRINTI }); } });
    await isAc('MK-0001');
    const p = await panel(/^Giriş kontrolü · MK-0001/);
    bas(p, /^Tamamı hatalı/);
    bas(p, "GKK'yı kaydet");
    bas(await panel("GKK'yı kaydet"), 'Kaydet');
    expect(await within(p).findByRole('button', { name: 'Kararı yaz' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /Fason dönüşü/ })).toBeNull();
  });
});

describe('sıra ve komşu iş (5365)', () => {
  const ucu = () => ac({ hatalilar: [hatali(1, 5), hatali(2, 3), hatali(3, 4)] });
  it('pencere işin yerini yazar, oklar komşu işi açar; yazılan varken sorulur, vazgeçilince yazı durur', async () => {
    ucu();
    await isAc('ORN-UE-0002');
    const p = await panel('Hatalı parça · ORN-UE-0002 · Op 20');
    expect(within(p).getByText('Bu pencerede yapılan işler: 2 / 3')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Gerekçe'), { target: { value: 'Deneme' } });
    bas(p, 'Sonraki iş');
    bas(await panel('Karar yazılmadı'), 'Geri dön');
    expect(within(p).getByLabelText<HTMLTextAreaElement>('Gerekçe').value).toBe('Deneme');
    bas(p, 'Sonraki iş');
    bas(await panel('Karar yazılmadı'), 'Kaydetmeden geç');
    const p3 = await panel('Hatalı parça · ORN-UE-0003 · Op 20');
    expect(kapali(p3, 'Sonraki iş')).toBe(true);
    bas(p3, 'Önceki iş');
    await panel('Hatalı parça · ORN-UE-0002 · Op 20');
  });

  it('pencere açıkken ortadaki iş listeden düşerse "Sıradaki iş" onun yerine geçeni açar', async () => {
    const v: Durum = { fason: [71, 72, 73].map((id) => ({ ...FASON, fasonIsEmriId: id, uretimEmriId: id - 64, emirNo: `ORN-UE-000${String(id - 64)}` })) };
    const s = ac(v);
    await isAc('ORN-UE-0008');
    const p = await panel('Fason dönüşü kararı · ORN-UE-0008 · Op 30');
    v.fason = v.fason!.filter((x) => x.fasonIsEmriId !== 72);
    await act(async () => { await s.istemci.invalidateQueries({ queryKey: ['kalite-merkezi', 'giris', 'bekleyenler'] }); });
    await within(p).findByText(/başkası bitirmiş olabilir/);
    bas(p, 'Sıradaki iş');
    await panel('Fason dönüşü kararı · ORN-UE-0009 · Op 30');
  });

  it('açık işi başkası bitirince pencere ve yazılan kalır, söylenir ve sıradaki önerilir', async () => {
    const v: Durum = { fason: [FASON, { ...FASON, fasonIsEmriId: 72, uretimEmriId: 8, emirNo: 'ORN-UE-0008' }] };
    const s = ac(v);
    await isAc('ORN-UE-0007');
    const p = await panel('Fason dönüşü kararı · ORN-UE-0007 · Op 30');
    fireEvent.change(within(p).getByLabelText('Serbest'), { target: { value: '4' } });
    v.fason = [v.fason![1]!];
    await act(async () => { await s.istemci.invalidateQueries({ queryKey: ['kalite-merkezi', 'giris', 'bekleyenler'] }); });
    expect(await within(p).findByText(/başkası bitirmiş olabilir/)).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>('Serbest').value).toBe('4');
    bas(p, 'Sıradaki iş');
    bas(await panel('Karar yazılmadı'), 'Kaydetmeden geç');
    await panel('Fason dönüşü kararı · ORN-UE-0008 · Op 30');
    expect(s.yazmalar).toEqual([]);
  });
});
