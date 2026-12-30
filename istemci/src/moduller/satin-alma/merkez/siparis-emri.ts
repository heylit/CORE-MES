/**
 * 4418 D6: Satınalma Sipariş Emri (eski form düzeni; KURGU bölüm 6). Fiyatlı belgedir, yalnız fiyat görene açılır (3401-1 a).
 * Onaylandı satırında sipariş numarası yoktur: künyede "verilince yazılır" durur, sipariş verilince numarayla yeniden üretilir.
 * Hesap eski formdaki gibi: birim fiyat iskonto düşülmüş nettir; tutar = yuvarla(net x miktar, 2); KDV ara toplamdan bir kez
 * hesaplanır (5257), finansla aynıdır.
 * Para birimi siparişinkidir, TL'ye çevrilmez. Değeri olmayan alan boş hücredir; sıfır ya da tarih uydurulmaz.
 */
import { kalemKosulSatirlari, odemeMetni } from "#paylasilan/teklif-kosulu.ts";
import { belgeMasrafi, eksikBelgeUyarisi, kalemSartnameSatirlari, siparisEmriBasligi, siparisEmriToplami } from "#paylasilan/satin-alma-belgeleri.ts";
import type { KalemSartnamesi, TeklifIstekFormuIcerigi } from "#paylasilan/sozlesme/satin-alma.ts";
import { kalemVadeleri, siparisKalemFiyati, type OrderInfo } from "./calc.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { altBilgi, bilgi, kunye, kutu, paraAdi, sartnameAyrintilari, satirlar, tutarMetni, ustBant, yuvarla2, type BelgeBandi } from "./belge-parcalari.ts";
import { teklifMetniSatirlari } from "./kalem-bagi.ts";
import { esc, parseNum } from "./util.ts";

export type SiparisEmriAyari = BelgeBandi & { teslimYeri: string; kdvOrani: string; sartname: string; genelSartlar: string[] };
export const BOS_SIPARIS_EMRI_AYARI: SiparisEmriAyari = { dokNo: "", revTarihi: "", revNo: "", gizlilik: "", uyari: "", teslimYeri: "", kdvOrani: "", sartname: "", genelSartlar: [] };
export const siparisEmriAyari = (i: TeklifIstekFormuIcerigi | null | undefined): SiparisEmriAyari => ({ ...BOS_SIPARIS_EMRI_AYARI, ...(i?.siparisEmri ?? {}) });

export interface SiparisEmriKalemi {
  ad: string; kod: string; ek: string[]; miktar: number | null; birim: string;
  sartnameler?: KalemSartnamesi[];
  /** İskonto düşülmüş net birim fiyat (sipariş para biriminde); fiyatı olmayan kalemde null. */
  net: number | null;
  /** YYYY-MM-DD; bilinmiyorsa boş. */
  teslim: string;
}
export interface SiparisEmriGirdisi {
  siparisNo: string | null; siparisTarihi: string; rfqNo: string | null; talepNo: string;
  /** `adres`: siparişte seçilen kayıtlı adres; seçilmediyse boş (satır basılmaz). */
  tedarikci: { ad: string; kod: string; adres?: string; eposta: string };
  veren: { kurum: string; birim: string; hazirlayan: string; eposta: string };
  odeme: string; paraBirimi: string; teslimYeri: string; not: string;
  kalemler: SiparisEmriKalemi[];
  /** Fiyata dahil değilse nakliye (sipariş para biriminde); yoksa null. */
  nakliye: number | null;
  /** Tedarikçiye ödenen masraf; yoksa ya da kime ödendiği bilinmiyorsa null (belgeye yazılmaz). */
  digerMasraf: number | null;
  /** Yüzde; bilinmiyorsa null (KDV hücreleri boş kalır). */
  kdvOrani: number | null;
  /** Son onaylayan; onay adımı kapalıyken (onaysız sipariş) null. zaman ms. */
  onaylayan: { ad: string; zaman: number } | null;
  /** 4763: Logo'dan eksik gelen belgede neyin eksik olduğu; doluysa kâğıt "EKSİK BELGE" ibaresi taşır. */
  eksik?: string | null;
  /** Kalem termini bilinmeyen belgede "Teslim tarihi" satırı; verilmezse tarihler tabloda yazar. */
  teslimTarihi?: string;
}

const tarih = (g: string) => (g ? `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}` : "");
const birimFiyatMetni = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const sayi = (n: number | null) => (n === null ? "" : tutarMetni(n));
const miktarMetni = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const oranMetni = (n: number | null) => (n === null ? "" : miktarMetni.format(n));
function onayZamani(ms: number): [string, string] {
  const p = Object.fromEntries(new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return [`${p.day ?? ""}.${p.month ?? ""}.${p.year ?? ""}`, `${p.hour ?? ""}:${p.minute ?? ""}`];
}

/** Belgenin kâğıdı (kök sınıf doc doc-istek doc-ekf: ölçekleme ve baskı sıfırlaması buna bakar). */
export function siparisEmriHTML(g: SiparisEmriGirdisi, a: SiparisEmriAyari, logo: string | null): string {
  const t = siparisEmriToplami(g);
  const para = paraAdi(g.paraBirimi);
  const kalemler = g.kalemler.map((k, i) => {
    const s = t.satirlar[i]!;
    return `<tr><td class="c">${String(i + 1)}</td><td><b>${esc(k.ad)}</b>${k.kod ? `<div class="ekf-kod">${esc(k.kod)}</div>` : ""}${[...k.ek, ...kalemSartnameSatirlari(k.sartnameler)].map((x) => `<div class="ekf-ek">${esc(x)}</div>`).join("")}</td>`
      + `<td class="r">${k.miktar === null ? "" : miktarMetni.format(k.miktar)}</td><td class="c">${esc(k.birim.toLocaleUpperCase("tr-TR"))}</td>`
      + `<td class="r">${k.net === null ? "" : birimFiyatMetni.format(k.net)}</td><td class="c">${oranMetni(g.kdvOrani)}</td><td class="r"><b>${sayi(s.tutar)}</b></td><td class="c ekf-tes">${tarih(k.teslim)}</td></tr>`;
  }).join("");
  const toplamSatiri = (ad: string, n: number | null, sinif = "") => `<tr${sinif ? ` class="${sinif}"` : ""}><td colspan="6" class="r">${esc(ad)}</td><td class="ekf-deger">${sayi(n)}</td><td class="c">${esc(para)}</td></tr>`;
  const nakliye = g.nakliye === null ? "" : toplamSatiri("Nakliye", yuvarla2(g.nakliye));
  const digerMasraf = g.digerMasraf === null ? "" : toplamSatiri("Diğer masraf", yuvarla2(g.digerMasraf));
  const on = g.onaylayan;
  const [onTarih, onSaat] = on ? onayZamani(on.zaman) : ["", ""];
  const sartlar = `${a.sartname ? `<div>${esc(a.sartname)}</div>` : ""}${a.genelSartlar.length ? `<ul class="ekf-sart">${a.genelSartlar.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
  return `<div class="doc doc-istek doc-ekf doc-siparis-emri">
    ${ustBant(siparisEmriBasligi(g.eksik), a, logo)}
    ${kunye([["Sipariş no", g.siparisNo || "verilince yazılır"], ["Sipariş tarihi", tarih(g.siparisTarihi)], ["Teklif talep no", g.rfqNo ?? g.talepNo]])}
    ${g.eksik ? `<p class="ekf-giris"><b>${esc(eksikBelgeUyarisi(g.eksik))}</b></p>` : ""}
    <div class="ekf-iki">${kutu("Tedarikçi", satirlar(g.tedarikci.ad, [g.tedarikci.kod ? `Cari kodu: ${g.tedarikci.kod}` : "", g.tedarikci.adres ?? "", g.tedarikci.eposta ? `E-posta: ${g.tedarikci.eposta}` : ""]))}
      ${kutu("Siparişi veren", satirlar(g.veren.kurum, [[g.veren.birim, g.veren.hazirlayan].filter(Boolean).join(" · "), g.veren.eposta ? `E-posta: ${g.veren.eposta}` : ""]))}</div>
    <div class="ekf-iki">${kutu("Ödeme ve fiyat", bilgi([["Ödeme planı", g.odeme], ["Para birimi", para]]))}
      ${kutu("Teslimat", bilgi([["Teslim yeri", g.teslimYeri], ["Teslim tarihi", g.teslimTarihi ?? "Kalem bazında, tabloda belirtilmiştir"]]))}</div>
    <p class="ekf-giris">Aşağıda belirtilen malzeme ve hizmetlerin, yazılı fiyat, miktar ve teslim tarihlerine uygun olarak teslim edilmesini rica ederiz.</p>
    <table class="ekf-kalem ekf-sip">
      <thead><tr><th class="c">No</th><th>Malzeme / hizmet tanımı ve kodu</th><th class="r">Miktar</th><th class="c">Birim</th><th class="r">Birim fiyat</th><th class="c">KDV %</th><th class="r">Tutar</th><th class="c">Teslim tarihi</th></tr></thead>
      <tbody>${kalemler}</tbody>
      <tfoot>${nakliye}${digerMasraf}${toplamSatiri("Ara toplam", t.ara)}${toplamSatiri("KDV", t.kdv)}${toplamSatiri("Genel toplam", t.genel, "ekf-gt")}</tfoot></table>${sartnameAyrintilari(g.kalemler)}
    <div class="ekf-iki">${kutu("Sipariş notu", `<div class="ekf-not">${esc(g.not)}</div>`)}${kutu("Genel şartlar", sartlar)}</div>
    <div class="ekf-uc">${kutu("Hazırlayan", `<div class="ekf-kim">${satirlar(g.veren.hazirlayan, [])}<div class="ekf-silik">${esc(g.veren.birim)}</div></div><div class="ekf-imza">İmza</div>`)}
      ${kutu("Onaylayan", `<div class="ekf-kim">${on ? `${satirlar(on.ad, [])}<div class="ekf-zaman"><span>Tarih</span> ${esc(onTarih)}</div><div class="ekf-zaman"><span>Saat</span> ${esc(onSaat)}</div>` : "<div>—</div>"}</div><div class="ekf-imza">İmza</div>`)}
      ${kutu("Tedarikçi teyidi", '<div class="ekf-kim"><div class="ekf-b">&nbsp;</div><div class="ekf-silik">Ad Soyad / Tarih · 7 gün içinde</div></div><div class="ekf-imza">Kaşe / İmza</div>')}</div>
    ${altBilgi(a)}
  </div>`;
}

export interface SiparisEmriKaynagi {
  tedarikci: { ad: string; eposta: string; kod?: string };
  kurum: { unvan: string; eposta: string };
  ayar: SiparisEmriAyari;
}
/**
 * Talep ve siparişten belge girdisi. Teslim tarihi: satırın kendi termini, yoksa siparişin beklenen teslimi, yoksa kalemin istenen
 * teslimi ya da talebin ihtiyaç tarihi. KDV: siparişte seçilen oran, yoksa finansın sipariş
 * günündeki genel oranı, o da yoksa şablondaki oran. Teslim yeri: siparişin, yoksa şablonun.
 */
export function siparisEmriGirdisi(r: PurchaseRequest, o: OrderInfo, beklenen: string, k: SiparisEmriKaynagi): SiparisEmriGirdisi {
  const a = r.award;
  const baslik = a?.mode === "split" ? a.orders?.[o.qid] : a;
  const isk = (parseNum(o.q.discountPct) ?? 0) / 100;
  const satirlar = (a?.lines ?? []).filter((l) => l.quoteId === o.qid);
  // Sipariş metniyle aynı (poText): nakliye fiyata dahil değilse yazılır.
  const masraf = o.q.deliveryIncluded ? 0 : parseNum(o.q.shipping) ?? 0;
  const digerMasraf = belgeMasrafi(parseNum(o.q.otherCost), o.q.thirdPartyCost);
  // Vade ve teslimat türü sunucunun PDF'iyle aynı yazılır (belge-pdf.ts siparisEmriGirdisi).
  const vadeGun = parseNum(o.q.payDays) ?? 0, vadeler = kalemVadeleri(o.q, o.items.map((it) => it.id)), masrafVar = masraf > 0 || digerMasraf !== null;
  const vadeFarkli = vadeler.length > 1 || (masrafVar && vadeler[0] !== vadeGun);
  const kosul = (id: string) => ({ vadeGun: o.q.lineTerms?.[id]?.pay, teslimSekli: o.q.lineTerms?.[id]?.term });
  const kalemler = o.items.map((it): SiparisEmriKalemi => {
    const satir = satirlar.find((l) => l.itemId === it.id);
    const { miktar, fiyat } = siparisKalemFiyati(r, o, it);
    // Alternatifle verilen siparişte tedarikçiden istenen, alternatif karttır.
    const kod = [satir?.ikame?.kod || it.malzeme?.kod || it.malzeme?.kart?.com.kod || "", it.malzeme?.olcu ?? "", it.spec].filter(Boolean).join(" · ");
    return {
      ad: it.name, kod, ek: [...teklifMetniSatirlari(it, satir?.parcaRevizyonu ?? null), ...kalemKosulSatirlari({ vadeGun }, kosul(it.id), vadeFarkli)], miktar, birim: it.unit,
      ...(it.sartnameler ? { sartnameler: it.sartnameler } : {}),
      net: fiyat === null ? null : fiyat * (1 - isk),
      teslim: satir?.expectedDate || beklenen || it.istenenTermin || r.needDate || "",
    };
  });
  const kdvMetni = r.siparisGecmisi?.[o.qid]?.kdvOrani ?? r.siparisGecmisi?.[o.qid]?.genelKdvOrani ?? k.ayar.kdvOrani;
  const kdv = kdvMetni ? parseNum(kdvMetni.replace(",", ".")) : null;
  const son = (a?.approvals ?? []).slice(-1)[0];
  return {
    siparisNo: o.orderNo || null, siparisTarihi: o.orderDate, rfqNo: r.rfqNo ?? null, talepNo: r.no,
    tedarikci: { ad: k.tedarikci.ad, kod: k.tedarikci.kod ?? "", adres: baslik?.tedarikciAdresi ?? "", eposta: k.tedarikci.eposta },
    veren: { kurum: k.kurum.unvan, birim: "Satın Alma", hazirlayan: a?.by ?? "", eposta: k.kurum.eposta },
    odeme: odemeMetni(parseNum(o.q.advancePct) ?? 0, vadeGun, vadeler, masrafVar), paraBirimi: o.q.currency, teslimYeri: baslik?.teslimYeri || k.ayar.teslimYeri, not: baslik?.tedarikciNotu ?? "",
    kalemler, nakliye: masraf > 0 ? masraf : null, digerMasraf, kdvOrani: kdv,
    onaylayan: son?.decision === "approved" ? { ad: son.name || son.by, zaman: son.at } : null,
  };
}
