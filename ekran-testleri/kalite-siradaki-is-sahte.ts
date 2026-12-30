import type { Page } from '@playwright/test';

// Kalite işleri listesinin sahte ve sentetik cevapları: iki hatalı parça, bir gelen malzeme, bir dış işlem dönüşü.
const hatali = (id: number, adet: number) => ({
  id, uretimEmri: { id: 700 + id, emirNo: `ORN-UE-020${String(id)}`, parcaNo: 'ORN-FLN-80', parcaAd: 'Deneme flanş' }, isEmri: { id: 70 + id, opNo: 20, ad: 'Delik frezeleme' },
  hedefEmir: { id: 800 + id, emirNo: `ORN-UE-020${String(id)}-K1` }, kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'OD', ad: 'Ölçü dışı' },
  adet, aciklama: 'Delik üst sınırın dışında', kisi: { id: 9, ad: 'Deneme Operatör' }, makine: { id: 4, kod: 'ORN-FRZ-1', ad: 'Freze 1' }, zaman: `2026-12-24T0${String(id)}:00:00.000Z`,
  karar: null as string | null, kurul: null as { karar: string; ciddiyet: string } | null, oneri: null as { durum: string } | null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, lot: { karantina: `ORN-UL-020${String(id)}-H`, dogan: null, kaynak: null },
});
const GKK = {
  malKabulSatirId: 11, gkkNo: null as string | null, gkkTuru: 'hammadde', malKabulNo: 'ORN-MK-0001', zaman: '2026-12-23T08:00:00.000Z', malzemeId: 901, malzemeKod: 'ORN-HM-01', malzemeAd: 'Deneme sac levha 10 mm',
  birim: 'kg', partiId: 4, partiEtiketi: 'ORN-LT-000123', sertifikaVar: true, tedarikciAdi: 'Deneme Tedarikçi', siparisNo: 'ORN-SA-0001', miktar: '120.000', durum: 'gkk_bekliyor',
  kabulMiktar: null as string | null, hataliMiktar: null as string | null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
};
const AYRINTI = {
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'ORN-GKK-0001', cinsi: null, kalite: null, form: null, durum: null, yuzey: null, standartlar: [], tolerans: null,
  istenenSertifikalar: [], mensei: null, olculer: [{ ad: 'Kalınlık', deger: '10 mm' }], resimNo: null, revizyon: null, islemler: [], dokumNo: 'ORN-D-0001', tedarikciPartiNo: null, sertifikaNo: null, kontrol: null,
};
const FASON = {
  fasonIsEmriId: 71, uretimEmriId: 7, emirNo: 'ORN-UE-0207', opNo: 30, parcaNo: 'ORN-KVN-52', parcaAd: 'Deneme kovan', firmaAdi: 'Deneme Kaplama', malzemeKod: 'ORN-KVN-52', malzemeAd: 'Deneme kovan',
  birim: 'adet', gelen: '24.000', bekleyen: '24.000', gelenAdet: 24, bekleyenAdet: 24, sonZaman: '2026-12-24T05:00:00.000Z', malKabulNo: 'ORN-MK-0101', gkkAdimi: true,
};

export async function siradakiSahte(page: Page, gkkEtiketleri?: readonly { tur: string; id: number; ad: string }[]): Promise<Record<string, unknown>[]> {
  const kararlar: Record<string, unknown>[] = [];
  const hatalilar = [hatali(1, 5), hatali(2, 3)];
  let gkk = GKK;
  let fason = [FASON];
  const bos = { kayit: 0, adet: 0, sonZaman: null };
  await page.route('**/api/kalite-merkezi/olcum-isleri', (r) => r.fulfill({ json: { isler: [] } }));
  await page.route('**/api/kalite-merkezi/ilk-parca/bekleyenler', (r) => r.fulfill({ json: { emirler: [] } }));
  await page.route('**/api/kalite-merkezi/hatali/bekleyenler', (r) => r.fulfill({ json: { kayitlar: hatalilar.filter((x) => x.karar === null) } }));
  await page.route(/\/api\/kalite-merkezi\/hatali\/\d+$/, (r) => {
    const kayit = hatalilar.find((x) => x.id === Number(r.request().url().split('/').at(-1)))!;
    return r.fulfill({ json: { kayit, saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: { kayit: 3, adet: 7, sonZaman: null }, makineNeden: bos }, incelemeler: [], ncrNo: null, kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' } } });
  });
  await page.route(/\/api\/kalite-merkezi\/hatali\/\d+\/karar$/, (r) => {
    const kayit = hatalilar.find((x) => x.id === Number(r.request().url().split('/').at(-2)))!;
    const g = r.request().postDataJSON() as Record<string, unknown>;
    kararlar.push({ is: `hatali ${String(kayit.id)}`, karar: g.karar, ciddiyet: g.ciddiyet, ...(g.adet === undefined ? {} : { adet: g.adet, beklenenAdet: g.beklenenAdet }) });
    // Bir kısmına karar: ayrılan yeni kayda geçer, kalan kendi kaydında bekler.
    if (typeof g.adet === 'number') {
      kayit.adet -= g.adet;
      const ayrilan = { ...kayit, id: 90 + kayit.id, adet: g.adet, karar: String(g.karar), lot: { ...kayit.lot, karantina: `${kayit.lot.karantina}02` } };
      return r.fulfill({ json: { kayit: ayrilan, uyari: null, ncrNo: `ORN-NCR-009${String(kayit.id)}`, kurul: null, kalan: { kayitId: kayit.id, adet: kayit.adet } } });
    }
    // Majör kararı kurula gider: uygulanmaz, numarası yoktur, kayıt imza listesine geçer.
    if (g.ciddiyet !== 'Minör') {
      kayit.kurul = { karar: String(g.karar), ciddiyet: String(g.ciddiyet) };
      return r.fulfill({ json: { kayit, uyari: null, ncrNo: null, kurul: { id: 90 + kayit.id, bekleyenler: ['Üretim'] } } });
    }
    // Rework planlamaya öneridir: karar yazılmaz, kayıt karar bekleyenlerden çıkar.
    if (g.karar === 'rework') {
      kayit.oneri = { durum: 'bekliyor' };
      return r.fulfill({ json: { kayit, uyari: null, ncrNo: null, kurul: null, oneri: kayit.oneri } });
    }
    kayit.karar = String(g.karar);
    return r.fulfill({ json: { kayit, uyari: null, ncrNo: `ORN-NCR-000${String(kayit.id)}`, kurul: null } });
  });
  await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: { kayitlar: gkk.durum === 'kapandi' ? [] : [gkk], fason, kaynakta: [] } }));
  await page.route('**/api/kalite-merkezi/giris/11', (r) => r.fulfill({ json: { kayit: gkk, ayrinti: AYRINTI } }));
  await page.route('**/api/kalite-merkezi/giris/11/gkk', (r) => {
    const g = r.request().postDataJSON() as { kabul: string; hatali: string };
    kararlar.push({ is: 'gkk', kabul: g.kabul, hatali: g.hatali });
    gkk = { ...GKK, durum: 'kapandi', gkkNo: 'ORN-GKK-0002', kabulMiktar: g.kabul, hataliMiktar: g.hatali };
    return r.fulfill({ json: { kayit: gkk, ayrinti: AYRINTI, ...(gkkEtiketleri === undefined ? {} : { etiketler: gkkEtiketleri }) } });
  });
  await page.route('**/api/kalite-merkezi/giris/fason/71/karar', (r) => {
    const { serbest, sartli, red } = r.request().postDataJSON() as Record<string, unknown>;
    kararlar.push({ is: 'fason', serbest, sartli, red });
    fason = [];
    return r.fulfill({ json: { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null } });
  });
  return kararlar;
}
