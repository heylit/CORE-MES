/**
 * Satın Alma Merkezi'ni bir TMI sayfasının içerik alanına bağlar (kullanıcı kararı, sürüm 6). İkinci menüyü kabuk çizer (şartname);
 * hangi ekranın açılacağı ikinci menü maddesinin rotasından gelir. Durum modül düzeyinde tek kopyadır: ekran yeniden bağlanınca eldeki
 * hâl hemen çizilir, sonra sunucudan yenilenir; başka sayfada (ana sayfa, Taleplerim) açılan talep böylece satın almaya düşer. İçeride sayfa değişince adres o sayfanın madde yoluna güncellenir (kabuk etkin maddeyi adresten bulur).
 */
import "./styles.css";
import "./yerlesim.css";
import { setOnaylayabilir, setRole, setYazabilirKisi, type Role } from "./roles.ts";
import { MERKEZ_YOLU, S, TEKLIF_TOPLAMA_YOLU, UNDO, V, init, teklifToplamaMi, yenile, setRenderer, setToaster, setUndoUI, undoLast, type Page } from "./store.ts";
import { AYRINTI, bildirimYoluKur, bildirimYoluOku, go, pencereKapandi, registerUIHooks, siparisAc, talepYonlendiriciKur, toast, type BildirimYolu } from "./ui.ts";
import { awardOrders } from "./calc.ts";
import { COMMITTED } from "./constants.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { onAfterRender, render, siparisSayfasiVerisi } from "./views.ts";
import { SIPARIS_PENCERESI, siparisVerAc, siparisVerilecekMi } from "./siparis-penceresi.ts";
import { setBasamakYazar, setOnayKisileri, setRoller } from "./memory.ts";
import { sonTalepOnayi } from "./talep-onayi.ts";
import { setFiyatKilidi } from "./util.ts";
import { belgeEpostasiKur, belgePenceresiKur, type BelgeEpostasiAcilisi, type BelgePenceresiAcilisi } from "./belge-epostasi-kopru.ts";
import { eylemAdresi, talepOnayiAdresi } from "../talep/eylem-adresi.ts";
import { api } from "../../../ortak/veri/api.ts";
import { adrestekiOnayEylemi, ONAY_EYLEMI_PARAMETRESI, type OnayEylemi } from "#paylasilan/sozlesme/eposta-sabitleri.ts";

// Prototipin sayfa iskeleti (index.html gövdesi) kendi menüsü olmadan; bildirim ve geri al ortak bildirimdedir.
// Pencere kökü ortak pencere gibi sayfanın gövdesine konur: kabuğun üst çubuğu ve şeritleri perdenin altında kalır. Kök
// prototipin stil kökünü (sa-kok) ve merkez işaretini taşır; içerideki tıklama ve tuşlar merkezin olay yollarından geçer.
// Kimlik şeridi (#sa-serit) üst çubuğun hemen altındadır: yapışkan öğe yalnız kendi akış yerinden sonra yapışır; ekranın (#sa-ekran)
// altında dururken uzun ayrıntıda ekranın sonunda, içeriğin ortasında çiziliyordu.
const ISKELET = `<div class="app">
  <div class="mainwrap">
    <div class="topbar">
      <div class="gsearch">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" id="gsearch" placeholder="Talep, malzeme veya tedarikçi ara" aria-label="Satın almada ara" autocomplete="off">
        <div class="gres" id="gres" hidden></div>
      </div>
      <div class="market" id="market" aria-label="Kurlar ve faiz"></div>
      <span class="spacer"></span>
      <span class="flag warn" id="kayit-uyari" role="status" hidden></span>
    </div>
    <div id="sa-serit"></div>
    <div id="sa-ekran"></div>
    <div id="main" class="sa-icerik"><p class="loading">Veriler yükleniyor…</p></div>
  </div>
</div>`;

export type MerkezSayfasi = Page;
/** Talebin sayfasına (talep/TalepSayfasi.tsx) gömülen merkez: ekranı çizilmez, yalnız o talebin verisi, işlemleri ve pencereleri kullanılır. */
export interface GomuluTalep { talepId: string; /** Talep sayfasında kalınacak kayıt kalmadı (silindi). */ bitti: () => void }
// git: adresi değiştirir; yerine true ise tarayıcı geçmişine yeni kayıt eklemez.
export interface BaglamaSecenegi { gomulu?: GomuluTalep; rol: Role; sayfa: MerkezSayfasi; yol: string; git: (yol: string, yerine?: boolean) => void; onaylayabilir?: boolean; yazar?: boolean; basamakYazar?: boolean; fiyatGorur?: boolean; bildirim?: BildirimYolu; belgeEpostasi?: (a: BelgeEpostasiAcilisi) => void; belgePenceresi?: (a: BelgePenceresiAcilisi) => void }

// Prototip sayfası → ikinci menü yolu. Ayrıntı sayfası ait olduğu listenin yolundadır; talep ayrıntısı geldiği yolda kalır.
const YOLLAR: Partial<Record<Page, string>> = {
  requests: "/satin-alma/talepler", rfqs: "/satin-alma/teklifler", orders: "/satin-alma/siparisler", materials: "/satin-alma/malzemeler", material: "/satin-alma/malzemeler",
  suppliers: "/satin-alma/tedarikciler", supplier: "/satin-alma/tedarikciler", reports: "/satin-alma/raporlar", settings: "/ayarlar",
};
// Talep edenin ekranı şimdilik menüde yok (kullanıcı kararı); rol yine prototipte durur. 4417: "Bugün" kalktı; satın almacının ve talep
// edenin ana adımı Talepler'dir.
const ANA_YOL: Record<Role, string> = { buyer: "/satin-alma/talepler", requester: "/satin-alma/talepler", approver: "/satin-alma/onaylar" };
export const sayfaYolu = (sayfa: Page, rol: Role): string | null => (sayfa === "dash" ? ANA_YOL[rol] : YOLLAR[sayfa] ?? null);

// Talep ayrıntısı geldiği madde yolunda ?talep= ile durur (2412): tarayıcının geri tuşu ayrıntıdan listeye döner, ileri tuşu yeniden açar.
export function hedefAdres(sayfa: Page, id: string | null, rol: Role, yol: string, siparis: string | null = null): string | null {
  // 4421, 4436: Onaylar tablosu adresi (bolum) sekmenindir, merkez değiştirmez.
  if (sayfa === "approvals") return null;
  // 4453: tek siparişin sayfası adreste kalır (yenileme ve geri tuşu aynı siparişi açar).
  if (sayfa === "request" && id) return `${yol}?talep=${encodeURIComponent(id)}${siparis ? `&siparis=${encodeURIComponent(siparis)}` : ""}`;
  return sayfaYolu(sayfa, rol) ?? yol;
}
const simdikiAdres = (): string => window.location.pathname + window.location.search;
// Listenin arama metni adrestedir (useAdresAramasi) ve henüz sipariş olmamış Logo belgesinin sayfası (4763: ?logo=) Siparişler'in altındadır:
// merkezin çizimi bunları düşürüp geçmişe adım eklemez. Başka değer taşıyan adres listeninkine düzeltilir.
const listeAdresiMi = (sayfa: Page): boolean =>
  [...new URLSearchParams(window.location.search).keys()].every((ad) => ad === "ara" || ad.endsWith("-ara") || (ad === "logo" && sayfa === "orders"));

// Açık ekran başka kişinin (Taleplerim, ana sayfa) açtığı talebi görsün diye sunucudan yenilenir. Yenileme ekranı yeniden çizer;
// kullanıcı yazarken, pencere açıkken ya da geri al beklerken yapılmaz, girdisi silinmez.
export const YENILEME_MS = 30_000;
export function yenilenebilirMi(kok: HTMLElement): boolean {
  if (document.visibilityState === "hidden" || UNDO.pending) return false;
  if (document.getElementById("modal-root")?.childElementCount) return false;
  const odak = document.activeElement;
  return !(odak instanceof HTMLElement && kok.contains(odak) && odak.matches("input, textarea, select, [contenteditable]"));
}

let kancalar = false;
let ilkYukleme: Promise<void> | null = null;
let etkin: BaglamaSecenegi | null = null;
// Ayrıntıyı merkezin kendisi açtıysa (listeden, iş kutusundan) "geri" düğmesi tarayıcı geçmişinde bir adım döner; adresle gelindiyse listeye gider.
let icerdenAcilan: string | null = null;
// E-postadaki Onayla / Reddet (3431 a): talep çizilince ilgili denetime odaklanılır; onay yine kişinin tıklamasıyla verilir. Açılış
// verisi ve ayrıntı birkaç çizimde gelir; denetim görünene dek kısa aralıkla bakılır, en çok ODAK_DENEME kez.
const ODAK_DENEME = 40;
const ODAK_ARALIK_MS = 250;
function eylemeOdaklan(eylem: OnayEylemi, kalan: number): ReturnType<typeof setTimeout> | null {
  const hedef = document.querySelector<HTMLElement>(`[data-sa-merkez] [data-onay-eylemi="${eylem}"]`);
  if (!hedef) return kalan > 0 ? setTimeout(() => { odakZamanlayici = eylemeOdaklan(eylem, kalan - 1); }, ODAK_ARALIK_MS) : null;
  // Onayla doğrudan yazar: odak verilirse tek Enter onaylardı; düğme yalnız görünür alana alınır. Ret notu alanı odak alır.
  if (hedef.tagName === 'INPUT' || hedef.tagName === 'TEXTAREA') hedef.focus();
  else if (typeof hedef.scrollIntoView === 'function') hedef.scrollIntoView({ block: 'center' });
  // Yenilemede ya da geri dönüşte yeniden gösterilmesin; talep adresi kalır.
  const adres = new URL(window.location.href);
  adres.searchParams.delete(ONAY_EYLEMI_PARAMETRESI);
  window.history.replaceState(window.history.state, "", adres);
  return null;
}
let odakZamanlayici: ReturnType<typeof setTimeout> | null = null;

function kancalariKur(): void {
  if (kancalar) return;
  kancalar = true;
  registerUIHooks();
  talepYonlendiriciKur(talepYonlendir);
  // İçeride sayfa değişince adres güncellenir: liste sayfası madde yoluna, talep ayrıntısı ?talep= ile. Aynı talebin adresi
  // (Ctrl K'nın bölümlü adresi) geçmişe yeni kayıt eklemeden düzeltilir.
  onAfterRender(() => {
    if (!etkin) return;
    if (etkin.gomulu) { gomuluAdresi(etkin, etkin.gomulu); return; }
    // Kişi başka sayfaya geçti ama bu ekran daha kalkmadı: o arada gelen kayıt cevabının çizimi kişiyi geri getirmesin.
    if (window.location.pathname !== etkin.yol) return;
    const b = bekleyenSiparis;
    if (b !== null && S.ready && (S.requests[b.talep] || S.ver !== b.ver)) {
      bekleyenSiparis = null;
      queueMicrotask(() => { if (!siparisPenceresiAc(b.talep)) adrestenGit(b.talep, "order"); });
    }
    // 4467 D4: talep, veri gelmeden açıldıysa (adres, yer imi) veri gelince aşamasının sayfasına yönlenir.
    if (V.page !== "request" || V.id !== adrestenYonlenen) adrestenYonlenen = null;
    // Adresteki sipariş artık yoksa (karar geri alındı) talebin sayfasına düşer.
    const acikTalep = V.page === "request" && V.id ? S.requests[V.id] : undefined;
    if (acikTalep && V.siparis && etkin.rol === "buyer" && siparisSayfasiVerisi(acikTalep, V.siparis) === null) {
      queueMicrotask(() => { adrestenGit(acikTalep.id, "items"); });
      return;
    }
    // Bir kez: pencere yönünde sayfa değişmez, ikinci çizimde pencere yeniden açılmasın.
    if (V.page === "request" && V.id && V.id !== adrestenYonlenen && !V.siparis && S.requests[V.id]
      && ((etkin.rol === "buyer" && gidilecekYon(S.requests[V.id]!, V.tab) !== null) || talepOnayiYonu(S.requests[V.id]!))) {
      const id = V.id, tab = V.tab;
      adrestenYonlenen = id;
      queueMicrotask(() => { if (V.page === "request" && V.id === id && !V.siparis) adrestenGit(id, tab); });
      return;
    }
    const y = hedefAdres(V.page, V.id, etkin.rol, etkin.yol, V.siparis);
    const simdi = simdikiAdres();
    if (y === null || y === simdi) return;
    if (V.page !== "request" && window.location.pathname === y && listeAdresiMi(V.page)) return;
    const oncekiTalep = new URLSearchParams(window.location.search).get("talep");
    // Sipariş penceresi adresten açıldıysa adres listeninkine döner; geri tuşu pencereyi yeniden açmaz.
    const ayniTalep = (V.page === "request" && oncekiTalep === V.id) || (oncekiTalep !== null && SIPARIS_PENCERESI.talepId === oncekiTalep);
    // Talepten talebe geçişte geri tuşu önceki talebe değil listeye dönmeli: "Taleplere dön" yazıyor.
    if (V.page === "request" && !ayniTalep) icerdenAcilan = oncekiTalep === null ? V.id : null;
    etkin.git(y, ayniTalep);
  });
  // Yalnız modül sayfada bağlıyken çizilir: açılış verisi başka bir TMI sayfasındayken gelirse çizim atlanır.
  setRenderer(() => { if (document.querySelector("[data-sa-merkez]")) render(); });
  setToaster(toast);
  // Geri al, "Geri al" düğmeli ortak bildirimdir; bildirimin süresi bekletme süresiyle (UNDO_MS) aynıdır.
  let geriAlBildirimi: number | null = null;
  setUndoUI({
    show(label) {
      const yol = bildirimYoluOku();
      if (geriAlBildirimi !== null) yol?.kaldir(geriAlBildirimi);
      geriAlBildirimi = yol ? yol.bildir("tamam", label, { eylem: { etiket: "Geri al", yap: undoLast } }) : null;
    },
    hide() {
      if (geriAlBildirimi !== null) bildirimYoluOku()?.kaldir(geriAlBildirimi);
      geriAlBildirimi = null;
    },
  });
}

export function merkeziBagla(kok: HTMLElement, secenek: BaglamaSecenegi): () => void {
  kok.innerHTML = ISKELET;
  MERKEZ_YOLU.yol = secenek.yol;
  adrestenYonlenen = null;
  kok.dataset.saMerkez = "1";
  document.getElementById("modal-root")?.remove();
  pencereKapandi();
  const pencereKoku = document.createElement("div");
  pencereKoku.id = "modal-root";
  pencereKoku.className = "sa-kok sa-pencere-kok";
  pencereKoku.dataset.saMerkez = "1";
  document.body.append(pencereKoku);
  // Adreste talep varsa ayrıntı açılır (yenileme, geri ve ileri tuşu); yoksa içeriden gelinen ayrıntı (aynı madde yolunda) korunur,
  // değilse maddenin ekranı açılır.
  const adrestekiAcilis = secenek.gomulu ? null : acilisOku(new URLSearchParams(window.location.search));
  const adrestekiTalep = adrestekiAcilis?.talep ?? null;
  const eylem = adrestekiTalep ? adrestekiOnayEylemi(window.location.search) : null;
  if (odakZamanlayici !== null) clearTimeout(odakZamanlayici);
  odakZamanlayici = eylem === null ? null : eylemeOdaklan(eylem, ODAK_DENEME);
  // 4467 D4b: e-postadaki onay eylemi talebin onayına gider (aynı talep açık olsa da): satın almacıda teklif toplamaya yönlenir.
  // Bölüm de adresten okunur: talep ilk çizimde bölümüne göre yönlenir (bölümsüz yönlenseydi taslak talebin "Teklif al" adresi talebin
  // sayfasına düşerdi).
  if (secenek.gomulu) { V.page = "request"; V.id = secenek.gomulu.talepId; V.tab = null; V.siparis = null; }
  else if (adrestekiAcilis) { if (V.page !== "request" || V.id !== adrestekiTalep || eylem !== null || adrestekiAcilis.bolum !== null) { V.page = "request"; V.id = adrestekiTalep; V.siparis = adrestekiAcilis.siparis ?? null; V.tab = eylem === null ? adrestekiAcilis.bolum : "approval"; } }
  // 4421, 4436: Onaylar tablosu ve onayın ayrıntısı (?talep=) aynı yoldadır; biri ötekine geçince sayfa onunkine geçer.
  else if (sayfaYolu(V.page, secenek.rol) !== secenek.yol || (V.page === "approvals") !== (secenek.sayfa === "approvals")) { V.page = secenek.sayfa; V.id = null; V.tab = null; }
  setRole(secenek.rol);
  setOnaylayabilir(secenek.onaylayabilir ?? false);
  setYazabilirKisi(secenek.yazar ?? true);
  setBasamakYazar(secenek.basamakYazar ?? false);
  setFiyatKilidi(!(secenek.fiyatGorur ?? true));
  // Basamağa rol seçimi yalnız yöneticide; rol listesi kişilerin ucundan (yönetici kisiler.oku taşır). Gelmezse seçimde yalnız kayıtlı rol görünür.
  if (secenek.basamakYazar && secenek.sayfa === "settings") void api.get<{ roller: { id: number; ad: string }[] }>("/roller").then((c) => { setRoller(c.roller); render(); }).catch(() => undefined);
  // 3442-7b: basamağa yazılabilecek kişiler; gelmezse yalnız kayıtlı kişiler görünür, yenisi eklenemez.
  if (secenek.basamakYazar && secenek.sayfa === "settings") void api.get<{ kisiler: { id: number; ad: string }[] }>("/satin-alma-onay-kisileri").then((c) => { setOnayKisileri(c.kisiler); render(); }).catch(() => undefined);
  etkin = secenek;
  AYRINTI.donus = secenek.sayfa;
  AYRINTI.geri = ayrintidanDon;
  bildirimYoluKur(secenek.bildirim ?? null);
  belgeEpostasiKur(secenek.belgeEpostasi ?? null);
  belgePenceresiKur(secenek.belgePenceresi ?? null);
  kancalariKur();
  if (!ilkYukleme) ilkYukleme = init(); else { render(); void yenile(); }
  const tazele = () => { if (yenilenebilirMi(kok)) void yenile(); };
  const zamanlayici = setInterval(tazele, YENILEME_MS);
  const gorunce = () => { if (document.visibilityState === "visible") tazele(); };
  document.addEventListener("visibilitychange", gorunce);
  return () => {
    clearInterval(zamanlayici);
    if (odakZamanlayici !== null) { clearTimeout(odakZamanlayici); odakZamanlayici = null; }
    document.removeEventListener("visibilitychange", gorunce);
    if (etkin === secenek) { etkin = null; icerdenAcilan = null; bildirimYoluKur(null); belgeEpostasiKur(null); belgePenceresiKur(null); } kok.innerHTML = ""; delete kok.dataset.saMerkez; pencereKoku.remove(); pencereKapandi();
  };
}

// Ctrl K sonucu (1237) ekranı adresle açar: talebin adımı (bölümüyle). Yeni talep merkezde açılmaz, Taleplerim'dedir (2405 a).
export interface MerkezAcilisi { talep: string; bolum: string | null; /** 4453: tek siparişin sayfası (teklif kimliği). */ siparis?: string | null }
export const ACILIS_BOLUMLERI = ["rfq", "quotes", "compare", "approval", "order", "delivery"] as const;

export function acilisOku(adres: URLSearchParams): MerkezAcilisi | null {
  const talep = adres.get("talep");
  const bolum = adres.get("bolum");
  if (!talep) return null;
  const siparis = adres.get("siparis");
  return { talep, bolum: bolum && (ACILIS_BOLUMLERI as readonly string[]).includes(bolum) ? bolum : null, ...(siparis ? { siparis } : {}) };
}

// Açılış verisinin hangi sürümünde beklemeye alındığı: talep bu sürümde yoktu; yeni veri gelince hâlâ yoksa talep sayfası (bulunamadı).
let bekleyenSiparis: { talep: string; ver: number } | null = null;
const TALEPLER_YOLU = "/satin-alma/talepler";
let adrestenYonlenen: string | null = null;
/* 4467 D4, 4681: merkezin kendi talep sayfası yoktur. Talebe gidiş talebin aşamasının sayfasına yönlenir: teklif, karar ve onay
   Teklifler'deki teklif toplamada; onaylı ve siparişi verilmemiş karar Siparişler'de sipariş penceresinde; verilmiş sipariş siparişin
   sayfasında; kalemler, geçmiş ve öteki hâller herkesin gördüğü talep sayfasında (talep/TalepSayfasi.tsx). Teklif toplama sayfası
   talebi kendisi çizer (yönlenmez). Veri gelmeden talep bilinmez: o zaman yönlenmez. */
export function talepYonu(r: PurchaseRequest, tab: string | null, toplamada: boolean): "toplama" | "pencere" | "siparis" | "talep" | null {
  if (toplamada) return null;
  if (tab === "items" || tab === "log" || tab === "lessons" || r.status === "cancelled") return "talep";
  if ((COMMITTED as readonly string[]).includes(r.status)) return "siparis";
  if (tab === "rfq" || tab === "quotes" || tab === "compare" || tab === "sim") return "toplama";
  if (r.status === "rfq" || r.status === "eval") return "toplama";
  if (r.status === "approval") return siparisVerilecekMi(r) ? "pencere" : "toplama";
  return "talep";
}
const talepOnayiYonu = (r: PurchaseRequest): boolean => r.status === "reqApproval" && sonTalepOnayi(r)?.tur !== "ret";
/** Talep bulunulan sayfada kalmayıp başka yere gidecek mi (yönlendirme ile aynı koşullar; veri gelince yönlendirmede döngü olmasın). */
function gidilecekYon(r: PurchaseRequest, tab: string | null): ReturnType<typeof talepYonu> {
  const yon = talepYonu(r, tab, teklifToplamaMi());
  if (yon === "siparis" && !awardOrders(r)[0]) return "talep";
  return yon;
}
// Adresten (yer imi, bildirim, eski bağlantı) gelen yönlendirme geçmişteki adresin yerine yazılır; yoksa geri tuşu yönlenen adrese döner.
let adresten = false;
function adrestenGit(id: string, tab: string | null): void {
  adresten = true;
  try { go("request", id, tab); } finally { adresten = false; }
}
/** Gömülü merkezde (talebin sayfası) adres sayfanındır: yalnız başka bir ekrana gidilince o ekranın adresi açılır. */
function gomuluAdresi(secenek: BaglamaSecenegi, gomulu: GomuluTalep): void {
  if (V.page === "request" && V.id === gomulu.talepId && !V.siparis) return;
  if (V.page === "requests") { gomulu.bitti(); return; }
  const y = hedefAdres(V.page, V.id, secenek.rol, secenek.yol, V.siparis);
  if (y !== null && y !== simdikiAdres()) secenek.git(y);
}
function talepYonlendir(id: string, tab: string | null): boolean {
  if (!etkin) return false;
  const r = S.requests[id];
  if (!r) return false;
  // 4665: talep onayı talebin sayfasında verilir (Not, Onayla, Reddet); eski Onaylar bağlantısı, bildirim ve e-posta oraya yönlenir.
  if (talepOnayiYonu(r)) { etkin.git(talepOnayiAdresi(r, etkin.rol === "approver" ? "onaylar" : "talepler")); return true; }
  if (etkin.rol !== "buyer") return false;
  const yon = gidilecekYon(r, tab);
  const q = encodeURIComponent(id);
  if (yon === null) return false;
  if (yon === "talep" && etkin.gomulu?.talepId === id) return true;
  if (yon === "siparis") { siparisAc(id, awardOrders(r)[0]!.qid); return true; }
  if (yon === "pencere") return siparisPenceresiAc(id);
  if (yon === "talep") {
    etkin.git(`${TALEPLER_YOLU}?talep=${q}`, adresten);
    return true;
  }
  // E-postadaki Onayla ve Reddet (3431 a) teklif toplamadaki onay bölümüne taşınır.
  const eylem = adrestekiOnayEylemi(window.location.search);
  etkin.git(`${TEKLIF_TOPLAMA_YOLU}?talep=${q}&bolum=quotes${eylem ? `&${ONAY_EYLEMI_PARAMETRESI}=${eylem}` : ""}`);
  return true;
}
function siparisPenceresiAc(talepId: string): boolean {
  const r = S.requests[talepId];
  if (!etkin || !r || !siparisVerilecekMi(r)) return false;
  // Pencerenin arkasında liste durur: Talepler'de merkezin listesi yoktur, pencere Siparişler'de açılır.
  if (MERKEZ_YOLU.yol === TALEPLER_YOLU) { etkin.git(eylemAdresi(r, "siparis"), true); return true; }
  const listeye = V.page === "request" && !teklifToplamaMi();
  if (listeye) { V.page = etkin.sayfa; V.id = null; V.tab = null; }
  if (SIPARIS_PENCERESI.talepId !== r.id) siparisVerAc(r.id);
  // Kayıtsız firmada sipariş penceresi açılmaz (firma bağlama penceresi açılır); arkadaki liste yine çizilir.
  if (listeye && SIPARIS_PENCERESI.talepId !== r.id) render();
  return true;
}
export function merkezAc(acilis: MerkezAcilisi): void {
  if (!etkin) return;
  if (acilis.siparis) { if (V.page !== "request" || V.id !== acilis.talep || V.siparis !== acilis.siparis) siparisAc(acilis.talep, acilis.siparis); return; }
  if (V.page === "request" && V.id === acilis.talep && !acilis.bolum && !V.siparis) return;
  // 4467: siparişi verilecek onaylı kararda "order" sipariş penceresidir; sayfa olduğu yerde kalır.
  // Açılış verisi gelmeden (sayfa adresle açıldı) karar bilinmez: açılış bekletilir, veri gelince çizimden sonra karar verilir.
  // Veri hazır ama talep yoksa talep sayfası kendisi yükler (bulunamadı dahil).
  if (acilis.bolum === "order" && !S.ready) { bekleyenSiparis = { talep: acilis.talep, ver: S.ver }; return; }
  if (acilis.bolum === "order" && siparisPenceresiAc(acilis.talep)) return;
  adrestenGit(acilis.talep, acilis.bolum);
}

// Adres değişti (tarayıcının geri ya da ileri tuşu): adreste talep yoksa açık ayrıntı kapanır, maddenin ekranına dönülür.
export function merkezAdresi(acilis: MerkezAcilisi | null): void {
  if (!etkin) return;
  if (acilis) { merkezAc(acilis); return; }
  if (V.page === "request") { icerdenAcilan = null; go(etkin.sayfa); }
}

// Teklif toplama sayfasından talebin bugünkü adımına (karşılaştırma, sipariş): karar ve sipariş orada kaydedilir.
export function talepAdiminaGit(talepId: string, bolum: (typeof ACILIS_BOLUMLERI)[number]): void {
  etkin?.git(`/satin-alma/talepler?talep=${encodeURIComponent(talepId)}&bolum=${bolum}`);
}

// Ayrıntının "geri" düğmesi: içeriden açıldıysa tarayıcı geçmişinde geri (liste kaydırması ve süzgeci yerinde kalır), değilse listeye.
export function ayrintidanDon(): void {
  if (!etkin) return;
  if (icerdenAcilan !== null && icerdenAcilan === V.id) { icerdenAcilan = null; window.history.back(); return; }
  go(etkin.sayfa);
}
