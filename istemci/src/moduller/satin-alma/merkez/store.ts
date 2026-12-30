/**
 * Ortak durum katmanı: uygulama durumu, hesap önbelleği, iyimser kayıt ve geri alma.
 * Verinin nereye yazıldığını bilmez; bunu "./transport" modülü yapar:
 *   - transport.ts: PostgreSQL arkasındaki REST API (sunucu sürümü)
 *   - transport.artifact.ts: claude.ai önizlemesinin kendi veritabanı (önizleme derlemesinde bu dosya seçilir)
 */
import type { KayitIzi } from "#paylasilan/kayit-izi.ts";
import type { AppUser, ExportFile, LogEntry, MalzemeSecenegi, Material, SiparisFaturasi, PurchaseRequest, RequestStatus, Settings, Supplier } from "./tipler.ts";
import type { AcilisCevabi, KalemZarflariCevabi, SiparisBelgesi, SiparisBelgesiYazimi, TeklifEki, TeklifEkiYazimi, TeklifIstekFormuCevabi, OnayFormuBandi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { SiparisIrsaliyesi, SonParti } from "#paylasilan/sozlesme/stok.ts";
import type { OdemePlaniSatiri, SiparisGrubu, SiparisTakibiCevabi, SiparisDegistirGovdesi, SiparisVerGovdesi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { SiparisDuzenlemesiCevabi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { SiparisDegerlendirYazimi } from "#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts";
import { DEFAULT_SETTINGS } from "./constants.ts";
import { clone, uid } from "./util.ts";
import { transport } from "./tasiyici.ts";

/* ---------------- durum ---------------- */
export type SiparisFasonOzeti = NonNullable<AcilisCevabi["siparisFasonlari"]>[number];
export interface State {
  requests: Record<string, PurchaseRequest>;
  suppliers: Record<string, Supplier>;
  materials: Record<string, Material>;
  settings: Settings | null;
  // teklif isteme formunun şablonu ve anteti; yalnız satın almayı yazana gelir.
  istekFormu?: TeklifIstekFormuCevabi | null;
  // 4454 D3: onay formunun bandı; satın almayı yazana ve onaylayana gelir.
  onayFormuBandi?: OnayFormuBandi | null;
  /** 4708: fason adıma bağlı siparişlerin giden, dönen ve firmadaki adedi (`talepId:teklifId`). */
  siparisFasonlari?: ReadonlyMap<string, SiparisFasonOzeti>;
  /** 5047: siparişlerin açanı ve son düzenleyeni (`talepId:teklifId`). */
  siparisIzleri?: ReadonlyMap<string, KayitIzi>;
  /** 5047: tekliflerin açanı ve son düzenleyeni (`talepId:teklifId`). */
  teklifIzleri?: ReadonlyMap<string, KayitIzi>;
  users: Record<string, AppUser>;
  me: AppUser | null;
  ready: boolean;
  online: boolean;
  /** her veri değişikliğinde artar; hesap önbelleği buna bakar */
  ver: number;
}
// Henüz satın alma tedarikçisi olmayan aktif tedarikçi firma kartları; teklif seçicilerinde ayrı grupta çıkar.
export const FIRMA_KARTLARI: { id: string; ad: string; kartKategorileri?: string[] }[] = [];
export const S: State = { requests: {}, suppliers: {}, materials: {}, settings: null, users: {}, me: null, ready: false, online: true, ver: 0 };

// Merkezin bağlı olduğu madde yolu; Teklifler yolunda talep ayrıntısı yerine teklif toplama sayfası çizilir.
export const MERKEZ_YOLU: { yol: string } = { yol: "" };
export const TEKLIF_TOPLAMA_YOLU = "/satin-alma/teklifler";
export const teklifToplamaMi = (): boolean => MERKEZ_YOLU.yol === TEKLIF_TOPLAMA_YOLU;
// 4421, 4436: "approvals" Onaylar sayfasının tablosudur (onaylayan; ortak parçalarla çizilir).
export type Page = "dash" | "requests" | "rfqs" | "orders" | "request" | "materials" | "material" | "suppliers" | "supplier" | "reports" | "settings" | "approvals";
export interface ViewState {
  page: Page; id: string | null; tab: string | null;
  q: string; status: string; view: "list" | "board"; prio: string; dept: string;
  mcat: string; period: "ytd" | "12m" | "all";
  sort: string; dir: 1 | -1;
  /** 4453: talep ayrıntısında tek siparişin sayfası (teklif kimliği); boşsa talebin sayfası. */
  siparis: string | null;
  /** 4453: sipariş sayfasının açık sekmesi ve düzenleme panelinin açıklığı. */
  siparisSekme: string;
}
export const V: ViewState = { page: "dash", id: null, tab: null, q: "", status: "open", view: "list", prio: "", dept: "", mcat: "", period: "12m", sort: "", dir: 1, siparis: null, siparisSekme: "kalemler" };

// Sunucunun listesinde satırı olmayan para biriminin kuru ve faizi bilinmiyordur: varsayılan oran konursa vade uydurma faizle düşülür,
// öneri yanlış tedarikçiye gider.
const BILINMEYEN: Settings["currencies"] = { TRY: { rate: 1, monthly: null }, USD: { rate: null, monthly: null }, EUR: { rate: null, monthly: null }, GBP: { rate: null, monthly: null } };
export function settings(): Settings {
  const s = S.settings ?? DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...s, currencies: { ...BILINMEYEN, ...s.currencies }, weights: { ...DEFAULT_SETTINGS.weights, ...s.weights } };
}

/* ---------------- olay kancaları (döngüsel içe aktarmayı önler) ---------------- */
let renderFn: () => void = () => undefined;
let toastFn: (m: string) => void = (m) => console.warn(m);
export function setRenderer(fn: () => void): void { renderFn = fn; }
export function setToaster(fn: (m: string) => void): void { toastFn = fn; }
export const notify = (m: string): void => toastFn(m);

let rq = false;
export function scheduleRender(): void {
  if (rq) return;
  rq = true;
  requestAnimationFrame(() => { rq = false; renderFn(); });
}

/* ---------------- hesap önbelleği ---------------- */
const MEMO: { ver: number; m: Map<string, unknown> } = { ver: -1, m: new Map() };
export function memo<T>(key: string, fn: () => T): T {
  if (MEMO.ver !== S.ver) { MEMO.ver = S.ver; MEMO.m.clear(); }
  if (!MEMO.m.has(key)) MEMO.m.set(key, fn());
  return MEMO.m.get(key) as T;
}
export function bump(): void { S.ver++; }

/* ---------------- kayıt ---------------- */
export type Coll = "requests" | "suppliers" | "materials";
export type Entity = PurchaseRequest | Supplier | Material;

/** Durumu yerelde günceller ve yeniden çizer (sunucudan ya da kullanıcıdan gelen değişiklik) */
export function applyLocal(coll: Coll | "settings", id: string, data: Entity | Settings | null): void {
  if (coll === "settings") S.settings = data as Settings;
  else if (data === null) delete S[coll][id];
  else (S[coll] as Record<string, Entity>)[id] = data as Entity;
  S.ver++;
  scheduleRender();
}

/** İyimser kayıt: ekran hemen güncellenir, taşıyıcı arka planda yazar */
export function persist(coll: "settings", id: "main", data: Settings): void;
export function persist(coll: Coll, id: string, data: Entity | null): void;
export function persist(coll: Coll | "settings", id: string, data: Entity | Settings | null): void {
  // aynı kayıtta bekleyen geri alınabilir değişiklik varsa: yeni yazım onu zaten içerir
  const u = UNDO.pending;
  if (u && u.coll === coll && u.id === id) { clearTimeout(u.timer); UNDO.pending = null; undoUI.hide(); }
  applyLocal(coll, id, data);
  transport.write(coll, id, data);
  bekleyenDegisti();
}

/* ---------------- geri al ----------------
   Silme ve benzeri işlemler ekrana hemen yansır; kalıcı yazım UNDO_MS kadar bekletilir.
   Geri alınırsa hiçbir şey yazılmaz (kayıt ve geçmişi bozulmadan kalır).
   Süre dolunca, başka bir geri alınabilir işlem yapılınca ya da sayfa kapanırken yazım gönderilir. */
export const UNDO_MS = 8000;
interface UndoEntry { coll: Coll; id: string; data: Entity | null; old: Entity | null; label: string; onUndo: (() => void) | null; timer: ReturnType<typeof setTimeout> }
export const UNDO: { pending: UndoEntry | null } = { pending: null };
const BEKLEYEN_DINLEYICILERI = new Set<() => void>();
const bekleyenDegisti = (): void => { for (const f of BEKLEYEN_DINLEYICILERI) f(); };
export function bekleyenAbone(f: () => void): () => void { BEKLEYEN_DINLEYICILERI.add(f); return () => { BEKLEYEN_DINLEYICILERI.delete(f); }; }
/** Silindi görünen ama geri alınabilen talep: sunucuya henüz yazılmadı, sunucudan okuyan liste onu hâlâ taşır. */
export const silinmeyiBekleyenTalep = (): string | null => { const u = UNDO.pending; return u?.coll === "requests" && u.data === null ? u.id : null; };
let undoUI: { show: (label: string) => void; hide: () => void } = { show: () => undefined, hide: () => undefined };
export function setUndoUI(ui: { show: (label: string) => void; hide: () => void }): void { undoUI = ui; }

export function persistUndoable(coll: Coll, id: string, data: Entity | null, label: string, onUndo?: (() => void) | null): void {
  flushUndo();
  const cur = S[coll][id];
  const entry: UndoEntry = { coll, id, data, old: cur ? clone(cur) : null, label, onUndo: onUndo ?? null, timer: setTimeout(() => commitUndo(entry), UNDO_MS) };
  applyLocal(coll, id, data);
  UNDO.pending = entry;
  undoUI.show(label);
  bekleyenDegisti();
}
function commitUndo(u: UndoEntry): void {
  if (UNDO.pending !== u) return;
  UNDO.pending = null; undoUI.hide();
  transport.write(u.coll, u.id, u.data);
  bekleyenDegisti();
}
/** Bekleyen yazımı hemen gönderir; sayfa kapanırken taşıyıcı tarayıcının kesmeyeceği yolla gönderir */
export function flushUndo(unloading = false): void {
  const u = UNDO.pending;
  if (!u) return;
  clearTimeout(u.timer); UNDO.pending = null; undoUI.hide();
  if (unloading) transport.writeOnUnload(u.coll, u.id, u.data);
  else transport.write(u.coll, u.id, u.data);
  bekleyenDegisti();
}
export function undoLast(): void {
  const u = UNDO.pending;
  if (!u) return;
  clearTimeout(u.timer); UNDO.pending = null; undoUI.hide();
  applyLocal(u.coll, u.id, u.old); // hiç yazılmadı; yalnızca ekranı eski hâline döndür
  bekleyenDegisti();
  if (u.onUndo) u.onUndo();
  notify("Geri alındı");
}
window.addEventListener("pagehide", () => flushUndo(true));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushUndo(true); });

/* ---------------- kayıt yardımcıları ---------------- */
export function logTo(r: PurchaseRequest, t: string): void {
  r.log = r.log ?? [];
  const e: LogEntry = { id: uid(), at: Date.now(), by: S.me?.id ?? "", t };
  r.log.push(e);
}
export function saveRequest(r: PurchaseRequest, logText?: string): void {
  if (logText) logTo(r, logText);
  r.updatedAt = Date.now();
  persist("requests", r.id, r);
}
export function saveRequestUndoable(r: PurchaseRequest, logText: string, label: string): void {
  logTo(r, logText);
  r.updatedAt = Date.now();
  persistUndoable("requests", r.id, r, label);
}
export const saveSupplier = (s: Supplier): void => { s.updatedAt = Date.now(); persist("suppliers", s.id, s); };
export const saveMaterial = (m: Material): void => { m.updatedAt = Date.now(); persist("materials", m.id, m); };
// Uyarısız sorgu: kendiliğinden yapılan yazımlar (ör. 4450 form indirilince "soruldu") yazamayanda sessizce atlanır.
export const yazabilir = (): boolean => transport.canWrite();
export function canWrite(): boolean {
  if (transport.canWrite()) return true;
  notify("Salt okunur görünümdesiniz; değişiklik yapılamaz.");
  return false;
}

export function nameOf(id: string | undefined | null): string {
  if (!id) return "";
  if (S.me && id === S.me.id) return "Siz";
  return S.users[id]?.name || "Bir ekip üyesi";
}

/* ---------------- taşıyıcıya özgü işlemler ---------------- */
export interface ImportResult { materials: number; suppliers: number; requests: number; skipped: string[] }
export interface Backend {
  /** kenar çubuğunda bağlantı durumu */
  statusHTML(): string;
  /** TCMB kurları alınabiliyor mu (önizlemede dış siteye erişim yok) */
  tcmb: boolean;
  exportData(): Promise<void>;
  importData(d: ExportFile): Promise<ImportResult>;
  deleteSamples(): Promise<void>;
  fetchTcmb(): Promise<{ date: string; rates: Record<string, number> }>;
  /** TMI: tedarikçi eklerken finanstaki firma adla aranır (firma finansta açılır, burada seçilir) */
  firmaAra(metin: string): Promise<{ id: string; ad: string; tedarikci: boolean }[]>;
  /** Satın alma da firma açar: kart finansın ortak firma listesine tedarikçi olarak girer (kopya tutulmaz). Kimlik pencere başınadır. */
  firmaEkle(kimlik: string, g: { ad: string; vergiNo: string; il: string; telefon: string; ePosta: string }, benzerOnayi?: number[]): Promise<{ id: string; ad: string }>;
  /** SA2: katalog kalemi eklerken malzeme kartı adla ya da kodla aranır (kart "Malzeme Kartları"nda açılır) */
  malzemeAra(metin: string): Promise<MalzemeSecenegi[]>;
  /** 3574-1: sipariş satırları (pay, firma, fiyat, satır termini, başlık) tek komutla gider. 'onayda': onaylı tutarı aşan ya da yeni
   *  firmaya giden sipariş onaya düştü (S1 a). Başarısızsa ileti gösterilir, null döner. */
  siparisVer(talepId: string, govde: Omit<SiparisVerGovdesi, 'surum'>): Promise<'verildi' | 'onayda' | 'gerekce' | null>;
  /** 3590 (P1): taslağın kararıyla seçilen kalemler onaya, kalanlar yeni talebe (tek komut). */
  parcaliOnayaGonder(talepId: string, kalanKalemIdleri: readonly string[], talep: PurchaseRequest): Promise<{ ayrilanId: string; ayrilanNo: string } | null>;
  /** Onaylayan kalemlerin bir kısmını onaylar; dönenler notla satın almaya döner (tek komut). Başarısızsa ileti gösterilir, null döner. */
  kismiOnayVer(talepId: string, donenKalemIdleri: readonly string[], notlar: string): Promise<{ ayrilanId: string; ayrilanNo: string } | null>;
  /** 4661 a: kayıtlı olmayan tedarikçinin teklifi kayıtlı firmaya bağlanır; hata iletisi döner, başarıda null. */
  teklifFirmasiBagla(talepId: string, teklifId: string, firmaId: number): Promise<string | null>;
  /** 2414 a: seçilen talepler tek birleşik talepte toplanır; kaynak talepler sunucudan yeniden okunur. Başarısızsa ileti gösterilir, null döner. */
  talepleriBirlestir(talepIdleri: readonly string[]): Promise<{ id: string; no: string } | null>;
  /** 2414 a: birleşik talebin bütün kaynakları kalemleriyle geri döner (birleşik talep iptal edilir). Başarısızsa ileti gösterilir, false döner. */
  talepAyir(talepId: string): Promise<boolean>;
  /** 5124: talep değiştikten sonra firmanın eski fiyatı geçerlidir; seçilen kalemlerin işareti kalkar. Başarısızsa ileti gösterilir, false döner. */
  fiyatGecerli(talepId: string, teklifId: string, kalemIdleri: readonly string[]): Promise<boolean>;
  /** 3574-1: onaya düşen siparişin onayı ya da reddi (onay yetkilisi; dört göz sunucuda). */
  siparisOnerisiKarari(talepId: string, sonuc: 'onay' | 'ret', notlar: string): Promise<boolean>;
  /** 4416 a: talebin kendi onayı (tek adım); ret notu zorunlu. */
  talepOnayiKarari(talepId: string, sonuc: 'onay' | 'ret', notlar: string): Promise<boolean>;
  /** 4441 a madde 7: Teklif Talep Formu'nun kalem bilgisi (istenen teslim, forma özel açıklama). Başarısızsa ileti gösterilir, false döner. */
  formKalemleriYaz(talepId: string, kalemler: readonly { kalemId: string; istenenTeslim: string | null; aciklama: string }[]): Promise<boolean>;
  /** 3574-2a: verilmiş siparişin değişikliği (bütün satırlar son hâliyle). 'onayda': değişiklik onaya düştü, sipariş eski hâliyle sürer.
   *  Başarısızsa ileti gösterilir, null döner. */
  siparisDegistir(talepId: string, govde: Omit<SiparisDegistirGovdesi, 'surum'>): Promise<'uygulandi' | 'onayda' | null>;
  /** 3574-2a: bekleyen sipariş değişikliğini öneren geri alır. */
  siparisOnerisiGeriAl(talepId: string): Promise<boolean>;
  /** #205 S2 b: Logo'daki siparişin kalanı gerekçeyle kapatılır; sunucu hareket yazar. Başarısızsa ileti gösterilir, false döner. */
  siparisKapat(talepId: string, teklifId: string, gerekce: string): Promise<boolean>;
  siparisLogoBeklet(talepId: string, teklifId: string, istek: 'beklet' | 'serbest'): Promise<boolean>;
  /** 4217-2: seçilen siparişler tek grupta toplanır (kimlik istemcide üretilir); kaynaklar sunucudan yeniden okunur. Başarısızsa ileti gösterilir, null döner. */
  siparisGrubuBirlestir(siparisIdleri: readonly number[]): Promise<{ id: string; no: string } | null>;
  /** 4217-2: grup ayrılır (üyeler serbest kalır, grup iptal olur); kaynaklar yeniden okunur. Başarısızsa ileti gösterilir, false döner. */
  siparisGrubuAyir(grupId: string): Promise<boolean>;
  /** 4509: teslim sonrası değerlendirme kaydı ya da düzeltmesi (puan sunucuda); kaynaklar yeniden okunur. Başarısızsa ileti gösterilir, false döner. */
  siparisDegerlendir(siparisId: number, govde: SiparisDegerlendirYazimi): Promise<boolean>;
  /** 4217 D2b-2: Logo fiş iptalini reddettiyse ayırma isteği geri alınır; grup Logo'da açık kalır. Başarısızsa ileti gösterilir, false döner. */
  siparisGrubuAyirmaGeriAl(grupId: string): Promise<boolean>;
  /** 4217-2: grubun üyeleri ve geçmişi. Başarısızsa ileti gösterilir, null döner. */
  siparisGrubu(grupId: string): Promise<SiparisGrubu | null>;
  /** 2413 a: iptal edilen talep gerekçeyle iptal öncesi durumuna döner; elle durum değiştirmenin tek yolu budur. Sunucu dönüşü
   * genel kayıt kurallarından geçirir ve hareket yazar. turetildi: önceki durum kayıtlı değildi, veriden bulundu. Başarısızsa ileti gösterilir, null döner. */
  iptaliGeriAl(talepId: string, gerekce: string): Promise<{ durum: RequestStatus; turetildi: boolean } | null>;
  /** 4658 D2: siparişi verilmiş talebin "Düzenlemeye aç" ön bakışı (engel ve uyarılar). Başarısızsa ileti gösterilir, null döner. */
  siparisDuzenlemesi(talepId: string): Promise<SiparisDuzenlemesiCevabi | null>;
  /** 4658 D2: siparişler iptal izine geçer, talep değerlendirmeye döner (yeniden onay gerekir). Başarısızsa ileti gösterilir, null döner. */
  duzenlemeyeAc(talepId: string, gerekce: string): Promise<{ uyarilar: string[] } | null>;
  /** Kart #1310: teslim yöntemi; "biz alacağız" siparişi sevkiyatta alım olarak bekletir. Başarısızsa ileti gösterilir, false döner. */
  teslimYontemi(talepId: string, teslimYontemi: 'firma_getirir' | 'biz_alacagiz' | null): Promise<boolean>;
  /** D6 b: siparişin tedarikçisinin alış faturaları (fatura finansta girilir). Başarısızsa ileti gösterilir, null döner. */
  siparisFaturalari(talepId: string, teklifId: string): Promise<SiparisFaturasi[] | null>;
  /** D6 b: alış faturası siparişe bağlanır ya da bağı kaldırılır; sunucu geçmişe yazar. Güncel listeyi ve üç yollu eşleşme uyarılarını (1839) ya da null döner. */
  siparisFaturasiBagla(talepId: string, teklifId: string, belgeId: number, bagla: boolean): Promise<{ liste: SiparisFaturasi[]; uyarilar: string[] } | null>;
  /** Sipariş satırının sertifika ve raporları (belge Çizimler'de). Başarısızsa ileti gösterilir, null döner. */
  siparisBelgeleri(satirId: number): Promise<SiparisBelgesi[] | null>;
  /** Yüklenmiş dosya (özet) satıra sertifika ya da rapor olarak bağlanır; aynı kimlikle yinelenen yükleme ikinci belge açmaz. */
  siparisBelgesiEkle(satirId: number, kimlik: string, g: SiparisBelgesiYazimi): Promise<SiparisBelgesi[] | null>;
  siparisBelgesiKaldir(satirId: number, belgeId: number): Promise<SiparisBelgesi[] | null>;
  /** 3404: teklifin PDF ekleri. Başarısızsa ileti gösterilir, null döner. */
  teklifEkleri(talepId: string, teklifId: string): Promise<TeklifEki[] | null>;
  /** 3437 a: kalemlerin daraltılmış kabul zarfı (teklif formundaki alternatif satırı). Başarısızsa ileti gösterilir, null döner. */
  kalemZarflari(talepId: string): Promise<KalemZarflariCevabi["kalemler"] | null>;
  /** 3404: yüklenmiş PDF teklife bağlanır; teklif sunucuya yazılmadan bağlanamaz, önce o talebin yazımı beklenir. */
  teklifEkiBagla(talepId: string, teklifId: string, kimlik: string, g: TeklifEkiYazimi): Promise<TeklifEki[] | null>;
  /** 5675: teklifi girilmemiş tedarikçinin proforması; teklif kaydedilince teklifin eki olur. */
  tedarikciEkleri(talepId: string, firmaId: number): Promise<TeklifEki[] | null>;
  tedarikciEkiBagla(talepId: string, firmaId: number, kimlik: string, g: TeklifEkiYazimi): Promise<TeklifEki[] | null>;
  /** Hammadde sertifikası partidedir: malzemenin son tedarikçi partileri stoktan okunur. Başarısızsa ileti gösterilir, null döner. */
  malzemePartileri(malzemeNo: number): Promise<SonParti[] | null>;
  /** Kart #1124: siparişlerin ödeme planı ve bağlı faturaları. Başarısızsa ileti gösterilir, null döner. */
  siparisTakibi(talepId: string): Promise<SiparisTakibiCevabi | null>;
  /** Kart #1124: siparişin ödeme planı finansa yazılır; sunucu geçmişe yazar. Güncel takibi ya da null döner. */
  odemePlaniKaydet(talepId: string, teklifId: string, satirlar: OdemePlaniSatiri[], kdvOrani?: string): Promise<SiparisTakibiCevabi | null>;
  /** Kart #1124: sipariş satırlarının stoktaki mal kabul irsaliyeleri. Başarısızsa ileti gösterilir, null döner. */
  siparisIrsaliyeleri(siparisSatirIdler: number[]): Promise<SiparisIrsaliyesi[] | null>;
}
export interface Transport {
  init(): Promise<void>;
  /** Ekran yeniden açılınca sunucudaki güncel hâl alınır; alınamazsa eldeki görünüm kalır. */
  yenile(): Promise<void>;
  write(coll: Coll | "settings", id: string, data: Entity | Settings | null): void;
  writeOnUnload(coll: Coll, id: string, data: Entity | null): void;
  /** Bekleyen yazım bitince döner; sunucu değişikliği reddettiyse false (ileti ve yenileme taşıyıcıda yapılır). */
  yazimSonucu(coll: Coll | "settings", id: string): Promise<boolean>;
  /** Reddedilen son yazımın sunucudaki nedeni; ret yoksa, kayıt eskidiyse ya da sunucuya ulaşılamadıysa null. */
  retNedeni(coll: Coll | "settings", id: string): string | null;
  canWrite(): boolean;
  backend: Backend;
}
export const backend: Backend = transport.backend;
export const yazimSonucu = (coll: Coll | "settings", id: string): Promise<boolean> => transport.yazimSonucu(coll, id);
export const retNedeni = (coll: Coll | "settings", id: string): string | null => transport.retNedeni(coll, id);
export const init = (): Promise<void> => transport.init();
export const yenile = (): Promise<void> => transport.yenile();
