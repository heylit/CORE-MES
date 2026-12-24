import { AdliDeger, icerikFarki, kodAdi, sadeMetin, type FarkBolumu, type FarkSatiri } from '#paylasilan/icerik-farki.ts';
import type { AlanGovdesi, KodTuru, SayacKapsami, YaziTipi, Yontem } from '#paylasilan/sozlesme/markalama.ts';
import type { TanimSurumIcerigi } from './sorgular.ts';

// 4952: yazılan markalama tanımı bir önceki sürümünden neyle ayrılıyor. İki taraf da donmuş içeriktir.
// Ekrandaki adlarla aynıdır (istemci markalama/adlar.ts); istemci bu dosyayı ithal edemez.
const YONTEM_ADLARI: Readonly<Record<Yontem, string>> = {
  lazer: 'Lazer', nokta_vurus: 'Nokta vuruş', murekkep: 'Mürekkep / boya', elektrokimyasal: 'Elektrokimyasal', etiket: 'Etiket',
};
const YAZI_TIPI_ADLARI: Readonly<Record<YaziTipi, string>> = {
  gotik: 'Gotik (tırnaksız)', iso_3098: 'ISO 3098 teknik yazı', tek_cizgi: 'Tek çizgi (gravür)', nokta_matris_5x7: 'Nokta matris 5x7', ocr_a: 'OCR-A', ocr_b: 'OCR-B', din_1451: 'DIN 1451',
};
const KOD_TURU_ADLARI: Readonly<Record<KodTuru, string>> = { yok: 'Yalnız yazı', qr: 'QR', datamatrix: 'DataMatrix' };
const KAPSAM_ADLARI: Readonly<Record<SayacKapsami, string>> = { malzeme: 'Malzeme boyunca', emir: 'Her emirde baştan', yil: 'Her yıl baştan' };
const ICERIK_ADLARI: Readonly<Record<AlanGovdesi['icerik'], string>> = { seri: 'Seri no (birime özel)', sabit: 'Sabit metin' };
const ALANLAR = {
  operasyon: 'Operasyon', uretimEmriId: 'Üretim emri', cizimRevizyonKodu: 'Teknik resim revizyonu', seriSablonu: 'Seri no şablonu', sayacKapsami: 'Sayaç', baslangicSirasi: 'Başlangıç sırası',
  dogrulama: 'Doğrulama okutması', aktif: 'Etkin', model: '3B model', ad: 'Adı', icerik: 'İçerik', sabitMetin: 'Sabit metin', kodTuru: 'Kod', yontem: 'Yöntem',
  yaziYuksekligiMm: 'Yazı yüksekliği (mm)', yaziDerinligiMm: 'Yazı derinliği (mm)', yaziTipi: 'Yazı tipi', program: 'Program', yuzey: 'Yüzey', yer: 'Parça üstündeki yeri',
};

function bolumler({ tanim, alanlar }: TanimSurumIcerigi): FarkBolumu[] {
  const { operasyonId: _id, opNo, sayacKapsami, modelBelgeId, modelRevizyon, ...t } = tanim;
  return [
    { kimlik: 'tanim', yer: null, alanlar: {
      operasyon: `OP ${String(opNo)}`, ...t, sayacKapsami: kodAdi(KAPSAM_ADLARI, sayacKapsami),
      model: modelBelgeId === null ? null : new AdliDeger([modelBelgeId, modelRevizyon], `Belge ${String(modelBelgeId)} Rev ${String(modelRevizyon)}`),
    } },
    ...alanlar.map(({ sira, icerik, kodTuru, yontem, yaziTipi, yer, ...a }): FarkBolumu => ({
      kimlik: `marka ${String(sira)}`, yer: `${String(sira)}. marka: ${a.ad}`,
      alanlar: {
        ...a, icerik: kodAdi(ICERIK_ADLARI, icerik), kodTuru: kodAdi(KOD_TURU_ADLARI, kodTuru), yontem: kodAdi(YONTEM_ADLARI, yontem), yaziTipi: kodAdi(YAZI_TIPI_ADLARI, yaziTipi),
        yer: yer === null ? null : new AdliDeger(yer, `${yer.merkez.map(sadeMetin).join(' / ')}; ${sadeMetin(yer.enMm)} x ${sadeMetin(yer.boyMm)} mm; ${sadeMetin(yer.aciDerece)}°`),
      },
    })),
  ];
}
export const tanimSurumFarki = (eski: TanimSurumIcerigi, yeni: TanimSurumIcerigi): FarkSatiri[] => icerikFarki(bolumler(eski), bolumler(yeni), ALANLAR, ['yaziYuksekligiMm', 'yaziDerinligiMm']);
