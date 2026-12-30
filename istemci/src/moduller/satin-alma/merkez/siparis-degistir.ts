/**
 * 3574-2a: "Siparişi değiştir" penceresi (3574 ekran D), değişiklik geçmişi ve onay bekleyen değişikliğin yalnız okunur görünümü.
 * Pencere siparişin bütün satırlarını son hâliyle gönderir (POST /siparis-degistir). Onaysız / onaya gider ayrımı burada tahmindir;
 * kesin karar sunucudadır (S1 a, S2 a). Tutar tahmini siparişin kendi para birimindedir, KDV hariç.
 */
import { butceEngeli } from "./onay-butcesi.ts";
import type { SiparisDegisikligi, SiparisDegisikligiOgesi, SiparisDegistirGovdesi, TeslimYontemi } from "#paylasilan/sozlesme/satin-alma.ts";
import { siparisSatirTutari } from "#paylasilan/satin-alma-belgeleri.ts";
import type { Currency, PriceTier, PurchaseRequest } from "./tipler.ts";
import { awardOrders, kademeSec, orderDue, siparisEtiketi, supName } from "./calc.ts";
import { esc, fmtDate, isNum, money, numIn, parseNum } from "./util.ts";

export interface DSatir {
  itemId: string; name: string; qty: number; unit: string; price: number | null; exp: string; note: string; received: number; /** 4829: gelen mal iade edildi; teslim kaydı durduğundan satır silinmez, birimi değişmez. */ iade: boolean; iptal: boolean;
  /** 3802: satırın kayıtlı termini boştu (siparişinki geçiyordu); pencere siparişin terminiyle doldurur, değişmezse boş gönderir. */
  terminSiparisin: boolean;
  ilk: { qty: number; unit: string; price: number | null; exp: string; note: string };
  /** Teklifin fiyat kademeleri; kutudaki fiyat tabandır, tutar miktarın kademesinden hesaplanır. */
  basamaklar?: PriceTier[];
  /** Kalemin kendi iskontosu (%); siparişte değişmez. */
  iskonto?: number;
}
export interface DBaslik { payDays: number; kdv: string; teslimYeri: string; tedarikciAdresi: string; teslimSekli: string; tedarikciNotu: string; icNot: string }
export interface DTaslak {
  talepId: string; quoteId: string; etiket: string; firma: string; currency: Currency; no: number; siparisTarihi: string;
  /** Teklifin genel iskontosu (%); siparişte değişmez, tutarlar iskontoludur. */
  iskonto: number;
  satirlar: DSatir[]; baslik: DBaslik; ilkBaslik: DBaslik; gerekce: string; teyitKisi: string; teyitTarihi: string;
  /** Logo'da irsaliyeli: miktar, fiyat, termin, iptal, vade ve KDV kilitli; notlar, teslim yeri, yöntemi ve şekli açık. */
  irsaliyeli: boolean;
  /** Kapatılmış ya da iptal kuyruğundaki sipariş: pencere salt okunur, neden yazılır. */
  kapali: string | null;
  hata: string;
  gonderiliyor: boolean;
}
export interface DOge { alan: SiparisDegisikligiOgesi["alan"]; ad: string | null; once: string | null; sonra: string | null; onayaDusurur: boolean }
export interface DTahmin { ogeler: DOge[]; nedenler: string[]; once: number | null; sonra: number | null }

export const ALAN_ADLARI: Record<SiparisDegisikligiOgesi["alan"], string> = {
  miktar: "Miktar", birim: "Birim", birimFiyat: "Birim fiyat", termin: "Termin", not: "Satır notu", iptal: "Satır iptali",
  vadeGun: "Ödeme şartı (vade gün)", kdvOrani: "KDV oranı", teslimYeri: "Teslim yeri", tedarikciAdresi: "Belgedeki tedarikçi adresi", teslimYontemi: "Teslim yöntemi", teslimSekli: "Teslim şekli", tedarikciNotu: "Tedarikçiye not", icNot: "İç not",
};
const KAPALI_SIPARIS = "Kalanı kapatılmış ya da iptal kuyruğundaki sipariş değişmez.";

/** Değiştirilebilecek siparişler (verilmiş talepte, satırı olan). */
export function degisecekSiparisler(r: PurchaseRequest): { quoteId: string; etiket: string; firma: string }[] {
  return awardOrders(r).filter((o) => (r.award?.lines ?? []).some((l) => l.quoteId === o.qid))
    .map((o) => ({ quoteId: o.qid, etiket: siparisEtiketi(o) || "Sipariş", firma: supName(o.q) }));
}

export function degisiklikTaslagiKur(r: PurchaseRequest, quoteId: string): DTaslak | null {
  const o = awardOrders(r).find((x) => x.qid === quoteId);
  if (!o) return null;
  const a = r.award!;
  const ord = a.mode === "split" ? a.orders?.[quoteId] ?? {} : a;
  const g = r.siparisGecmisi?.[quoteId];
  const satirlar = (a.lines ?? []).filter((l) => l.quoteId === quoteId).map((l): DSatir => {
    const it = r.items.find((x) => x.id === l.itemId);
    const qty = l.qty ?? it?.qty ?? 0;
    const unit = l.unit ?? it?.unit ?? "";
    const price = isNum(o.q.prices[l.itemId]) ? o.q.prices[l.itemId]! : null;
    // 3802: termin zorunlu; kayıtlı satır termini yoksa siparişin termini görünür ve denetlenir.
    const exp = l.expectedDate || orderDue({ ...o, items: it ? [it] : o.items });
    const note = l.note ?? "";
    return { itemId: l.itemId, name: it?.name ?? "Kalem", qty, unit, price, exp, note, received: l.received ?? 0, iade: (l.iade ?? 0) > 0, iptal: false, terminSiparisin: !l.expectedDate, ilk: { qty, unit, price, exp, note }, ...(o.q.tiers?.[l.itemId]?.length ? { basamaklar: o.q.tiers[l.itemId]! } : {}), ...(o.q.lineTerms?.[l.itemId]?.disc ? { iskonto: o.q.lineTerms[l.itemId]!.disc! } : {}) };
  });
  const baslik: DBaslik = { payDays: o.q.payDays ?? 0, kdv: g?.kdvOrani ?? "", teslimYeri: ord.teslimYeri ?? "", tedarikciAdresi: ord.tedarikciAdresi ?? "", teslimSekli: (o.q.deliveryTerm ?? "").trim(), tedarikciNotu: ord.tedarikciNotu ?? "", icNot: ord.icNot ?? "" };
  const logo = o.logo;
  return {
    talepId: r.id, quoteId, etiket: siparisEtiketi(o) || "Sipariş", firma: supName(o.q), currency: o.q.currency, no: g?.no ?? 0, siparisTarihi: o.orderDate, iskonto: parseNum(o.q.discountPct) || 0,
    satirlar, baslik, ilkBaslik: { ...baslik }, gerekce: "", teyitKisi: "", teyitTarihi: "",
    irsaliyeli: !!logo?.kayitNo && satirlar.some((x) => x.received > 0 || x.iade),
    kapali: logo && (logo.iptalDurumu || logo.kapatmaDurumu) ? KAPALI_SIPARIS : null,
    hata: "", gonderiliyor: false,
  };
}

const ayni = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.00005);
type Tutarlanan = { qty: number; price: number | null; basamaklar: PriceTier[] | undefined; iskonto?: number | undefined };
const netFiyat = (x: Tutarlanan, iskonto: number): number | null => (x.price === null || !isNum(x.qty) ? null : kademeSec(x.price, x.basamaklar, x.qty).unit * (1 - (x.iskonto ?? 0) / 100) * (1 - iskonto / 100));
/** Satır tutarı miktarın kademesinden, teklifin iskontosu düşülmüş (sipariş verirken ve Sipariş Emri'nde olduğu gibi); fiyatı ya da miktarı yoksa null. */
export const degisenSatirTutari = (x: Tutarlanan, iskonto: number): number | null => { const n = netFiyat(x, iskonto); return n === null ? null : siparisSatirTutari(n, x.qty); };
const topla = (tutarlar: readonly (number | null)[]): number | null => tutarlar.reduce<number | null>((t, y) => (t === null || y === null ? null : t + y), 0);

/** Ekranın tahmini: sunucudaki sınıflama ile aynı kural (siparis-kurallar `siparisDegisikligiKur`, `degisiklikOnayNedenleri`). */
export function degisiklikTahmini(t: DTaslak): DTahmin {
  const ogeler: DOge[] = [];
  const nedenler: string[] = [];
  const sonraSatirlar: Tutarlanan[] = [];
  for (const s of t.satirlar) {
    if (s.iptal) {
      ogeler.push({ alan: "iptal", ad: s.name, once: numIn(s.ilk.qty), sonra: s.received > 0 ? numIn(s.received) : null, onayaDusurur: false });
      if (s.received > 0) sonraSatirlar.push({ qty: s.received, price: s.ilk.price, basamaklar: s.basamaklar, iskonto: s.iskonto });
      continue;
    }
    if (!ayni(s.qty, s.ilk.qty)) {
      const artis = s.qty > s.ilk.qty;
      ogeler.push({ alan: "miktar", ad: s.name, once: numIn(s.ilk.qty), sonra: numIn(s.qty), onayaDusurur: artis });
      if (artis) nedenler.push(`Miktar artışı: ${s.name} ${numIn(s.ilk.qty)} → ${numIn(s.qty)}`);
    }
    if (!ayni(s.price, s.ilk.price)) ogeler.push({ alan: "birimFiyat", ad: s.name, once: s.ilk.price === null ? null : numIn(s.ilk.price), sonra: s.price === null ? null : numIn(s.price), onayaDusurur: false });
    if (s.exp !== s.ilk.exp) ogeler.push({ alan: "termin", ad: s.name, once: s.ilk.exp || null, sonra: s.exp || null, onayaDusurur: false });
    if (s.note !== s.ilk.note) ogeler.push({ alan: "not", ad: s.name, once: s.ilk.note, sonra: s.note, onayaDusurur: false });
    sonraSatirlar.push({ qty: s.qty, price: s.price, basamaklar: s.basamaklar, iskonto: s.iskonto });
  }
  const b = t.baslik, i = t.ilkBaslik;
  if (b.payDays !== i.payDays) { ogeler.push({ alan: "vadeGun", ad: null, once: String(i.payDays), sonra: String(b.payDays), onayaDusurur: true }); nedenler.push(`Ödeme şartı: vade ${i.payDays} → ${b.payDays} gün`); }
  if (b.kdv !== i.kdv) ogeler.push({ alan: "kdvOrani", ad: null, once: i.kdv || null, sonra: b.kdv || null, onayaDusurur: false });
  if (b.teslimYeri !== i.teslimYeri) ogeler.push({ alan: "teslimYeri", ad: null, once: i.teslimYeri, sonra: b.teslimYeri, onayaDusurur: false });
  if (b.tedarikciAdresi !== i.tedarikciAdresi) ogeler.push({ alan: "tedarikciAdresi", ad: null, once: i.tedarikciAdresi, sonra: b.tedarikciAdresi, onayaDusurur: false });
  if (b.teslimSekli.trim() !== i.teslimSekli) ogeler.push({ alan: "teslimSekli", ad: null, once: i.teslimSekli, sonra: b.teslimSekli.trim(), onayaDusurur: false });
  if (b.tedarikciNotu !== i.tedarikciNotu) ogeler.push({ alan: "tedarikciNotu", ad: null, once: i.tedarikciNotu, sonra: b.tedarikciNotu, onayaDusurur: false });
  if (b.icNot !== i.icNot) ogeler.push({ alan: "icNot", ad: null, once: i.icNot, sonra: b.icNot, onayaDusurur: false });
  const onceSatirlar = t.satirlar.map((s) => ({ qty: s.ilk.qty, price: s.ilk.price, basamaklar: s.basamaklar, iskonto: s.iskonto }));
  const once = topla(onceSatirlar.map((x) => degisenSatirTutari(x, t.iskonto)));
  const sonra = topla(sonraSatirlar.map((x) => degisenSatirTutari(x, t.iskonto)));
  // Artış yuvarlanmamış tutarla aranır: satırların kuruş yuvarlaması sunucunun görmediği bir artışı göstermesin.
  const ham = (l: readonly Tutarlanan[]): number => l.reduce((a, x) => a + (netFiyat(x, t.iskonto) ?? 0) * x.qty, 0);
  const para = ogeler.some((x) => x.alan === "miktar" || x.alan === "birimFiyat" || x.alan === "iptal");
  if (para && (once === null || sonra === null)) nedenler.push("Tutar hesaplanamadı");
  else if (para && ham(sonraSatirlar) > ham(onceSatirlar) + 0.005) nedenler.push("Tutar artışı");
  return { ogeler, nedenler, once, sonra };
}

/** Kayıt öncesi ekran denetimi: alan kimliği ve ileti (ilk hataya odak gider). */
export function degisiklikHatalari(t: DTaslak): { alan: string; ileti: string }[] {
  const h: { alan: string; ileti: string }[] = [];
  t.satirlar.forEach((s, i) => {
    if (s.iptal) return;
    if (!isNum(s.qty) || s.qty <= 0) h.push({ alan: `sd-m-${i}`, ileti: `${s.name}: miktar sıfırdan büyük olur.` });
    else if (s.qty < s.received - 0.00005) h.push({ alan: `sd-m-${i}`, ileti: `${s.name}: miktar teslim alınan ${numIn(s.received)} altına inmez.` });
    if (s.price === null || s.price < 0) h.push({ alan: `sd-p-${i}`, ileti: `${s.name}: birim fiyat yazın.` });
    if (t.irsaliyeli) return;
    if (!s.exp) h.push({ alan: `sd-t-${i}`, ileti: `${s.name}: termin girin.` });
    else if (t.siparisTarihi && s.exp < t.siparisTarihi) h.push({ alan: `sd-t-${i}`, ileti: `${s.name}: termin sipariş tarihinden (${fmtDate(t.siparisTarihi)}) önce olamaz.` });
  });
  if (t.satirlar.every((s) => s.iptal)) h.push({ alan: "sd-m-0", ileti: "Siparişin bütün satırları iptal edilemez; siparişin tamamı talep iptaliyle kalkar." });
  if (t.baslik.kdv && !/^\d{1,3}(\.\d{1,2})?$/.test(t.baslik.kdv.replace(",", "."))) h.push({ alan: "sd-kdv", ileti: "KDV oranı geçersiz (örn. 20)." });
  if (!t.gerekce.trim()) h.push({ alan: "sd-gerekce", ileti: "Gerekçe zorunlu." });
  return h;
}

const ond = (n: number): string => String(Math.round(n * 10000) / 10000);
/** `yontem`: değiştiyse şekille aynı kayıtta gider; ayrı giderse onay beklerken ya da reddedilince ikisi ayrılırdı. */
export function degisiklikGovdesi(t: DTaslak, yontem?: TeslimYontemi): Omit<SiparisDegistirGovdesi, "surum"> {
  return {
    teklifId: t.quoteId,
    satirlar: t.satirlar.map((s) => ({
      kalemId: s.itemId, miktar: ond(s.qty), birim: s.unit, birimFiyat: ond(s.price ?? 0), beklenenTeslim: s.terminSiparisin && s.exp === s.ilk.exp ? null : s.exp || null, notlar: s.note, iptal: s.iptal,
    })),
    baslik: { vadeGun: t.baslik.payDays, kdvOrani: t.baslik.kdv ? t.baslik.kdv.replace(",", ".") : null, teslimYeri: t.baslik.teslimYeri, tedarikciAdresi: t.baslik.tedarikciAdresi, teslimSekli: t.baslik.teslimSekli.trim(), ...(yontem === undefined ? {} : { teslimYontemi: yontem }), tedarikciNotu: t.baslik.tedarikciNotu, icNot: t.baslik.icNot },
    gerekce: t.gerekce.trim(), teyitKisi: t.teyitKisi.trim(), teyitTarihi: t.teyitTarihi || null,
  };
}


/** Önce / sonra: görünen ok ve ekran okuyucuya "önce", "sonra" (Arayüz Y1); renk yalnız ek ipucudur. */
export function onceSonra(once: string | null, sonra: string | null): string {
  const o = once === null || once === "" ? "boş" : once;
  const s = sonra === null || sonra === "" ? "boş" : sonra;
  return `<span class="sr-only">önce </span><del>${esc(o)}</del> <span aria-hidden="true">→</span><span class="sr-only">, sonra </span> <b>${esc(s)}</b>`;
}
const YONTEM_ADLARI: Record<TeslimYontemi, string> = { firma_getirir: "Tedarikçi getirir", biz_alacagiz: "Biz alacağız" };
const degerMetni = (alan: SiparisDegisikligiOgesi["alan"], x: string | null): string | null =>
  (x === null ? null : alan === "termin" ? fmtDate(x) : alan === "kdvOrani" ? `%${x}` : alan === "teslimYontemi" ? YONTEM_ADLARI[x as TeslimYontemi] : x);



const SONUC_ROZETI: Record<SiparisDegisikligi["sonuc"], string> = {
  onaysiz: '<span class="flag good">onaysız, izli</span>', onaylandi: '<span class="flag good">onaylandı</span>',
  reddedildi: '<span class="flag bad">reddedildi</span>', "geri-alindi": '<span class="flag mute">geri alındı</span>',
};
export function ogeMetni(o: SiparisDegisikligiOgesi): string {
  const ad = o.kalemAdi ? `${esc(o.kalemAdi)} ` : "";
  return `${ad}${esc(ALAN_ADLARI[o.alan].toLocaleLowerCase("tr"))}: ${onceSonra(degerMetni(o.alan, o.once), degerMetni(o.alan, o.sonra))}`;
}
const tutarMetni = (once: string | null, sonra: string | null): string => {
  if (once === null || sonra === null) return "";
  const f = Number(sonra) - Number(once);
  return ` Tutar ${money(Number(once), "TRY", 0)} → ${money(Number(sonra), "TRY", 0)}${Math.abs(f) > 0.005 ? ` (${f > 0 ? "+" : "−"}${money(Math.abs(f), "TRY", 0)})` : ""}, KDV hariç.`;
};

/** Siparişin değişiklik geçmişi (en yeni üstte); bekleyen değişiklik "R{n}?" ile, reddedilen ve geri alınan numarasız. */
export function degisiklikGecmisiHTML(r: PurchaseRequest, quoteId: string): string {
  const g = r.siparisGecmisi?.[quoteId];
  if (!g || g.degisiklikler === null) return "";
  const o = r.siparisOnerisi?.tur === "siparis-degistir" && r.siparisOnerisi.degisiklik?.teklifId === quoteId ? r.siparisOnerisi : null;
  const bekleyen = o ? `<li data-sd-gecmis="bekliyor"><span class="flag warn">R${o.degisiklik!.degisiklikNo}?</span> <b>onay bekliyor</b>: ${o.degisiklik!.ozet.map(ogeMetni).join("; ")}.${tutarMetni(o.onayliTutar === null ? null : String(o.onayliTutar), o.yeniTutar === null ? null : String(o.yeniTutar))}
    <span class="sub">${esc(o.onerenAdi)}, ${new Date(o.zaman).toLocaleString("tr-TR")}. Gerekçe: ${esc(o.gerekce)}</span></li>` : "";
  const satirlar = g.degisiklikler.map((d) => `<li data-sd-gecmis="${d.sonuc}"><span class="flag ${d.degisiklikNo === null ? "mute" : "info"}">${d.degisiklikNo === null ? "—" : `R${d.degisiklikNo}`}</span> ${SONUC_ROZETI[d.sonuc]}${d.dortGozsuz ? ' <span class="flag warn">dört gözsüz</span>' : ""}: ${d.ozet.map(ogeMetni).join("; ")}.${tutarMetni(d.onceTutar, d.sonraTutar)}
    <span class="sub">${esc(d.yapanAdi ?? "")}, ${new Date(d.zaman).toLocaleString("tr-TR")}. Gerekçe: ${esc(d.gerekce)}${d.teyitKisi ? `. Teyit: ${esc(d.teyitKisi)}${d.teyitTarihi ? `, ${fmtDate(d.teyitTarihi)}` : ""}` : ""}${d.onaylayanAdi && d.sonuc !== "onaysiz" ? `. ${d.sonuc === "reddedildi" ? "Reddeden" : "Onaylayan"} ${esc(d.onaylayanAdi)}` : ""}${d.kararNotu ? `: ${esc(d.kararNotu)}` : ""}</span></li>`).join("");
  const sip = degisecekSiparisler(r).find((x) => x.quoteId === quoteId);
  return `<div class="stack" data-sa-sd-gecmis="${quoteId}"><h3 class="small">Değişiklik geçmişi${sip ? `: ${esc(sip.etiket)}` : ""} <span class="flag info">geçerli R${g.no}</span></h3>
    <ul class="log">${bekleyen}${satirlar}<li data-sd-gecmis="r0"><span class="flag mute">R0</span> Sipariş verildi.</li></ul></div>`;
}

/** Onay bekleyen sipariş değişikliği: onaylayana yalnız okunur önce / sonra ve Onayla / Reddet; önerene neden ve "Öneriyi geri al"
 *  (Arayüz Y3, Y4). Paketteki her değişiklik listelenir; onaya düşürenler rozetlidir. */
export function degisiklikOnerisiHTML(r: PurchaseRequest, onaylayabilir: boolean, benimMi: boolean): string {
  const o = r.siparisOnerisi;
  if (!o || o.tur !== "siparis-degistir" || !o.degisiklik) return "";
  const d = o.degisiklik;
  const sip = degisecekSiparisler(r).find((x) => x.quoteId === d.teklifId);
  const satirlar = d.ozet.map((x) => `<tr><td class="lead" data-l="Kalem">${x.kalemAdi ? esc(x.kalemAdi) : "Sipariş başlığı"}</td><td data-l="Alan">${esc(ALAN_ADLARI[x.alan])}</td>
    <td data-l="Önce → sonra">${onceSonra(degerMetni(x.alan, x.once), degerMetni(x.alan, x.sonra))}</td>
    <td data-l="Onay">${x.onayaDusurur ? '<span class="flag warn">onaya düşürür</span>' : '<span class="flag mute">izli, onay gerekmez</span>'}</td></tr>`).join("");
  const farkMetni = o.onayliTutar !== null && o.yeniTutar !== null ? `${o.yeniTutar >= o.onayliTutar ? "+" : "−"}${money(Math.abs(o.yeniTutar - o.onayliTutar), "TRY", 0)}` : null;
  const tutar = farkMetni !== null ? `${money(o.onayliTutar!, "TRY", 0)} → ${money(o.yeniTutar!, "TRY", 0)} (${farkMetni}), KDV hariç` : "hesaplanamadı";
  const eylem = onaylayabilir && !benimMi
    ? `<label class="f"><span>Not <small>reddederken zorunlu</small></span><textarea id="sd-oneri-not" rows="2" maxlength="500" aria-describedby="sd-oneri-not-hata"></textarea><span class="sub" id="sd-oneri-not-hata"></span></label>
    <p class="small muted">Onayda sunucu yeniden doğrular: arada teslim girdiyse ya da tutar önerideki tutarı aşıyorsa onay reddedilir ve nedeni yazılır.</p>
    <div class="row"><button class="btn bad" data-act="sp-oneri-reddet">Reddet</button><span class="spacer"></span><button class="btn good" data-act="sp-oneri-onayla"${butceEngeli(r) ? ' disabled aria-describedby="sp-butce-asimi"' : ""}>Onayla, ${farkMetni ?? "tutar hesaplanamadı"}</button></div>`
    : benimMi ? `<div class="row"><span class="small muted">Bu değişikliği siz önerdiniz; onayı başka bir yetkili verir.</span><span class="spacer"></span><button class="btn" data-act="sd-geri-al">Öneriyi geri al</button></div>`
    : '<p class="small muted">Onay, onay yetkisi olan kişide.</p>';
  return `<div class="callout stack" data-sa-siparis-degisikligi-onerisi><p><b>Sipariş değişikliği onay bekliyor${sip ? `: ${esc(sip.etiket)}, ${esc(sip.firma)}` : ""}.</b> R${d.degisiklikNo - 1} → R${d.degisiklikNo}. Öneren ${esc(o.onerenAdi)}. Onaylanana kadar sipariş eski hâliyle geçerli.</p>
    <p class="small"><b>Neden onayda:</b> ${esc(d.onayNedenleri.join("; "))}. <b>Tutar:</b> ${tutar}.</p>
    ${o.butceAsimi ? `<p class="small sa-oi-uyari" id="sp-butce-asimi"><b>${esc(o.butceAsimi)}</b></p>` : ""}
    <div class="tw"><table class="itbl rt"><caption class="sr-only">Bekleyen değişiklikler</caption><thead><tr><th>Kalem</th><th>Alan</th><th>Önce → sonra</th><th>Onay</th></tr></thead><tbody>${satirlar}</tbody></table></div>
    <p class="small"><b>Gerekçe:</b> ${esc(o.gerekce)}${d.teyitKisi ? `. <b>Tedarikçi teyidi:</b> ${esc(d.teyitKisi)}${d.teyitTarihi ? `, ${fmtDate(d.teyitTarihi)}` : ""}` : ""}</p>
    ${eylem}</div>`;
}

