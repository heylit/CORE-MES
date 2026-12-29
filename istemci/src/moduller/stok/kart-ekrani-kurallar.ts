import type { IstasyonSepetiSatiri, OkutCozCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { birimliMiktar } from './gorunum.ts';

// 4704: kart okutma ekranının kararları; ekran yalnız çizer. Adımı sunucu seçer (hedefAdimlar), burada düğme, durum ve sayılar türer.
export type KartEmri = NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['kartEmri']>;
export type KartAdimi = KartEmri['adimlar'][number];
export type KartEkranCevabi = Extract<OkutCozCevabi, { tur: 'malzeme' | 'teslim' }> & { kartEmri: KartEmri };

// Depocunun okuttuğu kart (malzeme alabileceği bir yerde, istasyonda değil) sepet akışında kalır; yeni ekran işi yapacak kişinindir.
// 4666: adıma bağlanmamış yoldaki teslimde iş açılmaz, yalnız teslim alınır; o etiket bugünkü ekranda kalır.
export function kartEkraniMi(c: OkutCozCevabi): c is KartEkranCevabi {
  if (c.tur === 'teslim') return c.kartEmri !== undefined && !(c.eylem === 'teslim-al' && c.adim == null);
  return c.tur === 'malzeme' && c.kartEmri !== undefined && !(c.anaEylem === 'teslim-et' && c.yerler.length > 0);
}

export type KartEylemTuru = 'al-ac' | 'al' | 'isi-ac' | 'gonder' | 'onceki-al';
export interface KartEylemi { tur: KartEylemTuru; adim: KartAdimi | null }
export type KartHaliAdi = 'yolda' | 'suruyor' | 'hazir' | 'bekleyen' | 'gonder' | 'baska';
export interface KartHali { hal: KartHaliAdi; ana: KartEylemi[]; ikinci: KartEylemi | null; neden: string | null }

const KAPALI_EMIR: Partial<Record<KartEmri['durum'], string>> = {
  taslak: 'Emir henüz yayında değil; iş açılmaz.', bitti: 'Emrin üretimi bitti.', iptal: 'Emir iptal; iş açılmaz.',
};
export const URETIM_YETKISI_YOK = 'İşi açmak üretim yetkisi ister.';

// Tek ana düğme duruma göre; yalnız aynı istasyonda birden çok başlatılabilir adım varsa her biri ayrı düğme olur (sistem seçmez).
// uretir: terminalde iş açma yetkisi.
export function kartHali(k: {
  emir: KartEmri; gelenVar: boolean; burada: boolean; gonderilir: boolean; bekleyenVar: boolean; uretir: boolean;
}): KartHali {
  const engel = k.emir.engel;
  const hedefler = k.emir.hedefAdimlar.flatMap((id) => k.emir.adimlar.find((a) => a.isEmriId === id) ?? []);
  const adim = hedefler[0] ?? null;
  const kapali = KAPALI_EMIR[k.emir.durum] ?? null;
  const acilir = k.uretir && engel === null && kapali === null;
  const ac = (tur: 'al-ac' | 'isi-ac'): KartEylemi[] => (acilir ? hedefler.filter((a) => a.durum !== 'tamam').map((a) => ({ tur, adim: a })) : []);
  const gonder: KartEylemi | null = k.gonderilir ? { tur: 'gonder', adim } : null;
  const nedensiz = engel ?? kapali ?? (k.uretir ? null : URETIM_YETKISI_YOK);
  if (k.gelenVar) {
    const isler = ac('al-ac');
    const al: KartEylemi = { tur: 'al', adim };
    return isler.length > 0 ? { hal: 'yolda', ana: isler, ikinci: al, neden: null } : { hal: 'yolda', ana: [al], ikinci: null, neden: nedensiz };
  }
  if (engel !== null) return { hal: 'baska', ana: [], ikinci: null, neden: engel };
  const isler = ac('isi-ac');
  if (adim?.durum === 'calisiyor') {
    return isler.length > 0 ? { hal: 'suruyor', ana: isler, ikinci: gonder, neden: null } : { hal: 'suruyor', ana: gonder ? [gonder] : [], ikinci: null, neden: nedensiz };
  }
  if (adim?.durum === 'bekliyor') {
    if (k.burada && isler.length > 0) return { hal: 'hazir', ana: isler, ikinci: gonder, neden: null };
    const baslar = isler.filter((e) => e.adim?.baslatilabilir);
    if (!k.burada && k.bekleyenVar) return { hal: 'bekleyen', ana: [{ tur: 'onceki-al', adim }], ikinci: baslar[0] ?? null, neden: null };
    if (baslar.length > 0) return { hal: 'hazir', ana: baslar, ikinci: gonder, neden: 'Malzemesi bu istasyonda görünmüyor.' };
  }
  if (gonder) return { hal: 'gonder', ana: [gonder], ikinci: null, neden: null };
  const bitti = adim?.durum === 'tamam' ? 'Bu istasyondaki adım bitti; gönderilecek parça yok.' : null;
  return { hal: 'baska', ana: [], ikinci: null, neden: bitti ?? kapali ?? (k.uretir ? 'Sıra bu adımda değil; önceki adımın parçası bekleniyor.' : URETIM_YETKISI_YOK) };
}

// Giren: adıma alınmış parça. Elde istasyondaki girdinin kaç adede yettiğidir; işten fazla malzeme Giren'i hedefin üstüne çıkarmaz.
// Elde bilinmiyorsa ve adımda daha parça bekleniyorsa bilinmez (null).
export function girenAdet(a: Pick<KartAdimi, 'biten' | 'hatali' | 'kalan'>, elde: number | null): number | null {
  const islenen = a.biten + a.hatali;
  if (a.kalan === 0) return islenen;
  return elde === null ? null : islenen + Math.min(elde, a.kalan);
}
// Giren'i belirleyen girdi: önceki adımın parçası; yoksa kartın kendi malzemesi; o da yoksa hepsi. Yan malzemenin (cıvata, helicoil)
// eksiği gelen parçayı az göstermez, malzeme satırında yazar.
export function parcaGirdileri<T extends { malzemeId: number; tasinan: boolean }>(malzemeler: readonly T[], kartMalzemesi: number): T[] {
  const tasinan = malzemeler.filter((m) => m.tasinan);
  if (tasinan.length > 0) return tasinan;
  const kartin = malzemeler.filter((m) => m.malzemeId === kartMalzemesi);
  return kartin.length > 0 ? kartin : [...malzemeler];
}
// Çubuğun tamamı: kola ayrılan hatalı hedeften düşmüştür, çubukta ayrı renkle yer tutar.
export const cubukToplami = (a: Pick<KartAdimi, 'hedef' | 'biten' | 'hatali' | 'kalan'>): number => Math.max(a.hedef, a.biten + a.hatali + a.kalan);

// Kartın burada üretilen, gönderilebilir satırı. Kart lota bağlıysa yalnız kartın lotları (kartın kendi lotu ve satırlarındakiler).
export function kartinSatiri<T extends Pick<IstasyonSepetiSatiri, 'uretimEmriId' | 'partiId'>>(satirlar: readonly T[], emirId: number, partiler: ReadonlySet<number> | null): T[] {
  return satirlar.filter((x) => x.uretimEmriId === emirId && (partiler === null || (x.partiId !== null && partiler.has(x.partiId))));
}

// Terminal düğmede yazan adımı açar; yalnız emirle açılırsa aynı istasyondaki başka adımı seçebilirdi. İş başlatılmaz.
export const terminalAdresi = (emirId: number, isEmriId: number, kartId: number | null): string =>
  `/uretim-terminali?emir=${String(emirId)}&is=${String(isEmriId)}${kartId === null ? '' : `&kart=${String(kartId)}`}`;

// Malzemenin birimi; bilinmiyorsa null. İşlenmiş parça da hammaddenin biriminde (ör. kg) izlenebilir, statüsü olması adet demek değildir.
export type BirimBul = (malzemeId: number, kod: string | null) => string | null;
const adetMi = (birim: string | null): boolean => birim?.trim().toLocaleLowerCase('tr') === 'adet';
// Satırların adedi: başka birimdeki satır (artan çubuk) adete katılmaz. Birimi bilinmeyen satır varsa ya da hiçbiri adet değilse bilinmez.
export function adetToplami(satirlar: readonly { malzemeId: number; kod: string | null; miktar: string }[], birimi: BirimBul): number | null {
  const birimler = satirlar.map((x) => birimi(x.malzemeId, x.kod));
  if (birimler.includes(null) || (satirlar.length > 0 && !birimler.some(adetMi))) return null;
  return satirlar.reduce((t, x, i) => (adetMi(birimler[i]!) ? t + Number(x.miktar) : t), 0);
}
// Gelen teslimlerin tek sözle toplamı. Birimler karışık ya da bilinmiyorsa miktarlar toplanmaz, teslim sayısı yazılır.
export function gelenMetni(gelenler: readonly Pick<Teslim, 'miktar' | 'malzemeId'>[], birimi: BirimBul): string {
  const birimler = new Set(gelenler.map((t) => birimi(t.malzemeId, null)));
  const [birim] = birimler;
  if (gelenler.length === 1) return birimliMiktar(gelenler[0]!.miktar, birim);
  if (birimler.size !== 1 || birim == null) return `${String(gelenler.length)} teslim`;
  return birimliMiktar(toplam(gelenler), birim);
}
const toplam = (satirlar: readonly { miktar: string }[]): string => String(Math.round(satirlar.reduce((t, x) => t + Number(x.miktar), 0) * 1000) / 1000);
// Rotada bir istasyondaki parça: işlenmemişi ve işlenmişi birlikte, birim başına tek sayı. Satırın miktarı gönderilip alınmamışı da
// içerir; o pay burada değil, yoldadır. Olmayan pay null.
export function yerMetni(satirlar: readonly { miktar: string; yolda: string; birim: string | null }[]): { burada: string | null; yolda: string | null } {
  const yaz = (pay: (x: { miktar: string; yolda: string }) => number): string | null => {
    const dolu = satirlar.map((x) => ({ birim: x.birim, miktar: String(pay(x)) })).filter((x) => Number(x.miktar) > 0);
    const birimler = [...new Set(dolu.map((x) => x.birim))];
    return dolu.length === 0 ? null : birimler.map((b) => birimliMiktar(toplam(dolu.filter((x) => x.birim === b)), b)).join(', ');
  };
  return { burada: yaz((x) => Number(x.miktar) - Number(x.yolda)), yolda: yaz((x) => Number(x.yolda)) };
}
