import type { Islem } from './islemler.ts';

// 4359: silinemeyen malzeme kartının nerede kullanıldığı. Her modül kendi kayıtlarını kendi SQL'iyle sayar ve bu biçimde döner
// (disari.ts `malzemeKartiKullanimi`); malzemeler silme reddinde kablolamadan toplar. `tur` iletideki addır ("rota", "üretim emri"),
// `ornekler` kullanıcının tanıdığı numaralardır (en çok KULLANIM_ORNEK_SAYISI, sıralı), `yol` ekranda açılacak sayfadır (yoksa null).
// `okumaIslemleri` örneğin açtığı sayfanın uç yetkisidir (biri yeter; uç tanımındaki listeyle aynı): kullanıcıda hiçbiri yoksa malzemeler
// örnekleri göndermez, yalnız tür ve sayı kalır.
export interface MalzemeKartiKullanimOrnegi {
  etiket: string;
  yol: string | null;
}

export interface MalzemeKartiKullanimi {
  tur: string;
  adet: number;
  ornekler: MalzemeKartiKullanimOrnegi[];
  okumaIslemleri: readonly [Islem, ...Islem[]];
}

// Okuyucunun dönüşü. `kapsananIzler`, okuyucunun adlandırdığı kart izlerinin `kayit` adlarıdır (malzeme-karti-izi.ts): aynı modülün
// adlandırılmamış izleri "diğer kayıtlar" sayısına girer, böylece okuyucu yeni bir bağı unutsa da ret sayısı eksik kalmaz.
export interface MalzemeKartiKullanimOkumasi {
  kullanim: MalzemeKartiKullanimi[];
  kapsananIzler: string[];
}

export const KULLANIM_ORNEK_SAYISI = 3;
