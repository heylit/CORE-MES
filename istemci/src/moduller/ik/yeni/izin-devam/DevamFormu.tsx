import { useMemo, useState } from 'react';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Dugme, DurumKutusu, FormKarti, FormPenceresi, Girdi, OnayPenceresi, Pencere, Secim, sayiCoz, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { adSoyad, tarih } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { MOTOR_HAZIRLANIYOR } from '../motor.ts';
import { kutuMetni } from '../ortak/sayi-kutusu.ts';
import { useTekrarsizYaz } from '../ortak/tekrarsiz-yaz.ts';
import type { Devam } from '../tipler.ts';
import { useFormKaydi, useIkKomutu } from '../veri.ts';
import { devamOzetSatirlari, saatHatasi } from './form-ozeti.ts';
import { listeler, type Listeler } from './hesap.ts';

interface Degerler { empId: string; tarih: string; tur: string; saat: string; onay: string; aciklama: string }
const ONAYLAR = ['Onaylandı', 'Beklemede'];

const degerler = (k: Devam | null, on: Partial<Devam>): Degerler => {
  const v: Partial<Devam> = { tarih: tesisGunu(Date.now()), tur: 'Fazla mesai', onay: 'Onaylandı', ...on, ...k };
  return { empId: v.empId ?? '', tarih: v.tarih ?? '', tur: v.tur ?? '', saat: kutuMetni(v.saat), onay: v.onay ?? '', aciklama: v.aciklama ?? '' };
};

export interface DevamFormuOzellikleri { o: IkEkranOzellikleri; acik: boolean; kayit: Devam | null; onDolu: Partial<Devam>; kapat: () => void }

// Pencere her acilista bastan kurulur: form ilk degerini acilistaki kayittan alir. Kayit turleri motordan gelir.
export function DevamFormu(z: DevamFormuOzellikleri) {
  if (!z.acik) return null;
  const l = listeler();
  if (!l) return <Pencere acik kapat={z.kapat} baslik={baslik(z.kayit)} tur="yan"><DurumKutusu durum="yukleniyor" mesaj={MOTOR_HAZIRLANIYOR} /></Pencere>;
  return <DevamFormuIcerigi {...z} listeler={l} />;
}
// Onay veremeyenin ve kendi mesaisini girenin "Onaylandı"sını sunucu "Beklemede" yazar; bu fark sayılmaz.
const ayniMi = (a: Devam, b: Devam, onayVerir: boolean): boolean =>
  (a.onay === b.onay || (!onayVerir && a.onay === 'Onaylandı')) &&
  a.empId === b.empId && a.tarih === b.tarih && a.tur === b.tur && a.saat === b.saat && (a.aciklama ?? '').trim() === (b.aciklama ?? '').trim();
const hatalari = (d: Degerler): Record<string, string> => {
  const h: Record<string, string> = {};
  for (const k of ['empId', 'tarih', 'tur'] as const) if (!d[k]) h[k] = 'Bu alan zorunlu.';
  const saat = saatHatasi(d.saat);
  if (saat !== null) h['saat'] = saat;
  return h;
};
const baslik = (k: Devam | null) => (k ? 'Devam / mesai kaydı düzenle' : 'Yeni devam / mesai kaydı');

// Devam ve mesai kaydi. Onay alani oneridir: kaydi giren kendi onayini veremez, sunucu gerekirse "Beklemede" yazar (IK-77).
function DevamFormuIcerigi({ o, kayit: acilan, onDolu, kapat, listeler: l }: DevamFormuOzellikleri & { listeler: Listeler }) {
  const komut = useIkKomutu();
  const { kimlik, yaz: yeniYaz } = useTekrarsizYaz<Devam>('att');
  const { kayit, yeni, al } = useFormKaydi(acilan, o.depo);
  const { bildir } = useBildirim();
  const [silSor, silSorYaz] = useState(false);
  const kisiler = useMemo(() => [...o.depo.tur('emp')].sort((a, b) => adSoyad(a).localeCompare(adSoyad(b), 'tr')).map((p) => ({ deger: p.id, baslik: adSoyad(p) })), [o.depo]);

  const form = useForm<Degerler>({
    ilk: degerler(kayit, onDolu),
    hataIletisi: 'Kayıt kaydedilemedi.',
    dogrula: hatalari,
    kaydet: async (d) => {
      // Bos sure alani kayitta yer almaz (sifir yazilmaz).
      const { saat: _saat, ...onceki } = kayit ?? { id: kimlik, kind: 'att' as const };
      const saat = sayiCoz(d.saat);
      const yazilan: Devam = {
        ...onceki, empId: d.empId, tarih: d.tarih, tur: d.tur, onay: d.onay, aciklama: d.aciklama,
        ...(saat === null ? {} : { saat }),
      };
      if (kayit) await komut.kaydet(yazilan, { uyariFormda: true });
      else await yeniYaz(yazilan, (duran) => ayniMi(yazilan, duran, o.yetki.devamOnay && d.empId !== o.ben?.id));
    },
    basarili: () => { bildir('tamam', kayit ? 'Değişiklikler kaydedildi.' : 'Kaydedildi.'); kapat(); },
  });

  const sil = async () => {
    if (!kayit) return;
    const snap = kayit;
    try {
      await komut.iptal(kayit.id, kayit);
    } catch (h) { silSorYaz(false); bildir('hata', hataIletisi(h, 'Kayıt silinemedi.')); return; }
    kapat();
    bildir('tamam', 'Silindi.', {
      eylem: {
        etiket: 'Geri al',
        yap: () => { komut.kaydet(snap).then(() => { bildir('tamam', 'Kayıt geri getirildi.'); }, (h: unknown) => { bildir('hata', hataIletisi(h, 'Kayıt geri getirilemedi.')); }); },
      },
    });
  };

  const d = form.degerler;
  return (
    <>
      <FormPenceresi acik kapat={kapat} baslik={baslik(kayit)} form={form} {...(yeni ? { yenile: () => { al(yeni); form.sifirla(degerler(yeni, onDolu)); } } : {})}
        ozetli={{ simge: 'clock', yanda: true, ...devamOzetSatirlari(d, hatalari(d), kisiler.find((x) => x.deger === d.empId)?.baslik ?? null, tarih) }}>
        <FormKarti simge="clock" baslik="Kayıt">
          <div className="tc-ozf-alanlar">
            <div data-tam="" data-git="empId"><Secim etiket="Çalışan" required bosSecenek="Seçin" secenekler={kisiler} {...form.alan('empId')} /></div>
            <div data-yarim="" className="tc-ik-gun" data-git="tarih"><Girdi etiket="Tarih" type="date" required {...form.alan('tarih')} /></div>
            <div data-yarim="" data-git="tur"><Secim etiket="Kayıt türü" required secenekler={l.devamTurleri.map((t) => ({ deger: t, baslik: t }))} {...form.alan('tur')} /></div>
            <div data-yarim="" data-git="saat"><Girdi etiket="Süre (saat)" inputMode="decimal" autoComplete="off" ipucu="Devamsızlıkta gün için 7,5 saat girebilirsiniz." {...form.alan('saat')} /></div>
            <div data-yarim="" data-git="onay"><Secim etiket="Onay" secenekler={ONAYLAR.map((t) => ({ deger: t, baslik: t }))} {...form.alan('onay')} /></div>
            <div data-tam=""><CokSatir etiket="Açıklama" {...form.alan('aciklama')} /></div>
            {kayit && <div data-tam=""><Dugme tur="tehlike" simge="trash" onClick={() => { silSorYaz(true); }}>Sil</Dugme></div>}
          </div>
        </FormKarti>
      </FormPenceresi>
      <OnayPenceresi acik={silSor} baslik="Devam / mesai kaydı silinsin mi?" onayMetni="Sil" tehlikeli yukleniyor={komut.calisiyor}
        onayla={() => { void sil(); }} vazgec={() => { silSorYaz(false); }}>
        <p>Kayıt silinecek. Hemen ardından çıkan “Geri al” düğmesiyle geri getirebilirsiniz.</p>
      </OnayPenceresi>
    </>
  );
}
