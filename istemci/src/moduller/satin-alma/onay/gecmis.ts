import { sonTalepOnayi } from '../merkez/talep-onayi.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';

// 4421 SAT-V6: "Tüm onaylar" satırları Onaylar sayfasının zaten yüklediği taleplerden türetilir (yeni uç yok). Üç onay türü:
// karar onayı (karar kaydının onayları), sipariş onayı (öneri; onayı "Sipariş onayı" notlu onay kaydı, reti hareket metni) ve
// sipariş değişikliği (değişiklik geçmişi). 4420: talep onayı (talebin kendi onay defteri; her onay ve ret satır, son kaydı gönder olan
// talep bekleyen; ret sonrası yeniden gönderim yeni bekleyendir). Bekleyenler: onaydaki karar ve onaya düşen öneri.
export type OnayTuru = 'talep' | 'karar' | 'siparis' | 'degisiklik';
export type OnayDurumu = 'bekliyor' | 'onaylandi' | 'reddedildi' | 'kaldirildi';
export interface OnayGecmisiSatiri {
  anahtar: string; tur: OnayTuru; talepId: string; talepNo: string; baslik: string;
  /** Talep onayında hangi onay; 1. onay planlamanındır. */
  sira?: 'planlama' | 'onay';
  /** TL, KDV hariç; hesaplanamazsa null. */
  tutar: number | null;
  /** 4920: bekleyen öneride onaylı (önceki) tutar; başka satırda yok. */
  eskiTutar?: number | null;
  gonderenAdi: string | null;
  /** Onaya düşüş anı (ms); bilinmiyorsa null. */
  gonderim: number | null;
  durum: OnayDurumu; kararVerenAdi: string | null; vekaletenAdi: string | null;
  /** Dört göz kapalıyken talep edenin kendi talep onayı (4577). */
  dortGozsuz?: boolean;
  /** 4661 D2: kararı verenin kendi kararını onayladığı kayıt. */
  kendi?: boolean;
  /** Karar anı (ms); bekleyende null. */
  karar: number | null;
  not: string;
}
export interface GecmisOrtami {
  /** Kararın bugünkü TL toplamı (merkezin hesabı); yoksa null. */
  kararTutari: (r: PurchaseRequest) => number | null;
  /** Karar onayda ve son kaydı onay değil. */
  kararBekliyor: (r: PurchaseRequest) => boolean;
  ad: (kisi: string) => string;
}

// Sunucu metinleri (satin-alma kurallar.ts SIPARIS_RET_ONEKI, servis.ts sipariş onayı notu ve vekaleten eki) ile aynı.
export const SIPARIS_RET_ONEKI = 'Onaya düşen sipariş reddedildi';
export const SIPARIS_ONAY_NOTU = 'Sipariş onayı';

const notSonrasi = (metin: string, onek: string): string => (metin.startsWith(`${onek}: `) ? metin.slice(onek.length + 2) : '');
const gun = (t: string): number | null => (t ? Date.parse(`${t}T00:00:00`) : null);

// Sipariş reti hareketi: "<önek> (öneren X)[ (vekaleten Y adına)][: not]".
export function siparisRetiCoz(metin: string): { oneren: string | null; vekaleten: string | null; not: string } | null {
  if (!metin.startsWith(SIPARIS_RET_ONEKI)) return null;
  const m = /^ \(öneren (.*?)\)(?: \(vekaleten (.*?) adına\))?(?:: ([\s\S]*))?$/.exec(metin.slice(SIPARIS_RET_ONEKI.length));
  return m ? { oneren: m[1] ?? null, vekaleten: m[2] ?? null, not: m[3] ?? '' } : { oneren: null, vekaleten: null, not: '' };
}

export function onayGecmisi(talepler: readonly PurchaseRequest[], o: GecmisOrtami): OnayGecmisiSatiri[] {
  const satirlar: OnayGecmisiSatiri[] = [];
  for (const r of talepler) {
    const ortak = { talepId: r.id, talepNo: r.no, baslik: r.title };
    // Talep onayı: her karar satırının göndereni ondan önceki son gönderimdir. Verilen 1. onay da gönderim satırıdır: kendi kararı olarak
    // yazılır, 2. onayın göndereni talebi gönderen kalır, bekleme süresi 1. onaydan başlar.
    let gonderen: { ad: string | null; an: number; kisiId: number } | null = null;
    for (const x of r.talepOnaylari ?? []) {
      // Onaysız talebin düzenlenmesi karar değildir.
      if (x.onayKaldirma === 'duzenleme') continue;
      const planlamaOnayi = x.tur === 'gonder' && x.asama === 'planlama';
      if (x.tur === 'gonder' && !planlamaOnayi) { gonderen = { ad: x.kisiAdi, an: Date.parse(x.zaman), kisiId: x.kisiId }; continue; }
      satirlar.push({
        ...ortak, anahtar: `t:${String(x.id)}`, tur: 'talep', sira: x.asama === 'planlama' ? 'planlama' : 'onay', tutar: null, gonderenAdi: gonderen?.ad ?? null, gonderim: gonderen?.an ?? null,
        durum: x.onayKaldirma === 'kaldirma' ? 'kaldirildi' : x.tur === 'onay' || planlamaOnayi ? 'onaylandi' : 'reddedildi', kararVerenAdi: x.kisiAdi, vekaletenAdi: x.vekaletenAdi, karar: Date.parse(x.zaman), not: x.notlar,
        dortGozsuz: x.dortGozsuz === true, ...(planlamaOnayi && gonderen?.kisiId === x.kisiId && x.vekaletenAdi === null ? { kendi: true } : {}),
      });
      if (planlamaOnayi) gonderen = { ad: gonderen?.ad ?? x.kisiAdi, an: Date.parse(x.zaman), kisiId: gonderen?.kisiId ?? x.kisiId };
    }
    const son = sonTalepOnayi(r);
    if (r.status === 'reqApproval' && son?.tur === 'gonder') {
      satirlar.push({
        ...ortak, anahtar: `tb:${r.id}`, tur: 'talep', sira: son.asama === 'planlama_bekliyor' ? 'planlama' : 'onay', tutar: null, gonderenAdi: gonderen?.ad ?? son.kisiAdi, gonderim: Date.parse(son.zaman),
        durum: 'bekliyor', kararVerenAdi: null, vekaletenAdi: null, karar: null, not: '',
      });
    }
    const a = r.award;
    const kararTutari = a ? o.kararTutari(r) : null;
    for (const x of a?.approvals ?? []) {
      const siparis = x.note === SIPARIS_ONAY_NOTU || x.note.startsWith(`${SIPARIS_ONAY_NOTU}: `);
      satirlar.push({
        ...ortak, anahtar: `o:${x.id}`, tur: siparis ? 'siparis' : 'karar', tutar: siparis ? null : kararTutari,
        gonderenAdi: siparis ? null : a?.by || null, gonderim: null, durum: x.decision === 'approved' ? 'onaylandi' : 'reddedildi',
        kararVerenAdi: x.name || o.ad(x.by) || null, vekaletenAdi: x.vekaleten ?? null, karar: x.at,
        not: siparis ? notSonrasi(x.note, SIPARIS_ONAY_NOTU) : x.note,
        ...(!siparis && x.decision === 'approved' && !!a?.kararVerenId && x.by === a.kararVerenId ? { kendi: true } : {}),
      });
    }
    for (const h of r.log) {
      const ret = siparisRetiCoz(h.t);
      if (ret === null) continue;
      satirlar.push({
        ...ortak, anahtar: `h:${h.id}`, tur: 'siparis', tutar: null, gonderenAdi: ret.oneren, gonderim: null, durum: 'reddedildi',
        kararVerenAdi: o.ad(h.by) || null, vekaletenAdi: ret.vekaleten, karar: h.at, not: ret.not,
      });
    }
    for (const g of Object.values(r.siparisGecmisi ?? {})) {
      for (const d of g.degisiklikler ?? []) {
        if (d.sonuc !== 'onaylandi' && d.sonuc !== 'reddedildi') continue;
        satirlar.push({
          ...ortak, anahtar: `d:${d.id}`, tur: 'degisiklik', tutar: d.sonraTutar === null ? null : Number(d.sonraTutar), gonderenAdi: d.yapanAdi,
          gonderim: null, durum: d.sonuc, kararVerenAdi: d.onaylayanAdi, vekaletenAdi: d.vekaletenAdi ?? null, karar: Date.parse(d.zaman), not: d.kararNotu,
        });
      }
    }
    if (a && o.kararBekliyor(r)) {
      satirlar.push({
        ...ortak, anahtar: `k:${r.id}`, tur: 'karar', tutar: kararTutari, gonderenAdi: a.by || null, gonderim: gun(a.decidedAt),
        durum: 'bekliyor', kararVerenAdi: null, vekaletenAdi: null, karar: null, not: '',
      });
    }
    const on = r.siparisOnerisi;
    if (on) {
      satirlar.push({
        ...ortak, anahtar: `s:${r.id}`, tur: on.tur === 'siparis-degistir' ? 'degisiklik' : 'siparis', tutar: on.yeniTutar, eskiTutar: on.onayliTutar,
        gonderenAdi: on.onerenAdi || null, gonderim: on.zaman, durum: 'bekliyor', kararVerenAdi: null, vekaletenAdi: null, karar: null, not: on.gerekce,
      });
    }
  }
  // Bekleyenler önce (en eski bekleyen en üstte), sonra kararlar yeniden eskiye.
  return satirlar.sort((x, y) => (x.durum === 'bekliyor') !== (y.durum === 'bekliyor') ? (x.durum === 'bekliyor' ? -1 : 1)
    : x.durum === 'bekliyor' ? (x.gonderim ?? 0) - (y.gonderim ?? 0) : (y.karar ?? 0) - (x.karar ?? 0));
}

/** Gönderimden bu yana geçen takvim günü: kararın gönderimi yalnız gün taşır, saat farkı yuvarlanırsa bugünkü karar bir günlük görünür. */
export function gunFarki(a: number, b: number): number {
  const gunBasi = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((gunBasi(b) - gunBasi(a)) / 86_400_000));
}
export const beklemeMetni = (gonderim: number, simdi: number): string => { const g = gunFarki(gonderim, simdi); return g === 0 ? 'Bugün gönderildi, bekliyor' : `${String(g)} gündür bekliyor`; };
export const kararSuresi = (gonderim: number, karar: number): string => { const g = gunFarki(gonderim, karar); return g === 0 ? 'aynı gün' : `${String(g)} gün`; };

export interface GecmisSuzgeci { durum: 'hepsi' | OnayDurumu; tur: 'hepsi' | OnayTuru; bas: string; son: string; yalnizVekaleten: boolean }
// Tarih aralığı karar gününe uygulanır; bekleyen her zaman kalır. Boş uç sınırsızdır. Gün yerel takvimdir.
export function gecmisSuz(satirlar: readonly OnayGecmisiSatiri[], s: GecmisSuzgeci): OnayGecmisiSatiri[] {
  const yerelGun = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  return satirlar.filter((x) => {
    if (s.durum !== 'hepsi' && x.durum !== s.durum) return false;
    if (s.tur !== 'hepsi' && x.tur !== s.tur) return false;
    if (s.yalnizVekaleten && x.vekaletenAdi === null) return false;
    if (x.durum === 'bekliyor' || x.karar === null) return true;
    const g = yerelGun(x.karar);
    return (s.bas === '' || g >= s.bas) && (s.son === '' || g <= s.son);
  });
}
