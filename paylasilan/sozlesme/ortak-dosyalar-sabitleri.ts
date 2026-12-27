import { aramaSade, type KayitTuru } from '../kayit-aramasi.ts';

// 4179 a: belge türü ve ayrıntı alanlarının sabitleri; istemci değer olarak okur (zod taşımaz).
export const BILGI_ALANI_TURLERI = ['metin', 'kayit', 'liste'] as const;
export type BilgiAlaniTuru = (typeof BILGI_ALANI_TURLERI)[number];
// Kayıttan seçilen alanın bağlanabildiği genel arama türleri; seçim kişinin kendi aramasıyla, kendi yetkisiyle yapılır.
export const BAGLANABILIR_KAYITLAR = ['malzeme', 'emir', 'siparis', 'alim', 'talep', 'firma', 'cizim'] as const satisfies readonly KayitTuru[];
export type BaglanabilirKayit = (typeof BAGLANABILIR_KAYITLAR)[number];
export const BILGI_AD_SINIRI = 60;
export const BILGI_METIN_SINIRI = 200;
export const TUR_ALAN_SINIRI = 20;

// Fihrist (kart 5362).
export const FIHRIST_BICIMLERI = ['pdf', 'cizim', 'resim', 'ofis', 'diger'] as const;
export type FihristBicimi = (typeof FIHRIST_BICIMLERI)[number];
export const FIHRIST_SIRALARI = ['ad', 'boyut', 'tarih'] as const;
export type FihristSirasi = (typeof FIHRIST_SIRALARI)[number];
export const FIHRIST_ARAMA_SINIRI = 100;
export const FIHRIST_KELIME_SINIRI = 8;
export const FIHRIST_KELIME_ILETISI = `Aramaya en çok ${FIHRIST_KELIME_SINIRI} kelime yazılır.`;
// Bir istekte açılan klasör, klasör başına dönen dosya ve istekte dönen toplam dosya. Kesilen klasör kalan sayısını taşır.
export const FIHRIST_KLASOR_SINIRI = 300;
export const FIHRIST_KLASOR_DOSYA_SINIRI = 200;
export const FIHRIST_DOSYA_SINIRI = 2000;
export const FIHRIST_SAYFA_BOYU = 50;

// Aranan her kelime dosya adında ya da klasör yolunda geçmelidir; Türkçe harf ve büyük-küçük farkı sayılmaz.
export const fihristKelimeleri = (ara: string): string[] => [...new Set(aramaSade(ara.normalize('NFC')).split(/\s+/).filter((k) => k !== ''))];
