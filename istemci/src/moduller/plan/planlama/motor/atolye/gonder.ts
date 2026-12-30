import type { CanliDegistiAyrintisi, DortSaatAyrintisi, KapaliSaatAyrintisi, KapaliSaatIsi, PlanSurumCevabi, SenaryolarCevabi, SonradanBaslayanAyrintisi } from '#paylasilan/sozlesme/plan.ts';
import type { EskiSurumAyrintisi } from '#paylasilan/hata.ts';
import type { CalismaGeriAlCevabi, CalismaGonderSonucu, TaslaktanCalismayaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { TESIS_SAAT_DILIMI } from '#paylasilan/tesis-zamani.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AtolyeKomutuCevabi, AtolyeOlayi, EkMesaiEkleGovdesi, IsleriKaydirGovdesi, IsTasiGovdesi, IsTasiOnizlemesiCevabi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import { useBildirim } from '../../../../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yenidenDenenebilirMi } from '../../../../../ortak/veri/istek-kimligi.ts';
import type { CalismaKomutu } from '../../kayit.ts';
import type { PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
import { gorulenRota, type GorulenRota } from '../../gorulen-rota.ts';
import { useBekleyenUygula } from '../coz.ts';
import { gunAdi } from '../cizelge/kurallar.ts';
import { simdiSaati } from '../kurallar.ts';

// Çalışma planını gönderme: çalışma önce kaydedilir (sunucu yalnız kayıtlı çalışmayı yazar). Onaya gönderme ve "Onayla ve canlıya al" tek
// komuttur (3308-5 a): sunucu plan taslağını, onayı ve canlıya almayı aynı işlemde yapar; reddederse hiçbir şey yazılmaz, geride taslak
// kalmaz. Ayrı deneme kaydı yoktur (3308-5 a): çalışma planı ya onaya gider ya canlıya alınır. Kimin neyi yapabileceğine uçlar karar verir; ekran sunucunun cevabını gösterir.
export interface GonderSonucu {
  taslak: number; ad: string; yazilan: number; atlanan: number; yazilamaz: string[]; ekMesaiAtlanan: number; senaryolar: SenaryolarCevabi | null;
  // Sunucunun yazımda söyledikleri (örneğin terminalde durdurulmayı bekleyen iş, 3414-7 a); özetin sonuna eklenir.
  uyarilar?: string[];
}

export type GonderHedefi = 'onay' | 'canli';
// Gönderme hiçbir şey yazılmadan durdu ve ekran ne yapacağını bilir: 'gerekce' 4 saat kuralı (990 a), 'canli-degisti' liste okunduktan sonra
// canlı plan ilerledi (2311 S1), 'eski' ortak plan ya da taslak ilerledi: kişi yeni listeyi görmeden gönderemez. 'kapali-saat' (4931) vardiya
// düzenine göre kapalı saate düşen iş var; işler `kapaliSaat`tadır, kişi görüp kabul edebilir.
// 'bilinmiyor': cevap gelmedi; yazılıp yazılmadığını ekran bilmez, "alınamadı" demez.
export type GonderEngeli = 'gerekce' | 'canli-degisti' | 'eski' | 'kapali-saat' | 'bilinmiyor';
export class GonderHatasi extends Error {
  readonly engel: GonderEngeli | null;
  readonly kapaliSaat: readonly KapaliSaatIsi[];
  constructor(mesaj: string, engel: GonderEngeli | null = null, kapaliSaat: readonly KapaliSaatIsi[] = []) { super(mesaj); this.engel = engel; this.kapaliSaat = kapaliSaat; }
}
const CANLI_DEGISTI: CanliDegistiAyrintisi['neden'] = 'canli-degisti';
const ESKI_SURUM: EskiSurumAyrintisi['neden'] = 'eski-surum';
const DORT_SAAT: DortSaatAyrintisi['neden'] = 'dort-saat';
const KAPALI_SAAT: KapaliSaatAyrintisi['neden'] = 'kapali-saat';
const SONRADAN_BASLAYAN: SonradanBaslayanAyrintisi['neden'] = 'sonradan-baslayan';
const nedeni = (h: unknown): unknown => (h instanceof ApiHatasi && h.durum === 409 ? (h.govde.ayrinti as { neden?: unknown } | null | undefined)?.neden : undefined);
export const canliDegistiMi = (h: unknown): h is ApiHatasi => nedeni(h) === CANLI_DEGISTI;
export const eskiSurumMu = (h: unknown): h is ApiHatasi => nedeni(h) === ESKI_SURUM;
// 984 a: taslaktan sonra başlayan iş canlıya almayı durdurur; ekran çalışan işi sabitleyip yeniden dizmeyi sorar.
export const sonradanBaslayanMi = (h: unknown): h is ApiHatasi => nedeni(h) === SONRADAN_BASLAYAN;
export const kapaliSaatIsleri = (h: unknown): readonly KapaliSaatIsi[] | null => (nedeni(h) === KAPALI_SAAT ? ((h as ApiHatasi).govde.ayrinti as KapaliSaatAyrintisi).isler : null);
export const gerekceIsterMi = (h: unknown): h is ApiHatasi =>
  nedeni(h) === DORT_SAAT && ((h as ApiHatasi).govde.ayrinti as Partial<DortSaatAyrintisi>).gerekceIle === true;

// Uyarının metni: canlıyı en son kim, ne zaman aldı (GET /plan/surum); okunamazsa yalnız değiştiği söylenir.
export function canliDegistiIletisi(son: PlanSurumCevabi['sonCanliyaAlma'] | null | undefined): string {
  const kim = son ? `${son.kisi ?? 'Başka bir kişi'} ${new Date(son.zaman).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: TESIS_SAAT_DILIMI })} tarihinde canlıya aldı. ` : '';
  return `Bu plan hazırlandıktan sonra canlı plan değişti. ${kim}Canlıya alırsanız o değişiklikler bu planla değişir; önce canlıya alan kişiyle konuşun.`;
}
export const canliDegistiOku = (): Promise<string> =>
  api.get<PlanSurumCevabi>('/plan/surum').then((v) => canliDegistiIletisi(v.sonCanliyaAlma), () => canliDegistiIletisi(null));

const sebep = (h: unknown) => hataIletisi(h, 'sunucuya ulaşılamadı');

// Kişinin listede gördüğü üç sürüm: sunucu biri ilerlediyse hiçbir şey yazmaz (görülmeyen değişiklik canlıya gitmez).
export interface GorulenSurumler { calismaSurumu: number; taslakSurumu: number | null; planSurumu: number }
export type GondermeCevabi = { tur: 'gonderildi'; sonuc: GonderSonucu } | { tur: 'secim' };
export async function calismayiGonder(a: {
  komut: CalismaKomutu; ad: string; not: string | null; gorulen: GorulenSurumler; hedef: GonderHedefi;
  // 4 saat kuralını aşma gerekçesi (yalnız canlıya almada).
  dortSaatGerekcesi?: string | null;
  // Kişinin görüp kabul ettiği, kapalı saate düşen işler (yalnız canlıya almada).
  kapaliSaatKabul?: readonly number[];
}): Promise<GondermeCevabi> {
  const bas = a.hedef === 'canli' ? 'Plan canlıya alınamadı, onaya da gönderilmedi' : 'Plan onaya gönderilemedi';
  const { calismaSurumu, taslakSurumu, planSurumu } = a.gorulen;
  const yazilan = await a.komut.kaydet();
  if (yazilan === null) throw new GonderHatasi(`${bas}: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.`);
  // Başka sayfadaki değişikliğin satırını bu kayıt kendisi yazmıştır: araya giren yoktur, kişinin gördüğü liste geçerlidir.
  if (yazilan !== calismaSurumu && a.komut.yalnizDisSatirMi?.(calismaSurumu, yazilan) !== true) throw new GonderHatasi(ESKI_LISTE, 'eski');
  const yol = a.hedef === 'canli' ? '/plan/planlama-calismasi/canliya-al' : '/plan/planlama-calismasi/onaya-gonder';
  const govde = {
    ad: a.ad, calismaSurumu: yazilan, ...(taslakSurumu === null ? {} : { taslak: { surum: taslakSurumu } }), planSurumu, not: a.not,
    ...(a.hedef === 'canli' ? { dortSaatGerekcesi: a.dortSaatGerekcesi ?? null, ...(a.kapaliSaatKabul?.length ? { kapaliSaatKabul: a.kapaliSaatKabul } : {}) } : {}),
  };
  let g: CalismaGonderSonucu;
  try {
    g = await tekrarKorumaliGonder((d) => api.post<CalismaGonderSonucu>(yol, govde, d));
  } catch (h) {
    if (a.hedef === 'canli' && gerekceIsterMi(h)) throw new GonderHatasi(`${bas}: ${sebep(h)}`, 'gerekce');
    const kapaliSaat = kapaliSaatIsleri(h);
    if (kapaliSaat !== null) throw new GonderHatasi(`${bas}: kapalı saate düşen iş var.`, 'kapali-saat', kapaliSaat);
    if (canliDegistiMi(h)) throw new GonderHatasi(`${bas}: bu arada canlı plan değişti.`, 'canli-degisti');
    // Eski sürüm üç sürümden biridir; canlı ilerlediyse kişiye kimin aldığı da söylenir.
    if (eskiSurumMu(h)) {
      const simdi = await api.get<PlanSurumCevabi>('/plan/surum').then((v) => v.planSurumu, () => null);
      throw simdi !== null && simdi !== planSurumu ? new GonderHatasi(`${bas}: liste okunduktan sonra canlı plan değişti.`, 'canli-degisti') : new GonderHatasi(ESKI_LISTE, 'eski');
    }
    if (yenidenDenenebilirMi(h)) throw new GonderHatasi(await cevapsizIletisi(a.hedef, planSurumu), 'bilinmiyor');
    throw new GonderHatasi(`${bas}: ${sebep(h)}`);
  }
  if ('durum' in g) return { tur: 'secim' };
  return {
    tur: 'gonderildi',
    sonuc: { taslak: g.taslak.id, ad: a.ad, yazilan: g.yazilan, atlanan: g.atlanan, yazilamaz: g.yazilamaz, ekMesaiAtlanan: g.ekMesai?.atlanan ?? 0, senaryolar: g.senaryolar, ...(g.uyarilar?.length ? { uyarilar: g.uyarilar } : {}) },
  };
}
// Cevapsız istek sunucuda uygulanmış olabilir: canlı sürüm okunur ve kişiye yalnız bilinen söylenir.
async function cevapsizIletisi(hedef: GonderHedefi, gorulenSurum: number): Promise<string> {
  if (hedef === 'onay') return 'Sunucudan cevap gelmedi; planın onaya gidip gitmediği bilinmiyor. Onay bekleyen planlara bakıp yeniden deneyin.';
  const surum = await api.get<PlanSurumCevabi>('/plan/surum').then((v) => v.planSurumu, () => null);
  if (surum === null) return 'Sunucudan cevap gelmedi; planın canlıya alınıp alınmadığı bilinmiyor. Bağlantı gelince Geçmiş\'teki son sürüme bakın.';
  return surum > gorulenSurum ? `Sunucudan cevap gelmedi ama canlı plan artık sürüm ${String(surum)}. Planınız alınmış olabilir; yeniden basmadan Geçmiş'e bakın.`
    : `Sunucudan cevap gelmedi. Canlı plan hâlâ sürüm ${String(surum)}; birkaç saniye sonra yeniden deneyin.`;
}
export const ESKI_LISTE = 'Plan siz bakarken değişti, hiçbir şey gönderilmedi. Liste yenilendi; değişenlere bakıp yeniden gönderin.';

const ilkUc = (l: string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? '…' : ''}`;
// Yazılan, yerinde kalan ve sunucuda karşılığı olmadığı için yazılmayan işler; geçmeyen ek vardiya (507 2 a) da söylenir.
export const gonderOzeti = (g: Pick<GonderSonucu, 'yazilan' | 'atlanan' | 'yazilamaz' | 'uyarilar'> & { ekMesaiAtlanan?: number }, hedef: GonderHedefi = 'onay'): string =>
  `${g.yazilan} iş ${hedef === 'canli' ? 'canlıya alındı' : 'taslağa yazıldı'}${g.atlanan ? `, ${g.atlanan} iş yerinde kaldı (başlamış, kilitli ya da dondurulmuş)` : ''}`
  + `${g.yazilamaz.length ? `; ${g.yazilamaz.length} iş sunucuda karşılığı olmadığı için yazılmadı (${ilkUc(g.yazilamaz)})` : ''}`
  + `${g.ekMesaiAtlanan ? `; ${g.ekMesaiAtlanan} ek vardiya sunucuda karşılığı olmadığı için ${hedef === 'canli' ? 'canlıya' : 'taslağa'} geçmedi` : ''}.${g.uyarilar?.length ? ` ${g.uyarilar.join(' ')}` : ''}`;

// Onaya giden planın adı (gün adıyla): "Onay <gün> · <kişi>".
export const taslakAdi = (gun: string, kisi: string): string => `Onay ${gun.trim()} · ${kisi}`;

// Ekranın çağrısı: planın adı ekranın verisinden kurulur.
export function calismayiYolla(a: { o: PlanlamaEkranOzellikleri; c: PlanlamaCalismasi; gorulen: GorulenSurumler; hedef: GonderHedefi; not: string | null; dortSaatGerekcesi?: string | null; kapaliSaatKabul?: readonly number[] }): Promise<GondermeCevabi> {
  const komut = a.o.komut;
  if (!komut) return Promise.reject(new GonderHatasi('Çalışma bu oturumda yazılamıyor; sayfayı yenileyin.'));
  return calismayiGonder({
    komut, not: a.not, hedef: a.hedef, gorulen: a.gorulen, dortSaatGerekcesi: a.dortSaatGerekcesi ?? null, ...(a.kapaliSaatKabul ? { kapaliSaatKabul: a.kapaliSaatKabul } : {}),
    ad: taslakAdi(gunAdi(a.c.D, simdiSaati(a.c, Date.now())), a.o.depo.ben.kisi.ad),
  });
}

export const gonderIletisi = (hedef: GonderHedefi, g: GonderSonucu): string =>
  hedef === 'onay' ? `Plan onaya gönderildi: ${gonderOzeti(g)} Canlıya onaylayan alır.`
      : `Plan canlıda: ${gonderOzeti(g, hedef)} Tezgâh kuyrukları ve operatör ekranı bu planı gösterir.`;

// Senaryo komutunun 409'u iki türlüdür: sürüm eskidi (liste yenilenince yeniden denenir) ya da sunucunun kendi engeli (taslak kapandı,
// başlamış iş, eksik stok ...). Engelde yeniden denemek aynı engele takılır; "plan değişti" demek nedeni gizler, sunucunun iletisi gösterilir.
export const SURUM_ESKIDI = 'Plan bu arada değişti; liste yenilendi, yeniden deneyin.';
export const senaryoHataIletisi = (h: unknown, yedek: string): string => (nedeni(h) === ESKI_SURUM ? SURUM_ESKIDI : hataIletisi(h, yedek));

export const gonderHataIletisi = (h: unknown): string => (h instanceof GonderHatasi ? h.message : hataIletisi(h, 'İşlem tamamlanamadı; sayfayı yenileyip yeniden deneyin.'));

// Çalışmaya aç (eski 'sen-ac', 507 3 a): bekleyen değişiklik önce kaydedilir, sonra taslağın yerleşimleri ve kilitleri kayıtlı çalışmanın
// üstüne yazılır (veri, arıza, ek mesai yazılmaz). Eskide açma geri yığını temizlerdi; şimdi yazmadan önceki sürüm geri alınabilir (508 2 a).
export async function calismayaAc(a: { komut: CalismaKomutu; taslakId: number; taslakSurumu: number }): Promise<TaslaktanCalismayaCevabi> {
  const calismaSurumu = await a.komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('Plan çalışmaya açılamadı: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<TaslaktanCalismayaCevabi>('/plan/planlama-calismasi/taslaktan-yaz',
      { taslakId: a.taslakId, taslakSurumu: a.taslakSurumu, calismaSurumu }, d));
  } catch (h) { throw new GonderHatasi(`Plan çalışmaya açılamadı: ${sebep(h)}`); }
}
// Geri al: çalışma yazmadan önceki sürümüne döner; arada başka yazma olduysa sunucu reddeder.
export async function calismayiGeriAl(calismaSurumu: number): Promise<CalismaGeriAlCevabi> {
  try {
    return await tekrarKorumaliGonder((d) => api.post<CalismaGeriAlCevabi>('/plan/planlama-calismasi/geri-al', { calismaSurumu }, d));
  } catch (h) { throw new GonderHatasi(`Geri alınamadı: ${sebep(h)}`); }
}
export const acmaOzeti = (r: Pick<TaslaktanCalismayaCevabi, 'yazilan' | 'kilitli' | 'atlanan'>): string =>
  `${r.yazilan} iş çalışmaya yazıldı${r.kilitli ? `, ${r.kilitli} kilit` : ''}`
  + `${r.atlanan.length ? `; ${r.atlanan.length} iş çalışmada karşılığı olmadığı için yazılmadı (${ilkUc(r.atlanan)})` : ''}. Plan yeniden çözülmeli.`;

// Atölyenin elle düzenleme komutları (1982 a): taşı, başka tezgâha, saat kaydır, sürükle-bırak, olay ve ek mesai her biri kendi ucuyla gider.
// Bekleyen değişiklik önce kaydedilir (sunucu kayıtlı çalışmanın sürümünü ister); cevaptan sonra sayfa çalışmayı yeniden okur ve plan
// kendiliğinden uygulanır (2053-1 a, otomatikUygulaIste).
export async function isiTasi(komut: CalismaKomutu, g: Omit<IsTasiGovdesi, 'calismaSurumu'>): Promise<AtolyeKomutuCevabi> {
  const calismaSurumu = await komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('İş taşınamadı: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<AtolyeKomutuCevabi>('/plan/planlama-calismasi/is-tasi', { ...g, calismaSurumu }, d));
  } catch (h) { throw new GonderHatasi(`İş taşınamadı: ${sebep(h)}`); }
}
// 4836: birden çok işin taşınması tek istektir; sunucu hepsini tek yazmada yapar ya da hiçbirini yazmaz.
export async function isleriKaydir(komut: CalismaKomutu, adimlar: IsleriKaydirGovdesi['adimlar'], rota?: GorulenRota): Promise<AtolyeKomutuCevabi> {
  const calismaSurumu = await komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('Kaydırılamadı: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<AtolyeKomutuCevabi>('/plan/planlama-calismasi/isleri-kaydir', { calismaSurumu, adimlar, ...(rota === undefined ? {} : { gorulenRota: rota }) }, d));
  } catch (h) {
    // Cevap hiç gelmediyse yazılıp yazılmadığı bilinmez; "plan değişmedi" yalnız sunucu reddettiyse söylenir.
    throw new GonderHatasi(h instanceof ApiHatasi ? `Kaydırma yapılmadı, plan değişmedi: ${hataIletisi(h, 'sunucu reddetti')}` : `Kaydırılamadı: ${sebep(h)}`);
  }
}
export async function olayiEkle(komut: CalismaKomutu, olay: AtolyeOlayi): Promise<AtolyeKomutuCevabi> {
  const calismaSurumu = await komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('Olay eklenemedi: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<AtolyeKomutuCevabi>('/plan/planlama-calismasi/olay-ekle', { calismaSurumu, olay }, d));
  } catch (h) { throw new GonderHatasi(`Olay eklenemedi: ${sebep(h)}`); }
}
export async function ekMesaiyiEkle(komut: CalismaKomutu, g: Omit<EkMesaiEkleGovdesi, 'calismaSurumu'>): Promise<AtolyeKomutuCevabi> {
  const calismaSurumu = await komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('Ek mesai eklenemedi: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<AtolyeKomutuCevabi>('/plan/planlama-calismasi/ek-mesai-ekle', { ...g, calismaSurumu }, d));
  } catch (h) { throw new GonderHatasi(`Ek mesai eklenemedi: ${sebep(h)}`); }
}

// 2053-1 a: komut çalışmayı değiştirdiyse plan kendiliğinden uygulanır. Yenileme ekranı yeniden kurduğu için istek modülde tutulur; sayfa
// komutun yazdığı sürümü (ya da sonrasını) okuyunca bekleyen değişiklikler bir kez uygulanır. Değişmeyen komut istek bırakmaz.
let otomatikHedef: number | null = null;
export function otomatikUygulaIste(r: AtolyeKomutuCevabi): void {
  if (r.calismaSurumu !== r.oncekiSurum) otomatikHedef = r.calismaSurumu;
}
export function otomatikUygulaAl(surum: number | null): boolean {
  if (otomatikHedef === null || surum === null || surum < otomatikHedef) return false;
  otomatikHedef = null;
  return true;
}
// Testler için: bekleyen isteği boşaltır.
export function otomatikUygulaSifirla(): void { otomatikHedef = null; }
export function useOtomatikUygula(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'calisma' | 'depo'> & Partial<Pick<PlanlamaEkranOzellikleri, 'yenile'>>, uyar: (ileti: string) => void, bilgi: (ileti: string) => void): void {
  const bu = useBekleyenUygula(o, uyar, undefined, bilgi);
  const surum = o.depo.calismaSurumu ?? null;
  useEffect(() => {
    if (bu?.suruyor) return;
    if (otomatikUygulaAl(surum) && bu) bu.uygula(true);
  }, [bu, surum]);
}

// Sayfanın elle düzenleme komutları (atölye, seçim paneli, odak, denetçi aynı kancayı kullanır): yazamayan ya da komut sürerken null.
// Cevaptan sonra sayfa yenilenir; komut çalışmayı değiştirdiyse plan kendiliğinden uygulanır (useOtomatikUygula sayfada bir kez).
export interface AtolyeKomutlari {
  tasi: ((id: string, m: string, S: number) => void) | null;
  olayEkle: ((olay: AtolyeOlayi) => Promise<boolean>) | null;
  ekMesai: ((m: string, gun: number, vardiya: string) => void) | null;
  isleniyor: boolean;
}
const rotaAlani = (c: PlanlamaCalismasi | null, isId: string): { gorulenRota?: GorulenRota } => { const r = gorulenRota(c, [isId]); return r === undefined ? {} : { gorulenRota: r }; };
export function useAtolyeKomutlari(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'yenile'>, c: PlanlamaCalismasi | null): AtolyeKomutlari {
  const { komut, yenile } = o; const yaz = komut !== null && o.yetki.planYaz;
  const { bildir } = useBildirim();
  const [isleniyor, setIsleniyor] = useState(false);
  // Komut geri alma geçmişine girer: sayfa yeniden okununca komuttan önceki hâl bir geri alma adımı olur (kayit.ts komutBasladi).
  const gonder = useCallback(async (is: () => Promise<AtolyeKomutuCevabi>, tamam: string, ne: string): Promise<boolean> => {
    setIsleniyor(true);
    komut?.komutBasladi?.(ne);
    // Taşıma aynı emrin adımlarını ittiyse ya da taşınanı öncülünün arkasına kaydırdıysa sunucu nedeni tek satır yazar (2794 3/3 b).
    try { const r = await is(); otomatikUygulaIste(r); const ileti = r.ileti; bildir('tamam', ileti ? `${tamam} ${ileti}` : tamam); yenile(); return true; } catch (h) { komut?.komutDustu?.(); bildir('hata', gonderHataIletisi(h)); return false; } finally { setIsleniyor(false); }
  }, [bildir, yenile, komut]);
  const simdi = c ? simdiSaati(c, Date.now()) : 0;
  const tasi = useMemo(() => (yaz && komut ? (id: string, m: string, S: number): void => {
    void gonder(() => isiTasi(komut, { isId: id, tezgah: m, baslangic: tasimaSaati(S, simdi), ...rotaAlani(c, id) }), 'İş taşındı; plan yeniden diziliyor.', 'İş taşındı');
  } : null), [yaz, komut, gonder, simdi, c]);
  const olayEkle = useMemo(() => (yaz && komut ? (olay: AtolyeOlayi): Promise<boolean> => gonder(() => olayiEkle(komut, olay), 'Olay eklendi; plan yeniden diziliyor.', 'Olay eklendi') : null), [yaz, komut, gonder]);
  const ekMesai = useMemo(() => (yaz && komut ? (m: string, gun: number, vardiya: string): void => {
    void gonder(() => ekMesaiyiEkle(komut, { tezgah: m, gun, vardiya }), 'Ek mesai eklendi; plan yeniden diziliyor.', 'Ek mesai eklendi');
  } : null), [yaz, komut, gonder]);
  return isleniyor ? { tasi: null, olayEkle: null, ekMesai: null, isleniyor } : { tasi, olayEkle, ekMesai, isleniyor };
}

// Elle taşımanın önizlemesi (2790 a, 2794): bırakılınca yazılacak yerler; aynı emrin adımları rotadaki bağa göre itilir ya da çekilir.
// Uç okunamazsa null: sürükleme önizlemesiz sürer, taşımayı sunucu yine denetler.
export type IsTasiOnizlemesi = IsTasiOnizlemesiCevabi;
export const IS_TASI_ONIZLEME_YOLU = '/plan/planlama-calismasi/is-tasi-onizlemesi';
export function isTasiOnizle(g: { isId: string; tezgah: string; baslangic: number }): Promise<IsTasiOnizlemesi | null> {
  const q = new URLSearchParams({ isId: g.isId, tezgah: g.tezgah, baslangic: String(g.baslangic) });
  return api.get<IsTasiOnizlemesi>(`${IS_TASI_ONIZLEME_YOLU}?${q.toString()}`).then((c) => c, () => null);
}

// Taşımanın saati çeyrek saate yuvarlanır ve şimdiden önce olamaz (sunucu geçmişe konan kilidi reddeder).
export const tasimaSaati = (S: number, now: number): number => Math.max(Math.ceil(now * 4 - 1e-9) / 4, Math.round(S * 4) / 4);
