// 3708: fason adımının arkasındaki kontrol türü. Seçim rota adımında durur, emre adım ayarı gibi kopyalanır; rota, üretim emirleri ve plan
// aynı kuralı kullanır.
export const FASON_KONTROLLERI = ['gkk', 'kaynakta', 'kontrolsuz'] as const;
export type FasonKontrol = (typeof FASON_KONTROLLERI)[number];

// 3809: GKK yazısı kurumun adını Sistem Ayarları'ndan (kabuk.kurum-adi) alır; ayar boşsa yansız "bizde" yazılır.
export function fasonKontrolAdlari(kurumAdi: string | null): Readonly<Record<FasonKontrol, { baslik: string; not: string }>> {
  const ad = kurumAdi?.trim() ? kurumAdi.trim() : null;
  return {
    gkk: { baslik: ad === null ? 'GKK (bizde)' : `GKK (${ad})`, not: `${ad === null ? 'Parça bize döner' : `Parça ${ad} deposuna döner`}, mal kabul, GKK` },
    kaynakta: { baslik: 'Kaynağında muayene (firmada)', not: 'Muayene firmada; sonraki adım fasonsa parça doğrudan oraya gider' },
    kontrolsuz: { baslik: 'Kontrolsüz (doğrudan sonraki firmaya)', not: 'Aktarım kaydıyla sonraki firmaya gider' },
  };
}

// 4360: fason adımı iki türlüdür: dış üretim (parça işlenir) ya da dış muayene (parça firmada muayene edilir; NDT, CMM vb.). Akış ikisinde
// aynıdır; dönüşte kontrol istenirse rotaya ayrı operasyon olarak eklenir. Seçilmemişse Kalite kontrol grubundaki operasyonda dış muayene.
export const FASON_TURLERI = ['uretim', 'muayene'] as const;
export type FasonTuru = (typeof FASON_TURLERI)[number];
export const FASON_TURU_ADLARI: Readonly<Record<FasonTuru, string>> = { uretim: 'Dış üretim', muayene: 'Dış muayene' };
export const fasonTuruVarsayilani = (op: { grup: string | null } | undefined): FasonTuru => (op?.grup === 'KAL' ? 'muayene' : 'uretim');

// 4477: emrin kontrol modeli. 'eski' fason arkasına kendiliğinden kontrol adımı koyar (3708), 'rota' kontrolü rotadaki dış adımdan alır
// (4298), 'karantina' fason dönüşünü rotada adım olmadan karantinaya alır, kararı Kalite Merkezi verir. Emir açıldığı modelde biter.
export const KONTROL_MODELLERI = ['eski', 'rota', 'karantina'] as const;
export type KontrolModeli = (typeof KONTROL_MODELLERI)[number];
// 'karantina' da 'rota' gibi kontrolü kendiliğinden adım koymadan yürütür (aktarım yok, dönüş TMI girişidir); farkı yalnız dönüş kontrolüdür.
export const rotaKontrollu = (m: KontrolModeli | null | undefined): boolean => m === 'rota' || m === 'karantina';

// 4477: fason operasyonunda dönüşte kontrol. Boş GKK okunur (dönüş karantinaya girer); 'adet_hasar' bilerek seçilir (dönüş serbest girer).
// Eski kontrol türü (kontrol_turu, 3708) bu alana kopyalanmaz ve okunmaz: bugünkü rotalarda "kaynakta" yazılı olsa da arkasında GKK adımı var.
export const DONUS_KONTROLLERI = ['gkk', 'adet_hasar'] as const;
export type DonusKontrolu = (typeof DONUS_KONTROLLERI)[number];
export const DONUS_KONTROLU_ADLARI: Readonly<Record<DonusKontrolu, string>> = { gkk: 'GKK', adet_hasar: 'Yalnız adet ve hasar' };
export const donusKontroluOku = (v: string | null | undefined): DonusKontrolu => (v === 'adet_hasar' ? 'adet_hasar' : 'gkk');
export const KONTROL_BEKLEME_EN_COK_GUN = 60;

// 3809: fason adımının arkasına konan kontrol adımının operasyon tipi addan değil koddan bulunur (kalite grubu); ad değişse de eşleme bozulmaz.
export const KONTROL_TIPI_KODU: Readonly<Record<Exclude<FasonKontrol, 'kontrolsuz'>, string>> = { gkk: 'GKK', kaynakta: 'KYM' };
// 4298: fason sonrası kontrol rotada dış adım olarak durur (kaynaksız, süresiz, günlü); yalnız bu iki kalite tipinde seçilir.
export const KONTROL_DISI_TIPI_ILETISI = 'Dış kontrol yalnız GKK ya da kaynağında muayene tipindeki adımda seçilir.';
export function kontrolTipiMi(t: { grup: string | null; kod: string }): boolean {
  return t.grup === 'KAL' && (Object.values(KONTROL_TIPI_KODU) as string[]).includes(t.kod);
}
// Tip yoksa adım konamaz: emirde, rotada ve Hazırlık'ta aynı cümleyle uyarılır (sessiz atlama yok).
export function kontrolTipiEksikIletisi(kontrol: Exclude<FasonKontrol, 'kontrolsuz'>, opNo: number | null): string {
  const yer = opNo === null ? 'fason adımının' : `OP ${String(opNo)} adımının`;
  return kontrol === 'gkk'
    ? `GKK operasyon tipi (kod GKK, kalite grubu) tanımlı ya da aktif değil; ${yer} arkasına GKK adımı konamaz.`
    : `Kaynağında muayene operasyon tipi (kod KYM, kalite grubu) tanımlı ya da aktif değil; ${yer} arkasına muayene adımı konamaz.`;
}

export const KONTROLSUZ_SONRAKI_FASON_DEGIL = 'Kontrolsüz geçiş yalnız sonraki adım da fason ise seçilebilir.';
export const MUAYENE_SURESI_YOK = 'Kaynağında muayene süresi girilmedi; plan süre yok sayar.';
export const KONTROLSUZ_GKKYA_DONDU = 'Sonraki adım fason olmaktan çıktı; kontrol GKK\'ya döndü.';

// Kontrolsüz yalnız ara fasonda seçilebilir: zincirin son fason adımında kontrol her zaman vardır.
export function fasonKontrolSecilebilir(kontrol: FasonKontrol, sonrakiFason: boolean): boolean {
  return kontrol !== 'kontrolsuz' || sonrakiFason;
}

// Rota değişince geçersiz kalan seçim GKK'ya döner ve uyarı verir; geçerli seçim olduğu gibi kalır.
export function fasonKontrolDuzelt(kontrol: FasonKontrol, sonrakiFason: boolean): { kontrol: FasonKontrol; uyari: string | null } {
  return fasonKontrolSecilebilir(kontrol, sonrakiFason) ? { kontrol, uyari: null } : { kontrol: 'gkk', uyari: KONTROLSUZ_GKKYA_DONDU };
}

// Rota adımı uyarısı: kaynağında muayenede süre boşsa "süre yok"; başka seçimde süre anlamsızdır.
export function fasonKontrolUyarisi(kontrol: FasonKontrol, muayeneSaat: number | null): string | null {
  return kontrol === 'kaynakta' && muayeneSaat === null ? MUAYENE_SURESI_YOK : null;
}

export type KonanAdim = 'gkk' | 'kaynakta' | null;
export type MalKabulKapsami = 'gkk' | 'adet-hasar' | 'yok';

export interface FasonYolu {
  // Fason adımının arkasına kendiliğinden konan adım.
  konanAdim: KonanAdim;
  // Parça firmadan doğrudan ikinci firmaya gider (TMI'ye uğramaz).
  dogrudanSonrakiFirmaya: boolean;
  // Fason adımı bu kayıtla kapanır: aktarım (sonraki fason) ya da dönüş (mal kabulden).
  kapanis: 'aktarim' | 'donus';
  // Mal kabulde dönüş kaydı: GKK'ya bağlı tam kabul, yalnız adet ve hasar kontrolü ya da hiç.
  malKabul: MalKabulKapsami;
  // Fason dönüş payı (TMI'ye dönüş) plana eklenir mi.
  donusPayi: boolean;
}

// 2. madde tablosu; sonrakiFason yoksa kontrolsüz GKK sayılır (seçilemez, rota uyarır).
export function fasonYolu(kontrol: FasonKontrol, sonrakiFason: boolean): FasonYolu {
  const k = fasonKontrolDuzelt(kontrol, sonrakiFason).kontrol;
  if (k === 'gkk') {
    return { konanAdim: 'gkk', dogrudanSonrakiFirmaya: false, kapanis: 'donus', malKabul: 'gkk', donusPayi: true };
  }
  if (k === 'kaynakta') {
    return sonrakiFason
      ? { konanAdim: 'kaynakta', dogrudanSonrakiFirmaya: true, kapanis: 'aktarim', malKabul: 'yok', donusPayi: false }
      : { konanAdim: 'kaynakta', dogrudanSonrakiFirmaya: false, kapanis: 'donus', malKabul: 'adet-hasar', donusPayi: true };
  }
  return { konanAdim: null, dogrudanSonrakiFirmaya: true, kapanis: 'aktarim', malKabul: 'yok', donusPayi: false };
}

// 4298: 'rota' emirde kontrol rotadaki dış kontrol adımıdır; fason dönüşü her zaman TMI'ye giriştir (aktarım ve kendiliğinden adım yok).
// Ardıl GKK ise giriş kalite kararı bekler; kaynağında muayene ya da kontrolsüzde yalnız adet ve hasar kontrolüyle serbest girer.
export function fasonYoluRota(ardil: 'gkk' | 'kaynakta' | null): FasonYolu {
  return { konanAdim: null, dogrudanSonrakiFirmaya: false, kapanis: 'donus', malKabul: ardil === 'gkk' ? 'gkk' : 'adet-hasar', donusPayi: true };
}

// 4298 madde 7: rotanın eski kontrol türü seçimi 'rota' emirde okunmaz; arkasında dış kontrol adımı olmayan fason bu iletiyle uyarılır.
export function eskiKontrolAyariIletisi(kontrol: Exclude<FasonKontrol, 'kontrolsuz'>, opNo: number): string {
  return `OP ${String(opNo)}: fason sonrası kontrol adımı yok; eski ayar: ${kontrol === 'gkk' ? 'GKK' : 'kaynağında muayene'}. Gerekirse rotaya dış kontrol adımı eklenir.`;
}

// 4477: GKK'ya dönen fasonda karar bekleyen adet (emir sayfası ve tamamlama reddi aynı metni kullanır).
export const donusGkkdaMetni = (adet: number): string => `Dönüş GKK'da: ${String(adet)} adet`;

// 4477: GKK'ya dönen fasonun hemen ardında GKK operasyonu varsa kontrol iki kez yapılır (rota uyarısı; kayıt engellenmez).
export const KONTROL_IKI_KEZ = 'Kontrol iki kez yapılır; GKK operasyonunu çıkarın.';
