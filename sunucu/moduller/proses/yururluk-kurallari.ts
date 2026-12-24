import { AdliDeger, icerikFarki, kodAdi, sadeMetin, type FarkBolumu, type FarkSatiri } from '#paylasilan/icerik-farki.ts';
import { AKSIYON_DURUMU_ADI, IS_OGESI_TURU, PFMEA_ONCELIGI_ADI } from '#paylasilan/pfmea.ts';
import type { PfmeaYayinCevabi } from '#paylasilan/sozlesme/proses.ts';
import type { NcSurumIcerigi } from './sorgular.ts';

// 4952: onaylanan NC sürümü ve yayınlanan PFMEA bir öncekinden neyle ayrılıyor. İki taraf da donmuş içeriktir.

const NC_KONTROL_ADLARI = { heidenhain: 'Heidenhain', iso: 'ISO' };
const NC_ALANLARI = {
  ad: 'Program adı', operasyon: 'Operasyon', programKimligi: 'Program kimliği', cizimRevizyonKodu: 'Teknik resim revizyonu', kontrol: 'Kontrol', makine: 'Tezgâh',
  camYazilimi: 'CAM yazılımı', camDosyasi: 'CAM dosyası', sifirNoktasi: 'Sıfır noktası', cevrimSuresiDk: 'Çevrim süresi (dk)', aciklama: 'Açıklama',
  kart: 'Takım', tutucu: 'Tutucu', cikintiMm: 'Çıkıntı (mm)', islem: 'İşlem',
};
export interface NcAdlari { kart: (id: number) => string | null; makine: (id: number) => string | null }

function ncBolumleri(s: NcSurumIcerigi, adlar: NcAdlari): FarkBolumu[] {
  const adli = (id: number, ad: string | null) => new AdliDeger(id, ad ?? `No ${String(id)}`);
  const { makineId, kontrol, ...program } = s.icerik.program;
  return [
    { kimlik: 'program', yer: null, alanlar: {
      // op_no numara defterinin değişmez numarasıdır; rota yeniden dizilince değişmez.
      ad: s.ad, operasyon: `OP ${String(s.opNo)}`, ...program, kontrol: kodAdi(NC_KONTROL_ADLARI, kontrol), makine: makineId === null ? null : adli(makineId, adlar.makine(makineId)),
    } },
    ...s.icerik.takimlar.map(({ tNo, malzemeId, ...t }): FarkBolumu => ({ kimlik: `takim ${tNo}`, yer: tNo, alanlar: { kart: adli(malzemeId, adlar.kart(malzemeId)), ...t } })),
    ...s.icerik.aparatlar.map(({ malzemeId, ...a }): FarkBolumu => ({ kimlik: `aparat ${String(malzemeId)}`, yer: `Aparat ${adli(malzemeId, adlar.kart(malzemeId)).metin}`, alanlar: a })),
  ];
}
export const ncSurumFarki = (eski: NcSurumIcerigi, yeni: NcSurumIcerigi, adlar: NcAdlari): FarkSatiri[] => icerikFarki(ncBolumleri(eski, adlar), ncBolumleri(yeni, adlar), NC_ALANLARI, ['cevrimSuresiDk', 'cikintiMm']);

type YayinIcerigi = PfmeaYayinCevabi['icerik'];
const PFMEA_ALANLARI = {
  kapsam: 'Kapsam', baslangic: 'Başlangıç', hedefTarih: 'Hedef tarih', ekip: 'Ekip', operasyonlar: 'Operasyonlar',
  operasyon: 'Operasyon', islev: 'İşlev', hataTuru: 'Hata türü', etki: 'Hata etkisi', siddet: 'Şiddet', neden: 'Neden', olasilik: 'Olasılık', onleme: 'Önleme', tespit: 'Tespit',
  tespitPuani: 'Tespit puanı', balonNo: 'Balon', nedenIsOgesiSira: 'Nedenin iş öğesi', aksiyonlar: 'Aksiyonlar', sonraSiddet: 'Aksiyon sonrası şiddet', sonraOlasilik: 'Aksiyon sonrası olasılık',
  sonraTespit: 'Aksiyon sonrası tespit puanı', gerekce: 'Gerekçe', oncelik: 'Öncelik', sonraOncelik: 'Aksiyon sonrası öncelik',
  tur: 'Tür', ad: 'Adı', isOgesiSira: 'İş öğesi', metin: 'İşlev', nominal: 'Ölçü', sinif: 'Sınıf', kritik: 'Kritik',
};

const AKSIYON_TURU_ADI = { onleme: 'Önleme', tespit: 'Tespit' };

function pfmeaBolumleri(i: YayinIcerigi, numarayla: boolean): FarkBolumu[] {
  const operasyon = (x: { operasyonId: number | null; opNo: number | null }): AdliDeger | null => {
    const o = i.operasyonlar.find((y) => (x.operasyonId === null ? y.opNo === x.opNo : y.operasyonId === x.operasyonId));
    const no = o?.opNo ?? x.opNo;
    if (x.operasyonId === null && no === null) return null;
    return new AdliDeger(numarayla ? no : x.operasyonId, `OP ${String(no ?? '')}${o === undefined || o.ad === '' ? '' : ` ${o.ad}`}`);
  };
  const { satirlar, isOgeleri, islevler, ekip, surum: _s, guncelleme: _g, guncelleyen: _k, ...planlama } = i.pfmea;
  const rotadakiler = i.operasyonlar.filter((o) => o.rotada).map((o) => operasyon(o)!);
  return [
    { kimlik: 'planlama', yer: null, alanlar: {
      ...planlama, ekip: ekip.map((e) => (e.gorev === null ? e.ad : `${e.ad} (${e.gorev})`)),
      operasyonlar: rotadakiler.length === 0 ? null : new AdliDeger(rotadakiler.map((o) => o.kimlik), rotadakiler.map((o) => o.metin).join(', ')),
    } },
    ...isOgeleri.map(({ sira, operasyonId, opNo, tur, ...o }): FarkBolumu => (
      { kimlik: `oge ${String(sira)}`, yer: `İş öğesi ${String(sira)}`, alanlar: { operasyon: operasyon({ operasyonId, opNo }), tur: kodAdi(IS_OGESI_TURU, tur), ...o } })),
    ...islevler.map(({ sira, operasyonId, opNo, ...f }): FarkBolumu => ({ kimlik: `islev ${String(sira)}`, yer: `İşlev ${String(sira)}`, alanlar: { operasyon: operasyon({ operasyonId, opNo }), ...f } })),
    ...satirlar.map(({ zincirNo, sira: _sira, operasyonId, opNo, aksiyonlar, oncelik, sonraOncelik, ...z }): FarkBolumu => ({
      kimlik: `zincir ${String(zincirNo)}`, yer: `Hata zinciri ${String(zincirNo)}: ${z.hataTuru}`,
      alanlar: {
        operasyon: operasyon({ operasyonId, opNo }), ...z, oncelik: kodAdi(PFMEA_ONCELIGI_ADI, oncelik), sonraOncelik: kodAdi(PFMEA_ONCELIGI_ADI, sonraOncelik),
        aksiyonlar: aksiyonlar.length === 0 ? null : new AdliDeger(aksiyonlar.map(({ gorevId: _i, gorevDurumu: _d, ...a }) => a), aksiyonlar.map((a) =>
          [`${AKSIYON_TURU_ADI[a.tur]}: ${a.metin}`, a.sorumlu, a.sonGun, AKSIYON_DURUMU_ADI[a.durum], a.tamamlanma, a.kanit].filter((x) => x !== null).join(', ')).join('; ')),
      },
    })),
    ...i.bosOperasyonlar.map((b): FarkBolumu => ({ kimlik: `bos ${String(b.operasyonId)}`, yer: `${operasyon(b)!.metin}: hata zinciri yok`, alanlar: { gerekce: b.gerekce } })),
    ...i.balonlar.map(({ no, ...b }): FarkBolumu => ({ kimlik: `balon ${String(no)}`, yer: `Balon ${sadeMetin(no)}`, alanlar: b })),
  ];
}
// Operasyon kimliğiyle karşılaştırılır: yalnız numarası yeniden dizilen operasyon fark değildir. Kimlik taşımayan eski yayında (4991 öncesi)
// numarayla karşılaştırılır; yoksa her satır kendi adıyla fark görünürdü.
export function pfmeaYayinFarki(eski: YayinIcerigi, yeni: YayinIcerigi): FarkSatiri[] {
  const numarayla = [eski, yeni].some((i) => i.operasyonlar.some((o) => o.operasyonId === null));
  return icerikFarki(pfmeaBolumleri(eski, numarayla), pfmeaBolumleri(yeni, numarayla), PFMEA_ALANLARI);
}
