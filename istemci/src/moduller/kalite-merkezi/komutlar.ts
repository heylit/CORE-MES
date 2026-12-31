import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K genel komutları (1238, 1230 a): her biri kayıt penceresini açar, alanlar adresle dolu gelir (yeni/KaliteMerkeziYeni.tsx
// adrestenGecis); kayıt ekranda onaylanır. İşlem, ekrandaki düğmenin istediği işlemdir.
export const komutlar: readonly Komut[] = [
  {
    anahtar: 'kalite-ncr-yeni', sira: 10, baslik: 'Yeni uygunsuzluk (NCR)', aciklama: 'Uygunsuzluk kaydı penceresini açar.',
    sozcukler: ['ncr', 'uygunsuz parça'], simge: 'alert', yol: '/kalite-merkezi/uygunsuzluklar?yeni=1', islem: 'kalite-merkezi.yaz', kisa: 'Uygunsuz parça',
  },
  {
    anahtar: 'kalite-dof-yeni', sira: 20, baslik: 'Yeni DÖF / 8D', aciklama: 'Düzeltici ve önleyici faaliyet kaydını açar.',
    sozcukler: ['capa', 'düzeltici faaliyet'], simge: 'wrench', yol: '/kalite-merkezi/uygunsuzluklar?yeni=1&tur=dof', islem: 'kalite-merkezi.yaz', kisa: 'Yeni DÖF',
  },
  {
    anahtar: 'kalite-giris-muayenesi', sira: 30, baslik: 'Giriş muayenesi yap', aciklama: 'Muayene kaydını giriş türüyle açar.',
    sozcukler: ['muayene', 'mal kabul kontrolü'], simge: 'eye', yol: '/kalite-merkezi/kayitlar?yeni=1&tur=muayene&muayeneTuru=Giri%C5%9F', islem: 'kalite-merkezi.yaz', kisa: 'Giriş kontrol', sayac: { kaynak: 'kalite-merkezi-giris-is', kalem: 'giris' },
  },
  {
    anahtar: 'kalite-lot-kabul', sira: 40, baslik: 'Emrin kalite kontrolü', aciklama: 'Emri seçin: kontrol planı, ölçüm ve kontrol lotu kararı içindedir.',
    sozcukler: ['lot kabul', 'aql', 'numune'], simge: 'scan', yol: '/kalite-merkezi/is-emirleri', islem: 'kalite-merkezi.oku', kisa: 'Emir kontrolü',
  },
  {
    anahtar: 'kalite-hatali-karar', sira: 50, baslik: 'Hatalı parça kararı ver', aciklama: 'Karar bekleyen hatalı parçaların listesini açar.',
    sozcukler: ['hatalı', 'rework', 'hurda'], simge: 'clipboard-check', yol: '/kalite-merkezi/hatali-parcalar', islem: 'kalite-merkezi.onayla', kisa: 'Hatalı karar', sayac: { kaynak: 'kalite-merkezi-hatali-is', kalem: 'hatali' },
  },
];
