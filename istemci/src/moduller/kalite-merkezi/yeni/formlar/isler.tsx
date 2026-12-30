import { useMemo, useState, type ReactNode } from 'react';
import { kapananForm, kapananFormMetni } from '#paylasilan/kapanan-kalite-formlari.ts';
import { CokSatir, Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { OnayPenceresi } from '../../../../ortak/arayuz/OnayPenceresi.tsx';
import { eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { trd } from '../bicim.ts';
import { useOnizleme } from '../Onizleme.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { YENI_KAYIT, type FormKaydi, type Sablon } from '../tipler.ts';
import { useKmKomutu } from '../veri.ts';
import { ONAY_BEKLIYOR, ONAYLANDI, TASLAK } from './durum.ts';
import { eskiDurumEtiketiMi } from './durum-etiketi.ts';
import { BosDslFormu, BosModulFormu, FormKaydiBelgesi } from './FormBelgesi.tsx';
import { FormDoldur, type DoldurulanSablon } from './FormDoldur.tsx';
import { FormTasarla } from './FormTasarla.tsx';
import { formBul, formListesi, type ListedekiForm } from './sablonlar.ts';
import { StoktaSimdi } from './StoktaSimdi.tsx';

// Doldurulacak şablon: düzenlenen kayıt kendi tasarım metnini taşır (doldurulduğu revizyon), yeni kayıt listedeki güncel formu.
function doldurulan(f: ListedekiForm | undefined, rec: FormKaydi | null): DoldurulanSablon | null {
  if (rec && typeof rec.dsl === 'string' && rec.dsl) {
    return { kod: rec.kod ?? '', ad: rec.ad ?? '', rev: rec.rev ?? '00', std: typeof rec.std === 'string' ? rec.std : '', dsl: rec.dsl, etiket: rec.etiket === true, yurur: f?.yurur };
  }
  if (!f || f.tip !== 'dsl') return null;
  return { kod: f.kod, ad: f.ad, rev: f.rev, std: f.std, dsl: f.dsl, etiket: f.etiket, yurur: f.yurur };
}

type Pencereler =
  | { tur: 'doldur'; sablon: DoldurulanSablon; rec: FormKaydi | null; on?: Record<string, unknown> }
  | { tur: 'tasarla'; form: ListedekiForm | undefined }
  | { tur: 'onayla'; rec: FormKaydi }
  | { tur: 'geri-al'; rec: FormKaydi }
  | { tur: 'sil'; rec: FormKaydi }
  | { tur: 'varsayilan'; form: ListedekiForm };

export interface FormIsleri {
  liste: ListedekiForm[];
  doldur: (f: ListedekiForm, on?: Record<string, unknown>) => void;
  bosForm: (f: ListedekiForm) => void;
  tasarla: (f?: ListedekiForm) => void;
  sablonuSil: (f: ListedekiForm) => void;
  goruntule: (r: FormKaydi) => void;
  duzenle: (r: FormKaydi) => void;
  onayaGonder: (r: FormKaydi) => Promise<void>;
  onayla: (r: FormKaydi) => void;
  onayiGeriAl: (r: FormKaydi) => void;
  kaydiSil: (r: FormKaydi) => void;
  ekran: ReactNode;
}

// Formun ve doldurulmuş kaydının bütün işlemleri; Formlar ve Kayıtlar aynı işlemi çağırır.
export function useFormIsleri({ veri, yetki, git }: Pick<EkranOzellikleri, 'veri' | 'yetki' | 'git'>): FormIsleri {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const onizle = useOnizleme();
  const [pencere, pencereYaz] = useState<Pencereler | null>(null);
  const [karar, kararYaz] = useState('Onayla');
  const [onayNot, onayNotYaz] = useState('');
  const [mesgul, mesgulYaz] = useState(false);
  const liste = useMemo(() => formListesi(veri.tpl, veri.ayarlar), [veri.tpl, veri.ayarlar]);
  const kapat = () => pencereYaz(null);

  const doldur = (f: ListedekiForm, on?: Record<string, unknown>) => {
    const kapanan = kapananForm(f.kod);
    if (kapanan) { bildir('uyari', kapananFormMetni(f.kod, kapanan)); return; }
    if (f.gkk) { git('giris-kontrolu'); return; }
    if (f.bagli) { git(f.bagli.gorunum as Parameters<typeof git>[0], { ac: YENI_KAYIT, ...(f.bagli.on || on ? { on: { ...(on ?? {}), ...(f.bagli.on ?? {}) } } : {}) }); return; }
    const s = doldurulan(f, null);
    if (s) pencereYaz({ tur: 'doldur', sablon: s, rec: null, ...(on ? { on } : {}) });
  };
  const bosForm = (f: ListedekiForm) => onizle(`${f.kod} boş form`, `${f.kod}_bos`,
    f.bagli ? <BosModulFormu veri={veri} form={f} /> : <BosDslFormu veri={veri} form={f} />);
  const goruntule = (r: FormKaydi) => onizle(`${r.kod ?? ''} ${trd(r.tarih)}`, `${r.kod ?? ''}_${r.tarih ?? ''}`,
    <FormKaydiBelgesi veri={veri} r={r} yurur={formBul(liste, r.kod ?? '')?.yurur} />,
    eskiDurumEtiketiMi(r) ? <StoktaSimdi key={r._id} r={r} /> : undefined);
  const duzenle = (r: FormKaydi) => {
    const s = doldurulan(formBul(liste, r.kod ?? ''), r);
    if (s) pencereYaz({ tur: 'doldur', sablon: s, rec: r });
  };

  const yap = async (is: () => Promise<unknown>, tamam: string, hata: string) => {
    mesgulYaz(true);
    try {
      await is();
      bildir('tamam', tamam);
      kapat();
    } catch (e) {
      bildir('hata', hataIletisi(e, hata));
      // Pencere eski kaydı gösterir; karar listedeki güncel kayda bakılarak yeniden verilir.
      if (eskiSurumHatasiMi(e)) kapat();
    } finally {
      mesgulYaz(false);
    }
  };

  const onayaGonder = async (r: FormKaydi) => {
    const yanitlar = Object.values((r.liste ?? {}) as Record<string, string>);
    if (yanitlar.some((a) => !a) && !eskiDurumEtiketiMi(r)) { bildir('hata', 'Tüm kontrol maddeleri yanıtlanmamış; önce düzenleyin.'); return; }
    try {
      await komut.kaydet('frm', { ...r, durum: ONAY_BEKLIYOR });
      bildir('tamam', 'Onaya gönderildi');
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Form onaya gönderilemedi.'));
    }
  };

  // Onaylayan ve onay günü sunucuda oturumdaki kişi ve tesisin günüdür; istemci göndermez.
  const onayiYaz = (r: FormKaydi) => {
    const { onaylayan: _o, onayTarih: _t, ...govde } = r;
    void yap(() => komut.kaydet('frm', { ...govde, onayNot, durum: karar === 'Onayla' ? ONAYLANDI : TASLAK }),
      karar === 'Onayla' ? 'Form onaylandı' : 'Form düzeltme için iade edildi', 'Form onaylanamadı.');
  };

  return {
    liste, doldur, bosForm, goruntule, duzenle, onayaGonder,
    tasarla: (f) => pencereYaz({ tur: 'tasarla', form: f }),
    sablonuSil: (f) => pencereYaz({ tur: 'varsayilan', form: f }),
    onayla: (r) => { kararYaz('Onayla'); onayNotYaz(''); pencereYaz({ tur: 'onayla', rec: r }); },
    onayiGeriAl: (r) => pencereYaz({ tur: 'geri-al', rec: r }),
    kaydiSil: (r) => pencereYaz({ tur: 'sil', rec: r }),
    ekran: (
      <>
        {pencere?.tur === 'doldur' && <FormDoldur veri={veri} yetki={yetki} sablon={pencere.sablon} rec={pencere.rec} on={pencere.on} kapat={kapat} />}
        {pencere?.tur === 'tasarla' && <FormTasarla veri={veri} yetki={yetki} form={pencere.form} kapat={kapat} />}
        <OnayPenceresi acik={pencere?.tur === 'onayla'} baslik={`${pencere?.tur === 'onayla' ? pencere.rec.kod ?? '' : ''} onayı`} onayMetni="Kaydet" yukleniyor={mesgul}
          onayla={() => { if (pencere?.tur === 'onayla') onayiYaz(pencere.rec); }} vazgec={kapat}>
          <div className="tc-km-form">
            <Secim etiket="Karar" value={karar} onChange={(o) => kararYaz(o.target.value)}
              secenekler={['Onayla', 'Düzeltme için iade et'].map((k) => ({ deger: k, baslik: k }))} />
            <CokSatir etiket="Not" rows={2} value={onayNot} onChange={(o) => onayNotYaz(o.target.value)} />
          </div>
        </OnayPenceresi>
        <OnayPenceresi acik={pencere?.tur === 'geri-al'} baslik={`${pencere?.tur === 'geri-al' ? pencere.rec.kod ?? '' : ''} onayını geri al`} onayMetni="Onayı geri al"
          yukleniyor={mesgul} vazgec={kapat}
          onayla={() => { if (pencere?.tur === 'geri-al') { const { rec } = pencere; void yap(() => komut.onayGeriAl(rec), 'Onay geri alındı; form taslağa döndü', 'Onay geri alınamadı.'); } }}>
          <p>{pencere?.tur === 'geri-al' && eskiDurumEtiketiMi(pencere.rec) ? 'Form taslağa döner; içeriği değişmez, olduğu gibi yeniden onaya gönderilir.' : 'Form taslağa döner ve yeniden düzenlenebilir.'} Onayı geri alan kişi ve saat kayda yazılır.</p>
        </OnayPenceresi>
        <OnayPenceresi acik={pencere?.tur === 'sil'} baslik="Kaydı sil" tehlikeli onayMetni="Sil" yukleniyor={mesgul} vazgec={kapat}
          onayla={() => { if (pencere?.tur === 'sil') { const { rec } = pencere; void yap(() => komut.sil('frm', rec), 'Kayıt silindi', 'Kayıt silinemedi.'); } }}>
          <p><b>{pencere?.tur === 'sil' ? pencere.rec.kod ?? '' : ''}</b> kalıcı olarak silinecek. Bağlı kayıtlardaki referanslar boş kalır.</p>
        </OnayPenceresi>
        <OnayPenceresi acik={pencere?.tur === 'varsayilan'} tehlikeli onayMetni="Onayla" yukleniyor={mesgul} vazgec={kapat}
          baslik={pencere?.tur === 'varsayilan' && pencere.form.ozel === 'degistirildi' ? 'Varsayılana dön' : 'Formu sil'}
          onayla={() => {
            if (pencere?.tur !== 'varsayilan' || !pencere.form.kayit) return;
            const { kayit } = pencere.form;
            void yap(() => komut.sil('tpl', kayit as Sablon), 'Form şablonu silindi', 'Form şablonu silinemedi.');
          }}>
          <p>{pencere?.tur === 'varsayilan' ? pencere.form.kod : ''} için yaptığınız özelleştirme silinecek. Mevcut kayıtlar doldurulduğu revizyonla saklanmaya devam eder.</p>
        </OnayPenceresi>
      </>
    ),
  };
}
