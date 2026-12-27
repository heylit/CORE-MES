import {
  AZAMI_ON_ROTA_OPERASYONU, type OnRotaAparati, type OnRotaDisTuru, type OnRotaOlcumAleti, type OnRotaSertifikasi, type OnRotaSinifi, type OnRotaTakimi,
  type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { BenzerParca } from '#paylasilan/sozlesme/proses-benzer.ts';
import type { OperasyonOnerisi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaCevabi, OnRotaEkleGovdesi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { SeciliKayit } from '../../ortak/arayuz/index.ts';
import { disariVarsayilan, karttanTanim, tiptenDisTur, tiptenSinif } from './on-rota.ts';

// Ön rotanın düzenleme taslağı (form ve hücre içi tablo aynı taslağı yazar, 4208): sunucu kaydından taslak, doğrulama ve kayıt gövdesi.

export type OnRota = OnRotaCevabi['onRota'];

// Operasyon düzenleyicisinin yazdığı parça: madde listesi ya da parça bilgisi değişince sürüm artar ama yazılan geçerli kalır.
export const operasyonParcasi = (r: OnRota) => r.operasyonlar;

export interface OpSatiri {
  // Satırın ekrandaki kimliği (OP numarası düzenlenebildiği için ayrı); sunucuya gitmez.
  k: string;
  opNo: string; sinif: OnRotaSinifi; operasyonTipiId: string; tanim: string; disTur: string; standart: string; istasyonId: string;
  makineIdleri: number[]; aparat: string; takim: string; takimNotu: string; olcumAleti: string; ayarDk: string; birimDk: string;
  // Katalogdan kalkmış (pasif) tipin künyesi: listede yoksa adı yine görünür.
  eskiTip: { id: number; kod: string; ad: string | null } | null;
  // İstasyon tipin varsayılanından kendiliğinden doldu (4313-8 m2): tip değişince yenilenir; kullanıcı istasyon ya da makine seçince
  // düşer ve bir daha ezilmez. Sunucuya gitmez.
  otoIstasyon: boolean;
  // Süre önerisinden (4407) uygulanan değer: elle değişse de kalır ve kayıtla geri gider (yoksa ikinci kayıtta silinirdi).
  onerilenAyarDk: number | null; onerilenBirimDk: number | null;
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
    takimNotu: '', olcumAleti: '', ayarDk: '', birimDk: '', eskiTip: null, otoIstasyon: false, onerilenAyarDk: null, onerilenBirimDk: null,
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
      ayarDk: ondalik(o.ayarDk), birimDk: ondalik(o.birimDk), otoIstasyon: false,
      onerilenAyarDk: o.onerilenAyarDk === null ? null : Number(o.onerilenAyarDk), onerilenBirimDk: o.onerilenBirimDk === null ? null : Number(o.onerilenBirimDk),
    })),
  };
}

// Tip seçilince istasyon (4313-8): yalnız istasyon ve makine boşsa ya da istasyon önceki tipten kendiliğinden geldiyse tipin varsayılanı
// yazılır; elle seçilen ezilmez (m1, m2). Yalnız seçeneklerdeki (aktif) istasyon yazılır (m3). Dışarıda istasyon sorulmaz.
export function tipIstasyonu(
  o: Pick<OpSatiri, 'istasyonId' | 'makineIdleri' | 'otoIstasyon'>, varsayilan: number | null, istasyonlar: readonly { id: number }[], disarida: boolean,
): Partial<Pick<OpSatiri, 'istasyonId' | 'makineIdleri' | 'otoIstasyon'>> {
  const bos = o.istasyonId === '' && o.makineIdleri.length === 0;
  if (!bos && !o.otoIstasyon) return {};
  const id = !disarida && varsayilan !== null && istasyonlar.some((i) => i.id === varsayilan) ? String(varsayilan) : '';
  if (id === '') return o.otoIstasyon ? { istasyonId: '', makineIdleri: [], otoIstasyon: false } : {};
  return { istasyonId: id, makineIdleri: id === o.istasyonId ? o.makineIdleri : [], otoIstasyon: true };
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
        onerilenAyarDk: o.onerilenAyarDk, onerilenBirimDk: o.onerilenBirimDk,
      };
    }),
  };
}

// Benzer parçanın yürürlükteki rotasından operasyon satırları (4405): sınıf ve dış tür formdaki kuralla tipten çıkar. Süre boş gelir
// (1195 c); pasif tip eski künye olarak kalır, seçenek listesinde yoksa adı yine görünür.
export function benzerdenOperasyonlar(p: BenzerParca): OpSatiri[] {
  return p.operasyonlar.map((o) => {
    const t = o.operasyonTipi;
    const tip = t === null ? undefined : { kod: t.kod, grup: t.grup };
    return {
      ...bosOp(o.opNo), sinif: tiptenSinif(tip, o.disarida), operasyonTipiId: t === null ? '' : String(t.id), tanim: o.tanim,
      disTur: o.disarida ? tiptenDisTur(tip) : '', istasyonId: o.disarida || o.istasyonId === null ? '' : String(o.istasyonId),
      makineIdleri: o.disarida ? [] : [...o.makineIdleri], eskiTip: t === null || t.aktif ? null : { id: t.id, kod: t.kod, ad: t.ad },
    };
  });
}

// Özellikten operasyon önerisi (4406): formda (kaydedilmemiş satırlar dahil) aynı operasyon tipi varsa öneri "zaten var"dır.
export const zatenVar = (liste: readonly Pick<OpSatiri, 'operasyonTipiId'>[], o: OperasyonOnerisi): boolean =>
  liste.some((x) => x.operasyonTipiId === String(o.operasyonTipi.id));

// Seçilen öneriler listenin sonuna kural sırasıyla eklenir; OP no son OP'den 10'ar. Ön rota en çok AZAMI_ON_ROTA_OPERASYONU operasyon ve
// OP 9999 taşır (Risk k3): sığmayan eklenmez, sayısı döner. Mevcut satırlar değişmez; süre boş (1195 c); istasyon tipin varsayılanından.
export function onerilerdenOperasyonlar(
  liste: readonly OpSatiri[], secilen: readonly OperasyonOnerisi[], istasyonlar: readonly { id: number }[],
): { operasyonlar: OpSatiri[]; sigmayan: number } {
  const son = Math.max(0, ...liste.map((o) => Number(o.opNo) || 0));
  const yer = Math.max(0, AZAMI_ON_ROTA_OPERASYONU - liste.length);
  const eklenen: OpSatiri[] = [];
  for (const [i, o] of [...secilen].sort((a, b) => a.sira - b.sira || a.kuralId - b.kuralId).entries()) {
    const opNo = (Math.floor(son / 10) + 1 + i) * 10;
    if (eklenen.length >= yer || opNo > 9999) break;
    const t = o.operasyonTipi;
    const disarida = disariVarsayilan(t);
    const bos = bosOp(opNo);
    eklenen.push({
      ...bos, operasyonTipiId: String(t.id), tanim: o.tanim, sinif: tiptenSinif(t, disarida), disTur: disarida ? tiptenDisTur(t) : '',
      ...tipIstasyonu(bos, t.varsayilanIstasyonId, istasyonlar, disarida),
    });
  }
  return { operasyonlar: [...liste, ...eklenen], sigmayan: secilen.length - eklenen.length };
}

// Süre önerisi (4407): seçilen öneri alana yazılır ve önerilen değer satırda saklanır (sonra elle değişse de kalır, kayıtla gider).
export interface SureUygulamasi { k: string; alan: 'ayar' | 'birim'; dk: number }
export function sureleriUygula(liste: readonly OpSatiri[], secilen: readonly SureUygulamasi[]): OpSatiri[] {
  return liste.map((o) => secilen.filter((u) => u.k === o.k).reduce<OpSatiri>((y, u) => (u.alan === 'ayar'
    ? { ...y, ayarDk: ondalik(String(u.dk)), onerilenAyarDk: u.dk }
    : { ...y, birimDk: ondalik(String(u.dk)), onerilenBirimDk: u.dk }), o));
}
export const sureBildirimi = (secilen: readonly SureUygulamasi[]): string =>
  `${String(new Set(secilen.map((u) => u.k)).size)} operasyonda ${String(secilen.length)} süre uygulandı; kaydetmeden yazılmaz.`;
// Aktarım önizlemesinde "benzer ölçüm" işareti (4407 Risk 3): süresi öneriden uygulanıp elle değişmemiş operasyonlar. Önerilen değer istemci
// beyanıdır; işaret yalnız bilgi verir, onayı değiştirmez.
export const benzerOlcumluOplar = (r: Pick<OnRota, 'operasyonlar'>): number[] => r.operasyonlar.filter((o) =>
  (o.onerilenAyarDk !== null && o.ayarDk !== null && Number(o.ayarDk) === Number(o.onerilenAyarDk))
  || (o.onerilenBirimDk !== null && o.birimDk !== null && Number(o.birimDk) === Number(o.onerilenBirimDk))).map((o) => o.opNo);
