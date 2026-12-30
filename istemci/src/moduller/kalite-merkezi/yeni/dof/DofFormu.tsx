import { denetimDofuMu } from '#paylasilan/denetim-dofu.ts';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { AdimliForm, type FormVerisi, type KmAdim, type KmAlan } from '../AdimliForm.tsx';
import { Ekler } from '../Ekler.tsx';
import { ayEkle, bugun } from '../kurallar.ts';
import { D8, KAPALI } from '../sabitler.ts';
import type { Dof } from '../tipler.ts';
import { siradakiNo, useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { DenetimKaynagi } from './DenetimDofu.tsx';
import { DofBelgesi } from './DofBelgesi.tsx';
import {
  DOF_DURUMLARI, DOF_TURLERI, dofSorunlari, ETKINLIKLER, kapamaYetkisiGerekir, kapanisHatasi, kayitGovdesi, KOK_NEDEN_YONTEMLERI,
} from './dof-kurallari.ts';

export function dofAlanlari(veri: KmVerisi, yetki: KmYetkisi, rec: Dof | null): KmAlan[] {
  // Kapama kalite mühendisinindir: yetkisi olmayana "Kapalı" seçeneği gösterilmez. Denetim bulgusunun DÖF'ü kendi penceresinden kapanır.
  const durumlar = (yetki.kapat && !denetimDofuMu(rec)) || rec?.durum === KAPALI ? DOF_DURUMLARI : DOF_DURUMLARI.filter((d) => d !== KAPALI);
  return [
    { k: 'no', etiket: 'DÖF no', zorunlu: true, varsayilan: () => siradakiNo(veri.capa, 'DOF') },
    { k: 'ncrRef', etiket: 'İlgili NCR', tur: 'secim', secenekler: [['', '—'], ...veri.ncr.map((n) => [n._id, `${n.no ?? ''} ${n.parcaNo ?? ''}`] as const)] },
    { k: 'acilis', etiket: 'Açılış', tur: 'tarih', zorunlu: true, varsayilan: bugun },
    { k: 'termin', etiket: 'Termin', tur: 'tarih', zorunlu: true, varsayilan: () => ayEkle(bugun(), 1) },
    { k: 'baslik', etiket: 'Problem başlığı', zorunlu: true, genis: 'yarim' },
    { k: 'sorumlu', etiket: 'Sorumlu', zorunlu: true, liste: 'kisi' },
    { k: 'tur', etiket: 'Tür', tur: 'secim', secenekler: DOF_TURLERI, varsayilan: DOF_TURLERI[0] },
    { k: 'yontem', etiket: 'Kök neden yöntemi', tur: 'secim', secenekler: KOK_NEDEN_YONTEMLERI, varsayilan: KOK_NEDEN_YONTEMLERI[0] },
    {
      k: 'adim', etiket: 'Tamamlanan 8D adımı', tur: 'secim', genis: 'yarim', varsayilan: 0,
      secenekler: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, i ? `D${i}: ${D8[i - 1] ?? ''}` : 'Başlanmadı'] as const),
    },
    { k: 'durum', etiket: 'Durum', tur: 'secim', secenekler: durumlar, varsayilan: DOF_DURUMLARI[0] },
    { k: 'kokNeden', etiket: 'Kök neden: oluşma ve kaçma nedeni', tur: 'cokSatir', genis: 'tam' },
    { k: 'aksiyon', etiket: 'Kalıcı aksiyonlar', tur: 'cokSatir', genis: 'tam' },
    { k: 'etkinlik', etiket: 'Etkinlik doğrulaması', tur: 'secim', genis: 'yarim', secenekler: ETKINLIKLER, varsayilan: ETKINLIKLER[0] },
    { k: 'etkinlikKanit', etiket: 'Doğrulama kanıtı (veri, süre, numune)', genis: 'yarim' },
  ];
}

const NCR_DOF_ACILDI = 'DÖF açıldı';

interface Ozellikler {
  veri: KmVerisi;
  yetki: KmYetkisi;
  rec: Dof | null;
  on?: Record<string, unknown>;
  kapat: () => void;
}

// DÖF / 8D kaydı (uygulamadaki openCapa): üç adım, ekler üçüncü adımda; NCR'den açılınca NCR "DÖF açıldı" olur.
export function DofFormu(p: Ozellikler) {
  return <AcikKayit veri={p.veri} kol="capa" acilan={p.rec}>{(a) => <DofIcerigi {...p} acik={a} />}</AcikKayit>;
}

function DofIcerigi({ veri, yetki, acik, on, kapat }: Omit<Ozellikler, 'rec'> & { acik: AcikKayitDegeri<Dof> }) {
  const komut = useKmKomutu(yetki.rol);
  const { bildir } = useBildirim();
  const { kayit: rec, kimlik: rid } = acik;

  const denetimden = denetimDofuMu(rec);

  const adimlar: KmAdim[] = [
    { baslik: 'Problem', alanlar: ['no', 'ncrRef', 'acilis', 'termin', 'baslik', 'sorumlu', 'tur'], ipucu: 'İlgili NCR seçilirse kayıtlar birbirine bağlanır.',
      ...(denetimden ? { icerik: () => <DenetimKaynagi c={rec ?? {}} /> } : {}) },
    {
      baslik: 'Kök neden', alanlar: ['yontem', 'kokNeden'],
      ipucu: 'Oluşma nedenini (neden oldu) ve kaçma nedenini (neden yakalanmadı) ayrı ayrı yazın. "Operatör hatası" kök neden değildir.',
    },
    {
      baslik: 'Aksiyon ve doğrulama', alanlar: ['aksiyon', 'adim', 'etkinlik', 'etkinlikKanit', 'durum'], ipucu: denetimden
        ? 'Denetim bulgusunu Genel Müdür ya da yardımcısı kapatır. 8 adım, kök neden, kalıcı aksiyon, "Etkin" doğrulama ve kanıt (yazı ya da ek) tamamlanınca onlara görev gider.'
        : 'Kapatmak için: 8 adım tamam, kök neden dolu, etkinlik "Etkin".',
      icerik: (d) => <Ekler veri={veri} yetki={yetki} kol="capa" kimlik={rid} no={String(d.no ?? rec?.no ?? '')} />,
    },
  ];

  const kaydet = async (d: FormVerisi) => {
    const kayit = kayitGovdesi({ ...(rec ?? {}), ...d, _id: rid } as Dof, bugun());
    if (kapamaYetkisiGerekir(kayit, rec) && !yetki.kapat) { bildir('hata', 'DÖF kapama kalite mühendisi yetkisi ister.'); return false; }
    const hata = kapanisHatasi(kayit);
    if (hata) { bildir('hata', hata); return false; }
    const { surum } = await komut.kaydet('capa', kayit);
    // DÖF ile uygunsuzluk iki ayrı kayıttır: uygunsuzluk yazılamazsa DÖF yine kaydedilmiştir; yeniden Kaydet ekrandaki güncel uygunsuzluğu yazar.
    const n = acik.yeniAcildi && kayit.ncrRef ? veri.ncr.find((x) => x._id === kayit.ncrRef) : undefined;
    if (n && n.durum !== KAPALI && n.durum !== NCR_DOF_ACILDI) {
      try {
        await komut.kaydet('ncr', { ...n, durum: NCR_DOF_ACILDI });
      } catch (e) {
        acik.al({ ...kayit, _surum: surum });
        bildir('hata', `DÖF kaydedildi ama ${n.no ?? 'uygunsuzluk'} güncellenemedi (${hataIletisi(e, 'bilinmeyen hata')}). DÖF'ü yeniden kaydedin.`);
        return false;
      }
    }
    bildir('tamam', acik.yeniAcildi ? 'DÖF açıldı' : 'DÖF güncellendi');
    kapat();
    return true;
  };

  return (
    <AdimliForm
      baslik={rec ? `${rec.no ?? ''} düzenle` : 'DÖF / 8D aç'}
      alanlar={dofAlanlari(veri, yetki, rec)}
      ilk={rec ?? (on ? { ...on } : null)}
      adimlar={adimlar}
      kaydet={kaydet}
      denetle={(d) => dofSorunlari(d).map((s) => ({ metin: s.metin, adim: 2 }))}
      onizleme={(d) => <DofBelgesi veri={veri} c={d} />}
      gecmis={rec ? { kol: 'capa', kimlik: rec._id } : null}
      taslak="capa"
      kapat={kapat}
      yenile={acik.yenile}
    />
  );
}
