import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { adSoyad } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { PersonelFormu } from '../personel/index.tsx';
import { ikSabitleri, motorKur, type IkMotoru } from '../motor.ts';
import type { Aday, Egitim, Gorusme, Performans, Pozisyon } from '../tipler.ts';
import { ikAnahtarlari, useIkDeposu, useIkKomutu } from '../veri.ts';
import {
  ADAY_ALANLARI, bolumAlanlari, EGITIM_ALANLARI, GORUSME_ALANLARI, PERFORMANS_ALANLARI, POZISYON_ALANLARI, type AdayBolumu, type GorusmeBolumu,
} from './alanlar.ts';
import { adayAdi, gorusmeSonrasiAsama, gunEkle, ISE_ALINDI, iseGirisTaslagi, kisaGorusmeZamani, kvkkEngeli, REDDEDILDI, satirlar } from './kurallar.ts';
import { ADAY_DUZENI, EGITIM_DUZENI, GORUSME_DUZENI, PERFORMANS_DUZENI, POZISYON_DUZENI } from './duzenler.ts';
import { KayitFormu } from './KayitFormu.tsx';
import { adayBul, bugun, pozisyonBul, type FormBaglami } from './parcalar.tsx';

/* ---------------- Performans ---------------- */

export interface PerformansFormuOzellikleri { o: IkEkranOzellikleri; acik: boolean; kayit: Performans | null; onDolu: Partial<Performans>; kapat: () => void }

export function PerformansFormu({ o, acik, kayit, onDolu, kapat }: PerformansFormuOzellikleri) {
  if (!acik) return null;
  return (
    <KayitFormu<Performans>
      b={{ depo: o.depo, motor: o.motor }} baslik={kayit ? 'Değerlendirmeyi düzenle' : 'Yeni değerlendirme'} alanlar={PERFORMANS_ALANLARI}
      duzen={PERFORMANS_DUZENI} kayit={kayit} onDolu={onDolu} tur="perf" yeni={(id) => ({ id, kind: 'perf' })} kapat={kapat}
    />
  );
}

/* ---------------- Eğitim ---------------- */

export function EgitimFormu({ o, kayit, kapat }: { o: IkEkranOzellikleri; kayit: Egitim | null; kapat: () => void }) {
  return (
    <KayitFormu<Egitim>
      b={{ depo: o.depo, motor: o.motor }} baslik={kayit ? `${kayit.ad ?? 'Eğitim'}: düzenle` : 'Eğitim ekle'} alanlar={EGITIM_ALANLARI}
      duzen={EGITIM_DUZENI} kayit={kayit} tur="train" yeni={(id) => ({ id, kind: 'train' })} kapat={kapat}
    />
  );
}

/* ---------------- Pozisyon ---------------- */

// İlan kodu boşsa motor verir (bugünkü kural); yeni pozisyon taslak ve yayınsız başlar.
function PozisyonKaydi({ b, kayit, onDolu, kapat, kaydedildi }: { b: FormBaglami; kayit: Pozisyon | null; onDolu: Partial<Pozisyon>; kapat: () => void; kaydedildi?: ((j: Pozisyon) => void) | undefined }) {
  const sorgu = useQueryClient();
  // Kod eldeki listeden sıradakidir: ikinci basışta aynısı gider. Başkası araya girip aldıysa liste yenilenir, sonraki basış yenisini verir.
  const kod = useRef<string | null>(null);
  const gun = bugun();
  const ims = b.depo.ben.secenekler.isMerkezleri;
  const tekMerkez = ims.length === 1 && ims[0] ? { isMerkeziId: ims[0].id } : {};
  return (
    <KayitFormu<Pozisyon>
      b={b} baslik={kayit ? `${kayit.baslik ?? 'Pozisyon'}: düzenle` : 'Pozisyon aç'} alanlar={POZISYON_ALANLARI} duzen={POZISYON_DUZENI} kayit={kayit} tur="job"
      onDolu={{ sonBasvuru: gunEkle(gun, 30), ...tekMerkez, ...onDolu } as Partial<Pozisyon>}
      yeni={(id) => ({ id, kind: 'job', durum: 'Taslak', yayinlar: {}, acilis: gun })}
      once={(j) => { if (j.ilanKodu || !b.motor) return j; kod.current ??= String(b.motor.newJobCode()); return { ...j, ilanKodu: kod.current }; }}
      reddedildi={(h) => { if (h.govde.alan === 'govde.ilanKodu') { kod.current = null; void sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri }); } }}
      bildirim={kayit ? undefined : 'Pozisyon oluşturuldu. İlan metnini kontrol edip kanallara yayınlayın.'}
      kapat={kapat} sonra={(j) => { kaydedildi?.(j); }}
    />
  );
}

export function PozisyonDuzenle({ o, kayit, onDolu = {}, kapat, kaydedildi }: { o: IkEkranOzellikleri; kayit: Pozisyon | null; onDolu?: Partial<Pozisyon>; kapat: () => void; kaydedildi?: (j: Pozisyon) => void }) {
  return <PozisyonKaydi b={{ depo: o.depo, motor: o.motor }} kayit={kayit} onDolu={onDolu} kapat={kapat} kaydedildi={kaydedildi} />;
}

// Parçalar arası (sözleşme): P1 "Yerine pozisyon aç" ön dolu açar; depo ve motor buradan okunur.
export interface PozisyonFormuOzellikleri { acik: boolean; onDolu: Partial<Pozisyon>; kapat: () => void; kaydedildi?: (j: Pozisyon) => void }
export function PozisyonFormu({ acik, onDolu, kapat, kaydedildi }: PozisyonFormuOzellikleri) {
  const { data: depo } = useIkDeposu();
  const motor = useMemo<IkMotoru | null>(() => (depo ? motorKur([...depo.kayitlar.values()], depo.ayarlar) : null), [depo]);
  if (!acik || !depo) return null;
  return <PozisyonKaydi b={{ depo, motor }} kayit={null} onDolu={onDolu} kapat={kapat} kaydedildi={kaydedildi} />;
}

/* ---------------- Aday ---------------- */

export function AdayFormu({ o, kayit, bolumler, onDolu = {}, baslik, kapat, kaydedildi, ret }: {
  o: IkEkranOzellikleri; kayit: Aday | null; bolumler: readonly AdayBolumu[]; onDolu?: Partial<Aday>; baslik?: string; kapat: () => void;
  kaydedildi?: (a: Aday) => void; ret?: boolean;
}) {
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  const gun = bugun();
  // Ret: aşama Reddedildi ve ret tarihi; adayın planlı görüşmeleri iptal edilir (bugünkü kural).
  const sonra = async (a: Aday) => {
    if (ret) {
      const planli = o.depo.tur('intv').filter((g) => g.candId === a.id && g.durum === 'Planlandı');
      for (const g of planli) await komut.kaydet({ ...g, durum: 'İptal' });
      if (planli.length) bildir('bilgi', `${planli.length} planlı görüşme iptal edildi.`);
    }
    kaydedildi?.(a);
  };
  return (
    <KayitFormu<Aday>
      b={{ depo: o.depo, motor: o.motor }} baslik={baslik ?? (kayit ? `${adayAdi(kayit)}: düzenle` : 'Aday ekle')}
      alanlar={bolumAlanlari(ADAY_ALANLARI, bolumler)} duzen={bolumler.length > 1 ? ADAY_DUZENI : undefined} tur="cand" kayit={kayit} onDolu={onDolu}
      yeni={(id) => ({ id, kind: 'cand', asama: 'Başvuru', basvuruTarihi: gun })}
      once={ret ? (a) => ({ ...a, asama: REDDEDILDI, redTarihi: gun }) : undefined}
      kaydetMetni={ret ? 'Adayı reddet' : undefined} kapat={kapat} sonra={sonra}
    />
  );
}

/* ---------------- Görüşme ---------------- */

export function GorusmeFormu({ o, kayit, adayId, degerlendir, kapat }: {
  o: IkEkranOzellikleri; kayit: Gorusme | null; adayId?: string; degerlendir?: boolean; kapat: () => void;
}) {
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  const gun = bugun();
  const sabitler = ikSabitleri();
  const aday = adayBul(o.depo, kayit?.candId ?? adayId);
  const pozisyon = pozisyonBul(o.depo, aday?.jobId);
  const sorular = satirlar(pozisyon?.mulakatSorulari);
  const bolumler: readonly GorusmeBolumu[] | null = degerlendir ? ['Değerlendirme'] : kayit ? null : ['Planlama'];
  const giris = degerlendir && kayit ? (
    <div className="tc-ika-giris">
      <p className="tc-ika-soluk">
        {kisaGorusmeZamani(kayit)}{(kayit.gorusmeciler ?? []).length ? `. Görüşmeci: ${(kayit.gorusmeciler ?? []).map((id) => adSoyad(o.depo.tur('emp').find((p) => p.id === id))).join(', ')}` : ''}
      </p>
      {sorular.length > 0 && (
        <details className="tc-ika-sorular">
          <summary>{`${pozisyon?.baslik ?? ''} için mülakat soru seti (${sorular.length})`}</summary>
          <ol>{sorular.map((s) => <li key={s}>{s}</li>)}</ol>
        </details>
      )}
    </div>
  ) : undefined;
  // Yeni görüşme planlanınca süreçteki aday ön görüşme ya da mülakat aşamasına geçer (bugünkü kural).
  const sonra = async (g: Gorusme) => {
    if (kayit || !sabitler) return;
    const a = adayBul(o.depo, g.candId);
    const hedef = a ? gorusmeSonrasiAsama(sabitler.STAGES, a, g.tur) : null;
    if (a && hedef) {
      await komut.kaydet({ ...a, asama: hedef });
      bildir('bilgi', `${adayAdi(a)} “${hedef}” aşamasına taşındı.`);
    }
  };
  return (
    <KayitFormu<Gorusme>
      b={{ depo: o.depo, motor: o.motor }}
      baslik={degerlendir && kayit ? `Değerlendirme: ${adayAdi(aday)}, ${kayit.tur ?? ''}` : kayit ? 'Görüşmeyi düzenle' : 'Görüşme planla'}
      alanlar={bolumAlanlari(GORUSME_ALANLARI, bolumler)} duzen={degerlendir ? undefined : GORUSME_DUZENI} tur="intv" kayit={kayit} onDolu={adayId ? { candId: adayId } : {}} giris={giris}
      yeni={(id) => ({ id, kind: 'intv' })}
      once={degerlendir ? (g) => ({ ...g, durum: !g.durum || g.durum === 'Planlandı' ? 'Tamamlandı' : g.durum, degerlendirmeTarihi: gun }) : undefined}
      yazildiysa="Yazıldıysa adayın aşamasını aday dosyasından kontrol edin."
      kapat={kapat} sonra={sonra}
    />
  );
}

/* ---------------- İşe al ---------------- */

// İşe al: personel formu adayın bilgileriyle açılır (P1 PersonelFormu). Kaydedilince aday işe alındı olur, planlı görüşmeleri
// iptal edilir ve çalışan sayfasına geçilir (sözleşmedeki akış; yazmalar bugünkü gibi sıralıdır).
export function useIseAlim(o: IkEkranOzellikleri): { baslat: (a: Aday) => void; pencere: ReactNode } {
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  const [aday, adayYaz] = useState<Aday | null>(null);
  const pencere = aday ? (
    <PersonelFormu
      acik onDolu={iseGirisTaslagi(aday, pozisyonBul(o.depo, aday.jobId) ?? undefined, bugun())} kapat={() => { adayYaz(null); }}
      kaydedildi={(p, baskaSayfa = false) => {
        const a = adayBul(o.depo, aday.id) ?? aday;
        adayYaz(null);
        void (async () => {
          await komut.kaydet({ ...a, asama: ISE_ALINDI, empId: p.id, ...(p.iseGiris ? { iseAlimTarihi: p.iseGiris } : {}), teklifYanit: 'Kabul etti' });
          for (const g of o.depo.tur('intv').filter((x) => x.candId === a.id && x.durum === 'Planlandı')) await komut.kaydet({ ...g, durum: 'İptal' });
          bildir('tamam', 'Aday personele dönüştürüldü.');
          if (!baskaSayfa) o.git('calisan', p.id);
        })().catch(() => { bildir('hata', 'Personel kaydedildi ama aday güncellenemedi; aday dosyasından aşamayı güncelleyin.'); });
      }}
    />
  ) : null;
  // Personel kartı açılıp aday sonra reddedilirse kart boşta kalırdı: KVKK engeli formdan önce söylenir.
  const baslat = (a: Aday) => {
    const engel = kvkkEngeli(a, ISE_ALINDI);
    if (engel) { bildir('hata', engel); return; }
    adayYaz(a);
  };
  return { baslat, pencere };
}
