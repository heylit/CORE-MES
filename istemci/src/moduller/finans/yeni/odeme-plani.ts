import { yuvarla, firmaEtiketi, sayi, tlKuru, type Belge, type HazirVeri } from './donustur.ts';
import type { AkisDegerleri, AkisHatalari } from './akislar.ts';
import { kurusluMetin } from './bicim.ts';
import type { FinansMotoru, Islem } from './motor.ts';
import { kurHatasi, tutarHatasi, tutarSayisi } from './sayi-alani.ts';

// Tahsilat, ödeme, çek ve senet: tutarın faturalara dağıtımı. Gövde, özet ve formdaki cümle aynı plandan yazılır:
// ekranda "tamamen kapanacak" yazan fatura kayıtta da kapanır.

export const islemBelgesi = (V: HazirVeri, motor: FinansMotoru, txId: string): Belge | null => {
  const t = motor.durum.tx.find((x) => x.id === txId);
  return t && t._belgeId ? V.belgeById.get(t._belgeId) ?? null : null;
};
// Firmanın açık kalemleri, en yakın vadeden (kapatılacak fatura listesi).
export const acikKalemler = (motor: FinansMotoru, yon: 'gelir' | 'gider', party: string): Islem[] =>
  motor.openItems(yon).filter((t) => t.party === party).sort((a, b) => (a.due < b.due ? -1 : 1));

const kurus = (x: string | number): number => Math.round(Number(x) * 100);
// Belge biriminde kapanan tutarın ödeme birimindeki karşılığı, kuruş. Sunucunun tamsayı hesabıdır (dagitimHesapla): kayan nokta yarım kuruşta
// ayrışır, dağıtım ödemeyi bir kuruş aşar ve kayıt reddedilirdi.
const karsilikKurusu = (belgeTutari: string | number, kur: number): number =>
  Number((BigInt(kurus(belgeTutari)) * BigInt(Math.round(kur * 1e8)) + 50_000_000n) / 100_000_000n);
const acikBelgeler = (belgeler: readonly (Belge | null)[]): Belge[] =>
  belgeler.filter((b, i, a): b is Belge => !!b && sayi(b.kalan) > 0 && a.findIndex((x) => x && x.id === b.id) === i);

export interface DagitimSatiri { belgeId: number; belgeTutari: number; caprazKur?: number }
/** `avans`: hiçbir faturaya gitmeyen tutar. `kurlu`: tutarın ulaştığı, ödemeden farklı para birimleri (çapraz kur ister). */
export interface Dagitim { satirlar: DagitimSatiri[]; avans: number; kurlu: string[] }

// Ödemenin belgelere dağıtımı (sunucu satırları): kuruş tamsayısıyla, en eski vadeden. Kur yazılmadıysa farklı para birimindeki belgede durur.
export function dagit(belgeler: readonly Belge[], tutar: number, odemePb: string, caprazKur: number): Dagitim {
  const satirlar: DagitimSatiri[] = [], kurlu = new Set<string>();
  let kalan = kurus(tutar);
  for (const b of [...belgeler].sort((x, y) => (x.vade < y.vade ? -1 : x.vade > y.vade ? 1 : x.id - y.id))) {
    if (kalan <= 0) break;
    const ayni = b.paraBirimi === odemePb;
    if (!ayni && !(caprazKur > 0)) { kurlu.add(b.paraBirimi); break; }
    const ihtiyac = ayni ? kurus(b.kalan) : karsilikKurusu(b.kalan, caprazKur);
    const odenen = Math.min(kalan, ihtiyac);
    // Karşılığı tam ödenen belge bütünüyle kapanır: geri bölüp aşağı yuvarlamak bir kuruşunu açık bırakır.
    const belgeTutari = odenen === ihtiyac ? sayi(b.kalan) : ayni ? odenen / 100 : Math.floor(odenen / caprazKur) / 100;
    // Karşılığı bir kuruş etmeyen kalan yazılmaz (sunucu sıfır ödemeyi reddeder); yuvarlamadan artan kuruşlar ikinci birime ulaşmış sayılmaz.
    if (ihtiyac <= 0 || belgeTutari <= 0) continue;
    if (!ayni) kurlu.add(b.paraBirimi);
    satirlar.push({ belgeId: b.id, belgeTutari, ...(ayni ? {} : { caprazKur }) });
    kalan -= ayni ? odenen : karsilikKurusu(belgeTutari, caprazKur);
  }
  return { satirlar, avans: Math.max(0, kalan) / 100, kurlu: [...kurlu] };
}

export const firmaninAcikBelgeleri = (V: HazirVeri, yon: 'gelir' | 'gider', party: string): Belge[] =>
  acikBelgeler(V.belgeler.filter((b) => b.yon === yon && b.durum === 'acik' && firmaEtiketi(V, b.firmaId) === party));

/** `faturalardan`: tutar yazılmadı, seçilen faturaların toplamıdır. `secimsiz`: fatura işaretlenmedi, tutar en eski vadeden dağıtılır. `kur`: ödeme biriminin TL kuru; bilinmiyorsa null. */
export interface OdemePlani extends Dagitim { cekli: boolean; pb: string; kur: number | null; tutar: number; faturalardan: boolean; secimsiz: boolean }

export function odemePlani(yon: 'gelir' | 'gider', d: AkisDegerleri, V: HazirVeri, motor: FinansMotoru): OdemePlani {
  const cekli = d.method !== 'banka', hesap = V.hesapById.get(Number(d.hesap));
  const pb = cekli ? d.pb || 'TRY' : hesap?.paraBirimi ?? 'TRY';
  const kur = pb === 'TRY' ? 1 : cekli ? tutarSayisi(d.pbKur) || null : tlKuru(V, pb);
  const capraz = tutarSayisi(d.capraz), secili = acikBelgeler(d.secili.map((i) => islemBelgesi(V, motor, i)));
  const belgeler = d.secili.length > 0 ? secili : firmaninAcikBelgeleri(V, yon, d.party.trim());
  const ortak = { cekli, pb, kur, faturalardan: d.amount.trim() === '', secimsiz: d.secili.length === 0 };
  if (!ortak.faturalardan) {
    const tutar = tutarHatasi(d.amount) === null ? yuvarla(tutarSayisi(d.amount)) : 0;
    return { ...ortak, tutar, ...dagit(belgeler, tutar, pb, capraz) };
  }
  // Tutar faturalardan toplanırken kur eksikse toplam bilinmez: yalnız aynı birimdekiler toplanıp gönderilmez.
  const kurlu = [...new Set(secili.map((b) => b.paraBirimi).filter((x) => x !== pb))];
  if (kurlu.length > 0 && !(capraz > 0)) return { ...ortak, tutar: 0, satirlar: [], avans: 0, kurlu };
  const tutar = secili.reduce((t, b) => t + (b.paraBirimi === pb ? kurus(b.kalan) : karsilikKurusu(b.kalan, capraz)), 0) / 100;
  return { ...ortak, tutar, ...dagit(secili, tutar, pb, capraz) };
}

/** Tahsilat, ödeme ve çek formunun firma dışındaki eksikleri. */
export function odemeHatalari(p: OdemePlani, d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const kurEksik = p.kurlu.length > 0 ? kurHatasi(d.capraz) : null, cekKuru = p.cekli && p.pb !== 'TRY' ? kurHatasi(d.pbKur) : null;
  const tutar = !p.faturalardan ? tutarHatasi(d.amount)
    : p.tutar > 0 || p.kurlu.length > 0 ? null
    : d.secili.length > 0 ? 'Seçtiğiniz faturalar kapanmış. Tutarı yazın ya da başka fatura işaretleyin.' : 'Tutarı yazın ya da kapatılan faturaları işaretleyin.';
  return {
    ...(tutar === null ? {} : { amount: tutar }),
    ...(p.cekli || V.hesapById.has(Number(d.hesap)) ? {} : { hesap: 'Hesap seçin.' }),
    ...(!p.cekli && p.kur === null ? { hesap: `${p.pb} için kur yok: Ayarlar > Kurlar'dan bugünün kurunu girin.` } : {}),
    ...(cekKuru === null ? {} : { pbKur: cekKuru }),
    ...(p.kurlu.length > 1 ? { capraz: `${p.kurlu.join(' ve ')} faturaları tek kurla kapatılamaz. Faturaları işaretleyin, her para birimi için ayrı kayıt girin.` }
      : kurEksik === null ? {} : { capraz: d.capraz.trim() === '' ? `Çapraz kuru yazın: 1 ${p.kurlu[0]!} kaç ${p.pb}?` : kurEksik }),
    ...(d.date ? {} : { date: 'Tarihi yazın.' }),
  };
}

/** Dağıtımın okunuşu: kaç fatura tamamen, hangisi ne kadar açık kalarak kısmen kapanır. */
export function dagitimMetni(p: Dagitim, V: HazirVeri): { tam: string | null; kismi: string | null } {
  const acik = p.satirlar.map((s) => { const b = V.belgeById.get(s.belgeId)!; return { pb: b.paraBirimi, acik: (kurus(b.kalan) - kurus(s.belgeTutari)) / 100 }; });
  const kismi = acik.filter((x) => x.acik > 0), tam = acik.length - kismi.length;
  return {
    tam: tam > 0 ? `${String(tam)} fatura tamamen` : null,
    kismi: kismi.length > 0 ? `${String(kismi.length)} fatura kısmen (kalan ${kismi.map((x) => kurusluMetin(x.acik, x.pb)).join(', ')})` : null,
  };
}

// Tahsilat/ödeme formunun özet cümlesi: parçalar yalnız varsa, virgülle.
export function planOzeti(p: OdemePlani, V: HazirVeri): string {
  const { tam, kismi } = dagitimMetni(p, V);
  const parcalar = [
    tam && `${tam} kapanacak`,
    kismi && kismi.replace(' kısmen ', ' kısmen kapanacak '),
    p.avans > 0 ? `${kurusluMetin(p.avans, p.pb)} hiçbir faturayla eşleşmedi, avans olarak kaydedilecek` : null,
  ].filter((x) => x !== null);
  return `Toplam ${kurusluMetin(p.tutar, p.pb)}${p.secimsiz && p.satirlar.length > 0 ? ', en eski vadeden' : ''}${parcalar.length > 0 ? `: ${parcalar.join(', ')}` : ''}.`;
}
