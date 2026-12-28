import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { islemAdi } from '#paylasilan/islem-adlari.ts';
import { ETKISIZ_ISLEMLER } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { YONETICI_ROLU } from '#paylasilan/rol-gorunumleri.ts';
import { SAYFALAR, menudeGorunur, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import type { RolDuzenleGovdesi, RolEkleCevabi, RolEkleGovdesi, RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { AcilirBolum, Dugme, FormPenceresi, Girdi, OnayPenceresi, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisKaydi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// Sunucunun sınırı (sözleşmedeki ROL_ADI_EN_FAZLA); değer ithali zod'u istemci paketine sokardı.
const ROL_ADI_EN_FAZLA = 60;

export type MatrisRolu = RolIslemleriCevabi['roller'][number];

// Sunucuyla aynı koşul (rolYonetmeReddi): bütün yetkileri veren rolü taşımak. `ayarlar.yaz` yetmez; o işlem başka role de verilebilir.
export const rolYonetirMi = (kisi: Kullanici | null | undefined): boolean =>
  kisi?.islemler.includes('kisiler.rol-yonet') === true && kisi.roller?.includes(YONETICI_ROLU) === true;

const ozelMi = (rol: MatrisRolu): boolean => !rol.yerlesik && rol.yonetici !== true;

// Rol yalnız gördüğü sayfayla açılabilir; menüde durmayan sayfa seçilmez.
function sayfaSecenekleri(islemler: readonly string[], secili: string) {
  const gorulen = SAYFALAR.filter((s) => menudeGorunur(s) && sayfaGorunurMu(s, islemler)).map((s) => ({ deger: s.yol as string, baslik: s.baslik }));
  if (secili === '' || gorulen.some((s) => s.deger === secili)) return gorulen;
  return [...gorulen, { deger: secili, baslik: `${SAYFALAR.find((s) => s.yol === secili)?.baslik ?? secili} (rol artık görmüyor)` }];
}

// Rol listesi pek çok ekranda (Personel, onay basamakları, bildirim, klasör, form) ayrı okunur: hepsi tazelenir.
function useMatrisYaz() {
  const istemci = useQueryClient();
  return ({ islemler, roller }: RolIslemleriCevabi) => {
    istemci.setQueryData<RolIslemleriCevabi>(anahtarlar.rolIslemleri, { islemler, roller });
    void istemci.invalidateQueries();
  };
}

const adDenetle = (ad: string): Record<string, string> => (ad.trim() === '' ? { ad: 'Rol adını yazın.' } : {});

interface EkleDegerleri { ad: string; baslangic: string; acilisSayfasi: string }

export function RolEklePenceresi({ roller, ilkBaslangic, kapat, acildi }: {
  roller: readonly MatrisRolu[]; ilkBaslangic: string; kapat: () => void; acildi: (rolId: number) => void;
}) {
  const { bildir } = useBildirim();
  const matrisYaz = useMatrisYaz();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const kaynaklar = roller.filter((r) => r.yonetici !== true);
  const kaynakBul = (id: string) => kaynaklar.find((r) => String(r.id) === id);
  const sayfasi = (id: string): string => {
    const k = kaynakBul(id);
    return sayfaSecenekleri(k?.islemler ?? [], '').find((s) => s.deger === k?.acilisSayfasi)?.deger ?? '';
  };
  const baslangic = kaynakBul(ilkBaslangic) === undefined ? '' : ilkBaslangic;
  const form = useForm<EkleDegerleri, RolEkleCevabi>({
    ilk: { ad: '', baslangic, acilisSayfasi: sayfasi(baslangic) },
    hataIletisi: 'Rol açılamadı.',
    dogrula: (d) => adDenetle(d.ad),
    kaydet: async (d) => {
      const govde: RolEkleGovdesi = { ad: d.ad, baslangicRolId: d.baslangic === '' ? null : Number(d.baslangic), acilisSayfasi: d.acilisSayfasi || null };
      const cevap = await tekrarKorumaliGonder((deneme) => api.post<RolEkleCevabi>('/roller', govde, deneme), { istekKimligi });
      matrisYaz(cevap);
      return cevap;
    },
    basarili: (cevap) => { bildir('tamam', 'Rol açıldı.'); acildi(cevap.rolId); },
  });
  const kaynak = kaynakBul(form.degerler.baslangic);
  return (
    <FormPenceresi acik kapat={kapat} baslik="Rol ekle" form={form} kaydetMetni="Rolü aç">
      <Girdi etiket="Ad" maxLength={ROL_ADI_EN_FAZLA} autoComplete="off" {...form.alan('ad')} />
      <Secim
        etiket="Başlangıç rolü"
        ipucu={kaynak === undefined ? 'Rol yetkisiz açılır; yetkileri matristen verirsiniz.' : `${kaynak.ad} rolünün ${kaynak.islemler.length} yetkisi kopyalanır; sonra iki rol birbirinden bağımsızdır.`}
        bosSecenek="Boş"
        secenekler={kaynaklar.map((r) => ({ deger: String(r.id), baslik: r.ad }))}
        {...form.alan('baslangic')}
        onChange={(o) => form.degistir({ baslangic: o.target.value, acilisSayfasi: sayfasi(o.target.value) })}
      />
      <Secim
        etiket="Açılış sayfası"
        ipucu={kaynak === undefined ? 'Sayfa yetkisi verdikten sonra "Düzenle" ile seçilir.' : 'Bu roldeki kişi giriş yapınca açılan sayfa.'}
        bosSecenek="Ana sayfa"
        secenekler={sayfaSecenekleri(kaynak?.islemler ?? [], '')}
        {...form.alan('acilisSayfasi')}
      />
      {kaynak !== undefined && (
        <p className="tc-yetki-aciklama">
          Kopyalanmaz: satın alma onay basamağı, bildirim alıcılığı ve klasör yetkisi. Gerekiyorsa yeni rolü o ekranlarda ayrıca seçin.
        </p>
      )}
    </FormPenceresi>
  );
}

interface DuzenleDegerleri { ad: string; acilisSayfasi: string }
const duzenleDegerleri = (rol: MatrisRolu): DuzenleDegerleri => ({ ad: rol.ad, acilisSayfasi: rol.acilisSayfasi ?? '' });

function RolDuzenlePenceresi({ rol: canli, kapat, yenile }: { rol: MatrisRolu; kapat: () => void; yenile: () => Promise<RolIslemleriCevabi | undefined> }) {
  const { bildir } = useBildirim();
  const matrisYaz = useMatrisYaz();
  const { kayit: rol, al } = useAcilisKaydi(canli);
  const form = useForm<DuzenleDegerleri, RolIslemleriCevabi>({
    ilk: duzenleDegerleri(rol),
    hataIletisi: 'Rol kaydedilemedi.',
    dogrula: (d) => adDenetle(d.ad),
    kaydet: async (d) => {
      const govde: RolDuzenleGovdesi = { ad: d.ad, acilisSayfasi: d.acilisSayfasi || null, surum: rol.surum };
      const cevap = await api.post<RolIslemleriCevabi>(`/roller/${rol.id}/duzenle`, govde);
      matrisYaz(cevap);
      return cevap;
    },
    basarili: () => { bildir('tamam', 'Rol kaydedildi.'); kapat(); },
  });
  const kaydiYenile = async () => {
    const guncel = (await yenile())?.roller.find((r) => r.id === rol.id);
    if (guncel === undefined) return;
    al(guncel);
    form.sifirla(duzenleDegerleri(guncel));
  };
  return (
    <FormPenceresi acik kapat={kapat} baslik="Rolü düzenle" form={form} yenile={() => { void kaydiYenile(); }}>
      <Girdi etiket="Ad" maxLength={ROL_ADI_EN_FAZLA} autoComplete="off" {...form.alan('ad')} />
      <Secim
        etiket="Açılış sayfası"
        ipucu="Rolün gördüğü sayfalardan seçilir."
        bosSecenek="Ana sayfa"
        secenekler={sayfaSecenekleri(rol.islemler, form.degerler.acilisSayfasi)}
        {...form.alan('acilisSayfasi')}
      />
    </FormPenceresi>
  );
}

function RolSilPenceresi({ rol, kapat, silindi }: { rol: MatrisRolu; kapat: () => void; silindi: () => void }) {
  const { bildir } = useBildirim();
  const matrisYaz = useMatrisYaz();
  const silme = useMutation({
    mutationFn: () => api.post<RolIslemleriCevabi>(`/roller/${rol.id}/sil`),
    onSuccess: (guncel) => { silindi(); matrisYaz(guncel); bildir('tamam', 'Rol silindi.'); },
  });
  return (
    <OnayPenceresi acik baslik="Rolü sil" onayMetni="Sil" tehlikeli yukleniyor={silme.isPending} vazgec={kapat} onayla={() => silme.mutate()}>
      <p>{rol.ad} rolü ve yetkileri silinsin mi? Bir kişiye atanmış ya da bir ayarda seçilmiş rol silinmez.</p>
      {silme.isError && <p role="alert" className="tc-yetki-ret">{hataIletisi(silme.error, 'Rol silinemedi.')}</p>}
    </OnayPenceresi>
  );
}

// Matriste tek rol seçiliyken görünür: ekrandan açılan rolün düğmeleri ve kopyalandığı rolden eksik kalan yetkileri.
export function SeciliRol({ rol, roller, yonetir, yenile, silindi }: {
  rol: MatrisRolu; roller: readonly MatrisRolu[]; yonetir: boolean; yenile: () => Promise<RolIslemleriCevabi | undefined>; silindi: () => void;
}) {
  const [pencere, pencereYaz] = useState<'duzenle' | 'sil' | null>(null);
  if (!ozelMi(rol)) return null;
  const kaynak = roller.find((r) => r.id === rol.baslangicRolId);
  const eksik = kaynak === undefined ? [] : kaynak.islemler.filter((i) => !rol.islemler.includes(i) && !(ETKISIZ_ISLEMLER as readonly string[]).includes(i));
  const kapat = () => pencereYaz(null);
  return (
    <section className="tc-yetki-secili" aria-label={`${rol.ad} rolü`}>
      <p className="tc-yetki-aciklama">
        {kaynak === undefined ? 'Ekrandan açılmış rol.' : `${kaynak.ad} rolünden açıldı; iki rol birbirinden bağımsızdır.`}
        {kaynak !== undefined && eksik.length === 0 && ` ${kaynak.ad} rolünün bütün yetkileri bunda da var.`}
      </p>
      {yonetir && (
        <div className="tc-yetki-dugmeler">
          <Dugme simge="edit" onClick={() => pencereYaz('duzenle')}>Düzenle</Dugme>
          <Dugme simge="trash" onClick={() => pencereYaz('sil')}>Sil</Dugme>
        </div>
      )}
      {kaynak !== undefined && eksik.length > 0 && (
        <AcilirBolum baslik={`${kaynak.ad} rolünde olup bu rolde olmayan yetkiler`} sayi={eksik.length}>
          <p className="tc-yetki-aciklama">Bilerek aldıklarınız da, sonradan {kaynak.ad} rolüne eklenenler de buradadır.</p>
          <ul className="tc-yetki-eksik">{eksik.map((i) => <li key={i}>{islemAdi(i)}</li>)}</ul>
        </AcilirBolum>
      )}
      {pencere === 'duzenle' && <RolDuzenlePenceresi rol={rol} kapat={kapat} yenile={yenile} />}
      {pencere === 'sil' && <RolSilPenceresi rol={rol} kapat={kapat} silindi={silindi} />}
    </section>
  );
}
