import { useEffect, useMemo } from 'react';
import { FormPenceresi } from '../../../../ortak/arayuz/FormPenceresi.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { useForm } from '../../../../ortak/veri/form.ts';
import { ikSabitleri, motorKur, type IkMotoru } from '../motor.ts';
import type { Personel } from '../tipler.ts';
import { useFormKaydi, useIkDeposu, useIkKomutu, type IkDeposu } from '../veri.ts';
import { bolumAlanlari, type PersonelBolumu } from './alanlar.ts';
import {
  adSoyadMetni, aktifMi, bugun, cikistanSonrakiIzinler, personelDogrula, personelKayitOncesi, pozisyonTanimOnerileri, sayi, siraliDepartman,
  siraliPersonel,
} from './kurallar.ts';
import { ayar } from './motor-yuzu.ts';
import { AlanGirdisi, PozisyonGirdisi, type AlanBaglami } from './parcalar.tsx';
import { YeniPersonel } from './YeniPersonel.tsx';

type Degerler = Record<string, unknown>;

interface Ortak {
  acik: boolean;
  depo: IkDeposu;
  motor: IkMotoru | null;
  kapat: () => void;
  // `baskaSayfa`: kişi kayıttan sonra kendi seçtiği sayfaya gidiyor (Yetkinlik ekle); açan ekran onu başka yere götürmez.
  kaydedildi?: (p: Personel, baskaSayfa?: boolean) => void;
}
interface BolumOzellikleri extends Ortak { kayit: Personel; bolum: PersonelBolumu | null }
type Ozellikler = Ortak & { kayit: Personel | null; bolum: PersonelBolumu | null };

const YOK: Partial<Personel> = {};

// Personel kartının bölüm formu ya da (kayıt yoksa) yeni personel formu. Kayıt öncesi düzen ikisinde aynıdır
// (kurallar.ts personelKayitOncesi); yazma ucu ve yetki denetimi sunucudadır.
export function PersonelFormPenceresi({ kayit, bolum, ...z }: Ozellikler) {
  return kayit === null ? <YeniPersonel {...z} onDolu={YOK} /> : <BolumFormu {...z} kayit={kayit} bolum={bolum} />;
}

const ilkDegerler = (kayit: Personel, bolumler: readonly PersonelBolumu[]): Degerler => Object.fromEntries(bolumAlanlari(bolumler).map((f) => [f.k, kayit[f.k] ?? '']));

function BolumFormu({ acik, depo, motor, kayit: canli, bolum, kapat, kaydedildi }: BolumOzellikleri) {
  const komut = useIkKomutu();
  const acilis = useFormKaydi(canli, depo, acik);
  const kayit = acilis.kayit ?? canli, { yeni: guncel, al } = acilis;
  const { bildir } = useBildirim();
  const bolumler = bolum ? [bolum] : [];
  const alanlar = useMemo(() => bolumAlanlari(bolumler), [bolum]);
  const personeller = depo.tur('emp');
  const izinler = depo.tur('leave');
  const gun = bugun();
  const sabitler = ikSabitleri();

  const form = useForm<Degerler, Personel>({
    ilk: ilkDegerler(kayit, bolumler),
    dogrula: (d) => personelDogrula({ ...kayit, ...d } as Personel, alanlar.map((f) => ({ k: f.k, zorunlu: f.zorunlu, tur: f.tur === 'eposta' ? 'email' : f.tur })), personeller),
    kaydet: async (d) => {
      const yeni = personelKayitOncesi(kayit, { ...kayit, ...d } as Personel, {
        gun, personeller, denemeAy: sayi(motor ? ayar(motor, 'denemeAy') : depo.ayarlar['denemeAy']) || 2, bolum,
        departmanAdi: (id) => depo.tur('dept').find((x) => x.id === id)?.ad ?? '—',
        personelAdi: (id) => adSoyadMetni(personeller.find((x) => x.id === id)),
        yakaTahmini: sabitler?.inferCollar, kademeTahmini: sabitler?.inferLevel,
      });
      // Sunucunun uyarısını (IK-74) komut kendisi gösterir.
      await komut.kaydet(yeni, { uyariFormda: true });
      return yeni;
    },
    basarili: (p) => {
      kapat();
      if (bolum === 'Ayrılış' && !kayit.cikisTarihi && p.cikisTarihi) {
        const sonra = cikistanSonrakiIzinler(p, izinler);
        bildir(sonra ? 'hata' : 'tamam', `Çıkış kaydedildi. Kontrol listesini tamamlayın${sonra ? `: çıkış tarihinden sonra ${sonra} izin kaydı var.` : '.'}`);
      } else bildir('tamam', 'Değişiklikler kaydedildi.');
      kaydedildi?.(p);
    },
    hataIletisi: 'Personel kaydedilemedi.',
  });

  // Pencere her açılışta kaydın güncel haliyle başlar.
  useEffect(() => { if (acik) form.sifirla(ilkDegerler(kayit, bolumler)); }, [acik]);
  // Alanlar açılıştan sonra dolar; pencerenin kendi karşılaştırması boş forma göre olur ve dokunulmamış formda da "kaydedilmedi" sorardı.
  const kirli = JSON.stringify(form.degerler) !== JSON.stringify(ilkDegerler(kayit, bolumler));

  const baglam: AlanBaglami = {
    sabitler, motor, personeller: siraliPersonel(personeller, gun), departmanlar: siraliDepartman(depo.tur('dept')),
    secenekler: depo.ben.secenekler, kayitKimligi: kayit.id, kayit: { ...kayit, ...form.degerler } as Personel,
    aktifMi: (p) => aktifMi(p, gun),
  };

  // Pozisyon tanımları (2177-3 a): seçilen departmanınkiler ve departmansızlar önerilir; listede olmayan ad da yazılır.
  const formDepartmani = typeof form.degerler['departmanId'] === 'string' ? form.degerler['departmanId'] : '';
  const pozisyonOnerileri = pozisyonTanimOnerileri(depo.tur('title'), formDepartmani);

  // Pozisyon girilince boş yaka ve kademe tanımdan, tanım yoksa addan tahmin edilir.
  const degistir = (k: string, v: unknown) => {
    const yama: Degerler = { [k]: v };
    if (k === 'pozisyon' && typeof v === 'string') {
      const tanim = depo.tur('title').find((t) => t.ad === v);
      const yaka = tanim?.yakaTipi ?? (sabitler ? sabitler.inferCollar(v) : undefined);
      const kademe = tanim?.kademe ?? (sabitler ? sabitler.inferLevel(v) : undefined);
      if ('yakaTipi' in form.degerler && !form.degerler.yakaTipi && yaka) yama.yakaTipi = yaka;
      if ('kademe' in form.degerler && !form.degerler.kademe && kademe) yama.kademe = kademe;
    }
    form.degistir(yama);
  };

  return (
    <FormPenceresi
      acik={acik} kapat={kapat} form={form} kirli={kirli} {...(guncel ? { yenile: () => { al(guncel); form.sifirla(ilkDegerler(guncel, bolumler)); } } : {})}
      baslik={`${adSoyadMetni(kayit)}: ${bolum === 'Ayrılış' && !kayit.cikisTarihi ? 'işten çıkış' : bolum ?? 'düzenle'}`}
    >
      <div className="tc-ikp-form-alanlar">
        {alanlar.map((f) => (f.k === 'pozisyon' ? (
          <PozisyonGirdisi
            key={f.k} etiket={f.l} zorunlu={f.zorunlu} deger={form.degerler[f.k]} oneriler={pozisyonOnerileri} hata={form.hata(f.k)}
            degistir={(v) => { degistir(f.k, v); }}
          />
        ) : (
          <AlanGirdisi key={f.k} f={f} deger={form.degerler[f.k]} degistir={(v) => { degistir(f.k, v); }} hata={form.hata(f.k)} b={baglam} />
        )))}
      </div>
    </FormPenceresi>
  );
}

// Parçalar arası bileşen (sözleşme): İşe alım "İşe al" ön dolu açar; kayıttan sonrası çağıranındır.
export interface PersonelFormuOzellikleri { acik: boolean; onDolu: Partial<Personel>; kapat: () => void; kaydedildi: (p: Personel, baskaSayfa?: boolean) => void }
export function PersonelFormu({ acik, onDolu, kapat, kaydedildi }: PersonelFormuOzellikleri) {
  const { data: depo } = useIkDeposu();
  const motor = useMemo(() => (depo ? motorKur([...depo.kayitlar.values()], depo.ayarlar) : null), [depo]);
  if (!depo) return null;
  return <YeniPersonel acik={acik} depo={depo} motor={motor} onDolu={onDolu} kapat={kapat} kaydedildi={kaydedildi} />;
}
