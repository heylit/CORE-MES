import type { KmHataliIncelemeCevabi, KmHataliKararCevabi, KmHataliKararGovdesi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Kalite kararı gösteriminin örnek verisi: operatörün ayırdığı beş hatalı parça. Verilen kararın adedi bekleyenden düşer.
const KISI: Ornek['kisi'] = {
  id: 7, ad: 'Örnek Kaliteci', roller: ['kalite'],
  islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const KAYIT = 601, ADET = 5, HURDA = 2;
const SAAT_MS = 3_600_000;
const KURUL_KIPLERI: KmHataliIncelemeCevabi['kurulKipleri'] = { hurda: 'uyar', red: 'uyar', rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar' };
const an = (saatOnce: number): string => new Date(Date.now() - saatOnce * SAAT_MS).toISOString();
const SABIT: Readonly<Record<string, unknown>> = {
  '/kalite-merkezi/kimlik': { kisi: { id: KISI.id, ad: KISI.ad }, yonetici: false, kisiler: [], onaylayabilir: true },
  '/kalite-merkezi/degisiklikler': { surum: 0, degisiklikler: [] },
  '/olcu-aletleri': { aletler: [] },
  '/kalite-merkezi/olcu-aletleri': { cihazlar: [] },
  '/kalite-merkezi/emir-kaynaklari': { emirler: [] },
  '/kalite-merkezi/olcum-isleri': { isler: [] },
  '/kalite-merkezi/olcum-cevaplari': { olcumler: [] },
  '/kalite-merkezi/ayirmalar': { ayirmalar: [] },
  '/kalite-merkezi/alet-etkileri': { etkiler: [] },
  '/kalite-merkezi/giris/bekleyenler': { kayitlar: [], fason: [], kaynakta: [] },
  '/kalite-merkezi/ilk-parca/bekleyenler': { emirler: [] },
  '/kalite-merkezi/kurullar': { kurullar: [] },
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  '/bildirimler/ortada': { satirlar: [] },
  '/stok/sepet': { satirlar: [] },
  '/stok/teslim-kutusu/sayac': { gelen: 0 },
  '/stok/bakilacak-isler': { zaman: null, guncel: true, satirSayisi: 0, satirlar: [] },
};

const kaliteKarari: OrnekKur = (bolum) => {
  let bekleyen = bolum === 0 ? ADET : ADET - HURDA;
  let ncr = bolum;
  const kayit = (adet: number): KmHataliSatiri => ({
    id: KAYIT, uretimEmri: { id: 9908, emirNo: 'UE-ORN-BURC', parcaNo: 'ORN-PRC-4', parcaAd: 'ORN burç' }, isEmri: { id: 99800, opNo: 10, ad: 'Tornalama' }, hedefEmir: { id: 9908, emirNo: 'UE-ORN-BURC' },
    kaliteIsEmriId: 99810, reworkIsEmriId: null, hurdaNedeni: { id: 1, kod: 'H-01', ad: 'Ölçü dışı' }, adet, aciklama: 'Dış çap büyük kaldı', kisi: { id: 4, ad: 'Örnek Operatör' },
    makine: { id: 1, kod: 'ORN-CNC-T1', ad: 'Örnek CNC Torna' }, zaman: an(1), karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false,
  });

  function oku(yol: string): unknown {
    if (yol === '/kalite-merkezi/hatali/bekleyenler') return { kayitlar: bekleyen > 0 ? [kayit(bekleyen)] : [] };
    if (yol === `/kalite-merkezi/hatali/${String(KAYIT)}`) {
      return { kayit: kayit(bekleyen), saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: { kayit: 0, adet: 0, sonZaman: null }, makineNeden: null }, incelemeler: [], ncrNo: null, kurulKipleri: KURUL_KIPLERI } satisfies KmHataliIncelemeCevabi;
    }
    return SABIT[yol];
  }

  function kararYaz(g: KmHataliKararGovdesi): KmHataliKararCevabi {
    const adet = g.adet ?? bekleyen;
    bekleyen -= adet;
    if (g.karar === 'rework') {
      // Rework planlama onayına düşer: karar ve uygunsuzluk kaydı onayda yazılır.
      const oneri: NonNullable<KmHataliKararCevabi['oneri']> = {
        id: 1, hataliKaydiId: KAYIT, surum: 1, durum: 'bekliyor', ciddiyet: g.ciddiyet, not: g.not ?? null, sartnameId: null, operasyonTipiId: null, aciklama: null,
        oneren: { id: KISI.id, ad: KISI.ad }, onerildi: an(0), onayaDustu: an(0), kapanis: null,
      };
      return { kayit: { ...kayit(adet), oneri }, uyari: null, ncrNo: null, kurul: null, oneri, kalan: bekleyen > 0 ? { kayitId: KAYIT, adet: bekleyen } : null };
    }
    ncr += 1;
    return {
      kayit: { ...kayit(adet), id: bekleyen > 0 ? KAYIT + ncr : KAYIT, karar: g.karar, kararKisi: { id: KISI.id, ad: KISI.ad }, kararZamani: an(0), kararNotu: g.not ?? null, ncrKimlik: g.ncrKimlik },
      uyari: null, ncrNo: `ORN-NCR-${String(ncr)}`, kurul: null, kalan: bekleyen > 0 ? { kayitId: KAYIT, adet: bekleyen } : null,
    };
  }

  return {
    kisi: KISI,
    cevapla: ({ yontem, yol, govde }: OrnekIstegi) => {
      if (yontem === 'GET') return oku(yol);
      return yol === `/kalite-merkezi/hatali/${String(KAYIT)}/karar` ? kararYaz(govde as KmHataliKararGovdesi) : undefined;
    },
  };
};

export const ornekler: Readonly<Record<string, OrnekKur>> = { 'kalite-karari': kaliteKarari };
