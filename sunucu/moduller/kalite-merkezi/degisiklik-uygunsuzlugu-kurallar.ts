import { KARAR_KODU_ADLARI, type KararKodu } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { bindeMetni, tanimaEkle } from './kurallar.ts';

// 5411: değişiklik emrinin stok kararına bağlı uygunsuzluk (saf). Bağ kimliktedir: karar satırından türetilir, ayrı tablo tutulmaz.

type Govde = Record<string, unknown>;

export const DEGISIKLIK_NCR_KAYNAGI = 'Mühendislik değişikliği';
const ONEK = 'ncr-degisiklik-';
// Bir kararın ilk kaydı eksiz, sonrakiler sıra numaralıdır. Silinmiş kaydın kimliği yeniden kullanılır: ayırdığı parça kimliğine bağlı kaldığı
// için başka kimlikle açılan kayıt o parçayı kapanışta bırakamazdı.
export function siradakiKimlik(kararId: number, dolu: readonly string[]): string {
  const kume = new Set(dolu), kok = `${ONEK}${String(kararId)}`;
  if (!kume.has(kok)) return kok;
  let sira = 2;
  while (kume.has(`${kok}-${String(sira)}`)) sira += 1;
  return `${kok}-${String(sira)}`;
}
const sirasi = (kimlik: string): number => Number(/^ncr-degisiklik-\d+-(\d+)$/.exec(kimlik)?.[1] ?? '1');
export const kimlikSirasi = (a: string, b: string): number => sirasi(a) - sirasi(b);

// Kararın yaşayan kaydı. birakir: parçayı serbest bırakan kararla kapanmış.
export interface BagliKayit { kimlik: string; acik: boolean; birakir: boolean }
export interface KararPlani { notlar: string[]; ac: string | null }
// toplam: hedefte duran (yoldaki dahil); ayrilmamis: lotta duran, kırmızı olmayan ve ayrılabilecek olan. ayirir: karar lotu ayırmak ister.
export function kararPlani(kararId: number, g: { ayirir: boolean; kayitlar: readonly BagliKayit[]; toplam: bigint; ayrilmamis: bigint }): KararPlani {
  const notlar = g.kayitlar.filter((k) => k.acik).map((k) => k.kimlik);
  if (!g.ayirir || g.toplam <= 0n) return { notlar, ac: null };
  // Açık kayıt ya da "Hurda" gibi bırakmayan kapanış lotu zaten tutuyor: yeni kayıt yalnız ayrılmamış parça içindir.
  const tutuyor = g.kayitlar.some((k) => k.acik || !k.birakir);
  return { notlar, ac: tutuyor && g.ayrilmamis <= 0n ? null : siradakiKimlik(kararId, g.kayitlar.map((k) => k.kimlik)) };
}

const miktarMetni = (m: bigint, birim: string): string => `${bindeMetni(m).replace('.', ',')} ${birim}`;
const YENIDEN_ISLEM_NOTU = "Parça işlenip kontrolü geçince 'Yeniden işle' ile kapatın";
const lotluIslemNotu = (kod: KararKodu): string[] => (kod === 'rework' ? [`${YENIDEN_ISLEM_NOTU}; geçen adet o zaman yazılır.`] : []);

const kararCumlesi = (k: { emirNo: string; kod: KararKodu }): string => `${k.emirNo} kararı: ${KARAR_KODU_ADLARI[k.kod]}.`;
export interface KararMetni { emirNo: string; kod: KararKodu; not: string | null }
export const kararNotu = (k: KararMetni): string =>
  [kararCumlesi(k), ...lotluIslemNotu(k.kod), ...(k.not === null ? [] : [`Not: ${k.not}`])].join(' ');

export interface DegisiklikNcrGirdisi extends KararMetni {
  malzemeKod: string; malzemeAd: string; revizyon: string | null; birim: string;
  // Lotsuz stokta null: kayıt açılır, stok ayrılmaz.
  lotNo: string | null;
  toplam: bigint;
  // Kararın önceki açık kaydından sonra lota gelmiş, bu kayıtla ayrılacak miktar.
  sonradan: bigint | null;
}
// Kalite kararı boş bırakılır: son sözü kapanışta Kalite söyler. Lotun hepsi ayrılsın diye miktar yazılmaz; lotsuz stokta bilgidir.
export function degisiklikNcrGovdesi(g: DegisiklikNcrGirdisi, ncrNo: string, sorumlu: string, gun: string): Govde {
  const adet = miktarMetni(g.toplam, g.birim);
  const durum = g.lotNo === null ? `Lotu olmayan ${adet}; stokta ayrılmadı, depoda elle ayırın.`
    : `Karar anında lotta ${adet}.${g.sonradan === null ? '' : ` Lota sonradan gelen ${miktarMetni(g.sonradan, g.birim)} için açıldı.`}`;
  return {
    no: ncrNo, tarih: gun, kaynak: DEGISIKLIK_NCR_KAYNAGI, ciddiyet: 'Majör', parcaNo: g.malzemeKod, parcaAdi: g.malzemeAd, rev: g.revizyon ?? '', lot: g.lotNo ?? '', proje: '', emir: '',
    miktar: g.lotNo === null ? Number(bindeMetni(g.toplam)) : '', hataTipi: 'Doküman / konfigürasyon', sorumlu, durum: 'Açık',
    tanim: [kararCumlesi(g), durum, ...(g.lotNo !== null ? lotluIslemNotu(g.kod) : g.kod === 'rework' ? [`${YENIDEN_ISLEM_NOTU}.`] : []), ...(g.not === null ? [] : [`Not: ${g.not}`])].join(' '), mrb: 'Karar bekliyor', mrbGerekce: '',
  };
}
export const kararNotuEkle = (onceki: Govde, k: KararMetni): Govde => ({ ...onceki, tanim: tanimaEkle(onceki, kararNotu(k)) });
