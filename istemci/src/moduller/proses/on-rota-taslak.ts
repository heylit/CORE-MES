import type {
  OnRotaAparati, OnRotaDisTuru, OnRotaOlcumAleti, OnRotaSertifikasi, OnRotaSinifi, OnRotaTakimi, OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { OnRotaCevabi, OnRotaEkleGovdesi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { SeciliKayit } from '../../ortak/arayuz/index.ts';
import { karttanTanim } from './on-rota.ts';

// Ön rotanın düzenleme taslağı (form ve hücre içi tablo aynı taslağı yazar, 4208): sunucu kaydından taslak, doğrulama ve kayıt gövdesi.

export type OnRota = OnRotaCevabi['onRota'];

export interface OpSatiri {
  // Satırın ekrandaki kimliği (OP numarası düzenlenebildiği için ayrı); sunucuya gitmez.
  k: string;
  opNo: string; sinif: OnRotaSinifi; operasyonTipiId: string; tanim: string; disTur: string; standart: string; istasyonId: string;
  makineIdleri: number[]; aparat: string; takim: string; takimNotu: string; olcumAleti: string; ayarDk: string; birimDk: string;
  // Katalogdan kalkmış (pasif) tipin künyesi: listede yoksa adı yine görünür.
  eskiTip: { id: number; kod: string; ad: string | null } | null;
}
export interface Degerler {
  tanim: string; parca: SeciliKayit | null; hamMalzeme: string; hamOlcu: string; sartnameNotu: string;
  ustId: string; balonNo: string; miktar: string; teminTipi: OnRotaTeminTipi; sertifikalar: OnRotaSertifikasi[]; notlar: string; operasyonlar: OpSatiri[];
}

export const ondalik = (x: string | null): string => (x === null ? '' : String(Number(x)).replace('.', ','));
export const sayiYaz = (x: string): number | null => (x.trim() === '' ? null : Number(x.replace(',', '.')));
export const kimlikYaz = (x: string): number | null => (x === '' ? null : Number(x));

let sayac = 0;
const yeniAnahtar = (): string => { sayac += 1; return `y${String(sayac)}`; };

export function bosOp(opNo: number): OpSatiri {
  return {
    k: yeniAnahtar(), opNo: String(opNo), sinif: 'diger', operasyonTipiId: '', tanim: '', disTur: '', standart: '', istasyonId: '', makineIdleri: [], aparat: '', takim: '',
    takimNotu: '', olcumAleti: '', ayarDk: '', birimDk: '', eskiTip: null,
  };
}

export function ilkDegerler(r: OnRota | null, ustId: number | null): Degerler {
  if (r === null) {
    return {
      tanim: '', parca: null, hamMalzeme: '', hamOlcu: '', sartnameNotu: '', ustId: ustId === null ? '' : String(ustId), balonNo: '', miktar: ustId === null ? '' : '1',
      teminTipi: 'uretim', sertifikalar: [], notlar: '', operasyonlar: [bosOp(10)],
    };
  }
  return {
    tanim: r.tanim, parca: r.malzeme === null ? null : { id: r.malzeme.id, kod: r.malzeme.kod, ad: r.malzeme.ad ?? '' },
    hamMalzeme: r.hamMalzeme ?? '', hamOlcu: r.hamOlcu ?? '', sartnameNotu: r.sartnameNotu ?? '',
    ustId: r.ustId === null ? '' : String(r.ustId), balonNo: r.balonNo === null ? '' : String(r.balonNo), miktar: ondalik(r.miktar),
    teminTipi: r.teminTipi, sertifikalar: [...r.sertifikalar], notlar: r.notlar ?? '',
    operasyonlar: r.operasyonlar.map((o, i) => ({
      k: `s${String(i)}`,
      // Dış işlemin adı tanımda durur (ayrı alan sorulmaz); eski satırda tanım boşsa dış işlem adı gelir.
      opNo: String(o.opNo), sinif: o.sinif, operasyonTipiId: o.operasyonTipi === null ? '' : String(o.operasyonTipi.id), tanim: o.tanim ?? o.disIslem ?? '',
      eskiTip: o.operasyonTipi, disTur: o.disTur ?? '', standart: o.standart ?? '', istasyonId: o.istasyon === null ? '' : String(o.istasyon.id),
      makineIdleri: o.makineler.map((m) => m.id), aparat: o.aparat ?? '', takim: o.takim ?? '', takimNotu: o.takimNotu ?? '', olcumAleti: o.olcumAleti ?? '',
      ayarDk: ondalik(o.ayarDk), birimDk: ondalik(o.birimDk),
    })),
  };
}

export function dogrula(d: Degerler): Record<string, string> {
  const h: Record<string, string> = {};
  if (d.parca === null && d.tanim.trim() === '') h['tanim'] = 'Parça kartı seçin ya da kartı yoksa parçanın adını yazın.';
  if (d.ustId !== '' && !(Number(d.miktar.replace(',', '.')) > 0)) h['miktar'] = 'Üst başına miktar sıfırdan büyük olmalı.';
  if (d.balonNo.trim() !== '' && !/^[0-9]{1,4}$/.test(d.balonNo.trim())) h['balonNo'] = '1-9999 arası tam sayı.';
  if (d.teminTipi === 'alim' && d.operasyonlar.length > 0) h['operasyonlar'] = 'Alım parçasının operasyonu olmaz.';
  const nolar = new Set<string>();
  d.operasyonlar.forEach((o, i) => {
    const n = Number(o.opNo);
    if (!Number.isInteger(n) || n < 1 || n > 9999) h[`operasyonlar.${String(i)}.opNo`] = '1-9999 arası tam sayı.';
    if (o.operasyonTipiId === '') h[`operasyonlar.${String(i)}.operasyonTipiId`] = 'Operasyon tipini seçin.';
    else if (nolar.has(o.opNo)) h[`operasyonlar.${String(i)}.opNo`] = 'Bu OP numarası iki kez yazılmış.';
    nolar.add(o.opNo);
    if (o.ayarDk.trim() !== '' && !(Number(o.ayarDk.replace(',', '.')) >= 0)) h[`operasyonlar.${String(i)}.ayarDk`] = 'Eksi olmayan sayı.';
    if (o.birimDk.trim() !== '' && !(Number(o.birimDk.replace(',', '.')) > 0)) h[`operasyonlar.${String(i)}.birimDk`] = 'Sıfırdan büyük sayı.';
    if (o.takimNotu.trim() !== '' && o.takim === '') h[`operasyonlar.${String(i)}.takim`] = 'Takım notu için takım durumu seçin.';
  });
  return h;
}

export function govdeKur(d: Degerler, tipAdi: (id: string) => string | undefined): OnRotaEkleGovdesi {
  return {
    tanim: d.parca === null ? d.tanim : karttanTanim(d.parca), malzemeNo: d.parca?.id ?? null, hamMalzeme: d.hamMalzeme, hamOlcu: d.hamOlcu, sartnameNotu: d.sartnameNotu,
    ustId: kimlikYaz(d.ustId), balonNo: d.ustId === '' || d.balonNo.trim() === '' ? null : Number(d.balonNo),
    miktar: d.ustId === '' ? null : sayiYaz(d.miktar), teminTipi: d.teminTipi, sertifikalar: d.sertifikalar, notlar: d.notlar,
    operasyonlar: d.operasyonlar.map((o) => {
      const dis = o.sinif === 'dis';
      return {
        opNo: Number(o.opNo), sinif: o.sinif, operasyonTipiId: kimlikYaz(o.operasyonTipiId), tanim: o.tanim,
        disIslem: dis ? (o.tanim.trim() || tipAdi(o.operasyonTipiId) || null) : null,
        disTur: dis && o.disTur !== '' ? (o.disTur as OnRotaDisTuru) : null,
        standart: o.standart, istasyonId: dis ? null : kimlikYaz(o.istasyonId), makineIdleri: dis ? [] : o.makineIdleri,
        aparat: dis || o.aparat === '' ? null : (o.aparat as OnRotaAparati), takim: dis || o.takim === '' ? null : (o.takim as OnRotaTakimi), takimNotu: dis ? '' : o.takimNotu,
        olcumAleti: o.olcumAleti === '' ? null : (o.olcumAleti as OnRotaOlcumAleti), ayarDk: sayiYaz(o.ayarDk), birimDk: sayiYaz(o.birimDk),
      };
    }),
  };
}
