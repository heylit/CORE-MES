import { useEffect, useMemo, useState } from 'react';
import { Bant, CokSatir, Dugme, DurumKutusu, FormKarti, FormPenceresi, Girdi, OnayPenceresi, Pencere, Secim, sayiCoz, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { adSoyad, kisaTarih, tarih } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { MOTOR_HAZIRLANIYOR } from '../motor.ts';
import { IzinBasamaklari } from '../ortak/IzinOnayi.tsx';
import { bolunmeMetni, bolunmeUyarisi, kanuniSure, onerilenBitis } from '../ortak/izin-sureleri.ts';
import { kutuMetni } from '../ortak/sayi-kutusu.ts';
import { useTekrarsizYaz } from '../ortak/tekrarsiz-yaz.ts';
import type { Izin } from '../tipler.ts';
import { useFormKaydi, useIkKomutu, useIzinGunu } from '../veri.ts';
import { gunHatasi, izinOzeti, kayittanSonraKalan } from './form-ozeti.ts';
import { bakiye, gunSay, listeler, type Listeler } from './hesap.ts';
import { bakiyeAsimi, izinDenetle, izinDurumSecenekleri, RAPOR_TURU, sayiYaz, YILLIK_IZIN } from './kurallar.ts';

interface Degerler { empId: string; tur: string; baslangic: string; bitis: string; gun: string; durum: string; vekil: string; aciklama: string }

const degerler = (k: Izin | null, on: Partial<Izin>): Degerler => {
  const v: Partial<Izin> = { tur: YILLIK_IZIN, durum: 'Beklemede', ...on, ...k };
  return {
    empId: v.empId ?? '', tur: v.tur ?? '', baslangic: v.baslangic ?? '', bitis: v.bitis ?? '', gun: kutuMetni(v.gun),
    durum: v.durum ?? '', vekil: v.vekil ?? '', aciklama: v.aciklama ?? '',
  };
};
// Cevabı kaybolan ilk basıştan sonra duran kayıt bununla karşılaştırılır.
const ayniMi = (a: Izin, b: Izin): boolean =>
  (['empId', 'tur', 'baslangic', 'bitis', 'gun', 'durum'] as const).every((x) => a[x] === b[x]) && (a.vekil ?? '') === (b.vekil ?? '') && (a.aciklama ?? '').trim() === (b.aciklama ?? '').trim();
const secenek = (l: readonly string[]) => l.map((t) => ({ deger: t, baslik: t }));

export interface IzinFormuOzellikleri { o: IkEkranOzellikleri; acik: boolean; kayit: Izin | null; onDolu: Partial<Izin>; kapat: () => void }

// Pencere her acilista bastan kurulur: form ilk degerini acilistaki kayittan alir. Secenek listeleri motordan gelir.
export function IzinFormu(z: IzinFormuOzellikleri) {
  if (!z.acik) return null;
  const l = listeler();
  if (!l) return <Pencere acik kapat={z.kapat} baslik={z.kayit ? 'İzin düzenle' : 'Yeni izin'} tur="yan"><DurumKutusu durum="yukleniyor" mesaj={MOTOR_HAZIRLANIYOR} /></Pencere>;
  return <IzinFormuIcerigi {...z} listeler={l} />;
}

// Gun sayisi tarih ve ture gore onerilir; is gunuyle sayilan izinde oneri sunucunun hesabindandir (Soru 74). Kayit cakisma ve
// ise giris denetiminden gecer; yillik izinde kalan asilirsa uyari verir, kaydi durdurmaz.
function IzinFormuIcerigi({ o, kayit: acilan, onDolu, kapat, listeler: l }: IzinFormuOzellikleri & { listeler: Listeler }) {
  const komut = useIkKomutu();
  const { kimlik, yaz: yeniYaz } = useTekrarsizYaz<Izin>('leave');
  const { kayit, yeni, al } = useFormKaydi(acilan, o.depo);
  const { bildir } = useBildirim();
  const personeller = useMemo(() => [...o.depo.tur('emp')].sort((a, b) => adSoyad(a).localeCompare(adSoyad(b), 'tr')), [o.depo]);
  const kisiSecenekleri = personeller.map((p) => ({ deger: p.id, baslik: adSoyad(p) }));
  const kisi = (id: string) => personeller.find((p) => p.id === id) ?? null;
  const [oneriIste, oneriIsteYaz] = useState(false);
  const [silSor, silSorYaz] = useState(false);
  // Bitişi kişi yazdıysa kanuni süre önerisi üzerine yazılmaz.
  const [bitisElle, bitisElleYaz] = useState(Boolean(kayit?.bitis ?? onDolu.bitis));
  // Günü kişi yazdıysa öneri üzerine yazılmaz; tarih, tür ya da çalışan değişince yeni öneri geçer.
  const [gunElle, gunElleYaz] = useState(false);
  const isGunuIle = (tur: string) => l.isGunuIzinleri.includes(tur);

  const ekranSayimi = (d: Degerler): number | null => (o.motor && d.baslangic && d.bitis && d.bitis >= d.baslangic ? gunSay(o.motor, d.baslangic, d.bitis, isGunuIle(d.tur)) : null);
  // Boş kutuda giden gün: sunucunun önerisi, gelmediyse ekranın sayımı.
  const kayitKur = (d: Degerler): Izin => {
    const gun = sayiCoz(d.gun) ?? sunucuGunu ?? ekranSayimi(d) ?? undefined;
    const { vekil: _vekil, gun: _gun, ...onceki } = kayit ?? { id: kimlik, kind: 'leave' as const };
    return {
      ...onceki, empId: d.empId, tur: d.tur, baslangic: d.baslangic, bitis: d.bitis, durum: d.durum, aciklama: d.aciklama,
      ...(gun === undefined ? {} : { gun }), ...(d.vekil ? { vekil: d.vekil } : {}),
    };
  };

  const hatalari = (d: Degerler): Record<string, string> => {
    const h: Record<string, string> = {}, k = kayitKur(d);
    for (const x of izinDenetle(k, o.depo.tur('leave'), kisi(d.empId), kisaTarih)) h[x.alan] ??= x.ileti;
    // Onaylı iznin günü değişmez, iptalde de gün sorulmaz.
    const gun = kayit?.durum === 'Onaylandı' || d.durum === 'İptal' ? null : gunHatasi(d.gun, k.gun ?? null);
    if (gun !== null) h['gun'] = gun;
    return h;
  };
  const form = useForm<Degerler>({
    ilk: degerler(kayit, onDolu),
    hataIletisi: 'İzin kaydedilemedi.',
    dogrula: (d) => hatalari(d),
    kaydet: async (d) => {
      const yazilacak = kayitKur(d);
      const p = kisi(d.empId);
      if (o.motor && p) {
        const kalan = bakiyeAsimi(yazilacak, kayit, bakiye(o.motor, p).kalan);
        if (kalan !== null) bildir('hata', `Uyarı: ${adSoyad(p)} için kalan yıllık izin ${sayiYaz(kalan)} gün.`);
      }
      if (kayit) await komut.kaydet(yazilacak, { uyariFormda: true });
      else await yeniYaz(yazilacak, (duran) => ayniMi(yazilacak, duran));
    },
    basarili: () => { bildir('tamam', kayit ? 'Değişiklikler kaydedildi.' : 'Kaydedildi.'); kapat(); },
  });
  const d = form.degerler;

  // Sunucunun is gunu onerisi yalniz kullanici alan degistirince formu gunceller (acilista kayitli gun korunur). Aralik degisince ayni
  // sayi da yeniden yazilir: kutuda ekranin kendi sayimi kalmasin.
  const tarihlerTamam = d.empId !== '' && d.baslangic !== '' && d.bitis !== '' && d.bitis >= d.baslangic;
  const sunucu = useIzinGunu(oneriIste && isGunuIle(d.tur) && tarihlerTamam ? d.empId : null, d.baslangic || null, d.bitis || null);
  const sunucuGunu = sunucu.data?.isGunu ?? null;
  useEffect(() => { if (oneriIste && !gunElle && sunucuGunu !== null) form.degistir({ gun: kutuMetni(sunucuGunu) }); }, [sunucuGunu, gunElle, d.empId, d.tur, d.baslangic, d.bitis]);

  const tarihDegistir = (yama: Partial<Degerler>) => {
    const onerilir = !bitisElle && yama.bitis === undefined;
    const y = { ...d, ...yama };
    // Rapor doğrudan onaylı yazılır (4879-4); başka tür onaya gider.
    if (yama.tur !== undefined && !kayit) y.durum = yama.tur === RAPOR_TURU ? 'Onaylandı' : 'Beklemede';
    // Seçenek listesinden düşen durum kutuda görünmez ama giderdi.
    if (!izinDurumSecenekleri(kayit, y.tur).includes(y.durum)) y.durum = 'Beklemede';
    if (onerilir) y.bitis = onerilenBitis(y.tur, y.baslangic) ?? '';
    oneriIsteYaz(true); gunElleYaz(false);
    form.degistir({ ...yama, durum: y.durum, bitis: y.bitis, gun: kutuMetni(ekranSayimi(y)) });
  };

  const onay = kayit ? o.depo.izinOnaylari.get(kayit.id) : undefined;
  const onayli = kayit?.durum === 'Onaylandı';
  const secili = kisi(d.empId);
  const kisiBakiyesi = o.motor && secili ? bakiye(o.motor, secili) : null;
  const hatalar = hatalari(d), yazilacak = kayitKur(d);
  const hesaplanan = kisiBakiyesi && tarihlerTamam && hatalar['gun'] === undefined ? kayittanSonraKalan(yazilacak, kayit, kisiBakiyesi.kalan) : null;
  const sonra = hesaplanan === kisiBakiyesi?.kalan ? null : hesaplanan;
  // Dar pencerede özet satırları görünmez: kalan izin çalışanın altında da yazar.
  const kalanIpucu = kisiBakiyesi ? `Kalan yıllık izin: ${sayiYaz(kisiBakiyesi.kalan)} gün${sonra === null ? '' : `, sonra ${sayiYaz(sonra)}`}` : undefined;
  const bolunme = kisiBakiyesi && tarihlerTamam ? bolunmeUyarisi(yazilacak, o.depo.tur('leave'), kisiBakiyesi.kalan, kisiBakiyesi.sonraki) : null;

  const yenile = (k: Izin) => { al(k); bitisElleYaz(Boolean(k.bitis)); oneriIsteYaz(false); gunElleYaz(false); form.sifirla(degerler(k, onDolu)); };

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

  return (
    <>
      <FormPenceresi acik kapat={kapat} baslik={kayit ? 'İzin düzenle' : 'Yeni izin'} form={form} {...(yeni ? { yenile: () => { yenile(yeni); } } : {})}
        ozetli={{ simge: 'calendar', yanda: true, ...izinOzeti(yazilacak, hatalar, { calisan: secili && adSoyad(secili), tarih, kalan: kisiBakiyesi?.kalan ?? null, sonra }) }}>
        {onay && <IzinBasamaklari onay={onay} />}
        {onayli && <Bant ton="bilgi" rol="note">Onaylanmış iznin çalışanı, türü, tarihi ve günü değişmez. Değişiklik için aşağıdaki Durum alanından iptal edip yeni talep açın.</Bant>}
        <FormKarti simge="calendar" baslik="İzin">
          <div className="tc-ozf-alanlar">
            <div data-git="empId"><Secim etiket="Çalışan" required disabled={onayli} bosSecenek="Seçin" secenekler={kisiSecenekleri} ipucu={kalanIpucu}
              name="empId" value={d.empId} hata={form.hata('empId')} onChange={(e) => { tarihDegistir({ empId: e.target.value }); }} /></div>
            <div data-git="tur"><Secim etiket="İzin türü" required disabled={onayli} secenekler={secenek(l.izinTurleri)}
              ipucu={kanuniSure(d.tur)?.metin} name="tur" value={d.tur} hata={form.hata('tur')} onChange={(e) => { tarihDegistir({ tur: e.target.value }); }} /></div>
            <div data-yarim="" className="tc-ik-gun" data-git="baslangic"><Girdi etiket="Başlangıç" type="date" required disabled={onayli} name="baslangic" value={d.baslangic} hata={form.hata('baslangic')} onChange={(e) => { tarihDegistir({ baslangic: e.target.value }); }} /></div>
            <div data-yarim="" className="tc-ik-gun" data-git="bitis"><Girdi etiket="Bitiş" type="date" required disabled={onayli} name="bitis" value={d.bitis} hata={form.hata('bitis')} onChange={(e) => { bitisElleYaz(e.target.value !== ''); tarihDegistir({ bitis: e.target.value }); }} /></div>
            <div data-git="gun"><Girdi etiket="Gün sayısı" disabled={onayli} inputMode="decimal" autoComplete="off" name="gun" value={d.gun} hata={form.hata('gun')}
              onChange={(e) => { oneriIsteYaz(true); gunElleYaz(true); form.degistir({ gun: e.target.value }); }}
              ipucu={onayli ? undefined : 'Yıllık ve mazeret izninde iş günü, diğerlerinde takvim günü olarak hesaplanır; değiştirebilirsiniz.'} /></div>
            <div data-git="durum"><Secim etiket="Durum" secenekler={secenek(izinDurumSecenekleri(kayit, d.tur))}
              ipucu={onayli ? 'Onaylanmış izin yalnız iptal edilebilir.' : d.tur === RAPOR_TURU ? 'Raporu İnsan Kaynakları doğrudan onaylı yazabilir.' : 'İzin üç onaydan geçer; onay ve ret sırası gelen kişinin ekranında verilir.'} {...form.alan('durum')} /></div>
            {bolunme !== null && <div data-tam=""><Bant ton="uyari">{bolunmeMetni(sayiYaz(bolunme))}</Bant></div>}
            <div data-tam=""><Secim etiket="Yerine bakacak kişi" bosSecenek="Seçin" secenekler={kisiSecenekleri} {...form.alan('vekil')} /></div>
            <div data-tam=""><CokSatir etiket="Açıklama" {...form.alan('aciklama')} /></div>
            {kayit && <div data-tam=""><Dugme tur="tehlike" simge="trash" onClick={() => { silSorYaz(true); }}>Sil</Dugme></div>}
          </div>
        </FormKarti>
      </FormPenceresi>
      <OnayPenceresi acik={silSor} baslik="İzin silinsin mi?" onayMetni="Sil" tehlikeli yukleniyor={komut.calisiyor}
        onayla={() => { void sil(); }} vazgec={() => { silSorYaz(false); }}>
        <p>Kayıt silinecek. Hemen ardından çıkan “Geri al” düğmesiyle geri getirebilirsiniz.</p>
      </OnayPenceresi>
    </>
  );
}
