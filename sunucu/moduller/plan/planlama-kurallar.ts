import { saatFarkli, yerFarki } from '#paylasilan/plan-farki.ts';
import type { CanliyaAlOnizlemesiCevabi, PlanAyari } from '#paylasilan/sozlesme/plan.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/zaman.ts';
import type { EmirKaydi } from '../recete-rota/disari.ts';
import { kisiTezgahiCoz } from './girdi/kaynaklar-kurallar.ts';

// Planlama çalışmasının saf kuralları (658 b: planlama ve motoru plan modülündedir; Reçete ve Rota yalnız veri verir).

const nesne = (d: unknown): Record<string, unknown> | null => (typeof d === 'object' && d !== null && !Array.isArray(d) ? (d as Record<string, unknown>) : null);

// Vardiya'nın planlı duruşlarının okunduğu pencerenin sonu (duruşu okunmayan ilk gün, "YYYY-AA-GG") çalışmayla sayfaya gider. Duruşları
// okuyamayan kişinin okumasında (null) çalışmadaki değer kalır: çalışmadaki duruş satırları da en son okuyabilenin okumasındandır.
export function durusOkumaSonuYaz(calisma: unknown, sonu: unknown): unknown {
  const c = nesne(calisma);
  return c !== null && typeof sonu === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sonu) ? { ...c, durusOkumaSonu: sonu } : calisma;
}

// Canlı plan ayarı prototipin `settings` alan adlarıyla.
export function ayarCevir(a: PlanAyari): DurumCevabi['settings'] {
  return { rule: a.kural, dir: a.yon, buffer: a.tamponGun, freezeDays: a.dondurmaGun, peopleLimit: a.personelKisiti, planDrafts: a.taslakEmirler };
}

// Sahibinin `CalisanAdim` biçimi (plan/disari.ts). Sağlam adet emir diliminden, adet adımın adedinden (yoksa emir adedi) eklenir; dilimde olmayan adım (emir okunmadı,
// rotasız emir değil) gelmez.
export interface CalisanAdimKaydi {
  anahtar: string; makineId: number | null; baslangic: string | null; sayimAni: string | null; kalanVerimliDk: number;
  paylar?: readonly { makineId: number | null; kisiId: number | null; sayilan: number }[];
  gecmisCalisma?: { bugun: string; araliklar: { baslangic: string; bitis: string }[] };
}
export function calisanAdimlariCevir(
  adimlar: readonly CalisanAdimKaydi[], emirler: readonly EmirKaydi[], adimAdetleri: NonNullable<DurumCevabi['adimAdetleri']> = {},
): NonNullable<DurumCevabi['calisanAdimlar']> {
  const emre = new Map(emirler.map((e) => [e.emirNo, e]));
  return adimlar.flatMap((a) => {
    const i = a.anahtar.lastIndexOf('|');
    const e = emre.get(a.anahtar.slice(0, i));
    const ie = e?.isEmirleri.find((x) => String(x.opNo) === a.anahtar.slice(i + 1));
    if (e === undefined || ie === undefined) return [];
    return [{
      anahtar: a.anahtar, makineId: a.makineId === null ? null : String(a.makineId), baslangic: a.baslangic, sayimAni: a.sayimAni,
      kalanVerimliDk: a.kalanVerimliDk, saglam: ie.canliAdet ?? 0, adet: adimAdetleri[a.anahtar] ?? e.adet,
      ...(a.gecmisCalisma === undefined ? {} : { gecmisCalisma: a.gecmisCalisma }),
      ...(a.paylar === undefined || a.paylar.length === 0 ? {} : { paylar: a.paylar.map((p) => ({ makineId: p.makineId === null ? null : String(p.makineId), kisiId: p.kisiId === null ? null : String(p.kisiId), sayilan: p.sayilan })) }),
    }];
  });
}


// Planın saat ekseni (motor/engine.betik parseT): başlangıç günü 00:00'dan duvar saatiyle saat; gün sayımı takvim günüdür (UTC aritmetiği,
// yaz saati sayılmaz). An ile eksen arasında çeviri tesisin saat dilimindedir.
const GUN_MS = 86_400_000;
const gunMs = (tarih: string): number => { const [y, a, g] = tarih.split('-').map(Number) as [number, number, number]; return Date.UTC(y, a - 1, g); };
export function planSaati(baslangic: string, an: number | string): number {
  const d = tesisSaati(typeof an === 'number' ? an : Date.parse(an));
  return (gunMs(d.slice(0, 10)) - gunMs(baslangic)) / 3_600_000 + Number(d.slice(11, 13)) + Number(d.slice(14, 16)) / 60;
}
export function planGunu(baslangic: string, gun: number): string {
  return new Date(gunMs(baslangic) + gun * GUN_MS).toISOString().slice(0, 10);
}
// 512 1 a: sunucu motoruna plan taslağının kabul edilmiş ek vardiyası verilir; çalışmanınkinin yerine geçer. Gün çalışmanın ekseninde
// (D.meta.baslangic); motor ekseni kaydırırken ek vardiyayı da kaydırır. Ekseni olmayan çalışma değişmez.
export function taslakEkMesaisi(calisma: unknown, ekMesai: readonly { makineId: number; gun: string; vardiyaId: number; personelId?: number | null }[]): unknown {
  const c = calisma as { D?: { meta?: { baslangic?: unknown } } } | null;
  const baslangic = c?.D?.meta?.baslangic;
  if (typeof baslangic !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(baslangic)) return calisma;
  return { ...c, ekMesai: ekMesai.map((e) => ({ m: String(e.makineId), gun: (gunMs(e.gun) - gunMs(baslangic)) / GUN_MS, vardiya: String(e.vardiyaId), ...(e.personelId == null ? {} : { personel: String(e.personelId) }) })) };
}
export function planAni(baslangic: string, saat: number): string {
  const dk = Math.round(saat * 60); const gun = Math.floor(dk / 1440);
  return new Date(tesisGunBasi(planGunu(baslangic, gun)) + (dk - gun * 1440) * 60_000).toISOString();
}

// Termin, planın saat ekseninde (motor/engine.betik parseT): tarih ya da "tarih saat" duvar saatidir; sayı zaten eksendedir.
export function terminSaati(baslangic: string, termin: unknown): number | null {
  if (typeof termin === 'number') return Number.isFinite(termin) ? termin : null;
  if (typeof termin !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(termin.trim());
  if (!m) return null;
  return (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)) - gunMs(baslangic)) / 3_600_000;
}

// Bitiş tarihi akışı (455/2 a): plan kaydedilirken siparişin son bitişi öncekinden yarım saat ya da daha çok oynadıysa ayrı satır eklenir,
// üstüne yazılmaz. Kural planlama sayfasınınkiyle aynıdır (zx-sevkiyat svKaydet): plan güncel değilse (veri planından sonra değişti) satır
// düşmez, havuzdaki sipariş atlanır, sipariş başına son 50 satır kalır. Sayfa aynı bitişi kendisi eklediyse ikinci satır düşmez. Gönderilen
// değer akışı taşımıyorsa kayıttakinin üstüne eklenir; akış kaybolmaz. Zaman ve kişi sunucudandır.
const BITIS_KAYMASI_SAAT = 0.5;
const BITIS_AKISI_EN_COK = 50;
const PLAN_KAYNAK_ADLARI: Record<string, string> = {
  sifir: 'Sıfırdan kur', iyilestir: 'Mevcut planı iyileştir', onar: 'Canlıya göre onar', oneri: 'Çözücü önerisi', ekip: 'Ekip: motor + HiGHS',
};
export interface BitisSatiri { C: number; t: number; kaynak: string; kim: string; due: number | null }
export function bitisAkisiEkle(yeni: unknown, eski: unknown, kim: string, an: number): unknown {
  const c = nesne(yeni);
  const plan = nesne(c?.['plan']);
  const J = nesne(plan?.['J']);
  const D = nesne(c?.['D']);
  const baslangic = nesne(D?.['meta'])?.['baslangic'];
  const siparisler = D?.['siparisler'];
  if (!c || !plan || !J || plan['dataVer'] !== c['dataVer'] || !Array.isArray(siparisler) || typeof baslangic !== 'string') return yeni;
  const kaynakKodu = typeof plan['kaynak'] === 'string' && plan['kaynak'] !== '' ? plan['kaynak'] : 'plan';
  const kaynak = PLAN_KAYNAK_ADLARI[kaynakKodu] ?? kaynakKodu;
  const onceki = nesne(c['sevkIz']) ?? nesne(nesne(eski)?.['sevkIz']) ?? {};
  const akis: Record<string, unknown> = { ...onceki };
  let degisti = c['sevkIz'] === undefined && Object.keys(onceki).length > 0;
  for (const s of siparisler as unknown[]) {
    const sip = nesne(s);
    const id = sip?.['id'];
    if (!sip || sip['havuz'] || (typeof id !== 'string' && typeof id !== 'number')) continue;
    const bitis = nesne(J[String(id)])?.['C'];
    if (typeof bitis !== 'number' || !Number.isFinite(bitis)) continue;
    const l = Array.isArray(akis[String(id)]) ? (akis[String(id)] as unknown[]) : [];
    const son = nesne(l[l.length - 1])?.['C'];
    if (typeof son === 'number' && Math.abs(son - bitis) < BITIS_KAYMASI_SAAT) continue;
    const satir: BitisSatiri = { C: bitis, t: an, kaynak, kim, due: terminSaati(baslangic, sip['termin']) };
    akis[String(id)] = [...l, satir].slice(-BITIS_AKISI_EN_COK);
    degisti = true;
  }
  return degisti ? { ...c, sevkIz: akis } : yeni;
}

// 499 a, 503 a (sayfanın zz40 soKuyruklari'yla aynı süzgeç): çalışma planının plan modülüne yazılabilecek işleri. Biten iş yazılmaz;
// fason ('@...') sayfada kalır; sunucuda karşılığı olmayan (planlanacak iş emri değil) iş yazılamaz. Kaynak makine kimliği ya da kişi
// tezgâhıdır ('kisi-<id>', motor/emirler.js kisiTezgahi; B-2500-2: insanlı adım da yazılır). dokunulmaz: çalışmada biten ya da fason olan
// anahtarlar (canlıdaki yerleri bu yazmayla değişmez).
export interface CalismaKaynagi { tur: 'makine' | 'kisi'; id: number }
// 4300: kişinin istasyon başına tezgâhı (kisi-<kişi>-<istasyon>) da kişidir; istasyon işin kendisinden okunur.
export const calismaKaynagi = (m: string): CalismaKaynagi | null => {
  const k = kisiTezgahiCoz(m);
  if (k !== null) return { tur: 'kisi', id: k.kisiId };
  const r = /^(\d+)$/.exec(m);
  const id = r ? Number(r[1]) : 0;
  return r && id > 0 ? { tur: 'makine', id } : null;
};
const kaynakKodu = (k: CalismaKaynagi): string => `${k.tur}:${String(k.id)}`;
// 2524 b: parca elle bölünen işin payıdır (1..n, adedi çalışmanın S.elleBol'undan); yoksa iş bütündür.
export interface CalismaIsi { k: string; anahtar: string; kaynak: CalismaKaynagi; S: number; C: number; basladi?: boolean; parca?: { no: number; adet: number; motorBolmesi?: true } }
// 2524 b: çalışmanın elle bölmeleri (S.elleBol, motor girdi.betik): iş kimliği -> paylar (adet, tezgâh). İki ya da daha çok pay elle bölmedir,
// tek pay elle birleştirmedir. Adedi pozitif tamsayı olmayan ya da tezgâhı metin olmayan pay kaydı bütünüyle atlanır.
export type ElleBolme = readonly { adet: number; m: string }[];
export function calismaElleBolmeleri(kayit: unknown): Map<string, ElleBolme> {
  const l = nesne(nesne(kayit)?.['elleBol']);
  const sonuc = new Map<string, ElleBolme>();
  for (const [k, v] of Object.entries(l ?? {})) {
    if (!Array.isArray(v) || v.length === 0) continue;
    const paylar = v.map(nesne);
    if (paylar.every((p) => p !== null && Number.isInteger(p['adet']) && (p['adet'] as number) > 0 && typeof p['m'] === 'string')) {
      sonuc.set(k, paylar.map((p) => ({ adet: p!['adet'] as number, m: p!['m'] as string })));
    }
  }
  return sonuc;
}
// Motorun payı: işin kimliği ve ~n eki (motor engine.betik, ikinci pay ~2).
export const payOf = (id: string): { kok: string; no: number } | null => {
  const r = /^(.+)~(\d+)$/.exec(id);
  return r ? { kok: r[1]!, no: Number(r[2]) } : null;
};
// B-2482-14: pay adetleri motorun kuralıyla (motor engine.betik elleBolCoz) adımın adedine uyar: toplam tutarsa olduğu gibi, tutmazsa orana
// göre (her pay en az 1, kalan sırayla dağıtılır) ve uyarıyla; adım adedi pay sayısından azsa elle bölme uygulanmaz. Toplam adım adedini aşmaz.
export function elleBolmeAdetleri(paylar: readonly number[], adimAdedi: number): { adetler: number[] | null; duzeltildi: boolean } {
  const top = paylar.reduce((t, x) => t + x, 0);
  if (paylar.length < 2 || paylar.some((x) => !(x > 0)) || !Number.isInteger(adimAdedi) || adimAdedi < paylar.length) return { adetler: null, duzeltildi: false };
  if (top === adimAdedi) return { adetler: [...paylar], duzeltildi: false };
  const a = paylar.map((x) => Math.max(1, Math.floor((adimAdedi * x) / top)));
  let k = adimAdedi - a.reduce((t, v) => t + v, 0);
  for (let i = 0; k !== 0 && i < a.length * adimAdedi; i++) {
    const j = i % a.length;
    if (k > 0) { a[j]! += 1; k--; } else if (a[j]! > 1) { a[j]! -= 1; k++; }
  }
  return { adetler: a, duzeltildi: true };
}
export const opMetni = (anahtar: string): string => { const b = anahtar.lastIndexOf('|'); return `${anahtar.slice(0, b)} OP ${anahtar.slice(b + 1)}`; };
// 2524 b, B-2482-13, B-2482-14: işin motorun kurduğu payları (kimlik, kimlik~2, ...) parça olarak yazılır; pay adetleri toplamı her zaman adım
// adedidir. Paylar elle bölmeyle (S.elleBol) aynı sayıda ve aynı tezgâhlardaysa motor elle bölmeyi uygulamıştır: adetler elle bölmeden,
// adım adedine uyarlanarak (elleBolmeAdetleri, motorla aynı kural). Değilse bölme motorundur: adım adedi paylara eşit bölünür (motor engine.betik,
// kalan ilk paylara) ve parça motorBolmesi taşır. Motor elle bölmeyi uygulamadıysa (iş bütün ya da başka paylarla) uyarı yazılır. Adım adedi
// bilinmeyen ya da pay sayısından az olan bölünmüş iş yazılamaz; payı bitmiş ya da fasonda olan bölünmüş işe dokunulmaz.
export function calismaIsleri(
  ops: readonly { id: string; m: string; S: number; C: number; bitti: boolean; basladi?: boolean; ufukDisi?: number; payAdet?: number; elenenPay?: number }[], kimlik: Readonly<Record<string, string>>, planlanacak: ReadonlySet<string>,
  elleBol: ReadonlyMap<string, ElleBolme> = new Map(), adimAdetleri: ReadonlyMap<string, number> = new Map(),
): { yazilacak: CalismaIsi[]; yazilamaz: string[]; dokunulmaz: Set<string>; uyarilar: string[] } {
  const yazilacak: CalismaIsi[] = [];
  const yazilamaz = new Set<string>();
  const dokunulmaz = new Set<string>();
  const uyarilar: string[] = [];
  const isler = new Map<string, { no: number; r: (typeof ops)[number] }[]>();
  for (const r of ops) {
    const pay = payOf(r.id);
    const kok = pay?.kok ?? r.id;
    isler.set(kok, [...(isler.get(kok) ?? []), { no: pay?.no ?? 1, r }]);
  }
  for (const [kok, ham] of isler) {
    const paylar = [...ham].sort((x, y) => x.no - y.no);
    const anahtar = kimlik[kok];
    const elle = elleBol.get(kok);
    const elleli = elle !== undefined && elle.length >= 2;
    // 3681: bölünmüş adımda bir payın bitmesi adımı kapatmaz (öteki paylar sürer, kalan yeniden bölünebilir); yalnız payları bütünüyle biten ya da fasona
    // giden adıma dokunulmaz.
    if (paylar.every(({ r }) => r.bitti) || paylar.some(({ r }) => r.m.startsWith('@'))) { if (anahtar !== undefined) dokunulmaz.add(anahtar); continue; }
    const kaynaklar = paylar.map(({ r }) => calismaKaynagi(r.m));
    if (kaynaklar.some((k) => k === null) || anahtar === undefined || !planlanacak.has(anahtar) || paylar.some((p, n) => p.no !== n + 1)) { yazilamaz.add(anahtar ?? kok); continue; }
    const yaz = (n: number, parca?: CalismaIsi['parca']) => {
      const { r } = paylar[n]!;
      yazilacak.push({ k: kok, anahtar, kaynak: kaynaklar[n]!, S: r.S, C: r.C, ...(r.basladi === true ? { basladi: true } : {}), ...(parca ? { parca } : {}) });
    };
    const adet = adimAdetleri.get(anahtar);
    // 4730: hedefi 0 olan işin bölünecek parçası yoktur; bütün olarak gider, yazım onu nedeniyle plandan çıkarır.
    if (adet === 0) { yaz(0); continue; }
    if (paylar.length === 1) {
      // 3681: kalanı 0'a inen başlamamış payı motor kasten plana almadı (fazla sayım); bu bölmenin uygulanmaması değildir.
      if (elleli && !(paylar[0]!.r.elenenPay !== undefined && paylar[0]!.r.elenenPay > 0)) uyarilar.push(`${opMetni(anahtar)}: motor elle bölmeyi uygulamadı; iş bütün yazıldı.`);
      yaz(0);
      continue;
    }
    if (adet === undefined || !Number.isInteger(adet) || adet < paylar.length) { yazilamaz.add(anahtar); continue; }
    // 3681: başlamış adımda çalışan kaynak 1. pay olur (motor onu öne alır); payla elle bölme tezgâhı üzerinden eşlenir, sırası aynı olmak zorunda değil.
    const kalanElle = elleli ? [...elle] : [];
    const eslesen = paylar.map(({ r }) => { const i = kalanElle.findIndex((x) => x.m === r.m); return i < 0 ? null : kalanElle.splice(i, 1)[0]!; });
    // 3681: motor kalanı 0'a inen başlamamış payı plana almaz (elenenPay); kalan paylar elle bölmenin altkümesidir.
    const elenen = paylar.some(({ r }) => r.elenenPay !== undefined && r.elenenPay > 0);
    const elleUygulandi = elleli && (elle.length === paylar.length || (elenen && elle.length > paylar.length)) && eslesen.every((x) => x !== null);
    if (elleUygulandi) {
      // 3681 (Risk N1): canlıya pay adedi sayılan + kalan olarak gider (fazla sayım payın kalanından düşülmüş); toplam adım adedini tutmuyorsa elle bölmenin orantılı kuralı.
      const payAdetleri = paylar.map(({ r }) => r.payAdet);
      if (payAdetleri.every((a): a is number => a !== undefined && Number.isInteger(a) && a > 0) && payAdetleri.reduce((t, a) => t + a, 0) === adet) {
        paylar.forEach((p, n) => { yaz(n, { no: p.no, adet: payAdetleri[n]! }); });
        continue;
      }
      const top = elle.reduce((t, x) => t + x.adet, 0);
      const e = elleBolmeAdetleri(eslesen.map((x) => x!.adet), adet);
      if (e.adetler === null) { yazilamaz.add(anahtar); continue; }
      if (e.duzeltildi) uyarilar.push(`${opMetni(anahtar)}: adım adedi ${String(adet)}, elle bölmenin toplamı ${String(top)}; paylar orana göre ${e.adetler.join(' + ')} yapıldı.`);
      paylar.forEach((p, n) => { yaz(n, { no: p.no, adet: e.adetler![n]! }); });
      continue;
    }
    if (elleli) uyarilar.push(`${opMetni(anahtar)}: motor elle bölmeyi uygulamadı; kendi bölmesi (${String(paylar.length)} pay) yazıldı.`);
    const N = paylar.length;
    paylar.forEach((p, n) => { yaz(n, { no: p.no, adet: Math.floor(adet / N) + (n < adet % N ? 1 : 0), motorBolmesi: true }); });
  }
  return { yazilacak, yazilamaz: [...yazilamaz], dokunulmaz, uyarilar };
}

// 4730: hedefi 0 olan iş plana yazılmaz (hedefsizMi); canlıda yeri olmaması fark değildir.
export const hedefsizCalismaIsi = (i: Pick<CalismaIsi, 'anahtar'>, adimAdetleri: ReadonlyMap<string, number>): boolean => adimAdetleri.get(i.anahtar) === 0;

// 4737: yazım çalışan adıma dokunmaz (kuyruklariYazIc); çalışmadaki yeri canlıya hiç geçmeyeceği için fark sayılmaz. Tek istisna canlıda da
// bölünmüş olan iştir: başlamamış payları yazımda yer değiştirebilir (3734-2).
export const yazilmazCalisanIs = (i: Pick<CalismaIsi, 'anahtar' | 'parca'>, calisanlar: ReadonlySet<string>, canliParcalar: number): boolean =>
  calisanlar.has(i.anahtar) && !(i.parca !== undefined && canliParcalar > 1);

// 4730: çalışmada yeri olup yazımda yerleşmeyen işler (hedefi 0 olan adım, onu bekleyen bağlı parti) nedeniyle söylenir; ileti uzamasın diye
// ilk YAZILMAYAN_ILETIDE iş adıyla, kalanı sayısıyla.
export const YAZILMAYAN_ILETIDE = 10;
export function yazilmayanUyarilari(l: readonly { emirNo: string; opNo: number; neden: string }[]): string[] {
  const ilk = l.slice(0, YAZILMAYAN_ILETIDE).map((x) => `${x.emirNo} OP ${String(x.opNo)} plana yazılmadı. ${x.neden}`);
  return l.length > YAZILMAYAN_ILETIDE ? [...ilk, `${String(l.length - YAZILMAYAN_ILETIDE)} iş daha plana yazılmadı; nedenleri Veri Sağlığı sayfasının Planlanamayan emirler bölümündedir.`] : ilk;
}

// 4741: ek adım (rework, tamir, ek) reçetede olmadığı için çalışmada hiç yoktur; kaynağı ve süresi yazılmışsa yayın onu da yazar. Çalışmada saati
// yoktur: kuyruktaki yeri Kokpit'in gösterdiği başlangıçtır (4744, yerler), en geç onu ilk bekleyen işin hemen önüdür (sıra yeter, saati sunucu
// motoru kurar). İkisi de yoksa şimdidir.
export interface AcikEkAdim {
  anahtar: string; baslik: string; kaynak: CalismaKaynagi; sureDk: number; yazilir: boolean;
  onculler: readonly string[]; ardillar: readonly string[];
  // Canlıdaki yeri; kilitli: yayın yerini değiştirmez.
  yer: { baslangic: string; bitis: string; kilitli: boolean } | null;
}
export type YazilacakEkAdim = Pick<AcikEkAdim, 'anahtar' | 'kaynak' | 'sureDk' | 'ardillar'>;
const EK_ADIM = 'ek:';
export const ekAdimMi = (k: string): boolean => k.startsWith(EK_ADIM);
// ekler emirdeki sırasıyladır: ardıl ek adımın yeri öncekinden önce bulunur.
export function ekAdimlariKat(yazilacak: readonly CalismaIsi[], ekler: readonly YazilacakEkAdim[], simdiSaat: number, yerler: ReadonlyMap<string, number> = new Map()): CalismaIsi[] {
  const onde = 1e-4;
  const S = new Map<string, number>();
  for (const i of yazilacak) S.set(i.anahtar, Math.min(S.get(i.anahtar) ?? Infinity, i.S));
  const eklenen = [...ekler].reverse().map((e): CalismaIsi => {
    const ilk = Math.min(...e.ardillar.map((a) => S.get(a) ?? Infinity));
    const bas = Math.min(ilk - onde, yerler.get(e.anahtar) ?? (Number.isFinite(ilk) ? Infinity : simdiSaat));
    S.set(e.anahtar, bas);
    return { k: `${EK_ADIM}${e.anahtar}`, anahtar: e.anahtar, kaynak: e.kaynak, S: bas, C: bas + e.sureDk / 60 };
  });
  return [...yazilacak, ...eklenen.reverse()];
}

export type FarkTuru = 'yeni' | 'tezgah' | 'sira' | 'eksik';
// 499 a: çalışma planı ile canlı plan. Saat kıyaslanmaz: canlıya almada saatleri plan modülü kurar (ADR 0018, son söz sunucuda), çalışmanın
// canlıya taşıdığı tezgâh ve tezgâhtaki sıradır. canli: anahtar -> canlıdaki parçalar (bölünmemiş işte tek), kaynağıyla.
// eksik: canlıda var, çalışmada yazılacak değil (dokunulmaz hariç); öteki türler ortak kuralındır (paylasilan/plan-farki.ts).
export function calismaFarki(
  isler: readonly CalismaIsi[], dokunulmaz: ReadonlySet<string>,
  canli: ReadonlyMap<string, readonly { kaynak: CalismaKaynagi; baslangic: string }[]>, kimligi: (anahtar: string) => string | null, baslangic: string,
): { tezgah: number; sira: number; yeni: number; eksik: number; isler: { k: string | null; anahtar: string; tur: FarkTuru }[] } {
  const y = { tezgah: 0, sira: 0, yeni: 0, eksik: 0, isler: [] as { k: string | null; anahtar: string; tur: FarkTuru }[] };
  const ekle = (k: string | null, anahtar: string, tur: FarkTuru) => { y[tur]++; y.isler.push({ k, anahtar, tur }); };
  const calismada = new Set<string>();
  for (const i of isler) calismada.add(i.anahtar);
  const eski = new Map([...canli].map(([a, l]) => [a, l.map((p) => ({ kaynak: kaynakKodu(p.kaynak), an: Date.parse(p.baslangic) }))]));
  for (const { is, tur } of yerFarki(isler.map((i) => ({ kimlik: i.k, anahtar: i.anahtar, kaynak: kaynakKodu(i.kaynak), an: Date.parse(planAni(baslangic, i.S)) })), eski)) ekle(is.kimlik, is.anahtar, tur);
  for (const anahtar of canli.keys()) if (!calismada.has(anahtar) && !dokunulmaz.has(anahtar)) ekle(kimligi(anahtar), anahtar, 'eksik');
  return y;
}

// Farkı görülen işin canlıdaki ve çalışmadaki yeri; bölünmüş işte en erken başlayan parça.
export interface IsYeri { kaynak: CalismaKaynagi; baslangic: string }
const enErken = (l: readonly IsYeri[]): IsYeri | null => l.reduce<IsYeri | null>((y, x) => (y === null || Date.parse(x.baslangic) < Date.parse(y.baslangic) ? x : y), null);
export const farkYerleri = (
  anahtar: string, isler: readonly CalismaIsi[], canli: ReadonlyMap<string, readonly IsYeri[]>, baslangic: string,
): { eski: IsYeri | null; yeni: IsYeri | null } => {
  const yer = (x: IsYeri | null) => (x === null ? null : { kaynak: x.kaynak, baslangic: x.baslangic });
  return {
    eski: yer(enErken(canli.get(anahtar) ?? [])),
    yeni: yer(enErken(isler.filter((i) => i.anahtar === anahtar).map((i) => ({ kaynak: i.kaynak, baslangic: planAni(baslangic, i.S) })))),
  };
};

// Tezgâhı ve sırası aynı kalıp başlangıcı değişen işler; tasinan: kişinin elle taşıdığı.
export const saatiDegisenler = (
  isler: readonly CalismaIsi[], farkli: ReadonlySet<string>, canli: ReadonlyMap<string, readonly IsYeri[]>, baslangic: string, simdi: number, tasinan: ReadonlySet<string>,
): { k: string; anahtar: string; tur: 'saat' }[] =>
  [...new Map(isler.map((i) => [i.anahtar, i])).values()].flatMap((i) => {
    if (farkli.has(i.anahtar)) return [];
    const { eski, yeni } = farkYerleri(i.anahtar, isler, canli, baslangic);
    if (eski === null || yeni === null) return [];
    return saatFarkli(Date.parse(eski.baslangic), Date.parse(yeni.baslangic), simdi, tasinan.has(i.k)) ? [{ k: i.k, anahtar: i.anahtar, tur: 'saat' as const }] : [];
  });

// 5184: canlıya alma planı sunucuda yeniden dizer. Yazılacak saati Kokpit'tekinden bir dilimden çok ayrılan işler ve gecikme hükmü bu yüzden
// değişen emirler planlamacıya söylenir. Sahada süren iş sayımından yeniden hesaplanır, itilen iş ayrıca söylenir; ikisi iş listesine girmez.
// Hüküm iki yanda aynı kuralla, emrin iki yerde de yeri olan işlerinin son bitişinden okunur; biri yazılamayan emrin hükmü yoktur.
// fasonDonusu: fason adım canlıya yazılmaz; emir onunla bitiyorsa Kokpit'teki ve canlının sayacağı dönüş (5217).
type Saatler = { baslangic: number; bitis: number };
export function canliSaatFarki(
  isler: readonly CalismaIsi[], yazilan: ReadonlyMap<string, Saatler>, baslangic: string, atlanan: ReadonlySet<string>,
  emirler: ReadonlyMap<string, { emirNo: string; opNo: number; termin: string | null; terminSonu: number | null }>, fasonDonusu: ReadonlyMap<string, { kokpit: number; canli: number | null }> = new Map(),
): NonNullable<CanliyaAlOnizlemesiCevabi['saatFarki']> {
  const kokpit = new Map<string, Saatler & { k: string }>();
  for (const i of isler) {
    const y = { baslangic: Date.parse(planAni(baslangic, i.S)), bitis: Date.parse(planAni(baslangic, i.C)) }, o = kokpit.get(i.anahtar);
    kokpit.set(i.anahtar, { k: i.k, baslangic: Math.min(o?.baslangic ?? Infinity, y.baslangic), bitis: Math.max(o?.bitis ?? -Infinity, y.bitis) });
  }
  const iso = (x: Saatler) => ({ baslangic: new Date(x.baslangic).toISOString(), bitis: new Date(x.bitis).toISOString() });
  const kayan: NonNullable<CanliyaAlOnizlemesiCevabi['saatFarki']>['isler'] = [];
  const son = new Map<string, { termin: string; terminSonu: number; kokpit: number; canli: number }>();
  const eksik = new Set<string>();
  for (const [anahtar, a] of kokpit) {
    const e = emirler.get(anahtar), c = yazilan.get(anahtar);
    if (e === undefined) continue;
    if (c === undefined) { eksik.add(e.emirNo); continue; }
    if (!atlanan.has(anahtar) && Math.max(Math.abs(c.baslangic - a.baslangic), Math.abs(c.bitis - a.bitis)) > CEYREK_MS) {
      kayan.push({ emirNo: e.emirNo, opNo: e.opNo, k: a.k, kokpit: iso(a), canli: iso(c) });
    }
    if (e.termin === null || e.terminSonu === null) continue;
    const o = son.get(e.emirNo);
    son.set(e.emirNo, { termin: e.termin, terminSonu: e.terminSonu, kokpit: Math.max(o?.kokpit ?? -Infinity, a.bitis), canli: Math.max(o?.canli ?? -Infinity, c.bitis) });
  }
  for (const [emirNo, x] of son) {
    const d = fasonDonusu.get(emirNo);
    if (d?.canli === null) eksik.add(emirNo);
    else if (d !== undefined) son.set(emirNo, { ...x, kokpit: Math.max(x.kokpit, d.kokpit), canli: Math.max(x.canli, d.canli) });
  }
  // Bir dakikalık yuvarlama hükmü değiştirmez.
  const gec = (bitis: number, sinir: number) => bitis > sinir + 60_000;
  return {
    isler: kayan.sort((x, y) => Date.parse(x.canli.baslangic) - Date.parse(y.canli.baslangic) || x.emirNo.localeCompare(y.emirNo, 'tr') || x.opNo - y.opNo),
    emirler: [...son].flatMap(([emirNo, x]) => (eksik.has(emirNo) || gec(x.kokpit, x.terminSonu) === gec(x.canli, x.terminSonu) ? []
      : [{ emirNo, termin: x.termin, gecikir: gec(x.canli, x.terminSonu), kokpit: new Date(x.kokpit).toISOString(), canli: new Date(x.canli).toISOString() }]))
      .sort((x, y) => Number(y.gecikir) - Number(x.gecikir) || x.emirNo.localeCompare(y.emirNo, 'tr')),
  };
}

// 4840: Kokpit şimdiyi çeyrek saate indirerek dizer (motor S.simdi) ve plan canlıya birkaç dakika sonra gider. Yazım gerçek şimdiden başlasa
// ilk işler birkaç dakika kayar; dolu planda vardiya sonuna tam sığan iş ertesi vardiyaya taşar, fark bir güne büyür. Bu yüzden yazım
// şimdinin çeyreğinden, bir önceki çeyrekte başlayan iş varsa onun saatinden başlar; daha eski başlangıç şimdiye çekilir.
const CEYREK_MS = 15 * 60_000;
export function yazimAni(simdi: number, baslangic: string, isler: readonly Pick<CalismaIsi, 'S'>[]): number {
  const ceyrek = Math.floor(simdi / CEYREK_MS) * CEYREK_MS;
  const taze = isler.map((i) => Date.parse(planAni(baslangic, i.S))).filter((t) => t >= ceyrek - CEYREK_MS);
  return Math.min(ceyrek, ...taze);
}
// 4857: başlaması gereken saat yazım anından önce kalmış, başlamamış iş canlıda şimdiye çekilir ve arkasındakileri iter; Kokpit eski saatleri
// gösterir. Böyle iş varsa plan önce güncellenir (iş sırası kalır, saatler şimdiden sayılır). Elle kilitli, sahada süren ve
// Kokpit'te başlamış duran iş (basladi: sahada durmuş ya da başlangıcını planlamacı girmiş) güncellemede yerinde kalır; onlar yüzünden plan eskimiş sayılsaydı güncellemek uyarıyı kaldırmazdı.
// Bölünmüş adımda kilit payındır ("5.30~2"); ilk pay adımın kimliğini taşır.
const isKimligi = (i: Pick<CalismaIsi, 'k' | 'parca'>): string => (i.parca !== undefined && i.parca.no > 1 ? `${i.k}~${String(i.parca.no)}` : i.k);
export interface PlanEskiligi { adet: number; baslangic: string; dakika: number }
export function planEskiligi(
  simdi: number, an: number, baslangic: string, isler: readonly Pick<CalismaIsi, 'k' | 'anahtar' | 'S' | 'basladi' | 'parca'>[], kilitler: ReadonlySet<string>, calisanlar: ReadonlySet<string>,
): PlanEskiligi | null {
  const l = isler.filter((i) => i.basladi !== true && !kilitler.has(isKimligi(i)) && !calisanlar.has(i.anahtar)).map((i) => Date.parse(planAni(baslangic, i.S))).filter((t) => t < an);
  if (l.length === 0) return null;
  const ilk = Math.min(...l);
  return { adet: l.length, baslangic: new Date(ilk).toISOString(), dakika: Math.round((simdi - ilk) / 60_000) };
}
// Başlangıcı Kokpit'te kalmış, sahada başlamamış iş güncellemeyle düzelmez; plan engellenmez, canlıda kayacağı söylenir.
const ADI_YAZILAN = 3;
export function baslamamisUyarisi(an: number, baslangic: string, isler: readonly Pick<CalismaIsi, 'k' | 'anahtar' | 'S' | 'basladi' | 'parca'>[], kilitler: ReadonlySet<string>, calisanlar: ReadonlySet<string>): string[] {
  const l = [...new Set(isler.filter((i) => i.basladi === true && !kilitler.has(isKimligi(i)) && !calisanlar.has(i.anahtar) && Date.parse(planAni(baslangic, i.S)) < an).map((i) => i.anahtar))];
  if (l.length === 0) return [];
  const adlar = `${l.slice(0, ADI_YAZILAN).map(opMetni).join(', ')}${l.length > ADI_YAZILAN ? ` ve ${String(l.length - ADI_YAZILAN)} iş daha` : ''}`;
  return [`Kokpit'te başlamış görünüyor, sahada sürmüyor: ${adlar}. Canlıda şimdiden başlar, arkasındaki işler de kayar.`];
}
export const eskiPlanUyarisi = (e: PlanEskiligi): string => `Plan eskidi: başlama saati geçmiş ${String(e.adet)} iş başlamadı. Önce planı güncelleyin; hiçbir şey gönderilmedi.`;

// 503 a: yazılacak işler plan modülünün kuyruk diliyle (sayfanın soKuyruklari): kaynak başına çalışmadaki başlangıç sırasıyla, kuyruğun
// başlangıcı şimdiden önce olamaz; saat önizlemedir. B-2500-1: çalışmada sabitlenen işin (kaydın locks'u; motorun geçici kilidi sayılmaz)
// anahtarı sabitler'dedir: plan modülü onu önizlemedeki saatine koyar. 4403: yalnız planlamacının elle kararı "elle" taşır, öteki işler
// motorun önerisidir ve sonraki öneri hesabı onları yeniden yerleştirebilir. Kilit (Kokpit'te sürükleme de kilit yazar) yeri ve sırayı,
// elle bölme ya da birleştirme tezgâhı, elle plan sırası (w.sira) emrin işlerinin
// sırasını, istasyon sırası (w.istSira) yalnız listedeki işin sırasını ve tezgâhını elle yapar.
export function calismaKuyruklari(
  baslangic: string, isler: readonly CalismaIsi[], simdi: number, kilitler: ReadonlySet<string> = new Set(),
  elleBol: ReadonlySet<string> = new Set(), elleSiraliEmirler: ReadonlySet<string> = new Set(), istasyonElle: ReadonlySet<string> = new Set(),
) {
  const gruplar = new Map<string, { kaynak: CalismaKaynagi; l: CalismaIsi[] }>();
  for (const i of isler) {
    const g = gruplar.get(kaynakKodu(i.kaynak)) ?? { kaynak: i.kaynak, l: [] };
    g.l.push(i);
    gruplar.set(kaynakKodu(i.kaynak), g);
  }
  // Elle bölünen işin payı sabitlenmez (kilit yalnız bütün işte; plan modülü parçayı kilitlemez).
  const sabitler = new Set(isler.filter((i) => kilitler.has(i.k) && !i.parca).map((i) => i.anahtar));
  const elleIzi = (i: CalismaIsi) => {
    const kilitli = kilitler.has(i.k);
    const istasyonda = istasyonElle.has(i.k);
    const elleKaynak = kilitli || istasyonda || (elleBol.has(i.k) && !i.parca?.motorBolmesi);
    return { elle: kilitli || istasyonda || elleSiraliEmirler.has(isinEmri(i.k)), elleKaynak };
  };
  const kuyruklar = [...gruplar.values()].map(({ kaynak, l }) => {
    const sirali = [...l].sort((p, q) => p.S - q.S);
    return {
      kaynak: { tur: kaynak.tur, id: kaynak.id },
      baslangic: new Date(Math.max(simdi, Date.parse(planAni(baslangic, sirali[0]!.S)))).toISOString(),
      isler: sirali.map((i) => {
        const b = i.anahtar.lastIndexOf('|');
        return {
          emirNo: i.anahtar.slice(0, b), opNo: Number(i.anahtar.slice(b + 1)), dondurulmus: false, ...elleIzi(i),
          onizleme: { baslangic: planAni(baslangic, i.S), bitis: planAni(baslangic, i.C) }, ...(i.parca ? { parca: i.parca } : {}),
        };
      }),
    };
  });
  return { kuyruklar, sabitler };
}

// Motor işinin kimliği emrin kimliği, nokta ve adımdır (Kokpit isTasi ile aynı kural).
const isinEmri = (k: string): string => { const n = k.lastIndexOf('.'); return n > 0 ? k.slice(0, n) : k; };
// 4211 (karar 2 a): planlamacının elle verdiği plan sırası, kaydın w.sira'sı (motor girdi.betik ile aynı: emir kimlikleri, metin olmayan atlanır).
export function calismaElleSirasi(kayit: unknown): Set<string> {
  const l = nesne(nesne(kayit)?.['w'])?.['sira'];
  return new Set(Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []);
}

// 4818: istasyonda elle verilen sıra (w.istSira: tezgâh -> iş kimlikleri baştan sona; motor girdi.js ile aynı okuma): metin olmayan satır ve
// işin ikinci satırı atlanır.
export function istasyonSiralari(w: unknown): Map<string, string[]> {
  const x = nesne(nesne(w)?.['istSira']), y = new Map<string, string[]>(), goruldu = new Set<string>();
  for (const [m, l] of Object.entries(x ?? {})) {
    const idler = (Array.isArray(l) ? l : []).filter((id): id is string => typeof id === 'string' && id !== '' && !goruldu.has(id) && goruldu.add(id) !== undefined);
    if (idler.length > 0) y.set(m, idler);
  }
  return y;
}
// Boş liste yazılmaz; hiç liste kalmazsa alan kalkar (sırasız çalışma ile aynı kayıt).
export function istasyonSirasiYaz(w: Record<string, unknown>, siralar: ReadonlyMap<string, readonly string[]>): Record<string, unknown> {
  const { istSira: _, ...kalan } = w;
  const dolu = [...siralar].filter(([, l]) => l.length > 0);
  return dolu.length === 0 ? kalan : { ...kalan, istSira: Object.fromEntries(dolu.map(([m, l]) => [m, [...l]])) };
}
// İşin tezgâhı başka yoldan (Gantt'ta taşıma) değişince eski tezgâhın sırasından düşer. Düşen yoksa null.
export function istasyonSirasindanDus(w: Record<string, unknown>, yerler: ReadonlyMap<string, string>): Record<string, unknown> | null {
  const eski = istasyonSiralari(w);
  const yeni = new Map([...eski].map(([m, l]) => [m, l.filter((id) => (yerler.get(id) ?? m) === m)] as const));
  return [...eski].some(([m, l]) => yeni.get(m)!.length !== l.length) ? istasyonSirasiYaz(w, yeni) : null;
}
// Elle sıradaki yerinde duran işler: planda listesindeki tezgâhta olanlar.
export const istasyonElleIsleri = (kayit: unknown, ops: readonly { id: string; m: string }[]): Set<string> => {
  const l = istasyonSiralari(nesne(kayit)?.['w']), yer = new Map(ops.map((o) => [o.id, o.m]));
  return new Set([...l].flatMap(([m, idler]) => idler.filter((id) => yer.get(id) === m)));
};

// 3414-6 a: planlamacının durdurup kalanını taşıdığı işler (kaydın w.durdurulan'ı, işlem kimliğiyle).
export function calismaDurdurulanlari(kayit: unknown): string[] {
  const d = nesne(nesne(nesne(kayit)?.['w'])?.['durdurulan']);
  return Object.keys(d ?? {});
}
// 3793 3a: sıraya aykırı adımın kaynağı. Emrin önceki adımlarından canlıda Kokpit'tekinden eşikten fazla geç başlayanlar kayandır; ilk kayanın
// kaynağında Kokpit'teki saatiyle canlıdaki saati arasında yerinde kalan başka iş engeldir (en geç biteni). Kayan yoksa ihlal Kokpit planındadır.
export type KaymaAdimi = { opNo: number; kokpit: number | null; canli: { kaynak: string; baslangic: number } | null };
export type YerindeIs = { emirNo: string; opNo: number; kaynak: string; kaynakAdi: string; baslangic: number; bitis: number; neden: 'sahada' | 'kilitli' | 'dondurulmus' | null };
export function kaymaNedeni(opNo: number, adimlar: readonly KaymaAdimi[], yerinde: readonly YerindeIs[], esikDk = 15) {
  const kayan = adimlar.flatMap((a) => (a.opNo < opNo && a.kokpit !== null && a.canli !== null && a.canli.baslangic - a.kokpit > esikDk * 60_000
    ? [{ opNo: a.opNo, kokpit: a.kokpit, canli: a.canli }] : [])).sort((x, y) => x.opNo - y.opNo);
  const ilk = kayan[0];
  if (ilk === undefined) return null;
  const e = yerinde.filter((y) => y.kaynak === ilk.canli.kaynak && y.baslangic < ilk.canli.baslangic && y.bitis > ilk.kokpit).sort((x, y) => y.bitis - x.bitis)[0];
  return {
    ilkOp: ilk.opNo, sonOp: kayan[kayan.length - 1]!.opNo, kaymaDk: Math.round((ilk.canli.baslangic - ilk.kokpit) / 60_000),
    engel: e === undefined ? null : { emirNo: e.emirNo, opNo: e.opNo, kaynak: e.kaynakAdi, baslangic: new Date(e.baslangic).toISOString(), bitis: new Date(e.bitis).toISOString(), neden: e.neden },
  };
}
// 3414-7 a: durdurulan iş sahada hâlâ sürüyorsa canlıya alınırken yeri değişmez; her biri için işi adıyla söyleyen ileti.
export function durdurmaBekleyenler(durdurulan: readonly string[], kimlik: Readonly<Record<string, string>>, suren: ReadonlySet<string>): string[] {
  return durdurulan.map((id) => kimlik[id]).filter((a): a is string => a !== undefined && suren.has(a))
    .map((a) => `${opMetni(a)} terminalde durdurulmayı bekliyor: canlıda eski yerinde kalır, operatör durdurunca kalan adet yeni yerine geçer.`);
}

// 3803 N2, 4821: motorsuz yazılan iş (parça, kişi tezgâhı) yazımın üst sınırında hâlâ öncülünden önce; plan onaya ve canlıya gitmez.
export const yakinsamadiUyarisi = (x: { emirNo: string; opNo: number; parca: number | null }): string =>
  `${x.emirNo} OP ${String(x.opNo)}${x.parca === null ? '' : ` parça ${String(x.parca)}`} öncülünün arkasına yerleştirilemedi, plan bu adımda kaldı. Kokpit'te bu adımı öncülünün bitişinden sonraya taşıyın.`;

// Kaydın kalıcı kilitleri (S.locks): planlamacının sabitlediği ya da elle taşıdığı işler. Motorun değerlendirmede koyduğu geçici kilit
// (gecici) sayılmaz.
export function calismaKilitleri(kayit: unknown): Set<string> {
  const l = nesne(nesne(kayit)?.['locks']);
  return new Set(Object.entries(l ?? {}).filter(([, v]) => { const x = nesne(v); return x !== null && !x['gecici']; }).map(([k]) => k));
}

// Kalıcı kilitlerin planlamacının koyduğu saati (iş anahtarı -> an). Motor saati geçmiş kilidi ileri koyar; kilidin kendi saati değişmez.
export function calismaKilitAnlari(kayit: unknown, baslangic: string, kimlik: Readonly<Record<string, string>>): Map<string, number> {
  const l = nesne(nesne(kayit)?.['locks']) ?? {};
  return new Map([...calismaKilitleri(kayit)].flatMap((k) => {
    const S = nesne(l[k])?.['S'], anahtar = kimlik[k];
    return typeof S === 'number' && Number.isFinite(S) && anahtar !== undefined ? [[anahtar, Date.parse(planAni(baslangic, S))] as const] : [];
  }));
}

// 3803 N6: çalışma yazması kayıtlı (kalıcı) bir kilidi kaldırıyorsa plan kilitleme yetkisi gerekir; kilit taşımak ya da eklemek
// plan yazma ile kalır. Motorun geçici kilidi sayılmaz.
// 5557: iş anahtarı rota sırasındandır; çalışma okunurken anahtar, değerin kendi rotasından bugünkü rotaya operasyon kimliğiyle çevrilir
// (motor/girdi.js rotaCevir). Denetim iki değeri de o okumadaki hâliyle karşılaştırır: istemcinin gönderdiği rota uydurmaysa kilit okunurken
// düşer ya da başka operasyona geçer, anahtarın değerde durması yetmez. Bugünkü rotada olmayan operasyonun kilidini rota değişikliği
// düşürmüştür, kişi değil.
type KimlikliRota = ReadonlyMap<string, string>;
export function kimlikliRotalar(calisma: unknown): Map<string, KimlikliRota> {
  const D = nesne(nesne(calisma)?.['D']), liste = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.map(nesne).filter((y) => y !== null) : []);
  const rotalar = new Map(liste(D?.['urunler']).map((u) => {
    const l = liste(u['rota']).map((o) => [String(o['k']), o['opKimlik'] == null ? '' : String(o['opKimlik'])] as const);
    return [String(u['id']), l.length > 0 && l.every(([, op]) => op !== '') && new Set(l.map(([, op]) => op)).size === l.length ? new Map(l) : null];
  }));
  return new Map(liste(D?.['siparisler']).flatMap((s) => { const r = rotalar.get(String(s['urun'])); return r == null ? [] : [[String(s['id']), r] as const]; }));
}
// İkisinin de kimliği yoksa iki anahtar da çevrilmez; bugünkü rotayı okumak gerekmez.
const rotaAyni = (a: KimlikliRota | undefined, b: KimlikliRota | undefined): boolean => (a === undefined || b === undefined ? a === b : a.size === b.size && [...a].every(([k, op]) => b.get(k) === op));
const kilitinEmri = (id: string): string => id.slice(0, id.lastIndexOf('.'));

export function kilitliRotaFarkliMi(onceki: unknown, yeni: unknown): boolean {
  const kilitler = calismaKilitleri(onceki);
  if (kilitler.size === 0) return false;
  const eski = kimlikliRotalar(onceki), son = kimlikliRotalar(yeni);
  return [...new Set([...kilitler].map(kilitinEmri))].some((e) => !rotaAyni(eski.get(e), son.get(e)));
}

// Değerin kilitleri bugünkü rotanın anahtarlarıyla; kimliği bilinmeyen rotada anahtar olduğu gibi kalır.
function okunanKilitler(calisma: unknown, bugun: ReadonlyMap<string, KimlikliRota>): Set<string> {
  const rotalar = kimlikliRotalar(calisma);
  return new Set([...calismaKilitleri(calisma)].flatMap((id) => {
    const e = kilitinEmri(id), [k = '', ...pay] = id.slice(e.length + 1).split('~'), r = rotalar.get(e), b = bugun.get(e);
    if (r === undefined || b === undefined) return [id];
    const op = r.get(k);
    if (op === undefined) return b.has(k) ? [] : [id];
    const y = [...b].find(([, x]) => x === op)?.[0];
    return y === undefined ? [] : [[`${e}.${y}`, ...pay].join('~')];
  }));
}

export function kaldirilanKilitler(onceki: unknown, yeni: unknown, bugun: unknown = null): string[] {
  const b = kimlikliRotalar(bugun), kalan = okunanKilitler(yeni, b);
  return [...okunanKilitler(onceki, b)].filter((id) => !kalan.has(id));
}

// 507 2 a: çalışmanın ek vardiyaları plan modülünün diliyle (makine ve vardiya kimliği sayı, gün takvim günü). Sayı olmayan kimlik
// (sayfada elle girilmiş tezgâh ya da vardiya) yazılamaz; sayısı döner. 3282 2a-2: operatör kişi kimliğidir; sayı değilse operatörsüz.
export function calismaEkMesaisi(baslangic: string, l: readonly { m: string; gun: number; vardiya: string; personel?: string }[]) {
  const satirlar: { makineId: number; gun: string; vardiyaId: number; personelId: number | null }[] = [];
  const anahtarlar = new Set<string>();
  let yazilamaz = 0;
  for (const e of l) {
    if (!/^\d+$/.test(e.m) || !/^\d+$/.test(e.vardiya) || Number(e.m) === 0 || Number(e.vardiya) === 0) { yazilamaz++; continue; }
    const x = { makineId: Number(e.m), gun: planGunu(baslangic, e.gun), vardiyaId: Number(e.vardiya), personelId: e.personel !== undefined && /^[1-9]\d*$/.test(e.personel) ? Number(e.personel) : null };
    const a = `${String(x.makineId)}|${x.gun}|${String(x.vardiyaId)}`;
    if (!anahtarlar.has(a)) { anahtarlar.add(a); satirlar.push(x); }
  }
  return { satirlar, yazilamaz };
}

// 507 3 a (503'ün tersi): plan taslağının yerleri çalışmanın planına (S.plan.ops) ve kilitlerine (S.locks) yazılır; deger kayıttaki
// çalışmadır, kopyası döner. Saatler kaydın kendi ekseninde (D.meta.baslangic). Yalnız çalışmada işlemi olan ve bitmemiş iş yazılır; işlemin
// ayar başlangıcı (Su) ve ilk parti (lot1) aynı kayar. Taslakta kilitli iş çalışmada kilitlenir, kilitsizin kilidi kalkar. Plan "güncel
// değil" işaretlenir (dataVer boş): sayfa yeniden çözer.
// 2524 b: parcalar taslaktaki bölünmüş işin parçalarıdır; elle bölme (motorBolmesi değil) çalışmaya S.elleBol olarak döner.
export interface TaslakYeri {
  k: string; anahtar: string; kaynak: CalismaKaynagi; baslangic: string; bitis: string; kilitli: boolean;
  parcalar?: readonly { adet: number; kaynak: CalismaKaynagi; motorBolmesi: boolean }[];
}
// 4300: kişi aynı kalıyorsa çalışmadaki istasyonlu tezgâh (kisi-<kişi>-<istasyon>) korunur; yoksa kişinin ilk tezgâhı, motor girdisi
// (girdi.js eskiKisiYerleri) onu adımın istasyonundaki tezgâha çevirir.
const calismaKimligi = (k: CalismaKaynagi, onceki?: unknown): string => {
  if (k.tur !== 'kisi') return String(k.id);
  return typeof onceki === 'string' && kisiTezgahiCoz(onceki)?.kisiId === k.id ? onceki : `kisi-${String(k.id)}`;
};
export function taslaktanCalismaya(deger: unknown, yerler: readonly TaslakYeri[]): { deger: Record<string, unknown>; yazilan: number; kilitli: number; atlanan: string[] } | null {
  const S = JSON.parse(JSON.stringify(deger ?? null)) as {
    D?: { meta?: { baslangic?: unknown } }; plan?: { ops?: Record<string, Record<string, unknown>>; dataVer?: unknown } | null; locks?: Record<string, unknown>;
    elleBol?: Record<string, unknown>;
  } | null;
  const eksen = S?.D?.meta?.baslangic;
  if (S === null || typeof eksen !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(eksen) || !S.plan?.ops) return null;
  const ops = S.plan.ops;
  const locks: Record<string, unknown> = { ...(S.locks ?? {}) };
  const elleBol: Record<string, unknown> = { ...(S.elleBol ?? {}) };
  const atlanan: string[] = [];
  let yazilan = 0;
  let kilitli = 0;
  for (const y of yerler) {
    const r = ops[y.k];
    if (!r || r.done) { atlanan.push(y.anahtar); continue; }
    // 3801: başlamış adımda aynı tezgâhta iki pay sayımı ikisine birden yazar (motor elleBolCoz da bölmeyi uygulamaz); yer ve bölme birlikte atlanır.
    const gercek = (S as { gercek?: Record<string, { S?: unknown } | null> }).gercek?.[y.k];
    const parcaTezgahlari = (y.parcalar ?? []).map((x) => calismaKimligi(x.kaynak));
    if (gercek != null && gercek.S != null && parcaTezgahlari.length >= 2 && new Set(parcaTezgahlari).size < parcaTezgahlari.length) { atlanan.push(y.anahtar); continue; }
    const S0 = planSaati(eksen, y.baslangic);
    const C = planSaati(eksen, y.bitis);
    const kay = typeof r.S === 'number' && Number.isFinite(r.S) ? S0 - r.S : 0;
    // Ayar bitişi ve ilk parti işlemin içinde kalır: başlangıçtan önce düşmez, bitişi aşmaz (B-2483-3: üst sınır başlangıç olunca ayar 0 olurdu).
    const kaydir = (a: string) => { if (typeof r[a] === 'number' && Number.isFinite(r[a])) r[a] = Math.min(C, Math.max(S0, (r[a] as number) + kay)); };
    kaydir('Su');
    kaydir('lot1');
    const m = calismaKimligi(y.kaynak, r.m);
    Object.assign(r, { m, S: S0, C });
    yazilan++;
    if (y.kilitli) { locks[y.k] = { m, S: S0 }; kilitli++; } else delete locks[y.k];
    // 2524 b: taslakta elle bölünen iş çalışmada elle bölünür (pay adedi ve tezgâhı); taslakta bütün olan işin çalışmadaki elle bölmesi kalkar.
    // Motorun bölmesi çalışmaya yazılmaz, motor yeniden kurar. Tek paylı kayıt (elle birleştirme) taslakta bütün iş için kalır.
    const p = y.parcalar ?? [];
    if (p.length >= 2 && p.every((x) => !x.motorBolmesi)) elleBol[y.k] = p.map((x) => ({ adet: x.adet, m: calismaKimligi(x.kaynak) }));
    else if (p.length === 0 && Array.isArray(elleBol[y.k]) && (elleBol[y.k] as unknown[]).length >= 2) delete elleBol[y.k];
  }
  S.locks = locks;
  if (Object.keys(elleBol).length > 0 || S.elleBol !== undefined) S.elleBol = elleBol;
  S.plan.dataVer = null;
  return { deger: S as Record<string, unknown>, yazilan, kilitli, atlanan };
}

// 525 1 a: açık satın alma siparişinden kalan miktar ve beklenen teslim günü, plandaki malzeme koduyla. Miktar kalemin birimindedir: birimi
// malzemenin biriminden farklı satır çevrilmeden toplanamaz, alınmaz; kalanı olmayan satır da alınmaz.
// 3369: satir gelişin Satın Alma'daki kararlı anahtarı, tedarikci teklifteki ad (yazılmadıysa null); ikisi de yalnız bu okumada taşınır.
export interface AcikSiparisGelisi { kod: string; miktar: number; tarih: string | null; siparisNo: string; satir: number; tedarikci: string | null }
export function acikSiparisSatirlari(
  malzemeler: readonly { id: string; kayitNo: number; unit: string | null }[],
  gelisler: ReadonlyMap<number, readonly { tarih: string | null; miktar: string; birim: string; siparisNo: string; satirId: number; tedarikciAdi: string | null }[]>,
): AcikSiparisGelisi[] {
  return malzemeler.flatMap((m) => (gelisler.get(m.kayitNo) ?? [])
    .filter((g) => g.birim === m.unit && Number(g.miktar) > 0)
    .map((g) => ({ kod: m.id, miktar: Number(g.miktar), tarih: g.tarih, siparisNo: g.siparisNo, satir: g.satirId, tedarikci: g.tedarikciAdi })));
}

// 3256-2: açık siparişlerin ve onaylı taleplerin gelişleri malzeme başına tek listede; her malzemede önce sipariş satırları, sonra talepler.
export function gelisleriBirlestir<T>(...haritalar: readonly ReadonlyMap<number, readonly T[]>[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const h of haritalar) for (const [no, l] of h) m.set(no, [...(m.get(no) ?? []), ...l]);
  return m;
}

// 533 a: planın "olması gereken" tarihi Satın Alma'ya bildirilir: malzemeyi kullanan ilk işin kayıtlı plandaki başlangıcı eksi muayene süresi
// (motor/durum.js tmIhtiyac ile aynı tanım), planın günü olarak. 1473 a: adımı belli satırda ihtiyaç o adımın başlangıcıdır; adım bitmiş ya da
// planda yoksa satır ihtiyaç doğurmaz. Havuzdaki ve iptal sipariş, bitmiş işlem sayılmaz. Plan ya da başlangıç günü yoksa liste boştur.
export function gerekenTarihler(calisma: unknown): { kod: string; gerekenTarih: string }[] {
  const nesne = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const dizi = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(nesne) : []);
  const c = nesne(calisma), D = nesne(c['D']);
  const bas = nesne(D['meta'])['baslangic'];
  const taban = typeof bas === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bas) ? Date.parse(`${bas}T00:00:00Z`) : Number.NaN;
  if (!Number.isFinite(taban)) return [];
  const ilk = new Map<string, number>();
  const ops = nesne(nesne(c['plan'])['ops']);
  const baslangic = (r: Record<string, unknown>): number | null => {
    const S = r['S'];
    return r['done'] || typeof S !== 'number' || !Number.isFinite(S) ? null : S;
  };
  for (const r of Object.values(ops).map(nesne)) {
    const S = baslangic(r), job = r['job'];
    if (S === null || typeof job !== 'string') continue;
    ilk.set(job, Math.min(ilk.get(job) ?? Infinity, S));
  }
  const adimBasi = (id: string): number | null => (Object.hasOwn(ops, id) ? baslangic(nesne(ops[id])) : null);
  const muayene = new Map(dizi(D['malzemeler']).map((m) => [String(m['kod']), Number(m['muayeneGun']) || 0]));
  const gerek = new Map<string, number>();
  for (const s of dizi(D['siparisler'])) {
    if (s['havuz'] === true || s['iptal'] === true) continue;
    for (const r of dizi(s['malzeme'])) {
      const t = r['adim'] != null ? adimBasi(`${String(s['id'])}.${String(r['adim'])}`) : ilk.get(String(s['id'])) ?? null;
      if (t === null) continue;
      const kod = String(r['kod']);
      gerek.set(kod, Math.min(gerek.get(kod) ?? Infinity, t - (muayene.get(kod) ?? 0) * 24));
    }
  }
  return [...gerek].map(([kod, t]) => ({ kod, gerekenTarih: new Date(taban + Math.floor(t / 24) * 86_400_000).toISOString().slice(0, 10) }));
}

// 3615: iş emrinin adımı rotadan numarayla değil kimlikle bulunur (3250 b); motor ise adımı rotanın numarasıyla tanır. Emir anahtarı
// ("emir no|OP no") ile motor anahtarı farklı olabilir (emir başka revizyondan açılmış, rota yeniden dizilmiş). Bu çeviri sınırdadır:
// motora giden anahtarlar motor numarasına, motordan dönen kimlik emir numarasına çevrilir. motorNo: iş emri kimliği -> motorun numarası.
export function motorAnahtarlari(isler: readonly { id: number; emirNo: string; opNo: number }[], motorNo: ReadonlyMap<number, number>): Map<string, string> {
  return new Map(isler.flatMap((i) => {
    const n = motorNo.get(i.id);
    return n === undefined || n === i.opNo ? [] : [[`${i.emirNo}|${String(i.opNo)}`, `${i.emirNo}|${String(n)}`] as const];
  }));
}
export function adimAdetleriMotora<T>(adetler: Readonly<Record<string, T>> | null | undefined, esle: ReadonlyMap<string, string>): Record<string, T> | null | undefined {
  if (adetler == null) return adetler;
  return Object.fromEntries(Object.entries(adetler).map(([a, n]) => [esle.get(a) ?? a, n]));
}
export function kimlikEmireCevir(kimlik: Readonly<Record<string, string>>, esle: ReadonlyMap<string, string>): Record<string, string> {
  const ters = new Map([...esle].map(([emir, motor]) => [motor, emir]));
  return Object.fromEntries(Object.entries(kimlik).map(([id, a]) => [id, ters.get(a) ?? a]));
}
