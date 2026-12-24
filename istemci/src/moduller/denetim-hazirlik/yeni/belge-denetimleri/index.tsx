import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type {
  BelgeDenetimiAktarCevabi, BelgeDenetimiDurumGovdesi, BelgeDenetimiDuzenleGovdesi, BelgeDenetimiEkleGovdesi, BelgeDenetimiSatiri, BelgeDenetimleriCevabi,
} from '#paylasilan/sozlesme/belge-denetimleri.ts';
import {
  AcilirBolum, Bant, BilgiListesi, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, OneriliGirdi, Pencere, Rozet, Secim, Simge, useBildirim,
} from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../../../ortak/veri/form.ts';
import { useKorumaliKomut, useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { useDenetim } from '../baglam.tsx';
import { icsTakvimi, indir } from '../disa-aktar.ts';
import { gunEkle } from '../tarih.ts';
import {
  ayir, BELGELER, belgeSonuGerekir, belgeSonuOner, bosKayit, durumRozeti, DUZELTME_TURU, ekleGovdesi, formHatalari, kayitAdi, kayittanForm, ortakAlanlar, sonrakiOneri,
  takvimOlaylari, tarihAraligi, turOnerileri, UC, type KayitFormu,
} from './kurallar.ts';
import '../denetimler/denetimler.css';

// Belge denetimleri (4881 D2c): belge kuruluşunun denetim tarihleri ve teslim son günleri. Her komut listenin son hâlini döner.

const ANAHTAR = ['denetim-hazirlik', 'belge-denetimleri'] as const;
const DUZELTME_SURESI_GUN = 30;

// Açık pencere: yeni kayıt (son gün ise `ust` bağlandığı denetim) ya da var olan kaydın işi.
type PencereDurumu =
  | { tur: 'ekle'; ilk: KayitFormu; ust: BelgeDenetimiSatiri | null; neden: string | null }
  | { tur: 'duzenle' | 'yapildi' | 'iptal'; id: number };

type Kaydedildi = (l: BelgeDenetimleriCevabi) => void;
type Yenile = () => Promise<BelgeDenetimiSatiri | undefined>;

function KayitPenceresi({ kapat, kayit, ilk, ust, neden, kaydedildi, yenile }: {
  kapat: () => void; kayit: BelgeDenetimiSatiri | null; ilk: KayitFormu; ust: BelgeDenetimiSatiri | null; neden: string | null; kaydedildi: Kaydedildi; yenile?: Yenile;
}) {
  const [surum, surumYaz] = useState(kayit?.surum ?? 0);
  const ekle = useKorumaliKomut<BelgeDenetimiEkleGovdesi, BelgeDenetimleriCevabi>({ gonder: (g, deneme) => api.post(UC, g, deneme) });
  const form = useForm<KayitFormu, BelgeDenetimleriCevabi>({
    ilk, dogrula: formHatalari,
    kaydet: (f) => (kayit === null
      // Boş belge doğrulamadan geçmez.
      ? ekle.mutateAsync(ekleGovdesi(f, f.belge === '' ? 'iso9001' : f.belge, ust?.id ?? null))
      : api.post<BelgeDenetimleriCevabi>(`${UC}/${String(kayit.id)}/duzenle`, { ...ortakAlanlar(f), surum } satisfies BelgeDenetimiDuzenleGovdesi)),
    basarili: kaydedildi,
    hataIletisi: 'Kaydedilemedi.',
  });
  const v = form.degerler;
  const sonGun = v.cesit === 'sonGun';
  // Belge teslim günü, kişi elle değiştirmediyse denetim tarihini izler.
  const degistir = (d: Partial<KayitFormu>) => {
    const yeni = { ...v, ...d };
    const izler = v.belgeSonu === '' ? !belgeSonuGerekir(v) || v.baslangic === '' : v.belgeSonu === belgeSonuOner(v.baslangic);
    form.degistir(kayit === null && izler ? { ...d, belgeSonu: belgeSonuGerekir(yeni) ? belgeSonuOner(yeni.baslangic) : '' } : d);
  };
  const baslik = kayit !== null ? 'Kaydı düzenle' : ust !== null ? 'Son gün ekle' : 'Belge denetimi ekle';
  return (
    <FormPenceresi
      acik kapat={kapat} form={form} baslik={baslik}
      {...(yenile ? { yenile: () => { void yenile().then((k) => { if (k) { surumYaz(k.surum); form.sifirla(kayittanForm(k)); } }); } } : {})}
    >
      {ust !== null && <p>{`${kayitAdi(ust)}, ${tarihAraligi(ust)}. Denetim kayarsa bu gün de kayar.`}</p>}
      {neden !== null && <Bant rol="note">{`${neden}.`}</Bant>}
      {kayit === null && ust === null && (
        <>
          <Secim etiket="Belge" required bosSecenek="Seçiniz" secenekler={BELGELER} value={v.belge} {...(form.hatalar['belge'] === undefined ? {} : { hata: form.hatalar['belge'] })} onChange={(e) => { degistir({ belge: e.target.value as KayitFormu['belge'] }); }} />
          <Secim
            etiket="Ne ekleniyor" secenekler={[{ deger: 'denetim', baslik: 'Denetim' }, { deger: 'sonGun', baslik: 'Teslim son günü' }]} value={v.cesit}
            onChange={(e) => { degistir({ cesit: e.target.value as KayitFormu['cesit'] }); }}
          />
        </>
      )}
      <OneriliGirdi
        etiket={sonGun ? 'Teslim edilecek iş' : 'Denetim'} required maxLength={200} deger={v.tur} yaz={(tur) => { degistir({ tur }); }} oneriler={turOnerileri(v.belge, sonGun)}
        bosMetin="Önce belgeyi seçin ya da adı yazın." {...(form.hatalar['tur'] === undefined ? {} : { hata: form.hatalar['tur'] })}
      />
      <Girdi etiket={sonGun ? 'Son gün' : 'Başlangıç'} type="date" required {...form.alan('baslangic')} onChange={(e) => { degistir({ baslangic: e.target.value }); }} />
      {!sonGun && <Girdi etiket="Bitiş" type="date" ipucu="Tek günlük denetimde boş bırakın." {...form.alan('bitis')} />}
      {kayit === null && belgeSonuGerekir(v) && (
        <Girdi etiket="Belgelerin son teslim günü" type="date" ipucu="Değerlendirmeden 15 gün önce. Boş bırakırsanız eklenmez." {...form.alan('belgeSonu')} />
      )}
      {!sonGun && <Girdi etiket="Denetleyen kuruluş" maxLength={200} {...form.alan('kurulus')} />}
      <CokSatir etiket="Açıklama" maxLength={2000} {...form.alan('aciklama')} />
    </FormPenceresi>
  );
}

function DurumPenceresi({ kapat, kayit, hedef, kaydedildi, bagli, yenile }: {
  kapat: () => void; kayit: BelgeDenetimiSatiri; hedef: 'yapildi' | 'iptal'; kaydedildi: Kaydedildi; bagli: number; yenile: Yenile;
}) {
  const iptal = hedef === 'iptal';
  const [surum, surumYaz] = useState(kayit.surum);
  const form = useForm<{ sonuc: string; neden: string }, BelgeDenetimleriCevabi>({
    ilk: { sonuc: kayit.sonuc ?? '', neden: '' },
    dogrula: (f): AlanHatalari => (iptal && f.neden.trim() === '' ? { neden: 'İptal nedenini yazın.' } : {}),
    kaydet: (f) => api.post<BelgeDenetimleriCevabi>(`${UC}/${String(kayit.id)}/durum`, (
      iptal ? { durum: 'iptal', neden: f.neden.trim(), surum } : { durum: 'yapildi', sonuc: f.sonuc.trim() === '' ? null : f.sonuc.trim(), surum }
    ) satisfies BelgeDenetimiDurumGovdesi),
    basarili: kaydedildi,
    hataIletisi: 'Kaydedilemedi.',
  });
  return (
    <FormPenceresi
      acik kapat={kapat} form={form} baslik={iptal ? `${kayitAdi(kayit)} iptal edilsin mi?` : kayit.durum === 'yapildi' ? `${kayitAdi(kayit)} sonucu` : `${kayitAdi(kayit)} yapıldı`}
      kaydetMetni={iptal ? 'İptal et' : 'Kaydet'} yenile={() => { void yenile().then((k) => { if (k) { surumYaz(k.surum); form.sifirla({ sonuc: k.sonuc ?? '', neden: '' }); } }); }}
    >
      {iptal ? (
        <>
          <p>{`${tarihAraligi(kayit)}. İptal geri alınamaz; kayıt okunur kalır.${bagli > 0 ? ` Bağlı ${String(bagli)} son gün de iptal edilir.` : ''}`}</p>
          <CokSatir etiket="İptal nedeni" required maxLength={500} {...form.alan('neden')} />
        </>
      ) : (
        <>
          <p>{tarihAraligi(kayit)}</p>
          <CokSatir etiket={kayit.sonGun ? 'Not' : 'Sonuç'} maxLength={4000} ipucu={kayit.sonGun ? 'Ne teslim edildi.' : 'Karar, bulgular ve varsa puan. Boş bırakabilirsiniz.'} {...form.alan('sonuc')} />
        </>
      )}
    </FormPenceresi>
  );
}

function Satir({ d, ust, bugun, ac }: { d: BelgeDenetimiSatiri; ust: BelgeDenetimiSatiri | undefined; bugun: string; ac: () => void }) {
  const rozet = durumRozeti(d, bugun);
  return (
    <li>
      <button type="button" className="tc-dhv-satir" onClick={ac}>
        <span className="tc-dhv-ad"><b>{kayitAdi(d)}</b><small>{[tarihAraligi(d), ...(d.kurulus === null ? [] : [d.kurulus]), ...(ust ? [`${ust.tur} için`] : [])].join(' · ')}</small></span>
        <Rozet ton={rozet.ton}>{rozet.metin}</Rozet>
        <Simge ad="chev-right" boyut="k" />
      </button>
    </li>
  );
}

export function BelgeDenetimleri() {
  const { yetki } = useDenetim();
  const yaz = yetki.denetimYazabilir;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Açık kayıt adreste durur: tarayıcının geri tuşu listeye döner. `yeni=1` ekleme formunu açar (Ctrl K).
  const [adres, adresYaz] = useSearchParams();
  const [pencere, pencereYaz] = useState<PencereDurumu | null>(null);
  const sorgu = useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<BelgeDenetimleriCevabi>(UC) });
  const yazildi = (l: BelgeDenetimleriCevabi) => { istemci.setQueryData(ANAHTAR, l); };
  const aktar = useTekGonderim<void, BelgeDenetimiAktarCevabi>({
    mutationFn: () => api.post(`${UC}/aktar`, {}),
    onSuccess: (c) => { yazildi(c.liste); bildir('tamam', `${String(c.aktarilan)} tarih kopyalandı`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Tarihler kopyalanamadı.')); void sorgu.refetch(); },
  });
  const planaAl = useTekGonderim<BelgeDenetimiSatiri, BelgeDenetimleriCevabi>({
    mutationFn: (d) => api.post(`${UC}/${String(d.id)}/durum`, { durum: 'planli', surum: d.surum } satisfies BelgeDenetimiDurumGovdesi),
    onSuccess: (l) => { yazildi(l); bildir('tamam', 'Yapıldı işareti geri alındı'); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Geri alınamadı.')); void sorgu.refetch(); },
  });

  if (sorgu.data === undefined) {
    return sorgu.isError
      ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Belge denetimleri alınamadı.')} yenile={() => { void sorgu.refetch(); }} />
      : <DurumKutusu durum="yukleniyor" />;
  }
  const liste = sorgu.data;
  const bul = (id: number | null): BelgeDenetimiSatiri | undefined => liste.denetimler.find((d) => d.id === id);
  const secili = bul(Number(adres.get('kayit')));
  const acik: PencereDurumu | null = pencere ?? (yaz && adres.get('yeni') === '1' ? { tur: 'ekle', ilk: bosKayit, ust: null, neden: null } : null);
  const ac = (id: number | null) => { adresYaz(id === null ? {} : { kayit: String(id) }); };
  const kapat = () => { pencereYaz(null); if (adres.has('yeni')) adresYaz({}, { replace: true }); };
  const kaydedildi = (ileti: string): Kaydedildi => (l) => { yazildi(l); kapat(); bildir('tamam', ileti); };
  const yenile = (id: number): Yenile => async () => { const s = await sorgu.refetch(); return s.isError ? undefined : s.data?.denetimler.find((d) => d.id === id); };
  const { siradaki, kapanan } = ayir(liste.denetimler);
  const satirlar = (l: readonly BelgeDenetimiSatiri[], ad: string) => (
    <ul className="tc-dhv-liste" aria-label={ad}>
      {l.map((d) => <Satir key={d.id} d={d} ust={bul(d.ustId)} bugun={liste.bugun} ac={() => { ac(d.id); }} />)}
    </ul>
  );
  const bagli = (id: number): number => liste.denetimler.filter((d) => d.ustId === id && d.durum === 'planli').length;
  const oneri = secili && yaz ? sonrakiOneri(secili, liste.denetimler) : null;
  const islenen = acik !== null && acik.tur !== 'ekle' ? bul(acik.id) : undefined;

  return (
    <div className="tc-dhv">
      {liste.eski === null && <Bant ton="uyari">Eski denetim kaydı okunamadı; oradaki tarihler bu listede eksik olabilir.</Bant>}
      {liste.eski !== null && liste.eski.bekleyen.length > 0 && (
        <Bant ton="uyari" {...(yaz ? { eylem: <Dugme tur="birincil" simge="download" yukleniyor={aktar.isPending} onClick={() => { aktar.mutate(); }}>Tarihleri kopyala</Dugme> } : {})}>
          <p>{`Eski kayıttaki ${String(liste.eski.bekleyen.length)} tarih bu listede yok.${yaz ? ' Kopyalayınca eski kayıt değişmez.' : ''}`}</p>
          <AcilirBolum baslik="Hangi tarihler"><ul className="tc-dhv-okuma">{liste.eski.bekleyen.map((ad, i) => <li key={`${String(i)}-${ad}`}>{ad}</li>)}</ul></AcilirBolum>
        </Bant>
      )}
      <Kart
        baslik="Sıradaki denetimler ve son günler"
        sag={yaz && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'ekle', ilk: bosKayit, ust: null, neden: null }); }}>Denetim ekle</Dugme>}
      >
        <div className="tc-dhv-icerik">
          {siradaki.length === 0 ? <p>Planlı denetim ya da son gün yok.</p> : satirlar(siradaki, 'Sıradaki denetimler ve son günler')}
          {siradaki.length > 0 && (
            <div className="tc-dhv-dugmeler">
              <Dugme simge="download" onClick={() => { indir('belge-denetimleri.ics', icsTakvimi(takvimOlaylari(liste.denetimler)), 'text/calendar;charset=utf-8'); }}>Takvim dosyası indir</Dugme>
            </div>
          )}
        </div>
      </Kart>
      {kapanan.length > 0 && <Kart baslik="Yapılan ve iptal edilenler">{satirlar(kapanan, 'Yapılan ve iptal edilenler')}</Kart>}
      {liste.eski !== null && liste.eski.sorunlar.length > 0 && (
        <Kart>
          <AcilirBolum baslik="Eski kayıttan kopyalanamayanlar" sayi={liste.eski.sorunlar.length}>
            <p>Bu kayıtlar Eski kayıtlar bölümünde duruyor. Gerekiyorsa elle ekleyin.</p>
            <ul className="tc-dhv-liste">{liste.eski.sorunlar.map((s, i) => <li key={`${String(i)}-${s.ad}`}><span className="tc-dhv-ad"><b>{s.ad}</b><small>{s.neden}</small></span></li>)}</ul>
          </AcilirBolum>
        </Kart>
      )}
      {secili && acik === null && (
        <Pencere acik kapat={() => { ac(null); }} baslik={kayitAdi(secili)}>
          <div className="tc-dhv">
            <div className="tc-dhv-dugmeler"><Rozet ton={durumRozeti(secili, liste.bugun).ton}>{durumRozeti(secili, liste.bugun).metin}</Rozet></div>
            <BilgiListesi
              satirlar={[
                [secili.sonGun ? 'Son gün' : 'Tarih', tarihAraligi(secili)],
                ...(secili.ustId === null ? [] : [['Bağlı denetim', bul(secili.ustId)?.tur ?? null] as const]),
                ...(secili.sonGun ? [] : [['Denetleyen kuruluş', secili.kurulus] as const]),
                ['Açıklama', secili.aciklama],
                ...(secili.durum === 'yapildi' ? [[secili.sonGun ? 'Not' : 'Sonuç', secili.sonuc] as const] : []),
                ...(secili.durum === 'iptal' ? [['İptal nedeni', secili.iptalNedeni] as const] : []),
              ]}
            />
            {yaz && secili.durum !== 'iptal' && (
              <div className="tc-dhv-dugmeler">
                {secili.durum === 'planli' && (secili.sonGun || secili.baslangic <= liste.bugun) && (
                  <Dugme tur="birincil" simge="check" onClick={() => { pencereYaz({ tur: 'yapildi', id: secili.id }); }}>Yapıldı</Dugme>
                )}
                {oneri && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'ekle', ilk: oneri.form, ust: null, neden: oneri.neden }); }}>Sonrakini planla</Dugme>}
                {!secili.sonGun && (
                  <Dugme
                    simge="plus" onClick={() => {
                      const yapildi = secili.durum === 'yapildi';
                      pencereYaz({
                        tur: 'ekle', ust: secili, neden: null,
                        ilk: { ...bosKayit, belge: secili.belge, cesit: 'sonGun', tur: yapildi ? DUZELTME_TURU : '', baslangic: yapildi ? gunEkle(secili.bitis, DUZELTME_SURESI_GUN) : '' },
                      });
                    }}
                  >Son gün ekle</Dugme>
                )}
                {secili.durum === 'yapildi' && <Dugme simge="edit" onClick={() => { pencereYaz({ tur: 'yapildi', id: secili.id }); }}>{secili.sonGun ? 'Notu düzenle' : 'Sonucu düzenle'}</Dugme>}
                <Dugme simge={secili.durum === 'yapildi' ? 'clock' : 'edit'} onClick={() => { pencereYaz({ tur: 'duzenle', id: secili.id }); }}>{secili.durum === 'yapildi' ? 'Tarihi düzenle' : 'Düzenle'}</Dugme>
                {secili.durum === 'yapildi'
                  ? <Dugme simge="rotate" yukleniyor={planaAl.isPending} onClick={() => { planaAl.mutate(secili); }}>Yapıldı işaretini geri al</Dugme>
                  : <Dugme simge="x" onClick={() => { pencereYaz({ tur: 'iptal', id: secili.id }); }}>İptal et</Dugme>}
              </div>
            )}
          </div>
        </Pencere>
      )}
      {acik?.tur === 'ekle' && (
        <KayitPenceresi kapat={kapat} kayit={null} ilk={acik.ilk} ust={acik.ust} neden={acik.neden} kaydedildi={kaydedildi('Eklendi')} />
      )}
      {acik?.tur === 'duzenle' && islenen && (
        <KayitPenceresi kapat={kapat} kayit={islenen} ilk={kayittanForm(islenen)} ust={null} neden={null} kaydedildi={kaydedildi('Kaydedildi')} yenile={yenile(islenen.id)} />
      )}
      {acik !== null && (acik.tur === 'yapildi' || acik.tur === 'iptal') && islenen && (
        <DurumPenceresi
          kapat={kapat} kayit={islenen} hedef={acik.tur} bagli={bagli(islenen.id)} yenile={yenile(islenen.id)}
          kaydedildi={kaydedildi(acik.tur === 'iptal' ? 'İptal edildi' : 'Kaydedildi')}
        />
      )}
    </div>
  );
}
