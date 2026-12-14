import type { PlanCanliOzeti, PlanSurumCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { PlanMotoru } from '../kopru.ts';
import type { EkranYerlesimi } from './veri.ts';

// Plan şeridi (eski ekranın planSeridi): plan motorunun yerleşimi canlı planla karşılaştırılır (Soru 491/1 a). Eski ekran kendi
// tarayıcı planını karşılaştırıyordu; yeni ekranda o plan yok, karşılaştırılan motorun yerleşimidir. Sayım eskininkidir (Soru 492/2 a):
// canlıda olmayan iş; canlıda başka makinede, başka sırada, dondurması ya da parça adedi farklı duran iş (adet motordan, 493/1 a). Canlıda
// kilitli iş sayılmaz (yazma onu taşımaz); canlıda yerleşemeyen bölünmüş iş "canlıda yok" sayılmaz, ayrı uyarıyla söylenir. Emirde karşılığı
// olmayan adım ve bölmesi yazılamayan iş (motorun adedi yok) yazılamaz: sayılmaz, uyarı olur.
// 4476: kişiye yerleşen adım (insanlı istasyon, rotada kişi) makine adımı gibi karşılaştırılır; kuyruğu kişinin kendi kuyruğudur. Sunucu
// kişiyi (ekran yerleşiminde kisiId, canlıda kisiKuyruklari) vermiyorsa kişi adımı karşılaştırılmaz ve uyarı da olmaz. "Yeri yok"
// uyarısı ekran yerleşiminden değil, motorun yerleşmeyen adımlarından ve kendi nedeninden kurulur.
export interface PlanFarki { yok: number; farkli: number; emirdeYok: string[] }

const adimAdi = (anahtar: string) => (anahtar.split('~')[0] ?? anahtar).replace('|', ' OP ');
type KuyrukAnahtari = `m${number}` | `k${number}`;

export function planFarki(canli: PlanCanliOzeti, yerlesim: EkranYerlesimi, adetler: PlanMotoru['parcaAdetleri'] = {}): PlanFarki {
  const canliIsler = new Map<string, { kuyruk: KuyrukAnahtari; sira: number; sabit: boolean; dondurulmus: boolean; adet: number }>();
  const ekle = (kuyruk: KuyrukAnahtari, isler: PlanCanliOzeti['kuyruklar'][number]['isler']) => {
    isler.forEach((x, sira) => {
      canliIsler.set(x.parca ? `${x.anahtar}~${String(x.parca.no)}` : x.anahtar, { kuyruk, sira, sabit: x.sabit, dondurulmus: x.dondurulmus, adet: x.parca?.adet ?? 0 });
    });
  };
  for (const k of canli.kuyruklar) ekle(`m${k.makineId}`, k.isler);
  const kisiVar = canli.kisiKuyruklari !== undefined;
  for (const k of canli.kisiKuyruklari ?? []) ekle(`k${k.kisiId}`, k.isler);
  const yersiz = new Set((canli.yersizBolmeler ?? []).map((y) => y.anahtar));
  const planlanacak = new Set(canli.planlanacak);
  const emirdeYok = new Set<string>();

  // Motorun yerleşimi makine ve kişi kuyruklarına çevrilir (başlangıç sırasıyla).
  const kuyruklar = new Map<KuyrukAnahtari, { anahtar: string; baslangic: string }[]>();
  for (const [anahtar, yerler] of Object.entries(yerlesim)) {
    const taban = anahtar.split('~')[0] ?? anahtar;
    if (!planlanacak.has(taban)) { emirdeYok.add(adimAdi(anahtar)); continue; }
    if (adetler[anahtar] === null) continue;
    for (const y of yerler) {
      const kuyruk: KuyrukAnahtari | null = y.makineId !== null ? `m${y.makineId}` : y.kisiId !== undefined && kisiVar ? `k${y.kisiId}` : null;
      if (kuyruk === null) continue;
      const k = kuyruklar.get(kuyruk) ?? [];
      k.push({ anahtar, baslangic: y.baslangic });
      kuyruklar.set(kuyruk, k);
    }
  }

  let yok = 0;
  let farkli = 0;
  for (const [kuyruk, isler] of kuyruklar) {
    isler.sort((a, b) => a.baslangic.localeCompare(b.baslangic));
    const ayni: number[] = [];
    for (const x of isler) {
      const c = canliIsler.get(x.anahtar);
      if (!c) { if (!yersiz.has(x.anahtar.split('~')[0] ?? x.anahtar)) yok++; continue; }
      if (c.sabit) continue;
      // Yeni ekran işi dondurmaz: canlıda dondurulmuş duran iş farklıdır (eski ekranda tarayıcıdaki dondurmayla karşılaştırılırdı).
      // Motor parça adedini vermediyse (eski sürüm cevabı) adet karşılaştırılmaz.
      const adet = x.anahtar.includes('~') ? adetler[x.anahtar] : 0;
      if (c.kuyruk !== kuyruk || c.dondurulmus || (adet !== undefined && adet !== c.adet)) { farkli++; continue; }
      ayni.push(c.sira);
    }
    const sirali = [...ayni].sort((a, b) => a - b);
    ayni.forEach((v, i) => { if (v !== sirali[i]) farkli++; });
  }
  return { yok, farkli, emirdeYok: [...emirdeYok] };
}

// 4476: motorun yerleştiremediği adımın yeri yoksa (makineli istasyonda makine yok; insanlı istasyonda yetkin ya da vardiyalı kişi yok)
// uyarı olur. Makine eksikliği bugünkü metinle söylenir; kişi eksikliği motorun kendi neden cümlesiyle (yeni metin yazılmaz).
const YERI_YOK_KISI = new Set(['yetkin-kisi-yok', 'kisi-vardiyasiz']);
function yeriYokUyarilari(motor: PlanMotoru | null, planlanacak: ReadonlySet<string>): string[] {
  const makinesiz: string[] = [];
  const kisisiz = new Map<string, string[]>();
  for (const y of motor?.yerlesmeyen ?? []) {
    const anahtar = `${y.emirNo}|${String(y.opNo)}`;
    if (!planlanacak.has(anahtar)) continue;
    if (y.nedenKodu === 'makine-yok') makinesiz.push(adimAdi(anahtar));
    else if (y.nedenKodu !== undefined && YERI_YOK_KISI.has(y.nedenKodu)) kisisiz.set(y.neden, [...(kisisiz.get(y.neden) ?? []), adimAdi(anahtar)]);
  }
  return [
    makinesiz.length
      ? `${String(makinesiz.length)} adım makinesi olmayan istasyonda, canlıya alınmaz (${ilkUc(makinesiz)}): istasyona makine tanımlayın ya da rotada adımın makinesini seçin.`
      : '',
    ...[...kisisiz].map(([neden, l]) => `${String(l.length)} adım yerleşmedi (${ilkUc(l)}): ${neden}`),
  ].filter(Boolean);
}

const ilkUc = (l: readonly string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? '…' : ''}`;

// Eski metin; motor önerisi canlıdan farklıyken "bu ekrandaki sıra" yanlış olur, o durumda canlı planın sırası denir.
const ESKI_CANLI_METNI = 'Terminal ve Üretim Hazırlık bu ekrandaki sırayı kullanıyor.';
const CANLI_METNI = 'Terminal ve Üretim Hazırlık canlı planın sırasını kullanıyor.';

export type SeritTuru = 'canli' | 'bekliyor' | 'degisti';
// motorFarki: plan canlıyken motor önerisinin canlıdan farklı iş sayısı (500 a); değişiklik sayısı değildir, yalnız bilgi.
export interface SeritDurumu { tur: SeritTuru; rozet: string; degisiklik: number; motorFarki: number; parca: string; metin: string; uyarilar: string[] }

// Şeridin durumu: canlı plan sürümü açılıştakinden farklıysa "plan değişti", kimin ne zaman canlıya aldığıyla (Soru 491/2 a, 492/2 a).
// Canlı plan varsa "plan canlı"dır (500 a): bu ekran plan yazmaz, motorun önerisi canlıdan farklıysa bu ayrıca "Motor önerisi canlıdan
// N iş farklı" diye söylenir, "canlıya alınmadı" denmez. Hiç canlı plan yoksa "canlıya alınmadı" ve motor önerisinin iş sayısı; motor
// yerleşimi okunamazsa fark bilinmez, şerit bunu söyler. Rotası değişen emir (motorun rotaEski'si) değişiklik sayılmaz; sunucu motoru onu
// yürürlükteki rotanın süreleriyle dizer, şerit bunu uyarır (983 b). Bölmesi yazılamayan iş (motorun bolmeYazilamaz'ı) uyarıdır.
export function seritDurumu(
  canli: PlanCanliOzeti, yerlesim: EkranYerlesimi | null, guncel: PlanSurumCevabi | null, motor: PlanMotoru | null = null,
): SeritDurumu {
  if (guncel !== null && guncel.planSurumu !== canli.planSurumu) {
    const s = guncel.sonCanliyaAlma;
    const kim = [s?.kisi ?? '', s ? planZamani(s.zaman) : ''].filter(Boolean).join(', ');
    return {
      tur: 'degisti', rozet: 'PLAN DEĞİŞTİ', degisiklik: 0, motorFarki: 0, parca: '', uyarilar: [],
      metin: `Plan başkası tarafından canlıya alındı${kim ? ` (${kim})` : ''}. Ekranı yenileyin; yenilemeden onaya gönderme reddedilir.`,
    };
  }
  // Canlı plan: en az bir kez canlıya alınmış ya da kuyruğunda iş olan plan.
  const canliVar = canli.sonCanliyaAlma !== null || canli.kuyruklar.some((k) => k.isler.length > 0);
  if (yerlesim === null) {
    return canliVar
      ? { tur: 'canli', rozet: 'PLAN CANLI', degisiklik: 0, motorFarki: 0, parca: '', uyarilar: ['Plan motorunun yerleşimi okunamadı; motor önerisiyle fark gösterilemiyor.'], metin: CANLI_METNI }
      : { tur: 'bekliyor', rozet: 'CANLIYA ALINMADI', degisiklik: 0, motorFarki: 0, parca: '', uyarilar: [], metin: 'Plan motorunun yerleşimi okunamadı; canlı planla farkı gösterilemiyor.' };
  }
  const f = planFarki(canli, yerlesim, motor?.parcaAdetleri);
  const rotadaKalan = (motor?.emirler ?? []).filter((e) => e.rotaEski).length;
  const bolmeYazilamaz = (motor?.emirler ?? []).flatMap((e) => e.bolmeYazilamaz.map((op) => `${e.emirNo} OP ${String(op)}`));
  const uyarilar = [
    rotadaKalan ? `${String(rotadaKalan)} emir eski rota revizyonundan açıldı; plan yürürlükteki rotanın süreleriyle kurulur.` : '',
    f.emirdeYok.length ? `${String(f.emirdeYok.length)} adım emirde yok, canlıya alınmaz (${ilkUc(f.emirdeYok)}): emir, adım eklenmeden önceki rotadan açıldı.` : '',
    ...yeriYokUyarilari(motor, new Set(canli.planlanacak)),
    bolmeYazilamaz.length
      ? `${String(bolmeYazilamaz.length)} bölünmüş iş canlıya alınmaz (${ilkUc(bolmeYazilamaz)}): adımın adedi plandan okunamadı ya da bir parça bir tam adetten az kaldı; iş kartında parçaları birleştirip yeniden bölün.`
      : '',
  ].filter(Boolean);
  const n = f.yok + f.farkli;
  const parca = [
    f.yok ? `${String(f.yok)} iş canlı planda yok` : '',
    f.farkli ? `${String(f.farkli)} iş canlıda başka sırada, makinede ya da kişide` : '',
  ].filter(Boolean).join(', ');
  if (canliVar || n === 0) return { tur: 'canli', rozet: 'PLAN CANLI', degisiklik: 0, motorFarki: n, parca, uyarilar, metin: n === 0 ? ESKI_CANLI_METNI : CANLI_METNI };
  return { tur: 'bekliyor', rozet: 'CANLIYA ALINMADI', degisiklik: n, motorFarki: 0, parca, uyarilar, metin: 'Onaylanıp canlıya alınana kadar terminal ve Üretim Hazırlık eski planı kullanır.' };
}

function planZamani(z: string): string {
  const t = new Date(z);
  return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function sonCanliyaAlmaMetni(canli: PlanCanliOzeti): string {
  const s = canli.sonCanliyaAlma;
  if (!s) return 'Plan henüz hiç canlıya alınmadı';
  return `Son canlıya alma: ${planZamani(s.zaman)}${s.kisi ? `, ${s.kisi}` : ''}`;
}

// 4101-3 (1 a): şeridin tek satırlık özeti ve "Ayrıntı" maddeleri. "Canlı" sözü tek başına planın güncel olduğunu söylemez: rozet
// canlıya almanın tazeliğini ve motorun bugünkü önerisiyle farkını birlikte söyler. Gün farkı yerel takvimle sayılır.
export type SeritTonu = 'guncel' | 'dun' | 'eski' | 'yok' | 'degisti';
export interface SeritMaddesi { baslik: string | null; metin: string; uyari: boolean }
export interface SeritOzeti { ton: SeritTonu; rozet: string; ana: string; ek: string | null; motor: string | null; planlamaBagi: boolean; maddeler: SeritMaddesi[] }

const NEDIR = 'Terminal ve Üretim Hazırlık\'ın iş sırasıdır. Planlama\'da "Canlıya al" denince değişir; bu ekran planı değiştirmez.';

export function gunFarki(zaman: string, simdi: Date): number | null {
  const t = new Date(zaman);
  if (Number.isNaN(t.getTime())) return null;
  const gun = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((gun(simdi) - gun(t)) / 86_400_000));
}

function kisaZaman(z: string): string {
  const t = new Date(z);
  if (Number.isNaN(t.getTime())) return '';
  const iki = (n: number) => String(n).padStart(2, '0');
  return `${iki(t.getDate())}.${iki(t.getMonth() + 1)} ${iki(t.getHours())}:${iki(t.getMinutes())}`;
}

const gunMetni = (g: number): string => (g === 0 ? 'bugün' : g === 1 ? 'dün' : `${String(g)} gün önce`);

export function seritOzeti(s: SeritDurumu, canli: PlanCanliOzeti, simdi: Date): SeritOzeti {
  const uyarilar: SeritMaddesi[] = s.uyarilar.map((metin) => ({ baslik: null, metin, uyari: true }));
  if (s.tur === 'degisti') return { ton: 'degisti', rozet: 'Plan değişti', ana: s.metin, ek: null, motor: null, planlamaBagi: false, maddeler: [] };
  const nedir: SeritMaddesi = { baslik: 'Canlı plan nedir?', metin: `${NEDIR} ${sonCanliyaAlmaMetni(canli)}.`, uyari: false };
  if (s.tur === 'bekliyor') {
    return {
      ton: 'yok', rozet: 'Canlı plan yok', ana: 'Plan hiç canlıya alınmadı; terminal ve Üretim Hazırlık iş sırası göstermez.', ek: null,
      motor: s.degisiklik > 0 ? `Motor ${String(s.degisiklik)} iş öneriyor` : null, planlamaBagi: s.degisiklik > 0,
      maddeler: [nedir, ...(s.parca ? [{ baslik: 'Motor önerisi', metin: `${s.parca}. Planlama'da canlıya alınınca terminale düşer.`, uyari: false }] : []), ...uyarilar],
    };
  }
  const son = canli.sonCanliyaAlma;
  const gun = son ? gunFarki(son.zaman, simdi) : null;
  const fark = s.motorFarki;
  const ton: SeritTonu = fark > 0 || (gun !== null && gun >= 2) ? 'eski' : gun === 1 ? 'dun' : 'guncel';
  const rozet = ton === 'eski' ? 'Plan güncel değil' : ton === 'dun' ? 'Plan dünden' : 'Plan güncel';
  const ana = son
    ? `Terminaller ${kisaZaman(son.zaman)}'te canlıya alınan planı kullanıyor`
    : 'Terminaller canlı planı kullanıyor; canlıya alma zamanı kayıtlı değil';
  return {
    ton, rozet, ana, ek: gun === null ? null : gunMetni(gun),
    motor: fark > 0 ? `Motor bugün ${String(fark)} işi farklı diziyor` : null, planlamaBagi: fark > 0,
    maddeler: [
      nedir,
      ...(fark > 0 ? [{ baslik: `Motor önerisi ${String(fark)} iş farklı:`, metin: `${s.parca}. Planlama'da öneriyi gözden geçirip canlıya alınca terminale düşer.`, uyari: false }] : []),
      ...uyarilar,
    ],
  };
}
