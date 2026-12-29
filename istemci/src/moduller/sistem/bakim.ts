import { yedekKonusu, yedekOkunamadiMi } from '#paylasilan/bakim-isleri.ts';
import type { Ayrinti, DiskDurumu, Uyari, UzakBekci } from '#paylasilan/sozlesme/saglik.ts';
import { baytMetni, saglikKararlari, type SaglikTonu } from './saglik-ozeti.ts';

export interface BakimSatiri {
  anahtar: string;
  ad: string;
  ton: SaglikTonu;
  durum: string;
  // En son ne zaman yapıldı; bilinmiyorsa null.
  son: string | null;
  ayrinti: string | null;
  yap: string | null;
  // Kaynak okunamadı: durum "sorun yok" sayılamaz.
  okunamadi: boolean;
}

const BILINMIYOR = { ton: 'pasif', durum: 'Bilinmiyor', okunamadi: true } as const;
const GECE_YEDEGI = 'ayarlar-gece-yedegi';

function diskSatiri(anahtar: string, ad: string, d: DiskDurumu | null | undefined, yap: string | null): BakimSatiri {
  if (d === null || d === undefined) return { anahtar, ad, ...BILINMIYOR, son: null, ayrinti: 'Boş yer okunamadı', yap: 'Sunucuda diskin boş yerine elle bakın.' };
  return {
    anahtar, ad, ton: d.az ? 'uyari' : 'tamam', durum: d.az ? 'Yer azaldı' : 'Yer var', son: null, okunamadi: false,
    ayrinti: `${baytMetni(d.bosBayt)} boş / ${baytMetni(d.toplamBayt)}`, yap: d.az ? yap : null,
  };
}

const BEKCI_KUR = 'Kurmak için kurulum/servis.md belgesinin 5. bölümündeki adımları izleyin.';
const UZAK_BEKCI: Record<UzakBekci['durum'], Pick<BakimSatiri, 'ton' | 'durum' | 'ayrinti' | 'yap'>> = {
  yokluyor: { ton: 'tamam', durum: 'Yokluyor', ayrinti: null, yap: null },
  bilinmiyor: { ton: 'pasif', durum: 'Bekleniyor', ayrinti: 'Sunucu yeni açıldı; ikinci bilgisayar henüz yoklamadı', yap: null },
  sustu: { ton: 'uyari', durum: 'Ses vermiyor', ayrinti: 'İkinci bilgisayar 2 saattir yoklamadı; sunucu kapanırsa haber gelmez', yap: 'İkinci bilgisayarın açık olduğuna ve yoklama görevinin çalıştığına bakın.' },
  'kurulu-degil': { ton: 'pasif', durum: 'Kurulu değil', ayrinti: 'Sunucu bilgisayarı kapanırsa haber veren yok', yap: BEKCI_KUR },
  'ayar-hatali': { ton: 'uyari', durum: 'Ayar hatalı', ayrinti: 'İkinci bilgisayarın adresi kurum içi bir IP değil', yap: BEKCI_KUR },
};

// Bakım işlerinin tek listesi. Eşikler ve uyarılar sunucunundur; "ne yapmalı" karar metinlerinden gelir ki iki yerde ayrı söylenmesin.
export function bakimSatirlari(a: Ayrinti): BakimSatiri[] {
  const kararlar = saglikKararlari(a);
  const uyari = (kosul: (u: Uyari) => boolean) => {
    const sira = a.uyarilar.findIndex(kosul);
    const u = a.uyarilar[sira];
    return u === undefined ? null : { ileti: u.ileti, yap: kararlar[sira]?.oneri ?? null };
  };
  const yedekle = (konu: ReturnType<typeof yedekKonusu>) => uyari((u) => u.tur === 'yedek' && yedekKonusu(u.ileti) === konu);

  const yedek = yedekle('yedek');
  const gece = a.isler.find((i) => i.ad === GECE_YEDEGI);
  const yedekSon = gece?.sonSonuc === 'tamam' ? gece.sonBitis : null;
  const deneme = a.geriYuklemeDenemesi ?? null;
  const denemeUyarisi = yedekle('deneme');
  const koruma = a.gunIciKoruma;
  const arsiv = yedekle('arsiv');
  const kopya = yedekle('dis-kopya');
  const wal = koruma?.walArsivi ?? null;
  const sonKopya = koruma?.sonBasariliDisKopya?.zaman ?? null;
  const hatali = a.isler.filter((i) => i.sonSonuc === 'hata').length;
  const is = uyari((u) => u.tur === 'is');
  const disk = uyari((u) => u.tur === 'disk')?.yap ?? null;

  return [
    yedek === null ? { anahtar: 'yedek', ad: 'Gece yedeği', ton: 'tamam', durum: 'Alınıyor', son: yedekSon, ayrinti: null, yap: null, okunamadi: false }
      : yedekOkunamadiMi(yedek.ileti) ? { anahtar: 'yedek', ad: 'Gece yedeği', ...BILINMIYOR, son: null, ayrinti: yedek.ileti, yap: yedek.yap }
        : { anahtar: 'yedek', ad: 'Gece yedeği', ton: 'hata', durum: /^Son yedek/.test(yedek.ileti) ? 'Eskidi' : 'Alınmıyor', son: yedekSon, ayrinti: yedek.ileti, yap: yedek.yap, okunamadi: false },
    denemeUyarisi !== null
      ? {
        anahtar: 'deneme', ad: 'Yedekten geri dönme denemesi', ton: deneme?.sonuc === 'basarisiz' ? 'hata' : 'uyari', durum: deneme === null ? 'Denenmedi' : deneme.sonuc === 'basarisiz' ? 'Başarısız' : 'Eskidi',
        son: deneme?.zaman ?? null, ayrinti: denemeUyarisi.ileti, yap: denemeUyarisi.yap, okunamadi: false,
      }
      : deneme === null ? { anahtar: 'deneme', ad: 'Yedekten geri dönme denemesi', ...BILINMIYOR, son: null, ayrinti: 'Deneme kaydı okunamadı', yap: 'Sistem Ayarları > Bakım > Yedekler bölümünde yedek klasörünü kontrol edin.' }
        : { anahtar: 'deneme', ad: 'Yedekten geri dönme denemesi', ton: 'tamam', durum: 'Başarılı', son: deneme.zaman, ayrinti: null, yap: null, okunamadi: false },
    arsiv !== null ? { anahtar: 'arsiv', ad: 'Gün içi koruma', ton: 'uyari', durum: 'Bakılmalı', son: wal?.sonArsivZamani ?? null, ayrinti: arsiv.ileti, yap: arsiv.yap, okunamadi: false }
      : wal === null ? { anahtar: 'arsiv', ad: 'Gün içi koruma', ...BILINMIYOR, son: null, ayrinti: 'Veritabanı arşivi okunamadı', yap: 'Arşiv klasörüne sunucuda elle bakın.' }
        : { anahtar: 'arsiv', ad: 'Gün içi koruma', ton: wal.acik ? 'tamam' : 'pasif', durum: wal.acik ? 'Çalışıyor' : 'Kapalı', son: wal.sonArsivZamani, okunamadi: false,
          ...(wal.acik ? { ayrinti: null, yap: null } : { ayrinti: 'Kurulmadı; disk bozulursa son gece yedeğinden sonraki kayıtlar gider', yap: 'Kurmak için kurulum/yedek.md belgesindeki adımları izleyin.' }),
        },
    kopya !== null ? { anahtar: 'dis-kopya', ad: 'Şifreli dış kopya', ton: 'uyari', durum: 'Bakılmalı', son: sonKopya, ayrinti: kopya.ileti, yap: kopya.yap, okunamadi: false }
      : sonKopya === null ? { anahtar: 'dis-kopya', ad: 'Şifreli dış kopya', ton: 'pasif', durum: 'Kayıt yok', son: null, ayrinti: 'Bina dışına alınmış kopya kaydı yok', yap: 'Kopyayı kurulum/yedek.md belgesindeki komutla alın.', okunamadi: false }
        : { anahtar: 'dis-kopya', ad: 'Şifreli dış kopya', ton: 'tamam', durum: 'Alındı', son: sonKopya, ayrinti: null, yap: null, okunamadi: false },
    diskSatiri('vt-disk', 'Veritabanı diski', a.veritabaniDiski, disk),
    diskSatiri('yedek-disk', 'Yedek diski', a.yedekDiski, disk),
    {
      anahtar: 'isler', ad: 'Otomatik işler', ton: hatali > 0 ? 'hata' : is === null ? 'tamam' : 'uyari', son: null, okunamadi: false,
      durum: hatali > 0 ? `${String(hatali)} iş hata verdi` : is === null ? 'Sorunsuz' : 'Geciken iş var', ayrinti: `Toplam ${String(a.isler.length)} iş`, yap: is?.yap ?? null,
    },
    ...(a.uzakBekci === undefined ? [] : [{ anahtar: 'uzak-bekci', ad: 'Sunucu kapalı haberi', son: a.uzakBekci.son, okunamadi: false, ...UZAK_BEKCI[a.uzakBekci.durum] }]),
  ];
}
