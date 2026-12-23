import { gidisFazlasiAciklamasi, gidisFazlasiMetni } from "#paylasilan/fazla-miktari.ts";
import type { SiparisFasonu } from "#paylasilan/sozlesme/satin-alma.ts";
import { tarihSaatMetni } from "../../../ortak/veri/zaman-metni.ts";
import { esc, fmtDate, numIn } from "./util.ts";

// 4708: siparişin "Fason gidiş ve dönüş" sekmesi: özet, zaman sırasıyla her hareket ve firmada kalan. Yalnız okunur; gidiş Üretim
// Emirleri'nin, dönüş Stok'un kaydıdır. Gidiş ile dönüş eşlenmez: hangi dönüşün hangi gidişten olduğu kayıtta yoktur.
type Hareket = SiparisFasonu["hareketler"][number];
const YON: Record<Hareket["yon"], string> = { gidis: "Gidiş", "gidis-duzeltme": "Gidiş düzeltmesi", donus: "Dönüş", aktarim: "Sonraki firmaya" };
export const fasonAdimMetni = (a: SiparisFasonu["adimlar"][number]): string =>
  [a.emirNo ?? `İş emri ${String(a.isEmriId)}`, [a.opNo === null ? "" : `OP ${String(a.opNo)}`, a.ad ?? ""].filter(Boolean).join(" ")].filter(Boolean).join(" · ");

const kutu = (ad: string, deger: string): string => `<div><dt class="k">${ad}</dt><dd class="v">${deger}</dd></div>`;
const adet = (ad: string, n: number | null): string => `<td class="r num" data-l="${ad}"${n === null ? " data-bos" : ""}>${n === null ? "–" : numIn(n)}</td>`;
const metin = (ad: string, m: string | null, sinif = ""): string => `<td${sinif ? ` class="${sinif}"` : ""} data-l="${ad}"${m ? "" : " data-bos"}>${m ? esc(m) : "–"}</td>`;

function notlar(f: SiparisFasonu): string[] {
  const ortak = f.adimlar.filter((a) => a.siparisSayisi > 1);
  return [
    // Fabrikaya dönen adımda teslim yeri yazılmaz: siparişin kendi teslim yeri sayfanın üstündedir, ikinci bir adla yinelenmez.
    ...f.adimlar.flatMap((a) => {
      const bilgi = [a.teslimYeri === null ? "" : `Teslim yeri: ${a.teslimYeri}`, a.kaynaktaMuayene ? "Kaynağında muayene var" : ""].filter(Boolean).join(". ");
      return bilgi === "" ? [] : [`${f.adimlar.length > 1 ? `${fasonAdimMetni(a)}: ` : ""}${bilgi}.`];
    }),
    ...ortak.map((a) => `${fasonAdimMetni(a)} adımının ${String(a.siparisSayisi)} siparişi var; sayılar adımın toplamıdır.`),
    ...(f.donmeyen > 0 ? [`Adım kapandı; ${numIn(f.donmeyen)} adet dönmedi.`] : []),
  ];
}

// 4827: gönderilebilenden fazla giden parça sipariş üretim emrine bakılmadan da görülsün.
const gidisFazlalari = (f: SiparisFasonu): string => f.adimlar.flatMap((a) => (a.gidisFazlasi === undefined ? [] : [
  `<p class="small muted" data-sa-gidis-fazlasi><span class="flag ${a.gidisFazlasi.onay === null ? "warn" : "mute"}">${gidisFazlasiMetni(a.gidisFazlasi)}</span> ${
    esc(`${f.adimlar.length > 1 ? `${fasonAdimMetni(a)}: ` : ""}${gidisFazlasiAciklamasi(a.gidisFazlasi, a.gidisFazlasi.onay === null ? null : tarihSaatMetni(a.gidisFazlasi.onay.zaman))}`)}</p>`])).join("");

export function fasonSekmesiHTML(f: SiparisFasonu): string {
  const cokAdim = f.adimlar.length > 1;
  const ortak = f.adimlar.some((a) => a.siparisSayisi > 1);
  const adimlar = new Map(f.adimlar.map((a) => [a.isEmriId, fasonAdimMetni(a)]));
  const ozet = `<dl class="sa-si-ozet sa-fason-ozet" aria-label="Fason özeti">${f.siparisAdedi === null ? "" : kutu("Sipariş", `${numIn(f.siparisAdedi)} adet`)}${kutu("Giden", numIn(f.giden))}${kutu("Dönen", numIn(f.donen))}${
    kutu("Hurda", numIn(f.hurda))}${kutu("Firmada", numIn(f.firmada))}${f.depoda > 0 ? kutu("Depodan çıkacak", numIn(f.depoda)) : ""}${
    f.siparisAdedi === null || ortak ? "" : kutu("Gönderilecek", numIn(Math.max(0, f.siparisAdedi - f.giden)))}</dl>`;
  const satirlar = f.hareketler.map((h) => `<tr data-sefer="${h.yon}"><td class="num" data-l="Tarih">${fmtDate(h.tarih)}</td>${cokAdim ? metin("Adım", adimlar.get(h.isEmriId) ?? null) : ""}<td data-l="Yön"><b>${YON[h.yon]}</b>${
    h.depoda > 0 ? ` <span class="flag warn">${numIn(h.depoda)} adet depodan çıkmadı</span>` : ""}${h.gerekce ? `<span class="xs muted"> ${esc(h.gerekce)}</span>` : ""}</td>${adet("Giden", h.giden)}${adet("Dönen", h.donen)}${
    adet("Hurda", h.hurda)}${adet("Firmada kalan", h.firmadaKalan)}${metin("Belge", h.belgeNo, "num")}${metin("Kişi", h.kisiAdi)}</tr>`).join("");
  const tablo = f.hareketler.length === 0 ? '<p class="small muted">Henüz gidiş yok. Parça fasona gönderilince burada görünür.</p>'
    : `<div class="tw"><table class="rt sa-fason-sefer" data-sa-fason-sefer><thead><tr><th>Tarih</th>${cokAdim ? "<th>Adım</th>" : ""}<th>Yön</th><th class="r">Giden</th><th class="r">Dönen</th><th class="r">Hurda</th><th class="r">Firmada kalan</th><th>Belge</th><th>Kişi</th></tr></thead><tbody>${satirlar}</tbody></table></div>`;
  return `${notlar(f).map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}${gidisFazlalari(f)}${ozet}${tablo}<p class="xs muted">Dönüş mal kabulden yazılır; burada yalnız okunur.</p>`;
}
