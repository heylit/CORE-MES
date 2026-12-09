import {
  ON_ROTA_APARATLARI, ON_ROTA_DIS_TURLERI, ON_ROTA_OLCUM_ALETLERI, ON_ROTA_TAKIMLARI, ON_ROTA_TEMIN_TIPLERI, type OnRotaSinifi, type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { OnRotaKaydetGovdesi, OnRotaListeCevabi, OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { sayiCoz, type DuzenSutunu } from '../../ortak/arayuz/index.ts';
import { APARAT_ADI, DIS_TUR_ADI, disariVarsayilan, OLCUM_ADI, SINIF_ADI, TAKIM_ADI, TALASLI_SINIFLAR, talasliMi, TEMIN_ADI, tiptenDisTur, tiptenSinif } from './on-rota.ts';
import { bosOp, dogrula, govdeKur, ilkDegerler, ondalik, tipIstasyonu, type Degerler, type OnRota, type OpSatiri } from './on-rota-taslak.ts';

// Ön rota operasyon tablosu hücre içinde (4208 A): sütunlar, hücre okuma/yazma ve 4183 kuralları (tip -> sınıf ve yer, talaşlı
// olmayanda tezgâh ve takım kapalı). Form (OnRotaFormu) ile aynı taslağı yazar; kayıt gövdesi on-rota-taslak.ts'ten.

type Secenekler = Pick<OnRotaSecenekleriCevabi, 'operasyonTipleri' | 'istasyonlar' | 'makineler'>;

export type OpSutunu = 'opNo' | 'tip' | 'tanim' | 'yer' | 'sinif' | 'disTur' | 'istasyon' | 'makineler' | 'aparat' | 'takim' | 'takimNotu' | 'olcum' | 'standart'
  | 'ayarDk' | 'birimDk';

const secenek = <K extends string>(l: readonly K[], ad: Readonly<Record<K, string>>) => l.map((k) => ({ deger: k, baslik: ad[k] }));

// Tip ve istasyon kodla saklanır ve yapıştırılır ("TRN" ya da adı "CNC torna"); hücre adı gösterir.
export function opSutunlari(s: Secenekler): (DuzenSutunu & { anahtar: OpSutunu })[] {
  return [
    { anahtar: 'opNo', baslik: 'OP', tur: 'sayi', esAdlar: ['Op no', 'Sıra'] },
    { anahtar: 'tip', baslik: 'Operasyon tipi', tur: 'secim', esAdlar: ['Tip', 'Operasyon', 'Tip kodu'], secenekler: s.operasyonTipleri.map((t) => ({ deger: t.kod, baslik: t.ad })) },
    { anahtar: 'tanim', baslik: 'Tanım', esAdlar: ['Açıklama', 'İşlem'] },
    { anahtar: 'yer', baslik: 'Yer', tur: 'secim', esAdlar: ['İç / dış'], secenekler: [{ deger: 'ic', baslik: 'İçeride' }, { deger: 'dis', baslik: 'Dışarıda' }] },
    { anahtar: 'sinif', baslik: 'Tezgâh sınıfı', tur: 'secim', esAdlar: ['Sınıf', 'Tezgah'], secenekler: secenek(TALASLI_SINIFLAR, SINIF_ADI) },
    { anahtar: 'disTur', baslik: 'Dış işlem türü', tur: 'secim', esAdlar: ['Dış tür'], secenekler: secenek(ON_ROTA_DIS_TURLERI, DIS_TUR_ADI) },
    { anahtar: 'istasyon', baslik: 'İstasyon', tur: 'secim', secenekler: s.istasyonlar.map((x) => ({ deger: x.kod, baslik: x.ad })) },
    { anahtar: 'makineler', baslik: 'Makineler', kilitli: true },
    { anahtar: 'aparat', baslik: 'Aparat', tur: 'secim', secenekler: secenek(ON_ROTA_APARATLARI, APARAT_ADI) },
    { anahtar: 'takim', baslik: 'Takım', tur: 'secim', secenekler: secenek(ON_ROTA_TAKIMLARI, TAKIM_ADI) },
    { anahtar: 'takimNotu', baslik: 'Takım notu' },
    { anahtar: 'olcum', baslik: 'Ölçüm aleti', tur: 'secim', esAdlar: ['Ölçüm', 'Alet'], secenekler: secenek(ON_ROTA_OLCUM_ALETLERI, OLCUM_ADI) },
    { anahtar: 'standart', baslik: 'Standart' },
    { anahtar: 'ayarDk', baslik: 'Ayar (dk)', tur: 'sayi', esAdlar: ['Ayar', 'Ayar süresi'] },
    { anahtar: 'birimDk', baslik: 'Birim (dk/adet)', tur: 'sayi', esAdlar: ['Birim', 'Birim süre', 'Süre'] },
  ];
}

const tipi = (o: OpSatiri, s: Secenekler) => s.operasyonTipleri.find((t) => String(t.id) === o.operasyonTipiId);

export function opOku(o: OpSatiri, sutun: string, s: Secenekler): string {
  switch (sutun as OpSutunu) {
    case 'opNo': return o.opNo;
    case 'tip': return tipi(o, s)?.kod ?? (o.eskiTip !== null && String(o.eskiTip.id) === o.operasyonTipiId ? o.eskiTip.kod : '');
    case 'tanim': return o.tanim;
    case 'yer': return o.sinif === 'dis' ? 'dis' : 'ic';
    case 'sinif': return TALASLI_SINIFLAR.includes(o.sinif) ? o.sinif : '';
    case 'disTur': return o.disTur;
    case 'istasyon': return s.istasyonlar.find((x) => String(x.id) === o.istasyonId)?.kod ?? '';
    case 'makineler': return o.makineIdleri.map((id) => s.makineler.find((m) => m.id === id)?.kod ?? `#${String(id)}`).join(', ');
    case 'aparat': return o.aparat;
    case 'takim': return o.takim;
    case 'takimNotu': return o.takimNotu;
    case 'olcum': return o.olcumAleti;
    case 'standart': return o.standart;
    case 'ayarDk': return o.ayarDk;
    case 'birimDk': return o.birimDk;
  }
  return '';
}

// Formdaki seçimle aynı sonuç: tip seçilince sınıf ve yer tipten (ISL/KAP/FAS dışarıda başlar), yer değişince sınıf yeniden kurulur.
// Hücrede tip seçilince boş istasyon tipin varsayılanıyla dolar (formla aynı yardımcı, 4313-8); Excel yapıştırması doldurmaz (m4).
export function opYaz(o: OpSatiri, sutun: string, deger: string, s: Secenekler, { istasyonDoldur = true }: { istasyonDoldur?: boolean } = {}): OpSatiri {
  const tip = tipi(o, s);
  switch (sutun as OpSutunu) {
    case 'opNo': return { ...o, opNo: deger.trim() };
    case 'tip': {
      const t = s.operasyonTipleri.find((x) => x.kod === deger);
      if (t === undefined) return { ...o, operasyonTipiId: '' };
      const disarida = disariVarsayilan(t);
      return {
        ...o, operasyonTipiId: String(t.id), sinif: tiptenSinif(t, disarida), disTur: disarida ? tiptenDisTur(t) : '',
        ...(istasyonDoldur ? tipIstasyonu(o, t.varsayilanIstasyonId, s.istasyonlar, disarida) : {}),
        ...(disarida ? { istasyonId: '', makineIdleri: [], otoIstasyon: false } : {}),
      };
    }
    case 'tanim': return { ...o, tanim: deger };
    case 'yer':
      if (deger === 'dis') return { ...o, sinif: 'dis', disTur: tiptenDisTur(tip), istasyonId: '', makineIdleri: [], otoIstasyon: false };
      return o.sinif === 'dis' ? { ...o, sinif: tiptenSinif(tip, false), disTur: '' } : o;
    case 'sinif': return TALASLI_SINIFLAR.includes(deger as OnRotaSinifi) ? { ...o, sinif: deger as OnRotaSinifi } : o;
    case 'disTur': return { ...o, disTur: deger };
    case 'istasyon': {
      const x = s.istasyonlar.find((i) => i.kod === deger);
      return { ...o, istasyonId: x === undefined ? '' : String(x.id), makineIdleri: [], otoIstasyon: false };
    }
    case 'makineler': return o;
    case 'aparat': return { ...o, aparat: deger };
    case 'takim': return { ...o, takim: deger };
    case 'takimNotu': return { ...o, takimNotu: deger };
    case 'olcum': return { ...o, olcumAleti: deger };
    case 'standart': return { ...o, standart: deger };
    case 'ayarDk': return { ...o, ayarDk: deger.trim() };
    case 'birimDk': return { ...o, birimDk: deger.trim() };
  }
  return o;
}

// Bu satırda sorulmayan hücre (formda görünmeyen alan): gri, açılmaz, klavyeyle atlanır.
export function opKapali(o: OpSatiri, sutun: string, s: Secenekler): boolean {
  const dis = o.sinif === 'dis';
  const talasli = !dis && talasliMi(tipi(o, s), o.sinif);
  if (sutun === 'sinif' || sutun === 'takim' || sutun === 'takimNotu') return !talasli;
  if (sutun === 'disTur') return !dis;
  if (sutun === 'istasyon' || sutun === 'aparat') return dis;
  return false;
}

const ALAN_SUTUNU: Readonly<Record<string, OpSutunu>> = {
  opNo: 'opNo', operasyonTipiId: 'tip', ayarDk: 'ayarDk', birimDk: 'birimDk', takim: 'takim', istasyonId: 'istasyon', makineIdleri: 'makineler',
};

// Hücre hataları: formun doğrulaması (dogrula) aynen, ayrıca sayı olmayan süre ve OP. Anahtar satırın k'si.
export function opHatalari(d: Degerler): { hucre: Map<string, Partial<Record<OpSutunu, string>>>; genel: string | null } {
  const h = dogrula(d);
  const hucre = new Map<string, Partial<Record<OpSutunu, string>>>();
  const koy = (k: string, s: OpSutunu, ileti: string) => { hucre.set(k, { [s]: ileti, ...hucre.get(k) }); };
  for (const [alan, ileti] of Object.entries(h)) {
    const m = /^operasyonlar\.(\d+)\.(\w+)$/.exec(alan);
    const o = m === null ? undefined : d.operasyonlar[Number(m[1])];
    const s = m === null ? undefined : ALAN_SUTUNU[m[2]!];
    if (o !== undefined && s !== undefined) koy(o.k, s, ileti);
  }
  for (const o of d.operasyonlar) {
    for (const s of ['ayarDk', 'birimDk'] as const) if (o[s].trim() !== '' && Number.isNaN(sayiCoz(o[s]) ?? 0)) koy(o.k, s, 'Sayı değil.');
  }
  return { hucre, genel: h['operasyonlar'] ?? null };
}

// Sonraki OP: en büyük OP'nin üstündeki ilk onluk (formdaki gibi).
export const sonrakiOpNo = (l: readonly OpSatiri[], ek = 0): number => (Math.floor(Math.max(0, ...l.map((o) => Number(o.opNo) || 0)) / 10) + 1 + ek) * 10;

// Yapıştırılan satır: önce tip (sınıf ve yeri kurar), sonra öteki hücreler; OP yoksa sıradaki onluk.
export function yapistirilanOp(r: Record<string, string>, opNo: number, s: Secenekler): OpSatiri {
  const sira: OpSutunu[] = ['tip', 'yer', 'opNo', 'tanim', 'sinif', 'disTur', 'istasyon', 'aparat', 'takim', 'takimNotu', 'olcum', 'standart', 'ayarDk', 'birimDk'];
  return sira.reduce((o, sutun) => {
    const v = r[sutun];
    return v === undefined || (v === '' && sutun === 'opNo') ? o : opYaz(o, sutun, v, s, { istasyonDoldur: false });
  }, bosOp(opNo));
}

// Üst tablo (parçalar) hücre içinde (4208 A): yalnız parçanın kendi alanları yazılır; sayılar operasyonlardan hesaplanır, parça kartı,
// sertifika ve notlar formdadır. Değişen parçalar Kaydet'te tek tek bugünkü kaydet ucuyla, listede görülen sürümle yazılır.
type Liste = OnRotaListeCevabi['onRotalar'][number];
export type ParcaSutunu = 'hamMalzeme' | 'hamOlcu' | 'temin' | 'miktar' | 'balonNo';
export interface ParcaTaslagi { hamMalzeme: string; hamOlcu: string; temin: OnRotaTeminTipi; miktar: string; balonNo: string }

export const PARCA_SUTUNLARI: readonly (DuzenSutunu & { anahtar: ParcaSutunu })[] = [
  { anahtar: 'hamMalzeme', baslik: 'Ham malzeme', esAdlar: ['Malzeme', 'Malzeme cinsi'] },
  { anahtar: 'hamOlcu', baslik: 'Ham ölçü', esAdlar: ['Ölçü'] },
  { anahtar: 'temin', baslik: 'Temin', tur: 'secim', esAdlar: ['Temin tipi'], secenekler: secenek(ON_ROTA_TEMIN_TIPLERI, TEMIN_ADI) },
  { anahtar: 'miktar', baslik: 'Üst başına', tur: 'sayi', esAdlar: ['Miktar', 'Adet'] },
  { anahtar: 'balonNo', baslik: 'Balon', tur: 'sayi', esAdlar: ['Balon no', 'Sıra no'] },
];

export function parcaTaslagi(r: Liste): ParcaTaslagi {
  return { hamMalzeme: r.hamMalzeme ?? '', hamOlcu: r.hamOlcu ?? '', temin: r.teminTipi, miktar: ondalik(r.miktar), balonNo: r.balonNo === null ? '' : String(r.balonNo) };
}

export function parcaOku(t: ParcaTaslagi, sutun: string): string {
  return sutun === 'temin' ? t.temin : (t[sutun as Exclude<ParcaSutunu, 'temin'>] ?? '');
}

export function parcaYaz(t: ParcaTaslagi, sutun: string, deger: string): ParcaTaslagi {
  if (sutun === 'temin') return ON_ROTA_TEMIN_TIPLERI.includes(deger as OnRotaTeminTipi) ? { ...t, temin: deger as OnRotaTeminTipi } : t;
  return PARCA_SUTUNLARI.some((s) => s.anahtar === sutun) ? { ...t, [sutun]: sutun === 'hamMalzeme' || sutun === 'hamOlcu' ? deger : deger.trim() } : t;
}

// Kök parçada miktar ve balon sorulmaz; aktarılmış parça donmuştur (formdaki gibi).
export function parcaKapali(r: Liste, sutun: string): boolean {
  if (r.durum === 'aktarildi') return true;
  return (sutun === 'miktar' || sutun === 'balonNo') && r.ustId === null;
}

// Formun doğrulamasıyla aynı iletiler (dogrula): üst başına miktar, balon, alım parçasında operasyon.
export function parcaHatalari(t: ParcaTaslagi, r: Liste): Partial<Record<ParcaSutunu, string>> {
  const h: Partial<Record<ParcaSutunu, string>> = {};
  if (r.ustId !== null && !(Number(t.miktar.replace(',', '.')) > 0)) h.miktar = 'Üst başına miktar sıfırdan büyük olmalı.';
  if (r.ustId !== null && t.balonNo !== '' && !/^[0-9]{1,4}$/.test(t.balonNo)) h.balonNo = '1-9999 arası tam sayı.';
  if (t.temin === 'alim' && r.ozet.operasyon > 0) h.temin = 'Alım parçasının operasyonu olmaz; önce operasyonları silin.';
  return h;
}

// Parçanın bütün kaydı (operasyonlar dahil) ayrıntıdan; yalnız tablodaki alanlar taslaktan. Sürüm listede görülendir: arada başkası
// kaydettiyse sunucu sürüm çakışmasıyla reddeder, o parça işaretli kalır.
export function parcaGovdesi(d: OnRota, t: ParcaTaslagi, listeSurumu: number): OnRotaKaydetGovdesi {
  const ilk = ilkDegerler(d, null);
  const tipAdi = (id: string) => d.operasyonlar.find((o) => o.operasyonTipi !== null && String(o.operasyonTipi.id) === id)?.operasyonTipi?.ad ?? undefined;
  return { surum: listeSurumu, ...govdeKur({ ...ilk, hamMalzeme: t.hamMalzeme, hamOlcu: t.hamOlcu, teminTipi: t.temin, miktar: t.miktar, balonNo: t.balonNo }, tipAdi) };
}
