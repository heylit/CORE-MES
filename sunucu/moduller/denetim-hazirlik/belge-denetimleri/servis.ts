import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  BelgeDenetimiAktarCevabi, BelgeDenetimiDurumKaydi, BelgeDenetimiDuzenleKaydi, BelgeDenetimiEkleKaydi, BelgeDenetimiSatiri, BelgeDenetimleriCevabi,
} from '#paylasilan/sozlesme/belge-denetimleri.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { ORTAK_KAYIT_YOLU } from '../kurallar.ts';
import { belgeGetir } from '../sorgular.ts';
import { BELGE_ADLARI, eskiDenetimAdi, eskiDenetimleriOku, gunFarki } from './kurallar.ts';
import type { EskiDenetim } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const ESKIDE_IPTAL = 'Eski kayıtta iptal edilmişti.';

// Eski kayıtta durup buraya kopyalanmamış olanlar; kayıt okunamıyorsa null.
export async function aktarilmayanlar(db: Db): Promise<EskiDenetim[] | null> {
  const hepsi = eskiDenetimleriOku((await belgeGetir(db, ORTAK_KAYIT_YOLU))?.veri ?? null);
  const aktarilan = await sorgular.aktarilanKimlikler(db);
  return hepsi?.filter((d) => d.sorun !== null || !aktarilan.has(d.kimlik)) ?? null;
}
export const belgeDenetimiKayitlari = (db: Db): Promise<BelgeDenetimiSatiri[]> => sorgular.kayitlar(db);

export async function belgeDenetimleri(db: Db, bugun = tesisGunu(new Date())): Promise<BelgeDenetimleriCevabi> {
  const kalan = await aktarilmayanlar(db);
  return {
    bugun, denetimler: await sorgular.kayitlar(db),
    eski: kalan === null ? null : {
      bekleyen: kalan.filter((d) => d.sorun === null).map(eskiDenetimAdi),
      sorunlar: kalan.flatMap((d) => (d.sorun === null ? [] : [{ ad: eskiDenetimAdi(d), neden: d.sorun }])),
    },
  };
}

export async function belgeDenetimiEkle(db: Db, kullanici: Kullanici, g: BelgeDenetimiEkleKaydi): Promise<BelgeDenetimleriCevabi> {
  if (g.ustId !== null) {
    const ust = await sorgular.kilitle(db, g.ustId);
    if (ust === null || ust.sonGun || ust.belge !== g.belge || ust.durum === 'iptal') throw dogrulama('Bağlanacak denetim bulunamadı ya da iptal edildi.', 'ustId');
  }
  const ortak = { belge: g.belge, durum: 'planli', kurulus: g.kurulus, sonuc: null, iptalNedeni: null, kaynakKimligi: null } as const;
  const id = await sorgular.ekle(db, { ...ortak, tur: g.tur, sonGun: g.sonGun, ustId: g.ustId, baslangic: g.baslangic, bitis: g.bitis, aciklama: g.aciklama }, kullanici.id);
  for (const s of g.sonGunler) {
    await sorgular.ekle(db, { ...ortak, tur: s.tur, sonGun: true, ustId: id, baslangic: s.tarih, bitis: s.tarih, aciklama: null }, kullanici.id);
  }
  return belgeDenetimleri(db);
}

async function kilitliOku(db: Db, id: number, surum: number): Promise<BelgeDenetimiSatiri> {
  const d = await sorgular.kilitle(db, id);
  if (d === null) throw bulunamadi('Belge denetimi bulunamadı.');
  if (d.surum !== surum) throw eskiSurum();
  if (d.durum === 'iptal') throw gecersiz('İptal edilen kayıt değiştirilemez; gerekiyorsa yeniden ekleyin.');
  return d;
}

export async function belgeDenetimiDuzenle(db: Db, id: number, g: BelgeDenetimiDuzenleKaydi, bugun = tesisGunu(new Date())): Promise<BelgeDenetimleriCevabi> {
  const d = await kilitliOku(db, id, g.surum);
  if (d.sonGun && g.bitis !== g.baslangic) throw dogrulama('Son gün tek gündür.', 'bitis');
  if (d.durum === 'yapildi' && !d.sonGun && g.baslangic > bugun) throw dogrulama('Yapılmış denetimin günü ileri bir tarih olamaz; yapılmadıysa önce yapıldı işaretini geri alın.', 'baslangic');
  await sorgular.duzenle(db, id, g);
  const kayma = gunFarki(d.baslangic, g.baslangic);
  if (kayma !== 0 && d.durum === 'planli') await sorgular.bagliSonGunleriKaydir(db, id, kayma);
  return belgeDenetimleri(db);
}

export async function belgeDenetimiDurumu(db: Db, id: number, g: BelgeDenetimiDurumKaydi, bugun = tesisGunu(new Date())): Promise<BelgeDenetimleriCevabi> {
  const d = await kilitliOku(db, id, g.surum);
  if (g.durum === 'yapildi') {
    // Teslim son gününden önce yapılabilir; denetim ise günü gelmeden yapılmış olamaz.
    if (!d.sonGun && d.baslangic > bugun) throw gecersiz('Denetimin günü gelmedi; tarihi yanlışsa önce düzenleyin.');
    await sorgular.durumYaz(db, id, { durum: 'yapildi', sonuc: g.sonuc, iptalNedeni: null });
  } else if (g.durum === 'planli') {
    await sorgular.durumYaz(db, id, { durum: 'planli', sonuc: null, iptalNedeni: null });
  } else {
    if (d.durum === 'yapildi') throw gecersiz('Yapılmış denetim iptal edilmez; önce yapıldı işaretini geri alın.');
    await sorgular.durumYaz(db, id, { durum: 'iptal', sonuc: null, iptalNedeni: g.neden });
    await sorgular.bagliSonGunleriIptalEt(db, id, g.neden);
  }
  return belgeDenetimleri(db);
}

// Kopyalar: eski kayıt olduğu gibi kalır. Denetim bağlı son günden önce yazılır; denetimi kopyalanamayan son gün bağsız gelir.
export async function belgeDenetimleriniAktar(db: Db, kullanici: Kullanici): Promise<BelgeDenetimiAktarCevabi> {
  const kalan = await aktarilmayanlar(db);
  if (kalan === null) throw gecersiz('Eski denetim kaydı okunamadı; tarih kopyalanmadı.');
  const kimlikler = await sorgular.aktarilanKimlikler(db);
  let aktarilan = 0;
  for (const d of [...kalan].sort((a, b) => Number(a.sonGun) - Number(b.sonGun))) {
    if (d.sorun !== null || d.belge === null || d.baslangic === null || d.bitis === null) continue;
    const id = await sorgular.ekle(db, {
      belge: d.belge, tur: d.tur, sonGun: d.sonGun, ustId: d.ustKimlik === null ? null : kimlikler.get(d.ustKimlik) ?? null, baslangic: d.baslangic, bitis: d.bitis,
      durum: d.durum, kurulus: d.kurulus, aciklama: d.aciklama, sonuc: d.sonuc, iptalNedeni: d.durum === 'iptal' ? ESKIDE_IPTAL : null, kaynakKimligi: d.kimlik,
    }, kullanici.id);
    if (id === null) continue;
    kimlikler.set(d.kimlik, id);
    aktarilan += 1;
  }
  return { aktarilan, liste: await belgeDenetimleri(db) };
}

function takvimDurumu(d: BelgeDenetimiSatiri, bugun: string): string {
  if (d.durum === 'yapildi') return 'Yapıldı';
  if (d.sonGun) return d.bitis < bugun ? 'Son günü geçti' : 'Son gün';
  return d.bitis < bugun ? 'Sonuç girilmedi' : 'Planlı';
}
export async function belgeDenetimiTakvimi(db: Db, baslangic: string, bitis: string, bugun: string): Promise<TakvimKaydi[]> {
  return (await sorgular.kayitlar(db)).filter((d) => d.durum !== 'iptal' && d.baslangic <= bitis && d.bitis >= baslangic).map((d) => ({
    kaynak: 'denetim', kimlik: `belge-denetimi/${String(d.id)}`, tarih: d.baslangic, no: null, baslik: `${BELGE_ADLARI[d.belge]} · ${d.tur}`, ilgili: d.kurulus,
    durum: takvimDurumu(d, bugun), bitti: d.durum === 'yapildi', ...(d.bitis > d.baslangic ? { bitis: d.bitis } : {}),
  }));
}
