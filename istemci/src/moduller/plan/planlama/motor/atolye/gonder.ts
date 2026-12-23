import type { CanliDegistiAyrintisi, DortSaatAyrintisi, PlanSurumCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { EskiSurumAyrintisi } from '#paylasilan/hata.ts';
import type { CalismaGeriAlCevabi, CalismaTaslagiCevabi, TaslaktanCalismayaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AtolyeKomutuCevabi, AtolyeOlayi, EkMesaiEkleGovdesi, IsleriKaydirGovdesi, IsTasiGovdesi, IsTasiOnizlemesiCevabi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import { useBildirim } from '../../../../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../../ortak/veri/istek-kimligi.ts';
import { planGuncel } from '../../durum.ts';
import { bekleyenListesi, type CalismaKomutu } from '../../kayit.ts';
import type { PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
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
// 990 a: canlıya alma 4 saat kuralına takıldıysa (gerekceIster) ekran gerekçe sorup komutu gerekçeyle yeniden yollar.
// 2311 S1: canlı plan ekran açıldıktan sonra değiştiyse (canliDegisti) kişiye sorulur; onaylarsa komut okunan canlı sürüm olmadan yeniden gider.
export class GonderHatasi extends Error {
  readonly gerekceIster: boolean;
  readonly canliDegisti: boolean;
  constructor(mesaj: string, gerekceIster = false, canliDegisti = false) {
    super(mesaj); this.gerekceIster = gerekceIster; this.canliDegisti = canliDegisti;
  }
}
// Ekranın sorularına verilen cevaplar. Yeni cevap öncekilerin üstüne eklenir; önceki cevap düşmez.
export interface GonderEki { canliOnay?: boolean; gerekce?: string }
export const soruEki = (onceki: GonderEki | undefined, yeni: GonderEki): GonderEki => ({ ...onceki, ...yeni });
const CANLI_DEGISTI: CanliDegistiAyrintisi['neden'] = 'canli-degisti';
const ESKI_SURUM: EskiSurumAyrintisi['neden'] = 'eski-surum';
const nedeni = (h: unknown): unknown => (h instanceof ApiHatasi && h.durum === 409 ? (h.govde.ayrinti as { neden?: unknown } | null | undefined)?.neden : undefined);
export const canliDegistiMi = (h: unknown): h is ApiHatasi => nedeni(h) === CANLI_DEGISTI;

// Sorunun metni: canlıyı en son kim, ne zaman aldı (GET /plan/surum); okunamazsa yalnız değiştiği söylenir.
export function canliDegistiIletisi(son: PlanSurumCevabi['sonCanliyaAlma'] | null | undefined): string {
  const kim = son ? `${son.kisi ?? 'Başka bir kişi'} ${new Date(son.zaman).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} tarihinde canlıya aldı. ` : '';
  return `Bu plan hazırlandıktan sonra canlı plan değişti. ${kim}Canlıya alırsanız o değişiklikler bu planla değişir; önce canlıya alan kişiyle konuşun.`;
}
export const canliDegistiOku = (): Promise<string> =>
  api.get<PlanSurumCevabi>('/plan/surum').then((v) => canliDegistiIletisi(v.sonCanliyaAlma), () => canliDegistiIletisi(null));
const DORT_SAAT: DortSaatAyrintisi['neden'] = 'dort-saat';
const gerekceIsterMi = (h: unknown) => {
  const a = h instanceof ApiHatasi ? h.govde.ayrinti as Partial<DortSaatAyrintisi> | null | undefined : null;
  return a?.neden === DORT_SAAT && a.gerekceIle === true;
};

const sebep = (h: unknown) => hataIletisi(h, 'sunucuya ulaşılamadı');

export async function calismayiGonder(a: {
  komut: CalismaKomutu; ad: string; not: string | null; planSurumu: number | null; hedef: GonderHedefi;
  // Kişi "canlı değişti" sorusunu onayladı: komut okunan canlı sürümü yollamaz, sunucu o anki canlının üstüne yazar.
  canliKabul?: boolean;
  // 4 saat kuralını aşma gerekçesi (yalnız canlıya almada).
  dortSaatGerekcesi?: string | null;
}): Promise<GonderSonucu> {
  const bas = a.hedef === 'canli' ? 'Plan canlıya alınamadı, onaya da gönderilmedi' : 'Plan onaya gönderilemedi';
  const calismaSurumu = await a.komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi(`${bas}: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.`);
  const surumlu = a.planSurumu !== null && a.canliKabul !== true;
  const govde = { ad: a.ad, calismaSurumu, ...(surumlu ? { planSurumu: a.planSurumu } : {}) };
  const yol = a.hedef === 'canli' ? '/plan/planlama-calismasi/canliya-al' : '/plan/planlama-calismasi/onaya-gonder';
  const ek = { not: a.not, ...(a.hedef === 'canli' ? { dortSaatGerekcesi: a.dortSaatGerekcesi ?? null } : {}) };
  let g: CalismaTaslagiCevabi & { senaryolar?: SenaryolarCevabi };
  try {
    g = await tekrarKorumaliGonder((d) => api.post<CalismaTaslagiCevabi & { senaryolar?: SenaryolarCevabi }>(yol, { ...govde, ...ek }, d));
  } catch (h) {
    if (a.hedef === 'canli' && gerekceIsterMi(h)) throw new GonderHatasi(`${bas}: ${sebep(h)}`, true);
    if (canliDegistiMi(h)) throw new GonderHatasi(`${bas}: bu arada canlı plan değişti.`, false, true);
    // Okunan canlı sürüm tutmadıysa (eski sürüm) ve canlı gerçekten ilerlediyse soru sorulur; çalışma sürümü tutmadıysa düz hata kalır.
    if (nedeni(h) === ESKI_SURUM && surumlu) {
      const simdi = await api.get<PlanSurumCevabi>('/plan/surum').then((v) => v.planSurumu, () => null);
      if (simdi !== null && simdi !== a.planSurumu) throw new GonderHatasi(`${bas}: ekran açıldıktan sonra canlı plan değişti.`, false, true);
    }
    throw new GonderHatasi(`${bas}: ${sebep(h)}`);
  }
  const senaryolar = g.senaryolar ?? null;
  return { taslak: g.taslak.id, ad: a.ad, yazilan: g.yazilan, atlanan: g.atlanan, yazilamaz: g.yazilamaz, ekMesaiAtlanan: g.ekMesai?.atlanan ?? 0, senaryolar, ...(g.uyarilar?.length ? { uyarilar: g.uyarilar } : {}) };
}

const ilkUc = (l: string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? '…' : ''}`;
// Eski gonderOzeti: yazılan, yerinde kalan ve sunucuda karşılığı olmadığı için yazılmayan işler; taslağa geçmeyen ek vardiya (507 2 a) da söylenir.
export const gonderOzeti = (g: Pick<GonderSonucu, 'yazilan' | 'atlanan' | 'yazilamaz' | 'uyarilar'> & { ekMesaiAtlanan?: number }): string =>
  `${g.yazilan} iş taslağa yazıldı${g.atlanan ? `, ${g.atlanan} iş yerinde kaldı (başlamış, kilitli ya da dondurulmuş)` : ''}`
  + `${g.yazilamaz.length ? `; ${g.yazilamaz.length} iş sunucuda karşılığı olmadığı için yazılmadı (${ilkUc(g.yazilamaz)})` : ''}`
  + `${g.ekMesaiAtlanan ? `; ${g.ekMesaiAtlanan} ek vardiya sunucuda karşılığı olmadığı için taslağa geçmedi` : ''}.${g.uyarilar?.length ? ` ${g.uyarilar.join(' ')}` : ''}`;

// Onaya giden planın adı (gün adıyla): "Onay <gün> · <kişi>".
export const taslakAdi = (gun: string, kisi: string): string => `Onay ${gun.trim()} · ${kisi}`;

// Ekranın çağrısı: taslak adı, not ve canlı sürüm (arada canlıya alınırsa sunucu reddeder) ekranın verisinden kurulur.
export function calismayiYolla(a: { o: PlanlamaEkranOzellikleri; c: PlanlamaCalismasi; sen: SenaryolarCevabi | null; hedef: GonderHedefi; not: string | null; canliKabul?: boolean; dortSaatGerekcesi?: string | null }): Promise<GonderSonucu> {
  const komut = a.o.komut;
  if (!komut) return Promise.reject(new GonderHatasi('Çalışma bu oturumda yazılamıyor; sayfayı yenileyin.'));
  return calismayiGonder({
    komut, not: a.not, hedef: a.hedef, planSurumu: a.sen?.canliSurum ?? a.o.depo.planSurumu?.planSurumu ?? null, canliKabul: a.canliKabul === true, dortSaatGerekcesi: a.dortSaatGerekcesi ?? null,
    ad: taslakAdi(gunAdi(a.c.D, simdiSaati(a.c, Date.now())), a.o.depo.ben.kisi.ad),
  });
}

export const gonderIletisi = (hedef: GonderHedefi, g: GonderSonucu): string =>
  hedef === 'onay' ? `Plan onaya gönderildi: ${gonderOzeti(g)} Canlıya onaylayan alır.`
      : `Plan canlıda: ${gonderOzeti(g)} Tezgâh kuyrukları ve operatör ekranı bu planı gösterir.`;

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
export async function isleriKaydir(komut: CalismaKomutu, adimlar: IsleriKaydirGovdesi['adimlar']): Promise<AtolyeKomutuCevabi> {
  const calismaSurumu = await komut.kaydet();
  if (calismaSurumu === null) throw new GonderHatasi('Kaydırılamadı: çalışma kaydedilemedi; sayfayı yenileyip yeniden deneyin.');
  try {
    return await tekrarKorumaliGonder((d) => api.post<AtolyeKomutuCevabi>('/plan/planlama-calismasi/isleri-kaydir', { calismaSurumu, adimlar }, d));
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
export function useOtomatikUygula(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'calisma' | 'depo'>, uyar: (ileti: string) => void): void {
  const bu = useBekleyenUygula(o, uyar);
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
    void gonder(() => isiTasi(komut, { isId: id, tezgah: m, baslangic: tasimaSaati(S, simdi) }), 'İş taşındı; plan yeniden diziliyor.', 'İş taşındı');
  } : null), [yaz, komut, gonder, simdi]);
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

// Plan veriden eskiyse gönderilmez (1786 PLN-1): neden önceden yazılır, düğme kişiyi engelin kalktığı yere götürür.
export function gonderEngeli(c: PlanlamaCalismasi): string | null {
  if (planGuncel(c)) return null;
  const n = bekleyenListesi(c).length;
  return n > 0
    ? `Gönderilemez: ${String(n)} bekleyen değişiklik plana uygulanmadı. Onay ve canlı bölümünde uygulayın ya da reddedin, sonra gönderin.`
    : 'Gönderilemez: veri plandan sonra değişti. Önce planı yeniden çözün.';
}
