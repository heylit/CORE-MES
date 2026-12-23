import type { Db } from '#cekirdek/db.ts';
import type { DepoBelgesi } from './kurallar.ts';
import { koleksiyonBelgeleri } from './sorgular.ts';

// Bağlamada (Aşama 2) başka modül bu modülün kayıtlarını yalnız buradan okur; yazma dışarı açılmaz.
// Kişiye özel alan (data/users/...) buradan verilmez.
export async function denetimHazirlikKoleksiyonu(db: Db, koleksiyon: string): Promise<DepoBelgesi[]> {
  if (koleksiyon.split('/')[0] === 'data') return [];
  return koleksiyonBelgeleri(db, koleksiyon);
}

// Takvim (891): denetim ve son gün tarihleri; yetkiyi çağıran denetler (denetim-hazirlik.oku).
export { takvimKayitlari } from './servis.ts';

// Eksikler (4881): kalite ve firma kayıtları üst kattadır, okuyucularını kablolama kaydeder (ADR 0006). Yetki ve ayrıntı kuralı buradadır.
export { eksikKaynagiKaydet } from './eksikler/kaynaklar.ts';
// Soru listeleri (4881 D2a): departmanlar üst kattan (ik) gelir.
export { departmanKaynagiKaydet } from './sorular/kaynaklar.ts';
// İç denetimler (4881 D2b): kişinin departmanı üst kattan (ik) gelir.
export { kisiDepartmaniKaynagiKaydet } from './ic-denetimler/kaynaklar.ts';
