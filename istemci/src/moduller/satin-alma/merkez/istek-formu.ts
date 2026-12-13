/**
 * tedarikçiye giden teklif isteme formu (yazdırılır, PDF olarak kaydedilir; 4418 D5: eski Teklif Talep Formu düzeni). Şablon Sistem Ayarları > Formlar'dadır;
 * pencerede basmadan önce değiştirilir, değişiklik saklanmaz. Değeri olmayan alanın geçtiği satır basılmaz (veri uydurulmaz).
 */
import type { TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { PurchaseRequest, RequestItem, Supplier } from "./tipler.ts";
import { islenenMalzemeBlogu, teklifMetniSatirlari } from "./kalem-bagi.ts";
import { altBilgi, bilgi, kunye, kutu, satirlar, ustBant } from "./belge-parcalari.ts";
import { esc, fmtDate, numIn, parseNum } from "./util.ts";
import { TEKLIF_FORMU_ENAZ_SATIR } from "#paylasilan/satin-alma-belgeleri.ts";

export type IstekAlani = "TEDARIKCI" | "YETKILI" | "TALEP_NO" | "KONU" | "IHTIYAC" | "SON_TARIH" | "FIRMA";
export type IstekDegerleri = Partial<Record<IstekAlani, string>>;
type Kurum = TeklifIstekFormuCevabi["kurum"];

const ALAN_ADLARI: ReadonlySet<string> = new Set<IstekAlani>(["TEDARIKCI", "YETKILI", "TALEP_NO", "KONU", "IHTIYAC", "SON_TARIH", "FIRMA"]);
/** Yer tutucuları doldurur; değeri boş alanın geçtiği satır düşer. Tanınmayan yer tutucu olduğu gibi kalır (yazım hatası görünsün). */
export function istekMetniDoldur(metin: string, d: IstekDegerleri): string {
  return metin.split("\n").flatMap((satir) => {
    let eksik = false;
    const dolu = satir.replace(/\{([A-Z_]+)\}/g, (tam, ad: string) => {
      if (!ALAN_ADLARI.has(ad)) return tam;
      const v = (d[ad as IstekAlani] ?? "").trim();
      if (v === "") eksik = true;
      return v;
    });
    return eksik ? [] : [dolu];
  }).join("\n");
}

export function istekDegerleri(r: PurchaseRequest, s: Supplier | undefined, sonTarih: string, firma: string): IstekDegerleri {
  return {
    TEDARIKCI: s?.name ?? "", YETKILI: s?.contact || (s ? `${s.name} yetkilisi` : ""), TALEP_NO: r.no, KONU: r.title,
    IHTIYAC: r.needDate ? fmtDate(r.needDate) : "", SON_TARIH: sonTarih ? fmtDate(sonTarih) : "", FIRMA: firma,
  };
}

const metin = (m: string) => m.split("\n").map((x) => esc(x)).join("<br>");

// 3593 (KURGU 3.5, Risk S9): kalem altında malzeme özellikleri ve talep edenin kabul ettiği alternatif kartları; fiyat, firma ve kişi yok.
// Şartlı kart talep edenin onayı gerektirdiği için varsayılan yazılmaz.
export interface AlternatifYazimi { yaz: boolean; sartli: boolean }
export const VARSAYILAN_ALTERNATIF_YAZIMI: AlternatifYazimi = { yaz: true, sartli: false };
const TUR_ADI = { tam: "tam", ust: "üst", sartli: "şartlı" } as const;
export function malzemeOzelligiMetni(it: Pick<RequestItem, "malzeme">): string {
  const m = it.malzeme;
  if (!m) return "";
  const ana = [m.kalite, m.durum, m.islem ? `işlem ${m.islem}` : null, m.olcu].filter((x): x is string => !!x);
  const adlar = new Set(["kalite", "durum", "işlem", "islem", "ölçü", "olcu"]);
  return [...ana, ...m.ayrinti.filter((x) => !adlar.has(x.ad.toLocaleLowerCase("tr-TR"))).map((x) => `${x.ad}: ${x.deger}`)].join(" · ");
}
export function yazilanAlternatifler(it: Pick<RequestItem, "alternatifler">, a: AlternatifYazimi): NonNullable<RequestItem["alternatifler"]> {
  return a.yaz ? (it.alternatifler ?? []).filter((x) => a.sartli || x.tur !== "sartli") : [];
}
function kalemMalzemesi(it: RequestItem, a: AlternatifYazimi): string {
  if (!it.malzeme && !it.alternatifler?.length) return "";
  const oz = malzemeOzelligiMetni(it);
  const ak = yazilanAlternatifler(it, a);
  const akMetni = !a.yaz ? "Yazılmıyor." : ak.length === 0 ? "Yok; yalnız bu malzeme." : "";
  return `<dl class="doc-kalem-oz">${oz ? `<dt>Malzeme özellikleri</dt><dd>${esc(oz)}</dd>` : ""}<dt>Kabul edilen alternatifler</dt><dd>${akMetni ? esc(akMetni) : ak.map((x) => `<span class="doc-ak">${esc(`${x.ad} · ${TUR_ADI[x.tur]} · ${x.ozet}`)}</span>`).join("")}${ak.length ? '<small class="doc-ak-not">Alternatif teklif ederseniz teklifte gerçek değeri yazın.</small>' : ""}</dd></dl>`;
}
const ALTERNATIF_DIPNOTU = "Ø: çap, boy: uzunluk, ölçüler mm. \"Birebir\": ana malzemeyle aynı değer. Aralıklar uçlar dahildir. Alternatif teklifler yukarıdaki sınırlar içinde değerlendirilir; sınır dışı teklif kabul edilmez.";

/** 4418 D5: Teklif Talep Formu'nun bant, alt bilgi ve genel şartlar ayarı; kayıtta yoksa hepsi boş (belgede boş hücre). */
export type TeklifTalebiAyari = NonNullable<TeklifIstekFormuIcerigi["teklifTalebi"]>;
export const BOS_TEKLIF_TALEBI_AYARI: TeklifTalebiAyari = { dokNo: "", revTarihi: "", revNo: "", gizlilik: "", uyari: "", genelSartlar: [] };
export const teklifTalebiAyari = (i: TeklifIstekFormuIcerigi | null | undefined): TeklifTalebiAyari => ({ ...BOS_TEKLIF_TALEBI_AYARI, ...(i?.teklifTalebi ?? {}) });

// Eski formdaki teklif koşulları; tedarikçi doldurur. Şablonun "istenen bilgiler" maddeleri bunların altına eklenir.
const TEKLIF_KOSULLARI = ["Ödeme planı / vade", "Teslim şekli ve yeri", "Teklif geçerlilik tarihi", "Garanti / menşe"] as const;
const PARA_SECENEKLERI = "☐ TL   ☐ USD   ☐ EUR   ☐ Diğer";
const doldur = '<td class="ekf-doldur"></td>';

/**
 * Formun kağıdı (4418 D5, eski form düzeni): üst bant, künye, Tedarikçi ve Teklifi isteyen kutuları, giriş, kalem tablosu (tedarikçinin
 * dolduracağı sütunlar boş), Teklif koşulları ve Genel şartlar, kapanış, Tedarikçi notu ve onayı, imzalar, alt bilgi. Fiyat yoktur.
 */
export function istekFormuHTML(r: PurchaseRequest, s: Supplier | undefined, sonTarih: string, icerik: TeklifIstekFormuIcerigi, kurum: Kurum, firma: string, bugun: string, logo: string | null = null, alternatif: AlternatifYazimi = VARSAYILAN_ALTERNATIF_YAZIMI, isteyen: { ad: string; eposta: string } | null = null): string {
  const d = istekDegerleri(r, s, sonTarih, kurum.unvan || firma);
  const giris = istekMetniDoldur(icerik.giris, d), kapanis = istekMetniDoldur(icerik.kapanis, d), alt = istekMetniDoldur(icerik.alt, d);
  const bant = teklifTalebiAyari(icerik);
  const antet = [kurum.adres, [kurum.telefon, kurum.eposta].filter(Boolean).join(" · "), kurum.vergi].filter(Boolean);
  // İstenen teslim (4441 a madde 7, sunucu PDF'iyle aynı sıra): formda girilen gün, yoksa kalemin kendi termini, yoksa talebin ihtiyaç tarihi; yoksa boş.
  const istenen = (it: RequestItem): string => { const g = it.formTeslim || it.istenenTermin || r.needDate; return g ? fmtDate(g) : ""; };
  const kalemler = (r.items || []).map((it, i) => {
    // 3712: parçası olan kalemde formda da aynı çerçeveli blok (dış alt küme: emir no ve firma yok); parçasız fason adımda yalnız işlem satırı.
    const ek = it.parca ? islenenMalzemeBlogu(it, false) : teklifMetniSatirlari(it).map((t) => `<div class="ekf-ek">${esc(t)}</div>`).join("");
    const miktar = parseNum(it.qty);
    return `<tr><td class="r">${String(i + 1)}</td><td><div class="ekf-b">${esc(it.name)}</div>${it.spec ? `<div class="ekf-kod">${esc(it.spec)}</div>` : ""}${ek}${kalemMalzemesi(it, alternatif)}${it.formAciklama ? `<div class="ekf-ek">${esc(it.formAciklama)}</div>` : ""}</td>`
      + `<td class="r">${miktar === null ? "" : numIn(miktar)}</td><td class="c">${esc(it.unit.toLocaleUpperCase("tr-TR"))}</td><td class="c ekf-tes">${istenen(it)}</td>${doldur.repeat(4)}</tr>`;
  }).join("");
  const imzalar = [icerik.imza1, icerik.imza2].filter((x) => x.trim() !== "");
  const dipnot = (r.items || []).some((it) => yazilanAlternatifler(it, alternatif).length > 0);
  const kosullar: [string, string][] = [["Para birimi", PARA_SECENEKLERI], ...TEKLIF_KOSULLARI.map((k): [string, string] => [k, ""]),
    ...icerik.istenenler.map((x): [string, string] => [istekMetniDoldur(x, d), ""])];
  return `<div class="doc doc-istek doc-ekf">
    ${ustBant(icerik.baslik, bant, logo)}
    ${kunye([["Teklif talep no", r.rfqNo || r.no], ["Tarih", fmtDate(bugun)], ["Son teklif tarihi", sonTarih ? fmtDate(sonTarih) : ""]])}
    <div class="ekf-iki">${kutu("Tedarikçi", s ? satirlar(s.name, [s.cariKodu ? `Cari kodu: ${s.cariKodu}` : "", s.email ? `E-posta: ${s.email}` : ""]) : "")}${kutu("Teklifi isteyen", isteyen?.ad
      ? satirlar(isteyen.ad, ["Satın Alma", isteyen.eposta ? `E-posta: ${isteyen.eposta}` : ""]) : satirlar(kurum.unvan || firma, antet))}</div>
    ${giris ? `<p class="ekf-giris">${metin(giris)}</p>` : ""}
    <table class="ekf-kalem"><colgroup><col class="ekf-k-no"><col class="ekf-k-tanim"><col class="ekf-k-mik"><col class="ekf-k-bir"><col class="ekf-k-tes"><col class="ekf-k-dol"><col class="ekf-k-kdv"><col class="ekf-k-dol"><col class="ekf-k-dol"></colgroup>
      <thead><tr><th class="r">No</th><th>Malzeme / hizmet tanımı ve kodu</th><th class="r">Miktar</th><th class="c">Birim</th><th class="c">İstenen teslim tarihi</th><th class="ekf-doldur">Birim fiyat</th><th class="ekf-doldur">KDV %</th><th class="ekf-doldur">Teklif edilen termin</th><th class="ekf-doldur">Tutar</th></tr></thead>
      <tbody>${kalemler}${`<tr class="ekf-bos"><td>&nbsp;</td>${"<td></td>".repeat(4)}${doldur.repeat(4)}</tr>`.repeat(Math.max(0, TEKLIF_FORMU_ENAZ_SATIR - (r.items || []).length))}</tbody>
      <tfoot><tr><td colspan="8" class="r">Ara toplam</td>${doldur}</tr><tr><td colspan="8" class="r">KDV</td>${doldur}</tr><tr class="ekf-gt"><td colspan="8" class="r">Genel toplam</td>${doldur}</tr></tfoot></table>
    <p class="ekf-ek ekf-silik">Birim fiyat, KDV, teklif edilen termin ve tutar sütunları tedarikçi tarafından doldurulur.</p>
    ${dipnot ? `<p class="doc-note doc-ak-dipnot">${esc(ALTERNATIF_DIPNOTU)}</p>` : ""}
    <div class="ekf-iki">${kutu("Teklif koşulları (tedarikçi doldurur)", bilgi(kosullar))}${kutu("Genel şartlar", bant.genelSartlar.length ? `<ol class="ekf-sart">${bant.genelSartlar.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : "")}</div>
    ${kapanis ? `<p class="ekf-giris">${metin(kapanis)}</p>` : ""}
    <div class="ekf-iki">${kutu("Tedarikçi notu", '<div class="ekf-imza"></div>')}${kutu("Tedarikçi onayı", `${bilgi([["Ad Soyad / Unvan", ""], ["Tarih", ""]])}<div class="ekf-imza">Kaşe / İmza</div>`)}</div>
    ${imzalar.length ? `<div class="ekf-iki">${imzalar.map((t) => kutu(t, '<div class="ekf-imza">İmza / tarih</div>')).join("")}</div>` : ""}
    ${alt ? `<p class="ekf-ek ekf-silik">${metin(alt)}</p>` : ""}
    ${altBilgi(bant)}
  </div>`;
}

/** Antet boşsa kağıdın üstünde (basılmayan) uyarı; firma bilgisi siparişlerin teklif formundadır. */
export const antetBosMu = (k: Kurum): boolean => [k.unvan, k.adres, k.telefon, k.eposta, k.vergi].every((x) => x.trim() === "");

/** Kağıt A4 genişliğinde kalır; kutuya sığması için ölçek (en çok 1). Ölçü yoksa (gizli kutu) 1. */
export function kagidiOlcekle(kutu: HTMLElement): void {
  const kagit = kutu.querySelector<HTMLElement>(".doc-istek");
  if (!kagit) return;
  const ic = kutu.clientWidth - (parseFloat(getComputedStyle(kutu).paddingLeft) || 0) - (parseFloat(getComputedStyle(kutu).paddingRight) || 0);
  const olcek = ic > 0 ? Math.min(1, ic / 794) : 1;
  kutu.style.setProperty("--sa-kagit-olcek", String(Math.round(olcek * 1000) / 1000));
}
