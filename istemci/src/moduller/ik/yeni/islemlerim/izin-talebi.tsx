import { useState } from 'react';
import { Bant, CokSatir, DurumKutusu, FormKarti, Girdi, Pencere, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { FormPenceresi } from '../../../../ortak/arayuz/FormPenceresi.tsx';
import { useForm } from '../../../../ortak/veri/form.ts';
import { tarih } from '../bicim.ts';
import type { IkMotoru } from '../motor.ts';
import { MOTOR_HAZIRLANIYOR, ikSabitleri } from '../motor.ts';
import { bolunmeMetni, bolunmeUyarisi, kanuniSure, onerilenBitis } from '../ortak/izin-sureleri.ts';
import { useTekrarsizYaz } from '../ortak/tekrarsiz-yaz.ts';
import type { Izin, Personel } from '../tipler.ts';
import { useIzinGunu } from '../veri.ts';
import {
  gunEkle, gunMetni, IZIN_BEKLIYOR, metindenGun, talepDenetimi, takvimGunu, YILLIK_IZIN, sayiMetni,
} from './kurallar.ts';
import { bugun, isGunuMu, isGunuSay, izinBakiyesi } from './parcalar.tsx';

interface Deger { tur: string; baslangic: string; bitis: string; aciklama: string }

function sonrakiIsGunu(motor: IkMotoru, gun: string): string | null {
  let d = metindenGun(gun);
  if (!d) return null;
  for (let i = 0; i < 20; i++) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    if (isGunuMu(motor, d)) return gunMetni(d);
  }
  return gunMetni(d);
}

// Çalışanın izin talebi (app.js myLeaveModal; gün önerisi sunucudan, Soru 74). Kayıt "Beklemede" ve "Çalışan" kaynağıyla gider;
// üç onaydan geçer (4879-2).
export function IzinTalebi({ acik, kapat, personel, kendiIzinleri, motor }: {
  acik: boolean; kapat: () => void; personel: Personel; kendiIzinleri: readonly Izin[]; motor: IkMotoru | null;
}) {
  const { kimlik, yaz } = useTekrarsizYaz<Izin>('leave');
  const { bildir } = useBildirim();
  const sabit = ikSabitleri();
  const yarin = gunEkle(bugun(), 1);
  // Bitişi kişi yazdıysa kanuni süre önerisi üzerine yazılmaz.
  const [bitisElle, bitisElleYaz] = useState(false);
  const form = useForm<Deger>({
    ilk: { tur: sabit?.LEAVE_TYPES[0] ?? YILLIK_IZIN, baslangic: yarin, bitis: yarin, aciklama: '' },
    hataIletisi: 'İzin talebi gönderilemedi.',
    dogrula: (): Record<string, string> => ({
      ...tarihHatalari,
      ...(Object.keys(tarihHatalari).length > 0 ? {} : gun === null ? { bitis: 'Süre hesaplanıyor; biraz sonra yeniden deneyin.' } : !gun ? { bitis: 'Seçtiğiniz aralıkta iş günü yok.' } : {}),
    }),
    kaydet: async (d) => {
      if (gun === null) return;
      const kayit: Izin = {
        id: kimlik, kind: 'leave', empId: personel.id, tur: d.tur, baslangic: d.baslangic, bitis: d.bitis, gun,
        durum: IZIN_BEKLIYOR, talepTarihi: bugun(), aciklama: d.aciklama.trim(), kaynak: 'Çalışan',
      };
      await yaz(kayit, (duran) => (['empId', 'tur', 'baslangic', 'bitis', 'gun'] as const).every((x) => duran[x] === kayit[x]) && (duran.aciklama ?? '') === kayit.aciklama);
    },
    basarili: () => { bildir('tamam', 'İzin talebiniz gönderildi; onaylanınca size bildirilecek.'); kapat(); },
  });
  const { tur, baslangic, bitis } = form.degerler;
  const degistir = (yama: Partial<Deger>) => {
    const y = { ...form.degerler, ...yama };
    if (yama.bitis !== undefined) bitisElleYaz(yama.bitis !== '');
    else if (!bitisElle) y.bitis = onerilenBitis(y.tur, y.baslangic) ?? y.baslangic;
    form.degistir({ ...yama, bitis: y.bitis });
  };
  const isGunuIzni = !!sabit?.WORKDAY_LEAVES.includes(tur);
  // Cevabı kaybolan ilk basış yazılmış olabilir: kendi kaydı ikinci basışta çakışma sayılmaz.
  const oteki = kendiIzinleri.filter((k) => k.id !== kimlik);
  const denetim = talepDenetimi(oteki, baslangic, bitis);
  const sunucu = useIzinGunu(acik && isGunuIzni && !denetim.ters ? personel.id : null, baslangic, bitis);
  // Tarih uyuşmazlığı göndermeyi beklemeden alanında yazar.
  const cakisan = denetim.cakisan[0];
  const tarihHatalari: Record<string, string> = {
    ...(baslangic === '' ? { baslangic: 'Bu alan zorunlu.' } : cakisan ? { baslangic: `Bu tarihlerde başka bir izniniz var: ${cakisan.tur ?? ''}, ${tarih(cakisan.baslangic)}.` } : {}),
    ...(bitis === '' ? { bitis: 'Bu alan zorunlu.' } : denetim.ters ? { bitis: 'Bitiş tarihi başlangıçtan önce olamaz.' } : {}),
  };
  const yerel = (() => {
    const a = metindenGun(baslangic);
    const b = metindenGun(bitis);
    if (denetim.ters || !a || !b) return null;
    if (!isGunuIzni) return takvimGunu(baslangic, bitis);
    return motor ? isGunuSay(motor, a, b) : null;
  })();
  // Sunucunun sayımı sürerken beklenir; okunamazsa ekranın sayımıyla gider.
  const gun = denetim.ters || sunucu.isLoading ? null : isGunuIzni ? (sunucu.data?.isGunu ?? yerel) : yerel;
  const donus = motor && !denetim.ters ? sonrakiIsGunu(motor, bitis) : null;
  const bakiye = motor && tur === YILLIK_IZIN ? izinBakiyesi(motor, personel) : null;
  const bolunme = bakiye && gun !== null
    ? bolunmeUyarisi({ id: '', empId: personel.id, tur, gun, durum: IZIN_BEKLIYOR }, oteki, bakiye.kalan, bakiye.next ? gunMetni(bakiye.next) : null) : null;

  if (!sabit) return <Pencere acik={acik} kapat={kapat} baslik="İzin talebi"><DurumKutusu durum="yukleniyor" mesaj={MOTOR_HAZIRLANIYOR} /></Pencere>;
  const sure = gun === null ? null : `${sayiMetni(gun)} ${isGunuIzni ? 'iş günü' : 'gün'}`;
  return (
    <FormPenceresi acik={acik} kapat={kapat} baslik="İzin talebi" form={form} kaydetMetni="Talebi gönder"
      ozetli={{
        simge: 'calendar', kisa: true, sonuc: sure ?? (Object.keys(tarihHatalari).length > 0 ? 'Tarih uygun değil' : 'Süre hesaplanıyor'),
        satirlar: [
          { ad: 'Başlangıç', git: 'baslangic', deger: tarihHatalari['baslangic'] === undefined ? baslangic : null, zorunlu: true },
          { ad: 'Bitiş', git: 'bitis', deger: tarihHatalari['bitis'] === undefined ? bitis : null, zorunlu: true },
        ],
      }}>
      <FormKarti simge="calendar" baslik="İzin">
        <div className="tc-ozf-alanlar">
          <div data-ucte="" className="tc-ik-tam"><Secim etiket="İzin türü" secenekler={sabit.LEAVE_TYPES.map((t) => ({ deger: t, baslik: t }))} ipucu={kanuniSure(tur)?.metin}
            {...form.alan('tur')} onChange={(e) => { degistir({ tur: e.target.value }); }} /></div>
          <div data-ucte="" className="tc-ik-yarim tc-ik-gun" data-git="baslangic"><Girdi etiket="Başlangıç" type="date" required {...form.alan('baslangic')} hata={form.hata('baslangic') ?? tarihHatalari['baslangic']} onChange={(e) => { degistir({ baslangic: e.target.value }); }} /></div>
          <div data-ucte="" className="tc-ik-yarim tc-ik-gun" data-git="bitis"><Girdi etiket="Bitiş" type="date" required {...form.alan('bitis')} hata={form.hata('bitis') ?? tarihHatalari['bitis']} onChange={(e) => { degistir({ bitis: e.target.value }); }} /></div>
          <div data-tam=""><CokSatir etiket="Açıklama" placeholder="İsteğe bağlı" rows={2} {...form.alan('aciklama')} /></div>
          <div data-tam="" className="tc-ikm-onizleme" aria-live="polite">
            {!denetim.ters && (
              <dl className="tc-ikm-ozet">
                <div><dt>Süre</dt><dd className="mono">{sure ?? '…'}</dd></div>
                {donus && <div><dt>İşe dönüş</dt><dd className="mono">{tarih(donus)}</dd></div>}
                {bakiye && gun !== null && (
                  <div><dt>Kalan izin sonrası</dt><dd className="mono" data-ton={bakiye.kalan - gun < 0 ? 'hata' : undefined}>{sayiMetni(bakiye.kalan - gun)} gün</dd></div>
                )}
              </dl>
            )}
            {bolunme !== null && <Bant ton="uyari">{bolunmeMetni(sayiMetni(bolunme))}</Bant>}
          </div>
        </div>
      </FormKarti>
    </FormPenceresi>
  );
}
