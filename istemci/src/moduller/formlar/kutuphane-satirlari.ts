import type { SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import type { DisKaynakSatiri } from '#paylasilan/sozlesme/dis-kaynak.ts';
import { DIS_KAYNAK_TURLERI, DIS_KAYNAK_TUR_ADLARI, type DisKaynakTuru } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TURLERI, YONETIM_BELGESI_TUR_ADLARI, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { SISTEM_FORMLARI, bosFormYolu, type SistemFormu } from '#paylasilan/sistem-formlari.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import { acikNotu, belgeDurumu } from './belgeler/gorunum.ts';
import { SABLON_DURUMU, listeOlabilir, tarihMetni } from './gorunum.ts';

// Formlar Merkezi'nin satırları: tasarlanan form, yüklenen form ve belge, mevzuat ve sistemin kendi ekranında doldurulan form aynı listededir.
export type DurumSuzgeci = 'yayinda' | 'taslak' | 'onay' | 'arsiv';
export type Kullanim = 'sistem' | 'dosya' | 'kagittan';
export interface Satir {
  anahtar: string; no: string; ad: string; bolumler: readonly number[]; bolum: string; rev: string | null; revTarihi: string | null; tur: YonetimBelgesiTuru | DisKaynakTuru; durum: { ad: string; ton: RozetTonu };
  suzgec: readonly DurumSuzgeci[]; kullanim: readonly Kullanim[]; yer: string | null; bosForm: string | null; notlar: readonly string[]; gecti: boolean; yol: string; form: SablonOzeti | null; belge: YonetimBelgesiSatiri | null;
}
export const TUR_ADLARI: Readonly<Record<Satir['tur'], string>> = { ...YONETIM_BELGESI_TUR_ADLARI, ...DIS_KAYNAK_TUR_ADLARI };
export const TURLER = [...YONETIM_BELGESI_TURLERI, ...DIS_KAYNAK_TURLERI] as const;

export const formSatiri = (f: SablonOzeti): Satir => ({
  // Yayımlanmamış formun revizyonu kâğıttakidir.
  anahtar: `f${String(f.id)}`, no: f.kod, ad: f.ad, bolumler: f.kategoriId === null ? [] : [f.kategoriId], bolum: f.kategori, rev: f.revNo ?? f.tasarim?.asilRevNo ?? null, revTarihi: f.revTarihi ?? f.tasarim?.asilRevTarihi ?? null,
  tur: 'form', durum: SABLON_DURUMU[f.durum], suzgec: [f.durum], kullanim: ['sistem'], yer: 'bu sayfada', bosForm: null, gecti: false, yol: f.durum === 'yayinda' ? `/formlar/${String(f.id)}` : `/formlar/tasarim/${String(f.id)}`,
  notlar: [...(f.tasarim?.kisisel === true ? ['Kişisel bilgi'] : []), ...(listeOlabilir(f) ? ['Liste olabilir'] : [])], form: f, belge: null,
});

export function belgeSatiri(b: YonetimBelgesiSatiri, durumVar: boolean): Satir {
  const acik = acikNotu(b);
  const sistem = SISTEM_FORMLARI.find((f) => f.anahtar === b.sistemFormu) ?? null;
  return {
    anahtar: `b${String(b.id)}`, no: b.numara, ad: b.ad, bolumler: [b.bolumId], bolum: b.bolum, rev: b.revNo ?? b.acik?.revNo ?? null, revTarihi: b.revTarihi ?? b.acik?.revTarihi ?? null,
    tur: b.tur, durum: belgeDurumu(b), gecti: b.gozdenGecirmeGecti, yol: `/formlar/belge/${String(b.id)}`, form: null, belge: b,
    kullanim: [sistem === null ? 'dosya' : 'sistem', ...(b.kagittan ? ['kagittan' as const] : [])], yer: sistem?.yer ?? null, bosForm: null,
    suzgec: [...(b.durum === 'yayinda' ? ['yayinda' as const] : b.durum === 'kaldirildi' ? ['arsiv' as const] : []), ...(b.acik === null ? [] : [b.acik.durum === 'taslak' ? 'taslak' as const : 'onay' as const])],
    // Durum sütunu yalnız hazırlayan ve yayımlayanda vardır; okuyan kaldırılmış belgeyi adının altında görür.
    notlar: [...(b.durum === 'kaldirildi' && !durumVar ? ['Yürürlükten kaldırıldı'] : []), ...(acik === null ? [] : [acik]), ...(b.gozdenGecirmeGecti && durumVar ? [`Gözden geçirme günü geçti: ${tarihMetni(b.gozdenGecirme)}`] : [])],
  };
}

// Birden çok bölümü ilgilendiren kayıt bölüm seçilince her birinde çıkar; bölümsüz olan bütün şirketindir.
export function mevzuatSatiri(k: DisKaynakSatiri, bolumAdi: (id: number) => string, hazirlar: boolean): Satir {
  const kaldirildi = k.durum === 'kaldirildi';
  return {
    anahtar: `m${String(k.id)}`, no: k.numara ?? '', ad: k.ad, bolumler: k.bolumler, bolum: k.bolumler.length === 0 ? 'Bütün şirket' : k.bolumler.length === 1 ? bolumAdi(k.bolumler[0] ?? 0) : 'Birden çok bölüm', rev: null, revTarihi: null,
    tur: k.tur, durum: kaldirildi ? { ad: 'Kaldırıldı', ton: 'pasif' } : { ad: 'Yürürlükte', ton: 'tamam' }, suzgec: [kaldirildi ? 'arsiv' : 'yayinda'], kullanim: [], yer: null, bosForm: null, gecti: k.gecti && hazirlar, yol: `/formlar/mevzuat/${String(k.id)}`, form: null, belge: null,
    notlar: [
      ...(k.yayin === null ? [] : [k.yayin]), ...(kaldirildi && !hazirlar ? ['Kaldırıldı'] : []),
      ...(hazirlar && k.gecti ? [`Kontrol günü geçti: ${tarihMetni(k.sonrakiKontrol)}`] : []), ...(k.etkiBekliyor ? ['Değişti, etkisi değerlendirilecek'] : []),
    ],
  };
}

const BOLUM_ADI: Readonly<Record<SistemFormu['bolum'], string>> = { kalite: 'Kalite', 'satin-alma': 'Satın Alma', satis: 'Satış' };
// Bölümü açılmamış sistem formu da solda bulunur; eksi numara kayıtlı bir bölümle karışmaz.
const ACILMAMIS: Readonly<Record<SistemFormu['bolum'], number>> = { kalite: -1, 'satin-alma': -2, satis: -3 };
// Sistem formu, ekranını açabilen kişiye görünür. Şirketin dosyası bağlanmışsa o satır ikisini birden gösterir; dosya kaldırılınca form yeniden kendi satırıyla çıkar.
export function sistemSatirlari(belgeler: readonly YonetimBelgesiSatiri[], bolumler: readonly { id: number; ad: string }[], yetkili: (i: Islem) => boolean): Satir[] {
  const bagli = new Set(belgeler.filter((b) => b.durum !== 'kaldirildi').map((b) => b.sistemFormu));
  return SISTEM_FORMLARI.filter((f) => !bagli.has(f.anahtar) && yetkili(f.islem)).map((f): Satir => {
    const bolum = bolumler.find((b) => sadelestir(b.ad).startsWith(sadelestir(BOLUM_ADI[f.bolum])));
    return {
      anahtar: `s${f.anahtar}`, no: f.kod ?? '', ad: f.ad, bolumler: [bolum?.id ?? ACILMAMIS[f.bolum]], bolum: bolum?.ad ?? BOLUM_ADI[f.bolum], rev: null, revTarihi: null, tur: 'form', durum: { ad: 'Yürürlükte', ton: 'tamam' },
      suzgec: ['yayinda'], kullanim: ['sistem'], yer: f.yer, bosForm: yetkili('kalite-merkezi.oku') ? bosFormYolu(f) : null, notlar: [], gecti: false, yol: f.yol, form: null, belge: null,
    };
  });
}
